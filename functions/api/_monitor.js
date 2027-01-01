import { usageLongAdd } from "./_caps.js";
import { gitTrimReread } from "./_gitrun.js";

export var MONITOR_EVERY_MS = 180000;
export var MONITOR_MAX_CHECKS = 20;
export var MONITOR_REPEAT = 3;
export var MONITOR_ERRORS = 4;
export var MONITOR_RECENT = 16;
export var MONITOR_MAX_TOKENS = 600;
export var MONITOR_NUDGE_CHARS = 400;
export var MONITOR_ASK_CHARS = 1200;
export var MONITOR_TARGET_CHARS = 100;

export var MONITOR_PROMPT =
  "You watch an AI agent that is working through a task in a git repository with tools. " +
  "You see the user's request and the agent's most recent tool calls, each with what it targeted and how it went. " +
  "Decide whether the agent is making progress toward finishing. It is looping when it repeats the same reads, " +
  "searches or edits without getting anything new. It is stuck when its tools keep failing the same way, or when it " +
  "keeps gathering information without moving toward the change the user asked for. " +
  "Reply with JSON only, no other text: {\"status\":\"ok\"|\"looping\"|\"stuck\",\"nudge\":\"...\"}. " +
  "When the status is not ok, the nudge is at most two sentences addressed to the agent, naming the concrete next step " +
  "that gets it moving: making the change it already has enough information for, trying a different file or search, " +
  "or stopping to explain what blocks it. When the status is ok, the nudge is empty.";

export var MONITOR_LEAD = "Progress check from Nymbot's run monitor (automatic, not from the user): ";

export function monitorOn(env) {
  var v = env ? env.BOT_RUN_MONITOR : undefined;
  return !(v === "off" || v === "none" || v === "0" || v === false);
}

export function monitorEveryMs(env) {
  var raw = env ? env.BOT_RUN_MONITOR_MS : undefined;
  if (raw === undefined || raw === null || raw === "") return MONITOR_EVERY_MS;
  var n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : MONITOR_EVERY_MS;
}

export function monitorState(saved, now) {
  var s = saved && typeof saved === "object" ? saved : {};
  var at = Number(s.at);
  return {
    at: Number.isFinite(at) && at > 0 && at <= now ? at : now,
    n: Math.max(0, Math.min(MONITOR_MAX_CHECKS, Math.floor(Number(s.n) || 0))),
    seen: typeof s.seen === "string" ? s.seen.slice(0, 300) : ""
  };
}

var MONITOR_CHANGES = { edit_file: 1, write_file: 1, delete_file: 1, move_file: 1 };

function sumOf(text) {
  var h = 0x811c9dc5;
  for (var i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16) + ":" + text.length;
}

function stable(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v === undefined ? null : v);
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + stable(v[k]); }).join(",") + "}";
}

function targetOf(args) {
  if (!args || typeof args !== "object") return "";
  var keys = ["path", "query", "q", "question", "pattern", "from", "branch", "title", "name", "number", "check", "ref", "id", "url", "repo"];
  for (var i = 0; i < keys.length; i++) {
    var v = args[keys[i]];
    if (typeof v === "string" && v) return v.replace(/\s+/g, " ").slice(0, MONITOR_TARGET_CHARS);
    if (typeof v === "number") return String(v);
  }
  return "";
}

