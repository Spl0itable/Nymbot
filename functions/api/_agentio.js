var DB_NAME = /^DB_[A-Z0-9_]{1,40}$/;
var DO_NAMES = { NYM_LEDGER: 1, RUN_DRIVER: 1 };
var SVC_NAMES = { SITE_CHECK: 1 };
var QUEUE_NAMES = { LEG_QUEUE: 1 };
var META_MAX = 64 * 1024;

function b64(bytes) {
  var bin = "";
  for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function unb64(s) {
  var bin = atob(s);
  var out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function ioPack(v) {
  if (v instanceof Uint8Array) return { $b: b64(v) };
  if (v instanceof ArrayBuffer) return { $b: b64(new Uint8Array(v)) };
  if (ArrayBuffer.isView(v)) return { $b: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
  if (Array.isArray(v)) return v.map(ioPack);
  if (v && typeof v === "object") {
    var o = {};
    Object.keys(v).forEach(function (k) { o[k] = ioPack(v[k]); });
    return o;
  }
  return v;
}

function ioUnpack(v) {
  if (Array.isArray(v)) return v.map(ioUnpack);
  if (v && typeof v === "object") {
    var keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === "$b" && typeof v.$b === "string") return unb64(v.$b);
    var o = {};
    keys.forEach(function (k) { o[k] = ioUnpack(v[k]); });
    return o;
  }
  return v;
}

function metaOut(meta) {
  return b64(new TextEncoder().encode(JSON.stringify(meta))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function metaIn(s) {
  if (typeof s !== "string" || !s || s.length > META_MAX) return null;
  var std = s.replace(/-/g, "+").replace(/_/g, "/");
  while (std.length % 4) std += "=";
  try { return JSON.parse(new TextDecoder().decode(unb64(std))); } catch (e) { return null; }
}

function reply(kind, body, status) {
  var headers = { "x-io": kind, "Cache-Control": "no-store" };
  if (kind === "json" || kind === "throw") headers["Content-Type"] = "application/json";
  return new Response(body, { status: status || 200, headers: headers });
}

function thrown(e) {
  return reply("throw", JSON.stringify({ name: String((e && e.name) || "Error").slice(0, 80), message: String((e && e.message) || e || "failed").slice(0, 4000) }));
}

function cleanHeaders(list) {
  var h = new Headers();
  if (Array.isArray(list)) list.forEach(function (p) { if (Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "string") { try { h.append(p[0], p[1]); } catch (e) { } } });
  return h;
}

function d1Of(env, meta) {
  var name = String(meta.db || "");
  var db = DB_NAME.test(name) ? env[name] : null;
  if (!db || typeof db.prepare !== "function") return null;
  if (typeof meta.session === "string" && typeof db.withSession === "function") {
    try { db = db.withSession(meta.session); } catch (e) { }
  }
  return db;
}

function stmtOf(db, sql, params) {
  var st = db.prepare(String(sql));
  return Array.isArray(params) && params.length ? st.bind.apply(st, params) : st;
}

function doStub(env, meta) {
  var ns = String(meta.ns || "");
  var space = DO_NAMES[ns] ? env[ns] : null;
  if (!space || typeof space.get !== "function") return null;
  var id = null;
  if (typeof meta.id === "string" && typeof space.idFromString === "function") id = space.idFromString(meta.id);
  else if (typeof meta.name === "string" && typeof space.idFromName === "function") id = space.idFromName(meta.name);
  return id ? space.get(id) : null;
}

async function agentIo(env, request) {
  var meta = metaIn(request.headers.get("x-io-op"));
  if (!meta || typeof meta.op !== "string") return reply("throw", JSON.stringify({ name: "Error", message: "bad io request" }), 400);
  try {
    if (meta.op === "ping") return reply("json", JSON.stringify({ v: { pong: true } }), 200);
    if (meta.op === "d1" || meta.op === "batch" || meta.op === "exec") {
      var db = d1Of(env, meta);
      if (!db) return reply("throw", JSON.stringify({ name: "Error", message: "no such database" }), 404);
      var args = ioUnpack(await request.json());
      var out;
      if (meta.op === "batch") {
        out = await db.batch((args.stmts || []).map(function (s) { return stmtOf(db, s.sql, s.params); }));
      } else if (meta.op === "exec") {
        out = await db.exec(String(args.sql));
      } else {
        var st = stmtOf(db, args.sql, args.params);
        var how = args.method;
        if (how === "first") out = args.col != null ? await st.first(String(args.col)) : await st.first();
        else if (how === "all") out = await st.all();
        else if (how === "raw") out = args.opts ? await st.raw(args.opts) : await st.raw();
        else out = await st.run();
      }
      return reply("json", JSON.stringify({ v: ioPack(out === undefined ? null : out) }));
    }
    if (meta.op === "do" || meta.op === "svc") {
      var target = meta.op === "do" ? doStub(env, meta) : (SVC_NAMES[meta.name] && env[meta.name] && typeof env[meta.name].fetch === "function" ? env[meta.name] : null);
      if (!target) return reply("throw", JSON.stringify({ name: "Error", message: "no such binding" }), 404);
      var method = String(meta.method || "GET").toUpperCase();
      var init = { method: method, headers: cleanHeaders(meta.headers) };
      if (method !== "GET" && method !== "HEAD") init.body = meta.text ? await request.text() : await request.arrayBuffer();
      var res = await target.fetch(String(meta.url), init);
      var h = new Headers(res.headers);
      h.set("x-io", "pass");
      h.set("x-io-status", String(res.status));
      return new Response(res.body, { status: 200, headers: h });
    }
    if (meta.op === "ai") {
      if (!env.AI || typeof env.AI.run !== "function") return reply("throw", JSON.stringify({ name: "Error", message: "AI is not configured" }), 404);
      var a = ioUnpack(await request.json());
      var got = a.options ? await env.AI.run(a.model, a.input, a.options) : await env.AI.run(a.model, a.input);
      if (got && typeof got.getReader === "function") return reply("stream", got);
      if (got instanceof ArrayBuffer || ArrayBuffer.isView(got)) return reply("bytes", got);
      return reply("json", JSON.stringify({ v: ioPack(got === undefined ? null : got) }));
    }
    if (meta.op === "queue") {
      var q = QUEUE_NAMES[meta.name] ? env[meta.name] : null;
      if (!q || typeof q.send !== "function") return reply("throw", JSON.stringify({ name: "Error", message: "no such queue" }), 404);
      var m = ioUnpack(await request.json());
      if (Array.isArray(m.batch) && typeof q.sendBatch === "function") await q.sendBatch(m.batch, m.opts || undefined);
      else await (m.opts ? q.send(m.body, m.opts) : q.send(m.body));
      return reply("json", JSON.stringify({ v: null }));
    }
    return reply("throw", JSON.stringify({ name: "Error", message: "unknown io op" }), 400);
  } catch (e) {
    return thrown(e);
  }
}

function agentBindings(env) {
  var out = {};
  Object.keys(env || {}).forEach(function (k) {
    var v = env[k];
    if (!v || typeof v !== "object") return;
    if (DB_NAME.test(k) && typeof v.prepare === "function") out[k] = "d1";
    else if (DO_NAMES[k] && typeof v.get === "function") out[k] = "do";
    else if (SVC_NAMES[k] && typeof v.fetch === "function") out[k] = "svc";
    else if (QUEUE_NAMES[k] && typeof v.send === "function") out[k] = "queue";
    else if (k === "AI" && typeof v.run === "function") out[k] = "ai";
    else if (k === "RUNNER" && typeof v.fetch === "function") out[k] = "runner";
  });
  return out;
}

function agentStrings(env) {
  var out = {};
  Object.keys(env || {}).forEach(function (k) { if (typeof env[k] === "string" && k !== "RUNNER_SECRET") out[k] = env[k]; });
  return out;
}

var AGENT_START_MS = 45000;
var AGENT_POLL_MS = 1000;
var AGENT_POLL_SLOW_AFTER_MS = 60000;
var AGENT_WAIT_MS = 14 * 60 * 1000;
var AGENT_GRACE_MS = 150000;
var AGENT_STALE_MS = 90000;
var AGENT_TEXT_MAX = 256 * 1024;
var AGENT_KEEP_HEADERS = ["cf-connecting-ip", "user-agent", "origin", "x-forwarded-for", "cf-ipcountry"];

function agentReady(env) {
  return !!(env && env.AGENT_CONTAINER && !env.NYM_IN_AGENT && env.RUNNER && typeof env.RUNNER.fetch === "function" && env.RUNNER_SECRET);
}

function agentOriginOf(env, reqUrl) {
  if (env && typeof env.AGENT_ORIGIN === "string" && /^https:\/\//.test(env.AGENT_ORIGIN)) return env.AGENT_ORIGIN.trim().replace(/\/+$/, "");
  try { return new URL(String(reqUrl)).origin; } catch (e) { return ""; }
}

function agentHeaders(headers) {
  var keep = {};
  AGENT_KEEP_HEADERS.forEach(function (k) {
    var v = headers && typeof headers.get === "function" ? headers.get(k) : null;
    if (v) keep[k] = v;
  });
  return keep;
}

async function agentSend(env, job, reqUrl, headers, waitMs) {
  var origin = agentOriginOf(env, reqUrl);
  if (!origin) return { ok: false };
  var ask;
  try {
    ask = env.RUNNER.fetch("https://runner/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Runner-Secret": String(env.RUNNER_SECRET).trim() },
      body: JSON.stringify({ op: "start", job: job, origin: origin, request: { url: String(reqUrl || origin), headers: agentHeaders(headers) }, env: agentStrings(env), bindings: agentBindings(env) })
    });
  } catch (e) {
    return { ok: false };
  }
  var timer = null;
  var late = new Promise(function (r) { timer = setTimeout(function () { r(null); }, waitMs || AGENT_START_MS); });
  var res = null;
  try { res = await Promise.race([ask, late]); } catch (e) { return { ok: false }; } finally { clearTimeout(timer); }
  if (!res) return { ok: false, running: true };
  var data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (res.status === 200 && data && data.ok) return { ok: true };
  if (res.status === 409 && data && data.running) return { ok: false, running: true };
  console.warn("agent start refused, running here instead: " + res.status + " " + String((data && (data.detail || data.error)) || "").slice(0, 300));
  return { ok: false };
}

function agentJson(obj, status) {
  return new Response(JSON.stringify(obj), { status: status, headers: { "Content-Type": "application/json" } });
}

async function agentHttp(env, o) {
  if (!agentReady(env) || !o || !o.ledger) return null;
  var u = String(o.u || "").toLowerCase();
  var run = String(o.run || "");
  var get = async function (key) {
    try {
      var got = await o.ledger({ op: "side-get", key: key + ":" + u + ":" + run });
      return got && got.side && typeof got.side === "object" ? got.side : null;
    } catch (e) { return null; }
  };
  var kept = await get("ah");
  if (kept && typeof kept.text === "string") return new Response(kept.text, { status: Number(kept.status) || 200, headers: { "Content-Type": "application/json" } });
  var job = { kind: "http", u: u, run: run, body: o.body };
  var was = await get("ab");
  if (was && !was.over && Number(was.at) > 0 && Date.now() - Number(was.at) > (o.staleMs || AGENT_STALE_MS)) job.stale = true;
  var sent = await agentSend(env, job, o.reqUrl, o.headers, o.startMs);
  if (!sent.ok && !sent.running) return null;
  var pollMs = o.pollMs || AGENT_POLL_MS;
  var until = Date.now() + (o.waitMs || AGENT_WAIT_MS);
  var from = Date.now();
  while (Date.now() < until) {
    var done = await get("ah");
    if (done && typeof done.text === "string") {
      return new Response(done.text, { status: Number(done.status) || 200, headers: { "Content-Type": "application/json" } });
    }
    if (Date.now() - from > (o.graceMs || AGENT_GRACE_MS)) {
      var beat = await get("ab");
      var at = beat ? Number(beat.at) || 0 : 0;
      if ((beat && beat.over) || !at || Date.now() - at > (o.staleMs || AGENT_STALE_MS)) {
        var last = await get("ah");
        if (last && typeof last.text === "string") return new Response(last.text, { status: Number(last.status) || 200, headers: { "Content-Type": "application/json" } });
        return agentJson({ error: "The step stopped before it finished.", retry: true }, 503);
      }
    }
    await new Promise(function (r) { setTimeout(r, Date.now() - from > AGENT_POLL_SLOW_AFTER_MS ? pollMs * 2 : pollMs); });
  }
  return o.pending ? agentJson({ pending: true }, 202) : agentJson({ error: "The step is still running.", retry: true }, 503);
}

export { agentIo, agentBindings, agentStrings, agentReady, agentOriginOf, agentSend, agentHttp, ioPack, ioUnpack, metaIn, metaOut, AGENT_TEXT_MAX };
