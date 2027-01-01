export var BIG_TEXT_BYTES = 64 * 1024;
var BIG_FILE_MAX_BYTES = 100 * 1024 * 1024;
export var BIG_HITS_MAX = 200000;
export var BIG_LISTED_MAX = 1000;
var PIECE_BYTES = 1024 * 1024;
var PACK_OVER_BYTES = 4 * 1024 * 1024;
var HELD_MAX_BYTES = 40 * 1024 * 1024;
var PEEK_BYTES = 8000;
var ACROSS_MAX_BYTES = 4 * 1024 * 1024;
var BASE64_BYTES = 384 * 1024;
var BASE_ID = /^[0-9a-f]{16}:\d{1,9}$/;
var BASE_REF = /^[0-9a-f]{40,64}$/;
var HOT = { piece: null, bytes: null };
var GONE = "the file it was made from has changed";

var enc = new TextEncoder();

function BigText(base, hunks, size, breaks) {
  this.base = base;
  this.hunks = hunks;
  this.size = size;
  this.length = size;
  this.breaks = breaks;
}

BigText.prototype.toJSON = function () { return bigWire(this); };
BigText.prototype.toString = function () { return "[file of " + this.size + " bytes]"; };

export function isBig(x) { return x instanceof BigText; }

export function bigBaseId(raw) { return typeof raw === "string" && BASE_ID.test(raw) ? raw : null; }

