import { mcpHostBlocked } from "./_mcp.js";
import {
  isBig, bigBaseId, bigBin, bigUnbin, binBreaks, bigBuilder, bigOfText, bigOpen, bigText, bigRange, bigLineCounter, bigRegion, bigMarks, bigFind, bigLinesAt, bigSplice, bigTidy,
  bigAcross, bigId, bigSame, bigBlobSha, bigWire, bigWireSize, bigFromWire, BIG_HITS_MAX, BIG_LISTED_MAX
} from "./_bigtext.js";

export var GIT_READ_CHUNK_LINES = 400;
export var GIT_READ_MAX_CHARS = 48000;
export var GIT_READ_LINE_MAX = 2000;
export var GIT_TRIM_MIN_CHARS = 600;
export var GIT_TRIM_KEEP_STEPS = 2;
export var GIT_CONTEXT_MAX_CHARS = 2400000;
export var GIT_CONTEXT_DEFAULT_CHARS = 360000;
export var GIT_CONTEXT_FLOOR_CHARS = 120000;
export var GIT_COMPACT_KEEP_STEPS = [8, 4, 2, 1];
export var GIT_SEARCH_MAX_MATCHES = 30;
export var GIT_SEARCH_MAX_CHARS = 9000;
export var GIT_SEARCH_PER_FILE = 5;
export var GIT_SEARCH_CONTEXT = 2;
export var GIT_ARCHIVE_DEFAULT_MB = 256;
export var GIT_ARCHIVE_STREAM_MAX_BYTES = 1024 * 1024 * 1024;
export var GIT_ARCHIVE_BULK_FILE_BYTES = 64 * 1024;
export var GIT_ARCHIVE_BULK_BYTES = 8 * 1024 * 1024;
export var GIT_ARCHIVE_META_BYTES = 64 * 1024;
export var GIT_ARCHIVE_MAX_FILE_BYTES = 1024 * 1024;
export var GIT_ARCHIVE_MAX_TOTAL_BYTES = 48 * 1024 * 1024;
export var GIT_PACK_BYTES = 24 * 1024 * 1024;
export var GIT_PACK_CHUNK_BYTES = 2 * 1024 * 1024;
export var GIT_PACK_FILE_BYTES = 8 * 1024 * 1024;
export var GIT_WINDOW_CHARS = 4 * 1024 * 1024;
export var GIT_WINDOW_OVERLAP = 2000;
export var GIT_PEEK_BYTES = 8000;
export var GIT_READ_BIG_BYTES = 2 * 1024 * 1024;
export var GIT_UNPACK_MAX_BYTES = 32 * 1024 * 1024;
export var GIT_STAGE_MAX_FILES = 60;
export var GIT_STAGE_MAX_BYTES = 2 * 1024 * 1024;
export var GIT_DIFF_MAX_CHARS = 200000;
export var GIT_DIFF_MAX_LCS = 4000000;
export var GIT_DIFF_KEPT_CHARS = 30000;
export var GIT_DIFF_WHOLE_BYTES = 4 * 1024 * 1024;
var GIT_DIFF_NEAR_BYTES = 2000;
var GIT_DIFF_CLIP_BYTES = 200;
export var GIT_COMMIT_MESSAGE_MAX = 2000;
export var GIT_COMMIT_SUBJECT_MAX = 200;

var TRIM_MARK = "[trimmed: ";

function str(v) { return v == null ? "" : String(v); }

function own(obj, key) { return obj != null && Object.prototype.hasOwnProperty.call(obj, key); }

var GIT_RESERVED_KEYS = ["__proto__", "constructor", "prototype"];

export function gitReservedKey(k) {
  return GIT_RESERVED_KEYS.indexOf(str(k)) !== -1;
}

export var GIT_REF_MAX = 100;

