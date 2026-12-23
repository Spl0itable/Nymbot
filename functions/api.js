// D1 storage over one WebSocket: ["AUTH", event] once, then ["REQ", id, action, payload] -> RES or ITEM...END.

import { routeStorageAction } from './api/storage.js';
import { handleBotPMAction, botReleaseStrandedTurn } from './api/bot.js';
import { verifyClientAuth, getPublicKey, AUTH_REPLAY_TTL_S } from './api/_shared.js';
import { isNymchatClient } from './api/_client.js';
import { ledgerCall } from './api/_ledger.js';
import { chanSocket } from './api/_chanserve.js';
import { agentReady, agentSend } from './api/_agentio.js';

function chanLegLog(action, e) {
  const kind = e && typeof e === 'object' ? String(e.name || 'Error').slice(0, 60) : typeof e;
  const said = String((e && e.message) || '').replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '…').replace(/[0-9a-f]{16,}/gi, '…').slice(0, 160);
  const at = String((e && e.stack) || '').split('\n').slice(1, 6).map((l) => l.trim().replace(/^at /, '').replace(/\(?(?:file|https?):\/\/[^)]*\/(functions\/[^)]*)\)?/, '($1)')).join(' < ');
  return 'bot channel leg error (' + String(action || '').slice(0, 30) + '): ' + kind + (said ? ': ' + said : '') + (at ? ' at ' + at.slice(0, 600) : '');
}

const BOT_ACTIONS = {
  'pm': 1, 'clear-history': 1, 'balance': 1,
  'create-invoice': 1, 'check-invoice': 1, 'claim-credits': 1, 'transfer-credits': 1,
  'voucher-keys': 1, 'voucher-issue': 1, 'notify-turn': 1,
  'pm-claim': 1, 'pm-cancel': 1, 'pm-steer': 1, 'pm-steer-status': 1, 'pm-runs': 1, 'pm-done-since': 1
};

export function wsAuthHostOk(auth, reqUrl) {
  const tags = auth && Array.isArray(auth.tags) ? auth.tags : [];
  const tag = tags.find((t) => Array.isArray(t) && t[0] === 'u');
  if (!tag) return false;
  try {
    return new URL(String(tag[1])).host === new URL(reqUrl).host;
  } catch {
    return false;
  }
}

export async function wsAuthFresh(env, auth) {
  try {
    const rp = await ledgerCall(env, { op: 'replay', id: auth && auth.id, ttl: AUTH_REPLAY_TTL_S });
    if (rp && rp._noLedger) return true;
    return !!(rp && rp.fresh);
  } catch {
    return false;
  }
}

async function forwardResponse(id, resp, send) {
  const status = resp.status || 200;
  const ct = resp.headers.get('Content-Type') || '';
  if (ct.indexOf('application/x-ndjson') >= 0 && resp.body) {
    const reader = resp.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (line) { try { send(['ITEM', id, JSON.parse(line)]); } catch {} }
      }
    }
    if (buf.trim()) { try { send(['ITEM', id, JSON.parse(buf)]); } catch {} }
    const hdrs = {};
    resp.headers.forEach((v, k) => { hdrs[k.toLowerCase()] = v; });
    send(['END', id, status, hdrs]);
    return;
  }
  let data = {};
  try { data = await resp.json(); } catch { data = {}; }
  send(['RES', id, status, data]);
}

const SOCKET_BUSY_MAX_MS = 900000;

const AGENT_START_WAIT_MS = 170000;

export function agentStarter(env, reqUrl, headers) {
  if (!agentReady(env)) return null;
  return (job) => agentSend(env, job, reqUrl, headers, AGENT_START_WAIT_MS);
}

const SOCKET_BUSY_CHECK_MS = 5000;