export function utf8Size(text) {
  var n = 0;
  for (var i = 0; i < text.length; i++) {
    var c = text.charCodeAt(i);
    if (c < 128) n++;
    else if (c < 2048) n += 2;
    else if (c >= 0xd800 && c < 0xdc00 && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

function binOf(bytes) {
  var s = "";
  for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return s;
}

function bytesOf(bin) {
  var out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bigBin(text) { return binOf(enc.encode(String(text))); }

export function bigUnbin(bin) { return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytesOf(bin)); }

function breaksIn(bytes) {
  var n = 0;
  for (var i = bytes.indexOf(10); i !== -1; i = bytes.indexOf(10, i + 1)) n++;
  return n;
}

export function binBreaks(bin) {
  var n = 0;
  for (var i = bin.indexOf("\n"); i !== -1; i = bin.indexOf("\n", i + 1)) n++;
  return n;
}

function hashNew() { return { a: 0x811c9dc5, b: 0x9747b28c, n: 0 }; }

function hashAdd(h, bytes) {
  var a = h.a;
  var b = h.b;
  for (var i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i], 0x01000193);
    b = Math.imul((b << 5 | b >>> 27) ^ bytes[i], 0x5bd1e995);
  }
  h.a = a;
  h.b = b;
  h.n += bytes.length;
}

function hex8(n) { return ("0000000" + (n >>> 0).toString(16)).slice(-8); }

function hashId(h) { return hex8(h.a) + hex8(h.b) + ":" + h.n; }

async function gzip(bytes) {
  var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(gz) {
  var stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function bigBuilder(path, options) {
  var opts = options || {};
  var max = Number(opts.maxBytes) > 0 ? Number(opts.maxBytes) : BIG_FILE_MAX_BYTES;
  var step = Number(opts.pieceBytes) > 0 ? Number(opts.pieceBytes) : PIECE_BYTES;
  var packOver = opts.packOver == null ? PACK_OVER_BYTES : Number(opts.packOver);
  var keepMax = Number(opts.keepBytes) > 0 ? Number(opts.keepBytes) : HELD_MAX_BYTES;
  var pieces = [];
  var packed = 0;
  var kept = 0;
  var held = new Uint8Array(0);
  var used = 0;
  var size = 0;
  var breaks = 0;
  var hash = hashNew();
  var crlf = false;
  var lastByte = 0;
  var wrong = "";
  var close = function () {
    if (!used) return;
    var bytes = held.slice(0, used);
    var nl = breaksIn(bytes);
    pieces.push({ at: size - used, len: used, nl: breaks, bytes: bytes, gz: null });
    breaks += nl;
    hashAdd(hash, bytes);
    used = 0;
  };
  var push = function (chunk) {
    if (wrong) return false;
    if (size < PEEK_BYTES && chunk.subarray(0, PEEK_BYTES - size).indexOf(0) !== -1) {
      wrong = "Error: '" + path + "' is a binary file.";
      pieces = [];
      return false;
    }
    if (size + chunk.length > max) {
      wrong = "Error: '" + path + "' is larger than " + Math.round(max / 1048576) + " MB, which is more than a git host takes for one file. It can be read a range of lines at a time and searched, but not changed here.";
      pieces = [];
      return false;
    }
    for (var at = 0; at < chunk.length;) {
      if (used + 1 > held.length) {
        var grown = new Uint8Array(Math.min(step, Math.max(used + chunk.length - at, held.length * 2, 1024)));
        grown.set(held.subarray(0, used));
        held = grown;
      }
      var take = Math.min(chunk.length - at, held.length - used);
      held.set(at || take < chunk.length ? chunk.subarray(at, at + take) : chunk, used);
      used += take;
      size += take;
      at += take;
      if (used === step) close();
    }
    if (!crlf && chunk.length) {
      if (lastByte === 13 && chunk[0] === 10) crlf = true;
      for (var i = chunk.indexOf(13); i !== -1 && !crlf; i = chunk.indexOf(13, i + 1)) if (chunk[i + 1] === 10) crlf = true;
      lastByte = chunk[chunk.length - 1];
    }
    return true;
  };
  return {
    push: push,
    done: function () { return !!wrong; },
    settle: async function () {
      if (size <= packOver) return;
      for (; packed < pieces.length && !wrong; packed++) {
        var p = pieces[packed];
        p.gz = await gzip(p.bytes);
        p.bytes = null;
        kept += p.gz.length;
        if (kept <= keepMax) continue;
        wrong = "Error: '" + path + "' is too large to change here: it does not fit in memory. It can be read a range of lines at a time and searched.";
        pieces = [];
      }
    },
    end: function () {
      if (wrong) return wrong;
      close();
      held = null;
      return new BigText({
        id: hashId(hash), path: path, ref: BASE_REF.test(opts.ref || "") ? opts.ref : null, size: size, breaks: breaks, crlf: crlf,
        pieces: pieces, sha: null, load: opts.load || null
      }, [], size, breaks);
    }
  };
}

export function bigOfText(path, text, options) {
  var made = bigBuilder(path, options);
  made.push(enc.encode(String(text)));
  return made.end();
}

async function openBase(base) {
  if (base.pieces) return base.pieces;
  if (!base.load) throw Object.assign(new Error(GONE), { gone: true });
  if (!base.opening) {
    base.opening = (async function () {
      var got = await base.load(base);
      if (!isBig(got) || got.hunks.length || got.base.id !== base.id || !got.base.pieces) throw Object.assign(new Error(GONE), { gone: true });
      base.breaks = got.base.breaks;
      base.crlf = got.base.crlf;
      base.pieces = got.base.pieces;
      return base.pieces;
    })();
    var clear = function () { base.opening = null; };
    base.opening.then(clear, clear);
  }
  return await base.opening;
}

export function bigDrop(base) {
  if (!base.load) return false;
  base.pieces = null;
  return true;
}

export async function bigOpen(big) {
  await openBase(big.base);
  if (big.breaks == null) {
    if (!big.hunks.length) {
      big.breaks = big.base.breaks;
    } else {
      var n = 0;
      await bigBytes(big, function (b) { n += breaksIn(b); });
      big.breaks = n;
    }
  }
  return big;
}

async function pieceBytes(p) {
  if (p.bytes) return p.bytes;
  if (HOT.piece === p) return HOT.bytes;
  var bytes = await gunzip(p.gz);
  HOT.piece = p;
  HOT.bytes = bytes;
  return bytes;
}

function addBytes(h) {
  return h.raw || (h.add.length < 4096 ? bytesOf(h.add) : (h.raw = bytesOf(h.add)));
}

function bigSteps(pieces, hunks) {
  var k = 0;
  var i = 0;
  var skip = 0;
  return async function () {
    while (k < pieces.length && skip >= pieces[k].at + pieces[k].len) k++;
    if (k > pieces.length) return null;
    var out = [];
    if (k === pieces.length) {
      for (; i < hunks.length; i++) if (hunks[i].add.length) out.push(addBytes(hunks[i]));
      k++;
      return out;
    }
    var p = pieces[k];
    var end = p.at + p.len;
    var bytes = await pieceBytes(p);
    k++;
    var at = Math.max(p.at, skip);
    for (; i < hunks.length && hunks[i].at < end; i++) {
      var h = hunks[i];
      if (h.at > at) out.push(bytes.subarray(at - p.at, h.at - p.at));
      if (h.add.length) out.push(addBytes(h));
      at = skip = h.at + h.del;
    }
    if (at < end) out.push(bytes.subarray(at - p.at));
    return out;
  };
}

export async function bigBytes(big, each) {
  var pull = bigSteps(await openBase(big.base), big.hunks);
  for (var got = await pull(); got; got = await pull()) {
    for (var i = 0; i < got.length; i++) if (each(got[i])) return;
  }
}

async function bigBins(big, each) {
  var parts = [];
  var size = 0;
  var stopped = false;
  await bigBytes(big, function (b) {
    parts.push(binOf(b));
    size += b.length;
    if (size >= PIECE_BYTES) {
      stopped = !!each(parts.join(""));
      parts = [];
      size = 0;
    }
    return stopped;
  });
  if (!stopped && size) each(parts.join(""));
}

export async function bigPipe(big, sink) {
  await bigBytes(big, function (b) { return !sink.push(b); });
}

export async function bigWhole(big) {
  var out = new Uint8Array(big.size);
  var at = 0;
  await bigBytes(big, function (b) { out.set(b, at); at += b.length; });
  return out;
}

export async function bigText(big) {
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(await bigWhole(big));
}

export async function bigRange(base, from, to) {
  var pieces = await openBase(base);
  var s = Math.max(0, from);
  var e = Math.min(base.size, to);
  if (e <= s) return "";
  var out = "";
  for (var k = 0; k < pieces.length; k++) {
    var p = pieces[k];
    if (p.at + p.len <= s) continue;
    if (p.at >= e) break;
    var bytes = await pieceBytes(p);
    out += binOf(bytes.subarray(Math.max(0, s - p.at), Math.min(p.len, e - p.at)));
  }
  return out;
}

export function bigRegion(hunks, state, text, from, to) {
  var out = "";
  var at = from;
  for (; state.i < hunks.length && hunks[state.i].at >= from && hunks[state.i].at + hunks[state.i].del <= to; state.i++) {
    var h = hunks[state.i];
    out += text.slice(at - from, h.at - from) + h.add;
    at = h.at + h.del;
  }
  return out + text.slice(at - from, to - from);
}

export function bigMarks(a, b) {
  return a.hunks.concat(b.hunks).sort(function (x, y) { return x.at - y.at || x.del - y.del; });
}

async function bigDelta(from, to) {
  if (from.base.id !== to.base.id) return null;
  if (!from.hunks.length) return to.hunks;
  var marks = bigMarks(from, to);
  var was = { i: 0 };
  var now = { i: 0 };
  var shift = 0;
  var out = [];
  for (var m = 0; m < marks.length;) {
    var at = marks[m].at;
    var end = at + marks[m].del;
    for (m++; m < marks.length && marks[m].at <= end; m++) end = Math.max(end, marks[m].at + marks[m].del);
    var text = await bigRange(from.base, at, end);
    var old = bigRegion(from.hunks, was, text, at, end);
    var next = bigRegion(to.hunks, now, text, at, end);
    if (old !== next) out.push({ at: at + shift, del: old.length, add: next });
    shift += old.length - (end - at);
  }
  return out;
}

export function bigLineCounter(base) {
  var pos = 0;
  var n = 0;
  var k = 0;
  return async function (to) {
    var pieces = await openBase(base);
    while (k + 1 < pieces.length && pieces[k + 1].at <= to) {
      k++;
      pos = pieces[k].at;
      n = pieces[k].nl;
    }
    if (to > pos && pieces.length) {
      n += breaksIn((await pieceBytes(pieces[k])).subarray(pos - pieces[k].at, to - pieces[k].at));
      pos = to;
    }
    return n;
  };
}

export async function bigFind(big, needle, every) {
  var hits = [];
  var carry = "";
  var pos = 0;
  var next = 0;
  var count = 0;
  await bigBins(big, function (chunk) {
    var hay = carry + chunk;
    for (var i = hay.indexOf(needle, Math.max(0, next - pos)); i !== -1; i = hay.indexOf(needle, next - pos)) {
      count++;
      if (hits.length < BIG_HITS_MAX) hits.push(pos + i);
      next = pos + i + (every ? needle.length : 1);
      if (count >= (every ? BIG_HITS_MAX + 1 : BIG_LISTED_MAX)) return true;
    }
    var cut = Math.max(0, hay.length - needle.length + 1);
    pos += cut;
    carry = hay.slice(cut);
    return false;
  });
  return { hits: hits, count: count };
}

export async function bigLinesAt(big, offsets) {
  var out = [];
  var pos = 0;
  var line = 1;
  var i = 0;
  if (!offsets.length) return out;
  await bigBytes(big, function (b) {
    var from = 0;
    while (i < offsets.length && offsets[i] < pos + b.length) {
      line += breaksIn(b.subarray(from, offsets[i] - pos));
      from = offsets[i] - pos;
      out.push(line);
      i++;
    }
    if (i >= offsets.length) return true;
    line += breaksIn(b.subarray(from));
    pos += b.length;
    return false;
  });
  while (out.length < offsets.length) out.push(line);
  return out;
}

function segments(big) {
  var segs = [];
  var at = 0;
  big.hunks.forEach(function (h) {
    if (h.at > at) segs.push({ from: at, len: h.at - at, add: null });
    if (h.add.length) segs.push({ from: 0, len: h.add.length, add: h.add });
    at = h.at + h.del;
  });
  if (at < big.base.size) segs.push({ from: at, len: big.base.size - at, add: null });
  return segs;
}

export function bigSplice(big, hits, old, add) {
  var del = old.length;
  var segs = segments(big);
  var hunks = [];
  var based = 0;
  var adds = [];
  var put = function (seg, from, len) {
    if (!len) return;
    if (seg.add != null) {
      adds.push(from === 0 && len === seg.add.length ? seg.add : seg.add.slice(from, from + len));
      return;
    }
    var at = seg.from + from;
    if (at > based || adds.length) hunks.push({ at: based, del: at - based, add: adds.length === 1 ? adds[0] : adds.join("") });
    adds = [];
    based = at + len;
  };
  var pos = 0;
  var i = 0;
  for (var s = 0; s < segs.length; s++) {
    var seg = segs[s];
    var end = pos + seg.len;
    var at = pos;
    while (i < hits.length && hits[i] < end) {
      if (hits[i] >= pos) {
        put(seg, at - pos, hits[i] - at);
        if (add.length) adds.push(add);
      }
      var stop = hits[i] + del;
      at = Math.max(at, Math.min(end, stop));
      if (stop > end) break;
      i++;
    }
    put(seg, at - pos, end - at);
    pos = end;
  }
  if (based < big.base.size || adds.length) hunks.push({ at: based, del: big.base.size - based, add: adds.length === 1 ? adds[0] : adds.join("") });
  return new BigText(big.base, hunks, big.size + hits.length * (add.length - del),
    big.breaks == null ? null : big.breaks + hits.length * (binBreaks(add) - binBreaks(old)));
}

export async function bigTidy(big) {
  await openBase(big.base);
  var kept = [];
  for (var i = 0; i < big.hunks.length; i++) {
    var h = big.hunks[i];
    if (h.del === h.add.length && await bigRange(big.base, h.at, h.at + h.del) === h.add) continue;
    kept.push(h);
  }
  return kept.length === big.hunks.length ? big : new BigText(big.base, kept, big.size, big.breaks);
}

function bigPlain(big) {
  return big.hunks.length ? new BigText(big.base, [], big.base.size, big.base.breaks) : big;
}

function charStart(byte) { return (byte & 0xc0) !== 0x80; }

export async function bigRewrite(big, text) {
  var base = big.base;
  var pieces = await openBase(base);
  var next = enc.encode(String(text));
  var same = 0;
  var stop = false;
  for (var k = 0; k < pieces.length && !stop; k++) {
    var bytes = await pieceBytes(pieces[k]);
    for (var i = 0; i < bytes.length; i++) {
      if (same >= next.length || next[same] !== bytes[i]) { stop = true; break; }
      same++;
    }
  }
  if (same === next.length && same === base.size) return bigPlain(big);
  while (same > 0 && same < next.length && !charStart(next[same])) same--;
  var tail = 0;
  var room = Math.min(base.size, next.length) - same;
  stop = false;
  for (var j = pieces.length - 1; j >= 0 && !stop; j--) {
    var back = await pieceBytes(pieces[j]);
    for (var b = back.length - 1; b >= 0; b--) {
      if (tail >= room || next[next.length - 1 - tail] !== back[b]) { stop = true; break; }
      tail++;
    }
  }
  while (tail > 0 && !charStart(next[next.length - tail])) tail--;
  var add = binOf(next.subarray(same, next.length - tail));
  return new BigText(base, [{ at: same, del: base.size - same - tail, add: add }], next.length, breaksIn(next));
}

function byteWalk(big, pieces, skip) {
  var pull = bigSteps(pieces, big.hunks);
  var queue = [];
  return async function () {
    for (;;) {
      while (queue.length) {
        var b = queue.shift();
        if (skip >= b.length) { skip -= b.length; continue; }
        b = b.subarray(skip);
        skip = 0;
        return b;
      }
      queue = await pull();
      if (!queue) return null;
    }
  };
}

async function compareFrom(a, skipA, b, skipB, each) {
  var nextA = byteWalk(a, await openBase(a.base), skipA);
  var nextB = byteWalk(b, await openBase(b.base), skipB);
  var x = await nextA();
  var y = await nextB();
  for (var at = 0; x && y;) {
    var n = Math.min(x.length, y.length);
    for (var i = 0; i < n; i++) if (x[i] !== y[i] && each(at + i)) return;
    at += n;
    x = n < x.length ? x.subarray(n) : await nextA();
    y = n < y.length ? y.subarray(n) : await nextB();
  }
}

export async function bigAcross(from, to) {
  if (from.hunks.length) return null;
  var least = Math.min(from.size, to.size);
  var head = least;
  await compareFrom(from, 0, to, 0, function (at) { head = at; return true; });
  var tail = least;
  await compareFrom(from, from.size - least, to, to.size - least, function (at) { tail = least - at - 1; return false; });
  tail = Math.min(tail, least - head);
  if (to.size - head - tail > ACROSS_MAX_BYTES) return null;
  var add = [];
  var pos = 0;
  await bigBytes(to, function (b) {
    var s = Math.max(0, head - pos);
    var e = Math.min(b.length, to.size - tail - pos);
    if (e > s) add.push(binOf(b.subarray(s, e)));
    pos += b.length;
    return pos >= to.size - tail;
  });
  var text = add.join("");
  var del = from.size - head - tail;
  return new BigText(from.base, del || text ? [{ at: head, del: del, add: text }] : [], to.size, to.breaks);
}

export async function bigId(big) {
  if (!big.hunks.length) return big.base.id;
  if (!big.id) {
    var h = hashNew();
    await bigBytes(big, function (b) { hashAdd(h, b); });
    big.id = hashId(h);
  }
  return big.id;
}

export function bigSame(a, b) {
  if (a === b) return true;
  if (!isBig(a) || !isBig(b) || a.base.id !== b.base.id || a.size !== b.size || a.hunks.length !== b.hunks.length) return false;
  for (var i = 0; i < a.hunks.length; i++) {
    if (a.hunks[i].at !== b.hunks[i].at || a.hunks[i].del !== b.hunks[i].del || a.hunks[i].add !== b.hunks[i].add) return false;
  }
  return true;
}

function sha1Block(st, w, bytes, at) {
  var t;
  for (t = 0; t < 16; t++, at += 4) w[t] = bytes[at] << 24 | bytes[at + 1] << 16 | bytes[at + 2] << 8 | bytes[at + 3];
  for (; t < 80; t++) {
    var x = w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16];
    w[t] = x << 1 | x >>> 31;
  }
  var a = st[0];
  var b = st[1];
  var c = st[2];
  var d = st[3];
  var e = st[4];
  for (t = 0; t < 80; t++) {
    var f = t < 20 ? (b & c | ~b & d) + 0x5a827999 : t < 40 ? (b ^ c ^ d) + 0x6ed9eba1 : t < 60 ? (b & c | b & d | c & d) + 0x8f1bbcdc : (b ^ c ^ d) + 0xca62c1d6;
    var n = (a << 5 | a >>> 27) + f + e + w[t] | 0;
    e = d;
    d = c;
    c = b << 30 | b >>> 2;
    b = a;
    a = n;
  }
  st[0] = st[0] + a | 0;
  st[1] = st[1] + b | 0;
  st[2] = st[2] + c | 0;
  st[3] = st[3] + d | 0;
  st[4] = st[4] + e | 0;
}

function sha1New() {
  var st = new Int32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
  var w = new Int32Array(80);
  var block = new Uint8Array(64);
  var used = 0;
  var total = 0;
  var add = function (bytes) {
    total += bytes.length;
    var at = 0;
    if (used) {
      var take = Math.min(64 - used, bytes.length);
      block.set(bytes.subarray(0, take), used);
      used += take;
      at = take;
      if (used < 64) return;
      sha1Block(st, w, block, 0);
      used = 0;
    }
    for (; at + 64 <= bytes.length; at += 64) sha1Block(st, w, bytes, at);
    if (at < bytes.length) {
      block.set(bytes.subarray(at));
      used = bytes.length - at;
    }
  };
  return {
    add: add,
    hex: function () {
      var bits = total * 8;
      var end = new Uint8Array((used < 56 ? 64 : 128) - used);
      end[0] = 0x80;
      for (var i = 0; i < 6; i++) end[end.length - 1 - i] = Math.floor(bits / Math.pow(256, i)) & 255;
      add(end);
      return Array.prototype.map.call(st, hex8).join("");
    }
  };
}

export async function bigBlobSha(big) {
  var held = big.hunks.length ? big : big.base;
  if (!held.sha) {
    var h = sha1New();
    h.add(enc.encode("blob " + big.size + "\u0000"));
    await bigBytes(big, function (b) { h.add(b); });
    held.sha = h.hex();
  }
  return held.sha;
}

function bigBase64Size(big) { return Math.ceil(big.size / 3) * 4; }

async function bigBase64(big, write) {
  var pull = bigSteps(await openBase(big.base), big.hunks);
  var left = new Uint8Array(0);
  for (var got = await pull(); ; got = await pull()) {
    var size = left.length;
    (got || []).forEach(function (b) { size += b.length; });
    var all = new Uint8Array(size);
    all.set(left);
    var at = left.length;
    (got || []).forEach(function (b) { all.set(b, at); at += b.length; });
    var cut = got ? size - size % 3 : size;
    for (var i = 0; i < cut; i += BASE64_BYTES) await write(enc.encode(btoa(binOf(all.subarray(i, Math.min(cut, i + BASE64_BYTES))))));
    if (!got) return;
    left = all.slice(cut);
  }
}

export function bigBody(body) {
  var bigs = [];
  var mark = "@big-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + ":";
  var text = JSON.stringify(body, function (k, v) {
    var raw = this[k];
    if (!isBig(raw)) return v;
    bigs.push(raw);
    return mark + (bigs.length - 1) + "@";
  });
  if (!bigs.length) return { bytes: 0, body: function () { return text; } };
  var parts = [];
  var at = 0;
  bigs.forEach(function (b, i) {
    var token = mark + i + "@";
    var p = text.indexOf(token, at);
    parts.push(enc.encode(text.slice(at, p)), b);
    at = p + token.length;
  });
  parts.push(enc.encode(text.slice(at)));
  var total = parts.reduce(function (n, p) { return n + (isBig(p) ? bigBase64Size(p) : p.length); }, 0);
  var send = async function (write) {
    for (var i = 0; i < parts.length; i++) {
      if (isBig(parts[i])) await bigBase64(parts[i], write);
      else await write(parts[i]);
    }
  };
  return {
    bytes: total,
    body: async function () {
      for (var i = 0; i < bigs.length; i++) await openBase(bigs[i].base);
      if (typeof FixedLengthStream === "function") {
        var pipe = new FixedLengthStream(total);
        var writer = pipe.writable.getWriter();
        send(function (b) { return writer.write(b); }).then(function () { return writer.close(); }).catch(function (e) {
          try { writer.abort(e).catch(function () { }); } catch (_) { }
        });
        return pipe.readable;
      }
      var chunks = [];
      await send(function (b) { chunks.push(b); });
      return new Blob(chunks);
    }
  };
}

function validText(bin) {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytesOf(bin)); } catch (e) { return null; }
}