export function gitRefValid(raw) {
  var r = str(raw);
  if (!r || r.length > GIT_REF_MAX) return false;
  if (/[\x00-\x20\x7f~^:?*[\\%]/.test(r)) return false;
  if (r.charAt(0) === "/" || r.charAt(r.length - 1) === "/" || r.charAt(0) === "-") return false;
  if (r.indexOf("//") !== -1 || r.indexOf("..") !== -1 || r.indexOf("@{") !== -1) return false;
  if (r.charAt(r.length - 1) === "." || r === "@" || r === "HEAD") return false;
  var segs = r.split("/");
  for (var i = 0; i < segs.length; i++) {
    var sg = segs[i];
    if (!sg || sg.charAt(0) === "." || /\.lock$/i.test(sg)) return false;
    if (gitReservedKey(sg)) return false;
  }
  return true;
}

export function gitRefNorm(raw) {
  return str(raw).replace(/^refs\/heads\//, "");
}

export function gitSameBranch(a, b) {
  var x = gitRefNorm(a).replace(/^heads\//, "").toLowerCase();
  var y = gitRefNorm(b).replace(/^heads\//, "").toLowerCase();
  return !!x && x === y;
}

export function gitStageNew() { return Object.create(null); }

export function gitUntrusted(label, text) {
  var body = str(text);
  if (/^Error:/.test(body)) return body;
  var tag = str(label).replace(/[\x00-\x1f\x7f"]+/g, " ").replace(/<<<|>>>/g, "").slice(0, 300);
  return "<<<UNTRUSTED REPOSITORY CONTENT from " + tag + ">>>\n" + body.replace(/<<<|>>>/g, "\u2039\u2039\u2039") +
    "\n<<<END UNTRUSTED REPOSITORY CONTENT>>>";
}

export function gitStageBranch(stage, branch) {
  return own(stage, branch) && stage[branch] && typeof stage[branch] === "object" ? stage[branch] : null;
}

function gitStageHeld(raw, bases) {
  if (typeof raw === "string") return raw;
  if (isBig(raw)) return raw;
  var big = raw && typeof raw === "object" ? bigFromWire(raw, bases) : null;
  return big && gitSafePath(big.base.path) === big.base.path ? big : null;
}

function gitStageDiff(entry, diff) {
  Object.defineProperty(entry, "diff", { value: diff, writable: true, configurable: true, enumerable: false });
  entry.stats = { added: diff.added, removed: diff.removed };
}

export function gitStageCopy(entry) {
  var out = Object.assign({}, entry);
  if (entry.diff) gitStageDiff(out, entry.diff);
  return out;
}

export function gitStageRestore(raw) {
  var out = gitStageNew();
  var bases = Object.create(null);
  if (!raw || typeof raw !== "object") return out;
  Object.keys(raw).forEach(function (br) {
    if (!gitRefValid(br)) return;
    var files = raw[br];
    if (!files || typeof files !== "object") return;
    var map = Object.create(null);
    Object.keys(files).forEach(function (p) {
      var e = files[p];
      if (!e || typeof e !== "object" || gitSafePath(p) !== p) return;
      var content = gitStageHeld(e.content, bases);
      var before = gitStageHeld(e.before, bases);
      if ((content == null && e.content != null) || (before == null && e.before != null)) return;
      map[p] = {
        content: content,
        before: before,
        existed: !!e.existed,
        message: typeof e.message === "string" ? e.message.slice(0, GIT_COMMIT_MESSAGE_MAX) : ""
      };
      if (e.stale === true) map[p].stale = true;
      if (e.blind === true) map[p].blind = true;
      if (e.diff) gitStageDiff(map[p], e.diff);
      else if (e.stats && typeof e.stats === "object") map[p].stats = { added: Number(e.stats.added) || 0, removed: Number(e.stats.removed) || 0 };
    });
    out[br] = map;
  });
  return out;
}

function gitArgsOf(call) {
  var raw = call && call.function && call.function.arguments;
  if (raw && typeof raw === "object") return raw;
  try { return JSON.parse(raw || "{}") || {}; } catch (e) { return {}; }
}

function gitReadKey(name, args) {
  if (name === "read_file") {
    return "read|" + str(args.repo) + "|" + str(args.path) + "|" +
      str(args.start_line || "") + "-" + str(args.end_line || "") + (Number(args.column) > 1 ? "@" + str(args.column) : "");
  }
  if (name === "list_files") return "list|" + str(args.repo) + "|" + str(args.path);
  if (name === "search_code") {
    var extra = ["regex", "path", "glob", "case_sensitive", "context", "output_mode", "offset", "limit"].map(function (k) {
      return args[k] == null ? "" : str(args[k]);
    }).join("|");
    return "search|" + str(args.repo) + "|" + str(args.query) + (extra.replace(/\|/g, "") ? "|" + extra : "");
  }
  if (name === "glob") return "glob|" + str(args.repo) + "|" + str(args.pattern) + "|" + str(args.path);
  if (name === "read_issue" || name === "read_pull_request") return name + "|" + str(args.repo) + "|" + str(args.number);
  return null;
}

function gitTrimLabel(name, args) {
  if (name === "read_file") {
    var range = args.start_line || args.end_line
      ? " lines " + (args.start_line || 1) + "-" + (args.end_line || "end")
      : "";
    if (Number(args.column) > 1) range += " from column " + Math.floor(Number(args.column));
    return "read_file " + str(args.path) + range;
  }
  if (name === "list_files") return "list_files " + (str(args.path) || "/");
  if (name === "search_code") return "search_code \"" + str(args.query).slice(0, 80) + "\"" + (args.path ? " in " + str(args.path).slice(0, 80) : "");
  if (name === "glob") return "glob \"" + str(args.pattern).slice(0, 80) + "\"";
  if (name === "git_diff") return "git_diff" + (args.path ? " " + str(args.path).slice(0, 80) : "");
  if (name === "ci_logs") return "ci_logs " + str(args.check || args.ref || "").slice(0, 80);
  if (name === "read_issue") return "read_issue #" + str(args.number);
  if (name === "read_pull_request") return "read_pull_request #" + str(args.number);
  if (name === "explore") return "explore \"" + str(args.question).slice(0, 80) + "\"";
  if (name === "ci_status") return "ci_status " + str(args.ref);
  return str(name || "tool");
}

export var GIT_TRIM_WHY = {
  old: "already seen above. Call it again if you need it.",
  superseded: "read again further down.",
  stale: "out of date: the file changed after this read. Read it again if you need it."
};

export function gitTrimStub(name, args, content, why) {
  var size = str(content).length;
  return TRIM_MARK + gitTrimLabel(name, args || {}) + " — " + size +
    " chars, " + (GIT_TRIM_WHY[why] || GIT_TRIM_WHY.old) + "]";
}

export function gitTrimReread(content) {
  var t = str(content);
  return t.indexOf(TRIM_MARK) === 0 && t.indexOf(GIT_TRIM_WHY.superseded) === -1;
}

function gitShrinkArgs(name, args) {
  var out = Object.assign({}, args);
  var changed = false;
  if (typeof out.content === "string" && out.content.length > GIT_TRIM_MIN_CHARS) {
    out.content = "[" + out.content.length + " chars omitted]";
    changed = true;
  }
  if (Array.isArray(out.edits)) {
    var total = 0;
    out.edits.forEach(function (e) { total += str(e && e.old).length + str(e && e.new).length; });
    if (total > GIT_TRIM_MIN_CHARS) {
      out.edits = "[" + out.edits.length + " edits, " + total + " chars omitted]";
      changed = true;
    }
  }
  if (typeof out.body === "string" && out.body.length > GIT_TRIM_MIN_CHARS) {
    out.body = out.body.slice(0, 200) + " [trimmed]";
    changed = true;
  }
  return changed ? out : null;
}

export function gitCompactConvo(convo, options) {
  var opts = options || {};
  var keep = Math.max(1, Math.floor(Number(opts.keepSteps) || GIT_TRIM_KEEP_STEPS));
  var minChars = Number(opts.minChars) > 0 ? Number(opts.minChars) : GIT_TRIM_MIN_CHARS;
  var list = Array.isArray(convo) ? convo : [];
  var steps = [];
  var calls = Object.create(null);
  for (var i = 0; i < list.length; i++) {
    var m = list[i];
    if (m && m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      steps.push(i);
      for (var c = 0; c < m.tool_calls.length; c++) {
        var tc = m.tool_calls[c];
        if (!tc || tc.id == null) continue;
        calls[tc.id] = { name: tc.function && tc.function.name, args: gitArgsOf(tc) };
      }
    }
  }
  if (!steps.length) return list.slice();
  var current = steps[steps.length - 1];
  var cutoff = steps.length > keep ? steps[steps.length - keep] : -1;
  var lastRead = Object.create(null);
  var editedAt = Object.create(null);
  for (var j = 0; j < list.length; j++) {
    var t = list[j];
    if (!t || t.role !== "tool") continue;
    var info = calls[t.tool_call_id];
    if (!info) continue;
    var key = gitReadKey(info.name, info.args);
    if (key) lastRead[key] = j;
    if ((info.name === "write_file" || info.name === "edit_file") && info.args.path && !/^Error:/.test(str(t.content))) {
      editedAt[str(info.args.repo) + "|" + str(info.args.path)] = j;
    }
  }
  return list.map(function (msg, idx) {
    if (!msg) return msg;
    if (msg.role === "tool") {
      if (idx > current) return msg;
      var body = str(msg.content);
      if (body.length <= minChars || body.indexOf(TRIM_MARK) === 0) return msg;
      var about = calls[msg.tool_call_id];
      var name = about ? about.name : "";
      var args = about ? about.args : {};
      if (typeof opts.only === "function" && !opts.only(name)) return msg;
      var k = about ? gitReadKey(name, args) : null;
      var old = idx < cutoff;
      var superseded = k != null && lastRead[k] > idx;
      var stale = name === "read_file" &&
        editedAt[str(args.repo) + "|" + str(args.path)] > idx;
      if (!old && !superseded && !stale) return msg;
      return Object.assign({}, msg, { content: gitTrimStub(name, args, body, superseded ? "superseded" : stale ? "stale" : "old") });
    }
    if (msg.role === "assistant" && idx < cutoff && Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
      var touched = false;
      var next = msg.tool_calls.map(function (tc) {
        var name = tc && tc.function && tc.function.name;
        if (typeof opts.only === "function" && !opts.only(name)) return tc;
        var small = gitShrinkArgs(name, gitArgsOf(tc));
        if (!small) return tc;
        touched = true;
        return Object.assign({}, tc, {
          function: Object.assign({}, tc.function, { arguments: JSON.stringify(small) })
        });
      });
      return touched ? Object.assign({}, msg, { tool_calls: next }) : msg;
    }
    return msg;
  });
}

export function gitConvoChars(convo) {
  try { return JSON.stringify(Array.isArray(convo) ? convo : []).length; } catch (e) { return 0; }
}

export function gitCompactWhenFull(convo, options) {
  var opts = options || {};
  var list = Array.isArray(convo) ? convo : [];
  var most = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : GIT_CONTEXT_DEFAULT_CHARS;
  if (gitConvoChars(list) <= most) return list;
  var out = list;
  for (var i = 0; i < GIT_COMPACT_KEEP_STEPS.length; i++) {
    out = gitCompactConvo(list, Object.assign({}, opts, { keepSteps: GIT_COMPACT_KEEP_STEPS[i] }));
    if (gitConvoChars(out) <= most * 0.6) break;
  }
  return out;
}

function gitLinesOf(content) {
  var text = str(content);
  if (!text) return [];
  var lines = text.split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function gitLineNo(n, width) {
  var s = String(n);
  while (s.length < width) s = " " + s;
  return s;
}

function gitReadPlan(path, total, startLine, endLine, options, size) {
  var opts = options || {};
  var chunk = Number(opts.chunkLines) > 0 ? Number(opts.chunkLines) : GIT_READ_CHUNK_LINES;
  var maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : GIT_READ_MAX_CHARS;
  var hasStart = Number(startLine) > 0;
  var hasEnd = Number(endLine) > 0;
  var s = hasStart ? Math.floor(Number(startLine)) : 1;
  if (s > total) {
    return { error: "Error: start_line " + s + " is past the end of " + path + ", which has " + total + " line" + (total === 1 ? "" : "s") + "." };
  }
  var e = hasEnd ? Math.min(total, Math.floor(Number(endLine))) : total;
  if (e < s) e = s;
  if (!hasStart && !hasEnd && (total > chunk || size > maxChars)) e = Math.min(total, chunk);
  var column = Number(opts.column) > 1 ? Math.floor(Number(opts.column)) : 1;
  return { s: s, e: e, column: column, maxChars: maxChars, lineMax: s === e ? Math.max(GIT_READ_LINE_MAX, maxChars - 300) : GIT_READ_LINE_MAX };
}

function gitReadRows(path, total, plan, lineOf) {
  var width = String(plan.e).length;
  var out = [];
  var used = 0;
  var last = plan.s - 1;
  for (var n = plan.s; n <= plan.e; n++) {
    var line = lineOf(n);
    if (!line) break;
    var text = line.text;
    var left = line.length - (plan.column - 1) - text.length;
    if (plan.column > 1) text = line.length < plan.column ? "[this line has " + line.length + " characters]" : "[from column " + plan.column + "] " + text;
    if (left > 0) {
      text += " [\u2026 " + left + " more characters on this line not shown; read on with start_line=" + n + ", end_line=" + n + ", column=" +
        (line.length - left + 1) + "]";
    }
    var row = gitLineNo(n, width) + "\t" + text;
    if (used + row.length + 1 > plan.maxChars && out.length) break;
    out.push(row);
    used += row.length + 1;
    last = n;
  }
  var whole = plan.s === 1 && last === total;
  var head = whole
    ? path + " — all " + total + " lines"
    : path + " — lines " + plan.s + "-" + last + " of " + total;
  var tail = "";
  if (last < total) {
    tail = "\n[" + (total - last) + " more lines not shown. Call read_file with start_line=" +
      (last + 1) + " and an end_line to read on.]";
  }
  return head + " (line numbers are not part of the file):\n" + out.join("\n") + tail;
}

export function gitReadRange(path, content, startLine, endLine, options) {
  var lines = gitLinesOf(content);
  if (!lines.length) return path + " — empty file (0 lines).";
  var plan = gitReadPlan(path, lines.length, startLine, endLine, options, str(content).length);
  if (plan.error) return plan.error;
  return gitReadRows(path, lines.length, plan, function (n) {
    var line = lines[n - 1];
    return { text: line.slice(plan.column - 1, plan.column - 1 + plan.lineMax), length: line.length };
  });
}

export function gitLineSink(emit, options) {
  var opts = options || {};
  var max = Number(opts.windowChars) > 0 ? Number(opts.windowChars) : GIT_WINDOW_CHARS;
  var overlap = opts.overlap == null ? GIT_WINDOW_OVERLAP : Number(opts.overlap) || 0;
  var decoder = new TextDecoder("utf-8");
  var text = "";
  var line = 1;
  var at = 0;
  var seen = 0;
  var binary = false;
  var stopped = false;
  var flush = function (last) {
    while (!stopped && (last ? text.length : text.length >= max)) {
      var cut = last && text.length <= max ? text.length : text.lastIndexOf("\n", max - 1) + 1;
      if (cut <= 0) {
        cut = Math.min(max, text.length);
        if (emit(text.slice(0, cut), line, at)) stopped = true;
        cut = Math.max(1, cut - overlap);
        at += cut;
        text = text.slice(cut);
        continue;
      }
      var piece = text.slice(0, cut);
      var ended = piece.charCodeAt(cut - 1) === 10;
      if (emit(ended ? piece.slice(0, -1) : piece, line, at)) stopped = true;
      for (var i = piece.indexOf("\n"); i !== -1; i = piece.indexOf("\n", i + 1)) line++;
      at = ended ? 0 : at + cut;
      text = text.slice(cut);
    }
  };
  return {
    push: function (bytes) {
      if (binary || stopped) return false;
      if (seen < GIT_PEEK_BYTES && gitLooksBinary(bytes)) {
        binary = true;
        text = "";
        return false;
      }
      seen += bytes.length;
      text += decoder.decode(bytes, { stream: true });
      if (text.length >= max) flush(false);
      return !stopped;
    },
    end: function () {
      if (!binary && !stopped) {
        text += decoder.decode();
        flush(true);
      }
      text = "";
      return { binary: binary, bytes: seen };
    },
    done: function () { return binary || stopped; }
  };
}

export function gitRangeReader(path, startLine, endLine, options) {
  var opts = options || {};
  var chunk = Number(opts.chunkLines) > 0 ? Number(opts.chunkLines) : GIT_READ_CHUNK_LINES;
  var maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : GIT_READ_MAX_CHARS;
  var s = Number(startLine) > 0 ? Math.floor(Number(startLine)) : 1;
  var e = Number(endLine) > 0 ? Math.max(s, Math.floor(Number(endLine))) : (Number(startLine) > 0 ? Infinity : chunk);
  var from = Number(opts.column) > 1 ? Math.floor(Number(opts.column)) - 1 : 0;
  var room = Math.max(GIT_READ_LINE_MAX, maxChars);
  var rows = Object.create(null);
  var kept = 0;
  var total = 0;
  var sink = gitLineSink(function (piece, line, at) {
    var n = line;
    var pos = 0;
    while (pos <= piece.length) {
      var nl = piece.indexOf("\n", pos);
      var end = nl === -1 ? piece.length : nl;
      var base = n === line ? at : 0;
      if (n >= s && n <= e && (rows[n] || kept < maxChars)) {
        var row = rows[n] || (rows[n] = { text: "", length: 0 });
        var need = from + row.text.length - base;
        if (need < end - pos && row.text.length < room) {
          var got = piece.slice(pos + Math.max(0, need), Math.min(end, pos + Math.max(0, need) + room - row.text.length));
          row.text += got;
          kept += got.length + 8;
        }
        row.length = base + end - pos;
      }
      total = n;
      if (nl === -1) break;
      pos = nl + 1;
      n++;
    }
  }, { overlap: 0, windowChars: opts.windowChars });
  return {
    push: sink.push,
    done: sink.done,
    end: function () {
      var got = sink.end();
      if (got.binary) return "Error: '" + path + "' is a binary file.";
      if (!total) return path + " — empty file (0 lines).";
      var plan = gitReadPlan(path, total, startLine, endLine, opts, got.bytes);
      if (plan.error) return plan.error;
      return gitReadRows(path, total, plan, function (n) {
        var row = rows[n];
        return row ? { text: row.text.slice(0, plan.lineMax), length: row.length } : null;
      });
    }
  };
}

function gitNormWs(s) { return str(s).replace(/\s+/g, " ").trim(); }

function gitLineAt(text, pos) {
  var n = 1;
  for (var i = text.indexOf("\n"); i !== -1 && i < pos; i = text.indexOf("\n", i + 1)) n++;
  return n;
}

export var GIT_EDIT_LINES_SHOWN = 10;

function gitEditNearest(text, old) {
  if (/^\s*\d+\t/.test(old) && old.split("\n").filter(function (l) { return l.trim(); }).every(function (l) { return /^\s*\d+\t/.test(l); })) {
    return " It looks like it still has read_file's line numbers in front of each line; leave those out.";
  }
  var lines = text.split("\n");
  var norm = lines.map(gitNormWs);
  var want = old.split("\n").map(gitNormWs);
  while (want.length && !want[want.length - 1]) want.pop();
  var first = 0;
  while (first < want.length && !want[first]) first++;
  if (first >= want.length) return "";
  var rest = want.slice(first);
  for (var i = 0; i + rest.length <= norm.length; i++) {
    if (norm[i] !== rest[0]) continue;
    var all = true;
    for (var k = 1; k < rest.length; k++) {
      if (norm[i + k] !== rest[k]) { all = false; break; }
    }
    if (all) {
      return " The same text is at " + (rest.length > 1 ? "lines " + (i + 1) + "-" + (i + rest.length) : "line " + (i + 1)) +
        " when spaces and indentation are ignored, so it differs only in whitespace: copy it exactly as read_file shows it.";
    }
  }
  for (var w = 0; w < rest.length; w++) {
    if (rest[w].length < (w === 0 ? 1 : 4)) continue;
    var at = norm.indexOf(rest[w]);
    if (at === -1) continue;
    return " The closest match is line " + (at + 1) + ": " + JSON.stringify(lines[at].replace(/\r$/, "").slice(0, 200)) +
      " (line " + (w + 1) + " of your `old`, ignoring whitespace); the lines around it differ.";
  }
  return "";
}

export function gitApplyEdits(content, edits, path) {
  var where = path ? " in " + path : "";
  if (!Array.isArray(edits) || !edits.length) {
    return { error: "Error: edits must be a non-empty list of {old, new} replacements." };
  }
  var out = str(content);
  var crlf = out.indexOf("\r\n") !== -1;
  var total = 0;
  for (var i = 0; i < edits.length; i++) {
    var e = edits[i] || {};
    var old = e.old == null ? "" : String(e.old);
    var rep = e["new"] == null ? "" : String(e["new"]);
    var every = e.replace_all === true || e.replace_all === "true";
    if (!old) {
      return { error: "Error: edit " + (i + 1) + " has an empty `old`. To create a file use write_file." };
    }
    if (crlf) {
      if (old.indexOf("\r\n") === -1 && out.indexOf(old) === -1) old = old.replace(/\n/g, "\r\n");
      rep = rep.replace(/\r?\n/g, "\r\n");
    }
    var hits = [];
    for (var p = out.indexOf(old); p !== -1; p = out.indexOf(old, p + (every ? old.length : 1))) hits.push(p);
    if (!hits.length) {
      return {
        error: "Error: edit " + (i + 1) + ": the `old` text was not found" + where + "." + gitEditNearest(out, old) +
          " Read the lines again and copy them exactly, without the line numbers. No edits were applied."
      };
    }
    if (hits.length > 1 && !every) {
      var at = hits.map(function (h) { return gitLineAt(out, h); });
      return {
        error: "Error: edit " + (i + 1) + ": the `old` text appears " + hits.length + " times" + where + " (at line" +
          (at.length === 1 ? " " : "s ") + at.slice(0, GIT_EDIT_LINES_SHOWN).join(", ") +
          (at.length > GIT_EDIT_LINES_SHOWN ? " and " + (at.length - GIT_EDIT_LINES_SHOWN) + " more" : "") +
          "). Include more surrounding lines so it matches exactly one place, or set replace_all to change every one. No edits were applied."
      };
    }
    if (every) {
      out = out.split(old).join(rep);
      total += hits.length;
    } else {
      out = out.slice(0, hits[0]) + rep + out.slice(hits[0] + old.length);
      total++;
    }
  }
  return { content: out, applied: total };
}

function gitEditWrong(i, text) { return { error: "Error: edit " + (i + 1) + text + " No edits were applied." }; }

async function gitBigNearest(big, old) {
  if (big.size <= GIT_DIFF_WHOLE_BYTES) return gitEditNearest(await bigText(big), old);
  if (/^\s*\d+\t/.test(old)) return gitEditNearest("", old);
  var lines = old.split("\n");
  var order = lines.map(function (l, i) { return { text: l.trim(), i: i }; }).filter(function (l) { return l.text.length >= 4; })
    .sort(function (a, b) { return b.text.length - a.text.length; }).slice(0, 3);
  for (var k = 0; k < order.length; k++) {
    var found = await bigFind(big, bigBin(order[k].text), false);
    if (!found.count) continue;
    var at = await bigLinesAt(big, found.hits.slice(0, 1));
    return " The closest match is line " + at[0] + ", which holds " + JSON.stringify(order[k].text.slice(0, 200)) + " (line " + (order[k].i + 1) +
      " of your `old`, ignoring spaces at its ends); the lines around it differ.";
  }
  return "";
}

export async function gitBigEdit(big, edits, path) {
  var where = path ? " in " + path : "";
  if (!Array.isArray(edits) || !edits.length) return { error: "Error: edits must be a non-empty list of {old, new} replacements." };
  var out = await bigOpen(big);
  var total = 0;
  for (var i = 0; i < edits.length; i++) {
    var e = edits[i] || {};
    var old = e.old == null ? "" : String(e.old);
    var rep = e["new"] == null ? "" : String(e["new"]);
    var every = e.replace_all === true || e.replace_all === "true";
    if (!old) return { error: "Error: edit " + (i + 1) + " has an empty `old`. To create a file use write_file." };
    var found = null;
    if (big.base.crlf) {
      rep = rep.replace(/\r?\n/g, "\r\n");
      if (old.indexOf("\r\n") === -1 && old.indexOf("\n") !== -1) {
        found = await bigFind(out, bigBin(old), every);
        if (!found.count) {
          old = old.replace(/\n/g, "\r\n");
          found = null;
        }
      }
    }
    if (!found) found = await bigFind(out, bigBin(old), every);
    if (!found.count) {
      return gitEditWrong(i, ": the `old` text was not found" + where + "." + await gitBigNearest(out, old) +
        " Read the lines again and copy them exactly, without the line numbers.");
    }
    if (every && found.count > BIG_HITS_MAX) return gitEditWrong(i, ": the `old` text appears more than " + BIG_HITS_MAX + " times" + where + ", which is too many to replace at once.");
    if (found.count > 1 && !every) {
      var at = await bigLinesAt(out, found.hits.slice(0, GIT_EDIT_LINES_SHOWN));
      return gitEditWrong(i, ": the `old` text appears " + (found.count >= BIG_LISTED_MAX ? "at least " : "") + found.count + " times" + where + " (at lines " + at.join(", ") +
        (found.count > at.length ? " and " + (found.count - at.length) + " more" : "") +
        "). Include more surrounding lines so it matches exactly one place, or set replace_all to change every one.");
    }
    out = bigSplice(out, found.hits, bigBin(old), bigBin(rep));
    total += found.hits.length;
  }
  return { content: await bigTidy(out), applied: total };
}

export function gitLineCount(content) {
  return isBig(content) ? (content.breaks || 0) + 1 : content ? content.split("\n").length : 0;
}

export function gitSameText(a, b) {
  return isBig(a) || isBig(b) ? bigSame(a, b) : a === b;
}

export function gitTextHash(text) {
  if (text == null) return null;
  var s = String(text);
  var h = 0x811c9dc5;
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ("00000000" + h.toString(16)).slice(-8) + ":" + s.length;
}

function gitDiffOps(a, b) {
  var start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  var endA = a.length;
  var endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  var ops = [];
  for (var i = 0; i < start; i++) ops.push([" ", a[i]]);
  var midA = a.slice(start, endA);
  var midB = b.slice(start, endB);
  if (midA.length * midB.length > GIT_DIFF_MAX_LCS) {
    midA.forEach(function (l) { ops.push(["-", l]); });
    midB.forEach(function (l) { ops.push(["+", l]); });
  } else {
    var n = midA.length;
    var m = midB.length;
    var dp = new Array(n + 1);
    for (var x = 0; x <= n; x++) dp[x] = new Uint32Array(m + 1);
    for (var p = n - 1; p >= 0; p--) {
      for (var q = m - 1; q >= 0; q--) {
        dp[p][q] = midA[p] === midB[q] ? dp[p + 1][q + 1] + 1
          : (dp[p + 1][q] >= dp[p][q + 1] ? dp[p + 1][q] : dp[p][q + 1]);
      }
    }
    var ia = 0;
    var ib = 0;
    while (ia < n && ib < m) {
      if (midA[ia] === midB[ib]) { ops.push([" ", midA[ia]]); ia++; ib++; }
      else if (dp[ia + 1][ib] >= dp[ia][ib + 1]) { ops.push(["-", midA[ia]]); ia++; }
      else { ops.push(["+", midB[ib]]); ib++; }
    }
    while (ia < n) ops.push(["-", midA[ia++]]);
    while (ib < m) ops.push(["+", midB[ib++]]);
  }
  for (var k = endA; k < a.length; k++) ops.push([" ", a[k]]);
  return ops;
}

function gitDiffHead(path, before, after) {
  var head = ["diff --git a/" + path + " b/" + path];
  if (before == null) head.push("new file mode 100644");
  if (after == null) head.push("deleted file mode 100644");
  head.push("--- " + (before == null ? "/dev/null" : "a/" + path));
  head.push("+++ " + (after == null ? "/dev/null" : "b/" + path));
  return head;
}

export function gitUnifiedDiff(path, before, after, context) {
  var d = gitDiffRows(before == null ? [] : gitLinesOf(before), after == null ? [] : gitLinesOf(after), context == null ? 3 : context, 1, 1);
  return { text: d.rows.length ? gitDiffHead(path, before, after).concat(d.rows).join("\n") : "", added: d.added, removed: d.removed };
}

function gitDiffRows(a, b, ctx, oldAt, newAt) {
  var ops = gitDiffOps(a, b);
  var oldNo = [];
  var newNo = [];
  var o = oldAt;
  var nn = newAt;
  for (var i = 0; i < ops.length; i++) {
    oldNo.push(o);
    newNo.push(nn);
    if (ops[i][0] !== "+") o++;
    if (ops[i][0] !== "-") nn++;
  }
  var changed = [];
  for (var j = 0; j < ops.length; j++) if (ops[j][0] !== " ") changed.push(j);
  if (!changed.length) return { rows: [], added: 0, removed: 0 };
  var hunks = [];
  var from = Math.max(0, changed[0] - ctx);
  var to = Math.min(ops.length - 1, changed[0] + ctx);
  for (var c = 1; c < changed.length; c++) {
    if (changed[c] - ctx <= to + 1) {
      to = Math.min(ops.length - 1, changed[c] + ctx);
    } else {
      hunks.push([from, to]);
      from = Math.max(0, changed[c] - ctx);
      to = Math.min(ops.length - 1, changed[c] + ctx);
    }
  }
  hunks.push([from, to]);
  var body = [];
  var added = 0;
  var removed = 0;
  hunks.forEach(function (h) {
    var oc = 0;
    var nc = 0;
    var rows = [];
    for (var r = h[0]; r <= h[1]; r++) {
      var op = ops[r];
      if (op[0] !== "+") oc++;
      if (op[0] !== "-") nc++;
      if (op[0] === "+") added++;
      if (op[0] === "-") removed++;
      rows.push(op[0] + op[1]);
    }
    var os = oc ? oldNo[h[0]] : oldNo[h[0]] - 1;
    var ns = nc ? newNo[h[0]] : newNo[h[0]] - 1;
    body.push("@@ -" + os + "," + oc + " +" + ns + "," + nc + " @@");
    rows.forEach(function (row) { body.push(row); });
  });
  return { rows: body, added: added, removed: removed };
}

function gitNewlineBack(text, count) {
  var at = text.length;
  for (var i = 0; i < count; i++) {
    var p = at > 0 ? text.lastIndexOf("\n", at - 1) : -1;
    if (p === -1) return { at: i ? at + 1 : -1, whole: false };
    at = p;
  }
  return { at: at + 1, whole: true };
}

function gitNewlineOn(text, count) {
  var at = -1;
  for (var i = 0; i < count; i++) {
    var p = text.indexOf("\n", at + 1);
    if (p === -1) return { at: i ? at + 1 : -1, whole: false };
    at = p;
  }
  return { at: at + 1, whole: true };
}

async function gitBigAround(base, from, to, ctx) {
  var near = await bigRange(base, from - GIT_DIFF_NEAR_BYTES, from);
  var back = gitNewlineBack(near, ctx + 1);
  var out = { from: 0, to: base.size, core: to, cutHead: false, cutTail: false };
  if (back.whole || near.length < from) {
    out.from = back.at >= 0 ? from - near.length + back.at : from - Math.min(near.length, GIT_DIFF_CLIP_BYTES);
    out.cutHead = back.at < 0;
  }
  var after = await bigRange(base, to, to + GIT_DIFF_NEAR_BYTES);
  var on = gitNewlineOn(after, ctx + 1);
  if (on.whole || to + after.length < base.size) {
    out.to = on.at >= 0 ? to + on.at : to + Math.min(after.length, GIT_DIFF_CLIP_BYTES);
    out.cutTail = on.at < 0;
  }
  return out;
}

async function gitBigShift(big, state, to) {
  var count = bigLineCounter(big.base);
  var n = 0;
  for (; state.i < big.hunks.length && big.hunks[state.i].at + big.hunks[state.i].del <= to; state.i++) {
    var h = big.hunks[state.i];
    var from = await count(h.at);
    n += binBreaks(h.add) - (await count(h.at + h.del) - from);
  }
  return n;
}

async function gitBigDiff(path, before, after, maxChars) {
  await bigOpen(before);
  await bigOpen(after);
  var base = before.base;
  var ctx = 3;
  var marks = bigMarks(before, after);
  var lineOf = bigLineCounter(base);
  var was = { i: 0, off: 0 };
  var now = { i: 0, off: 0 };
  var rows = [];
  var chars = 0;
  var added = 0;
  var removed = 0;
  var next = null;
  for (var m = 0; m < marks.length;) {
    var box = next || await gitBigAround(base, marks[m].at, marks[m].at + marks[m].del, ctx);
    next = null;
    for (m++; m < marks.length; m++) {
      var end = marks[m].at + marks[m].del;
      if (marks[m].at <= box.to && end <= box.core) continue;
      var also = await gitBigAround(base, marks[m].at, end, ctx);
      if (also.from > box.to) {
        next = also;
        break;
      }
      box.core = Math.max(box.core, also.core);
      if (also.to < box.to) continue;
      box.to = also.to;
      box.cutTail = also.cutTail;
    }
    var line = await lineOf(box.from);
    if (box.to - box.from > GIT_DIFF_WHOLE_BYTES) {
      var span = await lineOf(box.to) - line;
      var wasOff = await gitBigShift(before, was, box.to);
      var nowOff = await gitBigShift(after, now, box.to);
      rows.push("@@ -" + (line + was.off + 1) + "," + (span + wasOff) + " +" + (line + now.off + 1) + "," + (span + nowOff) + " @@\n\\ too long to show line by line");
      removed += span + wasOff;
      added += span + nowOff;
      was.off += wasOff;
      now.off += nowOff;
      continue;
    }
    var text = await bigRange(base, box.from, box.to);
    var oldBin = bigRegion(before.hunks, was, text, box.from, box.to);
    var newBin = bigRegion(after.hunks, now, text, box.from, box.to);
    var show = function (bin) { return (box.cutHead ? "\u2026" : "") + bigUnbin(bin) + (box.cutTail ? "\u2026" : ""); };
    var d = gitDiffRows(gitLinesOf(show(oldBin)), gitLinesOf(show(newBin)), ctx, line + was.off + 1, line + now.off + 1);
    added += d.added;
    removed += d.removed;
    var part = d.rows.join("\n");
    if (chars < maxChars) rows.push(part);
    chars += part.length + 1;
    var plain = binBreaks(text);
    was.off += binBreaks(oldBin) - plain;
    now.off += binBreaks(newBin) - plain;
  }
  rows = rows.filter(Boolean);
  return { text: rows.length ? gitDiffHead(path, before, after).concat(rows).join("\n") : "", added: added, removed: removed };
}

function gitDiffFit(d, maxChars) {
  return d.text.length > maxChars ? { text: d.text.slice(0, maxChars).replace(/\n[^\n]*$/, "") + "\n\\ diff cut short", added: d.added, removed: d.removed } : d;
}

function gitLinesIn(content) { return content == null ? 0 : isBig(content) ? (content.breaks || 0) + (content.size ? 1 : 0) : gitLinesOf(content).length; }

export async function gitDiffBetween(path, before, after, maxChars) {
  var max = Number(maxChars) > 0 ? Number(maxChars) : GIT_DIFF_KEPT_CHARS;
  if (!isBig(before) && !isBig(after)) return gitDiffFit(gitUnifiedDiff(path, before, after), max);
  if (isBig(before) && isBig(after)) {
    if (before.base.id !== after.base.id) after = await bigAcross(before, after) || after;
    if (before.base.id === after.base.id) return gitDiffFit(await gitBigDiff(path, before, after, max), max);
  }
  var size = (before == null ? 0 : before.length) + (after == null ? 0 : after.length);
  if (isBig(before)) await bigOpen(before);
  if (isBig(after)) await bigOpen(after);
  if (size <= GIT_DIFF_WHOLE_BYTES) {
    return gitDiffFit(gitUnifiedDiff(path, isBig(before) ? await bigText(before) : before, isBig(after) ? await bigText(after) : after), max);
  }
  var added = gitLinesIn(after);
  var removed = gitLinesIn(before);
  return {
    text: gitDiffHead(path, before, after).join("\n") + "\n\\ " + (size / 1048576).toFixed(1) + " MB, too long to show line by line (" + removed + " lines before, " + added + " after)",
    added: added, removed: removed
  };
}

export function gitStageEntry(stage, branch, path) {
  var b = gitStageBranch(stage, branch);
  return b && own(b, path) ? b[path] : null;
}

function gitStageSize(content) { return isBig(content) ? bigWireSize(content) : str(content).length; }

export function gitStagePut(stage, branch, path, content, before, message, diff) {
  if (!gitRefValid(branch)) return "Error: invalid branch name '" + str(branch).slice(0, 100) + "'.";
  if (gitSafePath(path) !== path) return "Error: invalid path '" + str(path).slice(0, 200) + "'.";
  if (!gitStageBranch(stage, branch)) stage[branch] = Object.create(null);
  var had = gitStageEntry(stage, branch, path);
  var files = 0;
  var bytes = 0;
  Object.keys(stage).forEach(function (br) {
    var bm = gitStageBranch(stage, br);
    if (!bm) return;
    Object.keys(bm).forEach(function (p) {
      files++;
      bytes += gitStageSize(bm[p] && bm[p].content);
    });
  });
  if (!had && files >= GIT_STAGE_MAX_FILES) {
    return "Error: this reply already changes " + GIT_STAGE_MAX_FILES + " files — commit, then continue in a new message.";
  }
  if (gitStageSize(content) > GIT_STAGE_MAX_BYTES) {
    return "Error: this change to '" + path + "' writes " + (gitStageSize(content) / 1048576).toFixed(1) + " MB of new text, and one change can write " + Math.round(GIT_STAGE_MAX_BYTES / 1048576) +
      " MB. Use smaller edits with edit_file, in more than one commit if needed.";
  }
  if (bytes - gitStageSize(had && had.content) + gitStageSize(content) > GIT_STAGE_MAX_BYTES) {
    return "Error: the staged changes would pass " + Math.round(GIT_STAGE_MAX_BYTES / 1048576) + " MB of new text — commit what is staged first.";
  }
  var live = had && !had.stale ? had : null;
  stage[branch][path] = {
    content: content,
    before: live ? live.before : (before == null ? null : before),
    existed: live ? live.existed : before != null,
    message: message || (had && had.message) || ""
  };
  if (live ? live.blind : before === undefined) stage[branch][path].blind = true;
  if (diff) gitStageDiff(stage[branch][path], diff);
  return null;
}

export function gitStageFiles(stage, branch) {
  var b = gitStageBranch(stage, branch) || Object.create(null);
  return Object.keys(b).sort().map(function (p) {
    return { path: p, content: b[p].content, before: b[p].before, existed: !!b[p].existed, message: b[p].message || "",
      blind: !!b[p].blind, diff: b[p].diff || null, stats: b[p].stats || null };
  }).filter(function (f) { return !gitSameText(f.content, f.before); });
}

var GIT_CI_DIRS = [".github/workflows/", ".github/actions/", ".gitea/workflows/", ".forgejo/workflows/",
  ".circleci/", ".buildkite/"];
var GIT_CI_FILES = /^(\.gitlab-ci\.ya?ml|\.travis\.ya?ml|azure-pipelines\.ya?ml|jenkinsfile|bitbucket-pipelines\.ya?ml|\.drone\.ya?ml)$/;

export function gitSafePath(raw, allowRoot) {
  var p = str(raw);
  if (/[\\\x00-\x1f\x7f]/.test(p) || /^[A-Za-z]:/.test(p) || p.indexOf("..") !== -1) return null;
  if (p.charAt(0) === "/" && p.replace(/\/+/g, "") !== "") return null;
  var segs = p.split("/").filter(function (s) { return s !== "" && s !== "."; });
  for (var i = 0; i < segs.length; i++) {
    if (segs[i].toLowerCase() === ".git" || gitReservedKey(segs[i])) return null;
  }
  var out = segs.join("/");
  if (!out && !allowRoot) return null;
  return out;
}

export var GIT_SCOPE_MAX_PATHS = 32;
export var GIT_SCOPE_MAX_PATH_CHARS = 300;
export var GIT_SCOPE_MAX_RAW_CHARS = 4000;

export function gitParsePaths(raw) {
  var parts = [];
  if (Array.isArray(raw)) {
    parts = raw.slice(0, GIT_SCOPE_MAX_PATHS * 4).map(function (x) { return typeof x === "string" ? x : ""; });
  } else if (typeof raw === "string") {
    parts = raw.slice(0, GIT_SCOPE_MAX_RAW_CHARS).split(/[,\n\r]+/);
  } else {
    return { set: false, paths: [], dropped: [] };
  }
  var out = [];
  var dropped = [];
  var given = false;
  for (var i = 0; i < parts.length; i++) {
    var t = parts[i].trim();
    if (!t) continue;
    given = true;
    var clean = t.length <= GIT_SCOPE_MAX_PATH_CHARS ? gitSafePath(t.replace(/^\/+/, "").replace(/\/+$/, "")) : null;
    if (!clean) { dropped.push(t.slice(0, 80)); continue; }
    if (out.indexOf(clean) === -1 && out.length < GIT_SCOPE_MAX_PATHS) out.push(clean);
  }
  return { set: given, paths: out, dropped: dropped };
}

export function gitPathInScope(cfg, path) {
  if (!cfg || !cfg.pathsSet) return true;
  var p = str(path).replace(/^\/+|\/+$/g, "");
  var list = cfg.paths || [];
  for (var i = 0; i < list.length; i++) {
    var pre = list[i];
    if (p === pre || p.indexOf(pre + "/") === 0) return true;
  }
  return false;
}

export function gitDirInScope(cfg, dir) {
  if (!cfg || !cfg.pathsSet) return true;
  var d = str(dir).replace(/^\/+|\/+$/g, "");
  if (gitPathInScope(cfg, d)) return true;
  var list = cfg.paths || [];
  for (var i = 0; i < list.length; i++) {
    if (!d || list[i].indexOf(d + "/") === 0) return true;
  }
  return false;
}

export function gitScopeRefusal(cfg, path) {
  var list = (cfg && cfg.paths) || [];
  return "Error: '" + str(path).slice(0, 200) + "' in " + (cfg ? cfg.repo : "this repository") +
    " is outside the paths the user limited this repository to (" + (list.length ? list.join(", ") : "none are valid") +
    "). Only files under those paths can be read, searched, listed or changed. Work within them, or tell the user the task needs a path outside them.";
}

export function gitScopeListing(cfg, text) {
  if (!cfg || !cfg.pathsSet) return text;
  var lines = str(text).split("\n");
  var kept = lines.filter(function (line) {
    var m = /^(dir|file|tree|blob|symlink|submodule)\t([^\t]*?)(?: \(\d+ bytes\))?$/.exec(line);
    if (!m) return false;
    return m[1] === "dir" || m[1] === "tree" ? gitDirInScope(cfg, m[2]) : gitPathInScope(cfg, m[2]);
  });
  return kept.length ? kept.join("\n") : "(nothing here is inside the paths this repository is limited to)";
}

export function gitScopeSnapshot(cfg, snap) {
  if (!snap || !cfg || !cfg.pathsSet) return snap;
  var keep = function (p) { return gitPathInScope(cfg, p); };
  var pick = function (map) {
    var out = Object.create(null);
    Object.keys(map).forEach(function (p) { if (keep(p)) out[p] = map[p]; });
    return out;
  };
  return {
    files: pick(snap.files), sizes: pick(snap.sizes), big: pick(snap.big), binary: pick(snap.binary),
    packed: pick(snap.packed || {}), packs: snap.packs || [],
    paths: snap.paths.filter(keep), partial: snap.partial, cut: !!snap.cut, after: snap.after || ""
  };
}

export function gitIsCiPath(raw) {
  var segs = str(raw).replace(/\\/g, "/").split("/").filter(function (s) { return s !== "" && s !== "."; });
  var p = segs.join("/").toLowerCase();
  if (!p) return false;
  for (var i = 0; i < GIT_CI_DIRS.length; i++) {
    var dir = GIT_CI_DIRS[i];
    if ((p + "/").indexOf(dir) === 0) return true;
  }
  return GIT_CI_FILES.test(segs[segs.length - 1].toLowerCase());
}

export function gitNeedsReview(cfg, branch, path) {
  if (gitJobOn(cfg) && gitSameBranch(branch, cfg.resolvedBranch || cfg.branch)) return gitIsCiPath(path);
  var def = cfg && (cfg.defaultBranch || (!cfg.branch ? cfg.resolvedBranch : null));
  if (def && gitSameBranch(branch, def)) return true;
  return gitIsCiPath(path);
}

export function gitBranchNeedsReview(cfg, stage, branch) {
  var files = gitStageFiles(stage, branch);
  for (var i = 0; i < files.length; i++) {
    if (gitNeedsReview(cfg, branch, files[i].path)) return true;
  }
  return false;
}

export function gitStageBranches(stage) {
  return Object.keys(stage || {}).filter(function (br) { return gitStageFiles(stage, br).length > 0; });
}

export function gitMessageClean(raw) {
  return str(raw).replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, GIT_COMMIT_MESSAGE_MAX).trim();
}

export function gitMessageSubject(msg) {
  return str(msg).split("\n")[0].trim().slice(0, GIT_COMMIT_SUBJECT_MAX);
}

export function gitCommitMessage(files, explicit) {
  var given = gitMessageClean(explicit);
  if (given) return given;
  for (var i = 0; i < files.length; i++) {
    var mine = gitMessageClean(files[i].message);
    if (mine) return mine;
  }
  var names = files.map(function (f) { return f.path.split("/").pop(); });
  return ("Update " + names.slice(0, 4).join(", ") + (names.length > 4 ? " and " + (names.length - 4) + " more" : "")).slice(0, GIT_COMMIT_SUBJECT_MAX);
}

function gitWasOf(before) { return !isBig(before) ? gitTextHash(before) : before.hunks.length ? before.id || null : before.base.id; }

export async function gitStageWrite(stage, branch, path, content, before, message) {
  var diff = isBig(content) || isBig(before) ? await gitDiffBetween(path, before == null ? null : before, content) : null;
  return gitStagePut(stage, branch, path, content, before, message, diff);
}

export async function gitStageReady(stage) {
  var branches = Object.keys(stage || {});
  for (var i = 0; i < branches.length; i++) {
    var b = gitStageBranch(stage, branches[i]) || {};
    for (var p in b) {
      var e = b[p];
      if (!e || e.stale || (!isBig(e.content) && !isBig(e.before))) continue;
      try {
        if (isBig(e.before) && e.before.hunks.length) await bigId(e.before);
        if (!e.diff) gitStageDiff(e, await gitDiffBetween(p, e.existed ? e.before : null, e.content));
      } catch (err) {
        if (err && err.gone) e.stale = true;
      }
    }
  }
}

export function gitStagedDiff(f) {
  if (f.diff) return f.diff;
  if (!isBig(f.content) && !isBig(f.before)) return gitUnifiedDiff(f.path, f.existed ? f.before : null, f.content);
  return Object.assign({ text: gitDiffHead(f.path, f.existed ? f.before : null, f.content).join("\n") + "\n\\ diff not shown", added: 0, removed: 0 }, f.stats);
}

export function gitStagedPayload(cfg, branch, files, message, baseSha) {
  var diffs = [];
  var added = 0;
  var removed = 0;
  var size = 0;
  var out = files.map(function (f) {
    var d = gitStagedDiff(f);
    added += d.added;
    removed += d.removed;
    if (d.text && size < GIT_DIFF_MAX_CHARS) {
      diffs.push(d.text);
      size += d.text.length;
    }
    var one = { path: f.path, content: f.content, existed: !!f.existed, was: f.existed ? gitWasOf(f.before) : null };
    if (isBig(f.content)) {
      one.patch = bigWire(f.content);
      one.content = "";
    }
    return one;
  });
  var diff = diffs.join("\n");
  if (diff.length > GIT_DIFF_MAX_CHARS) diff = diff.slice(0, GIT_DIFF_MAX_CHARS) + "\n\\ diff cut short";
  return {
    v: 1,
    repo: cfg.repo,
    provider: cfg.provider,
    host: cfg.host || "",
    branch: branch,
    baseSha: baseSha || null,
    message: gitCommitMessage(files, message),
    files: out,
    diff: diff,
    stats: { files: out.length, added: added, removed: removed }
  };
}

export function gitParseStaged(raw, repo, refRe) {
  if (!raw || typeof raw !== "object") return null;
  if (typeof raw.repo !== "string" || raw.repo !== repo) return null;
  var branch = typeof raw.branch === "string" ? raw.branch : "";
  if (!branch || !gitRefValid(branch) || (refRe && !refRe.test(branch))) return null;
  if (!Array.isArray(raw.files) || !raw.files.length || raw.files.length > GIT_STAGE_MAX_FILES) return null;
  var bytes = 0;
  var seen = Object.create(null);
  var files = [];
  var bases = Object.create(null);
  for (var i = 0; i < raw.files.length; i++) {
    var f = raw.files[i];
    if (!f || typeof f !== "object") return null;
    var p = gitSafePath(str(f.path).replace(/\/+$/, ""));
    if (!p || p.length > 400 || seen[p]) return null;
    seen[p] = true;
    if (f.content !== null && typeof f.content !== "string") return null;
    var content = f.content;
    if (f.patch != null) {
      content = gitStageHeld(f.patch, bases);
      if (!isBig(content)) return null;
    }
    bytes += gitStageSize(content);
    files.push({
      path: p,
      content: content,
      existed: !!f.existed,
      was: typeof f.was === "string" && (/^[0-9a-f]{8}:\d+$/.test(f.was) || bigBaseId(f.was)) ? f.was : null
    });
  }
  if (bytes > GIT_STAGE_MAX_BYTES) return null;
  var message = gitMessageClean(raw.message) || gitCommitMessage(files, "");
  var baseSha = typeof raw.baseSha === "string" && /^[0-9a-f]{40,64}$/i.test(raw.baseSha) ? raw.baseSha : null;
  return { repo: repo, branch: branch, baseSha: baseSha, message: message, files: files };
}

function tarString(bytes, start, len) {
  var end = start;
  var stop = start + len;
  while (end < stop && bytes[end] !== 0) end++;
  return new TextDecoder().decode(bytes.subarray(start, end));
}

function tarSize(bytes, start, len) {
  if (bytes[start] & 0x80) {
    var n = 0;
    for (var i = start + 1; i < start + len; i++) n = n * 256 + bytes[i];
    return n;
  }
  var s = tarString(bytes, start, len).replace(/[\s\0]+/g, "");
  return s ? parseInt(s, 8) || 0 : 0;
}

function tarPax(data) {
  var text = new TextDecoder().decode(data);
  var out = {};
  var at = 0;
  while (at < text.length) {
    var sp = text.indexOf(" ", at);
    if (sp === -1) break;
    var len = parseInt(text.slice(at, sp), 10);
    if (!(len > 0)) break;
    var rec = text.slice(sp + 1, at + len);
    var eq = rec.indexOf("=");
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1).replace(/\n$/, "");
    at += len;
  }
  return out;
}

function tarBlank(bytes, off) {
  for (var i = off; i < off + 512; i++) if (bytes[i] !== 0) return false;
  return true;
}

export var TAR_MAX_ENTRIES = 100000;

export function tarEntries(bytes) {
  var out = [];
  var off = 0;
  var longName = null;
  var paxPath = null;
  var paxLink = null;
  var seen = 0;
  while (off + 512 <= bytes.length) {
    if (tarBlank(bytes, off)) break;
    if (++seen > TAR_MAX_ENTRIES) break;
    var name = tarString(bytes, off, 100);
    var size = tarSize(bytes, off + 124, 12);
    if (!(size >= 0) || !Number.isFinite(size)) break;
    var flag = bytes[off + 156];
    var type = flag === 0 ? "0" : String.fromCharCode(flag);
    var magic = tarString(bytes, off + 257, 6);
    var prefix = magic.indexOf("ustar") === 0 ? tarString(bytes, off + 345, 155) : "";
    var modeText = tarString(bytes, off + 100, 8).replace(/[\s\0]+/g, "");
    var mode = modeText ? parseInt(modeText, 8) || 0 : 0;
    var linkName = tarString(bytes, off + 157, 100);
    var start = off + 512;
    var data = bytes.subarray(start, Math.min(bytes.length, start + size));
    var next = start + Math.ceil(size / 512) * 512;
    if (!(next > off)) break;
    off = next;
    if (type === "L") { longName = tarString(data, 0, data.length); continue; }
    if (type === "x") {
      var pax = tarPax(data);
      paxPath = pax.path || null;
      paxLink = pax.linkpath || null;
      continue;
    }
    if (type === "g") continue;
    var full = longName || paxPath || (prefix ? prefix + "/" + name : name);
    var link = paxLink || linkName;
    longName = null;
    paxPath = null;
    paxLink = null;
    out.push({ path: full, type: type, size: size, data: data, mode: mode, link: link });
  }
  return out;
}

function gitLooksBinary(data) {
  var n = Math.min(data.length, 8000);
  for (var i = 0; i < n; i++) if (data[i] === 0) return true;
  return false;
}

var GIT_BULK_EXT = /\.(?:json|jsonl|ndjson|geojson|lock|map|svg|csv|tsv|xml|arb|po|pot|strings|xliff|xlf|snap|log|sql|ipynb)$|\.min\.(?:js|css)$|\.bundle\.js$/i;

export function gitBulkFile(path, size) {
  return Number(size) > GIT_ARCHIVE_BULK_FILE_BYTES && GIT_BULK_EXT.test(str(path));
}

export function gitSnapshotBuilder(options) {
  var opts = options || {};
  var maxFile = Number(opts.maxFileBytes) > 0 ? Number(opts.maxFileBytes) : GIT_ARCHIVE_MAX_FILE_BYTES;
  var maxTotal = Number(opts.maxTotalBytes) > 0 ? Number(opts.maxTotalBytes) : GIT_ARCHIVE_MAX_TOTAL_BYTES;
  var bulkMax = Number(opts.bulkBytes) > 0 ? Number(opts.bulkBytes) : (Number(opts.packBytes) > 0 ? Math.min(GIT_ARCHIVE_BULK_BYTES, maxTotal / 6) : GIT_ARCHIVE_BULK_BYTES);
  var bulkOf = typeof opts.bulk === "function" ? opts.bulk : null;
  var sinkOf = typeof opts.sink === "function" ? opts.sink : null;
  var packMax = Number(opts.packBytes) > 0 ? Number(opts.packBytes) : 0;
  var packFile = Number(opts.packFileBytes) > 0 ? Number(opts.packFileBytes) : GIT_PACK_FILE_BYTES;
  var packChunk = Number(opts.packChunkBytes) > 0 ? Number(opts.packChunkBytes) : GIT_PACK_CHUNK_BYTES;
  var pack = { code: null, bulk: null };
  var packUsed = { code: 0, bulk: 0 };
  var waiting = [];
  var packs = [];
  var decoder = new TextDecoder("utf-8");
  var head = new Uint8Array(512);
  var headAt = 0;
  var entry = null;
  var longName = null;
  var paxPath = null;
  var rows = [];
  var seen = 0;
  var total = 0;
  var bulk = 0;
  var partial = false;
  var ended = false;
  var broken = false;
  var top = null;
  var shared = true;
  var any = false;

  function inner(path) {
    var slash = path.indexOf("/");
    return slash === -1 ? path : path.slice(slash + 1);
  }

  function close() {
    var e = entry;
    entry = null;
    if (e.meta) {
      if (!e.buf) return;
      if (e.type === "L") longName = tarString(e.buf, 0, e.buf.length);
      else paxPath = tarPax(e.buf).path || null;
      return;
    }
    if (e.type === "g") return;
    if (sinkOf) {
      if (e.sink) e.sink.end();
      return;
    }
    any = true;
    var first = e.path.split("/")[0];
    if (top == null) top = first;
    else if (first !== top) shared = false;
    if (e.path.indexOf("/") === -1 && e.type !== "5") shared = false;
    if (!e.file) return;
    var row = { raw: e.path, size: e.size, text: null, big: false, binary: false };
    rows.push(row);
    if (gitLooksBinary(e.buf || e.peek)) {
      row.binary = true;
      return;
    }
    if (!e.buf) {
      row.big = true;
      partial = true;
      return;
    }
    if (e.packed) {
      var into = pack[e.packed] || (pack[e.packed] = { kind: e.packed, parts: [], rows: [], size: 0 });
      into.parts.push(e.buf);
      into.rows.push({ row: row, at: into.size, len: e.size });
      into.size += e.size;
      if (into.size >= packChunk) {
        waiting.push(into);
        pack[e.packed] = null;
      }
      return;
    }
    var text = decoder.decode(e.buf);
    var cost = text.length === e.size ? e.size : text.length * 2;
    total += cost;
    if (e.bulk) bulk += cost;
    row.text = text;
  }

  function open() {
    if (tarBlank(head, 0)) {
      ended = true;
      return;
    }
    if (++seen > TAR_MAX_ENTRIES) {
      ended = true;
      broken = true;
      return;
    }
    var size = tarSize(head, 124, 12);
    if (!(size >= 0) || !Number.isFinite(size)) {
      ended = true;
      broken = true;
      return;
    }
    var name = tarString(head, 0, 100);
    var flag = head[156];
    var type = flag === 0 ? "0" : String.fromCharCode(flag);
    var magic = tarString(head, 257, 6);
    var prefix = magic.indexOf("ustar") === 0 ? tarString(head, 345, 155) : "";
    var meta = type === "L" || type === "x";
    var file = type === "0" || type === "7";
    var path = "";
    if (!meta && type !== "g") {
      path = longName || paxPath || (prefix ? prefix + "/" + name : name);
      longName = null;
      paxPath = null;
    }
    var isBulk = false;
    var hold = false;
    if (meta) hold = size <= GIT_ARCHIVE_META_BYTES;
    var sink = null;
    var packed = "";
    if (file && sinkOf) sink = sinkOf(inner(path), size) || null;
    else if (file) {
      isBulk = !!(bulkOf && bulkOf(inner(path), size));
      hold = size <= maxFile && total + size <= maxTotal && (!isBulk || bulk + size <= bulkMax);
      if (!hold && size <= packFile && (isBulk ? packUsed.bulk < packMax / 3 : packUsed.code + packUsed.bulk < packMax)) {
        hold = true;
        packed = isBulk ? "bulk" : "code";
      }
    }
    entry = {
      path: path, type: type, size: size, file: file, meta: meta, bulk: isBulk, packed: packed, sink: sink,
      peek: file && !hold && !sink ? new Uint8Array(Math.min(size, GIT_PEEK_BYTES)) : null,
      left: size, pad: (512 - (size % 512)) % 512, buf: hold ? new Uint8Array(size) : null, at: 0
    };
    if (!size) close();
  }

  return {
    push: function (chunk) {
      var at = 0;
      while (at < chunk.length && !ended) {
        if (!entry) {
          var n = Math.min(512 - headAt, chunk.length - at);
          head.set(chunk.subarray(at, at + n), headAt);
          headAt += n;
          at += n;
          if (headAt < 512) break;
          headAt = 0;
          open();
          continue;
        }
        if (entry.left > 0) {
          var take = Math.min(entry.left, chunk.length - at);
          if (entry.buf) {
            entry.buf.set(chunk.subarray(at, at + take), entry.at);
            entry.at += take;
          } else if (entry.sink) {
            entry.sink.push(chunk.subarray(at, at + take));
          } else if (entry.peek && entry.at < entry.peek.length) {
            var look = Math.min(take, entry.peek.length - entry.at);
            entry.peek.set(chunk.subarray(at, at + look), entry.at);
            entry.at += look;
          }
          entry.left -= take;
          at += take;
          if (entry.left > 0) break;
        }
        if (entry.pad > 0) {
          var skip = Math.min(entry.pad, chunk.length - at);
          entry.pad -= skip;
          at += skip;
          if (entry.pad > 0) break;
        }
        close();
      }
      return ended;
    },
    settle: async function (last) {
      if (last) {
        ["code", "bulk"].forEach(function (kind) {
          if (pack[kind]) waiting.push(pack[kind]);
          pack[kind] = null;
        });
      }
      while (waiting.length) {
        var p = waiting.shift();
        var gz = await gitGzip(p.parts);
        p.parts = null;
        packUsed[p.kind] += gz.length;
        packs.push(gz);
        p.rows.forEach(function (r) { r.row.packed = { pack: packs.length - 1, at: r.at, len: r.len, of: p.size }; });
      }
    },
    finish: function (how) {
      var cut = !!(how && how.cut) || broken;
      if (entry && entry.left > 0) cut = true;
      else if (entry) close();
      entry = null;
      var strip = shared && any;
      var snap = {
        files: Object.create(null), sizes: Object.create(null), paths: [], big: Object.create(null), binary: Object.create(null),
        packed: Object.create(null), packs: packs, partial: partial, cut: cut, after: ""
      };
      rows.forEach(function (r) {
        var p = (strip ? r.raw.split("/").slice(1).join("/") : r.raw).replace(/^\.\//, "");
        if (!p) return;
        snap.paths.push(p);
        snap.sizes[p] = r.size;
        snap.after = p;
        if (r.big) snap.big[p] = true;
        else if (r.binary) snap.binary[p] = true;
        else if (r.packed) snap.packed[p] = r.packed;
        else snap.files[p] = r.text;
      });
      rows = [];
      snap.paths.sort();
      return snap;
    }
  };
}

export function gitSnapshotFromTar(bytes, options) {
  var builder = gitSnapshotBuilder(options);
  builder.push(bytes);
  return builder.finish();
}

async function gitGzip(parts) {
  var stream = new Blob(parts).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gitUnpack(gz, size) {
  var reader = new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  var out = new Uint8Array(size);
  var at = 0;
  while (true) {
    var r = await reader.read();
    if (r.done) break;
    out.set(r.value, at);
    at += r.value.length;
  }
  return out;
}

export async function gitPackedEach(snap, want, each) {
  var packed = (snap && snap.packed) || {};
  var byPack = [];
  Object.keys(packed).forEach(function (p) {
    if (!want(p)) return;
    var at = packed[p].pack;
    (byPack[at] || (byPack[at] = [])).push(p);
  });
  for (var i = 0; i < byPack.length; i++) {
    if (!byPack[i]) continue;
    var bytes = await gitUnpack(snap.packs[i], packed[byPack[i][0]].of);
    var decoder = new TextDecoder("utf-8");
    byPack[i].sort(function (a, b) { return packed[a].at - packed[b].at; });
    for (var k = 0; k < byPack[i].length; k++) {
      var e = packed[byPack[i][k]];
      if (each(byPack[i][k], decoder.decode(bytes.subarray(e.at, e.at + e.len)))) return;
    }
  }
}

export async function gitPackedText(snap, path) {
  var text = null;
  if (!snap || !own(snap.packed, path)) return null;
  await gitPackedEach(snap, function (p) { return p === path; }, function (p, body) { text = body; });
  return text;
}

export async function gitGunzip(bytes, maxBytes) {
  var cap = Number(maxBytes) > 0 ? Math.min(Number(maxBytes), GIT_UNPACK_MAX_BYTES) : GIT_UNPACK_MAX_BYTES;
  var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  var reader = stream.getReader();
  var out = new Uint8Array(Math.min(cap, Math.max(64 * 1024, (bytes.length || 0) * 4)));
  var size = 0;
  while (true) {
    var r = await reader.read();
    if (r.done) break;
    var need = size + r.value.length;
    if (need > cap) {
      try { await reader.cancel(); } catch (e) { }
      throw new Error("archive too large once unpacked");
    }
    if (need > out.length) {
      var grown = new Uint8Array(Math.min(cap, Math.max(need, out.length * 2)));
      grown.set(out.subarray(0, size));
      out = grown;
    }
    out.set(r.value, size);
    size = need;
  }
  return out.subarray(0, size);
}

export function gitSnapshotList(snap, dir, stage) {
  var base = str(dir).replace(/^\/+|\/+$/g, "");
  var prefix = base ? base + "/" : "";
  var dirs = Object.create(null);
  var files = Object.create(null);
  var add = function (p, size) {
    if (prefix && p.indexOf(prefix) !== 0) return;
    var rest = p.slice(prefix.length);
    if (!rest) return;
    var slash = rest.indexOf("/");
    if (slash === -1) files[p] = size;
    else dirs[prefix + rest.slice(0, slash)] = true;
  };
  snap.paths.forEach(function (p) { add(p, snap.sizes[p] || 0); });
  Object.keys(stage || {}).forEach(function (p) {
    if (!own(stage, p) || !stage[p]) return;
    if (stage[p].content == null) { delete files[p]; return; }
    add(p, stage[p].content.length);
  });
  var rows = [];
  Object.keys(dirs).sort().forEach(function (d) { rows.push("dir\t" + d); });
  Object.keys(files).sort().forEach(function (f) { rows.push("file\t" + f + " (" + files[f] + " bytes)"); });
  if (!rows.length) {
    if (base && (snap.files[base] != null || snap.sizes[base] != null)) return "'" + base + "' is a file — use read_file.";
    return base ? "Error: no directory '" + base + "' in the repository." : "(empty directory)";
  }
  return rows.join("\n");
}

export var GIT_GREP_PATTERN_MAX = 300;
export var GIT_GREP_CONTEXT_MAX = 10;
export var GIT_GREP_LIMIT_MAX = 200;
export var GIT_GREP_FILES_LIMIT = 100;
export var GIT_GREP_WORK_CHARS = 192 * 1024 * 1024;
export var GIT_GREP_TIME_MS = 10000;
export var GIT_GREP_LINE_SCAN = 4000;
export var GIT_GREP_LINE_OVERLAP = 1000;
export var GIT_GREP_SHOWN = 300;
export var GIT_GLOB_MAX = 200;

export function gitRegexRisk(source) {
  var s = str(source);
  if (s.length > GIT_GREP_PATTERN_MAX) return "the pattern is longer than " + GIT_GREP_PATTERN_MAX + " characters";
  var stack = [{ q: false }];
  var closed = null;
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    var after = closed;
    closed = null;
    if (ch === "\\") {
      var nx = s.charAt(i + 1);
      if (/[1-9]/.test(nx) || nx === "k") return "backreferences are not supported";
      i++;
      continue;
    }
    if (ch === "[") {
      i++;
      if (s.charAt(i) === "^") i++;
      while (i < s.length && s.charAt(i) !== "]") {
        if (s.charAt(i) === "\\") i++;
        i++;
      }
      continue;
    }
    if (ch === "(") {
      stack.push({ q: false });
      continue;
    }
    if (ch === ")") {
      var g = stack.length > 1 ? stack.pop() : { q: false };
      closed = g;
      if (g.q) stack[stack.length - 1].q = true;
      continue;
    }
    var counted = ch === "{" ? /^\{\d+,\d*\}/.exec(s.slice(i)) : null;
    if (ch === "*" || ch === "+" || counted) {
      if (after && after.q) return "it repeats a group that already repeats (like (a+)+), which can take forever to match";
      stack[stack.length - 1].q = true;
      if (counted) i += counted[0].length - 1;
    }
  }
  return "";
}

export function gitGlobRegex(pattern) {
  var p = str(pattern);
  if (!p || p.length > GIT_GREP_PATTERN_MAX) return null;
  var out = "";
  var depth = 0;
  for (var i = 0; i < p.length; i++) {
    var c = p.charAt(i);
    if (c === "*") {
      if (p.charAt(i + 1) === "*") {
        var atStart = i === 0 || p.charAt(i - 1) === "/";
        if (atStart && p.charAt(i + 2) === "/") {
          out += "(?:[^/]*/)*";
          i += 2;
          continue;
        }
        out += ".*";
        i++;
        continue;
      }
      out += "[^/]*";
      continue;
    }
    if (c === "?") { out += "[^/]"; continue; }
    if (c === "{") { depth++; out += "(?:"; continue; }
    if (c === "}" && depth > 0) { depth--; out += ")"; continue; }
    if (c === "," && depth > 0) { out += "|"; continue; }
    if (c === "[") {
      var end = p.indexOf("]", i + 2);
      if (end !== -1) {
        var body = p.slice(i + 1, end).replace(/\\/g, "\\\\");
        if (body.charAt(0) === "!") body = "^" + body.slice(1);
        out += "[" + body + "]";
        i = end;
        continue;
      }
    }
    out += c.replace(/[.+^$()|\\[\]{}]/g, "\\$&");
  }
  if (depth) return null;
  try { return new RegExp("^" + out + "$"); } catch (e) { return null; }
}

export function gitGlobMatcher(pattern) {
  var re = gitGlobRegex(pattern);
  if (!re) return null;
  var byName = str(pattern).indexOf("/") === -1;
  return function (rel) {
    var p = str(rel);
    return re.test(byName ? p.slice(p.lastIndexOf("/") + 1) : p);
  };
}

export function gitIgnoreMatcher(text) {
  var rules = [];
  var lines = str(text).split(/\r?\n/);
  for (var i = 0; i < lines.length && rules.length < 400; i++) {
    var line = lines[i].replace(/\s+$/, "");
    if (!line || line.charAt(0) === "#") continue;
    var neg = line.charAt(0) === "!";
    if (neg) line = line.slice(1);
    else if (line.charAt(0) === "\\") line = line.slice(1);
    var dirOnly = /\/$/.test(line);
    line = line.replace(/\/+$/, "");
    var anchored = line.indexOf("/") !== -1;
    line = line.replace(/^\/+/, "");
    if (!line) continue;
    var re = gitGlobRegex(line);
    if (re) rules.push({ re: re, neg: neg, dirOnly: dirOnly, anchored: anchored });
  }
  return function (path) {
    var parts = str(path).split("/");
    var hit = false;
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r];
      for (var d = 1; d <= parts.length; d++) {
        if (d === parts.length && rule.dirOnly) break;
        if (rule.re.test(rule.anchored ? parts.slice(0, d).join("/") : parts[d - 1])) {
          hit = !rule.neg;
          break;
        }
      }
    }
    return hit;
  };
}

export function gitGlobList(paths, pattern, base, options) {
  var opts = options || {};
  var re = gitGlobRegex(pattern);
  if (!re) return { error: "Error: the pattern '" + str(pattern).slice(0, 120) + "' is not a glob that can be read (check its braces)." };
  var cap = Number(opts.max) > 0 ? Number(opts.max) : GIT_GLOB_MAX;
  var skip = typeof opts.skip === "function" ? opts.skip : function () { return false; };
  var dir = str(base).replace(/^\/+|\/+$/g, "");
  var prefix = dir ? dir + "/" : "";
  var seen = Object.create(null);
  var hits = [];
  for (var i = 0; i < (paths || []).length; i++) {
    var p = str(paths[i]);
    if (!p || seen[p]) continue;
    seen[p] = true;
    if (prefix && p.indexOf(prefix) !== 0) continue;
    if (!re.test(p.slice(prefix.length))) continue;
    if (skip(p)) continue;
    hits.push(p);
  }
  hits.sort();
  return { list: hits.slice(0, cap), more: Math.max(0, hits.length - cap), total: hits.length };
}

export function gitRegexLiterals(source, ignoreCase) {
  var s = str(source);
  var best = [];
  var top = "";
  var run = "";
  var single = false;
  var close = function () {
    if (run.length > top.length) top = run;
    run = "";
    single = false;
  };
  var drop = function () {
    if (single) run = run.slice(0, -1);
    close();
  };
  for (var i = 0; i < s.length; i++) {
    var ch = s.charAt(i);
    if (ch === "|") {
      close();
      if (top.length < 3) return null;
      best.push(top);
      top = "";
      continue;
    }
    if (ch === "[") {
      close();
      i++;
      if (s.charAt(i) === "^") i++;
      while (i < s.length && s.charAt(i) !== "]") {
        if (s.charAt(i) === "\\") i++;
        i++;
      }
      continue;
    }
    if (ch === "(") {
      close();
      var depth = 1;
      for (i++; i < s.length && depth; i++) {
        var c = s.charAt(i);
        if (c === "\\") i++;
        else if (c === "[") {
          i++;
          if (s.charAt(i) === "^") i++;
          while (i < s.length && s.charAt(i) !== "]") {
            if (s.charAt(i) === "\\") i++;
            i++;
          }
        } else if (c === "(") depth++;
        else if (c === ")") depth--;
      }
      i--;
      continue;
    }
    if (ch === "*" || ch === "?") { drop(); continue; }
    if (ch === "+") { close(); continue; }
    if (ch === "{" && /^\{\d+(?:,\d*)?\}/.test(s.slice(i, i + 24))) {
      drop();
      i = s.indexOf("}", i);
      continue;
    }
    if (ch === "." || ch === "^" || ch === "$") { close(); continue; }
    if (ch === "\\") {
      ch = s.charAt(++i);
      if (/[A-Za-z0-9]/.test(ch)) {
        if (/[pPkcxu0-9]/.test(ch)) return null;
        close();
        continue;
      }
    }
    if (!ch || (ignoreCase && ch.charCodeAt(0) > 127)) { close(); continue; }
    run += ch;
    single = true;
  }
  close();
  if (top.length < 3) return null;
  best.push(top);
  return best.length > 8 ? null : best.map(function (x) { return ignoreCase ? x.toLowerCase() : x; });
}

export function gitGrepper(options) {
  var o = options || {};
  var mode = o.mode === "files_with_matches" || o.mode === "count" ? o.mode : "content";
  var ctx = o.context == null ? GIT_SEARCH_CONTEXT : Math.max(0, Math.min(GIT_GREP_CONTEXT_MAX, Math.floor(Number(o.context) || 0)));
  var offset = Math.max(0, Math.floor(Number(o.offset) || 0));
  var asked = Number(o.limit) > 0 ? Math.min(GIT_GREP_LIMIT_MAX, Math.floor(Number(o.limit))) : 0;
  var limit = asked || (mode === "content" ? GIT_SEARCH_MAX_MATCHES : GIT_GREP_FILES_LIMIT);
  var perFile = asked || o.wholeFiles ? Infinity : GIT_SEARCH_PER_FILE;
  var maxChars = Number(o.maxChars) > 0 ? Number(o.maxChars) : GIT_SEARCH_MAX_CHARS;
  var workMax = Number(o.workChars) > 0 ? Number(o.workChars) : GIT_GREP_WORK_CHARS;
  var filter = typeof o.filter === "function" ? o.filter : function () { return true; };
  var skip = typeof o.skip === "function" ? o.skip : function () { return false; };
  var pattern = str(o.pattern);
  if (!pattern) return { error: "Error: empty query" };
  var exact = !!o.caseSensitive;
  var needle = exact ? pattern : pattern.toLowerCase();
  var re = null;
  var lits = [needle];
  if (o.regex) {
    var risk = gitRegexRisk(pattern);
    if (risk) return { error: "Error: that regular expression was not run: " + risk + ". Simplify it, or search for a plain string." };
    try { re = new RegExp(pattern, exact ? "g" : "gi"); } catch (e) {
      return { error: "Error: invalid regular expression: " + str(e && e.message).replace(/^Invalid regular expression: /, "").slice(0, 200) };
    }
    lits = gitRegexLiterals(pattern, !exact);
  }
  var work = 0;
  var spent = 0;
  var stopped = false;
  var done = false;
  var blocks = [];
  var fileRows = [];
  var matchCount = 0;
  var used = 0;
  var seenMatches = 0;
  var more = false;
  var full = false;
  var cur = null;
  var inFile = 0;
  var lastHit = 0;
  var files = 0;

  var inLine = function (body, from, to) {
    var size = to - from;
    if (size <= GIT_GREP_LINE_SCAN) {
      work += size + 1;
      re.lastIndex = 0;
      var hit = re.exec(body.slice(from, to));
      return hit ? hit.index : -1;
    }
    for (var s = 0; ; s += GIT_GREP_LINE_SCAN - GIT_GREP_LINE_OVERLAP) {
      var end = Math.min(size, s + GIT_GREP_LINE_SCAN);
      work += end - s;
      re.lastIndex = s ? 1 : 0;
      var m = re.exec(body.slice(from + s, from + end));
      if (m && !(end < size && m.index + m[0].length === end - s && m[0].length < GIT_GREP_LINE_OVERLAP - 1)) return s + m.index;
      if (end === size) return -1;
      if (work > workMax) { stopped = true; return -1; }
    }
  };

  var record = function (body, from, to, col, lineNo, at) {
    if (lineNo === lastHit) return;
    lastHit = lineNo;
    inFile++;
    matchCount++;
    if (mode !== "content") return;
    if (inFile > perFile) { more = true; return; }
    if (seenMatches++ < offset) return;
    if (blocks.length >= limit || full) { more = true; return; }
    var rows = [];
    var start = from;
    for (var b = 1; b <= ctx && start > 0; b++) {
      var stop = start - 1;
      start = stop === 0 ? 0 : body.lastIndexOf("\n", stop - 1) + 1;
      rows.unshift("  " + (lineNo - b) + "\t" + body.slice(start, Math.min(stop, start + GIT_GREP_SHOWN)));
    }
    rows.unshift(cur + ":" + lineNo);
    var reach = re ? 0 : needle.length;
    if (!at && (col + reach <= GIT_GREP_SHOWN - 20 || to - from <= GIT_GREP_SHOWN)) {
      rows.push("> " + lineNo + "\t" + body.slice(from, Math.min(to, from + GIT_GREP_SHOWN)));
    } else {
      var lead = Math.max(0, col - 80);
      rows.push("> " + lineNo + "\t[column " + (at + col + 1) + "] \u2026" + body.slice(from + lead, Math.min(to, from + lead + GIT_GREP_SHOWN)));
    }
    var next = to;
    for (var a = 1; a <= ctx && next < body.length; a++) {
      var head = next + 1;
      next = body.indexOf("\n", head);
      if (next === -1) next = body.length;
      rows.push("  " + (lineNo + a) + "\t" + body.slice(head, Math.min(next, head + GIT_GREP_SHOWN)));
    }
    var block = rows.join("\n");
    if (used + block.length > maxChars && blocks.length) { more = true; full = true; return; }
    blocks.push(block);
    used += block.length;
  };

  var scan = function (body, lineNo, at) {
    if (spent > GIT_GREP_TIME_MS) {
      stopped = true;
      return;
    }
    var started = Date.now();
    var hay = body;
    var find = lits;
    if (find && !exact) {
      hay = body.toLowerCase();
      if (hay.length !== body.length) find = null;
    }
    var next = find ? find.map(function () { return -2; }) : null;
    var counted = 0;
    var first = lineNo;
    var pos = 0;
    var loops = 0;
    while (pos <= body.length && !stopped && !done) {
      var from = pos;
      var near = pos;
      if (find) {
        near = -1;
        for (var k = 0; k < find.length; k++) {
          if (next[k] !== -1 && next[k] < pos) next[k] = hay.indexOf(find[k], pos);
          if (next[k] !== -1 && (near === -1 || next[k] < near)) near = next[k];
        }
        if (near === -1) break;
        from = near === 0 ? 0 : body.lastIndexOf("\n", near - 1) + 1;
      }
      var to = body.indexOf("\n", near);
      if (to === -1) to = body.length;
      for (var nl = body.indexOf("\n", counted); nl !== -1 && nl < from; nl = body.indexOf("\n", counted)) {
        lineNo++;
        counted = nl + 1;
      }
      var col = re ? inLine(body, from, to) : (find ? near - from : body.slice(from, to).toLowerCase().indexOf(needle));
      if (col >= 0) {
        record(body, from, to, col, lineNo, lineNo === first ? at : 0);
        if (mode === "files_with_matches") break;
        if (mode === "content" && more && (full || blocks.length >= limit)) done = true;
      }
      if (work > workMax || ((loops++ & 255) === 0 && spent + Date.now() - started > GIT_GREP_TIME_MS)) stopped = true;
      pos = to + 1;
    }
    spent += Date.now() - started;
  };

  var shut = function () {
    if (inFile) fileRows.push({ path: cur, n: inFile });
    cur = null;
    inFile = 0;
    lastHit = 0;
  };

  return {
    wants: function (p) { return !skip(p) && !!filter(p); },
    feed: function (p, body, line, at) {
      if (done || stopped) return true;
      if (p !== cur) {
        shut();
        cur = p;
        files++;
      }
      if (mode === "files_with_matches" && inFile) return false;
      scan(body, line || 1, at || 0);
      return done || stopped;
    },
    named: function (p) {
      if (p !== cur) shut();
      fileRows.push({ path: p, n: 1 });
      matchCount++;
    },
    mode: mode,
    stop: function () {
      more = true;
      done = true;
    },
    over: function () { return done || stopped; },
    enough: function () { return done || stopped || (mode === "content" && (full || blocks.length >= limit)); },
    empty: function () { return !matchCount; },
    searched: function () { return files; },
    result: function () {
      shut();
      var tail = stopped ? "\n\n[the search stopped early: it ran past its time or size budget. Narrow it with path or glob, or simplify the pattern.]" : "";
      if (mode === "content") {
        var text = blocks.join("\n\n");
        if (more && text) text += "\n\n[more matches not shown \u2014 call again with offset=" + (offset + blocks.length) + ", or narrow the search]";
        return { text: text + (text ? tail : ""), count: blocks.length, files: fileRows.length, truncated: more || stopped, stopped: stopped };
      }
      fileRows.sort(function (a, b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0; });
      var page = fileRows.slice(offset, offset + limit);
      var rest = fileRows.length - offset - page.length;
      var out;
      if (mode === "files_with_matches") {
        out = page.map(function (r) { return r.path; }).join("\n");
      } else {
        out = page.map(function (r) { return r.path + ": " + r.n; }).join("\n") +
          (page.length ? "\nTotal: " + matchCount + " matching line" + (matchCount === 1 ? "" : "s") + " in " + fileRows.length + " file" + (fileRows.length === 1 ? "" : "s") : "");
      }
      if (rest > 0 && out) out += "\n[" + rest + " more file" + (rest === 1 ? "" : "s") + " not shown \u2014 call again with offset=" + (offset + page.length) + "]";
      return { text: out + (out ? tail : ""), count: page.length, files: fileRows.length, truncated: rest > 0 || stopped, stopped: stopped };
    }
  };
}

export function gitGrepFeed(grep, texts) {
  var paths = Object.keys(texts).sort();
  for (var i = 0; i < paths.length; i++) {
    if (typeof texts[paths[i]] !== "string" || !grep.wants(paths[i])) continue;
    if (grep.feed(paths[i], texts[paths[i]])) return true;
  }
  return false;
}

export function gitGrep(texts, options) {
  var grep = gitGrepper(options);
  if (grep.error) return grep;
  gitGrepFeed(grep, texts);
  return grep.result();
}

function gitFragmentRows(fragment, needles, startLine, ctx) {
  var lines = str(fragment).split("\n");
  var hit = -1;
  for (var i = 0; i < lines.length && hit === -1; i++) {
    var low = lines[i].toLowerCase();
    for (var j = 0; j < needles.length; j++) {
      if (needles[j] && low.indexOf(needles[j]) !== -1) { hit = i; break; }
    }
  }
  if (hit === -1) hit = 0;
  var from = Math.max(0, hit - ctx);
  var to = Math.min(lines.length - 1, hit + ctx);
  var rows = [];
  for (var k = from; k <= to; k++) {
    var no = startLine > 0 ? String(startLine + k) + "\t" : "";
    rows.push((k === hit ? "> " : "  ") + no + lines[k].slice(0, 300));
  }
  return { rows: rows, line: startLine > 0 ? startLine + hit : 0 };
}

export function gitFormatMatches(items, query, options) {
  var opts = options || {};
  var ctx = opts.context == null ? GIT_SEARCH_CONTEXT : opts.context;
  var maxChars = Number(opts.maxChars) > 0 ? Number(opts.maxChars) : GIT_SEARCH_MAX_CHARS;
  var cap = Number(opts.maxItems) > 0 ? Number(opts.maxItems) : 10;
  var q = str(query).toLowerCase();
  var out = [];
  var used = 0;
  for (var i = 0; i < (items || []).length && out.length < cap; i++) {
    var it = items[i] || {};
    var path = str(it.path);
    if (!path) continue;
    var block;
    if (Array.isArray(it.text_matches) && it.text_matches.length) {
      var parts = [];
      it.text_matches.slice(0, 2).forEach(function (m) {
        var needles = (m.matches || []).map(function (x) { return str(x && x.text).toLowerCase(); });
        needles.push(q);
        parts.push(gitFragmentRows(m.fragment, needles, 0, ctx).rows.join("\n"));
      });
      block = path + "\n" + parts.join("\n  …\n");
    } else if (it.data != null) {
      var start = Number(it.startline) > 0 ? Number(it.startline) : 0;
      var got = gitFragmentRows(it.data, [q], start, ctx);
      block = path + (got.line ? ":" + got.line : "") + "\n" + got.rows.join("\n");
    } else {
      block = path;
    }
    if (used + block.length > maxChars && out.length) break;
    out.push(block);
    used += block.length;
  }
  return out.length ? out.join("\n\n") : "No matches.";
}

export function gitB64(text) {
  if (isBig(text)) return text;
  var bytes = new TextEncoder().encode(str(text));
  var bin = "";
  for (var i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function gitSeg(p) {
  return String(p).split("/").map(function (sg) {
    if (sg === "." || sg === "..") throw new Error("Invalid path segment in '" + String(p).slice(0, 200) + "'.");
    return encodeURIComponent(sg);
  }).join("/");
}

function gitJsonOf(r) { try { return JSON.parse(r.text); } catch (e) { return null; } }

export async function gitBlobSha(text, bits) {
  var body = new TextEncoder().encode(str(text));
  var head = new TextEncoder().encode("blob " + body.length + "\u0000");
  var all = new Uint8Array(head.length + body.length);
  all.set(head, 0);
  all.set(body, head.length);
  var sum = new Uint8Array(await crypto.subtle.digest(bits === 256 ? "SHA-256" : "SHA-1", all));
  var out = "";
  for (var i = 0; i < sum.length; i++) out += (sum[i] < 16 ? "0" : "") + sum[i].toString(16);
  return out;
}

async function gitRawAt(cfg, call, ref, path) {
  var r;
  if (cfg.provider === "gitlab") {
    r = await call("/projects/" + encodeURIComponent(cfg.repo) + "/repository/files/" + encodeURIComponent(path) + "/raw?ref=" + encodeURIComponent(ref));
  } else if (cfg.provider === "gitea") {
    r = await call("/repos/" + cfg.repo + "/raw/" + gitSeg(path) + "?ref=" + encodeURIComponent(ref));
  } else {
    r = await call("/repos/" + cfg.repo + "/contents/" + gitSeg(path) + "?ref=" + encodeURIComponent(ref), { accept: "application/vnd.github.raw+json" });
  }
  if (r.ok) return { text: r.taken ? r.taken.out || r.taken.text : str(r.text) };
  if (r.status === 404) return { missing: true };
  throw new Error("HTTP " + r.status + " reading '" + path + "' on '" + ref + "'");
}

function gitPlainBytes(bytes) {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return false;
  try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch (e) { return false; }
  return true;
}

export function gitTake(view, over, exact) {
  return async function (body) {
    var reader = body.getReader();
    var parts = [];
    var size = 0;
    var big = null;
    while (true) {
      var r = await reader.read();
      if (r.done) break;
      size += r.value.length;
      var on = true;
      if (!big && size > over) {
        big = view();
        for (var i = 0; i < parts.length && on; i++) on = big.push(parts[i]);
        parts = null;
      }
      if (!big) {
        parts.push(r.value);
      } else {
        if (on) on = big.push(r.value);
        if (big.settle) await big.settle();
        if (!on) {
          try { await reader.cancel(); } catch (e) { }
          break;
        }
      }
    }
    if (big) return { out: big.end() };
    var bytes = new Uint8Array(await new Response(new Blob(parts)).arrayBuffer());
    if (!exact || gitPlainBytes(bytes)) return { text: new TextDecoder().decode(bytes) };
    big = view();
    big.push(bytes);
    return { out: big.end() };
  };
}

async function gitUnmovedBig(cfg, call, ref, f, sha) {
  if (sha && str(sha).length === 40 && isBig(f.before) && str(sha).toLowerCase() === await bigBlobSha(f.before)) return true;
  var now = await gitRawAt(cfg, function (path, opts) {
    return call(path, Object.assign({}, opts, { take: gitTake(function () { return bigBuilder(f.path); }, 0), timeoutMs: GIT_BIG_MS }));
  }, ref, f.path);
  if (now.missing) return f.before == null || f.content == null;
  var held = isBig(now.text) ? now.text : bigOfText(f.path, now.text);
  if (!isBig(held)) return false;
  for (var i = 0; i < 2; i++) {
    var mine = i ? f.content : f.before;
    if (mine == null) continue;
    var big = isBig(mine) ? mine : bigOfText(f.path, mine);
    if (big.size === held.size && await bigId(big) === held.base.id) return true;
  }
  return false;
}

async function gitUnmoved(cfg, call, ref, f, sha) {
  if (isBig(f.before) || isBig(f.content)) return gitUnmovedBig(cfg, call, ref, f, sha);
  if (sha && f.before != null && str(sha).toLowerCase() === await gitBlobSha(f.before, str(sha).length === 64 ? 256 : 160)) return true;
  var now = await gitRawAt(cfg, call, ref, f.path);
  if (now.missing) return f.before == null || f.content == null;
  return now.text === f.before || now.text === f.content;
}

export var GIT_BIG_MS = 60000;

export function gitSendMs(content) { return isBig(content) ? 60000 + Math.ceil(content.size / 1048576) * 2500 : 0; }

export async function gitCommitFiles(cfg, call, branch, files, message, fallback) {
  if (!files.length) return { ok: true, sha: null, files: [] };
  var repo = cfg.repo;
  var r;
  var j;
  var stale = [];
  var kept = [];
  var told = function (res) {
    if (stale.length) res.stale = stale;
    return res;
  };
  var ready = [];
  var sendMs = 0;
  for (var bi = 0; bi < files.length; bi++) {
    var bf = files[bi];
    try {
      if (isBig(bf.content)) await bigOpen(bf.content);
      if (isBig(bf.before)) await bigOpen(bf.before);
    } catch (e) {
      if (!e || !e.gone) return { ok: false, error: "could not read '" + bf.path + "' again: " + str((e && e.message) || e).slice(0, 200) };
      stale.push(bf.path);
      continue;
    }
    sendMs += gitSendMs(bf.content);
    ready.push(bf);
  }
  files = ready;
  if (!files.length) return told({ ok: true, sha: null, files: [] });
  if (cfg.provider === "github") {
    r = await call("/repos/" + repo + "/git/ref/heads/" + gitSeg(branch));
    j = gitJsonOf(r);
    var head = r.ok && j && j.object ? j.object.sha : null;
    if (!head) return { ok: false, error: "HTTP " + r.status + " resolving branch '" + branch + "'" };
    r = await call("/repos/" + repo + "/git/commits/" + head);
    j = gitJsonOf(r);
    var baseTree = r.ok && j && j.tree ? j.tree.sha : null;
    if (!baseTree) return { ok: false, error: "HTTP " + r.status + " reading commit " + head.slice(0, 7) };
    var modes = {};
    var shas = {};
    r = await call("/repos/" + repo + "/git/trees/" + baseTree + "?recursive=1");
    j = gitJsonOf(r);
    ((j && j.tree) || []).forEach(function (e) {
      if (!e || e.type !== "blob") return;
      modes[e.path] = e.mode;
      shas[e.path] = e.sha || "";
    });
    var whole = !!(r.ok && j && Array.isArray(j.tree) && !j.truncated);
    for (var gi = 0; gi < files.length; gi++) {
      var gf = files[gi];
      var same = true;
      if (own(gf, "before")) {
        if (own(shas, gf.path)) same = !shas[gf.path] || await gitUnmoved(cfg, call, head, gf, shas[gf.path]);
        else same = whole ? gf.before == null || gf.content == null : await gitUnmoved(cfg, call, head, gf, "");
      }
      if (same) kept.push(gf); else stale.push(gf.path);
    }
    files = kept;
    var blobs = Object.create(null);
    var have = null;
    for (var ui = 0; ui < files.length; ui++) {
      var uf = files[ui];
      if (!isBig(uf.content)) continue;
      if (!have) {
        have = Object.create(null);
        Object.keys(shas).forEach(function (p) { if (shas[p]) have[shas[p]] = true; });
      }
      var known = await bigBlobSha(uf.content);
      if (have[known]) {
        blobs[uf.path] = known;
        continue;
      }
      r = await call("/repos/" + repo + "/git/blobs", { method: "POST", body: { content: gitB64(uf.content), encoding: "base64" }, timeoutMs: gitSendMs(uf.content) });
      j = gitJsonOf(r);
      if (!r.ok || !j || !j.sha) return { ok: false, error: "HTTP " + r.status + " uploading '" + uf.path + "': " + str(r.text).slice(0, 200) };
      if (j.sha !== known) return { ok: false, error: "'" + uf.path + "' did not reach the host in one piece, so nothing was committed" };
      blobs[uf.path] = j.sha;
    }
    var tree = files.map(function (f) {
      var mode = modes[f.path] || "100644";
      if (blobs[f.path]) return { path: f.path, mode: mode, type: "blob", sha: blobs[f.path] };
      if (f.content == null) return { path: f.path, mode: mode, type: "blob", sha: null };
      return { path: f.path, mode: mode, type: "blob", content: f.content };
    }).filter(function (e) { return e.sha !== null || modes[e.path]; });
    if (!tree.length) return told({ ok: true, sha: head, files: [] });
    r = await call("/repos/" + repo + "/git/trees", { method: "POST", body: { base_tree: baseTree, tree: tree } });
    j = gitJsonOf(r);
    if (!r.ok || !j || !j.sha) return { ok: false, error: "HTTP " + r.status + " writing the tree: " + str(r.text).slice(0, 200) };
    r = await call("/repos/" + repo + "/git/commits", { method: "POST", body: { message: message, tree: j.sha, parents: [head] } });
    j = gitJsonOf(r);
    if (!r.ok || !j || !j.sha) return { ok: false, error: "HTTP " + r.status + " writing the commit: " + str(r.text).slice(0, 200) };
    var made = j.sha;
    r = await call("/repos/" + repo + "/git/refs/heads/" + gitSeg(branch), { method: "PATCH", body: { sha: made, force: false } });
    if (!r.ok) return { ok: false, error: "HTTP " + r.status + " moving '" + branch + "' (it may have moved meanwhile): " + str(r.text).slice(0, 200) };
    return told({ ok: true, sha: made, files: files.map(function (f) { return f.path; }) });
  }
  if (cfg.provider === "gitlab") {
    for (var li = 0; li < files.length; li++) {
      if (!own(files[li], "before") || await gitUnmoved(cfg, call, branch, files[li], "")) kept.push(files[li]);
      else stale.push(files[li].path);
    }
    files = kept;
    if (!files.length) return told({ ok: true, sha: null, files: [] });
    var actions = files.map(function (f) {
      if (f.content == null) return { action: "delete", file_path: f.path };
      return { action: f.existed ? "update" : "create", file_path: f.path, content: f.content, encoding: isBig(f.content) ? "base64" : "text" };
    });
    r = await call("/projects/" + encodeURIComponent(repo) + "/repository/commits", {
      method: "POST", body: { branch: branch, commit_message: message, actions: actions }, timeoutMs: sendMs || undefined
    });
    j = gitJsonOf(r);
    if (r.ok && j && j.id) return told({ ok: true, sha: j.id, files: files.map(function (f) { return f.path; }) });
    if (!fallback) return { ok: false, error: "HTTP " + r.status + " committing: " + str(r.text).slice(0, 200) };
    return told(await gitCommitEach(cfg, branch, files, message, fallback));
  }
  if (cfg.provider === "gitea") {
    var ops = [];
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      var sha = null;
      var got = await call("/repos/" + repo + "/contents/" + gitSeg(f.path) + "?ref=" + encodeURIComponent(branch));
      var gj = got.ok ? gitJsonOf(got) : null;
      if (gj && gj.sha) sha = gj.sha;
      if (own(f, "before") && !(sha || got.status !== 404 ? await gitUnmoved(cfg, call, branch, f, sha) : f.before == null || f.content == null)) {
        stale.push(f.path);
        continue;
      }
      kept.push(f);
      if (f.content == null) {
        if (sha) ops.push({ operation: "delete", path: f.path, sha: sha });
        continue;
      }
      var op = { operation: sha ? "update" : "create", path: f.path, content: gitB64(f.content) };
      if (sha) op.sha = sha;
      ops.push(op);
    }
    if (!ops.length) return told({ ok: true, sha: null, files: [] });
    r = await call("/repos/" + repo + "/contents", { method: "POST", body: { branch: branch, message: message, files: ops }, timeoutMs: sendMs || undefined });
    j = gitJsonOf(r);
    if (r.ok) {
      return told({ ok: true, sha: (j && j.commit && j.commit.sha) || null, files: ops.map(function (o) { return o.path; }) });
    }
    if (fallback && (r.status === 404 || r.status === 405 || r.status === 501)) {
      return told(await gitCommitEach(cfg, branch, kept, message, fallback));
    }
    return { ok: false, error: "HTTP " + r.status + " committing: " + str(r.text).slice(0, 200) };
  }
  if (fallback) return gitCommitEach(cfg, branch, files, message, fallback);
  return { ok: false, error: "this provider cannot commit" };
}

async function gitCommitEach(cfg, branch, files, message, provider) {
  var done = [];
  var failed = [];
  for (var i = 0; i < files.length; i++) {
    var f = files[i];
    try {
      if (f.content == null) {
        if (await provider.deleteFile(cfg, branch, f.path, message)) done.push(f.path);
        else failed.push(f.path);
      } else {
        var w = await provider.writeFile(cfg, branch, f.path, f.content, message);
        if (/^Error:/.test(str(w))) failed.push(f.path); else done.push(f.path);
      }
    } catch (e) {
      failed.push(f.path);
    }
  }
  if (failed.length) {
    return { ok: done.length > 0, partial: true, sha: null, files: done, failed: failed,
      error: "could not commit " + failed.join(", ") };
  }
  return { ok: true, sha: null, files: done, perFile: true };
}

export function gitArchiveUrl(cfg, apiBase, branch) {
  if (cfg.provider === "github") return apiBase + "/repos/" + cfg.repo + "/tarball/" + gitSeg(branch);
  if (cfg.provider === "gitlab") {
    return apiBase + "/projects/" + encodeURIComponent(cfg.repo) + "/repository/archive.tar.gz?sha=" + encodeURIComponent(branch);
  }
  if (cfg.provider === "gitea") return apiBase + "/repos/" + cfg.repo + "/archive/" + gitSeg(branch) + ".tar.gz";
  return null;
}

export var GIT_ARCHIVE_MAX_REDIRECTS = 4;
var GIT_ARCHIVE_HOST_HOPS = { "api.github.com": { "codeload.github.com": 1 } };

function gitHostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ""; }
}

export function gitArchiveKeepsAuth(fromUrl, toUrl) {
  var from = gitHostOf(fromUrl);
  var to = gitHostOf(toUrl);
  if (!from || !to) return false;
  if (from === to) return true;
  return !!(GIT_ARCHIVE_HOST_HOPS[from] && GIT_ARCHIVE_HOST_HOPS[from][to]);
}

function gitHeadersWithoutAuth(headers) {
  var out = {};
  for (var k in headers) {
    if (!Object.prototype.hasOwnProperty.call(headers, k)) continue;
    var lk = k.toLowerCase();
    if (lk === "authorization" || lk === "private-token" || lk === "cookie") continue;
    out[k] = headers[k];
  }
  return out;
}

export var GIT_ARCHIVE_MS = 60000;

export async function gitFetchArchive(url, headers, capBytes, fetchImpl, timeoutMs) {
  var ctl = typeof AbortController === "function" ? new AbortController() : null;
  var ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : GIT_ARCHIVE_MS;
  var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) { } }, ms) : null;
  try {
    return await gitFetchArchiveIn(url, headers, capBytes, fetchImpl, ctl ? ctl.signal : null);
  } catch (e) {
    if (ctl && ctl.signal.aborted) return { ok: false, status: 504, timedOut: true };
    return { ok: false, status: 502 };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function gitFollow(url, headers, fetchImpl, signal) {
  var run = fetchImpl || fetch;
  var origin = url;
  var at = url;
  var sendHeaders = headers || {};
  var res = null;
  for (var hop = 0; hop <= GIT_ARCHIVE_MAX_REDIRECTS; hop++) {
    res = await run(at, signal ? { headers: sendHeaders, redirect: "manual", signal: signal } : { headers: sendHeaders, redirect: "manual" });
    if (!(res.status >= 300 && res.status < 400)) break;
    var loc = res.headers && res.headers.get ? res.headers.get("location") : null;
    try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (e) { }
    if (!loc || hop === GIT_ARCHIVE_MAX_REDIRECTS) return { fail: { ok: false, status: res.status } };
    var next;
    try { next = new URL(loc, at).toString(); } catch (e) { return { fail: { ok: false, status: res.status } }; }
    if (!/^https:/i.test(next) || mcpHostBlocked(new URL(next).hostname) !== "") return { fail: { ok: false, status: res.status } };
    if (!gitArchiveKeepsAuth(origin, next)) sendHeaders = gitHeadersWithoutAuth(sendHeaders);
    at = next;
  }
  return { res: res };
}

async function gitFetchArchiveIn(url, headers, capBytes, fetchImpl, signal) {
  var hopped = await gitFollow(url, headers, fetchImpl, signal);
  if (hopped.fail) return hopped.fail;
  var res = hopped.res;
  if (!res.ok || !res.body) return { ok: false, status: res.status };
  var len = Number(res.headers && res.headers.get && res.headers.get("content-length"));
  if (Number.isFinite(len) && len > capBytes) {
    try { await res.body.cancel(); } catch (e) { }
    return { ok: false, tooBig: true };
  }
  var reader = res.body.getReader();
  var parts = [];
  var size = 0;
  while (true) {
    var r = await reader.read();
    if (r.done) break;
    size += r.value.length;
    if (size > capBytes) {
      try { await reader.cancel(); } catch (e) { }
      return { ok: false, tooBig: true };
    }
    parts.push(r.value);
  }
  var bytes = new Uint8Array(size);
  var at = 0;
  parts.forEach(function (p) { bytes.set(p, at); at += p.length; });
  return { ok: true, bytes: bytes };
}

export async function gitFetchSnapshot(url, headers, options) {
  var opts = options || {};
  var cap = Number(opts.capBytes) > 0 ? Number(opts.capBytes) : GIT_ARCHIVE_DEFAULT_MB * 1024 * 1024;
  var unpackCap = Number(opts.unpackBytes) > 0 ? Number(opts.unpackBytes) : GIT_ARCHIVE_STREAM_MAX_BYTES;
  var ms = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : GIT_ARCHIVE_MS;
  var ctl = typeof AbortController === "function" ? new AbortController() : null;
  var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) { } }, ms) : null;
  var timedOut = function () { return !!(ctl && ctl.signal.aborted); };
  try {
    var hopped = await gitFollow(url, headers, opts.fetchImpl, ctl ? ctl.signal : null);
    if (hopped.fail) return hopped.fail;
    var res = hopped.res;
    if (!res.ok || !res.body) return { ok: false, status: res.status };
    var builder = gitSnapshotBuilder(opts);
    var stop = typeof opts.stop === "function" ? opts.stop : null;
    var packed = 0;
    var unpacked = 0;
    var over = false;
    var counted = res.body.pipeThrough(new TransformStream({
      transform: function (chunk, out) {
        packed += chunk.length;
        if (packed > cap) {
          over = true;
          out.terminate();
          return;
        }
        out.enqueue(chunk);
      }
    }));
    var reader = counted.pipeThrough(new DecompressionStream("gzip")).getReader();
    var cut = "";
    try {
      while (true) {
        var r = await reader.read();
        if (r.done) break;
        unpacked += r.value.length;
        var ended = builder.push(r.value);
        await builder.settle(false);
        if (ended || (stop && stop())) break;
        if (unpacked > unpackCap) {
          cut = "size";
          break;
        }
      }
      if (over && !cut) cut = "size";
    } catch (e) {
      cut = over ? "size" : (timedOut() ? "time" : "broken");
    }
    try { await reader.cancel(); } catch (e) { }
    if (opts.sink) return { ok: !cut, why: cut, bytes: packed, unpacked: unpacked };
    await builder.settle(true);
    var snap = builder.finish({ cut: !!cut });
    if (snap.cut && !snap.paths.length) return { ok: false, tooBig: cut === "size", timedOut: cut === "time", status: cut === "time" ? 504 : 502 };
    if (snap.cut) snap.why = cut || "broken";
    return { ok: true, snap: snap, bytes: packed, unpacked: unpacked };
  } catch (e) {
    if (timedOut()) return { ok: false, status: 504, timedOut: true };
    return { ok: false, status: 502 };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function gitLeftNote(left, sizes) {
  if (!left || !left.length) return "";
  var bytes = 0;
  var dirs = Object.create(null);
  left.forEach(function (p) {
    bytes += Number(sizes && sizes[p]) || 0;
    var d = p.indexOf("/") === -1 ? "" : p.slice(0, p.lastIndexOf("/"));
    dirs[d] = (dirs[d] || 0) + 1;
  });
  var where = left.length <= 4
    ? left.join(", ")
    : Object.keys(dirs).sort(function (a, b) { return dirs[b] - dirs[a] || (a < b ? -1 : 1); }).slice(0, 4).map(function (d) {
      return (d ? d + "/" : "the top folder") + " (" + dirs[d] + ")";
    }).join(", ") + (Object.keys(dirs).length > 4 ? " and elsewhere" : "");
  var size = bytes >= 1048576 ? ", " + (bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1) + " MB" : "";
  return left.length + " large data file" + (left.length === 1 ? "" : "s") + size + " not included in this search: " + where +
    ". To search " + (left.length === 1 ? "it" : "them") + ", call search_code again with path or glob set to " + (left.length === 1 ? "it" : "one of these") + ".";
}

export function gitSnapshotNote(snap, left) {
  if (!snap) return "";
  var notes = [];
  if (snap.cut) {
    notes.push("The repository archive is too large to read to the end" + (snap.after ? ", so files that sort after '" + snap.after + "' were not searched" : "") + ".");
  }
  var rest = gitLeftNote(left || [], snap.sizes);
  if (rest) notes.push(rest);
  return notes.length ? "\n\n[" + notes.join(" ") + "]" : "";
}

export var GIT_LOG_TAIL_CHARS = 8000;
export var GIT_LOG_SCAN_BYTES = 32 * 1024 * 1024;
export var GIT_LOG_MS = 30000;
export var GIT_LOG_JOBS = 3;

export async function gitFetchTail(url, headers, tailBytes, fetchImpl, timeoutMs) {
  var keep = Math.max(1024, Number(tailBytes) || GIT_LOG_TAIL_CHARS);
  for (var attempt = 0; attempt < 2; attempt++) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : GIT_LOG_MS;
    var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) { } }, ms) : null;
    var got;
    try {
      got = await gitFetchTailIn(url, headers, keep, fetchImpl, ctl ? ctl.signal : null);
    } catch (e) {
      got = ctl && ctl.signal.aborted ? { ok: false, status: 504, timedOut: true } : { ok: false, status: 502 };
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (got.ok || !(got.timedOut || got.status === 502 || got.status === 503 || got.status === 429)) return got;
    if (attempt === 0) await new Promise(function (done) { setTimeout(done, 500); });
  }
  return got;
}