export async function onRequest(context) {
  const { request, env } = context;

  const upgrade = request.headers.get('Upgrade');
  if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
    return new Response('Expected WebSocket upgrade', { status: 426 });
  }
  if (!isNymchatClient(request, env)) {
    return new Response('Forbidden', { status: 403 });
  }

  const { 0: client, 1: server } = new WebSocketPair();
  server.accept();

  const reqUrl = request.url;
  const born = Date.now();
  let working = 0;
  let authedPubkey = null;

  const send = (arr) => {
    try { if (server.readyState === 1) server.send(JSON.stringify(arr)); } catch {}
  };

  const waitUntil = context.waitUntil
    ? context.waitUntil.bind(context)
    : (p) => { try { if (p && p.catch) p.catch(() => {}); } catch {} };

  const botPrivkey = env.BOT_PRIVKEY || null;
  let botPub = null;
  if (botPrivkey) { try { botPub = getPublicKey(botPrivkey); } catch (_) { botPub = null; } }
  const chan = chanSocket({
    env,
    url: reqUrl.replace(/^http/, 'ws'),
    send,
    waitUntil,
    botSk: botPub ? botPrivkey : null,
    authFresh: (auth) => wsAuthFresh(env, auth),
    ledger: (a) => ledgerCall(env, a),
    agent: agentStarter(env, reqUrl, request.headers),
    call: async (hooks, body) => {
      const ctx = {
        env,
        request: { url: reqUrl, headers: request.headers },
        waitUntil,
        _wsAuthedPubkey: hooks.user,
        _chan: hooks
      };
      try {
        return await handleBotPMAction(ctx, body, botPrivkey, botPub);
      } catch (e) {
        console.error(chanLegLog(body && body.action, e));
        await botReleaseStrandedTurn(ctx);
        throw e;
      }
    }
  });

  server.addEventListener('message', async (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (!Array.isArray(msg)) return;
    const type = msg[0];

    if (chan.handles(type)) {
      await chan.handle(msg);
      return;
    }

    if (type === 'AUTH') {
      const auth = msg[1];
      if (!auth || typeof auth.pubkey !== 'string' ||
        !verifyClientAuth(auth, auth.pubkey, { action: 'api-ws' }) ||
        !wsAuthHostOk(auth, reqUrl) || !(await wsAuthFresh(env, auth))) {
        send(['AUTH_ERR', 'Authentication failed']);
        try { server.close(4001, 'auth'); } catch {}
        return;
      }
      authedPubkey = auth.pubkey.toLowerCase();
      send(['AUTH_OK']);
      return;
    }

    if (type === 'REQ') {
      const id = msg[1];
      const action = msg[2];
      const payload = (msg[3] && typeof msg[3] === 'object') ? msg[3] : {};
      const body = Object.assign({}, payload, { action });
      // Private actions always operate on the socket's authenticated pubkey.
      if (authedPubkey) body.pubkey = authedPubkey;

      const ctx = {
        env,
        request: { url: reqUrl, headers: request.headers },
        waitUntil,
        _wsAuthedPubkey: authedPubkey
      };

      let resp;
      working++;
      try {
        if (BOT_ACTIONS[action]) {
          const privkey = env.BOT_PRIVKEY;
          let botPubkey = null;
          if (privkey) { try { botPubkey = getPublicKey(privkey); } catch (_) { botPubkey = null; } }
          resp = await handleBotPMAction(ctx, body, privkey, botPubkey);
        } else {
          resp = await routeStorageAction(ctx, body);
        }
      } catch (e) {
        // Don't leave a crashed turn holding its de-duplication claim.
        working--;
        await botReleaseStrandedTurn(ctx);
        send(['RES', id, 500, { error: 'Internal server error' }]);
        return;
      }
      try {
        await forwardResponse(id, resp, send);
      } catch (e) {
        send(['RES', id, 500, { error: 'Stream failed' }]);
      } finally {
        working--;
      }
      return;
    }
  });

  // Hold the invocation open for the socket's lifetime, or an idle WS worker is reaped as "hung".
  let endLifetime;
  const lifetime = new Promise((resolve) => { endLifetime = resolve; });
  let closing = 0;
  const closeLifetime = () => {
    try { chan.close(); } catch {}
    try { if (server.readyState === 0 || server.readyState === 1) server.close(1012, 'renew'); } catch {}
    if (closing) return;
    closing = Date.now();
    const settle = () => {
      let busy = working > 0;
      try { busy = busy || chan.busy(); } catch {}
      if (busy && Date.now() - closing < SOCKET_BUSY_MAX_MS) {
        setTimeout(settle, SOCKET_BUSY_CHECK_MS);
        return;
      }
      try { endLifetime(); } catch {}
    };
    settle();
  };
  server.addEventListener('close', closeLifetime);
  server.addEventListener('error', closeLifetime);
  const renewDue = () => {
    if ((working > 0 || chan.busy()) && Date.now() - born < SOCKET_BUSY_MAX_MS) {
      setTimeout(renewDue, SOCKET_BUSY_CHECK_MS);
      return;
    }
    closeLifetime();
  };
  setTimeout(renewDue, 280000);
  waitUntil(lifetime);

  return new Response(null, { status: 101, webSocket: client });
}
