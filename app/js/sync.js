(function () {
    'use strict';

    const C = window.NymbotConfig;
    const Store = window.NymbotStore;
    const Identity = window.NymbotIdentity;
    const Edge = window.NymbotEdge;
    const NT = () => window.NostrTools;
    const NC = () => window.NymCrypto;

    const url = () => `https://${C.apiHost}/api/storage`;

    // One row per conversation, plus the four fixed ones.
    const MAX_CHATS = 400;
    // Messages per conversation.
    const MAX_MESSAGES = 400;
    const ART_VERSIONS = 5;
    const ART_KEEP_VERSIONS = 30;
    const ART_MAX_CHARS = 240000;
    const ROW_MAX_BYTES = 240000;
    const ROW_HARD_BYTES = 880000;
    const LONG_ROW_BYTES = 435904;
    const LONG_PREFIX = 'long-';
    const SEAL_MAX_BYTES = 900000;
    const OVERLAP_MS = 10000;
    const FULL_EVERY_MS = 24 * 3600 * 1000;
    const PART_BYTES = 60000;
    const PARTS_PREFIX = 'parts1:';
    // Deleting on one device must not be undone by another that still has the record.
    const TOMBSTONE_MS = 60 * 24 * 3600 * 1000;
    const SUPPORT_ID = 'support';
    const CAS_RETRIES = 3;
    const PAGES_MAX = 100;

    // Nymchat's row name, hashed its way: one account, one root, whichever app reached it first.
    const PQ_ROOT_D_TAG = 'nymchat-pq-root';

    const LIBRARY = [
        ['personas', () => Store.customPersonas(), (v) => Store.write('personas', v)],
        ['prompts', () => Store.read('prompts', null), (v) => Store.write('prompts', v)],
        ['skills', () => Store.read('skills', null), (v) => Store.write('skills', v)],
        ['workspaces', () => Store.workspaces(), (v) => Store.write('workspaces', v)],
        ['folders', () => Store.folders(), (v) => Store.write('folders', v)],
        ['schedules', () => Store.schedules(), (v) => Store.write('schedules', v)],
        ['memories', () => Store.memories(), (v) => Store.write('memories', v)],
        ['bots', () => Store.read('bots', null), (v) => Store.write('bots', v)],
        ['favouriteModels', () => Store.read('favouriteModels', null), (v) => Store.write('favouriteModels', v)]
    ];

    function hex(bytes) {
        return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    async function sha256Hex(text) {
        const bytes = new TextEncoder().encode(text);
        return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
    }

    async function categoryFor(dTag) {
        return 'nymbot-' + (await sha256Hex(Identity.pubkey + '|d1:' + dTag)).slice(0, 48);
    }

    /// Must match Nymchat's `_d1Category` byte for byte, or the root row is invisible to the other app.
    async function nymchatCategoryFor(pubkey, dTag) {
        return 'nymchat-' + await sha256Hex(pubkey + ':d1:' + dTag);
    }

    /// Hybrid only if this device can reopen it: signer logins lack the root, and a locked device holds a foreign one.
    function selfKem() {
        if (Identity.rootLocked) return null;
        return Identity._kem ? Identity.kemPk : null;
    }

    function utf8Bytes(text) {
        return new TextEncoder().encode(text).length;
    }

    function charBytes(ch) {
        const cp = ch.codePointAt(0);
        return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    }

    function splitParts(text) {
        const parts = [];
        let current = '';
        let size = 0;
        for (const ch of text) {
            const n = charBytes(ch);
            if (size + n > PART_BYTES) {
                parts.push(current);
                current = '';
                size = 0;
            }
            current += ch;
            size += n;
        }
        if (current) parts.push(current);
        return parts;
    }

    function isParts(blob) {
        return typeof blob === 'string' && blob.startsWith(PARTS_PREFIX);
    }

    function partsOf(blob) {
        const parts = JSON.parse(blob.slice(PARTS_PREFIX.length));
        if (!Array.isArray(parts) || !parts.length || parts.some(p => typeof p !== 'string' || !p)) throw new Error('bad parts');
        return parts;
    }

    function blobMode(blob) {
        const first = isParts(blob) ? partsOf(blob)[0] : blob;
        return NC().isPq2Payload(first) ? 'pq' : 'c';
    }

    const LOCAL_ONLY = ['dataUrl', 'bytesBase64', 'file', 'uploading', 'error'];

    function hashOfUrl(url) {
        let last = '';
        try { last = new URL(String(url)).pathname.split('/').pop() || ''; } catch (_) { return ''; }
        const m = /^([0-9a-f]{64})(\.[a-z0-9]+)?$/i.exec(last);
        return m ? m[1].toLowerCase() : '';
    }

    function syncAttachment(a) {
        if (!a || typeof a !== 'object') return a;
        const out = {};
        for (const key of Object.keys(a)) {
            if (!LOCAL_ONLY.includes(key)) out[key] = a[key];
        }
        if (typeof out.url === 'string' && !out.sha256) {
            const sha = hashOfUrl(out.url);
            if (sha) out.sha256 = sha;
        }
        if (typeof out.text === 'string') {
            delete out.omitted;
            delete out.cut;
            delete out.long;
        }
        return out;
    }

    function syncMessage(m) {
        if (!m || typeof m !== 'object' || !Array.isArray(m.attachments) || !m.attachments.length) return m;
        return Object.assign({}, m, { attachments: m.attachments.map(syncAttachment) });
    }

    function withoutText(m) {
        if (!m || !Array.isArray(m.attachments) || !m.attachments.some(a => a && typeof a.text === 'string')) return m;
        return Object.assign({}, m, {
            attachments: m.attachments.map(a => {
                if (!a || typeof a.text !== 'string') return a;
                const copy = Object.assign({}, a, { omitted: true, cut: utf8Bytes(a.text), long: LT().split(a.text, LONG_ROW_BYTES).length });
                delete copy.text;
                return copy;
            })
        });
    }

    function gaps(m) {
        return m && Array.isArray(m.attachments) ? m.attachments.filter(a => a && a.omitted && typeof a.text !== 'string').length : 0;
    }

    function worse(a, b) {
        if (!!a.cut !== !!b.cut) return !!a.cut;
        return gaps(a) > gaps(b);
    }

    function keepLocal(merged, mine) {
        const held = new Map();
        for (const m of mine || []) if (m && m.id && Array.isArray(m.attachments) && m.attachments.length) held.set(m.id, m);
        if (!held.size) return merged;
        return merged.map(m => {
            const local = m && held.get(m.id);
            if (!local || local === m || !Array.isArray(m.attachments)) return m;
            const byId = new Map(local.attachments.filter(a => a && a.id).map(a => [a.id, a]));
            let changed = false;
            const attachments = m.attachments.map(a => {
                const own = a && a.id ? byId.get(a.id) : null;
                if (!own) return a;
                const back = {};
                for (const key of LOCAL_ONLY) {
                    if (own[key] !== undefined && a[key] === undefined) back[key] = own[key];
                }
                if (a.omitted && typeof own.text === 'string') back.text = own.text;
                if (!Object.keys(back).length) return a;
                changed = true;
                const copy = Object.assign({}, a, back);
                if (typeof copy.text === 'string') {
                    delete copy.omitted;
                    delete copy.cut;
                    delete copy.long;
                }
                return copy;
            });
            return changed ? Object.assign({}, m, { attachments }) : m;
        });
    }

    const LT = () => window.NymLongText;

    function shortened(m) {
        const text = m && typeof m.content === 'string' ? m.content : '';
        if (text.length * 3 + 2048 <= ROW_HARD_BYTES / 2) return m;
        const bytes = utf8Bytes(JSON.stringify(m));
        if (bytes <= ROW_HARD_BYTES / 2) return m;
        const keep = Math.floor(ROW_HARD_BYTES / 8);
        const out = Object.assign({}, m, { content: LT().head(text, keep), cut: m.cut || utf8Bytes(text) });
        if (!m.cut) out.long = LT().split(text, LONG_ROW_BYTES).length;
        return out;
    }

    function longKey(chatId, msgId, index, attId) {
        return LONG_PREFIX + JSON.stringify(attId == null ? [chatId, msgId, index] : [chatId, msgId, index, attId]);
    }

    function longKeyOf(key) {
        if (typeof key !== 'string' || key.indexOf(LONG_PREFIX) !== 0) return null;
        try {
            const v = JSON.parse(key.slice(LONG_PREFIX.length));
            if (!Array.isArray(v) || (v.length !== 3 && v.length !== 4) || typeof v[0] !== 'string' || typeof v[1] !== 'string') return null;
            return v.length === 4 && typeof v[3] !== 'string' ? null : v;
        } catch (_) { return null; }
    }

    function longRows(chatId, full, sent) {
        const out = {};
        const byId = new Map(full.filter(m => m && m.id).map(m => [m.id, m]));
        for (const m of sent) {
            if (!m || !m.id || !(Number(m.long) > 1) || !(Number(m.cut) > 0)) continue;
            const own = byId.get(m.id);
            if (!own || own.cut || typeof own.content !== 'string') continue;
            const pieces = LT().split(own.content, LONG_ROW_BYTES);
            if (pieces.length !== Number(m.long)) continue;
            pieces.forEach((text, i) => {
                out[longKey(chatId, m.id, i + 1)] = { id: chatId, x: m.id, part: [i + 1, pieces.length], of: Number(m.cut), text };
            });
        }
        for (const m of sent) {
            if (!m || !m.id || !Array.isArray(m.attachments)) continue;
            const own = byId.get(m.id);
            const held = new Map((own && Array.isArray(own.attachments) ? own.attachments : []).filter(a => a && a.id && typeof a.text === 'string').map(a => [a.id, a.text]));
            for (const a of m.attachments) {
                if (!a || !a.id || !a.omitted || !(Number(a.long) >= 1) || !(Number(a.cut) > 0) || !held.has(a.id)) continue;
                const text = held.get(a.id);
                if (utf8Bytes(text) !== Number(a.cut)) continue;
                const pieces = LT().split(text, LONG_ROW_BYTES);
                if (pieces.length !== Number(a.long)) continue;
                pieces.forEach((piece, i) => {
                    out[longKey(chatId, m.id, i + 1, a.id)] = { id: chatId, x: m.id, a: a.id, part: [i + 1, pieces.length], of: Number(a.cut), text: piece };
                });
            }
        }
        return out;
    }

    function longSets(remote) {
        const sets = new Map();
        for (const key of Object.keys(remote || {})) {
            const k = longKeyOf(key);
            const row = remote[key];
            if (!k || !row || typeof row.text !== 'string' || !Array.isArray(row.part)) continue;
            const i = Number(row.part[0]);
            const n = Number(row.part[1]);
            const att = k.length === 4 ? k[3] : null;
            if (row.id !== k[0] || row.x !== k[1] || i !== k[2] || !(n > (att ? 0 : 1)) || i < 1 || i > n) continue;
            if (att && row.a !== att) continue;
            const id = k[0] + '\n' + k[1] + (att ? '\n' + att : '');
            let set = sets.get(id);
            if (!set) {
                set = { chat: k[0], x: k[1], a: att, n, of: Number(row.of), parts: new Map() };
                sets.set(id, set);
            }
            if (set.n !== n || set.of !== Number(row.of)) { set.bad = true; continue; }
            set.parts.set(i, row.text);
        }
        const joined = new Map();
        for (const [id, set] of sets) {
            if (set.bad || set.parts.size !== set.n) continue;
            const pieces = [];
            for (let i = 1; i <= set.n; i++) pieces.push(set.parts.get(i));
            const text = pieces.join('');
            if (utf8Bytes(text) !== set.of) continue;
            joined.set(id, { chat: set.chat, x: set.x, a: set.a, n: set.n, of: set.of, text });
        }
        return joined;
    }

    function rejoinedFiles(chatId, m, joined) {
        if (!m || !m.id || !Array.isArray(m.attachments)) return m;
        let changed = false;
        const attachments = m.attachments.map(a => {
            if (!a || typeof a !== 'object' || typeof a.text === 'string') return a;
            const got = joined.get(chatId + '\n' + m.id + '\n' + a.id);
            if (!got || (Number(a.cut) > 0 && got.of !== Number(a.cut))) return a;
            changed = true;
            const copy = Object.assign({}, a, { text: got.text });
            delete copy.omitted;
            delete copy.cut;
            delete copy.long;
            return copy;
        });
        return changed ? Object.assign({}, m, { attachments }) : m;
    }

    function rejoined(chatId, msgs, joined, needLong = true) {
        return msgs.map(m => {
            if (!m || !m.id || !(Number(m.cut) > 0)) return rejoinedFiles(chatId, m, joined);
            const got = joined.get(chatId + '\n' + m.id);
            if (!got || got.of !== Number(m.cut) || (needLong && got.n !== Number(m.long))) return rejoinedFiles(chatId, m, joined);
            const copy = Object.assign({}, m, { content: got.text });
            delete copy.cut;
            delete copy.long;
            return rejoinedFiles(chatId, copy, joined);
        });
    }

    function fitMessages(msgs) {
        const list = msgs.map(shortened);
        let total = 64;
        const sizes = list.map(m => {
            const n = utf8Bytes(JSON.stringify(m)) + 1;
            total += n;
            return n;
        });
        const budget = sizes.length && 64 + sizes[sizes.length - 1] > ROW_MAX_BYTES ? ROW_HARD_BYTES : ROW_MAX_BYTES;
        for (let i = 0; i < list.length && total > budget; i++) {
            const shed = withoutText(list[i]);
            if (shed === list[i]) continue;
            const n = utf8Bytes(JSON.stringify(shed)) + 1;
            total -= sizes[i] - n;
            sizes[i] = n;
            list[i] = shed;
        }
        let start = 0;
        while (total > budget && start < list.length - 1) total -= sizes[start++];
        return start ? list.slice(start) : list;
    }

    function breathe() {
        const sch = globalThis.scheduler;
        if (sch && typeof sch.yield === 'function') return sch.yield();
        return new Promise((resolve) => {
            const ch = new MessageChannel();
            ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
            ch.port2.postMessage(0);
        });
    }

    const WORKER_UNAVAILABLE = new Error('crypto worker unavailable');
    const WORKER_WAIT_MS = 60000;
    const WORKER_IDLE_MS = 30000;
    let worker = null;
    let workerOff = false;
    let workerSeq = 0;
    let workerIdle = null;
    const workerWaits = new Map();

    function stopWorker(off) {
        if (off) workerOff = true;
        if (workerIdle) clearTimeout(workerIdle);
        workerIdle = null;
        const w = worker;
        worker = null;
        if (w) { try { w.terminate(); } catch (_) { } }
        for (const wait of workerWaits.values()) {
            clearTimeout(wait.timer);
            wait.reject(WORKER_UNAVAILABLE);
        }
        workerWaits.clear();
    }

    function cryptoWorker() {
        if (workerOff || typeof Worker !== 'function') return null;
        if (worker) return worker;
        try { worker = new Worker('/app/js/seal-worker.js'); } catch (_) { workerOff = true; return null; }
        worker.onmessage = (e) => {
            const d = e.data || {};
            const wait = workerWaits.get(d.id);
            if (!wait) return;
            workerWaits.delete(d.id);
            clearTimeout(wait.timer);
            if (!workerWaits.size) {
                if (workerIdle) clearTimeout(workerIdle);
                workerIdle = setTimeout(() => { if (!workerWaits.size) stopWorker(false); }, WORKER_IDLE_MS);
            }
            if (typeof d.error === 'string') wait.reject(new Error(d.error));
            else wait.resolve(d.out);
        };
        worker.onerror = (e) => {
            if (e && typeof e.preventDefault === 'function') e.preventDefault();
            stopWorker(true);
        };
        return worker;
    }

    function inWorker(msg) {
        const w = cryptoWorker();
        if (!w) return Promise.reject(WORKER_UNAVAILABLE);
        if (workerIdle) clearTimeout(workerIdle);
        workerIdle = null;
        return new Promise((resolve, reject) => {
            const id = ++workerSeq;
            const timer = setTimeout(() => { if (workerWaits.has(id)) stopWorker(true); }, WORKER_WAIT_MS);
            workerWaits.set(id, { resolve, reject, timer });
            try { w.postMessage(Object.assign({ id }, msg)); } catch (_) {
                workerWaits.delete(id);
                clearTimeout(timer);
                reject(WORKER_UNAVAILABLE);
            }
        });
    }

    async function workerSeal(pieces) {
        const pk = Identity.pubkey;
        let sealed = null;
        try { sealed = await inWorker({ op: 'seal', parts: pieces, sk: Identity._sk, pk, kem: selfKem() }); }
        catch (e) { if (e !== WORKER_UNAVAILABLE) throw e; return null; }
        if (Identity.pubkey !== pk) throw new Error('the account changed while sealing');
        if (!Array.isArray(sealed) || sealed.length !== pieces.length || sealed.some((b) => typeof b !== 'string' || !b)) return null;
        return sealed;
    }

    async function workerOpen(pieces) {
        const pk = Identity.pubkey;
        const candidates = selfCandidates().map((c) => ({ kemSk: c.kemSk, kemPk: c.kemPk }));
        let plain = null;
        try { plain = await inWorker({ op: 'open', parts: pieces, sk: Identity._sk, pk, candidates }); }
        catch (e) { if (e !== WORKER_UNAVAILABLE) throw e; return null; }
        if (Identity.pubkey !== pk) throw new Error('the account changed while opening');
        return typeof plain === 'string' ? plain : null;
    }

    async function seal(plaintext) {
        const size = utf8Bytes(plaintext);
        if (size > SEAL_MAX_BYTES) return null;
        if (Identity._sk) {
            const pieces = size <= PART_BYTES ? [plaintext] : splitParts(plaintext);
            const sealed = await workerSeal(pieces);
            if (sealed) return pieces.length === 1 ? sealed[0] : PARTS_PREFIX + JSON.stringify(sealed);
        }
        if (size <= PART_BYTES) return sealPart(plaintext);
        const sealed = [];
        for (const part of splitParts(plaintext)) {
            await breathe();
            const blob = await sealPart(part);
            if (!blob) return null;
            sealed.push(blob);
        }
        return PARTS_PREFIX + JSON.stringify(sealed);
    }

    async function sealPart(plaintext) {
        const kem = selfKem();
        if (Identity._sk) {
            if (kem) {
                try { return NC().pq2Encrypt(plaintext, Identity._sk, Identity.pubkey, kem); } catch (_) { }
            }
            const T = NT();
            return T.nip44.encrypt(plaintext, T.nip44.getConversationKey(Identity._sk, Identity.pubkey));
        }
        const inner = await Identity.encryptTo(Identity.pubkey, plaintext);
        if (kem) {
            try { return NC().pq2Seal(inner, Identity.pubkey, Identity.pubkey, kem); } catch (_) { }
        }
        return inner;
    }

    function selfCandidates() {
        const PQ = window.NymbotPQ;
        if (PQ && typeof PQ.selfCandidates === 'function') return PQ.selfCandidates();
        return Identity._kem ? [{ kemSk: Identity._kem.secretKey, kemPk: Identity._kem.publicKey }] : [];
    }

    const OPENED_MAX = 2000;
    const OPENED_MAX_CHARS = 24 * 1024 * 1024;
    const opened = new Map();
    let openedChars = 0;

    function forgetOpened(key) {
        const held = opened.get(key);
        if (held === undefined) return;
        openedChars -= held.length;
        opened.delete(key);
    }

    function remember(key, plain) {
        forgetOpened(key);
        opened.set(key, plain);
        openedChars += plain.length;
        while (opened.size > OPENED_MAX || (openedChars > OPENED_MAX_CHARS && opened.size > 1)) {
            forgetOpened(opened.keys().next().value);
        }
    }

    const FAV = 'fav';

    function starred(keys, graves) {
        return keys.filter(k => !((Number(graves[FAV + '-' + k]) || 0) > (Number(graves[FAV + '+' + k]) || 0)));
    }

    function newestGraves(mine, theirs) {
        const out = Object.assign({}, mine);
        for (const id of Object.keys(theirs)) {
            const at = Number(theirs[id]) || 0;
            if (at > (Number(out[id]) || 0)) out[id] = at;
        }
        return out;
    }

    function chatOfRow(key) {
        if (key.indexOf('chat-') === 0 || key.indexOf('arts-') === 0) return key.slice(5);
        const lk = longKeyOf(key);
        return lk ? lk[0] : null;
    }

    function messagesChanged(mine, whole) {
        if (whole.length !== mine.length) return true;
        const held = new Map(mine.filter(m => m && m.id).map(m => [m.id, m]));
        return whole.some(m => {
            const own = m && held.get(m.id);
            if (!own || own === m) return false;
            if (own.cut && !m.cut) return true;
            const missing = gaps(own);
            if (missing > 0 && gaps(m) < missing) return true;
            return stamp(m) > stamp(own);
        });
    }

    async function open(blob) {
        if (!Identity.isRemote && !isParts(blob)) return openWith(blob);
        const key = await sha256Hex(blob);
        if (opened.has(key)) return opened.get(key);
        const plain = await openWith(blob);
        remember(key, plain);
        return plain;
    }

    async function openWith(blob) {
        if (Identity._sk) {
            const plain = await workerOpen(isParts(blob) ? partsOf(blob) : [blob]);
            if (plain != null) return plain;
        }
        if (!isParts(blob)) return openPart(blob);
        let plain = '';
        for (const part of partsOf(blob)) {
            await breathe();
            plain += await openPart(part);
        }
        return plain;
    }

    async function openPart(blob) {
        const NCx = NC();
        if (Identity._sk) {
            if (NCx.isPq2Payload(blob)) {
                let lastErr = null;
                for (const c of selfCandidates()) {
                    try {
                        return NCx.pq2Decrypt(blob, Identity.pubkey, { sk: Identity._sk, kemSk: c.kemSk, kemPk: c.kemPk });
                    } catch (e) { lastErr = e; }
                }
                throw lastErr || new Error('no kem key');
            }
            const T = NT();
            return T.nip44.decrypt(blob, T.nip44.getConversationKey(Identity._sk, Identity.pubkey));
        }
        if (NCx.isPq2Payload(blob)) {
            let inner = null;
            let lastErr = null;
            for (const c of selfCandidates()) {
                try { inner = NCx.pq2Open(blob, Identity.pubkey, Identity.pubkey, c); break; }
                catch (e) { lastErr = e; }
            }
            if (inner == null) throw lastErr || new Error('needs the root');
            return Identity.decryptFrom(Identity.pubkey, inner);
        }
        return Identity.decryptFrom(Identity.pubkey, blob);
    }

    /// Never hybrid: the root row says which root to derive, so sealing it that way locks it behind itself.
    async function sealClassical(plaintext) {
        if (Identity._sk) {
            const T = NT();
            return T.nip44.encrypt(plaintext, T.nip44.getConversationKey(Identity._sk, Identity.pubkey));
        }
        return Identity.encryptTo(Identity.pubkey, plaintext);
    }

    /// `account` stands in for the identity during sign-in, before this device is given a root.
    async function auth(action, account, payload) {
        const event = {
            kind: 27235,
            created_at: Math.floor(Date.now() / 1000),
            tags: [
                ['domain', 'nymbot-sync'],
                ['method', 'POST'],
                ['u', url()],
                ['action', action]
            ].concat(payload ? [['payload', payload]] : []),
            content: 'nymbot-sync-auth'
        };
        return account ? account.sign(event) : Identity.signEvent(event);
    }

    async function signedBody(action, fields, account) {
        const Api = window.NymbotApi;
        const text = Api.signedText(fields);
        return Api.withAuth(text, await auth(action, account, await sha256Hex(text)));
    }

    async function call(action, extra, account) {
        const pubkey = account ? account.pubkey : Identity.pubkey;
        const body = await signedBody(action, Object.assign({ action, pubkey }, extra || {}), account);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        try {
            const resp = await Edge.fetch(url(), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body,
                signal: controller.signal
            });
            return await resp.json().catch(() => null);
        } catch (_) {
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    /// Public and unauthenticated since kind 0 is public; returns unverified events for the caller to check.
    async function profileEventsFromD1(pubkeys) {
        const wanted = (pubkeys || [])
            .filter(pk => /^[0-9a-f]{64}$/i.test(pk || ''))
            .map(pk => pk.toLowerCase())
            .slice(0, 100);
        if (!wanted.length) return {};
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
            const resp = await Edge.fetch(url(), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'profile-get', pubkeys: wanted }),
                signal: controller.signal
            });
            if (!resp.ok) return null;
            const out = {};
            for (const line of (await resp.text()).split('\n')) {
                if (!line.trim()) continue;
                let item;
                try { item = JSON.parse(line); } catch (_) { continue; }
                if (!Array.isArray(item) || item.length < 2) continue;
                const rec = item[1];
                if (rec && rec.event) out[item[0]] = rec.event;
            }
            return out;
        } catch (_) {
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    /// Null means the read failed, not "no root"; `present` counts rows this device cannot open.
    async function rootRecordFor(account) {
        const pubkey = account ? account.pubkey : Identity.pubkey;
        if (!pubkey) return null;
        const hashed = await nymchatCategoryFor(pubkey, PQ_ROOT_D_TAG);
        const data = await call('settings-get', { only: [hashed, PQ_ROOT_D_TAG] }, account);
        if (!data || !data.categories || typeof data.categories !== 'object') return null;
        let blob = null;
        for (const name of [hashed, PQ_ROOT_D_TAG]) {
            const entry = data.categories[name];
            if (entry && typeof entry.blob === 'string' && entry.blob) { blob = entry.blob; break; }
        }
        if (!blob) return { present: false, record: null };
        let record = null;
        try {
            const payload = JSON.parse(account ? await account.open(blob) : await open(blob));
            if (payload && payload.v === 2 && typeof payload.fp === 'string' && payload.fp) {
                record = payload;
            }
        } catch (_) { }
        return { present: true, record };
    }

    /// Without this row every other device reads "no root" and mints a rival one.
    async function publishRootRecord() {
        const fingerprint = Identity.rootFingerprint();
        if (!Identity.pubkey || !fingerprint) return false;
        const plain = JSON.stringify({
            v: 2,
            fp: fingerprint,
            wraps: [],
            ts: Math.floor(Date.now() / 1000),
            __cat: PQ_ROOT_D_TAG
        });
        let blob;
        try { blob = await sealClassical(plain); } catch (_) { return false; }
        if (!blob) return false;
        const category = await nymchatCategoryFor(Identity.pubkey, PQ_ROOT_D_TAG);
        const hash = await sha256Hex(Identity.pubkey + '|c|' + plain);
        const resp = await call('settings-set', { category, blob, contentHash: hash });
        return !!(resp && !resp.error);
    }

    function settledSettings(pushed) {
        const held = Store.read('sync_settings_dirty', []);
        if (!Array.isArray(held) || !held.length || !pushed || typeof pushed !== 'object') return;
        const now = Store.settings();
        const kept = held.filter(k => JSON.stringify(now[k]) !== JSON.stringify(pushed[k]));
        if (kept.length !== held.length) Store.write('sync_settings_dirty', kept);
    }

    function stamp(record) {
        if (!record || typeof record !== 'object') return 0;
        return Number(record.updatedAt || record.at || record.createdAt || record.ts) || 0;
    }

    function fitTranscripts(entry, list) {
        const T = window.NymbotTranscripts;
        if (!T || !list.length) return [];
        const room = Math.floor((SEAL_MAX_BYTES - utf8Bytes(JSON.stringify(entry)) - 4096) / 3);
        const budget = Math.min(T.SYNC_MAX_CHARS, room);
        if (budget <= 0) return [];
        const fitted = T.Core.fit(list, budget);
        return JSON.stringify(fitted).length > budget ? [] : fitted;
    }

    function fitArtifacts(convId, list) {
        let arts = list.map(a => Object.assign({}, a, { versions: (a.versions || []).slice(-ART_VERSIONS) }));
        const size = () => JSON.stringify({ id: convId, artifacts: arts }).length;
        if (size() > ART_MAX_CHARS) arts = arts.map(a => Object.assign({}, a, { versions: (a.versions || []).slice(-1) }));
        arts.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        while (arts.length && size() > ART_MAX_CHARS) arts.shift();
        return arts;
    }

    function mergeVersions(a, b) {
        const seen = new Map();
        for (const v of [].concat(a || [], b || [])) {
            if (!v || typeof v.body !== 'string') continue;
            const key = (Number(v.at) || 0) + '|' + v.body;
            if (!seen.has(key)) seen.set(key, v);
        }
        return [...seen.values()].sort((x, y) => (Number(x.at) || 0) - (Number(y.at) || 0)).slice(-ART_KEEP_VERSIONS);
    }

    function mergeArtifacts(mine, theirs, graves) {
        const byId = new Map();
        for (const a of mine) if (a && a.id && !graves[a.id]) byId.set(a.id, a);
        for (const t of theirs) {
            if (!t || typeof t.id !== 'string' || !t.id || graves[t.id]) continue;
            const m = byId.get(t.id);
            if (!m) { byId.set(t.id, Object.assign({}, t, { versions: mergeVersions([], t.versions) })); continue; }
            const newer = (Number(t.updatedAt) || 0) > (Number(m.updatedAt) || 0) ? t : m;
            byId.set(t.id, Object.assign({}, newer, { versions: mergeVersions(m.versions, t.versions) }));
        }
        return [...byId.values()].sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    }

    function sentAt(message) {
        if (!message || typeof message !== 'object') return 0;
        return Number(message.ts) || Number(message.at) || 0;
    }

    function supportOutlives(graves, lists) {
        const at = Number(graves[SUPPORT_ID]) || 0;
        if (!at) return 0;
        for (const list of lists) {
            if (Array.isArray(list) && list.some(m => sentAt(m) > at)) return at;
        }
        return 0;
    }

    function mergeById(mine, theirs, graves) {
        const out = new Map();
        for (const record of [].concat(theirs || [], mine || [])) {
            if (!record || !record.id) continue;
            if (graves && graves[record.id]) continue;
            const held = out.get(record.id);
            if (!held || (stamp(record) >= stamp(held) && !worse(record, held))) out.set(record.id, record);
        }
        return Array.from(out.values());
    }

    function mergeSchedules(mine, theirs, graves) {
        const sides = new Map();
        for (const record of [].concat(theirs || [], mine || [])) {
            if (!record || !record.id) continue;
            const held = sides.get(record.id) || [];
            held.push(record);
            sides.set(record.id, held);
        }
        return mergeById(mine, theirs, graves).map((kept) => {
            const ran = (sides.get(kept.id) || []).reduce((best, r) =>
                (Number(r.lastRunAt) || 0) > (Number(best.lastRunAt) || 0) ? r : best, kept);
            const ranAt = Number(ran.lastRunAt) || 0;
            if (ran === kept || !(ranAt > (Number(kept.lastRunAt) || 0))) return kept;
            const out = Object.assign({}, kept, {
                lastRunAt: ranAt,
                runs: Math.max(Number(kept.runs) || 0, Number(ran.runs) || 0)
            });
            if ((Number(kept.nextAt) || 0) <= ranAt) {
                out.nextAt = ran.nextAt;
                out.enabled = ran.enabled;
            }
            return out;
        });
    }

    function carriesSecret(row, marks) {
        return !!row && marks.some(f => typeof row[f] === 'string');
    }

    function secretOf(row, fields, at, from) {
        const out = { from };
        for (const f of fields) out[f] = row && typeof row[f] === 'string' ? row[f] : '';
        out[at] = row ? Number(row[at]) || 0 : 0;
        return out;
    }

    function pickSecret(mine, theirs, fields, at, marks) {
        const held = secretOf(mine, fields, at, 'mine');
        if (!carriesSecret(theirs, marks || fields)) return held;
        const came = secretOf(theirs, fields, at, 'theirs');
        if (came[at] > held[at]) return came;
        if (fields.some(f => held[f])) return held;
        if (came[at] === 0 || came[at] === held[at]) return fields.some(f => came[f]) ? came : held;
        return held;
    }

    const Sync = {
        call,
        pickSecret,
        fitMessages,
        syncMessage,
        keepLocal,
        rejected: {},

        _reject(dTag, why) {
            this.rejected[dTag] = why;
            try { console.warn('Nymbot sync: the ' + dTag + ' row was not saved: ' + why); } catch (_) { }
        },

        /// Set once a pull returns rows this device cannot open, i.e. an unlinked key.
        blocked: false,
        lastAt: 0,
        _timer: null,
        _running: null,
        _following: null,
        _again: false,
        _hashes: new Map(),
        _names: new Map(),
        _clean: new Map(),
        _statePk: null,
        _pending: null,
        onChange: null,

        rootRecord(account) { return rootRecordFor(account); },
        publishRootRecord() { return publishRootRecord(); },
        profileEvents(pubkeys) { return profileEventsFromD1(pubkeys); },

        enabled() {
            return !this._halted && !!(Identity.pubkey && Store.settings().sync !== false);
        },

        halt() {
            if (window.NymbotLive) window.NymbotLive.stop();
            this._halted = true;
            stopWorker(false);
            if (this._timer) clearTimeout(this._timer);
            this._timer = null;
        },

        _load() {
            const pk = Identity.pubkey || null;
            if (this._statePk === pk) return;
            this._statePk = pk;
            this._pending = null;
            this._clean.clear();
            const held = pk ? Store.read('sync_hashes', null) : null;
            const mine = !!(held && typeof held === 'object' && held.pk === pk);
            const map = (v) => new Map(mine && v && typeof v === 'object' ? Object.entries(v).filter(e => typeof e[1] === 'string') : []);
            this._hashes = map(held && held.hashes);
            this._names = map(held && held.names);
        },

        _saveHashes() {
            if (!this._statePk || this._statePk !== Identity.pubkey) return;
            Store.write('sync_hashes', {
                pk: this._statePk,
                hashes: Object.fromEntries(this._hashes),
                names: Object.fromEntries(this._names)
            });
        },

        cursor() {
            const held = Store.read('sync_cursor', null);
            if (!held || typeof held !== 'object' || !Identity.pubkey || held.pk !== Identity.pubkey) return null;
            if (!Number.isFinite(held.cursor) || !Number.isFinite(held.now)) return null;
            return held;
        },

        since() {
            if (this.blocked) return null;
            const held = this.cursor();
            if (!held) return null;
            const age = Date.now() - (Number(held.fullAt) || 0);
            if (!(age >= 0 && age < FULL_EVERY_MS)) return null;
            return Math.max(0, Math.min(held.cursor, held.now - OVERLAP_MS));
        },

        _commit() {
            const p = this._pending;
            this._pending = null;
            if (!p || p.pk !== Identity.pubkey) return;
            const held = this.cursor();
            Store.write('sync_cursor', {
                pk: p.pk,
                cursor: p.cursor,
                now: p.now,
                fullAt: p.full ? p.at : (held ? Number(held.fullAt) || 0 : 0)
            });
        },

        forget() {
            this.blocked = false;
            this._hashes = new Map();
            this._names = new Map();
            this._clean.clear();
            this._pending = null;
            this._statePk = Identity.pubkey || null;
            Store.drop('sync_cursor');
            Store.drop('sync_hashes');
        },

        /// So a device that still holds a deleted record does not push it back.
        graves() {
            const held = Store.read('sync_graves', {}) || {};
            const cutoff = Date.now() - TOMBSTONE_MS;
            let changed = false;
            for (const id of Object.keys(held)) {
                if (!(held[id] > cutoff)) { delete held[id]; changed = true; }
            }
            if (held[SUPPORT_ID] && supportOutlives(held, [Store.messages(SUPPORT_ID)])) {
                delete held[SUPPORT_ID];
                changed = true;
            }
            if (changed) Store.write('sync_graves', held);
            return held;
        },

        bury(id) {
            if (!id) return;
            const held = this.graves();
            held[id] = Date.now();
            Store.write('sync_graves', held);
        },

        favourite(key, on) {
            this.bury(FAV + (on ? '+' : '-') + key);
        },

        _chatStamp(id) {
            return [Store.rev('msgs_' + id), Store.rev('tx_' + id), Store.rev('artifacts_' + id), selfKem() ? 1 : 0].join('|');
        },

        snapshot() {
            const steps = this._snapshotSteps();
            let step = steps.next();
            while (!step.done) step = steps.next();
            return step.value;
        },

        async snapshotPaced(stamps) {
            const steps = this._snapshotSteps(stamps);
            let step = steps.next();
            while (!step.done) {
                await breathe();
                step = steps.next();
            }
            return step.value;
        },

        *_snapshotSteps(stamps) {
            const graves = this.graves();
            const out = {};
            out['settings'] = Store.settings();

            const library = {};
            for (const [name, get] of LIBRARY) {
                const value = get();
                if (value != null) library[name] = value;
            }
            library.repos = Store.repos().map(r => {
                const copy = Object.assign({}, r);
                copy.token = r.token || '';
                copy.tokenAt = Number(r.tokenAt) || 0;
                copy.tokenElsewhere = !!r.token;
                return copy;
            });
            if (window.NymbotConnectors) library.connectors = window.NymbotConnectors.syncCopy();
            const nwc = window.NymbotWallet && window.NymbotWallet.syncCopy();
            if (nwc) library.nwc = nwc;
            out['library'] = library;

            const chats = Store.conversations()
                .filter(c => c && c.id && !c.ephemeral && !Store.isGhost(c.id) && !graves[c.id])
                .slice(0, MAX_CHATS);
            out['chats'] = chats.map(c => Object.assign({}, c));
            const clean = new Set();
            for (const conv of stamps ? chats : []) {
                const at = this._chatStamp(conv.id);
                if (this._clean.get(conv.id) === at) clean.add(conv.id);
                else stamps.set(conv.id, at);
            }
            for (const conv of chats) {
                if (clean.has(conv.id)) continue;
                yield;
                const msgs = Store.messages(conv.id);
                if (!msgs.length) continue;
                const entry = { id: conv.id, messages: fitMessages(msgs.slice(-MAX_MESSAGES).map(syncMessage)) };
                const tx = fitTranscripts(entry, Store.transcripts ? Store.transcripts(conv.id) : []);
                if (tx.length) entry.transcripts = tx;
                out['chat-' + conv.id] = entry;
                Object.assign(out, longRows(conv.id, msgs, entry.messages));
            }
            const Artifacts = window.NymbotArtifacts;
            if (Artifacts) {
                const held = new Set(this._names ? this._names.values() : []);
                for (const conv of chats) {
                    if (clean.has(conv.id)) continue;
                    yield;
                    const arts = Artifacts.all(conv.id).filter(a => a && a.id && !graves[a.id]);
                    if (arts.length) out['arts-' + conv.id] = { id: conv.id, artifacts: fitArtifacts(conv.id, arts) };
                    else if (held.has('arts-' + conv.id)) out['arts-' + conv.id] = { id: conv.id, artifacts: [] };
                }
            }
            out['graves'] = graves;
            const live = window.NymbotLive ? window.NymbotLive.copy() : null;
            if (live) out['live'] = live;
            const jobs = window.NymbotBackground ? window.NymbotBackground.jobsCopy() : null;
            if (jobs) out['jobs'] = jobs;
            const anonKeys = window.NymbotAnon ? window.NymbotAnon.syncCopy() : null;
            if (anonKeys) out['anonKeys'] = anonKeys;
            const supportTokens = window.NymbotSupport ? window.NymbotSupport.syncCopy() : null;
            if (supportTokens) out['supportTokens'] = supportTokens;
            return out;
        },

        wireMessage(m) { return syncMessage(m); },

        /// Muted: server data is not a local change, or the sync chases its own tail.
        apply(remote) {
            return Store.quiet(() => this._apply(remote));
        },

        _apply(remote) {
            if (!remote || typeof remote !== 'object') return [];
            const touched = [];
            const mineGraves = this.graves();
            const theirGraves = remote.graves && typeof remote.graves === 'object' ? remote.graves : {};
            const graves = newestGraves(mineGraves, theirGraves);
            const supportEntry = remote['chat-' + SUPPORT_ID];
            const supportCut = supportOutlives(graves, [
                Store.messages(SUPPORT_ID),
                supportEntry && supportEntry.messages
            ]);
            if (supportCut) {
                delete graves[SUPPORT_ID];
                const held = Store.messages(SUPPORT_ID);
                const kept = held.filter(m => sentAt(m) > supportCut);
                if (kept.length !== held.length) {
                    Store.saveMessages(SUPPORT_ID, kept);
                    touched.push('chat-' + SUPPORT_ID);
                }
            }
            Store.write('sync_graves', graves);

            if (remote.settings && typeof remote.settings === 'object') {
                // Local values win on keys changed here since the last push.
                const local = Store.read('settings', {}) || {};
                const theirs = Object.assign({}, remote.settings);
                delete theirs.git;
                delete local.git;
                const held = Store.read('sync_settings_dirty', []);
                const dirty = new Set(Array.isArray(held) ? held : []);
                const merged = Object.assign({}, local);
                for (const key of Object.keys(theirs)) {
                    if (!dirty.has(key)) merged[key] = theirs[key];
                }
                if ((Number(remote.settings.nicknameAt) || 0) > (Number(local.nicknameAt) || 0)) {
                    merged.nickname = typeof remote.settings.nickname === 'string' ? remote.settings.nickname : '';
                    merged.nicknameAt = Number(remote.settings.nicknameAt);
                } else if ('nickname' in local) {
                    merged.nickname = local.nickname;
                    if ('nicknameAt' in local) merged.nicknameAt = local.nicknameAt;
                }
                Store.write('settings', merged);
                touched.push('settings');
            }

            if (remote.library && typeof remote.library === 'object') {
                for (const [name, get, set] of LIBRARY) {
                    const theirs = remote.library[name];
                    if (!Array.isArray(theirs)) continue;
                    const mine = get() || [];
                    // Lists of ids merge by id; lists of plain values (favorites) merge as a set.
                    const merged = theirs.length && typeof theirs[0] === 'object'
                        ? (name === 'schedules' ? mergeSchedules(mine, theirs, graves) : mergeById(mine, theirs, graves))
                        : starred(Array.from(new Set([].concat(mine, theirs))), graves);
                    set(merged);
                    touched.push(name);
                }
                if (Array.isArray(remote.library.repos)) {
                    const mine = Store.repos();
                    const byId = new Map(mine.map(r => [r.id, r]));
                    const theirsById = new Map(remote.library.repos.filter(r => r && r.id).map(r => [r.id, r]));
                    const merged = mergeById(mine, remote.library.repos, graves).map(r => {
                        const copy = Object.assign({}, r);
                        const kept = pickSecret(byId.get(r.id), theirsById.get(r.id), ['token'], 'tokenAt');
                        delete copy.token;
                        delete copy.tokenAt;
                        if (kept.token) {
                            copy.token = kept.token;
                            delete copy.tokenElsewhere;
                        }
                        if (kept.tokenAt) copy.tokenAt = kept.tokenAt;
                        return copy;
                    });
                    Store.saveRepos(merged);
                    touched.push('repos');
                }
                if (Array.isArray(remote.library.connectors) && window.NymbotConnectors) {
                    const Connectors = window.NymbotConnectors;
                    Connectors.syncMerge(mergeById(Connectors.list(), remote.library.connectors, graves), remote.library.connectors);
                    touched.push('connectors');
                }
                if (remote.library.nwc && window.NymbotWallet && window.NymbotWallet.syncMerge(remote.library.nwc)) touched.push('nwc');
            }

            if (Array.isArray(remote.chats)) {
                const mine = Store.conversations();
                const ghosts = new Set(mine.filter(c => Store.isGhost(c.id)).map(c => c.id));
                const incoming = remote.chats.filter(c => c && c.id && !ghosts.has(c.id));
                const anonPks = new Map();
                for (const c of [].concat(mine, incoming)) {
                    if (c && c.id && typeof c.anonPk === 'string' && !anonPks.has(c.id)) anonPks.set(c.id, c.anonPk);
                }
                const merged = mergeById(mine, incoming, graves)
                    .map(c => c.anonPk || !anonPks.has(c.id) ? c : Object.assign({}, c, { anonPk: anonPks.get(c.id) }))
                    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
                Store.saveConversations(merged);
                touched.push('chats');
            }

            const joined = longSets(remote);
            const joinedChats = new Set();
            for (const key of Object.keys(remote)) {
                if (key.indexOf('chat-') !== 0) continue;
                const entry = remote[key];
                if (!entry || !entry.id || !Array.isArray(entry.messages)) continue;
                if (graves[entry.id] || Store.isGhost(entry.id)) continue;
                joinedChats.add(entry.id);
                const mine = Store.messages(entry.id);
                const theirs = rejoined(entry.id, supportCut && entry.id === SUPPORT_ID
                    ? entry.messages.filter(m => sentAt(m) > supportCut)
                    : entry.messages, joined);
                const whole = keepLocal(mergeById(rejoined(entry.id, mine, joined, false), theirs, graves), mine)
                    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
                if (messagesChanged(mine, whole)) {
                    Store.saveMessages(entry.id, whole);
                    touched.push(key);
                }
                const T = window.NymbotTranscripts;
                if (T && Store.transcripts && Array.isArray(entry.transcripts) && entry.transcripts.length) {
                    const held = Store.transcripts(entry.id);
                    const both = T.Core.mergeList(held, entry.transcripts);
                    if (JSON.stringify(both) !== JSON.stringify(T.Core.mergeList(held, []))) {
                        Store.saveTranscripts(entry.id, both);
                        if (!touched.includes(key)) touched.push(key);
                    }
                }
            }
            for (const set of joined.values()) {
                if (joinedChats.has(set.chat) || graves[set.chat] || Store.isGhost(set.chat)) continue;
                const mine = Store.messages(set.chat);
                if (!mine.some(m => m && m.id === set.x && (set.a
                    ? Array.isArray(m.attachments) && m.attachments.some(a => a && a.id === set.a && typeof a.text !== 'string')
                    : m.cut))) continue;
                Store.saveMessages(set.chat, rejoined(set.chat, mine, joined, false));
                if (!touched.includes('chat-' + set.chat)) touched.push('chat-' + set.chat);
            }

            if (remote.jobs && window.NymbotBackground && window.NymbotBackground.jobsMerge(remote.jobs)) touched.push('jobs');
            if (remote.live && window.NymbotLive) window.NymbotLive.merge(remote.live);

            if (remote.anonKeys && typeof remote.anonKeys === 'object' && window.NymbotAnon) {
                if (window.NymbotAnon.syncMerge(remote.anonKeys)) touched.push('anonKeys');
            }

            if (Array.isArray(remote.supportTokens) && window.NymbotSupport) {
                if (window.NymbotSupport.syncMerge(remote.supportTokens)) touched.push('supportTokens');
            }

            const Artifacts = window.NymbotArtifacts;
            for (const key of Object.keys(remote)) {
                if (key.indexOf('arts-') !== 0 || !Artifacts) continue;
                const entry = remote[key];
                if (!entry || typeof entry.id !== 'string' || !entry.id || !Array.isArray(entry.artifacts)) continue;
                if (graves[entry.id] || Store.isGhost(entry.id)) continue;
                const mine = Artifacts.all(entry.id);
                const merged = mergeArtifacts(mine, entry.artifacts, graves);
                if (JSON.stringify(merged) !== JSON.stringify(mine)) {
                    Artifacts.save(entry.id, merged);
                    touched.push(key);
                }
            }
            return touched;
        },

        async read(since) {
            let head = null;
            let after = null;
            const categories = {};
            for (let page = 0; page < PAGES_MAX; page++) {
                const extra = { scope: 'nymbot', paged: true };
                if (since != null) extra.since = since;
                if (after) extra.after = after;
                const data = await call('settings-get', extra);
                if (!data || !data.categories || typeof data.categories !== 'object') return null;
                if (!head) head = data;
                Object.assign(categories, data.categories);
                if (data.more !== true || typeof data.after !== 'string' || !data.after || data.after === after) break;
                after = data.after;
            }
            return head ? Object.assign({}, head, { categories }) : null;
        },

        async pull(opts) {
            this._load();
            const since = opts && opts.full ? null : this.since();
            const data = await this.read(since);
            if (!data || !data.categories || typeof data.categories !== 'object') return null;
            const full = data.full !== false;
            const out = {};
            let unreadable = 0;
            for (const [category, entry] of Object.entries(data.categories)) {
                if (!entry || typeof entry.blob !== 'string') continue;
                let payload;
                try {
                    payload = JSON.parse(await open(entry.blob));
                } catch (_) { unreadable++; continue; }
                if (!payload || typeof payload !== 'object') continue;
                const name = typeof payload.__cat === 'string' ? payload.__cat : null;
                if (!name) continue;
                // Key material has its own reader and writer; keep it out of the snapshot and remote wipes.
                if (name === PQ_ROOT_D_TAG) continue;
                delete payload.__cat;
                out[name] = payload.v !== undefined ? payload.v : payload;
                const chat = chatOfRow(name);
                if (chat) this._clean.delete(chat);
                if (category === await categoryFor(name)) {
                    const plain = JSON.stringify({ __cat: name, v: out[name] });
                    const mode = blobMode(entry.blob);
                    this._hashes.set(category, await sha256Hex(Identity.pubkey + '|' + mode + '|' + plain));
                    this._names.set(category, name);
                }
            }
            // Rows exist but none opened: this key cannot read the account's settings, so it must not write.
            if (full) this.blocked = unreadable > 0 && Object.keys(out).length === 0;
            this._pending = Number.isFinite(data.cursor) && Number.isFinite(data.now)
                ? { pk: Identity.pubkey, cursor: data.cursor, now: data.now, full, at: Date.now() }
                : null;
            this._saveHashes();
            return out;
        },

        async push(dTag, value, opts) {
            if (this.blocked) return false;
            this._load();
            const force = !!(opts && opts.force);
            const category = await categoryFor(dTag);
            let current = value;
            let base = this._hashes.has(category) ? this._hashes.get(category) : '';
            for (let attempt = 0; attempt <= CAS_RETRIES; attempt++) {
                const plain = JSON.stringify({ __cat: dTag, v: current });
                const hash = await sha256Hex(Identity.pubkey + '|' + (selfKem() ? 'pq' : 'c') + '|' + plain);
                if (this._hashes.get(category) === hash) {
                    if (dTag === 'settings') settledSettings(current);
                    return true;
                }
                let blob;
                try { blob = await seal(plain); } catch (_) { return false; }
                if (!blob) {
                    this._reject(dTag, 'too large to seal');
                    return false;
                }
                const fields = { category, blob, contentHash: hash };
                if (!force) fields.baseHash = base || '';
                const resp = await call('settings-set', fields);
                if (resp && resp.conflict === true && !force) {
                    const merged = await this._mergeRemote(category, dTag, current);
                    if (!merged) return false;
                    current = merged.value;
                    base = typeof resp.contentHash === 'string' ? resp.contentHash : '';
                    continue;
                }
                if (!resp) return false;
                if (resp.error) {
                    this._reject(dTag, String(resp.error));
                    return false;
                }
                delete this.rejected[dTag];
                this._wrote = true;
                if (dTag === 'settings') settledSettings(current);
                this._hashes.set(category, hash);
                this._names.set(category, dTag);
                if (Identity.isRemote) remember(await sha256Hex(blob), plain);
                return true;
            }
            return false;
        },

        async drop(dTag) {
            if (this.blocked) return false;
            this._load();
            const category = await categoryFor(dTag);
            const resp = await call('settings-delete', { category });
            if (!resp || resp.error) return false;
            this._hashes.delete(category);
            this._names.delete(category);
            delete this.rejected[dTag];
            this._wrote = true;
            return true;
        },

        async _mergeRemote(category, dTag, fallback) {
            const data = await call('settings-get', { only: [category] });
            if (!data || !data.categories || typeof data.categories !== 'object') return null;
            const entry = data.categories[category];
            if (entry && typeof entry.blob === 'string') {
                let payload;
                try { payload = JSON.parse(await open(entry.blob)); } catch (_) { return null; }
                if (!payload || typeof payload !== 'object' || payload.__cat !== dTag) return null;
                const theirs = payload.v !== undefined ? payload.v : payload;
                const touched = this.apply({ [dTag]: theirs });
                if (touched.length && typeof this.onChange === 'function') {
                    try { this.onChange(touched); } catch (_) { }
                }
            }
            const local = await this.snapshotPaced();
            return { value: dTag in local ? local[dTag] : fallback };
        },

        async run(opts) {
            if (!this.enabled()) return { skipped: true };
            if (typeof this.beforeRun === 'function') {
                let go = true;
                try { go = await this.beforeRun(); } catch (_) { go = true; }
                if (!go) return { skipped: true };
            }
            // Already going.
            if (this._running) {
                this._again = true;
                return this._running;
            }
            const options = opts || {};
            this._running = (async () => {
                let touched = [];
                let failed = false;
                try {
                    const remote = await this.pull();
                    if (remote === null) return { offline: true };
                    touched = this.apply(remote);
                    if (this.blocked) return { blocked: true };
                    this._commit();
                    if (window.NymbotLive) window.NymbotLive.ensure();
                    this._wrote = false;
                    const stamps = new Map();
                    const local = await this.snapshotPaced(stamps);
                    // Server rows for conversations deleted here are emptied rather than left behind.
                    const graves = this.graves();
                    const drop = [];
                    for (const key of new Set(Object.keys(remote).concat([...this._names.values()]))) {
                        if (key.indexOf('chat-') === 0 && !local[key] && graves[key.slice(5)]) local[key] = { id: '', messages: [] };
                        const lk = longKeyOf(key);
                        if (lk && !local[key] && (graves[lk[0]] || !Store.messages(lk[0]).some(m => m && m.id === lk[1]
                            && (lk.length < 4 || (Array.isArray(m.attachments) && m.attachments.some(a => a && a.id === lk[3])))))) drop.push(key);
                    }
                    try {
                        for (const [dTag, value] of Object.entries(local)) {
                            const sent = await this.push(dTag, value);
                            if (!sent) stamps.delete(chatOfRow(dTag));
                        }
                        for (const dTag of drop) await this.drop(dTag);
                        for (const [id, at] of stamps) if (this._chatStamp(id) === at) this._clean.set(id, at);
                    } finally {
                        this._saveHashes();
                        if (this._wrote && window.NymbotLive) window.NymbotLive.nudge();
                    }
                    this.lastAt = Date.now();
                } catch (_) {
                    failed = true;
                } finally {
                    this._running = null;
                    if (this._again) {
                        this._again = false;
                        this.touch(600);
                    }
                }
                if (touched.length && typeof this.onChange === 'function') {
                    try { this.onChange(touched); } catch (_) { }
                }
                if (failed) return { failed: true, touched };
                return { ok: true, touched, quiet: !!options.quiet };
            })();
            return this._running;
        },

        follow() {
            if (this._following) return;
            this._following = Store.watch((key, anon) => { if (!anon) this.touch(); });
        },

        touch(delay) {
            if (!this.enabled()) return;
            if (this._timer) clearTimeout(this._timer);
            this._timer = setTimeout(() => {
                this._timer = null;
                this.run({ quiet: true }).catch(() => { });
            }, delay || (window.NymbotLive && window.NymbotLive.together ? 1000 : 4000));
        },

        /// Signed while the key is still here and sent keepalive so a reload cannot cancel it.
        async purge() {
            if (!Identity.pubkey) return false;
            this.halt();
            if (this._running) {
                try { await Promise.race([this._running, new Promise((r) => setTimeout(r, 4000))]); } catch (_) { }
            }
            let body;
            try {
                body = await signedBody('account-purge', {
                    action: 'account-purge',
                    app: 'nymbot',
                    pubkey: Identity.pubkey
                });
            } catch (_) { return false; }
            this.forget();
            try {
                const resp = await Edge.fetch(url(), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body,
                    keepalive: true
                });
                if (!resp || typeof resp.json !== 'function') return true;
                const data = await resp.json().catch(() => null);
                return !!(resp.ok && data && data.ok === true);
            } catch (_) { return false; }
        },

        DELETED_D: 'nymbot-account-deleted',

        _deletedLoginKey() {
            return C.storagePrefix + 'deleted_login_at';
        },

        deletedLoginAt() {
            try {
                const v = Number(localStorage.getItem(this._deletedLoginKey()));
                return Number.isInteger(v) && v > 0 ? v : 0;
            } catch (_) { return 0; }
        },

        _deletedFreshKey() {
            return C.storagePrefix + 'deleted_login_fresh';
        },

        DELETED_SKEW_S: 600,

        noteDeletedLogin(force) {
            try {
                if (force || !this.deletedLoginAt()) {
                    localStorage.setItem(this._deletedLoginKey(), String(Math.floor(Date.now() / 1000)));
                    localStorage.setItem(this._deletedFreshKey(), '1');
                }
            } catch (_) { }
        },

        _takeDeletedFresh() {
            try {
                const fresh = localStorage.getItem(this._deletedFreshKey()) === '1';
                localStorage.removeItem(this._deletedFreshKey());
                return fresh;
            } catch (_) { return false; }
        },

        async markDeleted() {
            if (!Identity.pubkey) return false;
            let ev;
            try {
                ev = await Identity.signEvent({ kind: 30078, created_at: Math.floor(Date.now() / 1000), tags: [['d', this.DELETED_D]], content: '' });
            } catch (_) { return false; }
            if (!ev || ev.pubkey !== Identity.pubkey) return false;
            const res = await call('panic-mark', { at: ev.created_at, id: ev.id, sig: ev.sig });
            return !!(res && res.ok === true);
        },

        deletedMarkerValid(mark, pubkey, loginAt, nowSec) {
            if (!mark || !Number.isInteger(mark.at) || typeof mark.id !== 'string' || typeof mark.sig !== 'string') return false;
            if (!(loginAt > 0) || mark.at <= loginAt) return false;
            if (mark.at > nowSec + 600 || nowSec - mark.at > 90 * 86400) return false;
            const ev = { kind: 30078, pubkey, created_at: mark.at, tags: [['d', this.DELETED_D]], content: '', id: mark.id, sig: mark.sig };
            try { return NT().verifyEvent(ev) === true; } catch (_) { return false; }
        },

        async deletedElsewhere() {
            const pubkey = Identity.pubkey;
            if (!pubkey) return false;
            this.noteDeletedLogin(false);
            const res = await call('panic-check', {});
            if (!res || Identity.pubkey !== pubkey || !('mark' in res)) return false;
            const now = Math.floor(Date.now() / 1000);
            const loginAt = this.deletedLoginAt();
            const valid = this.deletedMarkerValid(res.mark, pubkey, loginAt, now);
            if (this._takeDeletedFresh() && valid && res.mark.at - loginAt <= this.DELETED_SKEW_S) {
                try { localStorage.setItem(this._deletedLoginKey(), String(res.mark.at)); } catch (_) { }
                return false;
            }
            return valid;
        },

        async wipeRemote() {
            if (!Identity.pubkey) return false;
            const remote = await this.pull({ full: true });
            if (!remote) return false;
            this.forget();
            for (const dTag of Object.keys(remote)) await this.push(dTag, null, { force: true });
            this._saveHashes();
            return true;
        }
    };

    window.NymbotSync = Sync;
})();
