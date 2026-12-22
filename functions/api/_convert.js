export var CONVERT_FORMATS = { pdf: true, docx: true, pptx: true };
export var CONVERT_CALL_MS = 100000;

export function convertAvailable(env) {
  if (!(env && env.RUNNER && String(env.RUNNER_SECRET || "").trim())) return false;
  return String(env.BOT_CONVERT == null ? "" : env.BOT_CONVERT).trim() !== "0";
}

export function convertWith(env) {
  if (!convertAvailable(env)) return null;
  return async function (o) {
    var to = String(o && o.to || "");
    if (!CONVERT_FORMATS[to]) return { ok: false, error: "the converter does not make " + to };
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, CONVERT_CALL_MS) : null;
    try {
      var res = await env.RUNNER.fetch("https://runner/convert", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Runner-Secret": String(env.RUNNER_SECRET || "").trim() },
        body: JSON.stringify({ to: to, from: o.from === "html" ? "html" : "markdown", content: String(o.content || ""), paper: o.paper === "a4" ? "a4" : "letter", title: String(o.title || "") }),
        signal: ctl ? ctl.signal : undefined
      });
      if (!res.ok) {
        var why = "HTTP " + res.status;
        try { var j = await res.json(); if (j && j.error) why = String(j.error).slice(0, 200); } catch (e) { }
        return { ok: false, error: why };
      }
      var bytes = new Uint8Array(await res.arrayBuffer());
      if (!bytes.length) return { ok: false, error: "the converter sent nothing back" };
      return { ok: true, bytes: bytes };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
}