export function bigWire(big) {
  if (big.wire) return big.wire;
  var ids = new Map();
  var adds = [];
  var at = 0;
  var ops = big.hunks.map(function (h) {
    if (!ids.has(h.add)) {
      ids.set(h.add, adds.length);
      var text = validText(h.add);
      adds.push(text == null ? [btoa(h.add)] : text);
    }
    var row = (h.at - at).toString(36) + "," + h.del.toString(36) + "," + ids.get(h.add).toString(36);
    at = h.at + h.del;
    return row;
  }).join(";");
  big.wire = { big: 1, of: big.base.id, path: big.base.path, ref: big.base.ref, size: big.size, lines: [big.base.breaks, big.breaks], ops: ops, adds: adds };
  return big.wire;
}

export function bigWireSize(big) {
  var w = bigWire(big);
  return w.ops.length + w.path.length + 160 + w.adds.reduce(function (n, a) { return n + (typeof a === "string" ? a.length : a[0].length); }, 0);
}

export function bigFromWire(raw, bases) {
  if (!raw || typeof raw !== "object" || raw.big !== 1 || !bigBaseId(raw.of) || typeof raw.path !== "string" || !raw.path || raw.path.length > 400) return null;
  if (typeof raw.ops !== "string" || !Array.isArray(raw.adds) || (raw.ref != null && !(typeof raw.ref === "string" && BASE_REF.test(raw.ref)))) return null;
  var size = Number(raw.of.split(":")[1]);
  if (!(size <= BIG_FILE_MAX_BYTES)) return null;
  var adds = [];
  for (var a = 0; a < raw.adds.length; a++) {
    var one = raw.adds[a];
    if (typeof one === "string") adds.push(bigBin(one));
    else if (Array.isArray(one) && typeof one[0] === "string") {
      try { adds.push(atob(one[0])); } catch (e) { return null; }
    } else return null;
  }
  var hunks = [];
  var at = 0;
  var total = size;
  var rows = raw.ops ? raw.ops.split(";") : [];
  for (var i = 0; i < rows.length; i++) {
    var m = /^([0-9a-z]{1,7}),([0-9a-z]{1,7}),([0-9a-z]{1,7})$/.exec(rows[i]);
    if (!m) return null;
    var from = at + parseInt(m[1], 36);
    var del = parseInt(m[2], 36);
    var add = adds[parseInt(m[3], 36)];
    if (add == null || from + del > size || (i && from === at)) return null;
    hunks.push({ at: from, del: del, add: add });
    at = from + del;
    total += add.length - del;
    if (total - size > BIG_FILE_MAX_BYTES) return null;
  }
  if (total !== raw.size || total > BIG_FILE_MAX_BYTES) return null;
  var lines = (Array.isArray(raw.lines) ? raw.lines : []).map(function (n) { return Number.isInteger(n) && n >= 0 ? n : null; });
  var key = [raw.of, raw.ref || "", raw.path].join("\n");
  var base = bases && bases[key];
  if (!base) {
    base = { id: raw.of, path: raw.path, ref: raw.ref || null, size: size, breaks: lines[0] == null ? null : lines[0], crlf: false, pieces: null, sha: null, load: null };
    if (bases) bases[key] = base;
  }
  return new BigText(base, hunks, total, hunks.length ? (lines[1] == null ? null : lines[1]) : base.breaks);
}

export function bigHeld(base) {
  return base.pieces ? base.pieces.reduce(function (n, p) { return n + (p.gz || p.bytes).length; }, 0) : 0;
}

export async function bigPatch(path, from, source, to) {
  var hunks = await bigDelta(source, to);
  if (!hunks) return null;
  var adds = [];
  var ids = new Map();
  var size = 0;
  var rows = hunks.map(function (h) {
    if (!ids.has(h.add)) {
      ids.set(h.add, size);
      adds.push(h.add);
      size += h.add.length;
    }
    return h.at + " " + h.del + " " + ids.get(h.add) + " " + h.add.length;
  });
  return { path: path, from: from, size: source.size, sha: await bigBlobSha(source), ops: rows.join("\n"), data: btoa(adds.join("")) };
}
