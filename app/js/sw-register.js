(function () {
    'use strict';

    const VERSION_URL = '/app/version.json';
    const SHELL_URL = '/app/';
    const KEY = 'nymbot_update_reloads';
    const KEEP = 12;
    const CHECK_MS = 30 * 60 * 1000;
    const CHECK_MIN_MS = 15000;
    const FRESH_MS = 10000;
    const SHOWN_MS = 3000;
    const ANSWER_MS = 20000;
    const HOLD_MS = 10 * 60 * 1000;
    const BACKOFF = [10000, 30000, 60000, 300000];
    const STAMP = /^[0-9a-f]{6,64}$/;
    const SHELL = /<meta name="nymbot-build" content="([0-9a-f]{6,64})">/;
    const OPEN = '.modal:not([hidden]), .dialog:not([hidden]), .palette:not([hidden]), .menu:not([hidden]),'
        + ' .scrim:not([hidden]), .viewer:not([hidden]), .artifact-panel:not([hidden]), .signer-wait:not([hidden]), dialog[open]';
    const GATES = '.gate:not([hidden])';
    const SIGNING = '#gateBusy:not([hidden]), #gateImport:not([hidden]), #gateRemote:not([hidden])';
    const FIELDS = 'input, textarea, [contenteditable]';
    const ACTIONS = '.toast:not([hidden]) button';
    const NOT_TEXT = /^(?:button|submit|reset|checkbox|radio|range|color|file|image|hidden)$/i;
    const INPUTS = ['keydown', 'pointerdown', 'mousedown', 'touchstart', 'touchmove', 'wheel', 'input', 'compositionstart', 'paste', 'contextmenu'];

    function wanted(s) {
        return typeof s.remote === 'string' && STAMP.test(s.remote) && s.remote !== s.loaded ? s.remote : '';
    }

    function step(n) {
        return BACKOFF[Math.min(Math.max(n, 0), BACKOFF.length - 1)];
    }

    function size(x) {
        if (!x) return 0;
        return typeof x.size === 'number' ? x.size : (x.length || 0);
    }

    function kept(holder) {
        const map = holder && holder._ghosts;
        if (!map || typeof map.forEach !== 'function') return false;
        let found = false;
        map.forEach((list) => { if (size(list)) found = true; });
        return found;
    }

    function shown(node) {
        return !node || typeof node.getClientRects !== 'function' || node.getClientRects().length > 0;
    }

    function typed(node) {
        if (!node) return false;
        const tag = String(node.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea') {
            if (node.readOnly || node.disabled) return false;
            if (tag === 'input' && NOT_TEXT.test(node.type || '')) return false;
            const value = String(node.value || '');
            return !!value && value !== String(node.defaultValue || '');
        }
        if (node.isContentEditable) return !!String(node.textContent || '').replace(/\u200b/g, '').trim();
        return false;
    }

    function picker(node) {
        return !!node && String(node.tagName || '').toLowerCase() === 'input' && String(node.type || '').toLowerCase() === 'file';
    }

    function any(selector, test) {
        let list = [];
        try { list = Array.from(document.querySelectorAll(selector) || []); } catch (_) { list = []; }
        return list.some(test);
    }

    const Update = {
        loaded: '',
        remote: null,
        reg: null,
        controlled: false,
        _remoteAt: 0,
        _shownAt: 0,
        _touched: false,
        _checkedAt: 0,
        _asking: null,
        _fails: 0,
        _failedAt: 0,
        _retry: null,
        _waits: 0,
        _why: '',
        _chooserAt: 0,
        _drag: 0,
        _dragAt: 0,
        _typed: new WeakMap(),
        _reloading: false,
        _shell: '',
        _shellAt: 0,
        _proving: null,

        wanted,

        composed() {
            const input = document.getElementById('input');
            if (!input) return false;
            const compose = window.NymbotCompose;
            let text = '';
            try { text = compose && typeof compose.readText === 'function' ? compose.readText(input) : input.textContent; } catch (_) { text = input.textContent; }
            return !!String(text || '').replace(/\u200b/g, '').trim();
        },

        filled(now) {
            return any(FIELDS, (node) => {
                if (!node || node.id === 'input' || !typed(node)) return false;
                if (shown(node)) return true;
                const at = this._typed.get(node);
                return !!at && now - at < HOLD_MS;
            });
        },

        gated(hidden) {
            return any(GATES, (gate) => {
                if (!shown(gate)) return false;
                if (gate.id === 'vaultGate') {
                    const busy = document.getElementById('vaultGateBusy');
                    return !!busy && !busy.hidden;
                }
                if (gate.id === 'gate') return !hidden || any(SIGNING, shown);
                return true;
            });
        },

        unlocked() {
            const vault = window.NymbotVault;
            if (!vault) return false;
            try { return !!vault.enabled() && !vault.locked(); } catch (_) { return true; }
        },

        busy(now) {
            const at = now === undefined ? Date.now() : now;
            const ui = window.NymbotUI;
            if (ui) {
                if (size(ui.turns) || size(ui._preparing) || ui._typeFinish) return 'turn';
                if (size(ui.attachments) || size(ui._held)) return 'upload';
                if (ui.editing || ui.quote || ui.dictation) return 'draft';
                if (ui._toastCommit) return 'toast';
                if (ui._working > 0) return 'work';
            }
            if (kept(window.NymbotStore) || kept(window.NymbotArtifacts)) return 'ghost';
            const ask = window.NymbotAsk;
            const plan = window.NymbotPlan;
            if ((ask && size(ask.drafts)) || (plan && size(plan.drafts))) return 'draft';
            if (this.composed() || this.filled(at)) return 'draft';
            const sync = window.NymbotSync;
            if (sync && (sync._timer || sync._running)) return 'sync';
            if (any(ACTIONS, shown)) return 'toast';
            if (this._chooserAt && at - this._chooserAt < HOLD_MS) return 'chooser';
            if (this._drag > 0 && at - this._dragAt < HOLD_MS) return 'drag';
            if (any(OPEN, shown)) return 'open';
            if (any('audio, video', (m) => !m.paused && !m.ended)) return 'media';
            const speech = window.speechSynthesis;
            if (speech && speech.speaking) return 'media';
            const picked = typeof window.getSelection === 'function' ? window.getSelection() : null;
            if (picked && picked.isCollapsed === false && String(picked)) return 'selection';
            return '';
        },

        blocked(now) {
            if (navigator.onLine === false) return 'offline';
            if (this.unlocked()) return 'vault';
            const hidden = document.visibilityState === 'hidden';
            const why = this.busy(now);
            if (why) return why;
            if (this.gated(hidden)) return 'gate';
            if (hidden) return '';
            return !this._touched && !!this._shownAt && now - this._shownAt < SHOWN_MS ? '' : 'visible';
        },

        reloads() {
            try {
                const list = JSON.parse(sessionStorage.getItem(KEY) || '[]');
                return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : null;
            } catch (_) {
                return null;
            }
        },

        mark(id) {
            const list = this.reloads();
            if (!list || list.includes(id)) return false;
            list.push(id);
            try {
                sessionStorage.setItem(KEY, JSON.stringify(list.slice(-KEEP)));
                return (this.reloads() || []).includes(id);
            } catch (_) {
                return false;
            }
        },

        rest() {
            clearTimeout(this._retry);
            this._retry = null;
            this._waits = 0;
            this._why = '';
        },

        wait(why, ms) {
            if (why !== this._why) {
                this.rest();
                this._why = why;
            }
            if (!this._retry) {
                const delay = ms > 0 ? Math.min(ms, step(BACKOFF.length)) : step(this._waits);
                this._waits++;
                this._retry = setTimeout(() => {
                    this._retry = null;
                    this.attempt();
                }, delay);
            }
            return why;
        },

        quiet(now) {
            if (!this._fails || now < this._failedAt) return 0;
            const left = this._failedAt + step(this._fails - 1) - now;
            return left > 0 ? Math.min(left, step(BACKOFF.length)) : 0;
        },

        attempt(confirmed) {
            if (this._reloading) return 'reloading';
            const id = wanted(this);
            const done = id ? this.reloads() : null;
            if (!id || !done || done.includes(id)) {
                this.rest();
                return id ? 'done' : 'current';
            }
            const now = Date.now();
            const why = this.blocked(now);
            if (why) return this.wait(why);
            if (this.settling()) return this.wait('worker');
            const fresh = confirmed === true || (!!this._remoteAt && now >= this._remoteAt && now - this._remoteAt < FRESH_MS);
            if (!fresh) {
                const left = this.quiet(now);
                if (left > 0) return this.wait('network', left);
                if (!this._asking) {
                    this.ask().then((answered) => {
                        if (answered) this.attempt(true);
                        else this.wait('network', this.quiet(Date.now()) || step(0));
                    });
                }
                return 'confirm';
            }
            if (!(this._shell === id && now >= this._shellAt && now - this._shellAt < FRESH_MS)) {
                if (!this._proving) {
                    this._proving = this.shell().then((got) => got, () => '').then((got) => {
                        this._proving = null;
                        if (!got || got !== wanted(this)) {
                            this.wait('shell');
                            return;
                        }
                        this._shell = got;
                        this._shellAt = Date.now();
                        this.attempt(true);
                    });
                }
                return 'shell';
            }
            this.rest();
            if (!this.mark(id)) return 'done';
            this._reloading = true;
            location.reload();
            return 'reload';
        },

        settling() {
            const reg = this.reg;
            return !!(reg && (reg.installing || reg.waiting));
        },

        async shell() {
            const stop = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = setTimeout(() => { if (stop) stop.abort(); }, ANSWER_MS);
            try {
                const here = String(location.pathname || '') + String(location.search || '');
                const resp = await fetch(here || SHELL_URL, { cache: 'reload', credentials: 'same-origin', signal: stop ? stop.signal : undefined });
                if (!resp || !resp.ok) return '';
                const found = SHELL.exec(String(await resp.text()));
                return found ? found[1] : '';
            } catch (_) {
                return '';
            } finally {
                clearTimeout(timer);
            }
        },

        async latest() {
            const stop = typeof AbortController === 'function' ? new AbortController() : null;
            const timer = setTimeout(() => { if (stop) stop.abort(); }, ANSWER_MS);
            try {
                const resp = await fetch(VERSION_URL, { cache: 'no-store', credentials: 'same-origin', signal: stop ? stop.signal : undefined });
                if (!resp || resp.status >= 500) return null;
                if (!resp.ok) return '';
                const doc = await resp.json().catch(() => null);
                return doc && typeof doc.build === 'string' && STAMP.test(doc.build) ? doc.build : '';
            } catch (_) {
                return null;
            } finally {
                clearTimeout(timer);
            }
        },

        ask() {
            if (this._asking) return this._asking;
            this._asking = this.latest().then((remote) => remote, () => null).then((remote) => {
                this._asking = null;
                const now = Date.now();
                if (remote === null) {
                    this._fails++;
                    this._failedAt = now;
                    return false;
                }
                this._fails = 0;
                this.remote = remote;
                this._remoteAt = remote ? now : 0;
                return true;
            });
            return this._asking;
        },

        check(force, pageOnly) {
            const now = Date.now();
            const soon = !force && !!this._checkedAt && now >= this._checkedAt && now - this._checkedAt < CHECK_MIN_MS;
            if (soon || navigator.onLine === false || this.quiet(now) > 0) return Promise.resolve(this.attempt());
            this._checkedAt = now;
            return this.ask().then((answered) => {
                const state = this.attempt();
                const reg = this.reg;
                if (answered && !pageOnly && (state === 'current' || state === 'done') && reg && typeof reg.update === 'function') {
                    try { Promise.resolve(reg.update()).catch(() => { }); } catch (_) { }
                }
                return state;
            });
        },

        controllerChanged() {
            if (this.controlled) this.check(true);
            this.controlled = true;
        },

        seen(fresh) {
            this._shownAt = Date.now();
            if (!fresh) return;
            this._touched = false;
            this.rest();
            this.check(false);
        },

        touched(e) {
            this._touched = true;
            const node = e && e.type === 'input' ? e.target : null;
            if (node && typeof node === 'object') this._typed.set(node, Date.now());
        },

        dragged(e) {
            this._touched = true;
            const type = e ? e.type : '';
            if (type === 'dragenter') this._drag++;
            else if (type === 'dragleave') this._drag = Math.max(0, this._drag - 1);
            else if (type === 'dragover') this._drag = Math.max(1, this._drag);
            else this._drag = 0;
            this._dragAt = Date.now();
        },

        watch() {
            const meta = document.querySelector('meta[name="nymbot-build"]');
            const stamp = meta ? String(meta.getAttribute('content') || '') : '';
            this.loaded = STAMP.test(stamp) ? stamp : '';
            const quiet = { capture: true, passive: true };
            for (const type of INPUTS) window.addEventListener(type, (e) => this.touched(e), quiet);
            for (const type of ['dragenter', 'dragover', 'dragleave', 'drop', 'dragend']) window.addEventListener(type, (e) => this.dragged(e), quiet);
            window.addEventListener('click', (e) => { if (e && picker(e.target)) this._chooserAt = Date.now(); }, quiet);
            for (const type of ['change', 'cancel']) window.addEventListener(type, (e) => { if (e && picker(e.target)) this._chooserAt = 0; }, quiet);
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') {
                    this.seen(true);
                    return;
                }
                this.rest();
                this.attempt();
            });
            window.addEventListener('pageshow', (e) => this.seen(!!(e && e.persisted)));
            setInterval(() => this.check(false), CHECK_MS);
            const sw = navigator.serviceWorker;
            if (sw) {
                this.controlled = !!sw.controller;
                sw.addEventListener('controllerchange', () => this.controllerChanged());
                sw.addEventListener('message', () => { this._touched = true; });
            }
            window.addEventListener('load', () => {
                this.seen(false);
                if (!sw) {
                    this.check(false, true);
                    return;
                }
                Promise.resolve()
                    .then(() => sw.register('/app/sw.js', { scope: '/app/' }))
                    .then((reg) => { this.reg = reg || null; }, () => { })
                    .then(() => this.check(false, true));
            });
        }
    };

    window.NymbotUpdate = Update;
    Update.watch();
})();
