// Translated at build time via `/api/proxy?action=translate`; results are committed under i18n/cache/.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { unitParts } from './extract.mjs';
import { contextFor, glossaryText, isUnit, protect, restore, TOKEN, validateEntry } from './guard.mjs';

const PROXY = process.env.NYM_TRANSLATE_PROXY || 'https://nymbot.ai/api/proxy';
const BUILD_TOKEN = (process.env.NYM_BUILD_TOKEN || '').trim();
const proxyHeaders = () => ({
  'Content-Type': 'application/json',
  ...(BUILD_TOKEN ? { 'X-Nym-Build': BUILD_TOKEN } : {}),
});
// Overridable so tests never touch the committed cache.
const CACHE_DIR = process.env.NYM_I18N_CACHE_DIR || new URL('./cache/', import.meta.url).pathname;

/// Kept low to be polite to the upstream.
const CONCURRENCY = 6;
const RETRIES = 3;

/// Base pause after a throttle, doubling per attempt; overridable for tests.
const THROTTLE_MS = Number(process.env.NYM_I18N_THROTTLE_MS || 6000);

/// Bounded by count and by query length, because the endpoint takes its input in the URL.
const BATCH_STRINGS = 20;
const BATCH_CHARS = 16000;

export const cachePath = (lang) => path.join(CACHE_DIR, `${lang}.json`);

export async function loadCache(lang) {
  try {
    return JSON.parse(await readFile(cachePath(lang), 'utf8'));
  } catch {
    return {};
  }
}

export async function saveCache(lang, map) {
  await mkdir(CACHE_DIR, { recursive: true });
  // Sorted keys so a re-run produces no spurious diff.
  const sorted = {};
  for (const key of Object.keys(map).sort()) sorted[key] = map[key];
  await writeFile(cachePath(lang), JSON.stringify(sorted, null, 2) + '\n');
}

/// Used when a batch comes back short, so one bad string costs only itself.
async function viaProxy(text, target, context) {
  const res = await fetch(`${PROXY}?action=translate`, {
    method: 'POST',
    headers: proxyHeaders(),
    body: JSON.stringify({ text, source: 'en', target, context, glossary: glossaryText(), tokens: 'keep' }),
  });
  if (!res.ok) throw new Error(`proxy ${res.status}`);
  const data = await res.json();
  if (data && data.error) throw new Error(data.error);
  return (data && data.translatedText) || '';
}

/// Returns translations positionally, `null` for a failure; a wrong-length response throws.
async function viaProxyBatch(texts, target, contexts) {
  const res = await fetch(`${PROXY}?action=translate`, {
    method: 'POST',
    headers: proxyHeaders(),
    body: JSON.stringify({ texts, source: 'en', target, contexts, glossary: glossaryText(), tokens: 'keep' }),
  });
  if (!res.ok) throw new Error(`proxy ${res.status}`);
  const data = await res.json();
  if (data && data.error) throw new Error(data.error);
  const out = data && Array.isArray(data.translations) ? data.translations : null;
  if (!out || out.length !== texts.length) {
    throw new Error('batch response did not line up with the request');
  }
  return out.map((v) => (typeof v === 'string' && v.trim() ? v : null));
}

let route = null;

function pickRoute() {
  if (!route) route = viaProxyBatch;
  return Promise.resolve(route);
}

/// Includes a 200 with an empty translation: the endpoint soft-throttles that way.
const isThrottled = (err) => /\b(429|403)\b|empty translation/.test(String(err && err.message));

/// The pause is shared so every worker backs off together.
let cooldownUntil = 0;
const cooldown = () => {
  const left = cooldownUntil - Date.now();
  return left > 0 ? new Promise((r) => setTimeout(r, left)) : Promise.resolve();
};