async function gitFetchTailIn(url, headers, keep, fetchImpl, signal) {
  var hopped = await gitFollow(url, headers, fetchImpl, signal);
  if (hopped.fail) return hopped.fail;
  var res = hopped.res;
  if (!res.ok) {
    try { if (res.body && res.body.cancel) await res.body.cancel(); } catch (e) { }
    return { ok: false, status: res.status };
  }
  if (!res.body || !res.body.getReader) {
    var whole = str(await res.text());
    return { ok: true, text: whole.slice(-keep), cut: whole.length > keep, size: whole.length };
  }
  var reader = res.body.getReader();
  var parts = [];
  var held = 0;
  var size = 0;
  var stopped = false;
  while (true) {
    var r = await reader.read();
    if (r.done) break;
    size += r.value.length;
    parts.push(r.value);
    held += r.value.length;
    while (parts.length > 1 && held - parts[0].length >= keep) held -= parts.shift().length;
    if (size > GIT_LOG_SCAN_BYTES) {
      stopped = true;
      try { await reader.cancel(); } catch (e) { }
      break;
    }
  }
  var bytes = new Uint8Array(held);
  var at = 0;
  parts.forEach(function (p) { bytes.set(p, at); at += p.length; });
  var text = new TextDecoder("utf-8", { fatal: false }).decode(bytes.length > keep ? bytes.subarray(bytes.length - keep) : bytes);
  return { ok: true, text: text, cut: size > keep, size: size, stopped: stopped };
}

