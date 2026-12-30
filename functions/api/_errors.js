var BOT_LOG_LIMITS = [
  [/too many subrequests/i, "too many subrequests"],
  [/memory limit/i, "memory limit"],
  [/exceeded cpu|cpu time limit/i, "CPU limit"],
  [/network connection lost/i, "network connection lost"],
  [/SQLITE_TOOBIG|too big/i, "value too big"],
  [/D1_ERROR/, "D1 error"],
  [/D1_EXEC_ERROR/, "D1 exec error"],
  [/storage operation exceeded timeout|durable object.*(reset|overloaded|exceeded)/i, "Durable Object limit"],
  [/script will never generate a response|hung/i, "hung promise"],
  [/the operation was aborted|timed? ?out/i, "timeout"]
];

export function botLogWhere(e) {
  var stack = e && typeof e === "object" && typeof e.stack === "string" ? e.stack : "";
  var out = [];
  var lines = stack.split("\n");
  for (var i = 1; i < lines.length && out.length < 8; i++) {
    var m = /^\s*at (?:async )?([\w$.<>]+) \(.*?([\w.-]+\.m?js):(\d+):\d+\)\s*$/.exec(lines[i]) || /^\s*at (?:async )?.*?([\w.-]+\.m?js):(\d+):\d+\s*$/.exec(lines[i]);
    if (!m) continue;
    out.push(m.length === 4 ? m[1].slice(0, 60) + "@" + m[2] + ":" + m[3] : m[1] + ":" + m[2]);
  }
  return out.join(" < ");
}

export function botLogLine(label, e) {
  var kind = e && typeof e === "object" ? String(e.name || (e.constructor && e.constructor.name) || "Error") : typeof e;
  var code = e && typeof e === "object" ? Number(e.status || e.httpStatus) : 0;
  var msg = e && typeof e === "object" && typeof e.message === "string" ? e.message : "";
  var limit = "";
  for (var i = 0; i < BOT_LOG_LIMITS.length && !limit; i++) if (BOT_LOG_LIMITS[i][0].test(msg)) limit = BOT_LOG_LIMITS[i][1];
  var where = botLogWhere(e);
  return label + ": " + kind.slice(0, 60) + (Number.isFinite(code) && code > 0 ? " status " + code : "") + (limit ? " (" + limit + ")" : "") + (where ? " at " + where : "");
}

var REF = /^[0-9a-f]{6}$/;
var NOTES_A_MINUTE = 60;
var noted = { at: 0, n: 0 };

export function noteError(context, entry) {
  var env = context && context.env;
  var ns = env && env.RUN_DRIVER;
  if (!ns || typeof ns.idFromName !== "function" || !entry || !REF.test(entry.ref)) return;
  var now = Date.now();
  if (now - noted.at >= 60000) noted = { at: now, n: 0 };
  if (++noted.n > NOTES_A_MINUTE) return;
  var work = (async function () {
    try {
      await ns.get(ns.idFromName("errors")).fetch("https://driver/op", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drive: "error-note", ref: entry.ref, step: entry.step, detail: entry.detail, model: entry.model || "" })
      });
    } catch (e) { }
  })();
  try {
    if (typeof context.waitUntil === "function") context.waitUntil(work);
  } catch (e) { }
}
