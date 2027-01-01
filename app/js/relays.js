// Through the worker's proxy when it answers, direct sockets when it does not.
(function () {
    'use strict';

    const C = window.NymbotConfig;
    const Edge = window.NymbotEdge;

    const HELD_MAX = 16;
    const HELD_WAIT_MS = 15000;

    function subId() {
        return 'nb' + Math.random().toString(36).slice(2, 10);
    }

    const Relays = {
        sockets: new Map(),      // url -> WebSocket
        _subs: new Map(),        // subId -> { filter, onEvent }
        _listeners: new Set(),
        _upstream: [],           // relays the proxy says it has
        _direct: false,          // proxy unreachable, on our own sockets
        _tries: 0,
        _timer: null,
        _held: [],

        get connected() {
            if (this.pooled) return this._upstream.length || 1;
            let n = 0;
            for (const ws of this.sockets.values()) if (ws.readyState === 1) n++;
            return n;
        },

        get poolUrl() {
            return C.apiHost ? 'wss://' + C.apiHost + '/api/relay-pool' : null;
        },

        get pooled() {
            const ws = this.poolUrl && this.sockets.get(this.poolUrl);
            return !!(ws && ws.readyState === 1);
        },

        onStatus(fn) { this._listeners.add(fn); },

        _emit() {
            for (const fn of this._listeners) { try { fn(this.connected, C.relays.length); } catch (_) { } }
        },

        connect() {
            if (!this._direct && this._openPool()) return;
            this._connectDirect();
        },

        _connectDirect() {
            for (const url of C.relays) this._open(url);
        },

        /// The proxy speaks relay frames, so it is one more entry in `sockets`.
        _openPool() {
            const url = this.poolUrl;
            if (!url) return false;
            const live = this.sockets.get(url);
            if (live && (live.readyState === 0 || live.readyState === 1)) return true;
            let ws;
            try { ws = new WebSocket(url); } catch (_) { return false; }
            this.sockets.set(url, ws);
            this._upstream = [];
            let up = false;
            const bail = setTimeout(() => { if (!up) { try { ws.close(); } catch (_) { } } }, 8000);
            ws.addEventListener('open', () => {
                up = true;
                clearTimeout(bail);
                this._tries = 0;
                try { ws.send(JSON.stringify(['RELAYS', { critical: C.relays }])); } catch (_) { }
                for (const [id, sub] of this._subs) {
                    try { ws.send(JSON.stringify(['REQ', id, sub.filter])); } catch (_) { }
                }
                this._retireDirect();
                this._emit();
                this._flushHeld();
            });
            ws.addEventListener('message', (m) => {
                let data;
                try { data = JSON.parse(m.data); } catch (_) { return; }
                if (!Array.isArray(data)) return;
                if (data[0] === 'POOL:STATUS') {
                    this._upstream = (data[1] && data[1].connected) || [];
                    this._emit();
                    return;
                }
                if (data[0] === 'EVENT') {
                    const sub = this._subs.get(data[1]);
                    if (sub && data[2]) { try { sub.onEvent(data[2], url); } catch (_) { } }
                }
            });
            ws.addEventListener('close', () => {
                clearTimeout(bail);
                if (this.sockets.get(url) === ws) this.sockets.delete(url);
                this._upstream = [];
                if (up) Edge.networkChanged();
                else Edge.recover().catch(() => { });
                this._emit();
                this._fallBack();
            });
            ws.addEventListener('error', () => { try { ws.close(); } catch (_) { } });
            return true;
        },

        _fallBack() {
            this._direct = true;
            this._connectDirect();
            this._retryPool();
        },

        _retryPool() {
            if (this._timer || this.pooled) return;
            const wait = Math.min(15000 * Math.pow(2, this._tries++), 120000);
            this._timer = setTimeout(() => {
                this._timer = null;
                if (this.pooled) return;
                this._direct = false;
                if (!this._openPool()) this._fallBack();
            }, wait + Math.random() * 4000);
        },

        _retireDirect() {
            this._direct = false;
            const keep = this.poolUrl;
            for (const [u, ws] of [...this.sockets]) {
                if (u === keep) continue;
                this.sockets.delete(u);
                ws._retired = true;
                try { ws.close(); } catch (_) { }
            }
        },

        _open(url) {
            if (this.sockets.has(url)) {
                const existing = this.sockets.get(url);
                if (existing.readyState === 0 || existing.readyState === 1) return;
            }
            let ws;
            try { ws = new WebSocket(url); } catch (_) { return; }
            this.sockets.set(url, ws);
            ws.addEventListener('open', () => {
                this._emit();
                for (const [id, sub] of this._subs) {
                    try { ws.send(JSON.stringify(['REQ', id, sub.filter])); } catch (_) { }
                }
                this._flushHeld();
            });
            ws.addEventListener('message', (m) => {
                let data;
                try { data = JSON.parse(m.data); } catch (_) { return; }
                if (!Array.isArray(data)) return;
                if (data[0] === 'EVENT') {
                    const sub = this._subs.get(data[1]);
                    if (sub && data[2]) { try { sub.onEvent(data[2], url); } catch (_) { } }
                }
            });
            ws.addEventListener('close', () => {
                if (this.sockets.get(url) === ws) this.sockets.delete(url);
                this._emit();
                if (ws._retired || this.pooled) return;
                // Staggered to avoid a synchronized reconnect stampede.
                setTimeout(() => this._open(url), 4000 + Math.random() * 6000);
            });
            ws.addEventListener('error', () => { try { ws.close(); } catch (_) { } });
        },

        /// One acceptance is enough for the worker to find the wrap.
        publish(event, timeoutMs) {
            const open = [...this.sockets.entries()].filter(([, ws]) => ws.readyState === 1);
            if (open.length === 0) return this._hold(event, timeoutMs);
            const need = this.pooled ? 1 : Math.min(2, open.length);
            return new Promise((resolve) => {
                let accepted = 0;
                let settled = false;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    for (const [, ws] of open) ws.removeEventListener('message', onMessage);
                    resolve(accepted);
                };
                const onMessage = (m) => {
                    let data;
                    try { data = JSON.parse(m.data); } catch (_) { return; }
                    if (Array.isArray(data) && data[0] === 'OK' && data[1] === event.id && data[2] !== false) {
                        accepted++;
                        // The proxy sends one OK per event however many relays took it.
                        if (accepted >= need) finish();
                    }
                };
                for (const [, ws] of open) {
                    ws.addEventListener('message', onMessage);
                    try { ws.send(JSON.stringify(['EVENT', event])); } catch (_) { }
                }
                setTimeout(finish, timeoutMs || 4000);
            });
        },

        cast(event) {
            let sent = false;
            const frame = JSON.stringify(['EVENT', event]);
            for (const ws of this.sockets.values()) {
                if (ws.readyState !== 1) continue;
                try { ws.send(frame); sent = true; } catch (_) { }
            }
            return sent;
        },

        _hold(event, timeoutMs) {
            return new Promise((resolve) => {
                if (this._held.length >= HELD_MAX) {
                    const oldest = this._held.shift();
                    clearTimeout(oldest.timer);
                    oldest.resolve(0);
                }
                const item = { event, timeoutMs, resolve, timer: null };
                item.timer = setTimeout(() => {
                    const i = this._held.indexOf(item);
                    if (i !== -1) this._held.splice(i, 1);
                    resolve(0);
                }, HELD_WAIT_MS);
                this._held.push(item);
            });
        },

        _flushHeld() {
            const list = this._held.splice(0);
            for (const item of list) {
                clearTimeout(item.timer);
                this.publish(item.event, item.timeoutMs).then(item.resolve);
            }
        },

        fetchFrom(urls, filter, timeoutMs) {
            if (!C.apiHost) return Promise.resolve([]);
            const list = Array.from(new Set((urls || []).filter(u => typeof u === 'string' && /^wss:\/\//i.test(u)))).slice(0, 8);
            if (!list.length) return Promise.resolve([]);
            return new Promise((resolve) => {
                const found = new Map();
                const opened = [];
                let done = 0;
                let settled = false;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    for (const ws of opened) { try { ws.close(); } catch (_) { } }
                    resolve([...found.values()]);
                };
                const timer = setTimeout(finish, timeoutMs || 6000);
                const id = subId();
                const give = () => { if (++done >= list.length) finish(); };
                const dial = (url) => {
                    let ws;
                    try {
                        ws = new WebSocket('wss://' + C.apiHost + '/api/relay?relay=' + encodeURIComponent(url));
                    } catch (_) { return give(); }
                    opened.push(ws);
                    let over = false;
                    const end = () => { if (over) return; over = true; give(); };
                    ws.addEventListener('open', () => {
                        try { ws.send(JSON.stringify(['REQ', id, filter])); } catch (_) { }
                    });
                    ws.addEventListener('message', (m) => {
                        let data;
                        try { data = JSON.parse(m.data); } catch (_) { return; }
                        if (!Array.isArray(data) || data[1] !== id) return;
                        if (data[0] === 'EVENT' && data[2] && data[2].id) found.set(data[2].id, data[2]);
                        else if (data[0] === 'EOSE') end();
                    });
                    ws.addEventListener('error', end);
                    ws.addEventListener('close', end);
                };
                for (const url of list) dial(url);
            });
        },

        publishTo(urls, event, timeoutMs) {
            const list = Array.from(new Set((urls || []).filter(u => typeof u === 'string' && /^wss:\/\//i.test(u))));
            if (!list.length) return Promise.resolve(0);
            return new Promise((resolve) => {
                const opened = [];
                let accepted = 0;
                let done = 0;
                let settled = false;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    for (const ws of opened) { try { ws.close(); } catch (_) { } }
                    resolve(accepted);
                };
                const timer = setTimeout(finish, timeoutMs || 6000);
                const give = () => { if (++done >= list.length) finish(); };
                const dial = (url) => {
                    let ws;
                    const via = C.apiHost ? 'wss://' + C.apiHost + '/api/relay?relay=' + encodeURIComponent(url) : url;
                    try { ws = new WebSocket(via); } catch (_) { return give(); }
                    opened.push(ws);
                    let over = false;
                    const end = () => { if (over) return; over = true; give(); };
                    ws.addEventListener('open', () => {
                        try { ws.send(JSON.stringify(['EVENT', event])); } catch (_) { end(); }
                    });
                    ws.addEventListener('message', (m) => {
                        let data;
                        try { data = JSON.parse(m.data); } catch (_) { return; }
                        if (!Array.isArray(data) || data[0] !== 'OK' || data[1] !== event.id) return;
                        if (data[2] === true) accepted++;
                        end();
                    });
                    ws.addEventListener('error', end);
                    ws.addEventListener('close', end);
                };
                for (const url of list) dial(url);
            });
        },

        async fetchEach(urls, filter, timeoutMs) {
            const list = Array.from(new Set((urls || []).filter(u => typeof u === 'string' && /^wss:\/\//i.test(u))));
            const chunks = [];
            for (let i = 0; i < list.length; i += 8) chunks.push(list.slice(i, i + 8));
            const found = await Promise.all([this.fetch(filter, timeoutMs)]
                .concat(chunks.map((chunk) => this.fetchFrom(chunk, filter, timeoutMs))));
            const seen = new Map();
            for (const events of found) {
                for (const ev of events || []) if (ev && ev.id) seen.set(ev.id + ':' + ev.sig, ev);
            }
            return [...seen.values()];
        },

        _opened(ms) {
            return new Promise((resolve) => {
                const until = Date.now() + ms;
                const look = () => {
                    if ([...this.sockets.values()].some((ws) => ws.readyState === 1)) return resolve(true);
                    if (Date.now() >= until) return resolve(false);
                    setTimeout(look, 100);
                };
                look();
            });
        },

        fetch(filter, timeoutMs) {
            const open = [...this.sockets.entries()].filter(([, ws]) => ws.readyState === 1);
            if (open.length === 0) {
                if (![...this.sockets.values()].some((ws) => ws.readyState === 0)) return Promise.resolve([]);
                return this._opened(Math.min(timeoutMs || 4000, 4000)).then((up) => (up ? this.fetch(filter, timeoutMs) : []));
            }
            return new Promise((resolve) => {
                const id = subId();
                const found = new Map();
                let settled = false;
                let eose = 0;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    for (const [, ws] of open) {
                        ws.removeEventListener('message', onMessage);
                        try { ws.send(JSON.stringify(['CLOSE', id])); } catch (_) { }
                    }
                    resolve([...found.values()]);
                };
                const onMessage = (m) => {
                    let data;
                    try { data = JSON.parse(m.data); } catch (_) { return; }
                    if (!Array.isArray(data) || data[1] !== id) return;
                    if (data[0] === 'EVENT' && data[2] && data[2].id) found.set(data[2].id, data[2]);
                    else if (data[0] === 'EOSE' && ++eose >= open.length) finish();
                };
                for (const [, ws] of open) {
                    ws.addEventListener('message', onMessage);
                    try { ws.send(JSON.stringify(['REQ', id, filter])); } catch (_) { }
                }
                setTimeout(finish, timeoutMs || 4000);
            });
        },

        subscribe(filter, onEvent) {
            const id = subId();
            this._subs.set(id, { filter, onEvent });
            for (const [, ws] of this.sockets) {
                if (ws.readyState === 1) {
                    try { ws.send(JSON.stringify(['REQ', id, filter])); } catch (_) { }
                }
            }
            return () => {
                this._subs.delete(id);
                for (const [, ws] of this.sockets) {
                    if (ws.readyState === 1) {
                        try { ws.send(JSON.stringify(['CLOSE', id])); } catch (_) { }
                    }
                }
            };
        }
    };

    window.NymbotRelays = Relays;
})();
