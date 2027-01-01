// Privacy proxy: media, translation, unfurl, Blossom and JSON fetches go out from Cloudflare, not the user's IP.

import { validateZapReceipt, nwcInvoicePaid, cacheRateTakeAll } from './_shared.js';
import { clientOriginAllowed } from './_client.js';
import { translateText, translateUiText, MAX_CHARS, PUBLIC_CACHE_TTL } from './_translate.js';
import { handleShareBlob, handleShareDelete, handleSharePut } from './_share.js';
import { mcpHostBlocked, mcpIpv6Blocked } from './_mcp.js';
import { botLogLine, noteError } from './_errors.js';

const BROWSER_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const ALLOWED_MEDIA_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml',
  'video/mp4', 'video/webm', 'video/ogg', 'video/quicktime',
  'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/webm',
]);

// Custom emoji images are effectively immutable, so cache them for 30 days.
const EMOJI_CACHE_TTL = 2592000;

const CONTENT_ADDRESSED = /\/[0-9a-f]{64}(?:\.[a-z0-9]{1,8})?$/i;
const CONTENT_ADDRESSED_CACHE_TTL = 2592000;

const MAX_UNFURL_SIZE = 512 * 1024;

const MAX_JSON_SIZE = 512 * 1024;

// Caps bandwidth/memory amplification.
const MAX_MEDIA_SIZE = 100 * 1024 * 1024;

// The two geo-relay directories bitchat's own clients read.
const GEO_RELAYS_URL = 'https://raw.githubusercontent.com/permissionlesstech/georelays/refs/heads/main/nostr_relays.csv';
const GEO_RELAYS_VETTED_URL = 'https://raw.githubusercontent.com/permissionlesstech/bitchat/refs/heads/main/relays/online_relays_gps.csv';
const GEO_RELAYS_CACHE_TTL = 300;

const TRANSLATE_CACHE_TTL = 86400;

const TRANSLATE_IP_PER_MINUTE = 1200;
const TRANSLATE_IP_PER_HOUR = 20000;
const TRANSLATE_MINUTE_MS = 60000;
const TRANSLATE_HOUR_MS = 3600000;