export function monitorSteps(convo, limit) {
  var results = Object.create(null);
  var list = Array.isArray(convo) ? convo : [];
  for (var i = 0; i < list.length; i++) {
    var m = list[i];
    if (m && m.role === "tool" && m.tool_call_id) results[m.tool_call_id] = m.content == null ? "" : String(m.content);
  }
  var out = [];
  for (var j = 0; j < list.length; j++) {
    var a = list[j];
    if (!a || a.role !== "assistant" || !Array.isArray(a.tool_calls)) continue;
    for (var k = 0; k < a.tool_calls.length; k++) {
      var tc = a.tool_calls[k] || {};
      var fn = tc.function || {};
      var name = String(fn.name || "").slice(0, 80);
      var args = {};
      try { args = JSON.parse(fn.arguments || "{}"); } catch (e) { args = { raw: String(fn.arguments || "").slice(0, 300) }; }
      var res = Object.prototype.hasOwnProperty.call(results, tc.id) ? results[tc.id] : null;
      out.push({
        name: name,
        key: (name + " " + stable(args)).slice(0, 300),
        target: targetOf(args),
        done: res !== null,
        error: res !== null && /^Error:/.test(res),
        size: res === null ? 0 : res.length,
        sum: res === null || /^\[trimmed: /.test(res) ? "" : sumOf(res),
        reread: res !== null && gitTrimReread(res)
      });
    }
  }
  var n = Math.max(1, Math.floor(Number(limit) || MONITOR_RECENT));
  return out.slice(-n);
}

export function monitorRepeat(steps) {
  var done = (steps || []).filter(function (s) { return s.done; });
  var counts = Object.create(null);
  var sums = Object.create(null);
  var worst = null;
  for (var i = 0; i < done.length; i++) {
    var s = done[i];
    if (s.reread) continue;
    if (MONITOR_CHANGES[s.name] && !s.error && !counts[s.key]) counts = Object.create(null);
    counts[s.key] = !sums[s.key] || !s.sum || sums[s.key] === s.sum ? (counts[s.key] || 0) + 1 : 1;
    if (s.sum) sums[s.key] = s.sum;
    if (counts[s.key] >= MONITOR_REPEAT && (!worst || counts[s.key] > worst.n)) worst = { kind: "looping", key: s.key, name: s.name, n: counts[s.key] };
  }
  if (worst) return worst;
  if (done.length >= MONITOR_ERRORS) {
    var tail = done.slice(-MONITOR_ERRORS);
    if (tail.every(function (s) { return s.error; })) {
      return { kind: "stuck", key: "errors:" + tail.map(function (s) { return s.key; }).join("|").slice(0, 280), n: tail.length };
    }
  }
  return null;
}

export function monitorRepeatNudge(rep) {
  if (rep.kind === "stuck") {
    return "Your last " + rep.n + " tool calls all failed. Stop retrying the same thing: read the errors, change approach, " +
      "or stop and tell the user what is blocking you.";
  }
  return "You have called " + rep.name + " with the same arguments " + rep.n + " times and got nothing new. Use what you " +
    "already have: make the change, try a different file or search, or stop and tell the user what is blocking you.";
}

export function monitorAsk(convo, skip, lead) {
  var list = Array.isArray(convo) ? convo : [];
  var not = Array.isArray(skip) ? skip : [];
  var text = "";
  var later = [];
  for (var i = list.length - 1; i >= 0; i--) {
    var m = list[i];
    if (!m || m.role !== "user") continue;
    var c = m.content;
    var s = typeof c === "string" ? c : Array.isArray(c)
      ? c.map(function (p) { return p && p.type === "text" ? String(p.text || "") : ""; }).join(" ")
      : "";
    if (!s || s.indexOf(MONITOR_LEAD) === 0 || not.indexOf(s) !== -1) continue;
    if (lead && s.indexOf(lead) === 0) {
      later.unshift(s.slice(s.indexOf("\n") + 1));
      continue;
    }
    text = s;
    break;
  }
  var flat = function (t) { return t.replace(/\s+/g, " ").trim(); };
  var added = flat(later.join(" ")).slice(0, Math.floor(MONITOR_ASK_CHARS / 2));
  if (!added) return flat(text).slice(0, MONITOR_ASK_CHARS);
  var tail = " Added while it worked: " + added;
  return flat(text).slice(0, MONITOR_ASK_CHARS - tail.length) + tail;
}

export function monitorDigest(convo, steps, skip, lead) {
  var lines = (steps || []).map(function (s, i) {
    var how = !s.done ? "no result yet" : s.error ? "failed" : "ok, " + s.size + " chars";
    return (i + 1) + ". " + s.name + (s.target ? " " + JSON.stringify(s.target) : "") + ": " + how;
  });
  return "The user asked:\n" + (monitorAsk(convo, skip, lead) || "(not shown)") + "\n\nThe agent's most recent tool calls, oldest first:\n" +
    lines.join("\n");
}

export function monitorVerdict(text) {
  var raw = String(text || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  var at = raw.indexOf("{");
  var end = raw.lastIndexOf("}");
  if (at === -1 || end <= at) return { status: "ok", nudge: "" };
  var v = null;
  try { v = JSON.parse(raw.slice(at, end + 1)); } catch (e) { v = null; }
  if (!v || typeof v !== "object") return { status: "ok", nudge: "" };
  var status = v.status === "looping" || v.status === "stuck" ? v.status : "ok";
  var nudge = typeof v.nudge === "string" ? v.nudge.replace(/\s+/g, " ").trim().slice(0, MONITOR_NUDGE_CHARS) : "";
  if (status === "ok") return { status: status, nudge: "" };
  if (!nudge) {
    nudge = status === "looping"
      ? "You are repeating steps without getting anything new. Use what you already have, or try a different approach."
      : "You are not moving toward the change the user asked for. Make it now, or stop and say what is blocking you.";
  }
  return { status: status, nudge: nudge };
}

export function monitorNew(opts) {
  var o = opts || {};
  var env = o.env || {};
  var now = typeof o.now === "function" ? o.now : function () { return Date.now(); };
  var state = monitorState(o.saved, now());
  var every = monitorEveryMs(env);
  var progress = typeof o.progress === "function" ? o.progress : function () { };
  var usage = { fresh: 0, read: 0, wrote: 0, out: 0 };
  var model = null;
  var on = monitorOn(env);
  var add = function (u) {
    if (!u) return;
    usage.fresh += Number(u.fresh) || 0;
    usage.read += Number(u.read) || 0;
    usage.wrote += Number(u.wrote) || 0;
    usage.out += Number(u.out) || 0;
    usageLongAdd(usage, u);
  };
  var billed = function () { return usage.fresh > 0 || usage.read > 0 || usage.wrote > 0 || usage.out > 0; };
  var canAsk = function () { return typeof o.chat === "function" && typeof o.model === "function" && (typeof o.available !== "function" || o.available()); };

  async function tick(convo) {
    if (!on || !Array.isArray(convo) || !convo.length) return convo;
    var last = convo[convo.length - 1];
    if (!last || last.role !== "tool") return convo;
    var steps = monitorSteps(convo, MONITOR_RECENT);
    if (!steps.length) return convo;
    var at = now();
    var status = "ok";
    var nudge = "";
    var rep = monitorRepeat(steps);
    if (rep && rep.key !== state.seen) {
      state.seen = rep.key;
      status = rep.kind;
      nudge = monitorRepeatNudge(rep);
    } else {
      if (state.n >= MONITOR_MAX_CHECKS || at - state.at < every || !canAsk()) return convo;
      state.at = at;
      state.n++;
      try {
        if (!model) model = await o.model();
        var r = await o.chat(env, model, [
          { role: "system", content: MONITOR_PROMPT },
          { role: "user", content: monitorDigest(convo, steps, o.skip, o.noteLead) + (o.noThink || "") }
        ], MONITOR_MAX_TOKENS, null);
        add(r && r.usage);
        var v = monitorVerdict(typeof o.text === "function" ? o.text(r && r.msg) : (r && r.msg && r.msg.content));
        status = v.status;
        nudge = v.nudge;
      } catch (e) {
        add(e && e.usage);
        return convo;
      }
    }
    if (status === "ok") {
      progress({ kind: "check", tool: "ok" });
      return convo;
    }
    progress({ kind: "check", tool: "nudge", text: nudge });
    return convo.concat([{ role: "user", content: MONITOR_LEAD + nudge }]);
  }

  return {
    tick: tick,
    saved: function () { return { at: state.at, n: state.n, seen: state.seen || undefined }; },
    side: function () { return billed() && model && model.model ? [{ model: model.model, usage: Object.assign({}, usage) }] : null; },
    state: state
  };
}
