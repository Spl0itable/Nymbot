(function () {
    'use strict';

    const Store = window.NymbotStore;
    const Relays = window.NymbotRelays;
    const NT = () => window.NostrTools;

    const KIND = 21059;
    const KEY = 'live_key';
    const TICK_MS = 1500;
    const HELLO_MS = 60000;
    const ALONE_MS = 300000;
    const RETRY_MS = 3000;
    const PEER_MS = 150000;
    const BEAT_MS = 8000;
    const STALE_MS = 25000;
    const LANDING_MS = 15000;
    const SKEW_MS = 120000;
    const PUT_MS = 200;
    const END_MS = 500;
    const STEPS = 30;
    const DRAFT_TAIL = 3000;
    const DRAFT_FULL = 30000;
    const BODY_MAX = 48000;
    const HEX = /^[0-9a-f]{64}$/;

    const me = window.NymbotHex.hex(crypto.getRandomValues(new Uint8Array(8)));

    let ui = null;
    let keys = null;
    let unsub = null;
    let seq = 0;
    let timer = null;
    let helloTimer = null;
    let helloAt = 0;
    let putTimer = null;
    let owedSync = false;
    const peers = new Map();
    const sent = new Map();
    const shown = new Map();
    const lastOf = new Map();
    const putKeys = new Set();
    const putSeen = new Map();
    const heard = new Set();

    const bytes = (text) => new TextEncoder().encode(text).length;

    async function digest(text) {
        return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    }

    function valid(v) {
        return !!v && typeof v === 'object' && HEX.test(String(v.key || '')) && Number(v.at) > 0;
    }

    function pick(a, b) {
        if (!valid(a)) return valid(b) ? b : null;
        if (!valid(b)) return a;
        if (Number(a.at) !== Number(b.at)) return Number(a.at) < Number(b.at) ? a : b;
        return a.key <= b.key ? a : b;
    }

    function held() {
        const v = Store.read(KEY, null);
        return valid(v) ? { key: v.key, at: Number(v.at) } : null;
    }

    async function derive(secret) {
        const sk = await digest('nymbot-live-sign|' + secret);
        return { secret, sk, pk: NT().getPublicKey(sk), box: await digest('nymbot-live-box|' + secret) };
    }

    function quietNow() {
        return !ui || !window.NymbotSync.enabled() || !!(ui.conv && ui.conv.anon);
    }

    function shareable(conv) {
        return !!conv && !conv.anon && !conv.support && !conv.ephemeral && HEX.test(String(conv.rootId || '')) && !Store.isGhost(conv.id);
    }

    function company() {
        const now = Date.now();
        for (const [id, at] of [...peers]) if (now - at > PEER_MS) peers.delete(id);
        return peers.size > 0;
    }

    function send(body) {
        if (!keys || quietNow()) return false;
        const text = JSON.stringify(Object.assign({ v: 1, d: me, n: ++seq, t: Date.now() }, body));
        if (bytes(text) > BODY_MAX) return false;
        let event;
        try {
            event = NT().finalizeEvent({
                kind: KIND,
                created_at: Math.floor(Date.now() / 1000),
                tags: [['p', keys.pk]],
                content: NT().nip44.encrypt(text, keys.box)
            }, keys.sk);
        } catch (_) { return false; }
        return Relays.cast(event);
    }

    function hello(ask) {
        if (document.hidden) return;
        helloAt = Date.now();
        const out = send({ k: 'hi', ask: ask ? 1 : 0 });
        clearTimeout(helloTimer);
        helloTimer = setTimeout(() => hello(!company()), !out && !quietNow() ? RETRY_MS : company() ? HELLO_MS : ALONE_MS);
    }

    function met(id) {
        const fresh = !company() || !peers.has(id);
        peers.set(id, Date.now());
        if (fresh) for (const s of sent.values()) s.full = true;
        if (!timer) timer = setInterval(tick, TICK_MS);
    }

    function stateOf(turn, conv) {
        return {
            run: turn.runId,
            thread: conv.rootId,
            label: String(ui.cardLabel(turn) || '').slice(0, 300),
            startedAt: Number(turn.startedAt) || 0,
            background: turn.background ? 1 : 0,
            steps: (turn.steps || []).slice(-STEPS),
            plan: turn.plan || null,
            branches: turn.branches || [],
            research: turn.research ? 1 : 0,
            team: turn.team ? { workers: Number(turn.team.workers) || 0 } : null
        };
    }

    function draftOf(text, was) {
        if (was.full || !was.draft || !text.startsWith(was.draft.slice(0, 64))) {
            const from = Math.max(0, text.length - DRAFT_FULL);
            return { at: from, text: text.slice(from) };
        }
        const from = Math.max(0, Math.min(was.draft.length, text.length) - DRAFT_TAIL);
        return { at: from, text: text.slice(from, from + DRAFT_FULL) };
    }

    function tick() {
        if (!company()) {
            clearInterval(timer);
            timer = null;
            sent.clear();
            return;
        }
        if (quietNow()) return;
        const now = Date.now();
        for (const turn of ui.turns.values()) {
            if (turn.quiet || !turn.sent || !HEX.test(String(turn.runId || ''))) continue;
            const conv = Store.conversation(turn.convId);
            if (!shareable(conv)) continue;
            const was = sent.get(turn.runId) || { state: '', draft: '', at: 0, full: true };
            const state = stateOf(turn, conv);
            let plain = JSON.stringify(state);
            const draft = typeof turn.draft === 'string' ? turn.draft : '';
            if (!was.full && plain === was.state && draft === was.draft && now - was.at < BEAT_MS) continue;
            const body = { k: 'run', s: state, draft: draft ? draftOf(draft, was) : null };
            while (state.steps.length && bytes(JSON.stringify(body)) > BODY_MAX - 200) state.steps = state.steps.slice(Math.ceil(state.steps.length / 2));
            if (send(body)) sent.set(turn.runId, { state: plain, draft, at: now, full: false });
        }
    }

    function ended(turn) {
        const id = turn && turn.runId;
        if (!sent.has(id)) return;
        sent.delete(id);
        if (turn.elsewhere) return;
        setTimeout(() => { flushPut(); send({ k: 'end', run: id }); }, END_MS);
    }

    function changed(key, anon) {
        if (anon || !company() || String(key).indexOf('msgs_') !== 0) return;
        putKeys.add(String(key).slice(5));
        if (!putTimer) putTimer = setTimeout(flushPut, PUT_MS);
    }

    function flushPut() {
        clearTimeout(putTimer);
        putTimer = null;
        const ids = [...putKeys];
        putKeys.clear();
        for (const id of ids) {
            const conv = Store.conversation(id);
            if (!shareable(conv)) continue;
            const seen = putSeen.get(id) || new Map();
            const fresh = [];
            for (const m of Store.messages(id).slice(-12)) {
                if (!m || !m.id) continue;
                const plain = JSON.stringify(m);
                if (seen.get(m.id) === plain) continue;
                const old = !seen.has(m.id) && Date.now() - (Number(m.ts) || 0) > SKEW_MS;
                seen.set(m.id, plain);
                if (!old) fresh.push(m);
            }
            putSeen.set(id, seen);
            if (seen.size > 40) for (const k of [...seen.keys()].slice(0, seen.size - 24)) seen.delete(k);
            for (const m of fresh) send({ k: 'put', conv, msg: window.NymbotSync.wireMessage(m) });
        }
    }

    function receive(event) {
        if (!keys || !window.NymbotSync.enabled() || !event || event.kind !== KIND || event.pubkey !== keys.pk || typeof event.content !== 'string') return;
        if (heard.has(event.id)) return;
        heard.add(event.id);
        if (heard.size > 300) heard.delete(heard.values().next().value);
        let body;
        try { body = JSON.parse(NT().nip44.decrypt(event.content, keys.box)); } catch (_) { return; }
        if (!body || body.v !== 1 || body.d === me || typeof body.d !== 'string') return;
        if (Math.abs(Date.now() - Number(body.t)) > SKEW_MS) return;
        if (body.k === 'bye') {
            peers.delete(body.d);
            return;
        }
        if (body.k === 'hi') {
            met(body.d);
            if (body.ask) {
                for (const s of sent.values()) s.full = true;
                send({ k: 'hi', ask: 0 });
                tick();
            }
            return;
        }
        if (body.k === 'run') takeRun(body);
        else if (body.k === 'end') takeEnd(body);
        else if (body.k === 'put') takePut(body);
        else if (body.k === 'sync') takeSync();
    }

    function newer(id, body) {
        const was = lastOf.get(id);
        if (was && was.d === body.d && was.n >= body.n) return false;
        lastOf.delete(id);
        lastOf.set(id, { d: body.d, n: body.n });
        if (lastOf.size > 60) lastOf.delete(lastOf.keys().next().value);
        return true;
    }

    function takeRun(body) {
        const s = body.s;
        if (!s || typeof s !== 'object' || !HEX.test(String(s.run || '')) || !HEX.test(String(s.thread || '')) || !newer(s.run, body)) return;
        if ([...ui.turns.values()].some(x => x.runId === s.run)) return;
        const was = shown.get(s.run);
        const view = {
            run: s.run,
            thread: s.thread,
            label: String(s.label || ''),
            startedAt: Number(s.startedAt) || 0,
            background: !!s.background,
            steps: (Array.isArray(s.steps) ? s.steps : []).filter(x => x && typeof x === 'object').slice(-STEPS),
            plan: s.plan,
            branches: s.branches,
            research: !!s.research,
            team: s.team && typeof s.team === 'object' ? { workers: Number(s.team.workers) || 0 } : null,
            draft: '',
            base: 0,
            at: Date.now(),
            ending: 0
        };
        const d = body.draft;
        if (d && typeof d.text === 'string') {
            const at = Number(d.at) || 0;
            const base = was ? was.base : 0;
            const had = was ? was.draft : '';
            const joins = !!had && at >= base && at <= base + had.length;
            view.base = joins ? base : at;
            view.draft = joins ? had.slice(0, at - base) + d.text : d.text;
        }
        shown.set(s.run, view);
        paint();
    }

    function takeEnd(body) {
        const id = String(body.run || '');
        if (!newer(id, body)) return;
        const v = shown.get(id);
        if (v) {
            v.ending = Date.now();
            setTimeout(paint, LANDING_MS + 100);
        }
        if (window.NymbotRuns) window.NymbotRuns.settled({ runId: id });
        paint();
        takeSync();
    }

    function takePut(body) {
        const conv = body.conv;
        const msg = body.msg;
        if (!shareable(conv) || typeof conv.id !== 'string' || !msg || typeof msg !== 'object' || typeof msg.id !== 'string') return;
        const Sync = window.NymbotSync;
        const touched = Sync.apply({ chats: [conv], ['chat-' + conv.id]: { id: conv.id, messages: [msg] } });
        if (touched.length) ui.afterSync(touched);
    }

    function takeSync() {
        if (quietNow() || document.hidden) {
            owedSync = true;
            return;
        }
        owedSync = false;
        window.NymbotSync.touch(300);
    }

    function paint() {
        if (window.NymbotRuns) window.NymbotRuns.render(ui);
    }

    function landed(v) {
        const conv = Store.conversations().find(c => c.rootId === v.thread);
        if (!conv) return false;
        return Store.messages(conv.id).some(m => m && m.role === 'bot' && m.replyTo === v.run);
    }

    const Live = {
        KIND,

        copy() { return held(); },

        merge(theirs) {
            const mine = held();
            const best = pick(mine, theirs);
            if (!best || (mine && best.key === mine.key)) return false;
            Store.write(KEY, { key: best.key, at: Number(best.at) });
            if (ui) this.open().catch(() => { });
            return true;
        },

        ensure() {
            if (held()) return;
            Store.write(KEY, { key: window.NymbotHex.hex(crypto.getRandomValues(new Uint8Array(32))), at: Date.now() });
            if (ui) this.open().catch(() => { });
        },

        start(owner) {
            if (ui) return;
            ui = owner;
            Store.watch(changed);
            document.addEventListener('visibilitychange', () => {
                if (document.hidden) {
                    clearTimeout(helloTimer);
                    if (company()) send({ k: 'bye' });
                } else this.woke();
            });
            window.addEventListener('online', () => this.woke());
            window.addEventListener('pagehide', () => { if (company()) send({ k: 'bye' }); });
            this.open().catch(() => { });
        },

        async open() {
            const own = held();
            if (!own || (keys && keys.secret === own.key)) return;
            const next = await derive(own.key);
            const now = held();
            if (!now || now.key !== next.secret) return;
            if (unsub) unsub();
            keys = next;
            unsub = Relays.subscribe({ kinds: [KIND], authors: [keys.pk], '#p': [keys.pk], since: Math.floor(Date.now() / 1000) - 60 }, receive);
            hello(true);
        },

        stop() {
            if (unsub) unsub();
            unsub = null;
            keys = null;
            peers.clear();
            sent.clear();
            shown.clear();
            clearInterval(timer);
            clearTimeout(helloTimer);
            timer = null;
        },

        woke() {
            if (!keys || quietNow()) return;
            if (owedSync) takeSync();
            if (Date.now() - helloAt > 3000) hello(true);
        },

        get together() { return !!keys && company(); },

        nudge() { if (company()) send({ k: 'sync' }); },

        ended,

        runs() {
            const now = Date.now();
            for (const [id, v] of [...shown]) {
                const over = v.ending ? landed(v) || now - v.ending > LANDING_MS : now - v.at > STALE_MS;
                if (over) shown.delete(id);
            }
            return [...shown.values()];
        }
    };

    window.NymbotLive = Live;
})();
