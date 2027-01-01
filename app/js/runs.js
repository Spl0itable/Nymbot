(function () {
    'use strict';

    const POLL_MS = 5000;
    const ENDED_GRACE_MS = 60000;
    const ENDED_KEEP_MS = 3600000;
    const RESUME_MS = 60000;
    const HEX = /^[0-9a-f]{64}$/;
    const STEER_MAX = 2000;
    const HERE_MAX = 200;
    const HERE_KEEP_MS = 48 * 3600 * 1000;
    const STEER_KEEP_MS = 2 * 3600 * 1000;
    const KINDS = new Set(['chat', 'research', 'team', 'repo', 'connector', 'server-run', 'media', 'compare']);
    const STATES = new Set(['running', 'parked', 'waiting']);

    const $ = (id) => document.getElementById(id);
    const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    };
    const Api = () => window.NymbotApi;
    const Store = () => window.NymbotStore;
    const Chat = () => window.NymbotChat;

    let remote = [];
    const steered = new Map();
    let timer = null;
    let polling = null;
    let checking = null;
    const followers = new Set();
    const ended = new Map();
    let settleTimer = null;
    let lastPoll = 0;
    const laterTimers = { nym: null, anon: null };
    const laterAt = { nym: 0, anon: 0 };
    let watching = false;

    function clip(v, max) {
        return String(v == null ? '' : v).replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
    }

    function clean(raw) {
        if (!raw || typeof raw !== 'object' || !HEX.test(String(raw.replyTo || '')) || raw.state === 'awaiting') return null;
        const plan = Chat() && Chat().planOf ? Chat().planOf(raw.plan) : null;
        return {
            replyTo: String(raw.replyTo),
            thread: typeof raw.thread === 'string' ? raw.thread : '',
            kind: KINDS.has(raw.kind) ? raw.kind : 'chat',
            label: clip(raw.label, 120),
            progress: clip(raw.progress, 200),
            plan: plan && plan.length ? plan : null,
            branches: window.NymbotGitRun ? window.NymbotGitRun.branchSteps(raw.branches) : [],
            state: STATES.has(raw.state) ? raw.state : 'running',
            background: raw.background === true,
            carrying: raw.carrying === true,
            startedAt: Number(raw.startedAt) || 0,
            updatedAt: Number(raw.updatedAt) || 0,
            sealed: raw.sealed && typeof raw.sealed === 'object' && typeof raw.sealed.label === 'string' && typeof raw.sealed.progress === 'string'
                ? { label: raw.sealed.label.slice(0, 8192), progress: raw.sealed.progress.slice(0, 131072) } : null
        };
    }

    async function unseal(list, conv) {
        const out = [];
        for (const r of list) {
            if (!r.sealed || !Chat() || typeof Chat().runSealed !== 'function') { out.push(r); continue; }
            gate.stamp(gate.sideOf(conv));
            const o = await Chat().runSealed(conv, r.replyTo, r.sealed);
            if (o && o.ended) {
                ended.set(r.replyTo, Date.now());
                continue;
            }
            if (o) {
                const plan = Chat().planOf ? Chat().planOf(o.plan) : null;
                Object.assign(r, { label: clip(o.label, 120) || r.label, progress: clip(o.progress, 200) || r.progress, plan: plan && plan.length ? plan : r.plan });
            }
            out.push(r);
        }
        return out;
    }

    function signerFor(conv) {
        const Anon = window.NymbotAnon;
        if (!conv || !conv.anon || !Anon) return null;
        const payer = Anon.forConv(conv);
        return payer ? Anon.signer(payer) : null;
    }

    function convForThread(thread) {
        const list = Store().conversations();
        if (thread) return list.find(c => c.rootId === thread) || null;
        return null;
    }

    function localRunIds(ui) {
        const ids = new Set();
        for (const turn of ui.turns.values()) if (turn.runId) ids.add(turn.runId);
        return ids;
    }

    function others(ui) {
        const mine = localRunIds(ui);
        return streamed(remote).filter(r => !mine.has(r.replyTo));
    }

    function streamed(list) {
        const Live = window.NymbotLive;
        const views = Live ? Live.runs() : [];
        if (!views.length) return list;
        const byId = new Map(list.map(r => [r.replyTo, r]));
        for (const v of views) {
            const seen = byId.get(v.run) || {
                replyTo: v.run, thread: v.thread, kind: v.team ? 'team' : v.research ? 'research' : 'chat',
                label: '', state: 'running', updatedAt: v.at, sealed: null
            };
            const plan = Chat() && Chat().planOf ? Chat().planOf(v.plan) : null;
            byId.set(v.run, Object.assign({}, seen, {
                progress: v.label || seen.progress || '',
                plan: plan && plan.length ? plan : seen.plan || null,
                branches: window.NymbotGitRun ? window.NymbotGitRun.branchSteps(v.branches) : [],
                background: v.background,
                startedAt: v.startedAt || seen.startedAt || 0,
                stream: v
            }));
        }
        return [...byId.values()];
    }

    function endedHere(r) {
        const now = Date.now();
        for (const [k, at] of [...ended]) if (now - at > ENDED_KEEP_MS) ended.delete(k);
        const at = ended.get(r.replyTo);
        if (!at) return false;
        return (r.state !== 'running' && !r.carrying) || now - at < ENDED_GRACE_MS;
    }

    const hereRuns = new Set();

    function hereHeld() {
        const held = Store().read('runs_here', []);
        const now = Date.now();
        return (Array.isArray(held) ? held : []).filter(x => x && HEX.test(String(x.run || '')) && now - (Number(x.at) || 0) < HERE_KEEP_MS);
    }

    function startedHere(convId, run) {
        const id = String(run || '');
        if (!HEX.test(id) || hereRuns.has(id)) return;
        hereRuns.add(id);
        if (hereRuns.size > HERE_MAX) hereRuns.delete(hereRuns.values().next().value);
        const conv = Store().conversation(convId);
        if (!conv || conv.anon || Store().isGhost(convId)) return;
        const kept = hereHeld().filter(x => x.run !== id);
        kept.push({ run: id, at: Date.now() });
        Store().write('runs_here', kept.slice(-HERE_MAX));
    }

    function elsewhere(conv, r) {
        if (!r || r.background || !conv || conv.anon || Store().isGhost(conv.id)) return false;
        return !hereRuns.has(r.replyTo) && !hereHeld().some(x => x.run === r.replyTo);
    }

    function settled(turn) {
        const id = turn && turn.runId;
        if (!HEX.test(String(id || ''))) return;
        ended.set(id, Date.now());
        remote = remote.filter(r => r.replyTo !== id);
    }

    function reconcile(ui) {
        if (!others(ui).length) {
            clearTimeout(settleTimer);
            settleTimer = null;
            return;
        }
        if (settleTimer) return;
        settleTimer = setTimeout(() => {
            settleTimer = null;
            if (document.visibilityState === 'hidden' || !others(ui).length) return;
            poll(ui).catch(() => { });
        }, api.RECONCILE_MS);
    }

    function resumed(ui) {
        if (document.visibilityState === 'hidden') return;
        if (!others(ui).length && Date.now() - lastPoll < RESUME_MS) return;
        poll(ui).catch(() => { });
    }

    function watch(ui) {
        if (watching) return;
        watching = true;
        document.addEventListener('visibilitychange', () => resumed(ui));
        window.addEventListener('online', () => resumed(ui));
    }

    function entries(ui) {
        const out = [];
        for (const turn of ui.turns.values()) {
            if (turn.quiet) continue;
            const conv = Store().conversation(turn.convId);
            const q = Store().messages(turn.convId).find(m => m.id === turn.asked);
            out.push({
                key: 'local:' + turn.id,
                run: turn.id,
                convId: turn.convId,
                chat: conv ? (conv.title || t('New chat')) : t('Unknown chat'),
                label: q ? clip(q.content, 120) : ui.cardLabel(turn),
                progress: ui.cardLabel(turn),
                plan: turn.plan || null,
                branches: turn.branches || [],
                startedAt: turn.startedAt,
                steer: !!(turn.runId && turn.sent && !turn.slot && !turn.waiting)
            });
        }
        for (const r of others(ui)) {
            const conv = convForThread(r.thread);
            out.push({
                key: 'remote:' + r.replyTo,
                run: 'remote:' + r.replyTo,
                convId: conv ? conv.id : null,
                chat: conv ? (conv.title || t('New chat')) : t('Unknown chat'),
                label: r.label,
                progress: r.progress,
                plan: r.plan,
                branches: r.branches || [],
                startedAt: r.startedAt,
                steer: true,
                remote: true,
                background: !!r.background
            });
        }
        const local = out.filter(e => !e.remote).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
        return local.concat(out.filter(e => e.remote));
    }

    function anonOpen(ui) {
        return ui.conv && ui.conv.anon ? ui.conv : null;
    }

    function spread() {
        const top = Math.max(0, Number(api.ANON_SPREAD_MS) || 0);
        if (!top) return 0;
        return Math.floor(top * (crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296));
    }

    function jitterTop() {
        return Math.max(0, Number(Api() && Api().JITTER_MS) || 0);
    }

    const gate = {
        at: { nym: 0, anon: 0 },
        due: { nym: 0, anon: 0 },
        sock: 0,
        sockAt: 0,
        sideOf(conv) { return conv && conv.anon ? 'anon' : 'nym'; },
        other(side) { return side === 'anon' ? 'nym' : 'anon'; },
        busy(side, now) { return !!this.due[side] && now < this.due[side] + api.ANON_GAP_MS; },
        shown(side) {
            const ui = window.NymbotUI;
            return this.sideOf(ui && ui.conv) === side;
        },
        settle(side, now) {
            if (this.due[side] && this.due[side] <= now && !this.shown(side)) this.due[side] = 0;
        },
        release(side, due) {
            if (due && this.due[side] === due) this.due[side] = 0;
        },
        ready(side) {
            const now = Date.now();
            const o = this.other(side);
            this.settle(o, now);
            return now - this.at[o] >= api.ANON_GAP_MS && !this.busy(o, now) && !(this.due[side] > now) && !this.near(now);
        },
        near(t) {
            const gap = Math.max(0, Number(api.ANON_GAP_MS) || 0);
            return [this.sockAt, this.sock].some((x) => x && Math.abs(t - x) < gap);
        },
        hold(side) {
            const now = Date.now();
            if (this.due[side] > now) return this.due[side];
            const o = this.other(side);
            this.settle(o, now);
            if (this.busy(o, now)) return 0;
            const gap = Math.max(0, Number(api.ANON_GAP_MS) || 0);
            let at = Math.max(now, this.at[o]) + gap + spread();
            for (const x of [this.sockAt, this.sock]) if (x && at + jitterTop() > x - gap && at < x + gap) at = x + gap + spread();
            this.due[side] = at;
            return at;
        },
        slot() {
            const now = Date.now();
            const gap = Math.max(0, Number(api.ANON_GAP_MS) || 0);
            let from = Math.max(now, this.at.nym, this.at.anon);
            for (const side of ['nym', 'anon']) {
                this.settle(side, now);
                if (this.due[side] && now < this.due[side] + gap) from = Math.max(from, this.due[side]);
            }
            this.sock = from + gap + jitterTop() + spread();
            return this.sock - now;
        },
        free() {
            const now = Date.now();
            const gap = Math.max(0, Number(api.ANON_GAP_MS) || 0);
            return ['nym', 'anon'].every((side) => {
                this.settle(side, now);
                return now - this.at[side] >= gap && !(this.due[side] && Math.abs(now - this.due[side]) < gap);
            });
        },
        acted(side, late) {
            this.stamp(side);
            if (!late) return;
            this.sockAt = Date.now();
            this.sock = 0;
        },
        stamp(side) {
            const now = Date.now();
            this.at[side] = Math.max(this.at[side], now);
            if (this.due[side] && now >= this.due[side]) this.due[side] = 0;
        }
    };

    function chanHooks(nymKey, shownKey) {
        const sideOf = (u) => (u === nymKey() ? 'nym' : 'anon');
        return {
            shown: (u) => !!u && u === shownKey(),
            slot: () => gate.slot(),
            ready: () => gate.free(),
            acted: (u, late) => gate.acted(sideOf(u), late)
        };
    }

    function later(ui, side) {
        const due = gate.hold(side);
        const now = Date.now();
        const theirs = gate.due[gate.other(side)];
        const wait = due ? due - now : (theirs > now ? theirs - now : api.ANON_GAP_MS + spread());
        if (laterTimers[side]) {
            if (laterAt[side] <= now + wait + Math.max(0, Number(api.ANON_SPREAD_MS) || 0)) return;
            clearTimeout(laterTimers[side]);
        }
        laterAt[side] = now + wait;
        laterTimers[side] = setTimeout(() => {
            laterTimers[side] = null;
            const open = anonOpen(ui);
            if (document.visibilityState !== 'hidden' && (side === 'anon' ? open : (!open && followers.size))) poll(ui).catch(() => { });
            else gate.release(side, due);
        }, Math.max(0, wait));
    }

    async function poll(ui) {
        const Identity = window.NymbotIdentity;
        if (!Identity || !Identity.pubkey) return remote;
        if (polling) return polling;
        watch(ui);
        const open = anonOpen(ui);
        const side = open ? 'anon' : 'nym';
        if (!gate.ready(side)) {
            later(ui, side);
            if (open) checkSteers(ui).catch(() => { });
            return remote;
        }
        lastPoll = Date.now();
        polling = (async () => {
            if (open) await readAnon(ui, open);
            else await readNym();
            remote = remote.filter(r => !endedHere(r));
            render(ui, side);
            reconcile(ui);
            checkSteers(ui).catch(() => { });
            pickUp(ui);
            return remote;
        })();
        try { return await polling; } finally { polling = null; }
    }

    async function pollNym(ui) {
        const Identity = window.NymbotIdentity;
        if (!Identity || !Identity.pubkey || polling || anonOpen(ui)) return false;
        if (!gate.ready('nym')) {
            gate.hold('nym');
            return false;
        }
        await poll(ui);
        return true;
    }

    function nymBusy(ui, except) {
        let n = 0;
        for (const turn of ui.turns.values()) {
            if (turn.quiet || turn.id === except) continue;
            const conv = Store().conversation(turn.convId);
            if (!(conv && conv.anon)) n++;
        }
        return n + others(ui).filter(r => !r.anon).length;
    }

    async function readNym() {
        let mine = null;
        gate.stamp('nym');
        try {
            const res = await Api().liveRuns(null, {});
            gate.stamp('nym');
            if (res.status === 200 && res.data && Array.isArray(res.data.runs)) {
                mine = await unseal(res.data.runs.map(clean).filter(Boolean).slice(0, 20), null);
                gate.stamp('nym');
                for (const r of mine) {
                    for (const b of r.branches) {
                        try { Chat().rememberBranchStep(b, null, null); } catch (_) { }
                    }
                }
            } else if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
                mine = [];
            }
        } catch (_) { }
        remote = mine != null ? mine : remote.filter(r => !r.anon);
    }

    async function readAnon(ui, open) {
        const signer = HEX.test(String(open.rootId || '')) ? signerFor(open) : null;
        let theirs = null;
        if (signer) {
            try {
                await Api().jitter();
                if (!gate.ready('anon')) {
                    later(ui, 'anon');
                    return;
                }
                gate.stamp('anon');
                const res = await Api().liveRuns(open.rootId, { signer });
                gate.stamp('anon');
                if (res.status === 200 && res.data && Array.isArray(res.data.runs)) {
                    theirs = await unseal(res.data.runs.map(clean).filter(r => r && r.thread === open.rootId).slice(0, 20), open);
                    gate.stamp('anon');
                    for (const r of theirs) {
                        for (const b of r.branches) {
                            try { Chat().rememberBranchStep(b, open); } catch (_) { }
                        }
                    }
                }
            } catch (_) { }
        }
        const anon = theirs != null ? theirs.map(r => Object.assign(r, { anon: true }))
            : remote.filter(r => r.anon && signer && r.thread === open.rootId);
        remote = remote.filter(r => !r.anon).concat(anon);
    }

    function inView(ui, s) {
        return s.signer ? !!(ui.conv && ui.conv.id === s.convId) : !(ui.conv && ui.conv.anon);
    }

    function watched() {
        const now = Date.now();
        for (const [id, s] of [...steered]) if (now - s.at > STEER_KEEP_MS) steered.delete(id);
        return [...steered].filter(([, s]) => s.remote);
    }

    async function checkSteers(ui) {
        if (checking) return checking;
        checking = (async () => {
            const live = new Set(remote.map(r => r.replyTo));
            for (const id of localRunIds(ui)) live.add(id);
            const groups = new Map();
            for (const [id, s] of watched()) {
                if (live.has(s.runId) || !inView(ui, s)) continue;
                if (!groups.has(s.signer)) groups.set(s.signer, []);
                groups.get(s.signer).push(id);
            }
            const offers = new Map();
            for (const [signer, ids] of groups) {
                const side = signer ? 'anon' : 'nym';
                if (!gate.ready(side)) continue;
                let res;
                try {
                    gate.stamp(side);
                    res = await Api().steerStatus(ids.slice(0, 20), { signer });
                    gate.stamp(side);
                } catch (_) {
                    continue;
                }
                const states = res && res.status === 200 && res.data && res.data.states;
                if (!states || typeof states !== 'object') continue;
                for (const id of ids.slice(0, 20)) {
                    const got = steered.get(id);
                    if (!got) continue;
                    if (states[id] === 'pending' || states[id] == null) {
                        got.tries = (got.tries || 0) + 1;
                        if (got.tries >= 6) steered.delete(id);
                        continue;
                    }
                    steered.delete(id);
                    if (states[id] !== 'missed') continue;
                    const key = got.convId || '';
                    if (!offers.has(key)) offers.set(key, []);
                    offers.get(key).push(got.text);
                }
            }
            for (const [convId, texts] of offers) {
                const conv = convId ? Store().conversation(convId) : null;
                await offer(ui, conv, texts.join('\n\n'), t('That request has finished'));
            }
        })();
        try { await checking; } finally { checking = null; }
    }

    function render(ui, side) {
        if (window.NymbotTranscripts) window.NymbotTranscripts.remote(ui, remote, side);
        renderCount(ui);
        if (window.NymbotTasks) window.NymbotTasks.refresh(ui);
        const sheet = $('modalRunning');
        if (sheet && !sheet.hidden) renderSheet(ui);
        if (typeof ui.mountRemoteCards === 'function') ui.mountRemoteCards();
        if (ui.conv && forConv(ui, ui.conv).length && !followers.has('chat')) follow(ui, 'chat', true, true);
    }

    let idleTimer = null;
    let idleDelay = 0;

    function idleWatch(ui) {
        if (idleTimer && idleDelay <= api.CHAT_IDLE_MS) return;
        clearTimeout(idleTimer);
        const tick = () => {
            idleTimer = null;
            if (!ui.conv || ui.conv.anon) return;
            if (document.visibilityState !== 'hidden' && !followers.size && Date.now() - lastPoll >= api.CHAT_IDLE_MS) {
                poll(ui).catch(() => { });
            }
            idleDelay = api.CHAT_IDLE_MS;
            idleTimer = setTimeout(tick, idleDelay);
        };
        idleDelay = api.CHAT_IDLE_MS;
        idleTimer = setTimeout(tick, idleDelay);
    }

    function pickUp(ui) {
        const B = window.NymbotBackground;
        if (B && B.pickUp) B.pickUp(ui);
    }

    function chatOpened(ui, fromAnon) {
        if (typeof ui.mountRemoteCards === 'function') ui.mountRemoteCards();
        setTimeout(() => pickUp(ui), 0);
        idleWatch(ui);
        if (document.visibilityState === 'hidden') return;
        if (fromAnon || Date.now() - lastPoll < api.CHAT_OPEN_MS) {
            if (ui.conv && forConv(ui, ui.conv).length) follow(ui, 'chat', true, true);
            return;
        }
        poll(ui).catch(() => { });
    }

    function renderCount(ui) {
        const node = $('runningCount');
        if (!node) return;
        const n = entries(ui).length;
        node.textContent = n ? String(n) : '';
    }

    function visible(name, ui) {
        if (name === 'steers') return watched().some(([, s]) => inView(ui, s));
        if (name === 'tasks') return !!(window.NymbotTasks && window.NymbotTasks.isOpen);
        if (name === 'sheet') { const s = $('modalRunning'); return !!(s && !s.hidden); }
        if (name === 'chat') return !!(ui.conv && forConv(ui, ui.conv).length);
        return false;
    }

    function follow(ui, name, on, quiet) {
        if (on) followers.add(name); else followers.delete(name);
        if (on && !quiet) poll(ui).catch(() => { });
        if (timer || !followers.size) return;
        const tick = () => {
            for (const f of [...followers]) if (!visible(f, ui)) followers.delete(f);
            if (!followers.size) { timer = null; return; }
            poll(ui).catch(() => { }).then(() => { timer = setTimeout(tick, POLL_MS); });
        };
        timer = setTimeout(tick, POLL_MS);
    }

    function forConv(ui, conv) {
        if (!conv || !conv.rootId) return [];
        return others(ui).filter(r => r.thread === conv.rootId);
    }

    function age(ts) {
        if (!ts) return '';
        const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
        if (mins < 1) return t('just now');
        if (mins < 60) return t('{n} min', { n: mins });
        return t('{n} h', { n: Math.floor(mins / 60) });
    }

    function renderSheet(ui) {
        const box = $('runningList');
        if (!box) return;
        box.innerHTML = '';
        const list = entries(ui);
        if (!list.length) {
            box.appendChild(el('p', 'hint', t('Nothing is running right now.')));
            return;
        }
        for (const e of list) {
            const row = el('div', 'running-row');
            const main = el('div', 'running-main');
            main.appendChild(el('span', 'running-chat', e.chat));
            if (e.label) {
                const label = el('span', 'running-label', e.label);
                label.dir = 'auto';
                main.appendChild(label);
            }
            const progress = e.progress;
            const when = e.remote && e.background ? [t('In the background'), age(e.startedAt)].filter(Boolean).join(' · ') : age(e.startedAt);
            const bits = [progress, when].filter(Boolean);
            if (bits.length) main.appendChild(el('span', 'running-meta', bits.join(' · ')));
            for (const b of e.branches || []) main.appendChild(el('span', 'running-meta', t('Working on branch {branch}', { branch: b.branch })));
            row.appendChild(main);
            const actions = el('div', 'running-actions');
            const add = (text, act, data) => {
                const b = el('button', 'btn btn-small btn-ghost', text);
                b.type = 'button';
                b.dataset.act = act;
                Object.assign(b.dataset, data);
                actions.appendChild(b);
            };
            if (e.convId) add(t('Open'), 'running-open', { key: e.key });
            if (e.steer) add(t('Add instructions'), 'run-steer', { run: e.run });
            add(t('Stop'), 'run-stop', { run: e.run });
            actions.lastElementChild.classList.add('btn-danger-text');
            row.appendChild(actions);
            box.appendChild(row);
        }
    }

    function open(ui) {
        renderSheet(ui);
        ui.openModal('modalRunning');
        follow(ui, 'sheet', true);
    }

    function openRun(ui, key) {
        const e = entries(ui).find(x => x.key === key);
        if (!e || !e.convId) return;
        const conv = Store().conversation(e.convId);
        if (!conv) return;
        ui.closeModals();
        ui.open(conv);
        if (e.remote) {
            ui.showAsked(conv.id, e.run.slice(7));
            return;
        }
        const turn = ui.turnById(e.run);
        const m = turn && Store().messages(conv.id).find(x => x.id === turn.asked);
        if (m && m.wire) ui.showAsked(conv.id, m.wire);
    }

    async function cancel(ui, conv, runId, signer) {
        if (!HEX.test(String(runId || ''))) return null;
        const res = await Api().cancelRun(runId, { signer: signer || null, conv });
        return res && res.status === 200 ? res.data : null;
    }

    async function stopRemote(ui, runId, gone) {
        const r = others(ui).find(x => x.replyTo === runId);
        const conv = r ? convForThread(r.thread) : null;
        const same = !!(r && conv && !!r.anon === !!conv.anon);
        remote = remote.filter(x => x.replyTo !== runId);
        ended.set(runId, Date.now());
        render(ui);
        if (typeof ui.stoppedRun === 'function') ui.stoppedRun(runId, same ? conv : null);
        if (same && !gone && typeof ui.keepStoppedBranches === 'function') ui.keepStoppedBranches(conv, null, null, runId).catch(() => { });
        if (r && (!r.anon || same)) await cancel(ui, same ? conv : null, runId, null).catch(() => null);
        if (!gone) ui.toast(t('Stopped.'));
    }

    async function askSteer(ui) {
        const text = await ui.ask({
            title: t('Add instructions'),
            body: t('Nymbot passes this to the running request at its next step. It does not change what the request can spend.'),
            area: true,
            placeholder: t('For example: also cover the pricing'),
            confirm: t('Send to this request')
        });
        return text == null ? null : String(text).trim();
    }

    async function deliver(ui, conv, runId, signer, text, far, sealed) {
        if (!text) return;
        if (text.length > STEER_MAX) {
            ui.toast(t('That is too long. Instructions can be up to 2,000 characters.'));
            return;
        }
        let res;
        const signedBy = signer || signerFor(conv);
        try {
            res = await Api().steerRun(runId, text, sealed ? { signer: signedBy, conv, sealed: true } : { signer: signedBy, conv });
        } catch (_) {
            res = { status: 0, data: {} };
        }
        if (res.status === 200 && res.data && res.data.ok) {
            if (window.NymbotTranscripts) window.NymbotTranscripts.steered(runId, text, conv ? conv.id : null);
            if (typeof res.data.id === 'string' && res.data.id) {
                steered.set(res.data.id, { text, convId: conv ? conv.id : null, runId, signer: signedBy, remote: !!far, at: Date.now() });
                if (steered.size > 50) steered.delete(steered.keys().next().value);
                if (far) follow(ui, 'steers', true);
            }
            ui.toast(t('Passed on. It applies at the next step.'));
            return;
        }
        if (res.status === 413) {
            ui.toast(t('That is too long. Instructions can be up to 2,000 characters.'));
            return;
        }
        if (res.status === 429 || res.status === 0 || res.status >= 500) {
            ui.toast(t('Could not pass that on. Try again in a moment.'));
            return;
        }
        const late = res.status === 409 && res.data && res.data.final === true;
        await offer(ui, conv, text, late ? t('That request is already writing its answer') : t('That request has finished'));
    }

    async function offer(ui, conv, text, title) {
        const go = await ui.ask({
            title,
            body: t('Send your instructions as a new message instead?'),
            confirm: t('Send as a message')
        });
        if (!go) return;
        const target = conv ? (Store().conversation(conv.id) || conv) : ui.conv;
        if (!target) return;
        if (!ui.conv || ui.conv.id !== target.id) ui.open(target);
        await ui.send(text, target, { attachments: [] });
    }

    async function missed(ui, conv, ids) {
        const texts = [];
        for (const id of Array.isArray(ids) ? ids : []) {
            const got = steered.get(id);
            if (!got) continue;
            steered.delete(id);
            texts.push(got.text);
        }
        if (!texts.length) return;
        await offer(ui, conv, texts.join('\n\n'), t('That request has finished'));
    }

    async function steer(ui, turn) {
        if (!turn || !turn.runId) return;
        const text = await askSteer(ui);
        if (!text) return;
        const conv = Store().conversation(turn.convId);
        await deliver(ui, conv, turn.runId, turn.signer, text);
    }

    async function steerRemote(ui, runId) {
        if (!remote.some(x => x.replyTo === runId)) await poll(ui).catch(() => { });
        const own = [...ui.turns.values()].find(x => x.runId === runId);
        if (own) { await steer(ui, own); return; }
        const r = others(ui).find(x => x.replyTo === runId);
        const conv = r ? convForThread(r.thread) : null;
        if (r && r.anon && !conv) return;
        const text = await askSteer(ui);
        if (!text) return;
        if (!r && anonOpen(ui)) { await offer(ui, null, text, t('That request has finished')); return; }
        await deliver(ui, conv, runId, null, text, true, !!(r && r.sealed));
    }

    const api = {
        RECONCILE_MS: 30000,
        CHAT_IDLE_MS: 30000,
        CHAT_OPEN_MS: 15000,
        ANON_GAP_MS: 120000,
        ANON_SPREAD_MS: 180000,
        gate,
        chanHooks,
        poll,
        pollNym,
        nymBusy,
        settled,
        startedHere,
        elsewhere,
        follow,
        forConv,
        chatOpened,
        entries,
        renderCount,
        render,
        open,
        openRun,
        cancel,
        stopRemote,
        steer,
        steerRemote,
        missed,
        checkSteers,
        get remote() { return remote.slice(); }
    };

    window.NymbotRuns = api;
})();
