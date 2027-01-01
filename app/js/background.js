(function () {
    'use strict';

    const HEX = /^[0-9a-f]{64}$/;
    const CHAT_RE = /^[A-Za-z0-9_-]{1,64}$/;
    const MAX_LEGS = 40;
    const MAX_GRANT_CREDITS = 100000;
    const WINDOW_MS = 6 * 3600000;
    const KEEP_MS = WINDOW_MS + 24 * 3600000;
    const SCHED_MS = 90 * 86400000;
    const PROMPT_MAX = 4000;
    const TITLE_MAX = 120;
    const PUSH_WAIT_MS = 4000;
    const RUNS_KEY = 'bg_runs';
    const JOBS_KEY = 'bg_jobs';
    const PICKUP_MS = 5000;
    const SEEN_KEY = 'sched_seen';
    const COLLECTED_KEY = 'sched_collected';
    const WRAP_SKEW_MS = 2 * 86400000;
    const ASK_WAIT_MS = 86400000;
    const LIVE = new Set(['running', 'parked', 'waiting', 'awaiting']);
    const TAKE_LOCK = 'nymbot-bg-take:';

    const Store = () => window.NymbotStore;
    const Api = () => window.NymbotApi;
    const Chat = () => window.NymbotChat;
    const Notify = () => window.NymbotNotify;

    function hex(bytes) {
        return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    async function sha256Hex(text) {
        return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
    }

    function within(promise, ms) {
        return Promise.race([promise, new Promise(r => setTimeout(() => r(null), ms))]);
    }

    function consentText(n) {
        return t('When this is on, Nymbot\'s server keeps a copy of this scheduled prompt and its settings, sealed with a key the server holds, so it can run it at the set time while your app is closed. The server can read it when it runs, the same as any message you send. It spends up to {n} credits per run from your balance. Turning this off, deleting the schedule, or wiping the app deletes the server copy at once.', { n });
    }

    const Background = {
        POLL_MS: 5000,
        EAGER_POLL_MS: 2000,
        EAGER_MS: 20000,
        EAGER_AFTER_MS: 8000,
        LOG_MS: 30000,
        RECLAIM_MS: 10000,
        LEG_TRIES: 3,
        _reclaimAt: new Map(),
        COLLECT_EVERY_MS: 120000,
        _logAt: new Map(),
        _chanDoneAt: new Map(),
        MAX_LEGS,
        _lastCollect: 0,
        _collecting: null,

        eligible(ui, conv) {
            return !!(conv && !conv.anon && !conv.support && !conv.ephemeral);
        },

        paidFor(ui, conv) {
            const media = conv.mediaModel || ui.settings.mediaModel;
            const pro = !!(conv.proModel || ui.settings.proModel || (media && media.proKey));
            const bal = ui.balance || {};
            return Number(pro ? bal.pro : bal.standard) > 0;
        },

        wanted(ui, conv, opts) {
            const held = ui.settings.backgroundJobs;
            if (held === true || held === false) return held;
            const o = opts || {};
            return !!(o.research || o.team || (conv && Chat().reposFor(conv).length));
        },

        budget(ui, turn) {
            const left = ui.continueBudget(turn || {});
            return Number.isFinite(left) ? Math.floor(left) : 0;
        },

        grantFor(ui, conv, turn, opts) {
            const o = opts || {};
            if (!this.wanted(ui, conv, o)) return null;
            if (!this.eligible(ui, conv) || !this.paidFor(ui, conv)) return null;
            if (o.research || o.team) return { maxLegs: MAX_LEGS, follow: true };
            if (this.untilBroke(ui)) return { maxCredits: MAX_GRANT_CREDITS, maxLegs: MAX_LEGS, follow: true };
            const credits = this.budget(ui, turn);
            return credits >= 1 ? { maxCredits: credits, maxLegs: MAX_LEGS, follow: true } : null;
        },

        untilBroke(ui) {
            return (Number(ui.settings.autoContinue) || 0) < 0;
        },

        carriesOn(ui, turn) {
            return this.untilBroke(ui) || this.budget(ui, turn) > 0;
        },

        async grantWithPush(ui, conv, turn, opts) {
            const grant = this.grantFor(ui, conv, turn, opts);
            if (!grant) return null;
            const push = await this.pushFor(conv.id, t('Your task is done'), 'background');
            if (push) grant.notify = push;
            return grant;
        },

        async pushFor(chat, text, kind) {
            const N = Notify();
            if (!N || !CHAT_RE.test(String(chat || '')) || !N.pushSupported() || N.permission() !== 'granted') return null;
            try {
                const subscription = await within(N.subscription(), PUSH_WAIT_MS);
                if (!subscription) return null;
                const base = { env: 'web', subscription, chat, text: String(text || '').slice(0, 80) };
                return kind && typeof N.pushOptions === 'function' ? Object.assign(base, N.pushOptions(kind)) : base;
            } catch (_) {
                return null;
            }
        },

        async askOnce(ui, conv, turn, opts) {
            const o = opts || {};
            const held = ui.settings.backgroundJobs;
            if (held === true || held === false) return held;
            if (this.wanted(ui, conv, o)) return true;
            if (!this.eligible(ui, conv) || !this.paidFor(ui, conv)) return false;
            const own = !!(o.research || o.team);
            const credits = this.budget(ui, turn);
            if (!own && credits < 1) return false;
            const spend = own
                ? t('It spends no more than this task\'s own credit limit and deletes it all when the task ends.')
                : t('It spends up to {n} credits on this task and deletes it all when the task ends.', { n: credits });
            const yes = await ui.ask({
                title: t('Keep long tasks going while the app is closed?'),
                body: t('This task needs more steps than one turn holds. Nymbot\'s server can carry it on by itself, so it finishes even if you close the app. To do that, the server keeps what the next step needs, sealed with a key the server holds, for at most 6 hours: the task\'s saved progress and its settings, including the tokens for the repositories and connectors it uses.')
                    + ' ' + spend + ' ' + t('You can change this at any time in Settings.'),
                confirm: t('Keep going on the server'),
                cancel: t('Keep it on this device')
            });
            ui.saveSettings({ backgroundJobs: !!yes });
            return !!yes;
        },

        runs() {
            const list = Store().read(RUNS_KEY, []);
            return Array.isArray(list) ? list.filter(r => r && HEX.test(String(r.runId || '')) && r.convId) : [];
        },

        keep(rec) {
            const list = this.runs().filter(r => r.runId !== rec.runId);
            list.push(rec);
            Store().write(RUNS_KEY, list.slice(-20));
        },

        forget(runId) {
            const list = this.runs();
            const kept = list.filter(r => r.runId !== runId);
            if (kept.length !== list.length) Store().write(RUNS_KEY, kept);
            this.jobOver(runId);
        },

        jobs() {
            const held = Store().read(JOBS_KEY, null);
            const out = {};
            const now = Date.now();
            for (const [id, j] of Object.entries(held && typeof held === 'object' && !Array.isArray(held) ? held : {})) {
                if (HEX.test(id) && j && typeof j === 'object' && typeof j.convId === 'string' && now < (Number(j.until) || 0) + KEEP_MS) out[id] = j;
            }
            return out;
        },

        jobKnown(rec) {
            const conv = Store().conversation(rec.convId);
            if (!conv || conv.anon || Store().isGhost(conv.id)) return;
            const all = this.jobs();
            all[rec.runId] = { convId: rec.convId, asked: rec.asked || null, at: rec.at, until: rec.until, over: 0 };
            Store().write(JOBS_KEY, all);
        },

        jobOver(runId) {
            const all = this.jobs();
            if (!all[runId] || all[runId].over) return;
            all[runId] = Object.assign({}, all[runId], { over: Date.now() });
            Store().write(JOBS_KEY, all);
        },

        jobsCopy() {
            const all = this.jobs();
            return Object.keys(all).length ? all : null;
        },

        jobsMerge(theirs) {
            const mine = this.jobs();
            const out = Object.assign({}, mine);
            for (const [id, j] of Object.entries(theirs && typeof theirs === 'object' ? theirs : {})) {
                if (!HEX.test(id) || !j || typeof j !== 'object' || typeof j.convId !== 'string') continue;
                const own = out[id];
                if (!own || (Number(j.at) || 0) > (Number(own.at) || 0)) out[id] = j;
                else if ((Number(j.at) || 0) === (Number(own.at) || 0) && j.over && !own.over) out[id] = Object.assign({}, own, { over: j.over });
            }
            if (JSON.stringify(out) === JSON.stringify(mine)) return false;
            Store().write(JOBS_KEY, out);
            return true;
        },

        pickUp(ui) {
            const conv = ui.conv;
            if (!conv || conv.anon || conv.support || window.NymbotIdentity.isRemote || document.visibilityState === 'hidden') return;
            const Live = window.NymbotLive;
            const shown = new Set(Live ? Live.runs().map(v => v.run) : []);
            const together = !!(Live && Live.together);
            const now = Date.now();
            const seen = this._pickSeen || (this._pickSeen = new Map());
            const waits = (id) => {
                if (shown.has(id)) { seen.delete(id); return true; }
                if (!together) return false;
                if (!seen.has(id)) {
                    seen.set(id, now);
                    setTimeout(() => this.pickUp(ui), PICKUP_MS + 100);
                }
                return now - seen.get(id) < PICKUP_MS;
            };
            const mine = new Set(this.runs().map(r => r.runId));
            for (const [runId, j] of Object.entries(this.jobs())) {
                if (j.convId !== conv.id || j.over || mine.has(runId) || ui.isStoppedRun(conv, runId)) continue;
                if ([...ui.turns.values()].some(x => x.runId === runId || (j.asked && x.asked === j.asked)) || waits(runId)) continue;
                const rec = { runId, convId: conv.id, asked: j.asked || null, claimed: [], at: Number(j.at) || now, until: Number(j.until) || now };
                this.keep(rec);
                const turn = ui.beginTurn(conv, t('Nymbot is working'), { asked: rec.asked, runId, resumed: true });
                turn.sent = true;
                turn.adopted = true;
                turn.noCarry = together || !this.untilBroke(ui);
                this.track(ui, turn, rec).catch(() => { }).finally(() => ui.endTurn(turn));
            }
            const R = window.NymbotRuns;
            if (R && R.forConv(ui, conv).some(r => !r.background && !waits(r.replyTo))) ui.recoverReplies(conv, null);
        },

        remember(turn, res) {
            const bg = res && res.background;
            const runId = String((bg && bg.runId) || '');
            if (!HEX.test(runId)) return null;
            const had = this.record(runId);
            const rec = Object.assign({ claimed: [] }, had || {}, {
                runId, convId: turn.convId, asked: turn.asked || (had && had.asked) || null, waiting: false,
                at: had ? Number(had.at) || Date.now() : Date.now(),
                until: Number(bg.until) || (Date.now() + WINDOW_MS)
            });
            this.keep(rec);
            this.jobKnown(rec);
            return rec;
        },

        async follow(ui, turn, res) {
            const rec = this.remember(turn, res);
            if (!rec) return null;
            turn.runId = rec.runId;
            turn.sent = true;
            return this.track(ui, turn, rec);
        },

        mark(ui, turn) {
            turn.background = true;
            turn.legWatch = null;
            ui.stopWatchingTurn(turn);
            this.clearSteps(ui, turn);
            ui.turnStatus(turn, null);
            ui.renderCard(turn);
            this.watchRun(ui, turn);
        },

        clearSteps(ui, turn) {
            turn.steps = [];
            ui.renderProgress(turn);
            if (window.NymbotTasks) window.NymbotTasks.refresh(ui);
        },

        watchRun(ui, turn) {
            if (!HEX.test(String(turn.runId || ''))) return;
            ui.watchTurn(turn, turn.runId, null, {
                quiet: true, run: true,
                via: (send) => (this.anonShown(ui) ? null : send()),
                onMove: () => { turn.eagerUntil = Date.now() + this.EAGER_AFTER_MS; turn.kick = true; },
                onStall: () => { turn.stalled = true; turn.kick = true; }
            });
        },

        legLanded(ui, turn) {
            turn.draft = null;
            ui.dropDraft(turn);
            this.clearSteps(ui, turn);
        },

        unwatchRun(ui, turn) {
            turn.legWatch = null;
            ui.stopWatchingTurn(turn);
            this.clearSteps(ui, turn);
        },

        async wait(turn, ms) {
            const until = Date.now() + ms;
            while (!turn.stopped && !turn.kick && Date.now() < until) {
                await new Promise(r => setTimeout(r, Math.min(250, Math.max(1, until - Date.now()))));
            }
            turn.kick = false;
        },

        gate() {
            const R = window.NymbotRuns;
            return R && R.gate ? R.gate : null;
        },

        anonShown(ui) {
            return !!(ui && ui.conv && ui.conv.anon);
        },

        held(ui) {
            if (this.anonShown(ui)) return true;
            const G = this.gate();
            if (!G || G.ready('nym')) return false;
            G.hold('nym');
            return true;
        },

        async nymRead(ui, send) {
            if (this.anonShown(ui)) return null;
            const G = this.gate();
            if (G) G.stamp('nym');
            try { return await send(); } finally { if (G) G.stamp('nym'); }
        },

        async chanStatus(ui, rec, cc) {
            let res;
            try { res = await this.nymRead(ui, () => Api().call('pm-claim', { run: rec.runId }, { timeout: 15000 })); } catch (_) { return null; }
            if (res === null) return { held: true };
            if (res && res.status === 404) {
                cc.forget(rec.runId);
                return null;
            }
            const data = res && res.status === 200 ? res.data : null;
            if (!data || !Array.isArray(data.wraps)) return null;
            const wraps = data.wraps.filter(w => w && w.wrap && w.wrap.id);
            const tail = wraps.slice(wraps.map(w => w.phase).lastIndexOf('live') + 1);
            const handed = tail.findIndex(w => w.phase === 'done' || w.phase === 'park');
            const done = handed < 0 ? [] : tail.slice(handed + 1).filter(w => w.phase === 'done' || w.phase === 'park')
                .filter((w, i, all) => w.phase === 'done' || i === all.length - 1);
            if (!this._chanWraps) this._chanWraps = new Map();
            for (const w of done) this._chanWraps.set('cw:' + w.wrap.id, w.wrap);
            const running = data.phase === 'bg' || data.phase === 'live';
            if (!running) cc.forget(rec.runId);
            return { state: running ? 'running' : 'done', legs: done.map(w => 'cw:' + w.wrap.id), listed: running, live: data.phase === 'live', carrying: running };
        },

        CHAN_DONE_MS: 60000,

        async chanLegs(ui, rec, cc, row, sealed) {
            const bare = row.state === 'done' && !row.legs.length && !(rec.claimed || []).length;
            if (!cc || !(sealed || rec.chan || bare)) return row;
            const got = await this.chanStatus(ui, rec, cc);
            if (!got || got.held) return got || row;
            if (!rec.chan) {
                rec.chan = true;
                this.keep(rec);
            }
            const out = Object.assign({}, row, { legs: got.legs, live: got.live });
            if (row.state !== 'done' || got.state !== 'running') {
                this._chanDoneAt.delete(rec.runId);
                return out;
            }
            if (!this._chanDoneAt.has(rec.runId)) this._chanDoneAt.set(rec.runId, Date.now());
            if (Date.now() - this._chanDoneAt.get(rec.runId) < this.CHAN_DONE_MS) out.state = 'running';
            return out;
        },

        async status(ui, rec) {
            if (this.held(ui)) return { held: true };
            const cc = Chat().channel ? Chat().channel() : null;
            if (cc && cc.live(rec.runId)) return this.chanStatus(ui, rec, cc);
            try {
                const fresh = Date.now() - (this._logAt.get(rec.runId) || 0) >= this.LOG_MS;
                const live = await this.nymRead(ui, () => Api().call('pm-runs', fresh ? { log: rec.runId } : {}, { timeout: 10000 }));
                if (live === null) return { held: true };
                if (fresh) this._logAt.set(rec.runId, Date.now());
                const runs = live && live.status === 200 && live.data && Array.isArray(live.data.runs) ? live.data.runs : null;
                const hit = runs ? runs.find(r => r && r.replyTo === rec.runId) : null;
                if (hit) {
                    return this.chanLegs(ui, rec, cc,
                        { state: LIVE.has(hit.state) ? hit.state : 'running', legs: this.legIds(hit.legs), listed: true, log: hit.log, plan: hit.plan, carrying: hit.carrying === true },
                        !!(hit.sealed && typeof hit.sealed === 'object'));
                }
                const done = await this.nymRead(ui, () => Api().call('pm-done-since', { since: Math.max(0, (Number(rec.at) || Date.now()) - 60000), log: rec.runId }, { timeout: 10000 }));
                if (done === null) return { held: true };
                const ended = done && done.status === 200 && done.data && Array.isArray(done.data.runs) ? done.data.runs : null;
                const end = ended ? ended.find(r => r && r.replyTo === rec.runId) : null;
                if (end) {
                    return this.chanLegs(ui, rec, cc, {
                        state: String(end.state || ''), legs: this.legIds(end.legs), listed: false, log: end.log, carrying: end.carrying === true,
                        resumeToken: end.resumable && typeof end.resumeToken === 'string' ? end.resumeToken : null
                    }, false);
                }
                return runs || ended ? { state: '', legs: [], listed: false } : null;
            } catch (_) {
                return null;
            }
        },

        legIds(raw) {
            return Array.isArray(raw) ? raw.filter(x => typeof x === 'string' && x && x.length <= 128) : [];
        },

        record(runId) {
            return this.runs().find(r => r.runId === runId) || null;
        },

        unanswered(turn, rec) {
            if (turn.lastReplyId) return false;
            return !Store().messages(turn.convId).some(m => m && m.role === 'bot'
                && ((turn.asked && m.askedBy === turn.asked) || m.replyTo === rec.runId));
        },

        own(turn, runId) {
            if (turn.release) return Promise.resolve(true);
            const locks = navigator.locks;
            if (!locks || typeof locks.request !== 'function') return Promise.resolve(true);
            return new Promise((got) => {
                let asked;
                try {
                    asked = locks.request(TAKE_LOCK + runId, { ifAvailable: true }, (lock) => {
                        if (!lock) { got(false); return null; }
                        return new Promise((free) => { turn.release = free; got(true); });
                    });
                } catch (_) {
                    got(true);
                    return;
                }
                Promise.resolve(asked).catch(() => got(true));
            });
        },

        disown(turn) {
            const free = turn.release;
            turn.release = null;
            if (typeof free === 'function') free();
        },

        async reclaim(ui, turn, rec, first) {
            if (turn.noCarry) return null;
            if (Date.now() - (this._reclaimAt.get(rec.runId) || 0) < this.RECLAIM_MS) return null;
            this._reclaimAt.set(rec.runId, Date.now());
            if (!(await this.own(turn, rec.runId))) return null;
            let res = null;
            try { res = await this.nymRead(ui, () => Api().call('pm-reclaim', { run: rec.runId }, { timeout: 20000 })); } catch (_) { res = null; }
            const data = res && res.status === 200 ? res.data : null;
            if (!data || !(data.failed || data.taken)) this.disown(turn);
            if (!data || turn.stopped) return null;
            if (data.failed) return { end: 'failed' };
            if (data.taken) {
                turn.taken = true;
                turn.ownLeg = !!first;
                if (data.research) turn.takenResearch = true;
            }
            if (data.taken && data.resumeToken) {
                return { end: 'paused', reason: '', next: { truncated: true, resumeToken: String(data.resumeToken), research: !!data.research } };
            }
            return null;
        },

        CARRY_ON_REPLY: 'Still working on this. It carries on from exactly here.',

        quietLeg(next) {
            const bg = next && next.background;
            const text = String((next && next.reply) || '').trim();
            return !!(bg && typeof bg === 'object' && !bg.waiting && bg.runId)
                && !next.ask && !next.proposal && !next.pendingTool && !next.failed
                && (!text || text === this.CARRY_ON_REPLY);
        },

        settledHere(ui, conv, next) {
            if (!next.ask && !next.proposal) return false;
            const id = ui.replyIdFor(next);
            const m = Store().messages(conv.id).find(x => x.id === id);
            const Ask = window.NymbotAsk;
            const Plan = window.NymbotPlan;
            const over = (s) => ['answered', 'skipped', 'approved', 'edited', 'rejected', 'revised'].includes(s);
            return !!(m && ((m.ask && Ask && over(Ask.stateOf(m.ask))) || (m.proposal && Plan && over(Plan.stateOf(m.proposal)))));
        },

        async claimLeg(ui, turn, rec, legId, at) {
            let res;
            const chanWrap = String(legId).startsWith('cw:') && this._chanWraps ? this._chanWraps.get(legId) : null;
            try {
                res = chanWrap
                    ? { status: 200, data: (await Chat().chanData(Store().conversation(rec.convId), chanWrap)) || {} }
                    : await this.nymRead(ui, () => Api().claimRun(legId, { controller: turn.controller }));
            } catch (_) {
                return chanWrap ? { retry: true } : { wait: true };
            }
            if (!res || res.aborted || turn.stopped) return { wait: true };
            const data = res.data || {};
            if (res.status === 202 || data.pending) return { wait: true };
            if (res.status === 404 || data.unknown) return { missing: true };
            if (data.noCredits) return { end: 'nocredits', token: data.resumable && data.resumeToken ? String(data.resumeToken) : null };
            if (data.capExceeded) return { end: 'capexceeded' };
            if (!data.event) return res.status >= 500 || res.status === 0 ? { wait: true } : { skip: true };
            const conv = Store().conversation(rec.convId);
            if (!conv) return { end: 'gone' };
            let next;
            try {
                next = await Chat().settle(conv, data, {
                    anon: false, payer: null, ghost: true, repos: Chat().reposFor(conv), isFresh: true,
                    eventId: null, msgId: null, partWraps: []
                });
            } catch (_) {
                return { retry: true };
            }
            if (turn.stopped) return { wait: true };
            if (next.stopped) return { end: 'stopped' };
            this.legLanded(ui, turn);
            const pausedNow = !!(data.background && data.background.state === 'paused');
            const checkpoint = pausedNow && data.checkpointed === true && !!next.resumeToken && !turn.noCarry
                && ['legs', 'time'].includes(String(data.background.reason || '')) && this.untilBroke(ui);
            const handBack = checkpoint || !!(pausedNow && next.resumeToken && !String(next.reply || '').trim());
            if (handBack) {
                if (turn.noCarry || !(at && at.last)) return { more: true };
                if (!(await this.own(turn, rec.runId)) || turn.stopped) return { wait: true };
                if (!turn.taken) turn.ownLeg = !!(at.first && this.unanswered(turn, rec));
                turn.taken = true;
            } else if (this.quietLeg(next)) {
                if (Array.isArray(next.plan)) turn.plan = next.plan;
                if (next.checkpoint) Chat().rememberBranches(conv, next.checkpoint);
                const quietSpent = ui.chargeFrom(conv, next) || 0;
                if (turn.ownLeg) turn.ownLeg = false;
                else turn.continued = (turn.continued || 0) + quietSpent;
            } else {
                ui.placeLeg(turn, conv, next);
            }
            if (next.failed) return { end: 'failed', next };
            if (this.settledHere(ui, conv, next)) return { more: true };
            if (data.expired === true) return { end: 'expired', next };
            if (next.ask && next.ask.runId) return { end: 'question', next };
            if (next.proposal && next.proposal.runId) return { end: 'question', next, plan: true };
            if (next.background) return { more: true };
            if (next.pendingTool) return { end: 'approval', next };
            const paused = data.background && data.background.state === 'paused' ? String(data.background.reason || '') : '';
            if (checkpoint) return { end: 'paused', reason: paused, next, checkpoint: true };
            if (paused || next.capStopped) return { end: 'paused', reason: paused, next };
            if (next.resumeToken) return { end: 'paused', reason: '', next };
            return { end: 'done', next };
        },

        takePlan(ui, turn, raw) {
            const plan = Chat().planOf ? Chat().planOf(raw) : null;
            if (!plan || !plan.length) return;
            turn.plan = plan;
            ui.renderCard(turn);
            if (window.NymbotTasks) window.NymbotTasks.refresh(ui);
        },

        async track(ui, turn, rec) {
            this.mark(ui, turn);
            const claimed = new Set(rec.claimed || []);
            const tried = new Map();
            const again = (leg) => {
                const n = (tried.get(leg) || 0) + 1;
                tried.set(leg, n);
                return n < this.LEG_TRIES;
            };
            let end = null;
            let misses = 0;
            let idle = 0;
            let stored = false;
            const began = Date.now();
            while (!turn.stopped && !end) {
                const eager = Date.now() - began < this.EAGER_MS || Date.now() < (turn.eagerUntil || 0);
                await this.wait(turn, eager ? Math.min(this.POLL_MS, this.EAGER_POLL_MS) : this.POLL_MS);
                if (turn.stopped) break;
                if (Date.now() > (Number(rec.until) || 0) + KEEP_MS) { end = { end: 'lost' }; break; }
                if (this.record(rec.runId)) stored = true;
                else if (stored) { end = { end: 'over' }; break; }
                const seen = await this.status(ui, rec);
                if (turn.stopped) break;
                if (!seen || seen.held) continue;
                if (window.NymbotTranscripts) window.NymbotTranscripts.server(ui, turn, seen);
                if (!turn.plan) this.takePlan(ui, turn, seen.plan);
                let waiting = false;
                const over = seen.state === 'failed' || seen.state === 'stopped' || seen.state === 'expired';
                const tail = seen.live ? null : seen.legs[seen.legs.length - 1];
                for (const leg of seen.legs) {
                    if (claimed.has(leg)) continue;
                    if (this.anonShown(ui)) { waiting = true; break; }
                    const got = await this.claimLeg(ui, turn, rec, leg, { last: leg === tail, first: claimed.size === 0 });
                    if (turn.stopped) break;
                    if (got.missing && seen.carrying && leg === seen.legs[seen.legs.length - 1]) break;
                    if ((got.wait && !over) || ((got.wait || got.retry || (got.missing && seen.listed)) && again(leg))) {
                        waiting = true;
                        break;
                    }
                    claimed.add(leg);
                    rec.claimed = [...claimed];
                    this.keep(rec);
                    if (got.end) { end = got; break; }
                }
                if (turn.stopped || end || waiting) continue;
                idle = seen.state === 'done' && !seen.legs.length ? idle + 1 : 0;
                if (seen.state === 'expired') end = { end: 'expired' };
                else if (seen.state === 'failed') end = { end: 'failed', token: seen.resumeToken || null };
                else if (seen.state === 'stopped') end = { end: 'stopped' };
                else if (seen.state === 'done' && seen.legs.length) end = { end: 'done' };
                else if (idle >= 2) end = { end: 'over' };
                else if (!seen.state && !seen.listed && ++misses >= 3 && Date.now() > (Number(rec.until) || 0)) end = { end: 'lost' };
                if (!end && turn.stalled && seen.state !== 'done') {
                    turn.stalled = false;
                    end = await this.reclaim(ui, turn, rec, claimed.size === 0 && this.unanswered(turn, rec));
                }
            }
            try {
                if (!turn.stopped) this.unwatchRun(ui, turn);
                if (end && end.end === 'question') {
                    rec.waiting = true;
                    rec.askedAt = Date.now();
                    this.keep(rec);
                } else {
                    this.forget(rec.runId);
                }
                if (end && end.end === 'expired') this.expire(ui, rec, turn);
                if (turn.stopped || !end) return;
                await this.finish(ui, turn, end);
            } finally {
                this.disown(turn);
            }
        },

        async finish(ui, turn, got) {
            switch (got.end) {
                case 'done':
                    turn.outcome = 'done';
                    if (!turn.adopted) ui.runNote(turn, ui.backgroundDoneNote ? ui.backgroundDoneNote(turn) : t('Finished in the background.'));
                    return;
                case 'approval':
                    turn.outcome = 'approval';
                    return;
                case 'question':
                    turn.outcome = got.plan ? 'approval' : 'question';
                    return;
                case 'expired':
                    turn.outcome = 'stopped';
                    return;
                case 'failed':
                case 'lost': {
                    turn.outcome = 'failed';
                    const token = (got.next && got.next.resumeToken) || got.token || null;
                    if (token) this.holdToken(ui, turn, token, !!(turn.takenResearch || turn.research));
                    if (!got.next) ui.runNote(turn, t('That task failed in the background. Nothing more was charged.'));
                    return;
                }
                case 'stopped':
                    turn.outcome = 'stopped';
                    ui.runNote(turn, t('Stopped.'));
                    return;
                case 'nocredits':
                    turn.outcome = 'paused';
                    if (got.token) this.holdToken(ui, turn, got.token, !!(turn.takenResearch || turn.research));
                    ui.runNote(turn, t('Paused in the background: you are out of credits. Top up, then ask it to carry on.'), null,
                        { offer: [ui.chatModel(Store().conversation(turn.convId) || ui.conv || {}).pro ? 'add-pro' : 'add-standard'] });
                    return;
                case 'capexceeded':
                    turn.outcome = 'paused';
                    ui.runNote(turn, t('Paused in the background: carrying on could go past this chat\'s spending cap.'));
                    return;
                case 'gone':
                    return;
                case 'over':
                    if (ui.conv && ui.conv.id === turn.convId) ui.renderMessages({ keep: true });
                    return;
                default:
                    break;
            }
            if (got.reason === 'credits' && this.untilBroke(ui)) {
                await this.finish(ui, turn, { end: 'nocredits', token: (got.next && got.next.resumeToken) || got.token || null });
                return;
            }
            if (got.checkpoint && got.next && got.next.resumeToken && this.untilBroke(ui)) {
                const research = !!(got.next.research || turn.takenResearch || turn.research);
                await ui.continueRun(turn, research && !got.next.research ? Object.assign({}, got.next, { research: true }) : got.next);
                return;
            }
            turn.outcome = 'paused';
            const why = {
                legs: t('Paused: the task took the most steps one background run may take.'),
                credits: t('Paused: the task spent the credit limit it had for running in the background.'),
                time: t('Paused: the task reached the 6-hour limit for running in the background.')
            }[got.reason];
            if (why) ui.runNote(turn, why);
            const next = got.next;
            const own = !!(turn.taken && turn.ownLeg);
            const research = !!(next && (next.research || (turn.taken && (turn.takenResearch || turn.research))));
            if (next && next.resumeToken && got.reason !== 'credits' && (own || (turn.taken && research) || this.budget(ui, turn) > 0)) {
                turn.bgOff = true;
                if (turn.taken) turn.background = false;
                if (own && !(ui.continueBudget(turn) > 0)) turn.manual = true;
                await ui.continueRun(turn, research && !next.research ? Object.assign({}, next, { research: true }) : next);
            } else if (next && next.resumeToken && (!why || got.checkpoint)) {
                if (turn.taken) this.holdToken(ui, turn, next.resumeToken, research);
                if (!why) ui.runNote(turn, t('Paused. Open the chat to carry on.'));
            }
        },

        holdToken(ui, turn, token, research) {
            if (!turn.lastReplyId && turn.asked) {
                const last = Store().messages(turn.convId).filter(m => m && m.role === 'bot' && m.askedBy === turn.asked).pop();
                if (last) turn.lastReplyId = last.id;
            }
            ui.keepResume(turn, token, research);
        },

        expire(ui, rec, turn) {
            const S = Store();
            const conv = S.conversation(rec.convId);
            if (!conv) return;
            for (const m of S.messages(conv.id)) {
                if (m.ask && m.ask.runId === rec.runId && window.NymbotAsk && window.NymbotAsk.stateOf(m.ask) === 'waiting') {
                    window.NymbotAsk.patch(ui, conv.id, m, { state: 'expired' });
                    if (turn && window.NymbotTranscripts) window.NymbotTranscripts.asked(ui, turn, 'expired', m);
                }
                const Plan = window.NymbotPlan;
                if (m.proposal && m.proposal.runId === rec.runId && Plan && Plan.stateOf(m.proposal) === 'waiting') {
                    Plan.patch(ui, conv.id, m, { state: 'expired' });
                    if (turn && window.NymbotTranscripts) window.NymbotTranscripts.planned(ui, turn, 'expired', m);
                }
            }
        },

        async recheck(ui, rec) {
            const seen = await this.status(ui, rec);
            if (seen && seen.held) {
                setTimeout(() => {
                    if (this.runs().some(r => r.runId === rec.runId && r.waiting)) this.recheck(ui, rec).catch(() => { });
                }, this.POLL_MS);
                return;
            }
            if (!seen || !seen.state || seen.state === 'awaiting') return;
            const conv = Store().conversation(rec.convId);
            if (!conv) return;
            rec.waiting = false;
            rec.until = Math.max(Number(rec.until) || 0, Date.now());
            this.keep(rec);
            if ([...ui.turns.values()].some(x => x.runId === rec.runId)) return;
            const turn = ui.beginTurn(conv, t('Carrying on where it left off'), { asked: rec.asked, runId: rec.runId, resumed: true });
            turn.sent = true;
            await this.track(ui, turn, rec).catch(() => { }).finally(() => ui.endTurn(turn));
        },

        answered(ui, conv, m, data) {
            const runId = m.proposal && m.proposal.runId ? m.proposal.runId : m.ask.runId;
            const rec = this.runs().find(r => r.runId === runId)
                || { runId, convId: conv.id, asked: m.askedBy || null, claimed: [], at: Date.now() };
            rec.waiting = false;
            rec.until = Number(data && data.until) || (Date.now() + WINDOW_MS);
            rec.at = Date.now();
            this.keep(rec);
            this.jobKnown(rec);
            const live = [...ui.turns.values()].some(x => x.runId === rec.runId);
            if (live) return;
            const turn = ui.beginTurn(conv, t('Carrying on where it left off'), { asked: rec.asked, runId: rec.runId, resumed: true });
            turn.sent = true;
            if (window.NymbotTranscripts) {
                if (m.proposal && m.proposal.runId === runId) window.NymbotTranscripts.planned(ui, turn, window.NymbotPlan.stageOf(m.proposal), m);
                else window.NymbotTranscripts.asked(ui, turn, m.ask && m.ask.state === 'skipped' ? 'skipped' : 'answered', m);
            }
            this.track(ui, turn, rec).catch(() => { }).finally(() => ui.endTurn(turn));
        },

        resume(ui) {
            const now = Date.now();
            for (const rec of this.runs()) {
                if (rec.waiting) {
                    if (now > (Number(rec.askedAt) || 0) + ASK_WAIT_MS + KEEP_MS) { this.forget(rec.runId); continue; }
                    this.recheck(ui, rec).catch(() => { });
                    continue;
                }
                if (now > (Number(rec.until) || 0) + KEEP_MS) { this.forget(rec.runId); continue; }
                const conv = Store().conversation(rec.convId);
                if (!conv) { this.forget(rec.runId); continue; }
                const live = [...ui.turns.values()].some(x => x.runId === rec.runId || (rec.asked && x.asked === rec.asked));
                if (live) continue;
                const turn = ui.beginTurn(conv, t('Carrying on where it left off'), { asked: rec.asked, runId: rec.runId, resumed: true });
                turn.sent = true;
                this.track(ui, turn, rec).catch(() => { }).finally(() => ui.endTurn(turn));
            }
        },

        schedulesOn(ui) {
            return ui.settings.serverSchedules === true;
        },

        capOf(raw) {
            const n = Number(raw);
            if (n === -1) return -1;
            return n >= 1 && n <= 10000 ? Math.floor(n) : 50;
        },

        dailyCap(ui) {
            return this.capOf(ui.settings.scheduleDailyCap);
        },

        runsOnServer(ui, entry) {
            return !!(entry && entry.server === 'run' && entry.serverSha && this.schedulesOn(ui)
                && (!entry.serverExpiresAt || entry.serverExpiresAt > Date.now()));
        },

        consentText,

        modelFor(ui, entry) {
            const conv = entry.convId ? Store().conversation(entry.convId) : null;
            const model = (conv && conv.proModel) || ui.settings.proModel || null;
            return { conv, model };
        },

        payloadFor(ui, entry, mode) {
            if (mode === 'notify') return JSON.stringify({ repeat: entry.repeat || 'once', nextAt: entry.nextAt });
            const { conv, model } = this.modelFor(ui, entry);
            return JSON.stringify({
                repeat: entry.repeat || 'once',
                nextAt: entry.nextAt,
                prompt: String(entry.prompt || '').slice(0, PROMPT_MAX),
                title: String(entry.title || '').slice(0, TITLE_MAX),
                thread: conv && !conv.anon && HEX.test(String(conv.rootId || '')) ? conv.rootId : '',
                model: model && model.key ? String(model.key) : '',
                tier: model && model.key ? 'pro' : 'standard',
                ask: !!(model && model.key),
                runChanges: entry.runChanges === true,
                lang: window.NymbotI18n.choice
            });
        },

        anonText() {
            return t('Server schedules aren\'t available in anonymous chats; this one runs on this device.');
        },

        async put(ui, entry, mode, cap) {
            const target = entry && entry.convId ? Store().conversation(entry.convId) : null;
            if (target && target.anon) return { error: this.anonText() };
            if (mode === 'run') {
                const { model } = this.modelFor(ui, entry);
                const bal = ui.balance || {};
                if (!(Number(model && model.key ? bal.pro : bal.standard) > 0)) {
                    return { error: t('Server schedules spend your paid balance, which is empty. Top up first.') };
                }
            }
            const chat = CHAT_RE.test(String(entry.convId || '')) ? entry.convId : entry.id;
            const push = await this.pushFor(chat, mode === 'notify' ? t('A scheduled prompt is due') : t('Your scheduled prompt ran'), 'schedule');
            if (mode === 'notify' && !push) {
                return { error: t('Notifications are off for this app, so the server cannot tell you when it is due. Allow notifications first.') };
            }
            const payload = this.payloadFor(ui, entry, mode);
            const sha = await sha256Hex(payload);
            const schedule = {
                id: entry.id,
                mode,
                sha256: sha,
                expiresAt: Date.now() + SCHED_MS - 60000,
                dailyCap: this.dailyCap(ui),
                payload
            };
            if (mode === 'run') schedule.maxCreditsPerRun = cap;
            if (push) schedule.push = push;
            const job = Chat().chanJob ? Chat().chanJob(null) : null;
            let res;
            try {
                res = await Api().call('schedule-put', job ? { schedule, chan: job } : { schedule }, { timeout: 15000 });
            } catch (_) {
                res = { status: 0, data: {} };
            }
            const data = (res && res.data) || {};
            if (res && res.status === 200 && data.ok) {
                const saved = Store().saveSchedule(Object.assign({}, entry, {
                    server: mode, serverCap: mode === 'run' ? cap : null, serverSha: sha,
                    serverExpiresAt: Number(data.expiresAt) || schedule.expiresAt, serverError: '', serverOff: false, serverChan: !!job
                }));
                return { ok: true, entry: saved };
            }
            if (res && res.status === 409 && data.limit) {
                return { error: t('The server keeps up to 10 schedules. Delete one first, or keep this one on this device.') };
            }
            if (!res || !res.status || res.status === 503 || data.unavailable || data.error === 'Unknown action' || res.status >= 500) {
                return { error: t('Server schedules are not available right now, so this one runs only while the app is open.') };
            }
            return { error: t('The server could not take this schedule: {error}', { error: String(data.error || res.status) }) };
        },

        async remove(ui, id) {
            if (!CHAT_RE.test(String(id || ''))) return false;
            try {
                const res = await Api().call('schedule-delete', { id }, { timeout: 15000 });
                return !!(res && res.status === 200);
            } catch (_) {
                return false;
            }
        },

        async recap(ui) {
            if (!this.schedulesOn(ui)) return 0;
            let n = 0;
            for (const s of Store().schedules().filter(x => x.serverSha && x.server === 'run' && !x.serverOff)) {
                const got = await this.put(ui, s, s.server, s.serverCap).catch(() => null);
                if (got && got.ok) n++;
            }
            return n;
        },

        dropServer(entry) {
            return Object.assign({}, entry, { server: null, serverSha: null, serverExpiresAt: 0, serverError: '', serverOff: false });
        },

        async clear(ui) {
            let ok = false;
            try {
                const res = await Api().call('schedule-clear', {}, { timeout: 15000 });
                ok = !!(res && res.status === 200);
            } catch (_) {
                ok = false;
            }
            for (const s of Store().schedules()) {
                if (s.server || s.serverSha) Store().saveSchedule(this.dropServer(s));
            }
            return ok;
        },

        async refresh(ui) {
            if (!this.schedulesOn(ui) || !Store().schedules().some(s => s.serverSha)) return null;
            let res;
            try {
                res = await Api().call('schedule-list', {}, { timeout: 10000 });
            } catch (_) {
                return null;
            }
            if (!res || res.status !== 200 || !res.data || !Array.isArray(res.data.schedules)) return null;
            const held = new Map(res.data.schedules.filter(x => x && typeof x.id === 'string').map(x => [x.id, x]));
            for (const s of Store().schedules()) {
                if (!s.serverSha) continue;
                const there = held.get(s.id);
                if (!there || there.sha256 !== s.serverSha) {
                    Store().saveSchedule(Object.assign(this.dropServer(s), { server: s.server }));
                    continue;
                }
                const off = there.enabled === false;
                if (off !== !!s.serverOff || Number(there.expiresAt) !== Number(s.serverExpiresAt)) {
                    Store().saveSchedule(Object.assign({}, s, { serverOff: off, serverExpiresAt: Number(there.expiresAt) || s.serverExpiresAt }));
                }
            }
            const again = Store().schedules().filter(s => s.serverSha && s.server && !s.serverChan && !s.serverOff);
            if (again.length && Chat().chanReady && await Chat().chanReady() && Chat().chanJob(null)) {
                for (const s of again) this.put(ui, s, s.server, s.serverCap).catch(() => { });
            }
            return res.data;
        },

        seen() {
            const list = Store().read(SEEN_KEY, []);
            return Array.isArray(list) ? list : [];
        },

        async collect(ui, opts) {
            const o = opts || {};
            const Identity = window.NymbotIdentity;
            if (!Identity || !Identity.pubkey) return 0;
            const now = Date.now();
            if (!o.force) {
                if (!Store().schedules().some(s => s.server === 'run')) return 0;
                if (now - this._lastCollect < this.COLLECT_EVERY_MS) return 0;
            }
            if (this._collecting) return this._collecting;
            this._lastCollect = now;
            this._collecting = (async () => {
                const last = Number(Store().read(COLLECTED_KEY, 0)) || (now - 7 * 86400000);
                let events = [];
                try {
                    events = await window.NymbotRelays.fetch({
                        kinds: [1059], '#p': [Identity.pubkey], since: Math.floor((last - WRAP_SKEW_MS) / 1000)
                    }, 6000);
                } catch (_) {
                    events = [];
                }
                let filed = 0;
                for (const ev of events || []) {
                    try {
                        if (await this.file(ui, ev)) filed++;
                    } catch (_) { }
                }
                Store().write(COLLECTED_KEY, now);
                return filed;
            })();
            try { return await this._collecting; } finally { this._collecting = null; }
        },

        async file(ui, ev) {
            const C = window.NymbotConfig;
            const opened = await window.NymbotWire.unwrapBot(ev, null);
            const rumor = opened && opened.rumor;
            if (!rumor || !Array.isArray(rumor.tags)) return false;
            const tag = rumor.tags.find(x => Array.isArray(x) && x[0] === 'nymsched');
            if (!tag || !CHAT_RE.test(String(tag[1] || ''))) return false;
            const id = String(tag[1]);
            const firedAt = Number(tag[2]) || 0;
            const key = id + ':' + firedAt;
            const seen = this.seen();
            if (seen.includes(key)) return false;
            const threadTag = rumor.tags.find(x => Array.isArray(x) && x[0] === 'nymthread');
            const thread = threadTag && HEX.test(String(threadTag[1] || '')) ? String(threadTag[1]) : '';
            const link = Chat().linkOf(rumor, null);
            const entry = Store().schedule(id);
            const S = Store();
            let conv = thread ? S.conversations().find(c => c.rootId === thread && !c.anon) : null;
            if (!conv && entry && entry.convId) conv = S.conversation(entry.convId);
            if (conv && conv.anon) conv = null;
            if (!conv) {
                const patch = { title: (entry && entry.title) || t('Scheduled prompt'), anon: false, workspaceId: null };
                if (thread && !S.conversations().some(c => c.rootId === thread)) patch.rootId = thread;
                conv = ui.newConversation(patch);
            }
            const when = firedAt || (Number(rumor.created_at) * 1000) || Date.now();
            if (link.replyTo && S.messages(conv.id).some(m => m.role === 'bot' && m.replyTo === link.replyTo)) {
                S.write(SEEN_KEY, seen.concat([key]).slice(-200));
                return false;
            }
            const fixed = HEX.test(String(ev.id || '')) && String(ev.id).length >= 32 ? String(ev.id).toLowerCase() : '';
            const asked = {
                id: fixed ? fixed.slice(16, 32) : S.uid(), role: 'self', content: (entry && entry.prompt) || t('A scheduled prompt'),
                scheduled: id, wire: link.replyTo || null, ts: when
            };
            S.addMessage(conv.id, asked);
            const split = Chat().splitThinking(rumor.content || '');
            const Ask = window.NymbotAsk;
            const took = Ask ? Ask.take(split.body) : { text: split.body, ask: null };
            const asks = took.ask && Ask ? Ask.record(took, null, when) : null;
            const Plan = window.NymbotPlan;
            const planned = Plan ? Plan.take(took.ask ? took.text : split.body) : { text: took.ask ? took.text : split.body, plan: null };
            const proposal = planned.plan && Plan ? Plan.record(planned, null, when) : null;
            const modelTag = rumor.tags.find(x => Array.isArray(x) && x[0] === 'model');
            const reply = {
                id: fixed ? fixed.slice(0, 16) : S.uid(), role: 'bot', content: planned.text, thinking: split.thinking || null, ask: asks, proposal,
                model: modelTag ? String(modelTag[1] || '') || null : null,
                replyTo: link.replyTo || null, askedBy: asked.id, scheduled: id, ts: when + 1
            };
            if (window.NymbotTranscripts) {
                window.NymbotTranscripts.scheduled(ui, conv, reply, link.replyTo, (entry && entry.title) || asked.content).catch(() => { });
            }
            ui.placeMessage(conv.id, reply);
            S.write(SEEN_KEY, seen.concat([key]).slice(-200));
            if (entry) {
                S.saveSchedule(Object.assign({}, entry, {
                    lastRunAt: Math.max(Number(entry.lastRunAt) || 0, when), lastConvId: conv.id, runs: (entry.runs || 0) + 1
                }));
            }
            ui.renderList();
            if (ui.conv && ui.conv.id === conv.id) ui.renderMessages({ keep: true });
            return true;
        }
    };

    window.NymbotBackground = Background;
})();