function translateSecretMatches(expected, got, min) {
  if (typeof expected !== 'string') return false;
  expected = expected.trim();
  if (expected.length < min) return false;
  const given = typeof got === 'string' ? got.trim() : '';
  if (given.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

async function translateRateOk(request, env, units) {
  if (translateSecretMatches(env && env.NYM_BUILD_TOKEN, request.headers.get('X-Nym-Build'), 16)) return true;
  if (translateSecretMatches(env && env.TRANSLATE_RATE_BYPASS, request.headers.get('X-Translate-Key'), 32)) return true;
  let ip = '';
  try { ip = request.headers.get('CF-Connecting-IP') || ''; } catch (_) { ip = ''; }
  if (!ip) return true;
  const n = Math.max(1, Math.floor(units) || 1);
  return (await cacheRateTakeAll([
    { bucket: 'translate-m', who: ip, units: n, limit: TRANSLATE_IP_PER_MINUTE, windowMs: TRANSLATE_MINUTE_MS },
    { bucket: 'translate-h', who: ip, units: n, limit: TRANSLATE_IP_PER_HOUR, windowMs: TRANSLATE_HOUR_MS },
  ])).ok;
}

function translateThrottled() {
  const res = jsonResponse({ error: 'Too many translation requests. Try again in a minute.' }, 429);
  res.headers.set('Retry-After', '60');
  return res;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization',
  'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length, Retry-After',
};


const PROXY_ACTIONS = new Set([
  'translate', 'unfurl', 'favicon', 'upload', 'mirror', 'share-put', 'share-blob',
  'delete', 'geo-relays', 'geocode', 'giphy', 'json', 'zap-verify'
]);

function errorRef() {
  const b = new Uint8Array(3);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export async function onRequest(context) {
  const { request } = context;

  const reqUrl = new URL(request.url);
  const reqAction = reqUrl.searchParams.get('action');

  if (!clientOriginAllowed(request, context.env)) {
    return jsonResponse({ error: 'Origin not allowed' }, 403);
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = reqUrl;
  const action = reqAction;

  try {
    if (action === 'translate') {
      return await handleTranslate(request, context);
    } else if (action === 'unfurl') {
      return await handleUnfurl(url.searchParams.get('url'), context);
    } else if (action === 'favicon') {
      return await handleFavicon(url.searchParams.get('host'), context);
    } else if (action === 'upload') {
      return await handleBlossomUpload(request, url.searchParams.get('server'));
    } else if (action === 'mirror') {
      return await handleBlossomMirror(request, url.searchParams.get('server'));
    } else if (action === 'share-put') {
      return await handleSharePut(request, url.searchParams, CORS_HEADERS, context.env);
    } else if (action === 'share-blob') {
      return await handleShareBlob(request, url.searchParams, CORS_HEADERS, context.env);
    } else if (action === 'delete') {
      return await handleShareDelete(request, url.searchParams, CORS_HEADERS, context.env);
    } else if (action === 'geo-relays') {
      return await handleGeoRelays(context);
    } else if (action === 'geocode') {
      return await handleGeocode(url.searchParams, context);
    } else if (action === 'giphy') {
      return await handleGiphy(url.searchParams, context);
    } else if (action === 'json') {
      return await handleJsonProxy(url.searchParams.get('url'), request);
    } else if (action === 'zap-verify') {
      return await handleZapVerify(request, context);
    } else {
      return await handleMediaProxy(url.searchParams.get('url'), request, url.searchParams.get('emoji') === '1');
    }
  } catch (err) {
    const ref = errorRef();
    console.error('[proxy] ' + (action || 'media') + ' failed ref ' + ref, err);
    const step = 'proxy-' + (PROXY_ACTIONS.has(action) ? action : 'media');
    noteError(context, { ref, step, detail: botLogLine(step, err) });
    return jsonResponse({ error: 'Internal error (ref ' + ref + ')' }, 500);
  }
}

const CACHE_HOST = 'https://nymchat-edge-cache.invalid';

async function readEdgeCache(path) {
  const cached = await caches.default.match(new Request(`${CACHE_HOST}${path}`, { method: 'GET' }));
  if (!cached) return null;
  const headers = new Headers(cached.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
  headers.set('X-Edge-Cache', 'HIT');
  return new Response(cached.body, { status: cached.status, headers });
}

function writeEdgeCache(context, path, body, contentType, ttl, status) {
  const headers = new Headers(CORS_HEADERS);
  headers.set('Content-Type', contentType);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Cache-Control', `public, max-age=${ttl}, s-maxage=${ttl}`);
  headers.set('X-Edge-Cache', 'MISS');
  const resp = new Response(body, { status: status || 200, headers });
  const op = caches.default.put(new Request(`${CACHE_HOST}${path}`, { method: 'GET' }), resp.clone());
  if (context && context.waitUntil) context.waitUntil(op);
  return resp;
}

// Parsed server-side to JSON so the cached payload stays compact.
async function handleGeoRelays(context) {
  const cacheKey = new Request(GEO_RELAYS_URL + '#json', { method: 'GET' });
  const cache = caches.default;

  let cached = await cache.match(cacheKey);
  if (cached) {
    const headers = new Headers(cached.headers);
    for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
    headers.set('X-Edge-Cache', 'HIT');
    return new Response(cached.body, { status: cached.status, headers });
  }

  const headersFor = { 'User-Agent': BROWSER_USER_AGENT, 'Accept': 'text/csv, text/plain' };
  const [upstream, vetted] = await Promise.all([
    fetch(GEO_RELAYS_URL, { headers: headersFor }),
    // Best-effort: a failure here must not take down the primary list.
    fetch(GEO_RELAYS_VETTED_URL, { headers: headersFor }).catch(() => null),
  ]);
  if (!upstream.ok) {
    return jsonResponse({ error: `Upstream returned ${upstream.status}` }, 502);
  }

  const csv = await upstream.text();
  const relays = parseGeoRelaysCsv(csv);

  // `relays` keeps its upstream meaning for older clients; `vetted` is additive.
  let vettedRelays = [];
  if (vetted && vetted.ok) {
    try { vettedRelays = parseGeoRelaysCsv(await vetted.text()); } catch (_) { /* additive only */ }
  }

  const headers = new Headers(CORS_HEADERS);
  headers.set('Content-Type', 'application/json');
  headers.set('Cache-Control', `public, max-age=${GEO_RELAYS_CACHE_TTL}, s-maxage=${GEO_RELAYS_CACHE_TTL}`);
  headers.set('X-Edge-Cache', 'MISS');

  const resp = new Response(JSON.stringify({ relays, vetted: vettedRelays }), { status: 200, headers });
  if (context && context.waitUntil) {
    context.waitUntil(cache.put(cacheKey, resp.clone()));
  } else {
    await cache.put(cacheKey, resp.clone());
  }
  return resp;
}

function parseGeoRelaysCsv(csv) {
  const parsed = [];
  const lines = csv.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (i === 0 && line.toLowerCase().includes('relay url')) continue;
    const parts = line.split(',');
    if (parts.length < 3) continue;
    const host = parts[0].trim()
      .replace('https://', '').replace('http://', '')
      .replace('wss://', '').replace('ws://', '')
      .replace(/\/+$/, '');
    const lat = parseFloat(parts[1]);
    const lng = parseFloat(parts[2]);
    if (!host || isNaN(lat) || isNaN(lng)) continue;
    // Plausible hostnames only, so a CSV entry can't inject an attacker-chosen relay endpoint.
    if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) continue;
    parsed.push({ url: `wss://${host}`, lat, lng });
  }
  return parsed;
}

async function handleJsonProxy(targetUrl, request) {
  if (!targetUrl) {
    return jsonResponse({ error: 'Missing url parameter' }, 400);
  }

  try {
    new URL(targetUrl);
  } catch {
    return jsonResponse({ error: 'Invalid URL' }, 400);
  }

  if (isPrivateUrl(targetUrl)) {
    return jsonResponse({ error: 'Blocked: private/local addresses not allowed' }, 403);
  }

  const method = request.method === 'POST' ? 'POST' : 'GET';
  const upstreamHeaders = new Headers({
    'User-Agent': BROWSER_USER_AGENT,
    'Accept': 'application/json, text/plain, */*',
  });

  let body;
  if (method === 'POST') {
    const ct = request.headers.get('Content-Type');
    if (ct) upstreamHeaders.set('Content-Type', ct);
    body = await request.text();
  }

  let resp;
  try {
    resp = await ssrfSafeFetch(targetUrl, { method, headers: upstreamHeaders, body });
  } catch (err) {
    if (err.ssrfBlocked) return jsonResponse({ error: 'Blocked: private/local addresses not allowed' }, 403);
    throw err;
  }

  const ct = (resp.headers.get('content-type') || '').toLowerCase();
  const essence = ct.split(';')[0].trim();
  const plain = essence === 'text/plain';
  const allowed = plain || essence === '' || essence === 'application/json' || /^application\/[a-z0-9.+-]+\+json$/.test(essence);
  if (!allowed) {
    return jsonResponse({ error: 'Upstream content-type not allowed: ' + ct }, 415);
  }

  const text = await readBounded(resp, MAX_JSON_SIZE);
  if (text === null) {
    return jsonResponse({ error: 'Upstream response too large' }, 502);
  }

  const headers = new Headers(CORS_HEADERS);
  headers.set('Content-Type', plain ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "sandbox; default-src 'none'");
  headers.set('Content-Disposition', 'attachment');
  return new Response(text, { status: resp.status, headers });
}

async function handleZapVerify(request, context) {
  if (request.method !== 'POST') return jsonResponse({ error: 'POST required' }, 405);
  let body;
  try { body = await request.json(); } catch { return jsonResponse({ error: 'Invalid body' }, 400); }

  const pr = typeof body.pr === 'string' ? body.pr : '';
  const providerPubkey = typeof body.providerPubkey === 'string' ? body.providerPubkey.toLowerCase() : '';

  // NIP-57 receipt: pure crypto, no outbound request.
  if (body.receipt && pr && /^[0-9a-f]{64}$/.test(providerPubkey)) {
    try {
      if (!validateZapReceipt(body.receipt, { providerPubkey, pr })) return jsonResponse({ paid: true });
    } catch { /* fall through to the verify URL */ }
  }

  // LUD-21 verify URL, polled through the redirect-revalidating SSRF guard.
  const verifyUrl = typeof body.verifyUrl === 'string' ? body.verifyUrl : '';
  if (verifyUrl && /^https:\/\//i.test(verifyUrl) && !isPrivateUrl(verifyUrl)) {
    try {
      const resp = await ssrfSafeFetch(verifyUrl, { headers: { Accept: 'application/json' } });
      const text = await readBounded(resp, MAX_JSON_SIZE);
      if (text) {
        const data = JSON.parse(text);
        if (data && (data.settled || data.paid)) return jsonResponse({ paid: true });
      }
    } catch (err) {
      if (err && err.ssrfBlocked) return jsonResponse({ error: 'Blocked URL' }, 403);
    }
  }

  const nwcUri = context && context.env && context.env.BOT_NWC_URI;
  if (nwcUri && pr) {
    try {
      if (await nwcInvoicePaid(nwcUri, pr, 6000)) return jsonResponse({ paid: true });
    } catch { /* fall through to unpaid */ }
  }

  return jsonResponse({ paid: false });
}

const ALLOWED_BLOSSOM_HOSTS = new Set([
  'blossom.band',
  'blossom.primal.net',
  'blossom.yakihonne.com',
  'files.sovbit.host',
  'nostr.download',
]);
const DEFAULT_BLOSSOM_HOST = 'https://blossom.band';
const ALLOWED_UPLOAD_PREFIXES = ['image/', 'video/', 'audio/'];
const UPLOAD_OCTET_STREAM = 'application/octet-stream';

function resolveBlossomBase(serverParam) {
  if (!serverParam) return DEFAULT_BLOSSOM_HOST;
  try {
    const u = new URL(serverParam);
    // HTTPS only: the client's Nostr auth header is forwarded upstream.
    if (u.protocol !== 'https:') return null;
    if (!ALLOWED_BLOSSOM_HOSTS.has(u.hostname)) return null;
    return `https://${u.hostname}`;
  } catch {
    return null;
  }
}

async function handleBlossomUpload(request, serverParam) {
  if (request.method !== 'PUT' && request.method !== 'POST') {
    return jsonResponse({ error: 'PUT required' }, 405);
  }

  const base = resolveBlossomBase(serverParam);
  if (!base) {
    return jsonResponse({ error: 'Unknown Blossom server' }, 400);
  }

  const auth = request.headers.get('Authorization');
  if (!auth || !auth.startsWith('Nostr ')) {
    return jsonResponse({ error: 'Missing Nostr auth' }, 401);
  }

  const contentType = (request.headers.get('Content-Type') || UPLOAD_OCTET_STREAM).split(';')[0].trim().toLowerCase();
  const allowed = contentType === UPLOAD_OCTET_STREAM ||
    ALLOWED_UPLOAD_PREFIXES.some(p => contentType.startsWith(p));
  if (!allowed) {
    return jsonResponse({ error: 'Content type not allowed: ' + contentType }, 415);
  }

  const upstreamHeaders = new Headers({
    'Authorization': auth,
    'Content-Type': contentType,
    'User-Agent': BROWSER_USER_AGENT,
    'Accept': 'application/json',
  });
  const contentLength = request.headers.get('Content-Length');
  if (contentLength) upstreamHeaders.set('Content-Length', contentLength);

  const resp = await fetch(`${base}/upload`, {
    method: 'PUT',
    headers: upstreamHeaders,
    body: request.body,
  });

  const respHeaders = new Headers(CORS_HEADERS);
  const respCT = resp.headers.get('content-type');
  if (respCT) respHeaders.set('Content-Type', respCT);

  return new Response(resp.body, { status: resp.status, headers: respHeaders });
}

async function handleBlossomMirror(request, serverParam) {
  if (request.method !== 'PUT' && request.method !== 'POST') {
    return jsonResponse({ error: 'PUT required' }, 405);
  }

  const base = resolveBlossomBase(serverParam);
  if (!base) {
    return jsonResponse({ error: 'Unknown Blossom server' }, 400);
  }

  const auth = request.headers.get('Authorization');
  if (!auth || !auth.startsWith('Nostr ')) {
    return jsonResponse({ error: 'Missing Nostr auth' }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }
  if (!body || typeof body.url !== 'string' || !body.url) {
    return jsonResponse({ error: 'Missing source url' }, 400);
  }
  if (isPrivateUrl(body.url) || (hostNeedsDnsCheck(body.url) && await hostResolvesPrivate(new URL(body.url).hostname))) {
    return jsonResponse({ error: 'Blocked: private/local addresses not allowed' }, 403);
  }

  const resp = await fetch(`${base}/mirror`, {
    method: 'PUT',
    headers: {
      'Authorization': auth,
      'Content-Type': 'application/json',
      'User-Agent': BROWSER_USER_AGENT,
      'Accept': 'application/json',
    },
    body: JSON.stringify({ url: body.url }),
  });

  const respHeaders = new Headers(CORS_HEADERS);
  const respCT = resp.headers.get('content-type');
  if (respCT) respHeaders.set('Content-Type', respCT);
  return new Response(resp.body, { status: resp.status, headers: respHeaders });
}

async function handleMediaProxy(targetUrl, request, isEmoji = false) {
  if (!targetUrl) {
    return jsonResponse({ error: 'Missing url parameter' }, 400);
  }

  try {
    new URL(targetUrl);
  } catch {
    return jsonResponse({ error: 'Invalid URL' }, 400);
  }

  if (isPrivateUrl(targetUrl)) {
    return jsonResponse({ error: 'Blocked: private/local addresses not allowed' }, 403);
  }

  const upstreamHeaders = {
    'User-Agent': BROWSER_USER_AGENT,
    'Accept': 'image/*, video/*, audio/*',
  };
  const rangeHeader = request.headers.get('Range');
  if (rangeHeader) {
    upstreamHeaders['Range'] = rangeHeader;
  }

  // Range requests skip the edge cache; partial responses cache poorly.
  const fetchInit = {
    headers: upstreamHeaders,
  };
  if (!rangeHeader) {
    if (isEmoji) {
      // cacheTtlByStatus keeps failed fetches uncached so a missing emoji is retried.
      fetchInit.cf = {
        cacheEverything: true,
        cacheTtlByStatus: { '200-299': EMOJI_CACHE_TTL, '300-399': 0, '400-599': 0 },
      };
    } else {
      fetchInit.cf = { cacheTtl: 604800, cacheEverything: true };
    }
  }
  // Manual redirects so a public URL can't 30x into a private address after the isPrivateUrl check.
  let resp;
  try {
    resp = await ssrfSafeFetch(targetUrl, fetchInit);
  } catch (err) {
    if (err.ssrfBlocked) return jsonResponse({ error: 'Blocked: private/local addresses not allowed' }, 403);
    throw err;
  }

  if (!resp.ok && resp.status !== 206) {
    return jsonResponse({ error: `Upstream returned ${resp.status}` }, 502);
  }

  const contentType = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const contentRange = resp.headers.get('content-range');

  const declaredLen = parseInt(resp.headers.get('content-length') || '', 10);
  if (Number.isFinite(declaredLen) && declaredLen > MAX_MEDIA_SIZE) {
    return jsonResponse({ error: 'Upstream media too large' }, 413);
  }

  const isAllowed = ALLOWED_MEDIA_TYPES.has(contentType) ||
    contentType.startsWith('image/') ||
    contentType.startsWith('video/') ||
    contentType.startsWith('audio/') ||
    contentType === 'application/octet-stream';

  if (!isAllowed) {
    return jsonResponse({ error: 'Content type not allowed: ' + contentType }, 403);
  }

  const headers = new Headers(CORS_HEADERS);
  headers.set('Content-Type', resp.headers.get('content-type') || 'application/octet-stream');
  // Served from the app's own origin, so proxied bodies must never run as a document.
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  if (contentType === 'image/svg+xml') {
    // SVG can carry inline script; force download semantics on direct navigation.
    headers.set('Content-Disposition', 'inline; filename="image.svg"');
  }
  if (isEmoji) {
    headers.set('Cache-Control', `public, max-age=${EMOJI_CACHE_TTL}, s-maxage=${EMOJI_CACHE_TTL}, immutable`);
  } else if (CONTENT_ADDRESSED.test(new URL(targetUrl).pathname)) {
    headers.set('Cache-Control', `public, max-age=${CONTENT_ADDRESSED_CACHE_TTL}, s-maxage=${CONTENT_ADDRESSED_CACHE_TTL}, immutable`);
  } else {
    headers.set('Cache-Control', 'public, max-age=86400, s-maxage=604800');
  }
  headers.set('Accept-Ranges', 'bytes');

  if (resp.headers.has('content-length')) {
    headers.set('Content-Length', resp.headers.get('content-length'));
  }

  if (resp.status === 206) {
    if (contentRange) {
      headers.set('Content-Range', contentRange);
    }
    return new Response(resp.body, { status: 206, headers });
  }

  return new Response(resp.body, { status: 200, headers });
}

// The endpoint rate-limits by caller IP (shared across a colo), hence the retry, edge cache and logged reasons.
async function handleTranslate(request, context) {
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'POST required' }, 405);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const { text, texts, source, target, contexts, glossary } = body;
  if (!target) {
    return jsonResponse({ error: 'Missing target language' }, 400);
  }
  // Batches save network round trips for the build-time interface sync; each string is still its own call.
  if (Array.isArray(texts)) {
    return await handleTranslateBatch(texts, source || 'auto', target, context, request, { contexts, glossary });
  }
  if (!text) {
    return jsonResponse({ error: 'Missing text or target language' }, 400);
  }

  const q = String(text).slice(0, MAX_CHARS);
  const sl = source || 'auto';

  // Hashed key so the path stays short and can't be steered by the text.
  const cachePath = `/translate?k=${await sha256Hex(`${sl}\u0000${target}\u0000${q}`)}`;
  const cached = await readEdgeCache(cachePath);
  if (cached) return cached;
  if (!(await translateRateOk(request, context.env, 1))) return translateThrottled();

  let result;
  try {
    result = await translateText(context.env && context.env.AI, {
      text: q, source: sl, target,
    }, { gateway: context.env && context.env.AI_GATEWAY_NAME });
  } catch (err) {
    // Details go to the log only; user-facing text never names the infrastructure vendor.
    console.error(`[translate] failed (tl=${target}, len=${q.length}): ${err.message}`);
    return jsonResponse({ error: 'Translation is unavailable for this language right now', target }, 502);
  }

  return writeEdgeCache(
    context,
    cachePath,
    JSON.stringify({
      translatedText: result.translatedText,
      detectedLanguage: result.detectedLanguage || sl,
      engine: result.engine,
    }),
    'application/json',
    TRANSLATE_CACHE_TTL,
  );
}

// Bounded and run a few at a time; a null result marks one failed string rather than failing the batch.
const TRANSLATE_BATCH_MAX = 25;
const TRANSLATE_BATCH_BYTES = 20000;
const TRANSLATE_BATCH_CONCURRENCY = 4;

async function handleTranslateBatch(texts, source, target, context, request, ui = {}) {
  if (texts.length === 0) return jsonResponse({ translations: [] });
  if (texts.length > TRANSLATE_BATCH_MAX) {
    return jsonResponse({ error: `Too many strings (max ${TRANSLATE_BATCH_MAX})` }, 400);
  }
  const items = texts.map((t) => String(t == null ? '' : t).slice(0, MAX_CHARS));
  const total = items.reduce((n, t) => n + t.length, 0);
  if (total > TRANSLATE_BATCH_BYTES) {
    return jsonResponse({ error: `Batch too large (max ${TRANSLATE_BATCH_BYTES} chars)` }, 400);
  }
  const work = items.filter((t) => t.trim()).length;
  if (work && !(await translateRateOk(request, context.env, work))) return translateThrottled();

  const ai = context.env && context.env.AI;
  const gatewayOpts = {
    gateway: context.env && context.env.AI_GATEWAY_NAME,
    cacheTtl: translateSecretMatches(context.env && context.env.NYM_BUILD_TOKEN, request.headers.get('X-Nym-Build'), 16) ? PUBLIC_CACHE_TTL : 0,
  };
  const out = new Array(items.length).fill(null);
  const failures = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const q = items[i];
      if (!q.trim()) continue;
      try {
        const r = Array.isArray(ui.contexts)
          ? await translateUiText(ai, { text: q, target, context: ui.contexts[i], glossary: ui.glossary }, gatewayOpts)
          : await translateText(ai, { text: q, source, target }, gatewayOpts);
        out[i] = r.translatedText;
      } catch (err) {
        failures.push(`[${i}] ${err.message}`);
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(TRANSLATE_BATCH_CONCURRENCY, items.length) }, worker),
  );

  if (failures.length) {
    console.error(`[translate] batch tl=${target}: ${failures.length}/${items.length} failed: ${failures.slice(0, 3).join('; ')}`);
  }
  // Not edge-cached: a batch key would never be hit twice.
  return jsonResponse({ translations: out, failed: failures.length });
}

