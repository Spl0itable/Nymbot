import { bytesToHex, randomBytes } from "./_shared.js";
import { bgSeal, bgOpen, sha256Hex } from "./_background.js";

export var STASH_KEEP_MS = 30 * 86400 * 1000;
export var STASH_PART_CHARS = 500000;
export var STASH_GONE_TEXT = "These staged changes are no longer held on the server. Ask Nymbot to make them again.";
var PLAIN = "p1.";
var ID = /^[0-9a-f]{64}$/;
var ready = new WeakSet();

async function stashTable(db) {
  if (!db || typeof db.prepare !== "function") return false;
  if (ready.has(db)) return true;
  await db.prepare("CREATE TABLE IF NOT EXISTS staged_stash (pubkey TEXT NOT NULL, id TEXT NOT NULL, n INTEGER NOT NULL, part TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (pubkey, id, n))").run();
  ready.add(db);
  return true;
}

function stashed(content, patch) { return patch ? content + JSON.stringify(patch) : content; }

function stagedList(staged) {
  if (!staged || typeof staged !== "object") return [];
  return [staged].concat(Array.isArray(staged.also) ? staged.also : []);
}

export function stagedStashed(staged) {
  return stagedList(staged).some(function (s) {
    return Array.isArray(s.files) && s.files.some(function (f) { return f && typeof f.stash === "string"; });
  });
}

export async function stagedStash(env, pk, staged, now) {
  var db = env && env.DB_BOT;
  var list = stagedList(staged);
  if (!list.length || !(await stashTable(db))) return null;
  var u = String(pk || "").toLowerCase();
  var id = bytesToHex(randomBytes(32));
  var held = [];
  var slim = [];
  for (var i = 0; i < list.length; i++) {
    var s = list[i];
    var files = [];
    var src = Array.isArray(s.files) ? s.files : [];
    for (var j = 0; j < src.length; j++) {
      var f = src[j] || {};
      var content = typeof f.content === "string" ? f.content : "";
      held.push(f.patch ? [String(f.path || ""), content, f.patch] : [String(f.path || ""), content]);
      files.push({ path: f.path, content: "", existed: !!f.existed, was: f.was == null ? null : f.was, stash: id, hash: await sha256Hex(stashed(content, f.patch)) });
    }
    var one = Object.assign({}, s, { files: files });
    delete one.also;
    slim.push(one);
  }
  var sealed = await bgSeal(env, u, id, { files: held });
  var text = sealed || PLAIN + JSON.stringify({ files: held });
  var at = now || Date.now();
  var stmts = [db.prepare("DELETE FROM staged_stash WHERE pubkey = ? AND at < ?").bind(u, at - STASH_KEEP_MS)];
  for (var k = 0, n = 0; k < text.length || n === 0; k += STASH_PART_CHARS, n++) {
    stmts.push(db.prepare("INSERT INTO staged_stash (pubkey, id, n, part, at) VALUES (?, ?, ?, ?, ?)").bind(u, id, n, text.slice(k, k + STASH_PART_CHARS), at));
  }
  if (typeof db.batch === "function") await db.batch(stmts);
  else for (var m = 0; m < stmts.length; m++) await stmts[m].run();
  var out = slim[0];
  if (slim.length > 1) out.also = slim.slice(1);
  return out;
}

export async function stagedFill(env, pk, raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.files)) return { staged: raw };
  var ids = {};
  raw.files.forEach(function (f) { if (f && typeof f.stash === "string") ids[f.stash] = true; });
  var want = Object.keys(ids);
  if (!want.length) return { staged: raw };
  if (want.length > 1 || !ID.test(want[0])) return { error: "Those staged changes cannot be read.", status: 400 };
  var db = env && env.DB_BOT;
  if (!(await stashTable(db))) return { error: STASH_GONE_TEXT, status: 410 };
  var u = String(pk || "").toLowerCase();
  var rows = await db.prepare("SELECT n, part, at FROM staged_stash WHERE pubkey = ? AND id = ? ORDER BY n").bind(u, want[0]).all();
  var parts = rows && Array.isArray(rows.results) ? rows.results : [];
  if (!parts.length || Date.now() - Number(parts[0].at) > STASH_KEEP_MS) return { error: STASH_GONE_TEXT, status: 410 };
  var text = parts.map(function (r) { return String(r.part); }).join("");
  var held = null;
  if (text.indexOf(PLAIN) === 0) {
    try { held = JSON.parse(text.slice(PLAIN.length)); } catch (e) { held = null; }
  } else {
    held = await bgOpen(env, u, want[0], text);
  }
  if (!held || !Array.isArray(held.files)) return { error: STASH_GONE_TEXT, status: 410 };
  var byPath = Object.create(null);
  held.files.forEach(function (p) { if (Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "string") byPath[p[0]] = p; });
  var files = [];
  for (var i = 0; i < raw.files.length; i++) {
    var f = raw.files[i] || {};
    if (typeof f.stash !== "string") { files.push(f); continue; }
    var row = byPath[String(f.path || "")];
    if (!row || (await sha256Hex(stashed(row[1], row[2]))) !== f.hash) return { error: "Those staged changes do not match what was staged.", status: 409 };
    var full = { path: f.path, content: row[1], existed: !!f.existed, was: f.was == null ? null : f.was };
    if (row[2]) full.patch = row[2];
    files.push(full);
  }
  return { staged: Object.assign({}, raw, { files: files }) };
}