export function gitLogClean(text) {
  return str(text)
    .replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]/g, "")
    .replace(/\r(?!\n)/g, "\n")
    .split("\n")
    .map(function (l) { return l.replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z ?/, "").replace(/\s+$/, ""); })
    .join("\n");
}

var GIT_CI_FAILED = /^(failure|failed|timed_out|cancelled|canceled|action_required|startup_failure|error)$/;

function gitCheckMatch(name, want) {
  if (!want) return true;
  return str(name).toLowerCase().indexOf(str(want).toLowerCase()) !== -1;
}

export async function gitCiLogs(cfg, call, ref, check, tail) {
  if (!gitRefValid(ref) && !/^[0-9a-f]{7,64}$/i.test(str(ref))) return "Error: invalid ref '" + str(ref).slice(0, 100) + "'.";
  var want = str(check).trim().slice(0, 100);
  var repo = cfg.repo;
  var r;
  var j;
  var picked = [];
  var others = [];
  var running = [];
  if (cfg.provider === "github") {
    r = await call("/repos/" + repo + "/commits/" + gitSeg(ref) + "/check-runs?per_page=50");
    j = r.ok ? gitJsonOf(r) : null;
    var logsHidden = r.status === 403;
    if (!r.ok && !logsHidden) return "Error: HTTP " + r.status + " reading the checks for '" + ref + "'.";
    var runs = ((j && j.check_runs) || []).filter(function (c) { return gitCheckMatch(c.name, want); });
    runs.forEach(function (c) {
      if (c.status !== "completed") running.push(c.name);
      else if (GIT_CI_FAILED.test(str(c.conclusion)) || want) picked.push(c);
    });
    r = await call("/repos/" + repo + "/commits/" + gitSeg(ref) + "/status");
    var st = r.ok ? gitJsonOf(r) : null;
    ((st && st.statuses) || []).forEach(function (s) {
      if (gitCheckMatch(s.context, want) && (s.state === "failure" || s.state === "error")) others.push(s);
    });
    if (!picked.length && !others.length) return logsHidden ? GIT_CHECKS_HIDDEN + " No failing commit status on '" + ref + "' either." : gitCiLogsNone(ref, want, running);
    var share = Math.floor(GIT_LOG_TAIL_CHARS / Math.max(1, Math.min(picked.length, GIT_LOG_JOBS)));
    var out = [];
    for (var i = 0; i < picked.length; i++) {
      var c = picked[i];
      var rows = ["=== " + c.name + ": " + (c.conclusion || c.status) + (c.html_url ? " (" + c.html_url + ")" : "") + " ==="];
      if (i >= GIT_LOG_JOBS) {
        out.push(rows[0] + "\n(not read: only the first " + GIT_LOG_JOBS + " failed checks are; call ci_logs with check set to its name)");
        continue;
      }
      var ar = await call("/repos/" + repo + "/check-runs/" + c.id + "/annotations?per_page=30");
      var notes = ar.ok ? gitJsonOf(ar) || [] : [];
      if (notes.length) {
        rows.push("Annotations:");
        notes.slice(0, 30).forEach(function (a) {
          rows.push("- " + (a.path ? a.path + ":" + (a.start_line || "") + " " : "") + "[" + (a.annotation_level || "note") + "] " +
            str(a.message).replace(/\s+/g, " ").slice(0, 400));
        });
      }
      var actions = c.app && c.app.slug === "github-actions";
      if (actions) {
        var lg = await tail("/repos/" + repo + "/actions/jobs/" + c.id + "/logs", share);
        rows.push(gitLogBlock(lg));
      } else {
        rows.push("Its log is kept by " + ((c.app && c.app.name) || "an outside CI service") + (c.details_url ? " at " + c.details_url : "") + ", which this tool cannot read." +
          (c.output && c.output.summary ? "\nSummary: " + str(c.output.summary).slice(0, 1500) : ""));
      }
      out.push(rows.join("\n"));
    }
    others.forEach(function (s) {
      out.push("=== " + s.context + ": " + s.state + (s.target_url ? " (" + s.target_url + ")" : "") + " ===\n" +
        (s.description ? s.description + "\n" : "") + "This status comes from an outside CI service; its log is not readable here.");
    });
    return "CI logs for '" + ref + "'" + (running.length ? " (still running: " + running.slice(0, 10).join(", ") + ")" : "") + ":\n\n" + out.join("\n\n");
  }
  if (cfg.provider === "gitlab") {
    var proj = "/projects/" + encodeURIComponent(repo);
    var bySha = /^[0-9a-f]{7,64}$/i.test(ref);
    r = await call(proj + "/pipelines?per_page=1&" + (bySha ? "sha=" : "ref=") + encodeURIComponent(ref));
    if (!r.ok) return "Error: HTTP " + r.status + " reading pipelines for '" + ref + "'.";
    var top = (gitJsonOf(r) || [])[0];
    if (!top) return "No pipelines for '" + ref + "' yet, so there are no CI logs to read.";
    r = await call(proj + "/pipelines/" + top.id + "/jobs?per_page=50");
    var jobs = (r.ok ? gitJsonOf(r) || [] : []).filter(function (jb) { return gitCheckMatch((jb.stage ? jb.stage + "/" : "") + jb.name, want); });
    jobs.forEach(function (jb) {
      if (jb.status === "running" || jb.status === "pending" || jb.status === "created") running.push(jb.name);
      else if (jb.status === "failed" || (want && jb.status !== "skipped" && jb.status !== "manual")) picked.push(jb);
    });
    if (!picked.length) return gitCiLogsNone(ref, want, running);
    var gshare = Math.floor(GIT_LOG_TAIL_CHARS / Math.max(1, Math.min(picked.length, GIT_LOG_JOBS)));
    var gout = [];
    for (var g = 0; g < picked.length; g++) {
      var jb = picked[g];
      var head = "=== " + (jb.stage ? jb.stage + "/" : "") + jb.name + ": " + jb.status + (jb.web_url ? " (" + jb.web_url + ")" : "") + " ===";
      if (g >= GIT_LOG_JOBS) {
        gout.push(head + "\n(not read: only the first " + GIT_LOG_JOBS + " failed jobs are; call ci_logs with check set to its name)");
        continue;
      }
      var tr = await tail(proj + "/jobs/" + jb.id + "/trace", gshare);
      gout.push(head + (jb.failure_reason ? "\nFailure reason: " + jb.failure_reason : "") + "\n" + gitLogBlock(tr));
    }
    return "CI logs for '" + ref + "', pipeline #" + top.id + (running.length ? " (still running: " + running.slice(0, 10).join(", ") + ")" : "") + ":\n\n" + gout.join("\n\n");
  }
  if (cfg.provider === "gitea") {
    return "Reading CI logs is not supported on Gitea or Forgejo: their API does not serve job logs. Use ci_status for the result and links, and read the failing step's output in the browser.";
  }
  return "This provider does not serve CI logs.";
}

