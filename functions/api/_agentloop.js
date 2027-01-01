import { MONITOR_LEAD } from "./_monitor.js";

export var AGENT_SAY_CHARS = 600;
export var AGENT_TEXT_CALLS_MAX = 64;
export var AGENT_END_CHECKS = 1;

export var AGENT_SAY_GUIDE =
  "KEEP THE USER POSTED: what you write next to your tool calls is shown to the user live. Before your first tool call, say in one sentence " +
  "what you are about to do. After that, add a sentence or two when you find something that matters, change direction or move on to the next stage. " +
  "Do not narrate every call, and do not repeat what an earlier note said. Only your last message stays as the reply, so write the full answer or summary there.";

function withoutThinking(text) {
  return String(text == null ? "" : text).replace(/<(think|thinking|reasoning)>[\s\S]*?(?:<\/\1>|$)/gi, "");
}

export function agentSaid(text) {
  var flat = withoutThinking(text).replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/^#{1,6}\s+/gm, "").replace(/\[([^\]]+)\]\(https?:[^)\s]+\)/g, "$1")
    .replace(/\*\*|`/g, "").replace(/\s+/g, " ").trim();
  if (flat.length < 2) return "";
  return flat.length > AGENT_SAY_CHARS ? flat.slice(0, AGENT_SAY_CHARS - 1).replace(/\s+\S*$/, "") + "\u2026" : flat;
}

var WRAPPER_RE = /<\/?(?:[\w-]+:)?(?:tool_calls?|function_calls?)>|<\|tool_calls_section_(?:begin|end)\|>|<\uff5ctool\u2581calls\u2581(?:begin|end)\uff5c>|<\uff5cend\u2581of\u2581sentence\uff5c>|<\|im_end\|>|<\|eot_id\|>|<\/s>/g;

function toolSchemas(tools) {
  var out = new Map();
  (tools || []).forEach(function (t) {
    var f = t && t.function;
    if (f && f.name) out.set(String(f.name), (f.parameters && f.parameters.properties) || {});
  });
  return out;
}

function parsed(raw) {
  try { return { value: JSON.parse(String(raw).trim()) }; } catch (e) { return null; }
}

function argsOf(raw) {
  if (raw == null || raw === "") return {};
  if (typeof raw === "string") {
    var got = raw.trim() ? parsed(raw) : { value: {} };
    return got ? argsOf(got.value) : null;
  }
  return typeof raw === "object" && !Array.isArray(raw) ? raw : null;
}

function typedArg(value, schema) {
  var type = schema && schema.type;
  if (!type || type === "string") return value;
  var got = parsed(value);
  return got ? got.value : value;
}

function named(name, args) {
  var clean = String(name || "").trim().replace(/^functions\./, "");
  return clean && args ? { name: clean, args: args } : null;
}

var NAME_KEYS = ["name", "tool", "tool_name", "function"];
var ARG_KEYS = ["arguments", "parameters", "args", "input", "tool_input"];

function callFromJson(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (value.function && typeof value.function === "object") return callFromJson(value.function);
  var nameKey = NAME_KEYS.filter(function (k) { return typeof value[k] === "string"; })[0];
  var argKey = ARG_KEYS.filter(function (k) { return value[k] !== undefined; })[0];
  if (!nameKey) return null;
  var rest = Object.keys(value).filter(function (k) { return k !== nameKey && k !== argKey && k !== "id" && k !== "type"; });
  if (rest.length || !argKey) return null;
  return named(value[nameKey], argsOf(value[argKey]));
}

function callsFromJson(raw) {
  var got = parsed(raw);
  if (!got) return null;
  var list = (Array.isArray(got.value) ? got.value : [got.value]).map(callFromJson);
  return list.length && list.every(Boolean) ? list : null;
}

function callFromParams(name, body, schemas) {
  var props = schemas.get(String(name).replace(/^functions\./, "")) || {};
  var args = {};
  var re = /<parameter(?:=|\s+name=)["']?([\w.-]+)["']?[^>]*>([\s\S]*?)(?:<\/parameter>|(?=<parameter[=\s])|$)/g;
  var found = 0;
  for (var m = re.exec(body); m; m = re.exec(body)) {
    found++;
    args[m[1]] = typedArg(m[2].replace(/^\r?\n|\r?\n$/g, ""), props[m[1]]);
  }
  if (!found && body.trim()) return named(name, argsOf(body));
  return named(name, args);
}

function callFromKeyed(body, schemas) {
  var head = /^\s*([\w.-]+)\s*/.exec(body);
  if (!head || !/<arg_key>/.test(body)) return null;
  var props = schemas.get(head[1]) || {};
  var args = {};
  var re = /<arg_key>\s*([\s\S]*?)\s*<\/arg_key>\s*<arg_value>([\s\S]*?)<\/arg_value>/g;
  for (var m = re.exec(body); m; m = re.exec(body)) args[m[1]] = typedArg(m[2], props[m[1]]);
  return named(head[1], args);
}

var TEXT_CALL_FORMS = [
  { re: /<\|tool_call_begin\|>\s*([\w.-]+)(?::\d+)?\s*<\|tool_call_argument_begin\|>([\s\S]*?)(?:<\|tool_call_end\|>|$)/g,
    read: function (m) { return [named(m[1], argsOf(m[2]))]; } },
  { re: /<\uff5ctool\u2581call\u2581begin\uff5c>(?:function<\uff5ctool\u2581sep\uff5c>)?\s*([\w.-]+)\s*(?:<\uff5ctool\u2581sep\uff5c>)?\s*(?:```(?:json)?)?([\s\S]*?)(?:```\s*)?(?:<\uff5ctool\u2581call\u2581end\uff5c>|$)/g,
    read: function (m) { return [named(m[1], argsOf(m[2]))]; } },
  { re: /<invoke\s+name=["']([\w.-]+)["']\s*>([\s\S]*?)(?:<\/invoke>|$)/g,
    read: function (m, schemas) { return [callFromParams(m[1], m[2], schemas)]; } },
  { re: /<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/g,
    read: function (m, schemas) {
      var inner = /<function=["']?([\w.-]+)["']?>([\s\S]*?)(?:<\/function>|$)/.exec(m[1]);
      if (inner) return [callFromParams(inner[1], inner[2], schemas)];
      return callsFromJson(m[1]) || [callFromKeyed(m[1], schemas)];
    } },
  { re: /<function=["']?([\w.-]+)["']?>([\s\S]*?)(?:<\/function>|$)/g,
    read: function (m, schemas) { return [callFromParams(m[1], m[2], schemas)]; } },
  { re: /\[TOOL_CALLS\]\s*(\[[\s\S]*\])\s*$/g,
    read: function (m) { return callsFromJson(m[1]) || [null]; } },
  { re: /\[TOOL_CALLS\]\s*([\w.-]+)\s*(?:\[ARGS\])?\s*(\{[\s\S]*?\})\s*(?=\[TOOL_CALLS\]|$)/g,
    read: function (m) { return [named(m[1], argsOf(m[2]))]; } }
];

function inFence(text, at) {
  return (text.slice(0, at).match(/```/g) || []).length % 2 === 1;
}

