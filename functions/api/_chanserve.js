import {
  TYPES,
  MAX_BODY,
  MAX_LIFETIME,
  verifyHello,
  serverAccept,
  serverFinish,
  sealCert,
  dropSeal,
  sealFrame,
  openFrame,
  encodeFrame,
  decodeFrame,
  openTurnSeal,
  runRumor,
  parseCert,
  newResumeKey,
  resumeSeal,
  resumeOpen,
  controlSeal,
  controlOpen,
  controlId
} from "./_channel.js";
import { bytesToHex, hexToBytes, randomBytes, sha256, utf8ToBytes, concatBytes, getEventHash, getPublicKey } from "./_shared.js";
import { b64uDecode, b64uEncode, wrapDMTo } from "./_pq.js";
import { ASK_WAIT_MS } from "./_ask.js";
import { stagedStash, stagedStashed } from "./_stash.js";

var CHAN_MAX_PER_SOCKET = 8;
var CHAN_OPEN_PER_MIN = 30;
var CHAN_MESSAGE_MAX = 16 * 1024 * 1024;
var TURN_PARTS_MAX = 1000;
var CHAN_KEEP_MS = 24 * 3600 * 1000;
var CHAN_REPLY_AFTER = 3600;
var CHAN_RESEAL_MARGIN = 300;
var CHAN_DRAFT_EVERY_MS = 250;
var CHAN_JOIN_POLL_MS = 1000;
var CHAN_SNAPSHOT_TTL_S = 900;
var CHAN_STEPS_MAX = 40;
var CHAN_LOST_TEXT = "Nymbot lost this step before it finished, so nothing more was changed. Ask it to carry on and it will pick the task up.";
var CHAN_TIMING = { beatMs: 20000, aliveS: 90, deadMs: 60000, keepS: 3600 };