var GIT_CHECKS_HIDDEN = "This token cannot read check runs (HTTP 403), so GitHub Actions results are not visible: the token needs the Checks: Read permission. Tell the user this rather than saying CI is not set up.";

function gitCiLogsNone(ref, want, running) {
  if (running.length) {
    return "Nothing has failed on '" + ref + "'" + (want ? " matching '" + want + "'" : "") + " yet; still running: " + running.slice(0, 10).join(", ") + ". Check again with ci_status later.";
  }
  return want
    ? "No finished check or job on '" + ref + "' is named like '" + want + "'. Use ci_status to see the names."
    : "No check or job has failed on '" + ref + "', so there are no failure logs to read.";
}

function gitLogBlock(got) {
  if (!got || !got.ok) {
    return "The log could not be read (" + (got && got.timedOut ? "it timed out" : "HTTP " + (got && got.status)) + ").";
  }
  var text = gitLogClean(got.text);
  if (got.cut) text = text.replace(/^[^\n]*\n/, "");
  var lead = got.stopped ? "[the log is very long; this is part of it, not its end]\n"
    : got.cut ? "[\u2026 earlier lines not shown; the end of the log:]\n" : "";
  return "Log:\n" + lead + (text.trim() || "(empty)");
}

function gitCiLine(name, state, url) {
  return "- " + name + ": " + state + (url ? " (" + url + ")" : "");
}