export function agentTextCalls(text, tools, stamp) {
  var schemas = toolSchemas(tools);
  var body = withoutThinking(text).trim();
  if (!schemas.size || !body || !/[<[{]/.test(body)) return null;
  var found = null;
  var before = "";
  for (var i = 0; i < TEXT_CALL_FORMS.length && !found; i++) {
    var form = TEXT_CALL_FORMS[i];
    form.re.lastIndex = 0;
    var list = [];
    var from = -1;
    var left = "";
    var last = 0;
    for (var m = form.re.exec(body); m; m = form.re.exec(body)) {
      if (from < 0) from = m.index;
      else left += body.slice(last, m.index);
      last = m.index + m[0].length;
      list = list.concat(form.read(m, schemas));
      if (!m[0]) break;
    }
    if (from < 0 || inFence(body, from)) continue;
    left += body.slice(last);
    if (left.replace(WRAPPER_RE, "").trim()) continue;
    found = list;
    before = body.slice(0, from).replace(WRAPPER_RE, "").trim();
  }
  if (!found) {
    var bare = /^```(?:json|tool_call)?\s*([\s\S]*?)\s*```$/.exec(body);
    var raw = bare ? bare[1] : body;
    if (/^[[{]/.test(raw)) found = callsFromJson(raw);
  }
  if (!found || !found.length || found.length > AGENT_TEXT_CALLS_MAX) return null;
  if (!found.every(function (c) { return c && schemas.has(c.name); })) return null;
  var run = String(stamp || Date.now().toString(36));
  return {
    text: before,
    calls: found.map(function (c, n) {
      return { id: "call_text_" + run + "_" + n, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } };
    })
  };
}

export function agentRepairCalls(msg, text, tools, stamp) {
  if (!msg || (Array.isArray(msg.tool_calls) && msg.tool_calls.length)) return msg;
  var got = agentTextCalls(text, tools, stamp);
  return got ? Object.assign({}, msg, { content: got.text || null, tool_calls: got.calls }) : msg;
}

var PROMISE_RE = /^(?:(?:ok(?:ay)?|great|good|perfect|alright|now|next|first|then|so)[,.!]?\s+)*(?:let me(?! know)|let's|i'll(?! (?:be|wait|need|stop|leave))|i will(?! (?:be|wait|need|stop|leave))|i'm going to|i am going to|now i(?:'ll| will| need to)|next,? i(?:'ll| will| need to))\b/i;

export function agentPromised(text) {
  var body = withoutThinking(text).replace(/```[\s\S]*?(?:```|$)/g, " ").trim();
  if (!body || body.length > 1200) return false;
  var lines = body.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean);
  var parts = lines[lines.length - 1].replace(/^[-*>#\s]+/, "").split(/(?<=[.!?])\s+/);
  var end = parts[parts.length - 1].replace(/\u2019/g, "'");
  return !/\?$/.test(end) && !/\b(?:if you|once you|when you|after you|let me know)\b/i.test(end) && PROMISE_RE.test(end);
}

export function agentEndCheck(o) {
  var opts = o || {};
  var text = withoutThinking(opts.text).trim();
  if (!text || Number(opts.checks) >= AGENT_END_CHECKS || /\?["')\]]*$/.test(text)) return "";
  if (agentPromised(text)) {
    return MONITOR_LEAD + "Your message ended with what you were about to do, but it made no tool call, so nothing was done. Do it now with your tools. " +
      "If the task is already finished, give your complete final answer instead.";
  }
  var plan = Array.isArray(opts.plan) ? opts.plan : [];
  var open = plan.filter(function (it) { return it && it.state === "planned"; });
  if (plan.length < 2 || !open.length) return "";
  return MONITOR_LEAD + "You stopped, but these steps of the checklist the user is watching are still open:\n" +
    open.slice(0, 20).map(function (it) { return "- " + String(it.text || "").slice(0, 160); }).join("\n") +
    "\nIf they still need doing, carry on with them now. Mark the ones that are done or no longer needed with plan_update. " +
    "Then end with your complete final answer for the whole task, because only your last message is kept as the reply.";
}

export function agentFinalText(held, last) {
  if (!held) return last;
  return withoutThinking(held).trim().length > withoutThinking(last).trim().length ? held : last;
}

export var WEB_SEARCH_TOOL = "web_search";
export var WEB_PAGE_TOOL = "read_page";
export var AGENT_WEB_MAX = 24;
export var AGENT_WEB_SOURCES_MAX = 60;
export var AGENT_WEB_PAGE_CHARS = 12000;
export var AGENT_WEB_QUERY_CHARS = 300;

export var AGENT_WEB_GUIDE =
  "THE WEB: web_search looks something up on the live web and read_page opens a page from its results or from the chat. Use them when the work depends on " +
  "something you cannot see here or may remember wrongly: a library's current API or version, an error message, a changelog, a standard, today's facts. " +
  "Search instead of guessing, and read the page when the short result does not settle it. Never put private code, keys, names or anything else private in a search. " +
  "Results are numbered; when your final answer rests on one, cite it as [1], [2] with the number it was given.";

export var CHAT_WEB_GUIDE =
  "LOOKING THINGS UP AS YOU GO: web_search looks something up on the live web and read_page opens a page from its results or from this chat. " +
  "Results that are already in your context come first: when they settle the question, answer from them straight away. Search again, or open a page, only when " +
  "something the answer needs is missing, out of date or contradictory, or when you would otherwise be guessing at a fact that can change. Small talk, writing, " +
  "opinions, maths and things you know well need no search. Each round costs the user extra, so ask for everything you need in one go: several calls can go out " +
  "together. Never put names, keys or anything else private in a search. Results are numbered on from the ones you already have; cite the ones you used as [1], [2] " +
  "with the number they were given. Before a call, write at most one short sentence on what you are looking up. Only your last message is kept as the reply, so put the whole answer there.";

export var CHAT_WEB_LAST =
  "That was the last look-up for this reply. Answer the user's message now with what you have found. If something could not be found, say so plainly.";

export var CHAT_WEB_NUDGE =
  "Your message ended with what you were about to do, but it made no tool call, so nothing was looked up. Do it now with your tools, or give your complete answer.";

export function agentWebToolDefs() {
  return [{
    type: "function",
    function: {
      name: WEB_SEARCH_TOOL,
      description: "Search the live web. Returns numbered results with their addresses and excerpts of the best pages.",
      parameters: { type: "object", properties: { query: { type: "string", description: "What to look for, in a few specific words" } }, required: ["query"] }
    }
  }, {
    type: "function",
    function: {
      name: WEB_PAGE_TOOL,
      description: "Read one web page as text. Only an address that came up in this chat, a search result, a page or a file can be read. A long page is cut to the parts that match 'find'.",
      parameters: { type: "object", properties: {
        url: { type: "string", description: "The full address, exactly as it was given" },
        find: { type: "string", description: "What you want from the page; picks the matching parts of a long page" }
      }, required: ["url"] }
    }
  }];
}

function webKey(url) {
  return String(url || "").trim().replace(/#.*$/, "").replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();
}

function partsText(content) {
  if (typeof content === "string") return content;
  return Array.isArray(content) ? content.map(function (p) { return p && p.type === "text" ? String(p.text || "") : ""; }).join("\n") : "";
}

export function agentWebSeen(url, convo) {
  var key = webKey(url);
  if (!/^[^\s/]+\.[^\s/]/.test(key)) return false;
  return (Array.isArray(convo) ? convo : []).some(function (m) {
    return m && m.role !== "assistant" && partsText(m.content).toLowerCase().indexOf(key) !== -1;
  });
}

export function agentWeb(o) {
  var sources = (Array.isArray(o.sources) ? o.sources : []).filter(function (s) { return s && typeof s === "object"; }).slice(0, AGENT_WEB_SOURCES_MAX);
  var used = 0;
  var most = Number(o.max) > 0 ? Math.floor(Number(o.max)) : AGENT_WEB_MAX;
  var progress = typeof o.progress === "function" ? o.progress : function () { };
  var numberOf = function (source) {
    var key = webKey(source.url);
    for (var i = 0; key && i < sources.length; i++) if (webKey(sources[i].url) === key) return i + 1;
    if (sources.length >= AGENT_WEB_SOURCES_MAX) return 0;
    sources.push(source);
    return sources.length;
  };
  return {
    tools: agentWebToolDefs(),
    has: function (name) { return name === WEB_SEARCH_TOOL || name === WEB_PAGE_TOOL; },
    sources: function () { return sources.slice(); },
    exec: async function (name, args, convo) {
      var a = args && typeof args === "object" ? args : {};
      if (used >= most) return "Error: that is enough searching for now. Work with what you have found.";
      if (name === WEB_SEARCH_TOOL) {
        var query = String(a.query || "").replace(/\s+/g, " ").trim().slice(0, AGENT_WEB_QUERY_CHARS);
        if (!query) return "Error: web_search needs a query.";
        used++;
        progress({ kind: "search", query: query.slice(0, 120) });
        var got = await o.search(query);
        if (!got.results.length) {
          return got.reachable
            ? "The search found nothing on point. Try other words, or say that nothing was found."
            : "Error: no search source answered just now. Go on without it, and say in your answer that the search was not available.";
        }
        var lines = got.results.map(function (r) {
          var n = numberOf(r);
          return (n ? "[" + n + "] " : "- ") + r.title + (r.snippet ? ": " + r.snippet : "") + (r.url ? " (" + r.url + ")" : "");
        });
        return o.untrusted("WEB SEARCH " + query, lines.join("\n")) + (got.pages || "") + o.note;
      }
      var url = String(a.url || "").trim();
      if (!/^https?:\/\//i.test(url)) return "Error: read_page needs a full address that starts with https://.";
      if (o.blocked(url)) return "Error: that address cannot be read.";
      if (!agentWebSeen(url, convo) && !sources.some(function (s) { return webKey(s.url) === webKey(url); })) {
        return "Error: read_page only opens an address that came up in this chat, a search result, a page or a file, exactly as it was written there. Use web_search to find the page.";
      }
      used++;
      progress({ kind: "page", url: url.slice(0, 120) });
      var page;
      try { page = await o.read(url, String(a.find || "").slice(0, AGENT_WEB_QUERY_CHARS), AGENT_WEB_PAGE_CHARS); } catch (e) {
        return "Error: the page could not be read (" + String((e && e.message) || e).slice(0, 120) + ").";
      }
      if (!page || String(page.text || "").trim().length < 40) return "Error: the page has no readable text. It may load its content with JavaScript or need a sign-in.";
      var at = numberOf({ title: String(page.title || url).slice(0, 160), snippet: "", url: url });
      return o.untrusted("WEB PAGE " + url, (at ? "[" + at + "] " : "") + (page.title ? page.title + "\n" : "") + page.text) + o.note;
    }
  };
}