async function sha256Hex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function handleUnfurl(targetUrl, context) {
  if (!targetUrl) {
    return jsonResponse({ error: 'Missing url parameter' }, 400);
  }

  try {
    new URL(targetUrl);
  } catch {
    return jsonResponse({ error: 'Invalid URL' }, 400);
  }

  if (isPrivateUrl(targetUrl)) {
    return jsonResponse({ error: 'Blocked: private/local addresses not allowed' }, 403);
  }

  const cachePath = `/unfurl?url=${encodeURIComponent(targetUrl)}`;
  const cached = await readEdgeCache(cachePath);
  if (cached) return cached;

  let resp;
  try {
    resp = await ssrfSafeFetch(targetUrl, {
      headers: {
        'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
        'Accept': 'text/html,application/xhtml+xml',
      },
    });
  } catch (err) {
    if (err.ssrfBlocked) return jsonResponse({ error: 'Blocked: private/local addresses not allowed' }, 403);
    throw err;
  }

  if (!resp.ok) {
    return jsonResponse({ error: `Upstream returned ${resp.status}` }, 502);
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html')) {
    return jsonResponse({ error: 'Not an HTML page' }, 422);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let html = '';
  let bytesRead = 0;

  while (bytesRead < MAX_UNFURL_SIZE) {
    const { done, value } = await reader.read();
    if (done) break;
    bytesRead += value.length;
    html += decoder.decode(value, { stream: true });
    if (html.includes('</head>')) break;
  }
  reader.cancel();

  const meta = extractOpenGraph(html, targetUrl);
  return writeEdgeCache(context, cachePath, JSON.stringify(meta), 'application/json', 3600);
}

const FAVICON_MAX_BYTES = 512 * 1024;
const FAVICON_CACHE_TTL = 7 * 86400;
const FAVICON_MISS_TTL = 3600;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function bytesStartWith(bytes, magic) {
  if (bytes.length < magic.length) return false;
  for (let i = 0; i < magic.length; i++) if (bytes[i] !== magic[i]) return false;
  return true;
}

function faviconLinks(html, pageUrl) {
  const out = [];
  const linkRe = /<link\b[^>]*>/gi;
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    const tag = m[0];
    const attr = (name) => {
      const a = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
      return a ? (a[1] ?? a[2] ?? a[3] ?? '') : '';
    };
    const rel = attr('rel').toLowerCase();
    if (!/\bicon\b|apple-touch-icon/.test(rel)) continue;
    const href = attr('href');
    if (!href) continue;
    let abs;
    try { abs = new URL(href, pageUrl).toString(); } catch { continue; }
    if (!/^https?:/i.test(abs)) continue;
    const type = attr('type').toLowerCase();
    if (type === 'image/svg+xml' || /\.svg(?:[?#]|$)/i.test(abs)) continue;
    const sizes = attr('sizes').toLowerCase();
    const dims = /(\d+)x(\d+)/.exec(sizes);
    let size = dims ? parseInt(dims[1], 10) : (sizes === 'any' ? 256 : 0);
    if (!size && /apple-touch-icon/.test(rel)) size = 180;
    const png = type === 'image/png' || /\.png(?:[?#]|$)/i.test(abs) || /apple-touch-icon/.test(rel);
    out.push({ url: abs, size, png });
  }
  return out;
}

function icoPngFrame(bytes) {
  if (bytes.length < 6 || bytes[0] !== 0 || bytes[1] !== 0 || bytes[2] !== 1 || bytes[3] !== 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(4, true);
  let best = null;
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    if (at + 16 > bytes.length) break;
    const width = bytes[at] || 256;
    const size = view.getUint32(at + 8, true);
    const offset = view.getUint32(at + 12, true);
    if (offset + size > bytes.length || size < 16) continue;
    const frame = bytes.subarray(offset, offset + size);
    if (!bytesStartWith(frame, PNG_MAGIC)) continue;
    if (!best || (best.width < 32 && width > best.width) || (width >= 32 && width < best.width) || (best.width < 32 && width >= 32)) {
      best = { width, frame };
    }
  }
  return best ? best.frame : null;
}

function faviconType(bytes) {
  if (bytesStartWith(bytes, PNG_MAGIC)) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif';
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return '';
}

async function fetchIconBytes(url) {
  let resp;
  try {
    resp = await ssrfSafeFetch(url, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, 'Accept': 'image/png,image/*;q=0.8,*/*;q=0.5' },
      cf: { cacheTtl: FAVICON_CACHE_TTL, cacheEverything: true },
    });
  } catch {
    return null;
  }
  if (!resp.ok) return null;
  const cl = parseInt(resp.headers.get('content-length') || '', 10);
  if (Number.isFinite(cl) && cl > FAVICON_MAX_BYTES) return null;
  const buf = await readBytesCapped(resp, FAVICON_MAX_BYTES);
  if (!buf || !buf.length) return null;
  return buf;
}

async function readBytesCapped(resp, max) {
  if (!resp.body || typeof resp.body.getReader !== 'function') {
    const all = new Uint8Array(await resp.arrayBuffer());
    return all.length > max ? null : all;
  }
  const reader = resp.body.getReader();
  const parts = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.length;
    if (total > max) {
      try { await reader.cancel(); } catch { }
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

async function handleFavicon(hostParam, context) {
  const host = String(hostParam || '').trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(host)) {
    return jsonResponse({ error: 'Invalid host' }, 400);
  }
  const pageUrl = `https://${host}/`;
  if (isPrivateUrl(pageUrl)) {
    return jsonResponse({ error: 'Blocked: private/local addresses not allowed' }, 403);
  }
  const cachePath = `/favicon?host=${encodeURIComponent(host)}`;
  const cached = await readEdgeCache(cachePath);
  if (cached) return cached;

  const candidates = [];
  try {
    const page = await ssrfSafeFetch(pageUrl, {
      headers: { 'User-Agent': BROWSER_USER_AGENT, 'Accept': 'text/html,application/xhtml+xml' },
    });
    if (page.ok && (page.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
      const reader = page.body.getReader();
      const decoder = new TextDecoder();
      let html = '';
      let read = 0;
      while (read < MAX_UNFURL_SIZE) {
        const { done, value } = await reader.read();
        if (done) break;
        read += value.length;
        html += decoder.decode(value, { stream: true });
        if (html.includes('</head>')) break;
      }
      try { reader.cancel(); } catch {}
      const links = faviconLinks(html, page.url || pageUrl)
        .filter((l) => l.png)
        .sort((x, y) => {
          const xa = x.size >= 32 ? x.size : 1000 + (32 - x.size);
          const ya = y.size >= 32 ? y.size : 1000 + (32 - y.size);
          return xa - ya;
        });
      for (const l of links.slice(0, 3)) candidates.push(l.url);
    }
  } catch { /* the page is optional; favicon.ico is still tried */ }
  candidates.push(`https://${host}/favicon.ico`, `https://${host}/apple-touch-icon.png`);

  const seen = new Set();
  for (const url of candidates) {
    if (seen.has(url)) continue;
    seen.add(url);
    const bytes = await fetchIconBytes(url);
    if (!bytes) continue;
    let body = bytes;
    let type = faviconType(bytes);
    if (!type) {
      const frame = icoPngFrame(bytes);
      if (frame) { body = frame; type = 'image/png'; }
    }
    if (!type) continue;
    return writeEdgeCache(context, cachePath, body, type, FAVICON_CACHE_TTL);
  }
  return writeEdgeCache(context, cachePath, JSON.stringify({ error: 'No decodable icon' }), 'application/json', FAVICON_MISS_TTL, 404);
}

// Always requested in English so address fields stay consistent.
async function handleGeocode(searchParams, context) {
  const lat = parseFloat(searchParams.get('lat'));
  const lng = parseFloat(searchParams.get('lng'));
  const zoomRaw = parseInt(searchParams.get('zoom') || '10', 10);
  const zoom = Number.isFinite(zoomRaw) ? Math.min(18, Math.max(0, zoomRaw)) : 10;
  const langRaw = (searchParams.get('lang') || 'en').toLowerCase();
  const lang = /^[a-z]{2}(-[a-z]{2})?$/.test(langRaw) ? langRaw : 'en';
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return jsonResponse({ error: 'Invalid lat/lng' }, 400);
  }

  const latKey = lat.toFixed(4);
  const lngKey = lng.toFixed(4);
  const cachePath = `/geocode?lat=${latKey}&lng=${lngKey}&zoom=${zoom}&lang=${lang}`;
  const cached = await readEdgeCache(cachePath);
  if (cached) return cached;

  const upstreamUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latKey}&lon=${lngKey}&zoom=${zoom}&accept-language=${lang}`;
  const upstream = await fetch(upstreamUrl, {
    headers: {
      'User-Agent': 'NymchatProxy/1.0',
      'Accept': 'application/json',
      'Accept-Language': lang,
    },
  });
  if (!upstream.ok) {
    return jsonResponse({ error: `Upstream returned ${upstream.status}` }, 502);
  }
  const text = await upstream.text();
  return writeEdgeCache(context, cachePath, text, 'application/json', 86400);
}

async function handleGiphy(searchParams, context) {
  const apiKey = searchParams.get('api_key');
  const q = searchParams.get('q') || '';
  const trending = searchParams.get('trending') === '1';
  if (!apiKey) {
    return jsonResponse({ error: 'Missing api_key' }, 400);
  }

  const cachePath = trending
    ? '/giphy?trending=1'
    : `/giphy?q=${encodeURIComponent(q.toLowerCase().trim())}`;
  const cached = await readEdgeCache(cachePath);
  if (cached) return cached;

  const upstreamUrl = trending
    ? `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(apiKey)}&limit=20&rating=g`
    : `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(q)}&limit=20&rating=g`;

  const upstream = await fetch(upstreamUrl, {
    headers: { 'User-Agent': BROWSER_USER_AGENT, 'Accept': 'application/json' },
  });
  if (!upstream.ok) {
    return jsonResponse({ error: `Upstream returned ${upstream.status}` }, 502);
  }
  const text = await upstream.text();
  return writeEdgeCache(context, cachePath, text, 'application/json', 60);
}

function extractOpenGraph(html, pageUrl) {
  const metas = metaTags(html);
  const get = (property) => metas.get('og:' + property) || metas.get('twitter:' + property) || null;

  const title = get('title')
    || (html.match(/<title[^>]*>([^<]+)<\/title>/i) || [])[1]
    || '';

  const description = get('description')
    || metas.get('description')
    || '';

  const image = get('image') || '';
  const siteName = get('site_name') || '';
  const type = get('type') || '';

  // Page-controlled, so re-checked: only http(s) survives, never javascript:/data:.
  const resolvedImage = resolveHttpUrl(decodeEntities(image).trim(), pageUrl);

  const faviconMatch = html.match(/<link[^>]+rel=["'](?:icon|shortcut icon)["'][^>]+href=["']([^"']+)["']/i)
    || html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'](?:icon|shortcut icon)["']/i);
  const favicon = faviconMatch ? resolveHttpUrl(decodeEntities(faviconMatch[1]).trim(), pageUrl) : '';

  return {
    url: pageUrl,
    title: plainText(title, 300),
    description: plainText(description, 500),
    image: resolvedImage,
    siteName: plainText(siteName, 200),
    type,
    favicon,
  };
}

// Keep a page-supplied URL only if it resolves to http(s).
function resolveHttpUrl(raw, pageUrl) {
  if (!raw) return '';
  try {
    const u = new URL(raw, pageUrl);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : '';
  } catch { return ''; }
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026',
  lsquo: '\u2018', rsquo: '\u2019', sbquo: '\u201a', ldquo: '\u201c', rdquo: '\u201d', bdquo: '\u201e', laquo: '\u00ab', raquo: '\u00bb',
  lsaquo: '\u2039', rsaquo: '\u203a', bull: '\u2022', middot: '\u00b7', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', deg: '\u00b0',
  euro: '\u20ac', pound: '\u00a3', yen: '\u00a5', cent: '\u00a2', sect: '\u00a7', times: '\u00d7', iexcl: '\u00a1', iquest: '\u00bf',
  auml: '\u00e4', ouml: '\u00f6', uuml: '\u00fc', Auml: '\u00c4', Ouml: '\u00d6', Uuml: '\u00dc', szlig: '\u00df',
  agrave: '\u00e0', aacute: '\u00e1', acirc: '\u00e2', atilde: '\u00e3', aring: '\u00e5', aelig: '\u00e6', ccedil: '\u00e7',
  egrave: '\u00e8', eacute: '\u00e9', ecirc: '\u00ea', euml: '\u00eb', igrave: '\u00ec', iacute: '\u00ed', icirc: '\u00ee', iuml: '\u00ef',
  ntilde: '\u00f1', ograve: '\u00f2', oacute: '\u00f3', ocirc: '\u00f4', otilde: '\u00f5', oslash: '\u00f8', ugrave: '\u00f9',
  uacute: '\u00fa', ucirc: '\u00fb', yacute: '\u00fd', Eacute: '\u00c9', Agrave: '\u00c0', Ccedil: '\u00c7', Ntilde: '\u00d1', Oslash: '\u00d8', Aring: '\u00c5'
};

function decodeEntities(str) {
  return String(str || '').replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z]{2,10}));/g, (all, dec, hex, name) => {
    if (name) return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : all;
    const code = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    if (!(code > 31) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return code === 9 || code === 10 || code === 13 ? ' ' : '';
    return String.fromCodePoint(code);
  });
}

function plainText(str, max) {
  return decodeEntities(str).replace(/\s+/g, ' ').trim().slice(0, max);
}

function metaTags(html) {
  const out = new Map();
  for (const tag of html.match(/<meta\s(?:"[^"]*"|'[^']*'|[^>"'])*>/gi) || []) {
    const attrs = {};
    for (const a of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      const key = a[1].toLowerCase();
      if (attrs[key] === undefined) attrs[key] = a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4];
    }
    const name = String(attrs.property || attrs.name || '').trim().toLowerCase();
    if (name && attrs.content && attrs.content.trim() && !out.has(name)) out.set(name, attrs.content);
  }
  return out;
}

// Parses IPv4 literals in dotted/decimal/octal/hex form (inet_aton semantics, as fetch accepts) to an int.
function ipv4ToInt(host) {
  const parts = host.split('.');
  if (parts.length === 0 || parts.length > 4) return null;
  const nums = [];
  for (const p of parts) {
    if (p === '') return null;
    let n;
    if (/^0x[0-9a-f]+$/i.test(p)) n = parseInt(p, 16);
    else if (/^0[0-7]+$/.test(p)) n = parseInt(p, 8);
    else if (/^[0-9]+$/.test(p)) n = parseInt(p, 10);
    else return null; // not a pure-numeric component => not an IPv4 literal
    if (!Number.isFinite(n) || n < 0) return null;
    nums.push(n);
  }
  // inet_aton: the final part absorbs the remaining bytes.
  const n = nums.length;
  if (nums.slice(0, n - 1).some(x => x > 255)) return null;
  const last = nums[n - 1];
  const maxLast = Math.pow(256, 4 - (n - 1));
  if (last >= maxLast) return null;
  let value = last;
  for (let i = 0; i < n - 1; i++) value += nums[i] * Math.pow(256, 3 - i);
  return value >>> 0;
}

function ipv4IntIsPrivate(v) {
  const a = (v >>> 24) & 0xff, b = (v >>> 16) & 0xff;
  if (a === 0) return true;                       // 0.0.0.0/8
  if (a === 10) return true;                       // 10.0.0.0/8
  if (a === 127) return true;                      // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true;         // 169.254.0.0/16 link-local (cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true;         // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && ((v >>> 8) & 0xff) === 0) return true; // 192.0.0.0/24
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true;                       // 224.0.0.0/4 multicast + 240/4 reserved
  return false;
}

function ipv6IsPrivate(host) {
  let h = host.toLowerCase();
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1);
  const pct = h.indexOf('%');
  if (pct !== -1) h = h.slice(0, pct);
  if (h === '::1' || h === '::' || h === '0:0:0:0:0:0:0:1') return true;
  if (mcpIpv6Blocked(h) === true) return true;
  const mapped = h.match(/^::(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (mapped) {
    const v = ipv4ToInt(mapped[1]);
    if (v !== null && ipv4IntIsPrivate(v)) return true;
  }
  if (/^f[cd][0-9a-f]{2}:/.test(h)) return true; // fc00::/7 unique local
  if (/^fe[89ab][0-9a-f]:/.test(h)) return true; // fe80::/10 link-local
  return false;
}

const PROXY_OWN_DOMAINS = ['nymbot.ai', 'nymbot.pages.dev', 'nymchat.app', 'nymchat.pages.dev'];
const PROXY_ALLOWED_PORTS = new Set(['', '80', '443', '8443']);

function isOwnProxyDomain(host) {
  for (const d of PROXY_OWN_DOMAINS) {
    if (host === d || host.endsWith('.' + d)) return true;
  }
  return false;
}

function isPrivateUrl(urlStr) {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true;
    // Reject embedded credentials (userinfo@host smuggling).
    if (parsed.username || parsed.password) return true;
    if (!PROXY_ALLOWED_PORTS.has(String(parsed.port || ''))) return true;
    let host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (!host) return true;
    if (isOwnProxyDomain(host)) return true;
    const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
    if (mcpHostBlocked(bare) !== '') return true;
    if (host.includes(':')) return ipv6IsPrivate(parsed.hostname.toLowerCase());
    const v = ipv4ToInt(host);
    if (v !== null) return ipv4IntIsPrivate(v);
    return false;
  } catch {
    return true;
  }
}

const DOH_URL = 'https://cloudflare-dns.com/dns-query';
const DNS_CACHE_TTL = 300000;
const dnsPrivateCache = new Map(); // host -> { isPrivate, exp }

async function hostResolvesPrivate(host) {
  const clean = String(host || '').toLowerCase().replace(/\.+$/, '');
  const now = Date.now();
  const cached = dnsPrivateCache.get(clean);
  if (cached && cached.exp > now) return cached.isPrivate;
  let isPrivate = false;
  let resolvedCount = 0;
  try {
    const answers = await Promise.all(['A', 'AAAA'].map(async (type) => {
      const resp = await fetch(`${DOH_URL}?name=${encodeURIComponent(clean)}&type=${type}`, {
        headers: { Accept: 'application/dns-json' },
        cf: { cacheTtl: 300 },
      });
      if (!resp.ok) throw new Error('DoH ' + resp.status);
      const data = await resp.json();
      return Array.isArray(data.Answer) ? data.Answer : [];
    }));
    for (const ans of [...answers[0], ...answers[1]]) {
      if (!ans || typeof ans.data !== 'string') continue;
      const record = ans.data.trim();
      if (ans.type === 1) {
        resolvedCount++;
        const v = ipv4ToInt(record);
        if (v === null || ipv4IntIsPrivate(v) || mcpHostBlocked(record) !== '') isPrivate = true;
      } else if (ans.type === 28) {
        resolvedCount++;
        if (ipv6IsPrivate(record) || mcpHostBlocked(record) !== '') isPrivate = true;
      }
    }
  } catch {
    // Fail closed on DoH errors without caching transient failures.
    return true;
  }
  if (resolvedCount === 0) return true;
  dnsPrivateCache.set(clean, { isPrivate, exp: now + DNS_CACHE_TTL });
  if (dnsPrivateCache.size > 5000) {
    for (const [k, v] of dnsPrivateCache) {
      if (v.exp <= now) dnsPrivateCache.delete(k);
    }
  }
  return isPrivate;
}

function hostNeedsDnsCheck(urlStr) {
  try {
    const host = new URL(urlStr).hostname.toLowerCase().replace(/\.$/, '');
    if (!host || host.includes(':')) return false; // IPv6 literal: string-checked
    return ipv4ToInt(host) === null; // IPv4 literal: string-checked
  } catch {
    return false;
  }
}

async function ssrfSafeFetch(targetUrl, init = {}, maxRedirects = 4) {
  let current = targetUrl;
  for (let i = 0; i <= maxRedirects; i++) {
    if (isPrivateUrl(current)) {
      const e = new Error('Blocked: private/local address in redirect chain');
      e.ssrfBlocked = true;
      throw e;
    }
    if (hostNeedsDnsCheck(current) && await hostResolvesPrivate(new URL(current).hostname)) {
      const e = new Error('Blocked: hostname resolves to a private/local address');
      e.ssrfBlocked = true;
      throw e;
    }
    const resp = await fetch(current, { ...init, redirect: 'manual' });
    const status = resp.status;
    if (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) {
      const loc = resp.headers.get('location');
      if (!loc) return resp;
      try {
        current = new URL(loc, current).toString();
      } catch {
        const e = new Error('Invalid redirect location');
        e.ssrfBlocked = true;
        throw e;
      }
      continue;
    }
    return resp;
  }
  const e = new Error('Too many redirects');
  e.ssrfBlocked = true;
  throw e;
}

// Aborts once maxBytes is exceeded instead of buffering the whole body.
async function readBounded(resp, maxBytes) {
  const cl = parseInt(resp.headers.get('content-length') || '', 10);
  if (Number.isFinite(cl) && cl > maxBytes) return null;
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let out = '';
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      try { reader.cancel(); } catch {}
      return null;
    }
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      ...CORS_HEADERS,
    },
  });
}