async function withRetries(attempt) {
  for (let i = 0; i < RETRIES; i++) {
    await cooldown();
    try {
      return await attempt();
    } catch (err) {
      if (i === RETRIES - 1) throw err;
      const wait = isThrottled(err) ? THROTTLE_MS * Math.pow(2, i) : 400 * Math.pow(2, i);
      if (isThrottled(err)) cooldownUntil = Math.max(cooldownUntil, Date.now() + wait);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw new Error('unreachable');
}

async function translateOne(text, target, context) {
  return withRetries(async () => {
    const out = await viaProxy(text, target, context);
    if (!out.trim()) throw new Error('empty translation');
    return out;
  });
}

function batches(texts) {
  const out = [];
  let current = [];
  let bytes = 0;
  for (const text of texts) {
    const cost = text.slice(0, 5000).length;
    if (current.length > 0 && (current.length >= BATCH_STRINGS || bytes + cost > BATCH_CHARS)) {
      out.push(current);
      current = [];
      bytes = 0;
    }
    current.push(text);
    bytes += cost;
  }
  if (current.length > 0) out.push(current);
  return out;
}

/// Set once the backend answers 400 to a batch; older deployments reject every batch.
let batchUnsupported = false;

/// A malformed batch is retried string by string, sequentially after any cooldown, so throttling does not multiply.
async function translateGroup(texts, target, reasons, contexts = []) {
  await pickRoute();
  const one = async (text, i) => {
    try { return await translateOne(text, target, contexts[i]); }
    catch (err) { reasons.set(text, err.message || String(err)); return null; }
  };
  if (texts.length === 1 || batchUnsupported) {
    const out = [];
    for (let i = 0; i < texts.length; i++) out.push(await one(texts[i], i));
    return out;
  }
  try {
    const out = await withRetries(() => viaProxyBatch(texts, target, contexts));
    // Retry only the holes, sequentially.
    for (let i = 0; i < out.length; i++) {
      if (out[i] === null) out[i] = await one(texts[i], i);
    }
    return out;
  } catch (err) {
    if (isThrottled(err)) cooldownUntil = Math.max(cooldownUntil, Date.now() + THROTTLE_MS);
    // A 400 means an older deployment without `texts[]`; say so once, loudly.
    if (/\b400\b/.test(err.message || '') && !batchUnsupported) {
      batchUnsupported = true;
      notice(`the backend rejected a batch (${err.message}) — it is probably an `
        + 'older deployment without the batch endpoint. Falling back to one '
        + 'request per string for the rest of this run.');
    }
    // Returning `null` for one string keeps the rest and names the one that failed.
    const out = [];
    for (let i = 0; i < texts.length; i++) out.push(await one(texts[i], i));
    return out;
  }
}

export const activeRoute = () => (route ? PROXY : 'unknown');

/// Drops entries whose English source is gone so the committed cache tracks the copy; a sentence's older pieces stay while it is live, since they render it until it is translated whole.
function prune(cache, sources) {
  const live = new Set(sources);
  for (const source of sources) if (isUnit(source)) for (const part of unitParts(source)) live.add(part);
  const out = {};
  for (const [key, value] of Object.entries(cache)) {
    if (live.has(key)) out[key] = value;
  }
  return out;
}

/// A sentence's markers go out as tags, which a model keeps far more reliably than bare paired tokens.
function asTags(masked, tokens) {
  const closeOf = new Map();
  tokens.forEach((t, i) => {
    const m = /^\{\/(\d+)\}$/.exec(t);
    if (m) closeOf.set(m[1], i);
  });
  const tags = new Map();
  let text = masked;
  tokens.forEach((t, i) => {
    const m = /^\{(\d+)\}$/.exec(t);
    if (!m) return;
    const close = closeOf.get(m[1]);
    if (close === undefined) {
      text = text.replace(TOKEN(i), `<t${i}/>`);
      tags.set(`self:${i}`, i);
    } else {
      text = text.replace(TOKEN(i), `<t${i}>`).replace(TOKEN(close), `</t${i}>`);
      tags.set(`open:${i}`, i);
      tags.set(`close:${i}`, close);
    }
  });
  return { text, tags };
}

/// Back to tokens; a tag the source never had is left in place and rejected.
function fromTags(translated, tags) {
  const swap = (kind) => (whole, n) => (tags.has(`${kind}:${n}`) ? TOKEN(tags.get(`${kind}:${n}`)) : whole);
  const out = String(translated)
    .replace(/<\s*t(\d+)\s*\/\s*>/g, swap('self'))
    .replace(/<\s*\/\s*t(\d+)\s*>/g, swap('close'))
    .replace(/<\s*t(\d+)\s*>/g, swap('open'));
  return /<\s*\/?\s*t\d+\s*\/?\s*>/.test(out) ? null : out;
}

export function prepare(source, contexts = new Map(), { retry = false } = {}) {
  const { masked, tokens } = protect(source);
  const unit = isUnit(source);
  const { text, tags } = unit ? asTags(masked, tokens) : { text: masked, tags: new Map() };
  const tagged = new Set(tags.values());
  const keep = tokens.map((t, i) => (tagged.has(i) ? null : `\u27e6${i}\u27e7 = ${t}`)).filter(Boolean).join(', ');
  let context = contextFor(contexts, source) + (keep ? `; keep tokens exactly: ${keep}` : '');
  if (retry) {
    const count = (text.match(/<\/?t\d+\/?>/g) || []).length + (text.match(/\u27e6\d+\u27e7/g) || []).length;
    context += `; check the answer before replying: it must contain all ${count} tags and tokens, each once`;
  }
  return { source, masked: text, tokens, tags, context };
}

export function accept(source, prepared, translated) {
  if (typeof translated !== 'string') return { error: null };
  const untagged = prepared.tags && prepared.tags.size ? fromTags(translated, prepared.tags) : translated;
  if (untagged === null) return { error: 'rejected: tags lost' };
  const restored = restore(untagged, prepared.tokens);
  if (restored === null) return { error: 'rejected: protected tokens lost' };
  const problems = validateEntry(source, restored);
  return problems.length ? { error: `rejected: ${problems.join(', ')}` } : { value: restored };
}

export async function translateMissing(lang, sources, { onProgress, contexts = new Map(), redo = null } = {}) {
  const cache = await loadCache(lang);
  const missing = sources.filter((s) => typeof cache[s] !== 'string' || (redo && redo(s)));
  if (missing.length === 0) {
    // Still prune: copy may have been removed since the last run.
    const kept = prune(cache, sources);
    if (Object.keys(kept).length !== Object.keys(cache).length) await saveCache(lang, kept);
    return { cache: kept, translated: 0 };
  }

  // Decide the route first; the queue's shape depends on which one answers.
  await pickRoute();
  const queue = batches(missing);

  let index = 0;
  let done = 0;
  const failures = [];
  const reasons = new Map();

  const worker = async () => {
    while (index < queue.length) {
      const group = queue[index++];
      try {
        const prepared = group.map((source) => prepare(source, contexts));
        const translated = await translateGroup(prepared.map((p) => p.masked), lang, reasons, prepared.map((p) => p.context));
        group.forEach((source, i) => {
          const { value, error } = accept(source, prepared[i], translated[i]);
          if (value !== undefined) cache[source] = value;
          else failures.push({ source, error: error || reasons.get(prepared[i].masked) || 'no translation returned' });
        });
      } catch (err) {
        for (const source of group) failures.push({ source, error: String(err.message || err) });
      }
      done += group.length;
      onProgress?.(done, missing.length);
    }
  };

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

  // A sentence that came back broken gets one more try, worded differently so a cached answer is not replayed.
  const again = failures.filter((f) => isUnit(f.source));
  if (again.length > 0) {
    const kept = failures.filter((f) => !isUnit(f.source));
    failures.length = 0;
    failures.push(...kept);
    for (const group of batches(again.map((f) => f.source))) {
      const prepared = group.map((source) => prepare(source, contexts, { retry: true }));
      let translated;
      try {
        translated = await translateGroup(prepared.map((p) => p.masked), lang, reasons, prepared.map((p) => p.context));
      } catch (err) {
        translated = group.map(() => null);
      }
      group.forEach((source, i) => {
        const { value, error } = accept(source, prepared[i], translated[i]);
        if (value !== undefined) cache[source] = value;
        else failures.push({ source, error: error || reasons.get(prepared[i].masked) || 'no translation returned' });
      });
    }
  }

  // Progress is saved even on failure; build.mjs withholds any language whose cache is incomplete.
  await saveCache(lang, prune(cache, sources));

  // A sentence whose older pieces are all translated still renders from them, so it is reported, not fatal.
  const fallback = (f) => isUnit(f.source) && unitParts(f.source).every((p) => typeof cache[p] === 'string');
  const soft = failures.filter(fallback);
  const hard = failures.filter((f) => !fallback(f));

  if (hard.length > 0) {
    const sample = hard.slice(0, 3).map((f) => `${JSON.stringify(f.source.slice(0, 40))}: ${f.error}`);
    throw new Error(
      `${lang}: ${hard.length}/${missing.length} strings failed to translate`
      + ` (${missing.length - failures.length} kept; re-run to finish)\n  ${sample.join('\n  ')}`);
  }

  return { cache, translated: missing.length - soft.length, pieced: soft.length };
}