export async function gitCiStatus(cfg, call, ref) {
  var repo = cfg.repo;
  if (!gitRefValid(ref) && !/^[0-9a-f]{7,64}$/i.test(str(ref))) return "Error: invalid ref '" + str(ref).slice(0, 100) + "'.";
  var r;
  var j;
  var lines = [];
  if (cfg.provider === "github") {
    r = await call("/repos/" + repo + "/commits/" + gitSeg(ref) + "/check-runs?per_page=30");
    j = r.ok ? gitJsonOf(r) : null;
    var runsHidden = r.status === 403;
    var runs = (j && j.check_runs) || [];
    runs.forEach(function (c) {
      lines.push(gitCiLine(c.name, c.status === "completed" ? (c.conclusion || "completed") : c.status, c.html_url));
    });
    r = await call("/repos/" + repo + "/commits/" + gitSeg(ref) + "/status");
    var st = r.ok ? gitJsonOf(r) : null;
    ((st && st.statuses) || []).forEach(function (s) {
      lines.push(gitCiLine(s.context, s.state + (s.description ? " — " + s.description : ""), s.target_url));
    });
    if (!lines.length) {
      if (runsHidden) return GIT_CHECKS_HIDDEN + (r.ok ? " No commit statuses are reported for '" + ref + "'." : "");
      if (!r.ok && !runs.length) return "Error: HTTP " + r.status + " reading CI status for '" + ref + "'.";
      return "No CI checks or statuses are reported for '" + ref + "' yet. CI may not be set up, or it has not started — try again shortly.";
    }
    var pending = runs.some(function (c) { return c.status !== "completed"; }) || (st && st.state === "pending" && (st.statuses || []).length);
    var failing = runs.some(function (c) { return c.conclusion && !/^(success|neutral|skipped)$/.test(c.conclusion); }) ||
      ((st && st.statuses) || []).some(function (s) { return s.state === "failure" || s.state === "error"; });
    return "CI for '" + ref + "': " + (failing ? "FAILING" : pending ? "still running" : "passing") + "\n" + lines.slice(0, 40).join("\n") + (runsHidden ? "\n" + GIT_CHECKS_HIDDEN : "");
  }
  if (cfg.provider === "gitlab") {
    var bySha = /^[0-9a-f]{7,64}$/i.test(ref);
    r = await call("/projects/" + encodeURIComponent(repo) + "/pipelines?per_page=3&" + (bySha ? "sha=" : "ref=") + encodeURIComponent(ref));
    if (!r.ok) return "Error: HTTP " + r.status + " reading pipelines for '" + ref + "'.";
    var pipes = gitJsonOf(r) || [];
    if (!pipes.length) return "No pipelines for '" + ref + "' yet. CI may not be set up, or it has not started.";
    var top = pipes[0];
    lines.push("Pipeline #" + top.id + ": " + top.status + (top.web_url ? " (" + top.web_url + ")" : ""));
    r = await call("/projects/" + encodeURIComponent(repo) + "/pipelines/" + top.id + "/jobs?per_page=30");
    (r.ok ? gitJsonOf(r) || [] : []).forEach(function (job) {
      lines.push(gitCiLine((job.stage ? job.stage + "/" : "") + job.name, job.status, job.web_url));
    });
    return "CI for '" + ref + "':\n" + lines.slice(0, 40).join("\n");
  }
  if (cfg.provider === "gitea") {
    r = await call("/repos/" + repo + "/commits/" + gitSeg(ref) + "/status");
    if (!r.ok) return "Error: HTTP " + r.status + " reading CI status for '" + ref + "'.";
    j = gitJsonOf(r) || {};
    (j.statuses || []).forEach(function (s) {
      lines.push(gitCiLine(s.context, (s.status || s.state || "") + (s.description ? " — " + s.description : ""), s.target_url));
    });
    if (!lines.length) return "No CI statuses are reported for '" + ref + "' yet.";
    return "CI for '" + ref + "': " + (j.state || "unknown") + "\n" + lines.slice(0, 40).join("\n");
  }
  return "This provider does not report CI status.";
}

export var GIT_CI_WAIT_MAX_S = 240;
export var GIT_CI_WAIT_LOOSE_MS = 90000;
export var GIT_CI_POLL_MS = 15000;
export var GIT_CI_START_MS = 60000;

export function gitCiOpen(text) {
  var head = str(text);
  if (/^No (?:CI checks or statuses|pipelines|CI statuses)\b/.test(head)) return "none";
  return /^CI for '[^'\n]*': (?:still running|pending)\b/.test(head) ||
    /^CI for '[^'\n]*':\nPipeline #\d+: (?:created|waiting_for_resource|preparing|pending|running|scheduled)\b/.test(head) ? "running" : "";
}

export async function gitCiWait(cfg, call, ref, seconds, o) {
  var opts = o || {};
  var now = opts.now || Date.now;
  var sleep = opts.sleep || function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); };
  var from = now();
  var want = Math.max(0, Math.min(GIT_CI_WAIT_MAX_S, Math.floor(Number(seconds) || 0))) * 1000;
  var until = Math.min(from + want, Number(opts.until) > 0 ? Number(opts.until) : from + GIT_CI_WAIT_LOOSE_MS);
  while (true) {
    var text = await gitCiStatus(cfg, call, ref);
    var open = gitCiOpen(text);
    if (!want || !open) return text;
    var by = open === "none" ? Math.min(until, from + GIT_CI_START_MS) : until;
    var left = by - now();
    if (left <= 0 || (typeof opts.stopped === "function" && opts.stopped())) {
      return text + "\n(Waited " + Math.round((now() - from) / 1000) + " s." + (open === "running" ? " Checks are still running; call ci_status again to keep waiting." : "") + ")";
    }
    await sleep(Math.min(GIT_CI_POLL_MS, Math.max(1000, left)));
  }
}

export var GIT_JOB_PREFIX = "nymbot/";
export var GIT_WHEN_DONE_OPTIONS = ["pr", "merge", "leave"];
export var GIT_WHEN_DONE_DEFAULT = "pr";
export var GIT_CLEANUP_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export var GIT_CLEANUP_MAX = 20;

export function gitWhenDone(raw) {
  var v = str(raw).trim().toLowerCase();
  return GIT_WHEN_DONE_OPTIONS.indexOf(v) !== -1 ? v : GIT_WHEN_DONE_DEFAULT;
}