async function chanGzip(bytes, mode) {
  var stream = new Blob([bytes]).stream().pipeThrough(mode === "in" ? new CompressionStream("gzip") : new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function chanResumePack(state) {
  return "z" + b64uEncode(await chanGzip(utf8ToBytes(JSON.stringify(state)), "in"));
}

export async function chanResumeUnpack(text) {
  if (typeof text === "string" && text.charAt(0) === "z") {
    return JSON.parse(new TextDecoder().decode(await chanGzip(b64uDecode(text.slice(1)), "out")));
  }
  return JSON.parse(text);
}
var HEX64 = /^[0-9a-f]{64}$/;
var RUN_ID = /^[\x21-\x7e]{1,128}$/;
var NAMES = {};
Object.keys(TYPES).forEach(function (k) { NAMES[TYPES[k]] = k; });
var ASK_KIND = { question: "question", plan: "plan", mcp: "connector", connector: "connector", tool: "tool", "server-run": "tool", run: "tool" };
var CONTENT_FREE = [
  "balance", "cost", "costCredits", "balanceCredits", "dustMilli", "taskType", "pro", "proModel", "git", "modelCalls",
  "free", "truncated", "capStopped", "stopped", "noCredits", "runCap", "running", "limit", "ceiling", "reserve",
  "nextReserve", "resumeExpiresIn", "retryAfterMs", "stalled", "research", "connectors", "serverRunCredits", "compacted",
  "cache", "required", "resumeExpired", "pendingInvalid", "unavailable", "busy", "rateLimited", "insufficient", "resumable", "handedOff"
];
var META_FIELDS = ["followUps", "sources", "checkpoint", "staged", "actions", "plan", "steerOffer", "steerMissed", "team", "serverRuns", "pro", "proModel", "modelLabel", "taskType", "cost", "costCredits", "balance", "balanceCredits", "dustMilli", "serverRunCredits", "modelCalls", "job"];
var openRate = new Map();
var LIVE = new Map();
var tablesReady = new WeakSet();

function chanRequired(env) {
  return !!env && String(env.STANDALONE_CHANNEL_REQUIRED || "") === "1";
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function codeOf(e) {
  return e && e.chanCode ? e.chanCode : (e && typeof e.code === "string" ? e.code : "malformed");
}

function liveKey(u, run) {
  return u + ":" + run;
}

function resumeId(k) {
  return bytesToHex(sha256(concatBytes(utf8ToBytes("nymbot-chan/1/resume-id"), k))).slice(0, 32);
}

function chanCipher(c, run, u, sealDir) {
  var dir = sealDir || "s2c";
  return {
    seal: function (text) {
      var t = String(text || "");
      if (!t || !c) return "";
      try { return controlSeal({ c: c, dir: dir, run: run, userPk: u, body: t }); } catch (e) { return ""; }
    },
    open: function (blob) {
      if (!blob || !c) return "";
      try { return controlOpen({ c: c, dir: "c2s", run: run, userPk: u, blob: String(blob) }); } catch (e) { }
      try { return controlOpen({ c: c, dir: "s2c", run: run, userPk: u, blob: String(blob) }); } catch (e) { }
      return "";
    }
  };
}

function rateOk(u) {
  var now = Date.now();
  var list = (openRate.get(u) || []).filter(function (t) { return t > now - 60000; });
  if (list.length >= CHAN_OPEN_PER_MIN) {
    openRate.set(u, list);
    return false;
  }
  list.push(now);
  openRate.set(u, list);
  if (openRate.size > 5000) openRate.delete(openRate.keys().next().value);
  return true;
}

async function chanTables(db) {
  if (!db || tablesReady.has(db)) return !!db;
  await db.prepare("CREATE TABLE IF NOT EXISTS chan_runs (pubkey TEXT NOT NULL, run TEXT NOT NULL, ctl_id TEXT, phase TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (pubkey, run))").run();
  await db.prepare("CREATE TABLE IF NOT EXISTS chan_wraps (pubkey TEXT NOT NULL, run TEXT NOT NULL, seq INTEGER NOT NULL, phase TEXT NOT NULL, wrap TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (pubkey, run, seq))").run();
  tablesReady.add(db);
  return true;
}

async function chanRunPut(env, u, run, phase, ctlIdHex) {
  var db = env && env.DB_BOT;
  if (!(await chanTables(db))) return;
  var now = Date.now();
  await db.prepare("INSERT INTO chan_runs (pubkey, run, ctl_id, phase, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (pubkey, run) DO UPDATE SET ctl_id = excluded.ctl_id, phase = excluded.phase, at = excluded.at")
    .bind(u, run, ctlIdHex || null, phase, now).run();
}

async function chanRunEnd(env, u, run) {
  var db = env && env.DB_BOT;
  if (!(await chanTables(db))) return;
  await db.prepare("UPDATE chan_runs SET phase = 'done', ctl_id = NULL, at = ? WHERE pubkey = ? AND run = ? AND phase = 'bg'").bind(Date.now(), u, run).run();
}

function chanReplyTags(o) {
  var tags = [];
  if (!o) return tags;
  if (o.threadRoot) tags.push(["nymthread", String(o.threadRoot)]);
  if (o.model) tags.push(["model", String(o.model).slice(0, 60)]);
  var link = Array.isArray(o.replyTo) ? o.replyTo.filter(function (v) { return typeof v === "string" && HEX64.test(v.toLowerCase()); }) : [];
  if (link.length) tags.push(["nymreply"].concat(link.slice(0, 2).map(function (v) { return v.toLowerCase(); })));
  var sched = Array.isArray(o.sched) ? o.sched : null;
  if (sched && typeof sched[0] === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(sched[0]) && /^[0-9]{1,16}$/.test(String(sched[1]))) {
    tags.push(["nymsched", sched[0], String(sched[1])]);
  }
  var prw = Array.isArray(o.prw) ? o.prw : null;
  if (prw && typeof prw[0] === "string" && /^[0-9a-f]{32}$/.test(prw[0]) && /^[a-z-]{1,16}$/.test(String(prw[1])) && /^[0-9]{1,9}$/.test(String(prw[2]))) {
    tags.push(["nymprw", prw[0], String(prw[1]), String(prw[2])]);
  }
  return tags;
}

function finishTags(obj, meta, more) {
  var tags = [];
  var ev = obj && obj.event;
  if (ev && Array.isArray(ev.chanTags)) for (var i = 0; i < ev.chanTags.length; i++) tags.push(ev.chanTags[i]);
  if (Object.keys(meta).length) tags.push(["nymbot-meta", JSON.stringify(meta)]);
  return more ? tags.concat(more) : tags;
}

var FIT_DIFF_CHARS = 8000;
var FIT_TEXT_CHARS = 12000;
var FIT_DROP = ["sources", "actions", "followUps", "serverRuns", "team", "steerOffer", "steerMissed"];
var FIT_CUT_TEXT = "\n\n[The rest of this reply was too long to send.]";

function sealTooBig(e) {
  return !!(e && typeof e.message === "string" && /invalid plaintext length/.test(e.message));
}

function cutDiffs(staged) {
  var cut = function (one) {
    var c = Object.assign({}, one);
    if (typeof c.diff === "string" && c.diff.length > FIT_DIFF_CHARS) c.diff = c.diff.slice(0, FIT_DIFF_CHARS) + "\n\\ diff cut short";
    delete c.also;
    return c;
  };
  var out = cut(staged);
  if (Array.isArray(staged.also)) out.also = staged.also.map(cut);
  return out;
}

async function sealFitting(o) {
  var meta = Object.assign({}, o.meta);
  var text = o.text;
  var more = o.more || null;
  var done = [];
  var last = null;
  for (var level = 0; level < 5; level++) {
    if (level === 1) {
      if (!meta.staged || stagedStashed(meta.staged)) continue;
      var slim = null;
      try { slim = await stagedStash(o.env, o.u, meta.staged); } catch (e) { slim = null; }
      if (slim) { meta.staged = slim; done.push("staged files held on the server"); }
      else { delete meta.staged; done.push("staged files left out"); }
    } else if (level === 2) {
      if (!meta.staged) continue;
      meta.staged = cutDiffs(meta.staged);
      done.push("diff cut");
    } else if (level === 3) {
      FIT_DROP.forEach(function (k) { delete meta[k]; });
      more = null;
      done.push("extras dropped");
    } else if (level === 4) {
      if (text.length <= FIT_TEXT_CHARS) continue;
      text = text.slice(0, FIT_TEXT_CHARS) + FIT_CUT_TEXT;
      done.push("text cut");
    }
    try {
      var wrap = await o.sealer.wrap(o.run, o.phase, Object.assign({}, o.base, {
        content: o.parks ? JSON.stringify({ text: text, pending: o.pending }) : text,
        extra: finishTags(o.obj, meta, more)
      }));
      if (done.length) console.warn("channel reply was too large to seal, so a smaller one was sent: " + done.join(", "));
      return wrap;
    } catch (e) {
      if (!sealTooBig(e)) throw e;
      last = e;
    }
  }
  console.warn("channel reply was too large to seal even after: " + done.join(", "));
  throw last;
}

function bgInfo(bg) {
  return { runId: bg.runId, until: bg.until, waiting: bg.waiting, state: bg.state, reason: bg.reason };
}

function pqKemOf(pq) {
  if (typeof pq !== "string" || !pq) return null;
  var kem = null;
  try { kem = { pk: b64uDecode(pq), fmt: "pq2" }; } catch (e) { kem = null; }
  return kem && kem.pk.length === 1184 ? kem : null;
}

async function chanRunGet(env, u, run) {
  var db = env && env.DB_BOT;
  if (!(await chanTables(db))) return null;
  return await db.prepare("SELECT run, ctl_id, phase, at FROM chan_runs WHERE pubkey = ? AND run = ?").bind(u, run).first();
}

async function chanRunsBg(env, u, runs) {
  var out = {};
  var db = env && env.DB_BOT;
  var ids = (runs || []).slice(0, 50);
  if (!ids.length) return out;
  try {
    if (!(await chanTables(db))) return out;
    var st = db.prepare("SELECT run FROM chan_runs WHERE pubkey = ? AND phase = 'bg' AND run IN (" + ids.map(function () { return "?"; }).join(",") + ")");
    var rows = await st.bind.apply(st, [u].concat(ids)).all();
    ((rows && rows.results) || []).forEach(function (r) { out[r.run] = true; });
  } catch (e) { }
  return out;
}

async function chanWrapPut(env, u, run, phase, wrap) {
  var db = env && env.DB_BOT;
  if (!(await chanTables(db))) return;
  var now = Date.now();
  var top = await db.prepare("SELECT MAX(seq) AS s FROM chan_wraps WHERE pubkey = ? AND run = ?").bind(u, run).first();
  var seq = (top && Number(top.s) >= 0 ? Number(top.s) : -1) + 1;
  await db.prepare("INSERT INTO chan_wraps (pubkey, run, seq, phase, wrap, at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(u, run, seq, phase, JSON.stringify(wrap), now).run();
  await db.prepare("DELETE FROM chan_wraps WHERE rowid IN (SELECT rowid FROM chan_wraps WHERE at < ? LIMIT 200)").bind(now - CHAN_KEEP_MS).run();
  await db.prepare("DELETE FROM chan_runs WHERE rowid IN (SELECT rowid FROM chan_runs WHERE at < ? LIMIT 200)").bind(now - CHAN_KEEP_MS).run();
}

async function chanWrapsGet(env, u, run) {
  var db = env && env.DB_BOT;
  if (!(await chanTables(db))) return [];
  var rows = await db.prepare("SELECT seq, phase, wrap FROM chan_wraps WHERE pubkey = ? AND run = ? AND at >= ? ORDER BY seq").bind(u, run, Date.now() - CHAN_KEEP_MS).all();
  return ((rows && rows.results) || []).map(function (r) {
    var w = null;
    try { w = JSON.parse(r.wrap); } catch (e) { w = null; }
    return { seq: Number(r.seq), phase: r.phase, wrap: w };
  }).filter(function (r) { return r.wrap; });
}

function makeSealer(o) {
  var cur = { cert: o.cert, sSk: o.sSk };
  var pqKem = pqKemOf(o.pq);
  return {
    get alive() { return !!cur.sSk; },
    async wrap(run, phase, x) {
      if (!cur.sSk) {
        if (!o.botSk) throw Object.assign(new Error("dead"), { chanCode: "dead" });
        cur = await sealCert({ botSk: o.botSk, userPk: o.userPk });
      }
      var now = nowSec();
      var c = parseCert(cur.cert);
      if (now > c.exp + CHAN_REPLY_AFTER - CHAN_RESEAL_MARGIN && o.botSk) {
        cur = await sealCert({ botSk: o.botSk, userPk: o.userPk });
        c = parseCert(cur.cert);
      }
      var rumor = runRumor({
        cert: cur.cert, run: run, phase: phase, ctl: x.ctl, resume: x.resume, ask: x.ask,
        content: x.content === undefined ? "" : x.content, createdAt: Math.max(now, c.iat)
      });
      if (x.extra) for (var i = 0; i < x.extra.length; i++) rumor.tags.push(x.extra[i]);
      rumor.id = getEventHash(rumor);
      return wrapDMTo(rumor, cur.sSk, c.s, o.userPk, x.pq !== undefined ? pqKemOf(x.pq) : pqKem);
    },
    drop() {
      cur.sSk = null;
    }
  };
}

async function legSealer(botSk, userPk, pq) {
  var minted = await sealCert({ botSk: botSk, userPk: userPk });
  return makeSealer({ cert: minted.cert, sSk: minted.sSk, userPk: userPk, pq: pq, botSk: botSk });
}

function chanLegHooks(env, botSk, u, run, pq, ctl) {
  var st = { k: null, sent: null, c: typeof ctl === "string" && HEX64.test(ctl) ? hexToBytes(ctl) : randomBytes(32) };
  return {
    run: run,
    user: u,
    leg: true,
    pq: pq || null,
    cipher: chanCipher(st.c, run, u, "s2c"),
    ctl: function () { return bytesToHex(st.c); },
    resumeKey: function () {
      if (!st.k) st.k = newResumeKey();
      return { id: resumeId(st.k) };
    },
    resumeSeal: async function (r, state) {
      if (!st.k) st.k = newResumeKey();
      return resumeSeal({ k: st.k, run: run, userPk: u, state: await chanResumePack(state) });
    },
    resumeDrop: function () {
      if (st.k) { st.k.fill(0); st.k = null; }
    },
    parkedId: function () { return st.sent; },
    finish: async function (obj) {
      var text = obj && obj.event && typeof obj.event.chanText === "string" ? obj.event.chanText : "";
      var pending = obj ? obj.pendingTool : null;
      var parks = !!(pending && st.k);
      var meta = pick(obj, META_FIELDS);
      if (pending && !parks) meta.pendingTool = pending;
      if (obj && obj.background) meta.background = bgInfo(obj.background);
      var wrap = null;
      var carried = false;
      if (obj && obj.event && botSk) {
        var sealer = await legSealer(botSk, u, pq);
        var phase = parks ? "park" : "done";
        wrap = await sealFitting({
          env: env, u: u, sealer: sealer, run: run, phase: phase, obj: obj, meta: meta, text: text, pending: pending, parks: parks,
          base: { resume: st.k ? bytesToHex(st.k) : undefined, ask: parks ? askOf(pending) : undefined }
        });
        sealer.drop();
        if (st.k) { st.sent = resumeId(st.k); carried = true; st.k.fill(0); st.k = null; }
        await chanWrapPut(env, u, run, phase, wrap);
      }
      var body = pick(obj, CONTENT_FREE);
      body.run = run;
      body.phase = parks ? "park" : "done";
      if (wrap) body.event = wrap;
      if (carried) body.resumable = true;
      if (obj && obj.background) body.background = bgInfo(obj.background);
      return body;
    }
  };
}

function snapshotTo(ledger, ref) {
  if (!ref.c || !ledger) return;
  var body = JSON.stringify({ draft: ref.draft, seq: ref.seq, plan: ref.plan, steps: ref.steps.slice(-CHAN_STEPS_MAX), n: ref.stepN || ref.steps.length });
  var blob = chanCipher(ref.c, ref.run, ref.u, "s2c").seal(body);
  if (!blob) return;
  try {
    var p = ledger({ op: "side-put", keys: ["cs:" + ref.u + ":" + ref.run], side: { b: blob }, ttl: CHAN_SNAPSHOT_TTL_S });
    if (p && p.then) p.then(function () { }, function () { });
  } catch (e) { }
}

function legFailure(data, status) {
  var info = pick(data, CONTENT_FREE);
  if (data && typeof data.error === "string") info.message = data.error;
  if (data && data.team === true) info.team = true;
  if (data && data.capExceeded === true) {
    info.capExceeded = true;
    if (Number.isFinite(Number(data.maxCost))) info.maxCost = Number(data.maxCost);
  }
  return { code: status === 402 || (data && data.noCredits) ? "credits" : (status === 429 ? "rate" : "failed"), info: info };
}

function legDone(data) {
  var done = pick(data, CONTENT_FREE);
  if (data && data.background) done.background = data.background;
  return done;
}

function agentWants(body) {
  if (!body || typeof body !== "object") return false;
  if (body.git && typeof body.git === "object") return true;
  if (Array.isArray(body.repos) && body.repos.length > 0) return true;
  if (body.research === true || (body.research && typeof body.research === "object")) return true;
  return !!(body.team && typeof body.team === "object" && !Array.isArray(body.team) && Number(body.team.workers) > 0);
}

function agentTurn(turn) {
  if (!turn) return null;
  return {
    rumor: turn.rumor,
    history: turn.history || [],
    summary: typeof turn.summary === "string" ? turn.summary : "",
    fold: turn.fold || [],
    attachments: turn.attachments || [],
    pq: typeof turn.pq === "string" ? turn.pq : null,
    resumed: !!turn.resumed
  };
}

async function chanAgentLeg(o) {
  var env = o.env;
  var job = o.job || {};
  var u = String(job.u || "");
  var run = String(job.run || "");
  if (!HEX64.test(u) || !RUN_ID.test(run) || typeof job.c !== "string" || !HEX64.test(job.c)) throw new Error("malformed job");
  var side = function (key, value, ttl) {
    if (!o.ledger) return Promise.resolve();
    return Promise.resolve().then(function () { return o.ledger({ op: "side-put", keys: [key + ":" + u + ":" + run], side: value, ttl: ttl }); }).catch(function () { });
  };
  var ref = {
    run: run, u: u, c: hexToBytes(job.c), k: null,
    resumeK: typeof job.resumeK === "string" && HEX64.test(job.resumeK) ? hexToBytes(job.resumeK) : null,
    resumeTaken: job.resumeTaken || null,
    pq: typeof job.pq === "string" ? job.pq : null,
    draft: "", seq: 0, plan: null, steps: [], phase: "live"
  };
  var peers = job.peers && typeof job.peers === "object" ? job.peers : {};
  var turn = agentTurn(job.turn);
  if (turn) turn.setSummary = function (text, upto) { ref.summaryOut = text; ref.summaryUpto = upto; };
  var sealer = await legSealer(o.botSk, u, ref.pq);
  var hooks = legHooksOf({
    env: env, ledger: o.ledger, ref: ref, sealer: sealer, extra: turn ? { turn: turn } : {},
    peer: function (r) { return typeof peers[r] === "string" && HEX64.test(peers[r]) ? hexToBytes(peers[r]) : null; }
  });
  var beatMs = o.beatMs || CHAN_TIMING.beatMs;
  await side("cl", { at: Date.now() }, CHAN_TIMING.aliveS);
  var timer = setInterval(function () { side("cl", { at: Date.now() }, CHAN_TIMING.aliveS); }, beatMs);
  var data = null;
  var status = 500;
  try {
    var res = null;
    try { res = await o.call(hooks, Object.assign({}, job.body || {})); } catch (e) { res = null; }
    try { data = res ? await res.json() : null; } catch (e) { data = null; }
    status = res ? res.status : 500;
    if (data && data.event && data.phase) {
      await side("cf", { info: legDone(data) }, CHAN_TIMING.keepS);
    } else {
      var failed = legFailure(data, status);
      console.warn("agent leg ended without a reply: status " + status + ", " + failed.code + (data && data.pendingInvalid ? ", the answer did not fit the waiting question" : "") + (data && data.expired ? ", its continuation was gone" : ""));
      await side("cf", failed, CHAN_TIMING.keepS);
      await chanRunPut(env, u, run, "failed", null);
    }
  } finally {
    clearInterval(timer);
    if (ref.c) { ref.c.fill(0); ref.c = null; }
    if (ref.resumeK) { ref.resumeK.fill(0); ref.resumeK = null; }
    await side("cl", { at: 0, over: true }, 1);
  }
  return { status: status, data: data };
}

function legHooksOf(x) {
  var env = x.env;
  var ref = x.ref;
  var sealer = x.sealer;
  var fanout = function (r, type, obj) { if (x.emit) x.emit(type, obj); };
  var snapshot = function (r) { snapshotTo(x.ledger, r); };
  var pump = draftPump(function (text, seq) {
    ref.draft = text;
    ref.seq = seq;
    fanout(ref, TYPES.DRAFT, { run: ref.run, seq: seq, text: text });
    snapshot(ref);
  });
  return Object.assign({
    run: ref.run,
    user: ref.u,
    pq: ref.pq,
    resumeTaken: ref.resumeTaken || null,
    cipher: chanCipher(ref.c, ref.run, ref.u, "s2c"),
    ctl: function () { return ref.c ? bytesToHex(ref.c) : null; },
    peer: function (run) {
      var c = x.peer ? x.peer(run) : null;
      return c ? chanCipher(c, run, ref.u, "c2s") : null;
    },
    draft: function () { return pump; },
    step: function (step) {
      if (!step || typeof step !== "object") return;
      if (step.kind === "plan" && Array.isArray(step.items)) {
        ref.plan = step.items;
        fanout(ref, TYPES.PLAN, { run: ref.run, plan: step.items });
      } else {
        ref.steps.push(step);
        ref.stepN = (ref.stepN || 0) + 1;
        if (ref.steps.length > CHAN_STEPS_MAX) ref.steps.shift();
        fanout(ref, TYPES.STEP, { run: ref.run, step: step });
      }
      snapshot(ref);
    },
    resumeKey: function () {
      if (!ref.k) ref.k = newResumeKey();
      return { id: resumeId(ref.k) };
    },
    resumeSeal: async function (run, state) {
      if (!ref.k && !ref.resumeK) ref.k = newResumeKey();
      var packed = await chanResumePack(state);
      return resumeSeal({ k: ref.k || ref.resumeK, run: run, userPk: ref.u, state: packed });
    },
    resumeDrop: function () {
      if (ref.k) { ref.k.fill(0); ref.k = null; }
    },
    resumeOpen: async function (blob) {
      if (!ref.resumeK) return null;
      try { return { state: await chanResumeUnpack(resumeOpen({ k: ref.resumeK, run: ref.run, userPk: ref.u, blob: blob })) }; } catch (e) { return null; }
    },
    finish: async function (obj, status) {
      var text = obj && obj.event && typeof obj.event.chanText === "string" ? obj.event.chanText : "";
      var pending = obj ? obj.pendingTool : null;
      var parks = !!(pending && ref.k);
      var meta = pick(obj, META_FIELDS);
      var more = typeof ref.summaryOut === "string" && ref.summaryOut ? [["nymbot-summary", ref.summaryOut, String(ref.summaryUpto || 0)]] : null;
      var phase = parks ? "park" : "done";
      var wrap = null;
      var carried = false;
      if (obj && obj.event) {
        wrap = await sealFitting({
          env: env, u: ref.u, sealer: sealer, run: ref.run, phase: phase, obj: obj, meta: meta, text: text, pending: pending, parks: parks, more: more,
          base: { resume: ref.k ? bytesToHex(ref.k) : undefined, ask: parks ? askOf(pending) : undefined, pq: ref.pq }
        });
        sealer.drop();
        if (ref.k) { carried = true; ref.k.fill(0); ref.k = null; }
        await chanWrapPut(env, ref.u, ref.run, phase, wrap);
      }
      ref.phase = phase;
      var toBg = !!(obj && obj.background && obj.background.runId && ref.c && !parks);
      if (toBg && x.handoff) x.handoff(ref);
      await chanRunPut(env, ref.u, ref.run, toBg ? "bg" : phase, toBg ? controlId(ref.c) : null);
      if (ref.c) { ref.c.fill(0); ref.c = null; }
      if (x.release) x.release(ref);
      var body = pick(obj, CONTENT_FREE);
      body.run = ref.run;
      body.phase = phase;
      if (wrap) body.event = wrap;
      if (obj && obj.error) body.failed = true;
      if (carried) body.resumable = true;
      if (obj && obj.background) body.background = bgInfo(obj.background);
      return body;
    }
  }, x.extra || {});
}


function askOf(pending) {
  if (!pending || typeof pending !== "object") return null;
  var kind = ASK_KIND[String(pending.kind || "")] || "tool";
  var q = String(pending.id || pending.q || pending.name || kind).slice(0, 256) || kind;
  return [kind, q];
}

function pick(obj, fields) {
  var out = {};
  if (!obj || typeof obj !== "object") return out;
  for (var i = 0; i < fields.length; i++) {
    if (obj[fields[i]] !== undefined) out[fields[i]] = obj[fields[i]];
  }
  return out;
}

function draftPump(push) {
  var pending = null;
  var timer = null;
  var last = 0;
  var closed = false;
  var seq = 0;
  function flush() {
    timer = null;
    if (closed || pending == null) return;
    var t = pending;
    pending = null;
    last = Date.now();
    seq++;
    push(t, seq);
  }
  return {
    push: function (text) {
      if (closed) return;
      pending = String(text || "");
      if (timer) return;
      var wait = Math.max(0, CHAN_DRAFT_EVERY_MS - (Date.now() - last));
      if (!wait) flush();
      else timer = setTimeout(flush, wait);
    },
    reset: function () {
      if (closed) return;
      pending = "";
      flush();
    },
    close: function () {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!closed && pending != null) flush();
      closed = true;
      return Promise.resolve();
    }
  };
}

function chanHistory(list) {
  var out = [];
  if (!Array.isArray(list)) return out;
  for (var i = 0; i < list.length && out.length < 400; i++) {
    var m = list[i];
    if (!m || typeof m.content !== "string" || !m.content) continue;
    var role = m.role === "assistant" || m.role === "bot" ? "assistant" : (m.role === "user" ? "user" : "");
    if (!role) continue;
    out.push({ role: role, content: m.content, at: Number(m.at) || 0 });
  }
  return out;
}

var CHAN_PEERS_MAX = 16;

function chanSocket(o) {
  var env = o.env;
  var chans = new Map();
  var sockKey = null;
  var closed = false;
  var legs = 0;
  var me = {};

  function raw(arr) {
    if (!closed) o.send(arr);
  }

  function out(ch, type, obj) {
    if (!ch.state || ch.state.dead) return false;
    var bytes = obj instanceof Uint8Array ? obj : utf8ToBytes(JSON.stringify(obj));
    try {
      if (bytes.length <= MAX_BODY) {
        raw(["CHAN", ch.n, encodeFrame(sealFrame(ch.state, type, bytes))]);
        return true;
      }
      for (var at = 0; at < bytes.length; at += MAX_BODY) {
        var part = bytes.subarray(at, Math.min(bytes.length, at + MAX_BODY));
        raw(["CHAN", ch.n, encodeFrame(sealFrame(ch.state, type, part, { more: at + MAX_BODY < bytes.length }))]);
      }
      return true;
    } catch (e) {
      drop(ch);
      return false;
    }
  }

  function drop(ch) {
    ch.closed = true;
    if (ch.joinedC) {
      Object.keys(ch.joinedC).forEach(function (r) { ch.joinedC[r].fill(0); });
      ch.joinedC = null;
    }
    if (ch.secret) dropSeal(ch.secret);
    if (ch.sealer) ch.sealer.drop();
    chans.delete(ch.n);
  }

  function abort(ch, code) {
    out(ch, TYPES.ABORT, { code: code });
    drop(ch);
  }

  function runsOf(ch) {
    return ch.runs;
  }

  function fanout(ref, type, obj) {
    ref.watchers.forEach(function (w) {
      if (w.closed || !w.emit || !w.emit(type, obj)) ref.watchers.delete(w);
    });
  }

  function snapshot(ref) {
    snapshotTo(o.ledger, ref);
  }

  function hooksFor(ch, ref, sealer, extra) {
    return legHooksOf({
      env: env, ledger: o.ledger, ref: ref, sealer: sealer, extra: extra,
      emit: function (type, obj) { fanout(ref, type, obj); },
      peer: function (run) {
        var other = LIVE.get(liveKey(ref.u, run));
        var c = other && other.c ? other.c : null;
        if (!c) chans.forEach(function (x) { if (!c && x.u === ref.u && x.joinedC && x.joinedC[run]) c = x.joinedC[run]; });
        return c;
      },
      handoff: function (r) {
        r.watchers.forEach(function (w) {
          if (w.closed) return;
          w.joinedC = w.joinedC || {};
          if (w.joinedC[r.run]) w.joinedC[r.run].fill(0);
          w.joinedC[r.run] = r.c.slice();
        });
      },
      release: function (r) { LIVE.delete(liveKey(r.u, r.run)); }
    });
  }

  async function startRun(ch, run, mode, turn) {
    var c = randomBytes(32);
    var ref = LIVE.get(liveKey(ch.u, run));
    if (ref && ref.c && mode === "turn") {
      out(ch, TYPES.ERROR, { run: run, code: "busy" });
      return null;
    }
    ref = { run: run, u: ch.u, c: c, k: null, resumeK: null, pq: turn && typeof turn.pq === "string" ? turn.pq : null, watchers: new Set([ch]), draft: "", seq: 0, plan: null, steps: [], phase: "live", home: me };
    LIVE.set(liveKey(ch.u, run), ref);
    ch.runs.add(run);
    try {
      ch.sealer = ch.sealer || makeSealer({ cert: ch.cert, sSk: ch.secret.sSk, userPk: ch.u, pq: ref.pq, botSk: o.botSk });
      var live = await ch.sealer.wrap(run, "live", { ctl: bytesToHex(c), pq: ref.pq });
      await chanRunPut(env, ch.u, run, "live", controlId(c));
      await chanWrapPut(env, ch.u, run, "live", live);
    } catch (e) {
      if (LIVE.get(liveKey(ch.u, run)) === ref) LIVE.delete(liveKey(ch.u, run));
      ch.runs.delete(run);
      c.fill(0);
      throw e;
    }
    out(ch, TYPES.ACCEPT, { run: run, wrap: live });
    return ref;
  }

  function sideTell(keys, side, ttl) {
    if (!o.ledger) return;
    try {
      var p = o.ledger({ op: "side-put", keys: keys, side: side, ttl: ttl });
      if (p && p.then) p.then(function () { }, function () { });
    } catch (e) { }
  }

  function legBeat(ref) {
    var key = "cl:" + ref.u + ":" + ref.run;
    sideTell([key], { at: Date.now() }, CHAN_TIMING.aliveS);
    var timer = setInterval(function () {
      sideTell([key], { at: Date.now() }, CHAN_TIMING.aliveS);
      fanout(ref, TYPES.STEP, { run: ref.run });
    }, CHAN_TIMING.beatMs);
    return function () {
      clearInterval(timer);
      sideTell([key], { at: 0, over: true }, 1);
    };
  }

  async function runLeg(ch, ref, body, extra) {
    if (o.agent && agentWants(body)) {
      var sent = await agentLeg(ch, ref, body, extra);
      if (sent) return sent;
    }
    legs++;
    var rest = legBeat(ref);
    try {
      return await runLegHeld(ch, ref, body, extra);
    } finally {
      legs--;
      rest();
    }
  }

  async function agentLeg(ch, ref, body, extra) {
    var peers = {};
    LIVE.forEach(function (other) {
      if (other !== ref && other.u === ref.u && other.c) peers[other.run] = bytesToHex(other.c);
    });
    if (ch.joinedC) Object.keys(ch.joinedC).forEach(function (r) { if (!peers[r] && r !== ref.run && ch.joinedC[r]) peers[r] = bytesToHex(ch.joinedC[r]); });
    var job = {
      run: ref.run,
      u: ref.u,
      c: bytesToHex(ref.c),
      resumeK: ref.resumeK ? bytesToHex(ref.resumeK) : null,
      resumeTaken: ref.resumeTaken || null,
      pq: ref.pq,
      body: body,
      turn: agentTurn(extra && extra.turn),
      peers: peers,
      leg: bytesToHex(randomBytes(16))
    };
    var beat = async function () {
      if (!o.ledger) return;
      try { await o.ledger({ op: "side-put", keys: ["cl:" + ref.u + ":" + ref.run], side: { at: Date.now() }, ttl: CHAN_TIMING.aliveS }); } catch (e) { }
    };
    var start = async function () {
      await beat();
      var starting = setInterval(beat, CHAN_TIMING.beatMs);
      try { return await o.agent(job); } catch (e) { return null; } finally { clearInterval(starting); }
    };
    var took = await start();
    if (!took || !(took.ok || took.running)) return null;
    return await agentRelay(ch, ref, async function () {
      job.leg = bytesToHex(randomBytes(16));
      job.stale = true;
      var again = await start();
      return !!(again && (again.ok || again.running));
    });
  }

  async function agentRelay(ch, ref, again) {
    var c = ref.c.slice();
    var keep = ref.c.slice();
    ch.joinedC = ch.joinedC || {};
    if (ch.joinedC[ref.run]) ch.joinedC[ref.run].fill(0);
    ch.joinedC[ref.run] = c;
    ch.runs.add(ref.run);
    try {
      await pollJoined(ch, ref.run, c, { all: true, again: again });
      var row = await chanRunGet(env, ref.u, ref.run);
      if (row && row.phase === "bg" && !closed && chans.has(ch.n)) {
        if (ch.joinedC[ref.run]) ch.joinedC[ref.run].fill(0);
        ch.joinedC[ref.run] = keep;
        keep = null;
      }
    } finally {
      if (keep) keep.fill(0);
      if (ref.c) { ref.c.fill(0); ref.c = null; }
      if (LIVE.get(liveKey(ref.u, ref.run)) === ref) LIVE.delete(liveKey(ref.u, ref.run));
    }
    return { agent: true };
  }

  async function runLegHeld(ch, ref, body, extra) {
    var hooks = hooksFor(ch, ref, ch.sealer, extra);
    var started = Date.now();
    var res;
    try {
      res = await o.call(hooks, body);
    } catch (e) {
      res = null;
    }
    var data = null;
    try { data = res ? await res.json() : null; } catch (e) { data = null; }
    var status = res ? res.status : 500;
    if (data && data.event && data.phase) {
      fanout(ref, data.phase === "park" ? TYPES.PARK : TYPES.REPLY, { run: ref.run, wrap: data.event, info: legDone(data) });
    } else {
      var failed = legFailure(data, status);
      fanout(ref, TYPES.ERROR, { run: ref.run, code: failed.code, info: failed.info });
      if (ref.c) { ref.c.fill(0); ref.c = null; }
      LIVE.delete(liveKey(ref.u, ref.run));
      await chanRunPut(env, ref.u, ref.run, "failed", null);
    }
    ref.ms = Date.now() - started;
    return data;
  }

  function joinTurnSeals(ch, seals) {
    var bad = function () { return Object.assign(new Error("malformed"), { chanCode: "malformed" }); };
    if (seals.length < 2 || seals.length > TURN_PARTS_MAX) throw bad();
    var got = seals.map(function (s) { return openTurnSeal({ secret: ch.secret, seal: s }); });
    var x = null;
    var at = [];
    for (var i = 0; i < got.length; i++) {
      var tags = got[i].tags;
      var xt = tags.filter(function (tg) { return Array.isArray(tg) && tg[0] === "x"; })[0];
      var pt = tags.filter(function (tg) { return Array.isArray(tg) && tg[0] === "part"; })[0];
      var n = pt ? parseInt(pt[1], 10) : 0;
      if (!xt || !HEX64.test(String(xt[1])) || (x !== null && xt[1] !== x)) throw bad();
      if (!pt || String(pt[2]) !== String(got.length) || !(n >= 1 && n <= got.length) || at[n]) throw bad();
      x = xt[1];
      at[n] = got[i];
    }
    return Object.assign({}, at[1], {
      content: at.slice(1).map(function (r) { return r.content; }).join(""),
      tags: at[1].tags.filter(function (tg) { return !(Array.isArray(tg) && tg[0] === "part"); })
    });
  }

  async function holdPeers(ch, list, run) {
    var want = (Array.isArray(list) ? list : []).filter(function (p) {
      return p && typeof p === "object" && typeof p.run === "string" && p.run !== run;
    }).slice(0, CHAN_PEERS_MAX);
    await Promise.all(want.map(function (p) { return heldBy(ch, { run: p.run, c: p.c }).catch(function () { return false; }); }));
  }

  async function onTurn(ch, t) {
    if (!t || typeof t !== "object") throw Object.assign(new Error("malformed"), { chanCode: "malformed" });
    var rumor = Array.isArray(t.seal) ? joinTurnSeals(ch, t.seal) : openTurnSeal({ secret: ch.secret, seal: t.seal });
    if (!rumor.id) rumor.id = getEventHash(Object.assign({ created_at: 0 }, rumor));
    var x = (rumor.tags || []).filter(function (tg) { return Array.isArray(tg) && tg[0] === "x"; })[0];
    var run = x && HEX64.test(String(x[1])) ? String(x[1]) : String(rumor.id);
    if (!RUN_ID.test(run)) throw Object.assign(new Error("malformed"), { chanCode: "malformed" });
    var ref = await startRun(ch, run, "turn", t);
    if (!ref) return;
    var opts = t.opts && typeof t.opts === "object" && !Array.isArray(t.opts) ? t.opts : {};
    var body = Object.assign({}, opts, { action: "pm", pubkey: ch.u, eventId: String(rumor.id), draft: true });
    delete body.wrap;
    delete body.wraps;
    delete body.history;
    delete body.resume;
    var chanTurn = {
      rumor: rumor,
      history: chanHistory(t.history),
      summary: typeof t.summary === "string" ? t.summary.slice(0, 8000) : "",
      fold: chanHistory(t.fold),
      attachments: Array.isArray(t.attachments) ? t.attachments.slice(0, 32) : [],
      pq: typeof t.pq === "string" ? t.pq : null,
      setSummary: function (text, upto) { ref.summaryOut = text; ref.summaryUpto = upto; }
    };
    await holdPeers(ch, t.peers, run);
    return await runLeg(ch, ref, body, { turn: chanTurn });
  }

  async function onResume(ch, b) {
    if (!b || typeof b.run !== "string" || !RUN_ID.test(b.run) || typeof b.k !== "string" || !HEX64.test(b.k)) {
      throw Object.assign(new Error("malformed"), { chanCode: "malformed" });
    }
    ch.pendingResume = { run: b.run, k: hexToBytes(b.k), pq: typeof b.pq === "string" ? b.pq : null, opts: b.opts && typeof b.opts === "object" && !Array.isArray(b.opts) ? b.opts : {} };
    if (b.go === true) return o.waitUntil(onAnswer(ch, TYPES.RESUME, { run: b.run }).catch(function (e) { abort(ch, codeOf(e)); }));
    return null;
  }

  async function takeResume(ch, run, k) {
    if (!o.ledger) return { _noLedger: true };
    var took = null;
    try { took = await o.ledger({ op: "resume-take", id: resumeId(k), owner: ch.u }); } catch (e) { return { _err: true }; }
    if (took && took._noLedger) return took;
    if (took && took.error) return { _err: true };
    if (!took || !took.ok || !took.state) return null;
    var opened = null;
    try { opened = await chanResumeUnpack(resumeOpen({ k: k, run: run, userPk: ch.u, blob: took.state })); } catch (e) { return null; }
    if (opened && (opened.pending || opened.mcpQueue)) took.ttl = Math.floor(ASK_WAIT_MS / 1000);
    return took;
  }

  async function onAnswer(ch, type, b) {
    var pr = ch.pendingResume;
    if (!b || typeof b.run !== "string") throw Object.assign(new Error("malformed"), { chanCode: "malformed" });
    if (!pr || pr.run !== b.run) {
      var live = LIVE.get(liveKey(ch.u, b.run));
      var watching = !!(live && live.watchers.has(ch));
      if (watching && type === TYPES.APPROVE && b.kind !== "plan") {
        return await control(ch, { action: b.ok ? "pm-steer" : "pm-cancel", replyTo: b.run, text: b.ok ? "Approved." : undefined });
      }
      var decision = type === TYPES.ANSWER || b.kind === "plan";
      var pid = String(type === TYPES.ANSWER ? b.q || "" : b.id || "");
      if (decision && (watching || await heldBy(ch, b))) {
        var answered = await control(ch, pendingBody(type, b), pid);
        if (answered && answered.ok) out(ch, TYPES.ACCEPT, { run: b.run, wrap: null, answered: pid });
        return answered;
      }
      out(ch, TYPES.ERROR, failFrame(b.run, "no-run", decision ? pid : null));
      return null;
    }
    ch.pendingResume = null;
    var took = await takeResume(ch, b.run, pr.k);
    if (!took || took._err) {
      pr.k.fill(0);
      out(ch, TYPES.ERROR, { run: b.run, code: took ? "failed" : "no-run" });
      return null;
    }
    var ref = null;
    try {
      ref = await startRun(ch, b.run, "resume", { pq: pr.pq });
    } catch (e) {
      if (!took._noLedger) {
        try { await o.ledger({ op: "resume-put", id: resumeId(pr.k), owner: ch.u, state: took.state, ttl: took.ttl }); } catch (e2) { }
      }
      pr.k.fill(0);
      out(ch, TYPES.ERROR, { run: b.run, code: "failed" });
      return null;
    }
    if (!ref) return null;
    ref.resumeK = pr.k;
    ref.resumeTaken = took;
    if (!took._noLedger) sideTell(["cr:" + ch.u + ":" + b.run], { id: resumeId(pr.k), state: took.state, ttl: took.ttl || 0 }, CHAN_TIMING.keepS);
    var body = Object.assign({}, pr.opts, { action: "pm", pubkey: ch.u, resume: resumeId(pr.k), draft: true });
    delete body.wrap;
    delete body.wraps;
    delete body.history;
    delete body.eventId;
    var text = "";
    if (type === TYPES.RESUME) {
      text = "Carry on.";
    } else if (type === TYPES.ANSWER) {
      body.pendingAnswer = { id: String(b.q || ""), answers: b.answer };
      text = typeof b.text === "string" && b.text ? b.text : (typeof b.answer === "string" ? b.answer : JSON.stringify(b.answer || ""));
    } else if (b.kind === "plan") {
      var decided = b.decision === "approve" || b.decision === "reject" || b.decision === "revise" ? b.decision : (b.ok ? "approve" : "reject");
      body.pendingAnswer = { id: String(b.id || ""), decision: decided, edits: b.edits };
      text = b.ok ? "Approved." : "Declined.";
    } else if (b.kind === "tool") {
      if (b.ok) body.runApprove = String(b.id || "");
      else body.runDecline = String(b.id || "");
      text = b.ok ? "Approved." : "Declined.";
    } else {
      if (b.ok) body.mcpApprove = String(b.id || "");
      else body.mcpDecline = String(b.id || "");
      text = b.ok ? "Approved." : "Declined.";
    }
    var msgId = bytesToHex(randomBytes(32));
    var rumor = { kind: 14, pubkey: ch.u, created_at: nowSec(), tags: [["x", msgId]], content: text.slice(0, 20000) };
    rumor.id = getEventHash(rumor);
    body.eventId = rumor.id;
    var data = await runLeg(ch, ref, body, { turn: { rumor: rumor, history: [], summary: "", fold: [], attachments: [], pq: pr.pq, resumed: true, setSummary: function () { } } });
    if (ref.resumeK) { ref.resumeK.fill(0); ref.resumeK = null; }
    pr.k.fill(0);
    return data;
  }

  async function heldBy(ch, b) {
    if (ch.joinedC && ch.joinedC[b.run]) return true;
    if (typeof b.c !== "string" || !HEX64.test(b.c) || !RUN_ID.test(b.run)) return false;
    var c = hexToBytes(b.c);
    var row = await chanRunGet(env, ch.u, b.run);
    if (!row || !row.ctl_id || row.ctl_id !== controlId(c) || (row.phase !== "live" && row.phase !== "bg")) {
      c.fill(0);
      return false;
    }
    ch.joinedC = ch.joinedC || {};
    ch.joinedC[b.run] = c;
    ch.runs.add(b.run);
    return true;
  }

  function pendingBody(type, b) {
    var body = { action: "pm-answer", replyTo: b.run, runId: b.run };
    if (type === TYPES.ANSWER) {
      body.pendingId = String(b.q || "");
      if (Array.isArray(b.answer) && !b.answer.length) body.skipped = true;
      else body.answers = b.answer;
      return body;
    }
    body.pendingId = String(b.id || "");
    body.decision = b.decision === "approve" || b.decision === "reject" || b.decision === "revise" ? b.decision : (b.ok ? "approve" : "reject");
    if (b.edits) body.edits = b.edits;
    return body;
  }

  function failFrame(run, code, refused) {
    return refused == null ? { run: run, code: code } : { run: run, code: code, refused: refused };
  }

  async function control(ch, body, refused) {
    var ref = LIVE.get(liveKey(ch.u, body.replyTo));
    var c = ref && ref.c ? ref.c : (ch.joinedC && ch.joinedC[body.replyTo]) || null;
    if (!c && body.action !== "pm-cancel") {
      out(ch, TYPES.ERROR, failFrame(body.replyTo, "no-run", refused));
      return null;
    }
    var hooks = { run: body.replyTo, user: ch.u, cipher: chanCipher(c, body.replyTo, ch.u, "c2s"), control: true };
    var res = await o.call(hooks, Object.assign({ pubkey: ch.u }, body));
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res || res.status >= 400) {
      out(ch, TYPES.ERROR, failFrame(body.replyTo, refused === "steer" ? steerCode(res, data) : (res && res.status === 404 ? "no-run" : "failed"), refused));
      return null;
    }
    return data;
  }

  function steerCode(res, data) {
    if (!res) return "failed";
    if (res.status === 404) return "no-run";
    if (res.status === 409) return data && data.final === true ? "final" : "finished";
    if (res.status === 413) return "long";
    if (res.status === 429) return "rate";
    return "failed";
  }

  async function steerOn(ch, b) {
    var data = await control(ch, { action: "pm-steer", replyTo: b.run, text: b.text }, "steer");
    if (data) out(ch, TYPES.ACCEPT, { run: b.run, wrap: null, steered: data && typeof data.id === "string" ? data.id : "" });
    return data;
  }

  async function onJoin(ch, b) {
    if (!b || typeof b.run !== "string" || !RUN_ID.test(b.run) || typeof b.c !== "string" || !HEX64.test(b.c)) {
      throw Object.assign(new Error("malformed"), { chanCode: "malformed" });
    }
    var c = hexToBytes(b.c);
    var want = controlId(c);
    var ref = LIVE.get(liveKey(ch.u, b.run));
    if (ref && ref.c && ref.home === me && controlId(ref.c) === want) {
      ref.watchers.add(ch);
      ch.runs.add(b.run);
      out(ch, TYPES.ACCEPT, { run: b.run, wrap: null });
      if (ref.plan) out(ch, TYPES.PLAN, { run: b.run, plan: ref.plan });
      if (ref.draft) out(ch, TYPES.DRAFT, { run: b.run, seq: ref.seq, text: ref.draft });
      return;
    }
    var row = await chanRunGet(env, ch.u, b.run);
    if (!row || !row.ctl_id || row.ctl_id !== want || (row.phase !== "live" && row.phase !== "bg")) {
      c.fill(0);
      out(ch, TYPES.ERROR, { run: b.run, code: "no-run" });
      return;
    }
    ch.joinedC = ch.joinedC || {};
    if (ch.joinedC[b.run]) ch.joinedC[b.run].fill(0);
    ch.joinedC[b.run] = c;
    ch.runs.add(b.run);
    out(ch, TYPES.ACCEPT, { run: b.run, wrap: null });
    if (row.phase === "live") pollJoined(ch, b.run, c);
  }

  function pollJoined(ch, run, c, opt) {
    var seenSeq = -1;
    var seenPlan = "";
    var seenSteps = opt && opt.all ? 0 : -1;
    var quietFrom = 0;
    var pinged = Date.now();
    var rerun = opt && opt.again ? opt.again : null;
    var lost = async function () {
      if (!o.ledger) return false;
      var mark = null;
      try { mark = await o.ledger({ op: "side-get", key: "cl:" + ch.u + ":" + run }); } catch (e) { return false; }
      if (!mark || mark._noLedger || mark.error || !Object.prototype.hasOwnProperty.call(mark, "side")) return false;
      var fresh = !!(mark.side && !mark.side.over && !(Number(mark.side.at) > 0 && Date.now() - Number(mark.side.at) > CHAN_TIMING.aliveS * 1000));
      if (fresh) {
        quietFrom = 0;
        if (Date.now() - pinged >= CHAN_TIMING.beatMs) {
          pinged = Date.now();
          out(ch, TYPES.STEP, { run: run });
        }
        return false;
      }
      if (!quietFrom) quietFrom = Date.now();
      if (Date.now() - quietFrom < CHAN_TIMING.deadMs) return false;
      var row = await chanRunGet(env, ch.u, run);
      if (!row || row.phase !== "live") return false;
      if (rerun) {
        var start = rerun;
        rerun = null;
        console.warn("channel leg lost: its container stopped without storing a reply; starting it once more");
        if (await start()) {
          quietFrom = 0;
          return false;
        }
      }
      await chanRunPut(env, ch.u, run, "failed", null);
      var tried = null;
      try { tried = await o.ledger({ op: "side-get", key: "cx:" + ch.u + ":" + run }); } catch (e) { tried = null; }
      var again = !(tried && tried.side && tried.side.n);
      console.warn("channel leg lost: its worker stopped without storing a reply; the run is marked failed" + (again ? " and its continuation put back once" : " and not put back again"));
      if (again) {
        try {
          await o.ledger({ op: "side-put", keys: ["cx:" + ch.u + ":" + run], side: { n: 1 }, ttl: CHAN_TIMING.keepS });
          var kept = await o.ledger({ op: "side-get", key: "cr:" + ch.u + ":" + run });
          var held = kept && kept.side;
          if (held && typeof held.id === "string" && held.state) {
            await o.ledger({ op: "resume-put", id: held.id, owner: ch.u, state: held.state, ttl: held.ttl || undefined });
          }
        } catch (e) { }
      }
      out(ch, TYPES.ERROR, { run: run, code: "failed", info: { message: CHAN_LOST_TEXT } });
      return true;
    };
    var tick = async function () {
      var snap = null;
      if (o.ledger) {
        try {
          var got = await o.ledger({ op: "side-get", key: "cs:" + ch.u + ":" + run });
          var blob = got && got.side && got.side.b;
          snap = blob ? JSON.parse(controlOpen({ c: c, dir: "s2c", run: run, userPk: ch.u, blob: blob })) : null;
        } catch (e) { snap = null; }
      }
      if (snap) {
        var planText = JSON.stringify(snap.plan || null);
        if (snap.plan && planText !== seenPlan) { seenPlan = planText; out(ch, TYPES.PLAN, { run: run, plan: snap.plan }); }
        var steps = Array.isArray(snap.steps) ? snap.steps : [];
        var total = Math.max(steps.length, Math.floor(Number(snap.n)) || 0);
        if (seenSteps < 0) seenSteps = Math.max(0, total - 1);
        if (total < seenSteps) seenSteps = 0;
        for (var i = Math.max(0, steps.length - (total - seenSteps)); i < steps.length; i++) out(ch, TYPES.STEP, { run: run, step: steps[i] });
        seenSteps = total;
        if (Number(snap.seq) > seenSeq) { seenSeq = Number(snap.seq); out(ch, TYPES.DRAFT, { run: run, seq: snap.seq, text: snap.draft }); }
      }
      var row = await chanRunGet(env, ch.u, run);
      if (row && row.phase !== "live") {
        var wraps = await chanWrapsGet(env, ch.u, run);
        var last = wraps.length ? wraps[wraps.length - 1] : null;
        var fin = null;
        if (o.ledger) {
          try { fin = await o.ledger({ op: "side-get", key: "cf:" + ch.u + ":" + run }); } catch (e) { fin = null; }
        }
        fin = fin && fin.side && typeof fin.side === "object" ? fin.side : null;
        var info = fin && fin.info && typeof fin.info === "object" ? fin.info : null;
        if (last && (last.phase === "done" || last.phase === "park")) {
          var ok = { run: run, wrap: last.wrap };
          if (info) ok.info = info;
          out(ch, last.phase === "park" ? TYPES.PARK : TYPES.REPLY, ok);
        } else {
          var bad = { run: run, code: fin && (fin.code === "credits" || fin.code === "rate") ? fin.code : "failed" };
          if (info) bad.info = info;
          out(ch, TYPES.ERROR, bad);
        }
        return true;
      }
      if (row && await lost()) return true;
      return false;
    };
    var loop = async function () {
      var ended = false;
      try {
        while (!closed && chans.has(ch.n) && ch.state && !ch.state.dead && nowSec() < ch.state.exp) {
          if (await tick()) { ended = true; break; }
          await new Promise(function (r) { setTimeout(r, CHAN_JOIN_POLL_MS); });
        }
        if (!ended) console.log("channel stopped following a run before it ended: " + (closed || !chans.has(ch.n) ? "the socket closed" : ch.state && ch.state.dead ? "the channel died" : "the channel expired"));
      } catch (e) {
        console.warn("channel stopped following a run: " + String((e && e.name) || "Error").slice(0, 60));
        throw e;
      } finally {
        c.fill(0);
        if (ch.joinedC && ch.joinedC[run] === c) delete ch.joinedC[run];
      }
    };
    var going = loop();
    o.waitUntil(going);
    return going;
  }

  async function dispatch(ch, type, body) {
    var b = null;
    if (type !== TYPES.ATTACH) {
      try { b = JSON.parse(new TextDecoder().decode(body)); } catch (e) { throw Object.assign(new Error("malformed"), { chanCode: "malformed" }); }
    }
    switch (type) {
      case TYPES.TURN: return o.waitUntil(onTurn(ch, b).catch(function (e) { abort(ch, codeOf(e)); }));
      case TYPES.RESUME: return await onResume(ch, b);
      case TYPES.ANSWER:
      case TYPES.APPROVE: return o.waitUntil(onAnswer(ch, type, b).catch(function (e) { abort(ch, codeOf(e)); }));
      case TYPES.JOIN: return await onJoin(ch, b);
      case TYPES.STEER:
        if (!b || typeof b.run !== "string" || typeof b.text !== "string") throw Object.assign(new Error("malformed"), { chanCode: "malformed" });
        return await steerOn(ch, b);
      case TYPES.CANCEL:
        if (!b || typeof b.run !== "string") throw Object.assign(new Error("malformed"), { chanCode: "malformed" });
        return await control(ch, { action: "pm-cancel", replyTo: b.run });
      case TYPES.ATTACH: return null;
      case TYPES.CLOSE:
        out(ch, TYPES.CLOSE, {});
        drop(ch);
        return null;
      case TYPES.ABORT:
        drop(ch);
        return null;
      default: throw Object.assign(new Error("type"), { chanCode: "type" });
    }
  }

  async function onOpen(hello, auth) {
    var n = hello && typeof hello.n === "string" ? hello.n : "";
    if (!HEX64.test(n)) { raw(["CHAN_ERR", n, "malformed"]); return; }
    if (chans.has(n)) { raw(["CHAN_ERR", n, "malformed"]); return; }
    if (chans.size >= CHAN_MAX_PER_SOCKET) { raw(["CHAN_ERR", n, "busy"]); return; }
    if (!o.botSk) { raw(["CHAN_ERR", n, "unavailable"]); return; }
    try {
      verifyHello(hello, auth, o.url);
    } catch (e) {
      raw(["CHAN_ERR", n, codeOf(e)]);
      return;
    }
    if (sockKey && sockKey !== hello.u) { raw(["CHAN_ERR", n, "busy"]); return; }
    if (!rateOk(hello.u)) { raw(["CHAN_ERR", n, "rate"]); return; }
    if (o.authFresh && !(await o.authFresh(auth))) { raw(["CHAN_ERR", n, "auth"]); return; }
    var acc;
    try {
      acc = await serverAccept({ hello: hello, authId: auth.id, botSk: o.botSk });
    } catch (e) {
      raw(["CHAN_ERR", n, codeOf(e)]);
      return;
    }
    var made = { n: n, u: hello.u, cert: acc.cert, secret: acc.secret, state: null, rx: null, runs: new Set(), sealer: null, closed: false };
    made.emit = function (type, obj) { return !closed && out(made, type, obj); };
    if (sockKey && sockKey !== hello.u) { raw(["CHAN_ERR", n, "busy"]); return; }
    sockKey = hello.u;
    chans.set(n, made);
    raw(["CHAN_CERT", n, acc.cert]);
  }

  async function onKey(n, ct) {
    var ch = chans.get(n);
    if (!ch) { raw(["CHAN_ERR", n, "malformed"]); return; }
    var kemCt;
    try {
      kemCt = b64uDecode(String(ct || ""));
    } catch (e) {
      kemCt = null;
    }
    try {
      ch.state = (await serverFinish({ secret: ch.secret, kemCt: kemCt })).state;
    } catch (e) {
      raw(["CHAN_ERR", n, codeOf(e)]);
      drop(ch);
    }
  }

  async function onFrame(n, text) {
    var ch = chans.get(n);
    if (!ch || !ch.state) { raw(["CHAN_ERR", n, "malformed"]); return; }
    var f;
    try {
      f = openFrame(ch.state, decodeFrame(text));
    } catch (e) {
      raw(["CHAN_ERR", n, codeOf(e)]);
      drop(ch);
      return;
    }
    if (ch.rx && ch.rx.type !== f.type) { abort(ch, "malformed"); return; }
    if (!ch.rx) ch.rx = { type: f.type, parts: [], size: 0 };
    ch.rx.parts.push(f.body);
    ch.rx.size += f.body.length;
    if (ch.rx.size > CHAN_MESSAGE_MAX) { abort(ch, "oversize"); return; }
    if (f.more) return;
    var whole = ch.rx.parts.length === 1 ? ch.rx.parts[0] : concatBytes.apply(null, ch.rx.parts);
    ch.rx = null;
    try {
      await dispatch(ch, f.type, whole);
    } catch (e) {
      abort(ch, codeOf(e));
    }
  }

  return {
    handles: function (type) {
      return type === "CHAN_OPEN" || type === "CHAN_KEY" || type === "CHAN";
    },
    handle: async function (msg) {
      var type = msg[0];
      if (type === "CHAN_OPEN") return await onOpen(msg[1], msg[2]);
      if (type === "CHAN_KEY") return await onKey(String(msg[1] || ""), msg[2]);
      if (type === "CHAN") return await onFrame(String(msg[1] || ""), msg[2]);
    },
    close: function () {
      closed = true;
      chans.forEach(function (ch) { drop(ch); });
    },
    busy: function () { return legs > 0; },
    get size() { return chans.size; }
  };
}

export {
  CHAN_TIMING,
  CHAN_MAX_PER_SOCKET,
  CHAN_KEEP_MS,
  chanRequired,
  chanSocket,
  chanCipher,
  chanHistory,
  chanWrapsGet,
  chanRunGet,
  chanRunsBg,
  chanRunEnd,
  chanReplyTags,
  chanLegHooks,
  chanAgentLeg,
  legSealer,
  makeSealer,
  resumeId,
  LIVE as CHAN_LIVE
};
