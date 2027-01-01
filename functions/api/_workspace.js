export var WS_OPEN_MS = 240000;
export var WS_OP_MS = 45000;
export var WS_READ_BYTES = 2 * 1024 * 1024;
export var WS_MANY_BYTES = 4 * 1024 * 1024;
export var WS_SLICE_BYTES = 3 * 1024 * 1024;

var enc = new TextEncoder();

export function wsEnabled(env) {
  if (!env || !env.RUNNER || typeof env.RUNNER.fetch !== "function" || !String(env.RUNNER_SECRET || "").trim()) return false;
  var v = env.BOT_GIT_WORKSPACE == null ? "" : String(env.BOT_GIT_WORKSPACE).trim().toLowerCase();
  return v !== "0" && v !== "off" && v !== "false" && v !== "no";
}

export async function wsIds(parts) {
  var buf = await crypto.subtle.digest("SHA-256", enc.encode(["nymbot-ws"].concat(parts).join("\n")));
  var hex = Array.prototype.map.call(new Uint8Array(buf), function (b) { return (b < 16 ? "0" : "") + b.toString(16); }).join("");
  return { box: hex.slice(0, 32), dir: hex.slice(32, 48) };
}

export async function wsCall(env, body, ms) {
  var ctl = typeof AbortController === "function" ? new AbortController() : null;
  var timer = ctl ? setTimeout(function () { ctl.abort(); }, ms || WS_OP_MS) : null;
  try {
    var res = await env.RUNNER.fetch("https://runner/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Runner-Secret": String(env.RUNNER_SECRET || "").trim() },
      body: JSON.stringify(body),
      signal: ctl ? ctl.signal : undefined
    });
    var data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data) return { ok: false, status: res.status, error: (data && data.error) || ("HTTP " + res.status) };
    if (data.error) return { ok: false, status: res.status, error: data.error, gone: !!data.gone, data: data };
    return { ok: true, status: res.status, data: data };
  } catch (e) {
    return { ok: false, status: 0, error: String((e && e.message) || e).slice(0, 200) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function wsBase64(text) {
  var bytes = text instanceof Uint8Array ? text : enc.encode(String(text));
  var bin = "";
  for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function wsBytes(b64) {
  var bin = atob(String(b64 || ""));
  var out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function wsNeedsPcre(pattern) {
  return /\(\?<?[=!]|\(\?<[A-Za-z]|\\[1-9]|\\k</.test(String(pattern || ""));
}

export function wsSnapshot(files, cut) {
  var sizes = Object.create(null);
  var paths = [];
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    if (!Array.isArray(f) || typeof f[0] !== "string") continue;
    sizes[f[0]] = Number(f[1]) || 0;
    paths.push(f[0]);
  }
  return {
    files: Object.create(null), sizes: sizes, big: Object.create(null), binary: Object.create(null),
    paths: paths, partial: false, cut: !!cut, after: "", lite: true
  };
}