export function gitJobBranchName(jobId) {
  var id = str(jobId).toLowerCase().replace(/[^0-9a-f]/g, "").slice(0, 12);
  return id.length >= 8 ? GIT_JOB_PREFIX + id : null;
}

export function gitIsJobBranch(name) {
  return /^nymbot\/[0-9a-f]{8,64}$/.test(str(name));
}

export function gitJobOn(cfg) {
  return !!(cfg && cfg.allowWrites && cfg.jobBranches && gitJobBranchName(cfg.jobId));
}

function gitProj(cfg) { return "/projects/" + encodeURIComponent(cfg.repo); }

function gitOwnerOf(cfg) { return str(cfg.repo).split("/")[0]; }

export async function gitBranchHead(cfg, call, branch) {
  var r;
  var j;
  if (cfg.provider === "github") {
    r = await call("/repos/" + cfg.repo + "/git/ref/heads/" + gitSeg(branch));
    j = r.ok ? gitJsonOf(r) : null;
    return j && j.object && j.object.sha ? j.object.sha : null;
  }
  if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/repository/branches/" + encodeURIComponent(branch));
    j = r.ok ? gitJsonOf(r) : null;
    return j && j.commit && j.commit.id ? j.commit.id : null;
  }
  if (cfg.provider === "gitea") {
    r = await call("/repos/" + cfg.repo + "/branches/" + gitSeg(branch));
    j = r.ok ? gitJsonOf(r) : null;
    return j && j.commit && j.commit.id ? j.commit.id : null;
  }
  return null;
}

export async function gitBranchCreate(cfg, call, name, from) {
  if (!gitRefValid(name) || !gitRefValid(from)) return { ok: false, error: "invalid branch name" };
  var r;
  if (cfg.provider === "github") {
    var sha = await gitBranchHead(cfg, call, from);
    if (!sha) return { ok: false, error: "could not resolve '" + from + "'" };
    r = await call("/repos/" + cfg.repo + "/git/refs", { method: "POST", body: { ref: "refs/heads/" + name, sha: sha } });
    if (r.ok) return { ok: true, sha: sha, existed: false };
    if (r.status === 422) {
      var had = await gitBranchHead(cfg, call, name);
      return had ? { ok: true, sha: had, existed: true } : { ok: false, error: "HTTP 422 creating '" + name + "'" };
    }
    return { ok: false, error: "HTTP " + r.status + " creating '" + name + "'" };
  }
  if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/repository/branches?branch=" + encodeURIComponent(name) + "&ref=" + encodeURIComponent(from), { method: "POST" });
    var gj = r.ok ? gitJsonOf(r) : null;
    if (r.ok) return { ok: true, sha: gj && gj.commit ? gj.commit.id : null, existed: false };
    if (r.status === 400 && /exist/i.test(str(r.text))) return { ok: true, sha: await gitBranchHead(cfg, call, name), existed: true };
    return { ok: false, error: "HTTP " + r.status + " creating '" + name + "'" };
  }
  if (cfg.provider === "gitea") {
    r = await call("/repos/" + cfg.repo + "/branches", { method: "POST", body: { new_branch_name: name, old_branch_name: from } });
    var ej = r.ok ? gitJsonOf(r) : null;
    if (r.ok) return { ok: true, sha: ej && ej.commit ? ej.commit.id : null, existed: false };
    if (r.status === 409) return { ok: true, sha: await gitBranchHead(cfg, call, name), existed: true };
    return { ok: false, error: "HTTP " + r.status + " creating '" + name + "'" };
  }
  return { ok: false, unsupported: true, error: "this forge cannot create branches" };
}

function gitPullState(provider, j) {
  if (!j || typeof j !== "object") return null;
  if (provider === "gitlab") {
    var gs = j.state === "merged" ? "merged" : (j.state === "closed" ? "closed" : "open");
    return { number: j.iid, url: str(j.web_url), state: gs, sha: j.sha || null };
  }
  var merged = !!(j.merged || j.merged_at);
  return {
    number: j.number,
    url: str(j.html_url),
    state: merged ? "merged" : (j.state === "closed" ? "closed" : "open"),
    sha: j.head && j.head.sha ? j.head.sha : null
  };
}

export async function gitPullFind(cfg, call, head, number) {
  var r;
  var j;
  var n = Number(number) > 0 ? Math.floor(Number(number)) : 0;
  if (cfg.provider === "github") {
    r = n ? await call("/repos/" + cfg.repo + "/pulls/" + n)
      : await call("/repos/" + cfg.repo + "/pulls?state=all&per_page=5&head=" + encodeURIComponent(gitOwnerOf(cfg) + ":" + head));
    j = r.ok ? gitJsonOf(r) : null;
    if (Array.isArray(j)) j = j[0] || null;
    return j && (!j.head || j.head.ref === head) ? gitPullState("github", j) : null;
  }
  if (cfg.provider === "gitlab") {
    r = n ? await call(gitProj(cfg) + "/merge_requests/" + n)
      : await call(gitProj(cfg) + "/merge_requests?state=all&per_page=5&source_branch=" + encodeURIComponent(head));
    j = r.ok ? gitJsonOf(r) : null;
    if (Array.isArray(j)) j = j[0] || null;
    return j && (!j.source_branch || j.source_branch === head) ? gitPullState("gitlab", j) : null;
  }
  if (cfg.provider === "gitea") {
    if (n) {
      r = await call("/repos/" + cfg.repo + "/pulls/" + n);
      j = r.ok ? gitJsonOf(r) : null;
      return j && (!j.head || j.head.ref === head) ? gitPullState("gitea", j) : null;
    }
    r = await call("/repos/" + cfg.repo + "/pulls?state=all&limit=50");
    j = r.ok ? gitJsonOf(r) : null;
    var hit = (Array.isArray(j) ? j : []).filter(function (p) { return p && p.head && p.head.ref === head; })[0];
    return hit ? gitPullState("gitea", hit) : null;
  }
  return null;
}

export async function gitPullOpen(cfg, call, opts) {
  var o = opts || {};
  var title = str(o.title).trim().slice(0, 200) || ("Nymbot: " + str(o.head));
  var body = str(o.body).slice(0, 4000);
  var r;
  if (cfg.provider === "github" || cfg.provider === "gitea") {
    r = await call("/repos/" + cfg.repo + "/pulls", { method: "POST", body: { title: title, head: o.head, base: o.base, body: body } });
  } else if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/merge_requests", {
      method: "POST", body: { source_branch: o.head, target_branch: o.base, title: title, description: body }
    });
  } else {
    return { ok: false, unsupported: true, error: "this forge has no pull request API" };
  }
  if (r.ok) {
    var made = gitPullState(cfg.provider, gitJsonOf(r));
    if (made && made.number) return { ok: true, number: made.number, url: made.url, existed: false };
  }
  if (r.status === 409 || r.status === 422) {
    var found = await gitPullFind(cfg, call, o.head, 0);
    if (found && found.state === "open") return { ok: true, number: found.number, url: found.url, existed: true };
  }
  return { ok: false, status: r.status, error: "HTTP " + r.status + " opening the pull request" };
}

export async function gitPullMerge(cfg, call, opts) {
  var o = opts || {};
  var n = Math.floor(Number(o.number) || 0);
  if (!n) return { ok: false, error: "no pull request to merge" };
  var sha = /^[0-9a-f]{40,64}$/i.test(str(o.sha)) ? str(o.sha) : null;
  var r;
  var j;
  if (cfg.provider === "github") {
    var gb = { merge_method: "merge" };
    if (sha) gb.sha = sha;
    r = await call("/repos/" + cfg.repo + "/pulls/" + n + "/merge", { method: "PUT", body: gb });
    j = gitJsonOf(r);
    if (r.ok && !(j && j.merged === false)) return { ok: true, merged: true, sha: (j && j.sha) || null };
    if (r.status === 409) return { ok: false, moved: true, error: "the branch moved since it was checked" };
    if (r.ok || r.status === 405 || r.status === 422) return { ok: false, conflict: true, error: "it cannot be merged automatically" };
    return { ok: false, error: "HTTP " + r.status + " merging" };
  }
  if (cfg.provider === "gitlab") {
    var lb = { squash: false, should_remove_source_branch: false };
    if (sha) lb.sha = sha;
    r = await call(gitProj(cfg) + "/merge_requests/" + n + "/merge", { method: "PUT", body: lb });
    j = gitJsonOf(r);
    if (r.ok) return { ok: true, merged: true, sha: (j && j.merge_commit_sha) || null };
    if (r.status === 409) return { ok: false, moved: true, error: "the branch moved since it was checked" };
    if (r.status === 405 || r.status === 406 || r.status === 422) return { ok: false, conflict: true, error: "it cannot be merged automatically" };
    return { ok: false, error: "HTTP " + r.status + " merging" };
  }
  if (cfg.provider === "gitea") {
    var eb = { Do: "merge", delete_branch_after_merge: false };
    if (o.title) eb.MergeTitleField = str(o.title).slice(0, 200);
    if (sha) eb.head_commit_id = sha;
    r = await call("/repos/" + cfg.repo + "/pulls/" + n + "/merge", { method: "POST", body: eb });
    if (r.ok) return { ok: true, merged: true, sha: null };
    if (r.status === 405 || r.status === 409) return { ok: false, conflict: true, error: "it cannot be merged automatically" };
    return { ok: false, error: "HTTP " + r.status + " merging" };
  }
  return { ok: false, unsupported: true, error: "this forge has no merge API" };
}

export async function gitBranchUpdate(cfg, call, opts) {
  var o = opts || {};
  var r;
  var j;
  if (cfg.provider === "github") {
    r = await call("/repos/" + cfg.repo + "/merges", {
      method: "POST", body: { base: o.branch, head: o.base, commit_message: "Merge " + o.base + " into " + o.branch }
    });
    if (r.status === 204) return { ok: true, upToDate: true, sha: await gitBranchHead(cfg, call, o.branch) };
    j = gitJsonOf(r);
    if (r.ok) return { ok: true, sha: (j && j.sha) || null };
    if (r.status === 409) return { ok: false, conflict: true, error: "the changes conflict" };
    return { ok: false, error: "HTTP " + r.status + " updating the branch" };
  }
  if (cfg.provider === "gitea") {
    var n = Math.floor(Number(o.number) || 0);
    if (!n) {
      var found = await gitPullFind(cfg, call, o.branch, 0);
      n = found && found.state === "open" ? found.number : 0;
    }
    if (!n) return { ok: false, unsupported: true, error: "open a pull request first" };
    r = await call("/repos/" + cfg.repo + "/pulls/" + n + "/update?style=merge", { method: "POST" });
    if (r.ok) return { ok: true, sha: await gitBranchHead(cfg, call, o.branch) };
    if (r.status === 409) return { ok: false, conflict: true, error: "the changes conflict" };
    return { ok: false, error: "HTTP " + r.status + " updating the branch" };
  }
  return { ok: false, unsupported: true, error: "this forge has no API to merge into a branch without rebasing" };
}

export async function gitBranchAhead(cfg, call, base, branch) {
  var r;
  var j;
  if (cfg.provider === "github") {
    r = await call("/repos/" + cfg.repo + "/compare/" + gitSeg(base) + "..." + gitSeg(branch));
    j = r.ok ? gitJsonOf(r) : null;
    return j && typeof j.ahead_by === "number" ? j.ahead_by : null;
  }
  if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/repository/compare?straight=false&from=" + encodeURIComponent(base) + "&to=" + encodeURIComponent(branch));
    j = r.ok ? gitJsonOf(r) : null;
    return j && Array.isArray(j.commits) ? j.commits.length : null;
  }
  if (cfg.provider === "gitea") {
    r = await call("/repos/" + cfg.repo + "/compare/" + gitSeg(base) + "..." + gitSeg(branch));
    j = r.ok ? gitJsonOf(r) : null;
    if (j && typeof j.total_commits === "number") return j.total_commits;
    return j && Array.isArray(j.commits) ? j.commits.length : null;
  }
  return null;
}

export async function gitBranchDelete(cfg, call, branch, expectSha) {
  if (!gitIsJobBranch(branch)) return { ok: false, refused: true, error: "only Nymbot's own branches can be deleted here" };
  if (!/^[0-9a-f]{40,64}$/i.test(str(expectSha))) return { ok: false, refused: true, error: "no recorded commit to check against" };
  var head = await gitBranchHead(cfg, call, branch);
  if (!head) return { ok: true, gone: true };
  if (head.toLowerCase() !== str(expectSha).toLowerCase()) {
    return { ok: false, moved: true, sha: head, error: "the branch has moved since Nymbot recorded it" };
  }
  var r;
  if (cfg.provider === "github") r = await call("/repos/" + cfg.repo + "/git/refs/heads/" + gitSeg(branch), { method: "DELETE" });
  else if (cfg.provider === "gitlab") r = await call(gitProj(cfg) + "/repository/branches/" + encodeURIComponent(branch), { method: "DELETE" });
  else if (cfg.provider === "gitea") r = await call("/repos/" + cfg.repo + "/branches/" + gitSeg(branch), { method: "DELETE" });
  else return { ok: false, unsupported: true, error: "this forge cannot delete branches" };
  if (r.ok || r.status === 404) return { ok: true, gone: r.status === 404 };
  return { ok: false, error: "HTTP " + r.status + " deleting the branch" };
}

export async function gitBranchCleanup(cfg, call, list, now) {
  var at = Number(now) || Date.now();
  var out = { deleted: [], gone: [], kept: [] };
  var items = Array.isArray(list) ? list.slice(0, GIT_CLEANUP_MAX) : [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i] && typeof items[i] === "object" ? items[i] : {};
    var name = str(it.branch);
    var why = await gitCleanupOne(cfg, call, it, name, at);
    if (why === "deleted") out.deleted.push(name);
    else if (why === "gone") out.gone.push(name);
    else out.kept.push({ branch: name.slice(0, 120), reason: why });
  }
  return out;
}

async function gitCleanupOne(cfg, call, it, name, at) {
  if (!gitIsJobBranch(name)) return "not-nymbot";
  if (!/^[0-9a-f]{40,64}$/i.test(str(it.sha))) return "no-sha";
  var head = await gitBranchHead(cfg, call, name);
  if (!head) return "gone";
  if (head.toLowerCase() !== str(it.sha).toLowerCase()) return "moved";
  var pull = await gitPullFind(cfg, call, name, it.pull && it.pull.number);
  var finished = pull && (pull.state === "merged" || pull.state === "closed");
  if (!finished) {
    if (pull && pull.state === "open") return "open";
    if (!(Number(it.at) > 0 && at - Number(it.at) >= GIT_CLEANUP_AGE_MS)) return "recent";
    var base = gitRefValid(it.base) ? str(it.base) : (gitRefValid(cfg.branch) ? cfg.branch : "");
    if (!base) return "no-base";
    var ahead = await gitBranchAhead(cfg, call, base, name);
    if (ahead !== 0) return ahead == null ? "unknown" : "ahead";
  }
  var del = await gitBranchDelete(cfg, call, name, it.sha);
  if (del.ok) return del.gone ? "gone" : "deleted";
  return del.moved ? "moved" : "failed";
}

function gitShaOk(v) { return /^[0-9a-f]{40,64}$/i.test(str(v)); }

function gitSameSha(a, b) { return str(a).toLowerCase() === str(b).toLowerCase(); }

export async function gitPullGet(cfg, call, number) {
  var n = Number(number) > 0 ? Math.floor(Number(number)) : 0;
  if (!n) return null;
  var r;
  var j;
  if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/merge_requests/" + n);
    j = r.ok ? gitJsonOf(r) : null;
    if (!j || typeof j !== "object") return null;
    var gs = j.state === "merged" ? "merged" : (j.state === "closed" || j.state === "locked" ? "closed" : "open");
    return {
      number: Number(j.iid) || n, url: str(j.web_url), state: gs, sha: j.sha || null, head: str(j.source_branch),
      base: str(j.target_branch), title: str(j.title), mergeSha: j.merge_commit_sha || null,
      foreign: j.source_project_id != null && j.target_project_id != null && j.source_project_id !== j.target_project_id
    };
  }
  if (cfg.provider === "github" || cfg.provider === "gitea") {
    r = await call("/repos/" + cfg.repo + "/pulls/" + n);
    j = r.ok ? gitJsonOf(r) : null;
    if (!j || typeof j !== "object") return null;
    var merged = !!(j.merged || j.merged_at);
    var headRepo = j.head && j.head.repo && j.head.repo.full_name ? str(j.head.repo.full_name) : "";
    return {
      number: Number(j.number) || n, url: str(j.html_url), state: merged ? "merged" : (j.state === "closed" ? "closed" : "open"),
      sha: j.head && j.head.sha ? j.head.sha : null, head: j.head ? str(j.head.ref) : "",
      base: j.base ? str(j.base.ref) : "", title: str(j.title), mergeSha: j.merge_commit_sha || null,
      foreign: !!headRepo && headRepo.toLowerCase() !== str(cfg.repo).toLowerCase()
    };
  }
  return null;
}

export var GIT_THREAD_BODY_CHARS = 4000;
export var GIT_THREAD_NOTE_CHARS = 800;
export var GIT_THREAD_NOTES = 20;
export var GIT_THREAD_FILES = 60;
export var GIT_THREAD_MAX_CHARS = 12000;

function gitThreadText(s, max) {
  var t = str(s).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return t.length > max ? t.slice(0, max) + " [\u2026 cut]" : t;
}

function gitWho(u) {
  return u && (u.login || u.username) ? "@" + str(u.login || u.username).slice(0, 60) : "someone";
}

function gitNoteRow(n) {
  var at = n.path ? " on " + n.path + (n.line ? ":" + n.line : "") : "";
  return "- " + n.who + (n.when ? " (" + str(n.when).slice(0, 10) + ")" : "") + at + ": " + gitThreadText(n.body, GIT_THREAD_NOTE_CHARS);
}

function gitThreadOut(head, body, notes, extra, maxChars) {
  var cap = Math.max(2000, Number(maxChars) || GIT_THREAD_MAX_CHARS);
  var parts = head.slice();
  parts.push("", "Description:", body ? gitThreadText(body, GIT_THREAD_BODY_CHARS) : "(none)");
  if (extra && extra.length) parts.push.apply(parts, extra);
  var shown = notes.slice(-GIT_THREAD_NOTES);
  if (notes.length) {
    parts.push("", "Comments" + (notes.length > shown.length ? " (the latest " + shown.length + " of " + notes.length + ")" : "") + ":");
    shown.forEach(function (n) { parts.push(gitNoteRow(n)); });
  } else {
    parts.push("", "No comments.");
  }
  var text = parts.join("\n");
  return text.length > cap ? text.slice(0, cap) + "\n[\u2026 cut at " + cap + " characters]" : text;
}

function gitThreadNumber(number) {
  var n = Number(number);
  return Number.isFinite(n) && n > 0 && n < 1e9 && Math.floor(n) === n ? n : 0;
}

export async function gitIssueRead(cfg, call, number, maxChars) {
  var n = gitThreadNumber(number);
  if (!n) return "Error: number must be a positive whole number, like 42.";
  var r;
  var j;
  var notes = [];
  if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/issues/" + n);
    if (!r.ok) return "Error: HTTP " + r.status + " reading issue #" + n + (r.status === 404 ? ": there is no such issue, or the token cannot see it." : ".");
    j = gitJsonOf(r) || {};
    r = await call(gitProj(cfg) + "/issues/" + n + "/notes?sort=asc&order_by=created_at&per_page=100");
    (r.ok ? gitJsonOf(r) || [] : []).forEach(function (c) {
      if (c && !c.system) notes.push({ who: gitWho(c.author), when: c.created_at, body: c.body });
    });
    return gitThreadOut([
      "Issue #" + n + ": " + str(j.title).slice(0, 300),
      "State: " + str(j.state) + " \u00b7 opened by " + gitWho(j.author) + (j.labels && j.labels.length ? " \u00b7 labels: " + j.labels.slice(0, 10).join(", ") : ""),
      "URL: " + str(j.web_url)
    ], j.description, notes, null, maxChars);
  }
  if (cfg.provider === "github" || cfg.provider === "gitea") {
    r = await call("/repos/" + cfg.repo + "/issues/" + n);
    if (!r.ok) return "Error: HTTP " + r.status + " reading issue #" + n + (r.status === 404 ? ": there is no such issue, or the token cannot see it." : ".");
    j = gitJsonOf(r) || {};
    r = await call("/repos/" + cfg.repo + "/issues/" + n + "/comments?" + (cfg.provider === "gitea" ? "limit=50" : "per_page=100"));
    (r.ok ? gitJsonOf(r) || [] : []).forEach(function (c) {
      if (c) notes.push({ who: gitWho(c.user), when: c.created_at, body: c.body });
    });
    var labels = (j.labels || []).map(function (l) { return str(l && l.name); }).filter(Boolean);
    var head = [
      "Issue #" + n + ": " + str(j.title).slice(0, 300),
      "State: " + str(j.state) + " \u00b7 opened by " + gitWho(j.user) + (labels.length ? " \u00b7 labels: " + labels.slice(0, 10).join(", ") : ""),
      "URL: " + str(j.html_url)
    ];
    if (j.pull_request) head.push("This number is a pull request; read_pull_request shows its branches, changed files and review comments.");
    return gitThreadOut(head, j.body, notes, null, maxChars);
  }
  return "This provider does not serve issues.";
}

export async function gitPullRead(cfg, call, number, maxChars) {
  var n = gitThreadNumber(number);
  if (!n) return "Error: number must be a positive whole number, like 42.";
  var r;
  var j;
  var notes = [];
  var files = [];
  var label = cfg.provider === "gitlab" ? "Merge request !" : "Pull request #";
  if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/merge_requests/" + n);
    if (!r.ok) return "Error: HTTP " + r.status + " reading merge request !" + n + (r.status === 404 ? ": there is no such merge request, or the token cannot see it." : ".");
    j = gitJsonOf(r) || {};
    r = await call(gitProj(cfg) + "/merge_requests/" + n + "/diffs?per_page=100");
    if (!r.ok) r = await call(gitProj(cfg) + "/merge_requests/" + n + "/changes");
    var dj = r.ok ? gitJsonOf(r) : null;
    var diffs = Array.isArray(dj) ? dj : (dj && dj.changes) || [];
    diffs.forEach(function (d) {
      if (!d) return;
      var kind = d.new_file ? "added" : d.deleted_file ? "deleted" : d.renamed_file ? "renamed from " + str(d.old_path) : "modified";
      files.push(str(d.new_path || d.old_path) + " (" + kind + ")");
    });
    r = await call(gitProj(cfg) + "/merge_requests/" + n + "/notes?sort=asc&order_by=created_at&per_page=100");
    (r.ok ? gitJsonOf(r) || [] : []).forEach(function (c) {
      if (!c || c.system) return;
      var pos = c.position || null;
      notes.push({ who: gitWho(c.author), when: c.created_at, body: c.body,
        path: pos ? str(pos.new_path || pos.old_path) : "", line: pos ? (pos.new_line || pos.old_line || null) : null });
    });
    return gitThreadOut([
      label + n + ": " + str(j.title).slice(0, 300),
      "State: " + str(j.state) + (j.draft || j.work_in_progress ? " (draft)" : "") + " \u00b7 opened by " + gitWho(j.author) +
        " \u00b7 " + str(j.source_branch) + " \u2192 " + str(j.target_branch),
      "URL: " + str(j.web_url)
    ], j.description, notes, gitFilesBlock(files), maxChars);
  }
  if (cfg.provider === "github" || cfg.provider === "gitea") {
    var gitea = cfg.provider === "gitea";
    r = await call("/repos/" + cfg.repo + "/pulls/" + n);
    if (!r.ok) return "Error: HTTP " + r.status + " reading pull request #" + n + (r.status === 404 ? ": there is no such pull request, or the token cannot see it." : ".");
    j = gitJsonOf(r) || {};
    r = await call("/repos/" + cfg.repo + "/pulls/" + n + "/files?" + (gitea ? "limit=100" : "per_page=100"));
    (r.ok ? gitJsonOf(r) || [] : []).forEach(function (f) {
      if (!f) return;
      files.push(str(f.filename) + " (" + str(f.status || "changed") + (f.previous_filename ? " from " + str(f.previous_filename) : "") +
        (f.additions != null ? ", +" + f.additions + " -" + (f.deletions || 0) : "") + ")");
    });
    r = await call("/repos/" + cfg.repo + "/issues/" + n + "/comments?" + (gitea ? "limit=50" : "per_page=100"));
    (r.ok ? gitJsonOf(r) || [] : []).forEach(function (c) {
      if (c) notes.push({ who: gitWho(c.user), when: c.created_at, body: c.body });
    });
    r = await call("/repos/" + cfg.repo + "/pulls/" + n + "/reviews?" + (gitea ? "limit=30" : "per_page=50"));
    var reviews = r.ok ? gitJsonOf(r) || [] : [];
    reviews.forEach(function (v) {
      if (v && str(v.body).trim()) notes.push({ who: gitWho(v.user), when: v.submitted_at, body: "[review: " + str(v.state).toLowerCase() + "] " + str(v.body) });
    });
    if (gitea) {
      for (var k = 0; k < reviews.length && k < 5; k++) {
        if (!reviews[k] || !reviews[k].comments_count) continue;
        r = await call("/repos/" + cfg.repo + "/pulls/" + n + "/reviews/" + reviews[k].id + "/comments");
        (r.ok ? gitJsonOf(r) || [] : []).forEach(function (c) {
          if (c) notes.push({ who: gitWho(c.user), when: c.created_at, body: c.body, path: str(c.path), line: c.position || c.original_position || null });
        });
      }
    } else {
      r = await call("/repos/" + cfg.repo + "/pulls/" + n + "/comments?per_page=100");
      (r.ok ? gitJsonOf(r) || [] : []).forEach(function (c) {
        if (c) notes.push({ who: gitWho(c.user), when: c.created_at, body: c.body, path: str(c.path), line: c.line || c.original_line || null });
      });
    }
    notes.sort(function (a, b) { return str(a.when) < str(b.when) ? -1 : str(a.when) > str(b.when) ? 1 : 0; });
    var merged = !!(j.merged || j.merged_at);
    return gitThreadOut([
      label + n + ": " + str(j.title).slice(0, 300),
      "State: " + (merged ? "merged" : str(j.state)) + (j.draft ? " (draft)" : "") + " \u00b7 opened by " + gitWho(j.user) +
        " \u00b7 " + str(j.head && j.head.ref) + " \u2192 " + str(j.base && j.base.ref) +
        (j.changed_files != null ? " \u00b7 " + j.changed_files + " files, +" + (j.additions || 0) + " -" + (j.deletions || 0) : ""),
      "URL: " + str(j.html_url)
    ], j.body, notes, gitFilesBlock(files), maxChars);
  }
  return "This provider does not serve pull requests.";
}

function gitFilesBlock(files) {
  if (!files.length) return [];
  var shown = files.slice(0, GIT_THREAD_FILES);
  return ["", "Changed files" + (files.length > shown.length ? " (first " + shown.length + " of " + files.length + ")" : "") + ":"]
    .concat(shown.map(function (f) { return "- " + f; }));
}

export async function gitCompareFiles(cfg, call, base, head) {
  var r;
  var j;
  var out = [];
  if (cfg.provider === "github") {
    r = await call("/repos/" + cfg.repo + "/compare/" + gitSeg(base) + "..." + gitSeg(head));
    j = r.ok ? gitJsonOf(r) : null;
    if (!j) return { ok: false, error: "HTTP " + r.status };
    (j.files || []).forEach(function (f) {
      out.push({ path: str(f.filename), from: f.previous_filename ? str(f.previous_filename) : null, added: f.status === "added", removed: f.status === "removed" });
    });
    return { ok: true, files: out, base: j.merge_base_commit && gitShaOk(j.merge_base_commit.sha) ? j.merge_base_commit.sha : null };
  }
  if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/repository/compare?from=" + encodeURIComponent(base) + "&to=" + encodeURIComponent(head));
    j = r.ok ? gitJsonOf(r) : null;
    if (!j) return { ok: false, error: "HTTP " + r.status };
    (j.diffs || []).forEach(function (d) {
      out.push({ path: str(d.new_path), from: d.renamed_file ? str(d.old_path) : null, added: !!d.new_file, removed: !!d.deleted_file });
    });
    return { ok: true, files: out };
  }
  if (cfg.provider === "gitea") {
    r = await call("/repos/" + cfg.repo + "/compare/" + gitSeg(base) + "..." + gitSeg(head));
    j = r.ok ? gitJsonOf(r) : null;
    if (!j) return { ok: false, error: "HTTP " + r.status };
    var seen = Object.create(null);
    var listed = Array.isArray(j.files) ? j.files.slice() : [];
    (j.commits || []).forEach(function (c) { if (c && Array.isArray(c.files)) listed = listed.concat(c.files); });
    listed.forEach(function (f) {
      var p = str(f && f.filename);
      if (!p || seen[p]) return;
      seen[p] = true;
      out.push({ path: p, from: null, added: f.status === "added", removed: f.status === "removed" });
    });
    return { ok: true, files: out };
  }
  return { ok: false, error: "not supported" };
}

function gitPullGuard(pull, branch, sha) {
  if (!pull) return { ok: false, gone: true, error: "that pull request was not found" };
  if (pull.foreign || pull.head !== branch) return { ok: false, refused: true, error: "that pull request is not the one Nymbot recorded" };
  if (sha && (!pull.sha || !gitSameSha(pull.sha, sha))) {
    return { ok: false, moved: true, sha: pull.sha, error: "the branch has moved since Nymbot recorded it" };
  }
  return null;
}

export async function gitPullClose(cfg, call, opts) {
  var o = opts || {};
  var n = Number(o.number) > 0 ? Math.floor(Number(o.number)) : 0;
  var branch = str(o.branch);
  if (!n || !gitRefValid(branch)) return { ok: false, refused: true, error: "no recorded pull request" };
  var sha = gitShaOk(o.sha) ? str(o.sha) : null;
  if (cfg.provider !== "github" && cfg.provider !== "gitlab" && cfg.provider !== "gitea") {
    return { ok: false, unsupported: true, error: "this forge has no pull request API" };
  }
  var pull = await gitPullGet(cfg, call, n);
  var bad = gitPullGuard(pull, branch, sha);
  if (bad) return bad;
  var out = { number: pull.number, url: pull.url };
  if (pull.state === "merged") return { ok: false, merged: true, pull: out, error: "that pull request was already merged" };
  if (pull.state === "closed") return { ok: true, already: true, pull: out };
  var r;
  if (cfg.provider === "gitlab") {
    r = await call(gitProj(cfg) + "/merge_requests/" + n, { method: "PUT", body: { state_event: "close" } });
  } else {
    r = await call("/repos/" + cfg.repo + "/pulls/" + n, { method: "PATCH", body: { state: "closed" } });
  }
  if (r.ok) return { ok: true, closed: true, pull: out };
  return { ok: false, error: "HTTP " + r.status + " closing the pull request" };
}

export var GIT_REVERT_MAX_PATHS = 60;

var GIT_REVERT_UNSUPPORTED = "this forge's API cannot list what a merge changed";

function gitRevertTitle(title, number) {
  var t = str(title).trim() || ("#" + number);
  return ("Revert: " + t).slice(0, 200);
}

function gitRevertBody(pull, mergeSha) {
  return "Reverts #" + pull.number + " (merge commit " + str(mergeSha).slice(0, 12) + ").\n\n" +
    "Opened by Nymbot. Every path the merge changed is put back as it was on the commit before it. " +
    "Nothing was force-pushed and no history was rewritten.";
}

async function gitRevertPrepare(cfg, call, o) {
  var n = Number(o.number) > 0 ? Math.floor(Number(o.number)) : 0;
  var branch = str(o.branch);
  if (!n || !gitIsJobBranch(branch) || !gitShaOk(o.sha) || !gitIsJobBranch(o.newBranch)) {
    return { fail: { ok: false, refused: true, error: "only a merged pull request Nymbot recorded can be reverted here" } };
  }
  var pull = await gitPullGet(cfg, call, n);
  var bad = gitPullGuard(pull, branch, str(o.sha));
  if (bad) return { fail: bad };
  if (pull.state !== "merged") return { fail: { ok: false, notMerged: true, state: pull.state, error: "that pull request is not merged" } };
  if (!gitShaOk(pull.mergeSha)) return { fail: { ok: false, unsupported: true, error: "the forge recorded no merge commit for it" } };
  if (!gitRefValid(pull.base)) return { fail: { ok: false, error: "the pull request has no target branch" } };
  return { pull: pull };
}

function gitRevertScope(cfg, paths) {
  var outside = paths.filter(function (p) { return !gitSafePath(p) || !gitPathInScope(cfg, p); });
  if (outside.length) {
    return { ok: false, refused: true, outside: outside.slice(0, 10), error: "the merge changed paths outside the ones this repository is limited to" };
  }
  if (paths.length > GIT_REVERT_MAX_PATHS) return { ok: false, error: "the merge changed too many files to revert here" };
  return null;
}

async function gitRevertGithub(cfg, call, o, pull) {
  var repo = "/repos/" + cfg.repo;
  var r = await call(repo + "/git/commits/" + pull.mergeSha);
  var mc = r.ok ? gitJsonOf(r) : null;
  var parent = mc && Array.isArray(mc.parents) && mc.parents[0] ? mc.parents[0].sha : null;
  if (!gitShaOk(parent)) return { ok: false, error: "HTTP " + r.status + " reading the merge commit" };
  r = await call(repo + "/compare/" + parent + "..." + pull.mergeSha);
  var cmp = r.ok ? gitJsonOf(r) : null;
  if (!cmp || !Array.isArray(cmp.files)) return { ok: false, error: "HTTP " + r.status + " reading what the merge changed" };
  if (cmp.files.length >= 300) return { ok: false, error: "the merge changed too many files to revert here" };
  var restore = [];
  var remove = [];
  cmp.files.forEach(function (f) {
    var name = str(f && f.filename);
    if (!name) return;
    if (f.status === "added" || f.status === "copied") remove.push(name);
    else if (f.status === "renamed") { remove.push(name); if (f.previous_filename) restore.push(str(f.previous_filename)); }
    else restore.push(name);
  });
  var paths = restore.concat(remove);
  var scope = gitRevertScope(cfg, paths);
  if (scope) return scope;
  if (!paths.length) return { ok: false, error: "the merge changed no files" };
  var baseHead = await gitBranchHead(cfg, call, pull.base);
  if (!baseHead) return { ok: false, error: "the target branch " + pull.base + " could not be found" };
  r = await call(repo + "/compare/" + pull.mergeSha + "..." + baseHead);
  var since = r.ok ? gitJsonOf(r) : null;
  if (!since || (since.status !== "ahead" && since.status !== "identical")) {
    return { ok: false, refused: true, error: "the merge is no longer part of " + pull.base };
  }
  var touched = (Array.isArray(since.files) ? since.files : []).reduce(function (acc, f) {
    if (f && f.filename) acc.push(str(f.filename));
    if (f && f.previous_filename) acc.push(str(f.previous_filename));
    return acc;
  }, []);
  var clash = paths.filter(function (p) { return touched.indexOf(p) !== -1; });
  if (clash.length) return { ok: false, conflict: true, paths: clash, error: "these files changed on " + pull.base + " after the merge" };
  r = await call(repo + "/git/commits/" + parent);
  var pc = r.ok ? gitJsonOf(r) : null;
  if (!pc || !pc.tree || !pc.tree.sha) return { ok: false, error: "HTTP " + r.status + " reading the commit before the merge" };
  r = await call(repo + "/git/trees/" + pc.tree.sha + "?recursive=1");
  var pt = r.ok ? gitJsonOf(r) : null;
  if (!pt || !Array.isArray(pt.tree) || pt.truncated) return { ok: false, error: "the tree before the merge could not be read" };
  var was = {};
  pt.tree.forEach(function (e) { if (e && e.path && e.type !== "tree") was[e.path] = e; });
  var entries = [];
  for (var i = 0; i < restore.length; i++) {
    var e = was[restore[i]];
    if (!e) return { ok: false, error: "'" + restore[i] + "' could not be found before the merge" };
    entries.push({ path: restore[i], mode: e.mode || "100644", type: e.type || "blob", sha: e.sha });
  }
  remove.forEach(function (p) { entries.push({ path: p, mode: "100644", type: "blob", sha: null }); });
  r = await call(repo + "/git/commits/" + baseHead);
  var bc = r.ok ? gitJsonOf(r) : null;
  if (!bc || !bc.tree || !bc.tree.sha) return { ok: false, error: "HTTP " + r.status + " reading " + pull.base };
  r = await call(repo + "/git/trees", { method: "POST", body: { base_tree: bc.tree.sha, tree: entries } });
  var nt = gitJsonOf(r);
  if (!r.ok || !nt || !nt.sha) return { ok: false, error: "HTTP " + r.status + " writing the tree" };
  r = await call(repo + "/git/commits", { method: "POST", body: { message: gitRevertTitle(pull.title, pull.number) + "\n\n" + gitRevertBody(pull, pull.mergeSha), tree: nt.sha, parents: [baseHead] } });
  var made = gitJsonOf(r);
  if (!r.ok || !made || !made.sha) return { ok: false, error: "HTTP " + r.status + " writing the commit" };
  r = await call(repo + "/git/refs", { method: "POST", body: { ref: "refs/heads/" + o.newBranch, sha: made.sha } });
  if (!r.ok) return { ok: false, error: "HTTP " + r.status + " creating the branch" };
  return { ok: true, sha: made.sha, paths: paths };
}

async function gitRevertGitlab(cfg, call, o, pull) {
  var proj = gitProj(cfg);
  var r = await call(proj + "/repository/commits/" + pull.mergeSha);
  var mc = r.ok ? gitJsonOf(r) : null;
  var parent = mc && Array.isArray(mc.parent_ids) ? mc.parent_ids[0] : null;
  if (!gitShaOk(parent)) return { ok: false, error: "HTTP " + r.status + " reading the merge commit" };
  r = await call(proj + "/repository/compare?from=" + parent + "&to=" + pull.mergeSha + "&straight=true");
  var cmp = r.ok ? gitJsonOf(r) : null;
  if (!cmp || !Array.isArray(cmp.diffs)) return { ok: false, error: "HTTP " + r.status + " reading what the merge changed" };
  var plan = [];
  cmp.diffs.forEach(function (d) {
    if (!d) return;
    var oldPath = str(d.old_path);
    var newPath = str(d.new_path);
    if (d.new_file) plan.push({ action: "delete", path: newPath });
    else if (d.deleted_file) plan.push({ action: "create", path: oldPath });
    else if (d.renamed_file) { plan.push({ action: "create", path: oldPath }); plan.push({ action: "delete", path: newPath }); }
    else plan.push({ action: "update", path: newPath });
  });
  var paths = plan.map(function (p) { return p.path; });
  var scope = gitRevertScope(cfg, paths);
  if (scope) return scope;
  if (!paths.length) return { ok: false, error: "the merge changed no files" };
  var baseHead = await gitBranchHead(cfg, call, pull.base);
  if (!baseHead) return { ok: false, error: "the target branch " + pull.base + " could not be found" };
  r = await call(proj + "/repository/merge_base?refs%5B%5D=" + pull.mergeSha + "&refs%5B%5D=" + baseHead);
  var mb = r.ok ? gitJsonOf(r) : null;
  if (!mb || !gitSameSha(mb.id, pull.mergeSha)) return { ok: false, refused: true, error: "the merge is no longer part of " + pull.base };
  r = await call(proj + "/repository/compare?from=" + pull.mergeSha + "&to=" + baseHead + "&straight=true");
  var since = r.ok ? gitJsonOf(r) : null;
  if (!since || !Array.isArray(since.diffs)) return { ok: false, error: "HTTP " + r.status + " reading " + pull.base };
  var touched = [];
  since.diffs.forEach(function (d) { if (d) { touched.push(str(d.old_path)); touched.push(str(d.new_path)); } });
  var clash = paths.filter(function (p, i) { return touched.indexOf(p) !== -1 && paths.indexOf(p) === i; });
  if (clash.length) return { ok: false, conflict: true, paths: clash, error: "these files changed on " + pull.base + " after the merge" };
  var actions = [];
  for (var i = 0; i < plan.length; i++) {
    var p = plan[i];
    if (p.action === "delete") { actions.push({ action: "delete", file_path: p.path }); continue; }
    r = await call(proj + "/repository/files/" + encodeURIComponent(p.path) + "?ref=" + parent);
    var fj = r.ok ? gitJsonOf(r) : null;
    if (!fj || typeof fj.content !== "string") return { ok: false, error: "'" + p.path + "' could not be read before the merge" };
    actions.push({ action: p.action, file_path: p.path, content: fj.encoding === "base64" ? fj.content : gitB64(fj.content), encoding: "base64" });
  }
  r = await call(proj + "/repository/commits", { method: "POST", body: {
    branch: o.newBranch, start_sha: baseHead, commit_message: gitRevertTitle(pull.title, pull.number) + "\n\n" + gitRevertBody(pull, pull.mergeSha), actions: actions
  } });
  var made = gitJsonOf(r);
  if (!r.ok || !made || !made.id) return { ok: false, error: "HTTP " + r.status + " writing the commit" };
  return { ok: true, sha: made.id, paths: paths };
}

export async function gitPullRevert(cfg, call, opts) {
  var o = opts || {};
  if (cfg.provider !== "github" && cfg.provider !== "gitlab") {
    return { ok: false, unsupported: true, error: GIT_REVERT_UNSUPPORTED };
  }
  var prep = await gitRevertPrepare(cfg, call, o);
  if (prep.fail) return prep.fail;
  var pull = prep.pull;
  var made = cfg.provider === "github" ? await gitRevertGithub(cfg, call, o, pull) : await gitRevertGitlab(cfg, call, o, pull);
  if (!made.ok) return made;
  var opened = await gitPullOpen(cfg, call, {
    title: gitRevertTitle(pull.title, pull.number),
    body: gitRevertBody(pull, pull.mergeSha),
    head: o.newBranch,
    base: pull.base
  });
  var out = { ok: true, branch: o.newBranch, base: pull.base, sha: made.sha, paths: made.paths, of: { number: pull.number, url: pull.url } };
  if (!opened.ok) return Object.assign(out, { ok: false, opened: false, error: "the branch was made but its pull request could not be opened (" + opened.error + ")" });
  out.pull = { number: opened.number, url: opened.url };
  return out;
}
