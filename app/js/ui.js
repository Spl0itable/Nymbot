(function () {
    'use strict';

    const C = window.NymbotConfig;
    const Store = window.NymbotStore;
    const Identity = window.NymbotIdentity;
    const Relays = window.NymbotRelays;
    const PQ = window.NymbotPQ;
    const Api = window.NymbotApi;
    const Anon = window.NymbotAnon;
    const Chat = window.NymbotChat;

    const NON_SETTING_CONTROLS = new Set(['langSelect', 'importPicker', 'setAiConsent']);
    const FREE_LOCKED_CHIPS = ['chipModel', 'chipGit', 'chipServerRuns', 'chipSiteCheck', 'chipConnectors', 'chipEffort',
        'chipResearch', 'chipTeam', 'chipWeb', 'chipAnon', 'chipCompare'];
    const FREE_LOCKED_ACTS = new Set(['open-models', 'open-repos', 'toggle-server-runs', 'open-site-check', 'open-connectors',
        'cycle-effort', 'toggle-research', 'open-team', 'toggle-web', 'open-anon', 'open-compare']);
    const FREE_LOCKED_COMMANDS = new Set(['web', 'model', 'compare', 'anon', 'git', 'repo', 'effort',
        'research', 'image', 'video', 'speak', 'review']);

    const LEG_GAP_MS = 3500;
    const CARRY_FRESH_MS = 27 * 60 * 1000;
    const SHOWN_STEP = 120;
    const CONTEXT_FULL = 70;
    const REPORT_TOPIC = 'Report reply';
    const REPORT_QUOTE_MAX = 1500;
    const LEG_GAP_JITTER_MS = 1500;
    const LEG_STALL_WAITS_MS = [8000, 20000, 45000];
    const NOTICE_EVERY_MS = 15 * 60 * 1000;
    const DELETED_NOTICE_KEY = 'nymbot_deleted_notice';
    const NOTICE_MIN_GAP_MS = 60 * 1000;
    const NOTICE_KEEP = 200;
    const REPLY_PIN_MARGIN = 8;
    const VIEW_HIGHLIGHT_MAX = 400000;
    const MD = window.NymbotMarkdown;
    const QR = window.NymbotQR;
    const Nip46 = window.NymbotNip46;
    const Avatar = window.NymbotAvatar;
    const Attach = window.NymbotAttach;
    const Blossom = window.NymbotBlossom;
    const Sync = window.NymbotSync;
    const Ngit = window.NymbotNgit;
    const Bots = window.NymbotBots;
    const Commands = window.NymbotCommands;
    const Speech = window.NymbotSpeech;
    const Exporter = window.NymbotExport;
    const Icons = window.NymbotIcons;
    const Profile = window.NymbotProfile;
    const Artifacts = window.NymbotArtifacts;
    const GitApi = window.NymbotGitApi;
    const Free = window.NymbotFree;
    const Caps = window.NymbotCaps;
    const Mention = window.NymbotMention;
    const PicEdit = window.NymbotPicEdit;
    const Research = window.NymbotResearch;
    const Team = window.NymbotTeam;
    const GitRun = window.NymbotGitRun;
    const ServerRun = window.NymbotServerRun;
    const Notify = window.NymbotNotify;
    const Background = window.NymbotBackground;
    const PrWatch = window.NymbotPrWatch;
    const Rewind = window.NymbotRewind;
    const KB = window.NymbotKeyBackup;
    const Support = window.NymbotSupport;
    const SUPPORT_MAX = 2000;
    const SUPPORT_HIDDEN_ACTS = new Set(['rename-chat', 'fork-chat', 'open-system', 'open-tags', 'open-stats', 'open-caps', 'share-chat']);
    const NT = () => window.NostrTools;

    /// Never abbreviated: every digit of money stays.
    const num = (v) => window.NymbotI18n.count(v);
    const NOMINAL_TURN_IN = 3000;
    const EST_TYPICAL_OUT = 400;
    const EST_LONG_OUT = 1600;
    const MEDIA_FILTERS = ['image', 'video', 'speech'];
    const INVOICE_KEPT_MS = 24 * 60 * 60 * 1000;
    const POPULAR_MAKERS = ['anthropic', 'openai', 'google', 'xai', 'deepseek', 'meta', 'mistralai', 'qwen', 'moonshotai'];

    const CREDIT_PRESETS = { standard: [25, 50, 100, 250, 500], pro: [5, 10, 25, 50, 100] };
    const CREDIT_DEFAULT = 50;

    const creditAmount = (v) => {
        const n = Number(v) || 0;
        if (Number.isInteger(n)) return num(n);
        if (n > 0 && n < 0.01) return '<0.01';
        return window.amount(n, 2);
    };

    const $ = (id) => document.getElementById(id);
    const el = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    };
    const named = (node, value, fallback) => {
        node.textContent = value || fallback;
        node.toggleAttribute('data-i18n-skip', !!value);
        return node;
    };
    const titled = (value, fallback) => {
        $('chatTitle').replaceChildren(named(el('span'), value, fallback));
    };

    const SHARE_CACHE = 'nymbot-share-v1';
    const SHARE_SEARCH_ABOVE = 6;
    const SHARE_MAX_FILES = 10;

    const shareLabel = (raw) => {
        let name = String(raw || '').split(/[\\/]/).pop();
        name = name.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
        name = name.trim().replace(/^\.+/, '').trim();
        if (name.length > 120) {
            const dot = name.lastIndexOf('.');
            const ext = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : '';
            name = name.slice(0, 120 - ext.length) + ext;
        }
        return name || 'shared';
    };

    // How far to look for the epoch an account's announced key sits at.
    const PQ_EPOCH_SCAN = 12;

    const CAP_WAIT_POLL_MS = 15000;
    const STOPPED_BRANCH_WAIT_MS = 120000;
    const STOPPED_BRANCH_HELD_MS = 600000;
    const STOPPED_KEEP_MS = 2 * 3600 * 1000;

    const MODIFIER = /Mac|iPhone|iPad/.test(navigator.platform || '') ? 'Cmd' : 'Ctrl';

    const shortcuts = () => [
        { keys: [MODIFIER, 'K'], what: t('Command palette') },
        { keys: [MODIFIER, 'Shift', 'F'], what: t('Search every chat') },
        { keys: [MODIFIER, 'F'], what: t('Find in this chat') },
        { keys: [MODIFIER, 'Shift', 'O'], what: t('New chat') },
        { keys: [MODIFIER, 'B'], what: t('Show or hide the chat list — bold, while writing') },
        { keys: [MODIFIER, '\\'], what: t('Show or hide the sidebar') },
        { keys: [MODIFIER, 'I'], what: t('Italic, while writing') },
        { keys: [MODIFIER, 'E'], what: t('Code, while writing') },
        { keys: [MODIFIER, 'Shift', 'E'], what: t('Code block, while writing') },
        { keys: [MODIFIER, 'Enter'], what: t('Send, whatever the Enter setting is') },
        { keys: [MODIFIER, 'Shift', ';'], what: t('Copy the last reply') },
        { keys: [MODIFIER, 'Shift', 'S'], what: t('Ask the last question again') },
        { keys: [MODIFIER, 'Shift', 'M'], what: t('Pick a model') },
        { keys: [MODIFIER, 'Shift', 'G'], what: t('Repositories') },
        { keys: [MODIFIER, 'Shift', 'P'], what: t('Prompt library') },
        { keys: ['Shift', 'Esc'], what: t('Stop every reply in this chat') },
        { keys: ['\u2191'], what: t('Edit your last message, from an empty composer') },
        { keys: ['Esc'], what: t('Close whatever is open') },
        { keys: ['?'], what: t('Commands, typed at the start of a message') }
    ];

    const starters = () => [
        { title: t('Explain something'), body: t('Explain how compound interest works, with a simple example.') },
        { title: t('Work in a repo'), body: t('Read the repositories I connected and tell me where the retry logic gives up too early.'), needs: 'repos' },
        { title: t('Write code'), body: t('Write a script that renames every photo in a folder by the date it was taken.') },
        { title: t('Compare options'), body: t('Compare an electric car and a hybrid, and tell me when each one makes sense.') },
        { title: t('Generate a picture'), body: '?image a lighthouse at dusk, long exposure, muted palette' },
        { title: t('Search the web'), body: '?web the biggest science news this week', spare: true },
        { title: t('Generate a video'), body: '?video a lighthouse beam sweeping across a storm at dusk', needs: 'pro' },
        { title: t('Translate'), body: '?translate "Where is the nearest train station?" into Japanese', spare: true }
    ];

    const pickStarters = (list) => {
        let room = 6 - list.filter(x => !x.spare).length;
        return list.filter(x => !x.spare || room-- > 0);
    };

    const UI = {
        conv: null,
        settings: Store.settings(),
        models: null,
        balance: { standard: null, pro: null },
        anonBalance: { standard: null, pro: null },
        anonBalancePk: null,
        invoice: null,
        attachments: [],
        turns: new Map(),
        _preparing: new Set(),
        _working: 0,
        _replays: new Map(),
        _capWaiters: [],
        dictation: null,
        get sending() { return this.sendingIn(this.conv && this.conv.id); },
        quote: null,
        editing: null,
        convFilter: 'all',
        modelFilter: 'all',
        modelSort: 'provider',
        notices: [],
        _noticesAt: 0,
        _noticeSeq: 0,
        _noticeTimer: null,
        favourites: [],
        findMatches: [],
        findAt: 0,
        paletteAt: 0,
        paletteRows: [],
        suggestAt: 0,
        suggestRows: [],
        repoEditing: null,
        artifact: null,
        artifactTab: 'preview',
        compare: null,
        comparePicks: null,
        _compareBusy: false,
        openCitations: new Set(),
        stopped: false,
        _turnWatch: null,
        personaEditing: null,
        workspaceEditing: null,
        workspaceDraft: null,
        scheduleEditing: null,
        _schedulerTimer: null,
        botEditing: null,
        botIcon: 'robot',
        botModel: null,
        sharingBot: null,
        pendingBot: null,
        personaIcon: 'robot',
        promptEditing: null,
        _lastGroup: null,
        _lastKey: null,
        _pinnedReply: null,

        // Boot

        async start() {
            await Store.ready();
            // Nothing renders until the pack lands, or fails, which means English.
            await window.NymbotI18n.ready;
            this.favourites = Store.read('favouriteModels', []) || [];
            const brand = $('brand');
            brand.appendChild(Icons.wordmark({ size: 26 }));
            this.applyAppearance();
            this.bind();
            this.watchKeyboard();
            this.watchSigner();
            if (window.NymbotVault && !(await window.NymbotVault.gate())) return;
            Anon.load();
            Anon.onKeysetChange = () => this.ask({
                title: t('Voucher keys changed'),
                body: t('Nymbot\'s voucher signing keys changed since you last moved credits.\n\nThat happens on a legitimate key rotation, but it is also what a server would do to tag your vouchers. Continue anyway?'),
                confirm: t('Continue'),
                danger: true
            });

            if (!Identity.restore()) {
                $('gate').hidden = false;
                this.showDeletedNotice();
                this.watchExtension();
                $('gateGoogleRow').hidden = !KB.enabled;
                $('gateAppleRow').hidden = !KB.apple.enabled;
                $('gatePasskeyRow').hidden = !KB.passkey.available();
                this.showBackupNote();
                this.orderBackupButtons();
                this.maybeFirstLanguage();
                return;
            }
            this.enter();
        },

        showAiConsent() {
            const declined = window.NymbotAiConsent.decision() === 'declined';
            $('gate').hidden = true;
            $('reveal').hidden = true;
            $('shell').hidden = true;
            $('aiConsentTitle').textContent = declined
                ? t('Nymbot needs AI processing')
                : t('Nymbot uses AI services');
            $('aiConsentIntro').textContent = declined
                ? t('Nymbot answers by sending your messages to AI services, so it cannot work until you allow that. Nothing has been sent. You can allow it whenever you are ready.')
                : t('Before you start, here is what Nymbot sends to answer you and who receives it.');
            $('aiConsentDecline').hidden = declined;
            $('aiConsent').dataset.state = declined ? 'declined' : 'step';
            $('aiConsent').hidden = false;
        },

        enter() {
            if (!window.NymbotAiConsent.allowed()) {
                this.showAiConsent();
                return;
            }
            $('aiConsent').hidden = true;
            if (this._shellEntered) {
                $('gate').hidden = true;
                $('reveal').hidden = true;
                $('shell').hidden = false;
                return;
            }
            this._shellEntered = true;
            $('gate').hidden = true;
            $('reveal').hidden = true;
            $('shell').hidden = false;

            Relays.onStatus((n) => {
                const label = n > 0 ? t('{n} relays connected', { n }) : t('Not connected to any relay');
                $('relayDot').classList.toggle('is-live', n > 0);
                $('relayDot').title = label;
                $('relayDot').setAttribute('aria-label', label);
            });
            Relays.connect();

            // Sweeps ghost chats and chats past the auto-delete window before anything is drawn.
            const swept = Store.sweepOldChats(this.settings.autoDeleteDays || 0);

            const list = Store.conversations().filter(c => !c.archived);
            this.open(this.startingChat() || (list.length ? list[0] : this.newConversation()));
            this.renderList();
            if (swept) {
                this.toast(swept === 1
                    ? t('1 chat swept.')
                    : t('{n} chats swept.', { n: swept }));
            }
            this.renderIdentity();
            this.refreshToolbar();
            this.refreshMic();
            this.restoreLibrary();
            this.restoreSidebar();
            if (ServerRun) ServerRun.load().catch(() => { });

            // Neither blocks the first message.
            setTimeout(async () => {
                try { await PQ.resolveBot(); } catch (_) { }
                try { await this.settleRoot(); } catch (_) { }
                try { await PQ.announce(); } catch (_) { }
                if (Identity.rootLocked) this.toast(t('This account already uses another device\'s post-quantum key. Open Identity to link this one.'));
                this.refreshBalance();
                Anon.flush().then(() => this.scheduleRestock()).catch(() => { });
                this.resumeInvoices().catch(() => { });
            }, 300);

            Chat.onStatus = (text) => this.status(text);

            Profile.onChange = (pubkey) => {
                if (pubkey === Identity.pubkey) {
                    this.renderIdentity();
                    this.renderMessages();
                }
            };
            Profile.loadWhenConnected(Identity.pubkey).catch(() => { });
            this.offerBotFromUrl();
            this.offerShareFromUrl().catch(() => { });
            window.addEventListener('pagehide', () => this.commitToast());
            Notify.attach({
                enabled: () => this.settings.replyNotify !== false,
                prefs: () => this.settings.notify,
                titleOf: (id) => {
                    const c = Store.conversation(id);
                    return c ? c.title || '' : '';
                },
                open: (id, asked) => {
                    const c = Store.conversation(id);
                    if (!c) return;
                    this.open(c);
                    if (asked) this.showAsked(c.id, asked);
                }
            });
            if (this.conv) Notify.viewingChat(this.conv.id);
            Api.runLimit = () => Chat.validRuns(this.settings.maxRuns) || Api.RUN_LIMIT;
            this.watchOnline();
            setTimeout(() => {
                this.flushPending().catch(() => { });
                this.resumeClaims();
                if (Background && !Identity.isRemote) Background.resume(this);
                if (window.NymbotRuns && !Identity.isRemote) window.NymbotRuns.poll(this).catch(() => { });
            }, 1500);
            this.startSupport();
            window.NymbotGift.fromUrl(this);
            this.watchScrolling();
            this.watchAvatars();
            this.startScheduler();
            setTimeout(() => this.runDueSchedules().catch(() => { }), 4000);
            this.watchDeleted();
            window.NymbotWallet.start();
            this.startSync();
            this.startNotices();
            this.maybeTour();
        },

        watchDeleted() {
            Sync.noteDeletedLogin(false);
            Sync.beforeRun = async () => !(await this.checkDeleted({ force: true }));
            if (this._deletedTimer) clearInterval(this._deletedTimer);
            this._deletedTimer = setInterval(() => { this.checkDeleted().catch(() => { }); }, 300000);
            if (!this._deletedWatch) {
                this._deletedWatch = true;
                document.addEventListener('visibilitychange', () => {
                    if (!document.hidden) this.checkDeleted().catch(() => { });
                });
            }
            setTimeout(() => this.checkDeleted().catch(() => { }), 800);
        },

        async checkDeleted(opts) {
            if (this._deletedWiping) return true;
            const now = Date.now();
            if (this._deletedChecking) return this._deletedChecking;
            if (!(opts && opts.force) && this._deletedAt && now - this._deletedAt < 5000) return false;
            this._deletedChecking = (async () => {
                let gone = false;
                try { gone = await Sync.deletedElsewhere(); } catch (_) { gone = false; }
                this._deletedAt = Date.now();
                if (gone) await this.wipeDeletedHere();
                return gone;
            })();
            try { return await this._deletedChecking; } finally { this._deletedChecking = null; }
        },

        async wipeDeletedHere() {
            if (this._deletedWiping) return;
            this._deletedWiping = true;
            try { Sync.halt(); } catch (_) { }
            await Promise.race([
                Promise.all([
                    window.NymbotDocs ? window.NymbotDocs.wipe().catch(() => { }) : null,
                    this.clearCaches(),
                    this.dropDatabases()
                ]),
                new Promise((done) => setTimeout(done, 3000))
            ]);
            Store.wipe();
            Identity.forget();
            try { localStorage.clear(); sessionStorage.clear(); } catch (_) { }
            try { localStorage.setItem(DELETED_NOTICE_KEY, '1'); } catch (_) { }
            location.reload();
        },

        showDeletedNotice() {
            const el = $('gateDeletedNotice');
            let show = false;
            try {
                show = localStorage.getItem(DELETED_NOTICE_KEY) === '1';
                localStorage.removeItem(DELETED_NOTICE_KEY);
            } catch (_) { show = false; }
            if (!el) return;
            el.textContent = show ? t('This identity was deleted from another device.') : '';
            el.hidden = !show;
        },

        startNotices() {
            if (this._noticeTimer) clearInterval(this._noticeTimer);
            this._noticeTimer = setInterval(() => this.refreshNotices(true), NOTICE_EVERY_MS);
            if (!this._noticeWatch) {
                this._noticeWatch = true;
                document.addEventListener('visibilitychange', () => {
                    if (!document.hidden) this.refreshNotices();
                });
            }
            this.refreshNotices(true);
        },

        async refreshNotices(force) {
            if (this.settings.notices === false) {
                this.renderNotice();
                return;
            }
            const now = Date.now();
            if (!force && now - this._noticesAt < NOTICE_MIN_GAP_MS) return;
            this._noticesAt = now;
            const seq = ++this._noticeSeq;
            const list = await Api.notices();
            if (seq !== this._noticeSeq) return;
            this.notices = Array.isArray(list) ? list : [];
            this.renderNotice();
        },

        dismissedNotices() {
            const list = Store.read('dismissedNotices', []);
            return Array.isArray(list) ? list : [];
        },

        visibleNotices() {
            if (this.settings.notices === false) return [];
            const gone = new Set(this.dismissedNotices());
            return (this.notices || [])
                .filter(n => n && n.id != null && !gone.has(n.id))
                .sort((a, b) => ((b.at || 0) - (a.at || 0)) || (b.id - a.id));
        },

        currentNotice() {
            const list = this.visibleNotices();
            return list.find(n => n.id === this._noticeShown) || list[0] || null;
        },

        pageNotice(step) {
            const list = this.visibleNotices();
            if (list.length < 2) return;
            const at = Math.max(0, list.findIndex(n => n.id === this._noticeShown));
            this._noticeShown = list[(at + step + list.length) % list.length].id;
            this.renderNotice();
        },

        renderNotice() {
            const box = $('noticeBanner');
            if (!box) return;
            const list = this.visibleNotices();
            const n = list.find(x => x.id === this._noticeShown) || list[0] || null;
            box.hidden = !n;
            if (!n) return;
            box.dataset.level = (n.level === 'success' || n.level === 'warning') ? n.level : 'info';
            box.dataset.id = String(n.id);
            const title = $('noticeTitle');
            title.textContent = n.title || '';
            title.hidden = !n.title;
            $('noticeBody').textContent = n.body || '';
            const link = $('noticeLink');
            const url = typeof n.url === 'string' && /^https?:\/\//i.test(n.url) ? n.url : null;
            link.hidden = !url;
            if (url) {
                link.href = url;
                link.textContent = n.linkLabel || t('Learn more');
            } else {
                link.removeAttribute('href');
            }
            $('noticeTry').hidden = !(n.kind === 'model' && n.model);
            const many = list.length > 1;
            $('noticePager').hidden = !many;
            $('noticePos').textContent = many ? t('{n} of {total}', { n: list.indexOf(n) + 1, total: list.length }) : '';
            const close = box.querySelector('[data-act="notice-dismiss"]');
            const label = many ? t('Dismiss all') : t('Dismiss');
            close.setAttribute('aria-label', label);
        },

        dismissNotice() {
            const ids = this.visibleNotices().map(n => n.id);
            if (!ids.length) return;
            const list = this.dismissedNotices().filter(id => !ids.includes(id));
            list.push(...ids);
            Store.write('dismissedNotices', list.slice(-NOTICE_KEEP));
            this._noticeShown = null;
            this.renderNotice();
        },

        tryNoticeModel() {
            const n = this.currentNotice();
            if (!n || !n.model) return;
            this.setModelFilter('all');
            this.openModels(n.model);
        },

        // Sync

        startSync() {
            if (!Sync.enabled()) return;
            Sync.onChange = (touched) => this.afterSync(touched);
            Sync.follow();
            const live = () => { if (window.NymbotLive) window.NymbotLive.start(this); };
            this._synced = new Promise((resolve) => setTimeout(() => {
                Sync.run().then((res) => {
                    if (res && res.blocked) {
                        this.note(t('This account has settings and conversations saved from another device, and this one is holding a key that cannot open them. Open Identity and link the recovery code to read them.'));
                    }
                }).catch(() => { }).finally(() => { live(); resolve(); });
            }, 1200));
            // A device left open for a day should still pick up what another one did.
            if (this._syncTimer) clearInterval(this._syncTimer);
            this._syncTimer = setInterval(() => Sync.run({ quiet: true }).catch(() => { }), 300000);
            // Also on tab focus, when another device has likely been in use.
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) Sync.touch(1500);
            });
            window.addEventListener('focus', () => Sync.touch(1500));
        },

        startSupport() {
            if (!Support) return;
            Support.attach({
                viewing: () => !!(this.conv && this.conv.support && !document.hidden),
                changed: () => this.supportChanged(),
                replied: (msg, info) => {
                    if (!Notify.allowed()) return;
                    if (!Notify.hidden() && info && info.watching) return;
                    Notify.show(Support.ID, true, t('Nymbot support replied'));
                }
            });
            if (!this._supportWatch) {
                this._supportWatch = Store.watch((key) => {
                    if (key === 'conversations' || key === 'supportTokens') Support.start();
                });
            }
        },

        supportChanged() {
            const conv = Store.conversation(Support.ID);
            if (this.conv && this.conv.support && conv) {
                if (!document.hidden) Support.markRead();
                this.conv = Store.conversation(Support.ID) || conv;
                this.renderMessages();
            }
            this.renderList();
        },

        afterSync(touched) {
            const set = new Set(touched || []);
            if (Support && (set.has('chats') || set.has('supportTokens'))) Support.start();
            if (set.has('settings')) {
                const nickname = this.nickname();
                this.settings = Store.settings();
                this.applyAppearance();
                this.refreshNotices(true);
                if (this.nickname() !== nickname) {
                    this.renderIdentity();
                    if (this.conv && !set.has('chat-' + this.conv.id)) this.renderMessages();
                }
            }
            if (set.has('favouriteModels')) this.favourites = Store.read('favouriteModels', []) || [];
            if (set.has('chats')) {
                this.takeStored();
                this.renderList();
            }
            if (set.has('jobs') && Background) Background.pickUp(this);
            if (this.conv && set.has('chat-' + this.conv.id)) {
                this.renderMessages({ keep: true });
            }
            if (this.conv && set.has('arts-' + this.conv.id)) this.renderArtifactStrip();
            this.refreshToolbar();
        },

        applyAppearance() {
            const s = this.settings;
            const root = document.documentElement;
            if (s.theme && s.theme !== 'system') root.setAttribute('data-theme', s.theme);
            else root.removeAttribute('data-theme');
            root.setAttribute('data-density', s.density || 'comfortable');
            root.setAttribute('data-bubbles', s.bubbles === false ? 'off' : 'on');
            root.setAttribute('data-avatars', s.avatars === false ? 'off' : 'on');
            root.setAttribute('data-timestamps', s.timestamps === false ? 'off' : 'on');
            root.setAttribute('data-mono', s.monospaceReplies ? 'on' : 'off');
            root.setAttribute('data-motion', s.reduceMotion ? 'reduce' : 'full');
            root.style.setProperty('--font-scale', String(s.fontScale || 1));
            this.syncThemeColor();
        },

        syncThemeColor() {
            const root = document.documentElement;
            const themed = root.hasAttribute('data-theme');
            const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
            for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
                if (!meta.dataset.fallback) meta.dataset.fallback = meta.getAttribute('content') || '';
                meta.setAttribute('content', themed && bg ? bg : meta.dataset.fallback);
            }
        },

        reducedMotion() {
            if (this.settings.reduceMotion) return true;
            return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        },

        saveSettings(patch) {
            this.settings = Store.setSettings(patch);
            this.applyAppearance();
            if (patch && 'maxRuns' in patch) Api.refreshSlots();
            return this.settings;
        },

        // Conversations

        newConversation(patch) {
            const conv = Store.createConversation(Object.assign({
                rootId: window.NymbotHex.hex(crypto.getRandomValues(new Uint8Array(32))),
                anon: Anon.enabled(),
                repoIds: (this.settings.defaultRepos || []).slice(),
                personaId: this.settings.defaultPersona || null,
                workspaceId: (this.conv && this.conv.workspaceId) || null
            }, patch || {}));
            return conv;
        },

        dropUntouched(id) {
            const c = Store.conversation(id);
            if (!c || c.support || c.pinned || c.archived || c.title || c.seed || c.updatedAt !== c.createdAt) return false;
            if (Store.messages(id).length || Store.draft(id)) return false;
            if (this._held && this._held.has(id)) return false;
            if ([...this.turns.values()].some(x => x.convId === id)) return false;
            Store.deleteConversation(id);
            return true;
        },

        startingChat() {
            const m = /(?:^|[#&])chat=([A-Za-z0-9_-]{1,64})/.exec(location.hash || '');
            const id = m ? m[1] : Store.read('view_chat', null);
            return id ? Store.conversation(id) : null;
        },

        showChatInUrl(conv) {
            try { Store.write('view_chat', conv.id); } catch (_) { }
            const hash = location.hash || '';
            if (hash && hash !== '#' && !/^#chat=/.test(hash)) return;
            const next = '#chat=' + conv.id;
            if (hash === next) return;
            try { history.replaceState(history.state, '', location.pathname + location.search + next); } catch (_) { }
        },

        anonTitle(on) {
            const el = $('chatTitle');
            if (on) el.title = t('This chat runs on a throwaway key');
            else el.removeAttribute('title');
        },

        open(conv) {
            if (!conv) return;
            const same = !!this.conv && this.conv.id === conv.id;
            const fromAnon = !!(this.conv && this.conv.anon);
            if (this.conv && !this.editing) Store.setDraft(this.conv.id, $('input') ? $('input').value : '');
            if (this.conv && !same && !this.editing && (this.attachments.length || this.quote)) {
                this.holdFiles(this.conv.id, this.attachments, this.quote, false);
            }
            const held = !same && this._held && this._held.get(conv.id);
            if (held) this._held.delete(conv.id);
            if (this.conv && !same) this.dropUntouched(this.conv.id);
            this.conv = conv;
            this.showChatInUrl(conv);
            Notify.viewingChat(conv.id);
            if (!same) {
                this.attachments = held ? held.attachments : [];
                this.quote = held ? held.quote : null;
                this.editing = null;
            }
            this.renderAttachments();
            this.renderQuote();
            titled(conv.support ? '' : conv.title, conv.support ? t('Support') : t('New chat'));
            this.anonTitle(conv.anon);
            const support = !!conv.support;
            $('shell').classList.toggle('is-support', support);
            $('attachBtn').disabled = support;
            if (support && Support) {
                Support.markRead();
                this.conv = Store.conversation(conv.id) || conv;
            }
            const payer = conv.anon ? Anon.forConv(conv) : null;
            if (payer && payer.pk !== this.anonBalancePk) {
                this.anonBalance = { standard: null, pro: null };
                this.refreshAnonBalance().catch(() => { });
            }
            this.toggleSidebar(false);
            this.closeFind();
            this.closeArtifact();
            if (window.NymbotTasks) window.NymbotTasks.switched(this);
            this.renderMessages();
            if (window.NymbotRuns && !conv.anon) window.NymbotRuns.chatOpened(this, fromAnon);
            if (window.NymbotLive) window.NymbotLive.woke();
            if (!same && Chat.prewarm) Chat.prewarm(conv);
            this.refreshComposer();
            this.renderList();
            this.refreshToolbar();
            this.renderArtifactStrip();
            this.announceModel();
            if (!this.models) {
                const loading = this.loadMentionModels();
                if (loading) loading.then(() => { this.refreshToolbar(); this.announceModel(); });
            }
            const input = $('input');
            if (!same) input.value = Store.draft(conv.id);
            this.autoGrow();
            this.updateHints();
            input.focus();
        },

        filteredConversations() {
            const term = ($('convSearch').value || '').toLowerCase().trim();
            const shown = Store.conversations().filter((conv) => {
                if (this.convFilter === 'archived') { if (!conv.archived) return false; }
                else if (conv.archived) return false;
                if (this.convFilter === 'pinned' && !conv.pinned) return false;
                if (this.convFilter === 'anon' && !conv.anon) return false;
                if (this.convFilter === 'repos' && !(conv.repoIds || []).length) return false;
                if (!term) return true;
                if ((conv.title || '').toLowerCase().includes(term)) return true;
                if ((conv.tags || []).some(x => x.toLowerCase().includes(term))) return true;
                return Store.searchText(conv.id).includes(term);
            });
            const groups = new Map();
            for (const conv of shown) {
                const label = this.groupLabel(conv);
                if (!groups.has(label)) groups.set(label, []);
                groups.get(label).push(conv);
            }
            const pinned = shown.filter(conv => conv.pinned);
            return pinned.concat(...[...groups.values()].map(list => list.filter(conv => !conv.pinned)));
        },

        groupLabel(conv) {
            if (conv.pinned) return t('Pinned');
            if (this.settings.sidebarGrouping === 'flat') return '';
            if (this.settings.sidebarGrouping === 'folder') {
                const folder = (Store.folders().find(f => f.id === conv.folderId) || {}).name;
                return folder || t('No folder');
            }
            const since = (days) => {
                const d = new Date();
                d.setHours(0, 0, 0, 0);
                d.setDate(d.getDate() - days);
                return (conv.updatedAt || 0) >= d.getTime();
            };
            if (since(0)) return t('Today');
            if (since(1)) return t('Yesterday');
            if (since(6)) return t('This week');
            if (since(29)) return t('This month');
            return t('Older');
        },

        renderList() {
            const list = $('convList');
            list.innerHTML = '';
            const conversations = this.filteredConversations();
            const repos = Store.repos();
            let group = null;
            for (const conv of conversations) {
                const label = this.groupLabel(conv);
                if (label && label !== group) {
                    group = label;
                    const head = el('li', 'conv-group', label);
                    list.appendChild(head);
                }
                const li = el('li');
                const btn = el('button', 'conv-item' + (this.conv && conv.id === this.conv.id ? ' is-active' : ''));
                btn.type = 'button';
                if (conv.pinned) {
                    const pin = el('span', 'conv-pin');
                    pin.appendChild(Icons.node('pin', { size: 11, filled: true }));
                    btn.appendChild(pin);
                }
                const main = el('div', 'conv-main');
                const convTitle = el('span', 'conv-title', conv.support ? t('Support') : (conv.title || t('New chat')));
                if (!conv.support && conv.title) convTitle.dataset.i18nSkip = '';
                main.appendChild(convTitle);
                const bits = [];
                const convRepos = (conv.repoIds || []).map(id => repos.find(r => r.id === id)).filter(Boolean);
                if (convRepos.length) bits.push(convRepos.map(r => r.label || r.repo).join(', '));
                if ((conv.tags || []).length) bits.push((conv.tags || []).map(x => '#' + x).join(' '));
                if (bits.length) main.appendChild(el('span', 'conv-sub', bits.join(' · ')));
                btn.appendChild(main);
                if (conv.anon) btn.appendChild(el('span', 'conv-badge', t('Anon')));
                if (conv.support) {
                    btn.appendChild(el('span', 'conv-badge is-support', t('Support')));
                    const unread = Number(conv.unread) || 0;
                    if (unread > 0) {
                        const dot = el('span', 'conv-unread', String(unread));
                        dot.setAttribute('aria-label', t('{n} unread', { n: unread }));
                        btn.appendChild(dot);
                    }
                }
                if (this.sendingIn(conv.id)) btn.appendChild(this.busyMark());
                btn.addEventListener('click', () => this.open(Store.conversation(conv.id)));
                li.className = 'conv-row';
                li.appendChild(btn);
                const more = el('button', 'conv-menu');
                more.type = 'button';
                more.setAttribute('aria-label', t('Chat options'));
                more.appendChild(Icons.node('more', { size: 15, filled: true }));
                more.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.openChatMenu(conv.id, more);
                });
                li.appendChild(more);
                list.appendChild(li);
            }
            if (!conversations.length) {
                const empty = el('li', 'conv-group', t('Nothing here.'));
                list.appendChild(empty);
            }
            $('repoCount').textContent = repos.length ? String(repos.length) : '';
            this.renderMenuCounts();
            this.updateConvFade();
        },

        /// An anonymous chat shows the throwaway key's generated nym, never the published profile.
        selfIdentity() {
            const payer = this.conv && this.conv.anon ? Anon.forConv(this.conv) : null;
            const anon = !!payer;
            const pk = anon ? payer.pk : Identity.pubkey;
            if (anon) {
                return {
                    anon: true,
                    pubkey: pk,
                    name: t('Anon'),
                    colour: Avatar.colorClass(pk),
                    avatar: Avatar.identicon(pk),
                    nip05: ''
                };
            }
            const me = Profile.for(pk);
            const nick = this.nickname();
            if (nick) me.name = nick;
            return me;
        },

        nickname() {
            return Profile.cleanNickname(this.settings.nickname);
        },

        setNickname(value) {
            const nickname = Profile.cleanNickname(value);
            this.saveSettings({ nickname, nicknameAt: Date.now() });
            this.renderIdentity();
            if (this.conv) this.renderMessages();
            return nickname;
        },

        saveNicknameField() {
            const saved = this.setNickname($('setNickname').value);
            $('setNickname').value = saved;
            this.modalStatus('settingsStatus', saved ? t('Nickname saved.') : t('Nickname cleared.'), 'ok');
        },

        clearNicknameField() {
            $('setNickname').value = '';
            this.setNickname('');
            this.modalStatus('settingsStatus', t('Nickname cleared.'), 'ok');
        },

        takeGateNickname() {
            const field = $('gateNickname');
            if (!field) return;
            const value = Profile.cleanNickname(field.value);
            field.value = '';
            if (value) this.setNickname(value);
        },

        renderMessages(opts) {
            const keep = !!(opts && opts.keep);
            const box = $('messages');
            const at = box.scrollTop;
            const pinned = keep && this.nearBottom();
            for (const turn of this.turnsIn(this.conv.id)) {
                if (turn.draftNode) turn.draftNode = null;
            }
            box.innerHTML = '';
            this._lastGroup = null;
            this._lastKey = null;
            const msgs = Store.messages(this.conv.id);
            const live = this.turnsIn(this.conv.id).filter(x => !x.quiet);
            if (!msgs.length && !live.length) {
                box.appendChild(this.emptyState());
                const before = box.style.scrollBehavior;
                box.style.scrollBehavior = 'auto';
                box.scrollTop = 0;
                box.style.scrollBehavior = before;
                $('jumpBtn').hidden = true;
                return;
            }
            const ends = new Map();
            const tail = [];
            let from = this.firstShown(msgs);
            for (const turn of live) {
                const end = this.anchorIndex(msgs, { asked: turn.asked, replyTo: turn.runId });
                if (end === -1) tail.push(turn);
                else {
                    ends.set(end, (ends.get(end) || []).concat([turn]));
                    if (end < from) from = end;
                }
            }
            const remoteEnds = new Map();
            const remoteRuns = window.NymbotRuns ? window.NymbotRuns.forConv(this, this.conv) : [];
            for (const r of remoteRuns) {
                const end = this.anchorIndex(msgs, { replyTo: r.replyTo });
                if (end !== -1 && end >= from) remoteEnds.set(end, (remoteEnds.get(end) || []).concat([r]));
            }
            if (from > 0) box.appendChild(this.earlierRow(from));
            let lastDay = null;
            msgs.forEach((m, i) => {
                if (i < from) return;
                const day = new Date(m.ts || Date.now()).toDateString();
                if (day !== lastDay) {
                    lastDay = day;
                    this._lastGroup = null;
                    this._lastKey = null;
                    box.appendChild(el('div', 'day-divider', this.dayLabel(m.ts)));
                }
                this.appendMessage(m, true);
                for (const turn of ends.get(i) || []) this.attachCard(turn, box);
                for (const r of remoteEnds.get(i) || []) {
                    box.appendChild(this.remoteNode(r, this.conv.id));
                    this._lastGroup = null;
                    this._lastKey = null;
                }
            });
            for (const turn of tail) this.attachCard(turn, box);
            this.mountRemoteCards();
            this.syncFollowUps();
            if (keep && !pinned) {
                const before = box.style.scrollBehavior;
                box.style.scrollBehavior = 'auto';
                box.scrollTop = at;
                box.style.scrollBehavior = before;
            } else {
                this.scrollToBottom(true);
            }
        },

        otherTab(e) {
            const prefix = C.storagePrefix;
            if (!e || !e.key || e.key.indexOf(prefix) !== 0 || !this.conv) return;
            const key = e.key.slice(prefix.length);
            const seen = this._tabSeen || (this._tabSeen = new Set());
            if (key === 'conversations') seen.add('chats');
            else if (key === 'settings') seen.add('settings');
            else if (key === 'msgs_' + this.conv.id) seen.add('chat');
            else return;
            clearTimeout(this._tabTimer);
            this._tabTimer = setTimeout(() => this.followTab(), 300);
        },

        followTab() {
            const seen = this._tabSeen || new Set();
            this._tabSeen = new Set();
            if (!this.conv) return;
            if (seen.has('settings')) {
                this.settings = Store.settings();
                this.applyAppearance();
            }
            if (seen.has('chats')) {
                const mine = Store.conversation(this.conv.id);
                if (!mine && !Store.isGhost(this.conv.id) && !this.turnsIn(this.conv.id).length) {
                    this.open(Store.conversations().filter(c => !c.archived)[0] || this.newConversation());
                    return;
                }
                this.takeStored();
                this.renderList();
            }
            if (seen.has('chat') && !this.turnsIn(this.conv.id).length && !this.dialogOpen()) {
                this.renderMessages({ keep: true });
            }
            if (seen.has('settings') || seen.has('chats')) this.refreshToolbar();
        },

        takeStored() {
            const now = this.conv && !Store.isGhost(this.conv.id) ? Store.conversation(this.conv.id) : null;
            if (!now) return;
            const was = this.conv;
            this.conv = now;
            if (!now.support && now.title !== was.title) titled(now.title, t('New chat'));
        },

        firstShown(msgs) {
            const id = this.conv.id;
            if (!this._shown || this._shown.id !== id) this._shown = { id, count: SHOWN_STEP };
            return Math.max(0, msgs.length - this._shown.count);
        },

        earlierRow(hidden) {
            const row = el('div', 'earlier-row');
            const b = el('button', 'btn btn-ghost btn-small', hidden === 1
                ? t('Show 1 earlier message')
                : t('Show {n} earlier messages', { n: Math.min(hidden, SHOWN_STEP) }));
            b.type = 'button';
            b.dataset.act = 'show-earlier';
            row.appendChild(b);
            return row;
        },

        showEarlier(upTo) {
            const msgs = Store.messages(this.conv.id);
            const from = this.firstShown(msgs);
            if (!(from > 0)) return false;
            const want = upTo == null ? from - SHOWN_STEP : Math.min(upTo, from - 1) - 20;
            this._shown.count = msgs.length - Math.max(0, want);
            const box = $('messages');
            const below = box.scrollHeight - box.scrollTop;
            this.renderMessages({ keep: true });
            const before = box.style.scrollBehavior;
            box.style.scrollBehavior = 'auto';
            box.scrollTop = Math.max(0, box.scrollHeight - below);
            box.style.scrollBehavior = before;
            return true;
        },

        shownNode(id) {
            const find = () => $('messages').querySelector(`.chat-message[data-id="${id}"]`);
            const node = find();
            if (node || !this.conv) return node;
            const at = Store.messages(this.conv.id).findIndex(m => m.id === id);
            if (at === -1 || !this.showEarlier(at)) return null;
            return find();
        },

        attachCard(turn, box) {
            if (!turn.node) turn.node = this.runCard(turn);
            box.appendChild(turn.node);
            this._lastGroup = null;
            this._lastKey = null;
            this.renderCard(turn);
            this.renderProgress(turn);
            this.renderDraft(turn);
        },

        dayLabel(ts) {
            const d = new Date(ts || Date.now());
            const today = new Date();
            const yesterday = new Date();
            yesterday.setDate(today.getDate() - 1);
            if (d.toDateString() === today.toDateString()) return t('Today');
            if (d.toDateString() === yesterday.toDateString()) return t('Yesterday');
            return window.NymbotI18n.when(d, { year: 'numeric', month: 'short', day: 'numeric' });
        },

        timeLabel(ts) {
            return window.NymbotI18n.when(ts || Date.now(), { hour: '2-digit', minute: '2-digit' });
        },

        emptyState() {
            if (this.conv && this.conv.support) {
                const box = el('div', 'empty');
                box.appendChild(el('h2', null, t('Nymbot support')));
                box.appendChild(el('p', null, t('Messages here go to the Nymbot developer as end-to-end encrypted private messages from your own key. Replies show up here.')));
                return box;
            }
            const bot = Chat.botFor(this.conv);
            const wrap = el('div', 'empty');
            wrap.appendChild(named(el('h2'), bot ? bot.name : '', t('Ask Nymbot anything')));
            wrap.appendChild(named(el('p'), bot && bot.tagline, bot
                ? (bot.tagline || t('This chat answers the way that bot was written to.'))
                : t('End-to-end encrypted, paid a reply at a time. Type ? for commands, or start with one of these.')));
            const cards = el('div', 'empty-cards');
            const mine = !!(bot && (bot.starters || []).length);
            const own = mine
                ? bot.starters.map(body => ({ title: bot.name, body }))
                : pickStarters(starters().filter(x => x.needs !== 'repos' || Store.repos().length)
                    .filter(x => x.needs !== 'pro' || (Number(this.balance.pro) || 0) > 0));
            for (const starter of own) {
                const b = el('button', 'empty-card');
                b.type = 'button';
                if (mine) b.dataset.i18nSkip = '';
                b.appendChild(el('strong', null, starter.title));
                b.appendChild(el('span', null, starter.body));
                b.addEventListener('click', () => {
                    $('input').value = starter.body;
                    this.autoGrow();
                    this.updateHints();
                    $('input').focus();
                });
                cards.appendChild(b);
            }
            wrap.appendChild(cards);
            const tips = el('div', 'empty-tips');
            for (const tip of ['?help', '?balance', '?model', '?git', '?prompt', '?anon']) {
                const b = el('button', null, tip);
                b.type = 'button';
                b.addEventListener('click', () => {
                    $('input').value = tip;
                    this.autoGrow();
                    $('input').focus();
                });
                tips.appendChild(b);
            }
            wrap.appendChild(tips);
            return wrap;
        },

        groupFor(m) {
            const box = $('messages');
            const self = m.role === 'self';
            const key = m.role === 'bot' ? (m.support ? 'support' : 'bot') : self ? 'self' : m.role + '-' + m.id;
            if (this._lastGroup && this._lastKey === key && this._lastGroup.isConnected && box.lastElementChild === this._lastGroup) {
                return { group: this._lastGroup, grouped: true };
            }
            const system = m.role === 'note' || m.role === 'error';
            const group = el('div', 'message-group'
                + (self ? ' group-self' : '')
                + (m.role === 'bot' ? ' group-bot' : '')
                + (system ? ' group-system' : ''));
            const avatarBox = el('div', 'message-group-avatar');
            if (!system) {
                const img = document.createElement('img');
                img.className = 'avatar-bubble';
                img.alt = '';
                img.loading = 'lazy';
                img.src = m.role === 'bot' ? C.botAvatar : this.selfIdentity().avatar;
                avatarBox.appendChild(img);
            }
            const stack = el('div', 'message-group-stack');
            group.appendChild(avatarBox);
            group.appendChild(stack);
            box.appendChild(group);
            this._lastGroup = group;
            this._lastKey = key;
            return { group, grouped: false };
        },

        tierBadge(m) {
            const pro = m.pro != null ? !!m.pro : !!m.model;
            const badge = el('span', 'tier-badge' + (pro ? ' is-pro' : ''), pro ? t('PRO') : t('STD'));
            badge.title = pro
                ? t('A frontier model you picked wrote this, charged to your Pro balance.')
                : t('Nymbot routed this to the model that suited it, charged to your Standard balance.');
            return badge;
        },

        modelTitle(m) {
            const title = el('span', 'author-model', m.model);
            title.dataset.i18nSkip = '';
            const pro = m.pro != null ? !!m.pro : !!m.model;
            if (!pro) return title;
            const maker = this.makerOfMessage(m);
            if (maker) {
                title.appendChild(this.makerMark(maker));
            } else if (!this.models) {
                title.dataset.makerWait = '1';
                title.dataset.model = m.model;
                if (m.modelKey) title.dataset.modelKey = m.modelKey;
                const loading = this.loadMentionModels();
                if (loading) loading.then(() => this.fillMakerMarks());
            }
            return title;
        },

        makerMark(maker) {
            const mark = Icons.brand(maker.slug, { size: 14 });
            mark.classList.add('maker-mark');
            mark.dataset.i18nSkip = '';
            mark.removeAttribute('aria-hidden');
            mark.setAttribute('role', 'img');
            mark.setAttribute('aria-label', maker.name);
            const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
            title.textContent = maker.name;
            mark.insertBefore(title, mark.firstChild);
            return mark;
        },

        fillMakerMarks() {
            if (!this.models) return;
            for (const title of document.querySelectorAll('.author-model[data-maker-wait]')) {
                delete title.dataset.makerWait;
                const maker = this.makerOfMessage({ model: title.dataset.model, modelKey: title.dataset.modelKey || null });
                if (maker) title.appendChild(this.makerMark(maker));
            }
        },

        makerOfMessage(m) {
            if (m.modelMaker) {
                const known = m.modelKey ? this.makerOf({ key: m.modelKey }) : null;
                return {
                    slug: m.modelMaker,
                    name: (known && known.slug === m.modelMaker && known.name) || m.modelMakerName || m.modelMaker
                };
            }
            return this.modelMaker(m.model, m.modelKey ? [{ key: m.modelKey }] : []);
        },

        makerOf(pick) {
            const catalog = (this.models && this.models.models) || [];
            const groups = (this.models && this.models.groups) || [];
            const full = (pick.key && catalog.find(c => c.key === pick.key)) || {};
            const group = (pick.key && groups.find(g => (g.keys || []).includes(pick.key))) || {};
            const slug = full.authorSlug || pick.authorSlug || pick.slug || group.authorSlug || null;
            if (!slug) return null;
            return { key: pick.key || null, slug, name: full.author || pick.author || group.author || slug };
        },

        modelMaker(label, picks) {
            if (!label) return null;
            const catalog = (this.models && this.models.models) || [];
            const hit = (picks || []).filter(p => p && p.key)
                .map(p => p.label ? p : (catalog.find(c => c.key === p.key) || p))
                .find(p => p.label === label)
                || catalog.find(c => c.label === label);
            return hit ? this.makerOf(hit) : null;
        },

        modelStamp(label, picks) {
            const maker = this.modelMaker(label, picks);
            return {
                modelKey: maker ? maker.key : null,
                modelMaker: maker ? maker.slug : null,
                modelMakerName: maker ? maker.name : null
            };
        },

        messageNode(m, grouped) {
            const self = m.role === 'self';
            const node = el('div', 'chat-message'
                + (self ? ' self' : '')
                + (grouped ? ' bubble-grouped' : '')
                + (m.role === 'note' ? ' is-note' : '')
                + (m.role === 'error' ? ' is-error' : ''));
            node.dataset.id = m.id;
            node.dataset.role = m.role;

            if (m.role === 'bot' && m.support) {
                node.appendChild(el('span', 'message-author bot-author', t('Nymbot support')));
            } else if (m.role === 'self' || m.role === 'bot') {
                const who = el('span', 'message-author' + (m.role === 'bot' ? ' bot-author' : ''));
                if (m.role === 'bot') {
                    who.appendChild(document.createTextNode(C.botName));
                    who.appendChild(this.tierBadge(m));
                    if (m.model) who.appendChild(this.modelTitle(m));
                } else {
                    const me = this.selfIdentity();
                    if (me.anon) {
                        who.classList.add(me.colour);
                        const myName = el('span', 'author-name', me.name);
                        myName.dataset.i18nSkip = '';
                        who.appendChild(myName);
                    }
                    if (m.edited) who.appendChild(el('span', 'author-model', t('edited')));
                    if (m.scheduled) who.appendChild(el('span', 'author-model', t('Scheduled')));
                }
                if (who.childNodes.length) node.appendChild(who);
            }

            const body = el('span', 'message-content');

            if (m.attachments && m.attachments.length) {
                const tray = el('div', 'msg-attachments');
                for (const a of m.attachments) {
                    const viewable = !!a && a.kind === 'text' && typeof a.text === 'string';
                    const chip = el(viewable ? 'button' : 'span', 'msg-attachment');
                    if (viewable) {
                        chip.type = 'button';
                        chip.dataset.attachmentId = String(a.id || '');
                        chip.setAttribute('aria-label', t('Open {name}', { name: a.name || 'file' }));
                        chip.addEventListener('click', () => this.openAttachment(a));
                    }
                    if (a.kind === 'image') {
                        const src = a.dataUrl || (a.url ? MD.mediaSrc(a.url) : '');
                        const missing = () => {
                            chip.classList.add('is-missing');
                            chip.insertBefore(Icons.node('picture', { size: 14 }), chip.firstChild);
                        };
                        if (src) {
                            const img = document.createElement('img');
                            img.alt = a.name || '';
                            img.addEventListener('error', () => { img.remove(); missing(); }, { once: true });
                            img.src = src;
                            chip.appendChild(img);
                        } else {
                            missing();
                        }
                    }
                    chip.appendChild(el('span', null, a.name || 'file'));
                    tray.appendChild(chip);
                }
                body.appendChild(tray);
            }

            if (m.repos && m.repos.length) {
                for (const r of m.repos) body.appendChild(el('span', 'repo-chip', r));
            }

            if (m.thinking) {
                const chip = el('button', 'reasoning-chip');
                chip.type = 'button';
                chip.appendChild(Icons.node('thought', { size: 11 }));
                chip.appendChild(el('span', null, t('Reasoning')));
                const panel = el('div', 'reasoning-body', m.thinking);
                panel.hidden = !this.settings.showReasoningByDefault;
                chip.addEventListener('click', () => { panel.hidden = !panel.hidden; });
                body.appendChild(chip);
                body.appendChild(panel);
            }

            const text = el('div', 'msg-text');
            if (m.role === 'self' && String(m.content || '').length > window.NymLongText.FOLD_SHOWN) {
                const full = String(m.content);
                const head = window.NymLongText.fold(full);
                const paint = (src) => {
                    text.innerHTML = MD.render(src, { wrap: this.settings.codeWrap, lineNumbers: this.settings.lineNumbers, media: null });
                };
                paint(head);
                text.classList.add('msg-long');
                const more = el('button', 'btn btn-small msg-more', t('Show more'));
                more.type = 'button';
                let open = false;
                more.addEventListener('click', () => {
                    open = !open;
                    paint(open ? full : head);
                    more.textContent = open ? t('Show less') : t('Show more');
                });
                body.appendChild(text);
                body.appendChild(more);
            } else if (m.role === 'bot' || m.role === 'self') {
                text.innerHTML = MD.render(m.content, {
                    wrap: this.settings.codeWrap,
                    lineNumbers: this.settings.lineNumbers,
                    media: m.task || null
                });
            } else {
                text.style.whiteSpace = 'pre-wrap';
                text.textContent = m.content;
            }
            if (!text.parentNode) body.appendChild(text);
            if (m.role === 'self' && Number(m.cut) > 0) {
                body.appendChild(el('div', 'msg-cut', t('Shortened on this device. The full {kb} KB message is on the device that sent it, and Nymbot received all of it.', { kb: window.NymbotI18n.count(Math.max(1, Math.round(Number(m.cut) / 1024))) })));
            }
            if (m.role === 'bot' && !m.support && window.NymbotRunner) window.NymbotRunner.decorate(text);
            if (m.docs && window.NymbotDocs) {
                const used = window.NymbotDocs.usedNode(m.docs);
                if (used) body.appendChild(used);
            }

            const cites = Array.isArray(m.sources) && m.sources.length
                ? this.citationCards(m.sources, m.id) : null;
            if (cites) body.appendChild(cites);
            if (m.checkpoint) {
                body.appendChild(this.checkpointCard(m));
            }
            if (m.prWatch && m.prWatch.offer && m.role === 'bot' && PrWatch) {
                const row = el('div', 'staged-actions pr-fix-offer');
                if (m.prWatch.fixed) {
                    row.appendChild(el('span', 'checkpoint-note', t('A fix run was requested.')));
                } else {
                    const fix = el('button', 'btn btn-small btn-primary', t('Fix'));
                    fix.type = 'button';
                    fix.dataset.act = 'pr-fix';
                    fix.addEventListener('click', () => {
                        fix.disabled = true;
                        PrWatch.fix(this, this.conv, m).catch(() => { fix.disabled = false; });
                    });
                    row.appendChild(fix);
                    const fixCap = PrWatch.fixCap(this.settings);
                    if (fixCap !== PrWatch.CAP_UNLIMITED) row.appendChild(el('span', 'checkpoint-note', t('Nymbot can try a fix on {branch}. It goes through your plan setting and spends at most {n} credits.', { branch: m.prWatch.branch || '', n: fixCap })));
                }
                body.appendChild(row);
            }
            if (m.pendingTool && window.NymbotConnectors) {
                body.appendChild(window.NymbotConnectors.pendingCard(this, m));
            }
            if (m.ask && window.NymbotAsk && Array.isArray(m.ask.questions)) {
                body.appendChild(window.NymbotAsk.card(this, m));
            }
            if (m.proposal && window.NymbotPlan && Array.isArray(m.proposal.items)) {
                body.appendChild(window.NymbotPlan.card(this, m));
            }
            if (m.staged) body.appendChild(this.stagedCard(m));
            const runs = window.NymbotServerRun ? window.NymbotServerRun.summaryNode(m) : null;
            if (runs) body.appendChild(runs);
            const crew = m.role === 'bot' ? Team.summaryNode(this, m) : null;
            if (crew) body.appendChild(crew);
            if (m.role === 'bot' && m.steerOffer && !m.steerOffer.sent && m.steerOffer.text) body.appendChild(this.steerOfferCard(m));
            if (m.role === 'bot' && this.canCarryOn(m)) body.appendChild(this.carryCard(m));


            const made = m.role === 'bot'
                ? Artifacts.all(this.conv.id).filter(a => a.messageId === m.id)
                : [];
            if (made.length) {
                const tray = el('div', 'artifact-tray');
                for (const a of made) {
                    const card = el('button', 'artifact-card');
                    card.type = 'button';
                    card.dataset.act = 'artifact-open';
                    card.dataset.artifact = a.id;
                    card.appendChild(Icons.node(
                        Artifacts.previewable(a.lang) ? 'prompt' : 'copy', { size: 14 }));
                    const main = el('span', 'artifact-card-main');
                    main.appendChild(named(el('strong'), a.title, ''));
                    main.appendChild(el('span', null, [
                        a.lang || 'text',
                        t('{n} lines', { n: a.body.split('\n').length }),
                        (a.versions || []).length > 1
                            ? t('v{n}', { n: a.versions.length })
                            : ''
                    ].filter(Boolean).join(' · ')));
                    card.appendChild(main);
                    tray.appendChild(card);
                }
                body.appendChild(tray);
            }

            if (m.role === 'note' && m.runCap) body.appendChild(this.capCard(m));
            if (m.role === 'note' && Array.isArray(m.offer) && m.offer.length) body.appendChild(this.offerCard(m));
            if (m.role === 'self' && m.pending === 'offline') body.appendChild(this.pendingCard(m));

            const foot = el('span', 'bubble-foot');
            foot.appendChild(el('span', 'bubble-time-inner', this.timeLabel(m.ts)));
            const paid = window.NymbotServerRun ? window.NymbotServerRun.totalCost(m) : m.cost;
            if (paid) {
                const pro = this.replyIsPro(m);
                const cost = el('button', 'cost-chip');
                cost.type = 'button';
                cost.dataset.act = 'msg-cost';
                cost.dataset.id = m.id;
                cost.setAttribute('aria-label', pro
                    ? t('This reply cost {n} Pro credits.', { n: String(paid) })
                    : t('This reply cost {n} Standard credits.', { n: String(paid) }));
                cost.appendChild(Icons.node('bolt', { size: 10, filled: false }));
                cost.appendChild(el('span', null, pro ? t('{n} Pro', { n: String(paid) }) : t('{n} Std', { n: String(paid) })));
                foot.appendChild(cost);
            }
            body.appendChild(foot);
            node.appendChild(body);
            const actions = this.actionsFor(m);
            node.appendChild(actions);
            if (this.openActionsId === m.id && matchMedia('(pointer: coarse)').matches) actions.classList.add('is-open');

            // No hover on touch, so a tap opens the row, one at a time.
            body.addEventListener('click', (e) => {
                if (!matchMedia('(pointer: coarse)').matches) return;
                if (e.target.closest('a, button, input, textarea, .code-block, .artifact-card')) return;
                const open = actions.classList.contains('is-open');
                for (const row of $('messages').querySelectorAll('.msg-actions.is-open')) {
                    row.classList.remove('is-open');
                }
                actions.classList.toggle('is-open', !open);
                this.openActionsId = open ? null : m.id;
                if (!open) this.showActions(actions);
            });
            return node;
        },

        capCard(m) {
            const card = el('div', 'run-cap');
            const cap = m.runCap || {};
            const ceiling = Number(cap.ceiling) || Api.RUN_CEILING;
            const running = Number(cap.running) || 0;
            const limit = Number(cap.limit) || 0;
            const add = (label, act, primary) => {
                const b = el('button', 'btn btn-small ' + (primary ? 'btn-primary' : 'btn-ghost'), label);
                b.type = 'button';
                b.dataset.act = act;
                b.dataset.id = m.id;
                card.appendChild(b);
            };
            if (limit < ceiling) {
                add(t('Start anyway'), 'msg-cap-start', true);
                add(t('Always allow up to {n}', { n: Math.min(ceiling, running + 1) }), 'msg-cap-always', false);
            }
            add(t('Wait'), 'msg-cap-wait', limit >= ceiling);
            return card;
        },

        offerCard(m) {
            const card = el('div', 'credit-offer');
            for (const key of m.offer) {
                const label = this.offerLabel(key);
                if (!label) continue;
                const b = el('button', 'btn btn-small ' + (card.children.length ? 'btn-ghost' : 'btn-primary'), label);
                b.type = 'button';
                b.dataset.act = 'msg-offer-' + key;
                b.dataset.id = m.id;
                card.appendChild(b);
            }
            return card;
        },

        offerLabel(key) {
            return ({
                'add-standard': t('Add Standard credits'),
                'add-pro': t('Add Pro credits'),
                'use-standard': t('Use Standard instead'),
                'get-credits': t('Get credits'),
                'pick-pro': t('Pick a Pro model')
            })[key] || '';
        },

        runOffer(key, conv) {
            const c = conv || this.conv;
            if (key === 'add-standard' || key === 'add-pro') {
                if (c && c.anon) { this.openAnon(); return; }
                this.openCredits({ tier: key === 'add-pro' ? 'pro' : 'standard' });
                return;
            }
            if (key === 'get-credits') { this.openCredits(); return; }
            if (key === 'pick-pro') { this.openModels(); return; }
            if (key === 'use-standard') {
                this.dropProMedia();
                this.setModel(null);
                this.toast(t('Back to Standard auto-routing.'));
            }
        },

        replyIsPro(m) {
            return m.pro != null ? !!m.pro : !!m.model;
        },

        steerOfferCard(m) {
            const card = el('div', 'steer-offer');
            const b = el('button', 'btn btn-small btn-ghost', t('Send as a message'));
            b.type = 'button';
            b.dataset.act = 'msg-steer-offer';
            b.dataset.id = m.id;
            card.appendChild(b);
            return card;
        },

        sendSteerOffer(m) {
            const conv = this.conv;
            if (!conv || !m || !m.steerOffer || m.steerOffer.sent || !m.steerOffer.text) return;
            const offer = Object.assign({}, m.steerOffer, { sent: true });
            Store.patchMessage(conv.id, m.id, { steerOffer: offer });
            this.replaceMessage(Object.assign({}, m, { steerOffer: offer }));
            return this.send(m.steerOffer.text, conv, { attachments: [] });
        },

        pendingCard(m) {
            const card = el('div', 'pending-card');
            card.appendChild(el('span', 'pending-badge', t('Waiting for connection')));
            for (const [label, act] of [[t('Edit'), 'msg-pending-edit'], [t('Delete'), 'msg-pending-delete']]) {
                const b = el('button', 'btn btn-small btn-ghost', label);
                b.type = 'button';
                b.dataset.act = act;
                b.dataset.id = m.id;
                card.appendChild(b);
            }
            return card;
        },

        actionsFor(m) {
            const row = el('div', 'msg-actions');
            if (this.conv && this.conv.support) {
                for (const [icon, title, act] of [['copy', t('Copy'), 'msg-copy'], ['close', t('Delete'), 'msg-delete']]) {
                    const b = el('button', 'msg-action');
                    b.type = 'button';
                    b.setAttribute('aria-label', title);
                    b.dataset.act = act;
                    b.dataset.id = m.id;
                    b.appendChild(Icons.node(icon, { size: 14 }));
                    row.appendChild(b);
                }
                return row;
            }
            const add = (icon, title, act, extra) => {
                const b = el('button', 'msg-action' + (extra && extra.cls ? ' ' + extra.cls : ''));
                b.type = 'button';
                b.setAttribute('aria-label', title);
                b.dataset.act = act;
                b.dataset.id = m.id;
                b.appendChild(Icons.node(icon, { size: 14, filled: !!(extra && extra.filled) }));
                row.appendChild(b);
                return b;
            };

            if (m.role === 'bot' || m.role === 'self') {
                add('copy', t('Copy'), 'msg-copy');
            }
            if (m.role === 'bot') {
                add('refresh', t('Ask again'), 'msg-regenerate');
                if (Speech.canSpeak()) {
                    add(Speech.speakingId === m.id ? 'mute' : 'speaker', t('Read aloud'), 'msg-speak', { cls: 'is-icon' });
                }
                const up = add('thumbUp', t('Good reply'), 'msg-up', { cls: 'is-icon', filled: m.rating === 1 });
                if (m.rating === 1) up.classList.add('is-on');
                const down = add('thumbDown', t('Poor reply'), 'msg-down',
                    { cls: 'is-icon is-down', filled: m.rating === -1 });
                if (m.rating === -1) down.classList.add('is-on');
            }
            if (m.role === 'self') {
                add('pencil', t('Ask this differently'), 'msg-edit');
            }
            if (m.role === 'error') {
                add('refresh', t('Try again'), 'msg-retry');
            }
            if (m.role === 'bot' || m.role === 'self') {
                const more = add('more', t('More'), 'msg-more', { cls: 'is-icon', filled: true });
                more.setAttribute('aria-haspopup', 'menu');
                more.setAttribute('aria-expanded', 'false');
            } else {
                add('rewind', t('Rewind to here'), 'msg-rewind');
                add('close', t('Delete'), 'msg-delete');
            }
            return row;
        },

        moreActionsFor(m) {
            const items = [];
            if (m.role === 'self') items.push(['sendAgain', t('Send again'), 'msg-resend']);
            if (m.role === 'bot') {
                items.push(['quote', t('Quote'), 'msg-quote']);
                items.push(['branch', t('Branch from here'), 'msg-fork']);
                if (window.NymbotTranscripts && this.conv && window.NymbotTranscripts.hasMessage(this.conv.id, m)) {
                    items.push(['tasks', t('Transcript'), 'msg-transcript']);
                }
            }
            items.push(['star', m.pinned ? t('Remove from saved messages') : t('Save this message'), 'msg-pin', { filled: !!m.pinned }]);
            items.push(['memory', t('Remember this'), 'msg-remember']);
            items.push(null);
            if (m.role === 'bot') items.push(['flag', t('Report reply'), 'msg-report']);
            items.push(['rewind', t('Rewind to here'), 'msg-rewind']);
            items.push(['trash', t('Delete'), 'msg-delete', { danger: true }]);
            return items;
        },

        openMessageMenu(m, anchor) {
            const menu = $('msgMenu');
            const again = !menu.hidden && menu.dataset.id === m.id;
            this.closeMessageMenu();
            if (again || !anchor) return;
            this.closeChatMenu();
            menu.textContent = '';
            menu.dataset.id = m.id;
            for (const item of this.moreActionsFor(m)) {
                if (!item) {
                    const sep = el('div', 'menu-sep');
                    sep.setAttribute('role', 'separator');
                    menu.appendChild(sep);
                    continue;
                }
                const [icon, label, act, extra] = item;
                const b = el('button', extra && extra.danger ? 'danger' : null);
                b.type = 'button';
                b.setAttribute('role', 'menuitem');
                b.dataset.act = act;
                b.dataset.id = m.id;
                b.appendChild(Icons.node(icon, { size: 16, filled: !!(extra && extra.filled) }));
                b.appendChild(el('span', 'menu-label', label));
                menu.appendChild(b);
            }
            menu.hidden = false;
            const box = anchor.getBoundingClientRect();
            const height = menu.offsetHeight;
            const width = menu.offsetWidth;
            const below = box.bottom + 4;
            const top = below + height <= innerHeight - 8 ? below : box.top - height - 4;
            const rtl = getComputedStyle(anchor).direction === 'rtl';
            const left = rtl ? box.right - width : box.left;
            menu.style.top = Math.max(8, Math.min(top, innerHeight - height - 8)) + 'px';
            menu.style.left = Math.max(8, Math.min(left, innerWidth - width - 8)) + 'px';
            anchor.setAttribute('aria-expanded', 'true');
            this._msgMenuFrom = anchor;
            menu.querySelector('button').focus({ preventScroll: true });
        },

        closeMessageMenu(refocus) {
            const menu = $('msgMenu');
            if (!menu || menu.hidden) return;
            menu.hidden = true;
            menu.textContent = '';
            delete menu.dataset.id;
            const from = this._msgMenuFrom;
            this._msgMenuFrom = null;
            if (!from) return;
            from.setAttribute('aria-expanded', 'false');
            if (refocus && from.isConnected) from.focus({ preventScroll: true });
        },

        messageMenuKey(e) {
            const items = [...$('msgMenu').querySelectorAll('button')];
            const at = items.indexOf(document.activeElement);
            const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
            if (e.key === 'Tab') { this.closeMessageMenu(true); return; }
            if (to === undefined || !items.length) return;
            e.preventDefault();
            items[(to + items.length) % items.length].focus();
        },

        showActions(row) {
            setTimeout(() => {
                if (row.isConnected && row.classList.contains('is-open')) row.scrollIntoView({ block: 'nearest' });
            }, 170);
        },

        appendMessage(m, quiet) {
            const box = $('messages');
            if (box.querySelector('.empty')) {
                box.innerHTML = '';
                this._lastGroup = null;
                this._lastKey = null;
            }
            const { group, grouped } = this.groupFor(m);
            const node = this.messageNode(m, grouped);
            if (this._draftHandoff) {
                this._draftHandoff = false;
                if (m.role === 'bot') node.classList.add('from-draft');
            }
            group.querySelector('.message-group-stack').appendChild(node);
            if (!quiet) {
                if (m.role === 'bot') {
                    this._pinnedReply = node;
                    this.pinReply(node);
                } else if (m.role === 'self' || !(this._pinnedReply && this._pinnedReply.isConnected)) {
                    this.scrollToBottom();
                }
            }
            return node;
        },

        replaceMessage(m) {
            const old = $('messages').querySelector(`.chat-message[data-id="${m.id}"]`);
            if (!old) return null;
            const grouped = old.classList.contains('bubble-grouped');
            const node = this.messageNode(m, grouped);
            node.classList.add('is-replaced');
            old.replaceWith(node);
            this.syncFollowUps();
            if (this.offersNext(m) && this.conv && Chat.prewarm) Chat.prewarm(this.conv, m);
            if (window.NymbotTasks) window.NymbotTasks.refresh(this);
            return node;
        },

        // Continuing a capped run

        continueLine() {
            const cap = Number(this.settings.autoContinue) || 0;
            if (cap < 0) return t('If it runs out of room, it carries on by itself until your Pro balance runs out. You can change this in Settings.');
            if (cap > 0) return t('If it runs out of room, it carries on by itself for up to {n} more Pro credits. You can change this in Settings.', { n: creditAmount(cap) });
            return t('If it runs out of room, it stops and asks you. You can change this in Settings.');
        },

        /// -1 means the user's whole balance, which is still a real ceiling.
        continueBudget(turn) {
            const cap = Number(this.settings.autoContinue) || 0;
            const spent = (turn && turn.continued) || 0;
            if (cap === 0) return 0;
            if (cap < 0) {
                const have = this.balance.pro;
                return have == null ? 0 : Math.max(0, have);
            }
            return Math.max(0, cap - spent);
        },

        carryLeft(turn) {
            return (Number(this.settings.autoContinue) || 0) < 0 ? Infinity : this.continueBudget(turn);
        },

        legBudget(left) {
            if (!((Number(this.settings.autoContinue) || 0) > 0) || !Number.isFinite(left)) return null;
            return Math.max(0.001, Math.floor(left * 1000) / 1000);
        },

        async legPause(turn, ms) {
            const until = Date.now() + ms;
            while (!turn.stopped) {
                const left = until - Date.now();
                if (left <= 0) break;
                await new Promise(r => setTimeout(r, Math.min(250, left)));
            }
        },

        /// Spends the user's budget one leg at a time, reporting each leg's cost.
        async continueRun(turn, res) {
            if (turn.stopped) return;
            if (turn.noCarry && !res.background) return;
            const convId = turn.convId;
            let token = res.resumeToken;
            const research = res.research ? (turn.research || true) : null;
            if (res.background && Background) {
                await Background.follow(this, turn, res);
                return;
            }
            let stall = GitRun.stallWait(res);
            let stallResumes = 0;
            if (!token && !res.capStopped) {
                this.runNote(turn, t('That answer stopped early and could not be resumed. Ask again to pick it up.'));
                return;
            }
            if (!token && res.capStopped) {
                this.runNote(turn, t('That answer stopped early to stay inside this chat\'s spending cap.'));
                return;
            }
            let left = research ? Infinity : this.carryLeft(turn);
            if (turn.manual && !(left > 0)) left = Infinity;
            if (stall == null && left <= 0) {
                this.runNote(turn, t('That answer stopped early — the task needs more steps than one turn holds. Set “When a repo task runs out of room” in Settings and Nymbot will carry on by itself.'));
                return;
            }
            if (stall == null && Background && !turn.bgOff) {
                const startConv = Store.conversation(convId);
                if (startConv) await Background.askOnce(this, startConv, turn, { research: !!research, team: !!turn.team });
                if (turn.stopped) return;
            }

            let legs = 0;
            let stalls = 0;
            while (token && !turn.stopped
                && (stall != null ? stallResumes < GitRun.MAX_STALL_RESUMES : left > 0)) {
                if (stall != null) {
                    stallResumes++;
                    legs = 1;
                    await this.stallPause(turn, stall, stallResumes);
                    if (turn.stopped) break;
                } else if (legs++) {
                    const gap = LEG_GAP_MS + Math.round(Math.random() * LEG_GAP_JITTER_MS);
                    this.turnLabel(turn, t('Pausing a moment so the next step does not crowd the last'));
                    await this.legPause(turn, gap);
                    if (turn.stopped) break;
                }
                const stored = Store.conversation(convId);
                if (!stored) return;
                const conv = turn.pick ? this.withPick(stored, turn.pick) : stored;
                const capStop = this.capStopsLeg(conv);
                if (capStop) {
                    this.runNote(turn, capStop);
                    return;
                }
                this.turnLabel(turn, t('Carrying on where it left off'));
                const background = Background && !turn.bgOff && stall == null
                    ? await Background.grantWithPush(this, conv, turn, { research: !!research, team: !!turn.team })
                    : null;
                let next;
                try {
                    next = await Chat.send(conv, t('Continue.'), this.turnSettings(), {
                        resume: token,
                        maxCost: Caps.maxCost(conv, true, this.models),
                        budget: research ? null : this.legBudget(left),
                        background,
                        research,
                        controller: turn.controller,
                        onStatus: (text) => this.turnStatus(turn, text),
                        onStep: (step) => this.localStep(turn, step),
                        onSlot: (waiting) => this.turnState(turn, { slot: waiting }),
                        onClaiming: (on) => this.turnState(turn, { claiming: on }),
                        onTurn: (eventId, signer, info) => {
                            this.bindRun(turn, convId, null, eventId, signer, info);
                            this.watchTurn(turn, eventId, signer);
                        }
                    });
                } catch (e) {
                    this.stopWatchingTurn(turn);
                    if (turn.stopped) return;
                    if (e && e.stopped) {
                        turn.outcome = 'stopped';
                        this.runNote(turn, t('Stopped.'));
                        return;
                    }
                    if (e && e.noCredits) {
                        if (e.resumeToken) this.keepResume(turn, e.resumeToken, research);
                        turn.outcome = 'paused';
                        this.creditRefused(turn, e);
                        return;
                    }
                    if (e && e.capExceeded) {
                        if (e.resumeToken) this.keepResume(turn, e.resumeToken, research);
                        this.runNote(turn, t('Stopped: carrying on could go past this chat\'s spending cap.'));
                        return;
                    }
                    if (stall == null && e && e.failed && e.resumeToken) {
                        this.keepResume(turn, e.resumeToken, research);
                        turn.outcome = 'failed';
                        this.runNote(turn, (e && e.message) || t('Could not carry on from there.'));
                        return;
                    }
                    if (stall != null && e && e.resumable && e.resumeToken && !turn.stopped
                        && stallResumes < GitRun.MAX_STALL_RESUMES) {
                        token = e.resumeToken;
                        this.keepResume(turn, token, research);
                        continue;
                    }
                    if (e && e.resumable && e.resumeToken && stalls < LEG_STALL_WAITS_MS.length
                        && !turn.stopped) {
                        const wait = LEG_STALL_WAITS_MS[stalls++];
                        token = e.resumeToken;
                        this.keepResume(turn, token, research);
                        legs = 0;
                        this.runNote(turn, t('That step could not go out — the gateway is busy. Nothing is lost; trying again in {n} seconds.',
                            { n: Math.round(wait / 1000) }), 'retry');
                        await this.legPause(turn, wait);
                        continue;
                    }
                    if (e && e.resumable) {
                        if (e.resumeToken) this.keepResume(turn, e.resumeToken, research);
                        turn.outcome = 'failed';
                        this.runNote(turn, t('Stopped there — the gateway stayed busy. The work so far is saved, so ask it to carry on later.'));
                        return;
                    }
                    this.keepResume(turn, null);
                    this.runNote(turn, (e && e.message) || t('Could not carry on from there.'));
                    return;
                }
                stalls = 0;
                this.stopWatchingTurn(turn);

                if (next.stopped) {
                    if (Array.isArray(next.plan)) turn.plan = next.plan;
                    this.runNote(turn, t('Stopped.'));
                    turn.stopped = true;
                    turn.outcome = 'stopped';
                    return;
                }
                if (next.handedOff && next.background) {
                    if (turn.lastReplyId) Store.patchMessage(convId, turn.lastReplyId, { resume: undefined });
                    this.chargeFrom(conv, next);
                } else {
                    this.placeLeg(turn, conv, next);
                }
                left = research ? Infinity : this.carryLeft(turn);
                token = next.truncated ? next.resumeToken : null;
                if (next.failed) {
                    turn.outcome = 'failed';
                    return;
                }
                if (next.background && Background) {
                    await Background.follow(this, turn, next);
                    return;
                }
                stall = GitRun.stallWait(next);
                if (stall != null) continue;

                if (token && !research && !(Number(this.settings.autoContinue) || 0)) {
                    this.runNote(turn, t('That answer stopped early — the task needs more steps than one turn holds. Set “When a repo task runs out of room” in Settings and Nymbot will carry on by itself.'));
                    return;
                }
                if (token && left <= 0) {
                    this.runNote(turn, t('Budget spent — {n} credits on carrying that on. Raise it in Settings to go further.',
                        { n: creditAmount(turn.continued) }));
                    return;
                }
            }
            if (token && stall != null && !turn.stopped) {
                this.runNote(turn, t('Stopped there — the gateway stayed busy. The work so far is saved, so ask it to carry on later.'));
                return;
            }
            if (turn.continued && !token) {
                this.runNote(turn, t('Finished. Carrying on cost {n} extra credits.', { n: creditAmount(turn.continued) }));
            }
        },

        placeLeg(turn, conv, next) {
            const convId = turn.convId;
            const label = next.modelLabel
                || (next.pro ? ((conv.proModel || this.settings.proModel || {}).label || null) : null);
            const rid = this.replyIdFor(next);
            if (this.landedBefore(convId, rid)) {
                if (Array.isArray(next.plan)) turn.plan = next.plan;
                this.takeLanded(turn, convId, rid, next);
                const spent = Number(next.cost) || 0;
                if (turn.ownLeg) turn.ownLeg = false;
                else turn.continued = (turn.continued || 0) + spent;
                this.creditBalance(next.pro,
                    next.balanceCredits != null ? next.balanceCredits : next.balance, conv);
                return;
            }
            if (turn.lastReplyId) Store.patchMessage(convId, turn.lastReplyId, { resume: undefined });
            const more = {
                id: rid,
                resume: this.resumeFrom(next),
                role: 'bot',
                content: next.reply,
                thinking: next.thinking || null,
                cost: next.cost || 0,
                pro: !!next.pro,
                model: label,
                ...this.modelStamp(label, [{ key: next.modelKey }, conv.mediaModel, conv.proModel, this.settings.proModel]),
                sources: next.sources || null,
                team: Team.carry(next),
                followUps: next.followUps || null,
                serverRuns: next.serverRuns || null,
                serverRunCredits: next.serverRunCredits || 0,
                actions: next.actions || null,
                calls: next.modelCalls || 1,
                ...(next.jobCalls > 0 && (next.pendingTool || next.ask || next.proposal) ? { jobCalls: next.jobCalls } : null),
                task: next.taskType || null,
                checkpoint: next.checkpoint || null,
                staged: next.staged || null,
                continued: true,
                pendingTool: window.NymbotConnectors ? window.NymbotConnectors.pendingFrom(next) : null,
                ask: next.ask || null,
                proposal: next.proposal || null,
                ts: Date.now()
            };
            if (Array.isArray(next.plan)) turn.plan = next.plan;
            more.replyTo = next.replyTo || turn.runId || null;
            more.askedBy = turn.asked || null;
            if (more.checkpoint) Chat.rememberBranches(conv, more.checkpoint);
            this.placeMessage(convId, more, turn);
            if (more.checkpoint && PrWatch) PrWatch.auto(this, conv, more).catch(() => { });
            turn.lastReplyId = more.id;
            turn.outcome = this.outcomeOf(more, next);
            Artifacts.harvest(convId, more);
            const legSpent = ServerRun ? ServerRun.totalCost(more) : more.cost;
            Store.recordUsage(legSpent, !!next.pro);
            this.bumpStats(Store.conversation(convId) || conv, legSpent, !!next.pro);
            if (turn.ownLeg) turn.ownLeg = false;
            else turn.continued = (turn.continued || 0) + (legSpent || 0);
            this.creditBalance(next.pro,
                next.balanceCredits != null ? next.balanceCredits : next.balance, conv);
            return more;
        },

        capStopsLeg(conv) {
            if (!Caps.any(conv)) return null;
            const check = Caps.check(conv, { tier: 'pro', high: 0 }, this.models);
            return check.state === 'block' ? t('Stopped: this chat has reached its spending cap.') : null;
        },

        async stallPause(turn, ms, attempt) {
            const until = Date.now() + ms;
            while (!turn.stopped) {
                const left = until - Date.now();
                if (left <= 0) break;
                const line = GitRun.stallLine(left, attempt);
                this.turnLabel(turn, line);
                this.turnStatus(turn, line);
                await new Promise(r => setTimeout(r, Math.min(1000, left)));
            }
            this.turnStatus(turn, null);
        },

        // Turn progress

        /// The worker sends facts; the wording is client-side so it translates.
        progressLine(step, legged) {
            switch (step && step.kind) {
                case 'routing':
                    return step.resumed
                        ? t('Carrying on where it left off')
                        : (step.model && step.model !== 'auto'
                            ? t('Routing to {model}', { model: step.model })
                            : t('Routing this one'));
                case 'stage':
                    switch (step.stage) {
                        case 'reading': return t('Reading this conversation back off the relays');
                        case 'encrypting': return t('Encrypting your message end-to-end');
                        case 'opening': return t('Opening your message on Nymbot\'s server');
                        case 'sealing': return t('Encrypting the reply to you');
                        default: return '';
                    }
                case 'route':
                    return step.seeing
                        ? t('Sending the picture to a model that can see it')
                        : t('Taking the {task} route', { task: this.routeLabel(step.task) });
                case 'search':
                    return t('Searching the web for “{query}”', { query: step.query || '' });
                case 'page':
                    return t('Reading {url}', { url: step.url || '' });
                case 'vision':
                    return step.images > 1
                        ? t('Looking at {n} pictures', { n: step.images })
                        : t('Looking at the picture');
                case 'model':
                    return step.of > 1 && !legged
                        ? t('Model call {n} of {total}', { n: step.call, total: step.of })
                        : t('Asking {model}', { model: step.model || '' });
                case 'effort':
                    return step.stage === 'planning'
                        ? t('Planning the answer before writing it')
                        : t('Reading the answer back against the question');
                case 'connector':
                    return window.NymbotConnectors ? window.NymbotConnectors.progressLine(step) : '';
                case 'tool':
                    if (step.connector && window.NymbotConnectors) return window.NymbotConnectors.progressLine(step);
                    return step.target
                        ? t('{tool}: {target}', { tool: this.toolLabel(step.tool), target: step.target })
                        : this.toolLabel(step.tool);
                case 'thinking':
                case 'say':
                    return step.text || '';
                case 'check':
                    return step.tool === 'nudge' && step.text
                        ? t('Progress check: {note}', { note: step.text })
                        : t('Progress check: on track');
                default:
                    return '';
            }
        },

        routeLabel(task) {
            switch (task) {
                case 'coding': return t('coding');
                case 'reasoning': return t('reasoning');
                case 'creative': return t('creative');
                case 'translation': return t('translation');
                default: return t('general');
            }
        },

        trimProgress(steps) {
            const out = [];
            for (const step of steps) {
                const before = out[out.length - 1];
                if (step && step.kind === 'model' && !(step.of > 1) && before
                    && before.kind === 'routing' && before.model === step.model) {
                    continue;
                }
                out.push(step);
            }
            return out;
        },

        toolLabel(name) {
            switch (name) {
                case 'list_directory': return t('Listing files');
                case 'list_files': return t('Listing files');
                case 'read_file': return t('Reading');
                case 'search_code': return t('Searching the code');
                case 'glob': return t('Finding files');
                case 'write_file': return t('Writing');
                case 'edit_file': return t('Editing');
                case 'delete_file': return t('Deleting');
                case 'move_file': return t('Moving');
                case 'git_diff': return t('Reviewing the changes');
                case 'commit': return t('Committing');
                case 'ci_status': return t('Checking CI');
                case 'ci_logs': return t('Reading CI logs');
                case 'read_issue': return t('Reading the issue');
                case 'read_pull_request': return t('Reading the pull request');
                case 'explore': return t('Exploring');
                case 'create_branch': return t('Creating a branch');
                case 'open_pull_request': return t('Opening a pull request');
                case 'recall': return t('Looking back through this chat');
                case 'create_file': return t('Making a file');
                default: return t('Working');
            }
        },

        legged(turn) {
            const conv = turn && Store.conversation(turn.convId);
            if (turn && (turn.background || turn.research || turn.team)) return true;
            if (conv && (Chat.reposFor(conv).length || Chat.connectorsFor(conv).length)) return true;
            return ((turn && turn.steps) || []).some(s => s && ['tool', 'connector', 'server-run'].includes(s.kind));
        },

        renderProgress(turn) {
            const node = turn && turn.node;
            if (!node || !node.isConnected || (!this.settings.showProgress && !turn.research && !turn.team)) return;
            const box = node.querySelector('.bot-progress');
            if (!box) return;
            if (turn.team) {
                Team.render(box, turn.steps, turn.team);
                this.followTurn(turn);
                return;
            }
            if (turn.research) {
                Research.render(box, turn.steps);
                this.followTurn(turn);
                return;
            }
            box.innerHTML = '';
            const rows = [];
            let open = null;
            const legged = this.legged(turn);
            for (const step of this.trimProgress(turn.steps)) {
                const at = Number(step && step.at) || 0;
                if (step && step.kind === 'say') {
                    if (step.text) turn.said = String(step.text);
                    continue;
                }
                if (step && step.kind === 'end') {
                    if (open && at > 0 && !(open.until > 0)) open.until = at;
                    open = null;
                    continue;
                }
                const line = this.progressLine(step, legged);
                if (!line) continue;
                if (open && open.line === line) continue;
                if (open && at > 0 && !(open.until > 0)) open.until = at;
                open = { line, at, until: 0, thought: step.kind === 'thinking' };
                rows.push(open);
            }
            const Tasks = window.NymbotTasks;
            if (turn.said) {
                const said = el('div', 'progress-say', turn.said);
                said.dir = 'auto';
                said.dataset.i18nSkip = '';
                box.appendChild(said);
            }
            // Only the last few: this sits under a spinner.
            for (const r of rows.slice(-4)) {
                const row = el('div', 'progress-step' + (r.thought ? ' is-thought' : ''), r.line);
                if (Tasks && r.at > 0 && !r.thought && (r.until > 0 || r === open)) {
                    row.appendChild(document.createTextNode(' · '));
                    row.appendChild(Tasks.timed(el('span', 'progress-time'), r.at, r.until));
                }
                box.appendChild(row);
            }
            if (Tasks) Tasks.ticking();
            this.followTurn(turn);
        },

        /// Stops when the turn ends and never blocks the send.
        watchTurn(turn, eventId, signer, opts) {
            this.stopWatchingTurn(turn);
            if (!(opts && opts.quiet)) {
                turn.eventId = eventId;
                const watched = Store.conversation(turn.convId);
                Notify.watch(turn.convId, eventId, signer, { key: turn.id, asked: turn.runId, anon: !!(watched && watched.anon), startedAt: turn.startedAt });
            }
            turn.steps = (turn.steps || []).filter(s => s && s.local);
            let after = 0;
            let draftAfter = 0;
            let alive = true;
            let wake = null;
            let missed = false;
            const ofRun = !!(opts && opts.run);
            let leg = null;
            const off = ofRun ? () => { } : Chat.onProgress(eventId, () => { if (wake) wake(60); else missed = true; });
            turn.watch = () => { alive = false; off(); if (wake) wake(0); };
            const remote = !signer && Identity.isRemote;
            const read = (o) => (opts && typeof opts.via === 'function'
                ? opts.via(() => Chat.progress(eventId, after, o))
                : Chat.progress(eventId, after, o));
            const tick = async () => {
                while (alive) {
                    try {
                        let draft = null;
                        missed = false;
                        const steps = (await read({
                            signer, draftAfter, run: ofRun, leg,
                            onLeg: (now) => {
                                if (!alive || now === leg) return;
                                leg = now;
                                after = 0;
                                draftAfter = 0;
                                turn.legWatch = now;
                                if (opts && typeof opts.onMove === 'function') opts.onMove();
                                turn.steps = [];
                                turn.draft = null;
                                this.dropDraft(turn);
                                this.renderProgress(turn);
                                if (window.NymbotTasks) window.NymbotTasks.refresh(this);
                            },
                            onDraft: (d) => { draft = d; },
                            onStall: () => { if (alive && opts && typeof opts.onStall === 'function') opts.onStall(); },
                            onPlan: (plan) => {
                                turn.plan = plan;
                                this.renderCard(turn);
                                if (window.NymbotTasks) window.NymbotTasks.refresh(this);
                            }
                        })) || [];
                        if (!alive) return;
                        if (steps.length) {
                            after = steps[steps.length - 1].n || after;
                            if (ofRun && opts && typeof opts.onMove === 'function'
                                && steps.some(x => x && x.kind === 'stage' && x.stage === 'sealing')) opts.onMove();
                            for (const s of steps) {
                                if (s && s.kind === 'branch') {
                                    this.noteBranch(turn, s);
                                    continue;
                                }
                                if (s && s.kind === 'context') {
                                    this.noteContext(turn, s);
                                    continue;
                                }
                                if (s && s.kind === 'plan') {
                                    const plan = Chat.planOf(s.items);
                                    if (plan) turn.plan = plan;
                                    this.renderCard(turn);
                                    continue;
                                }
                                turn.steps.push(s && !(Number(s.at) > 0) ? Object.assign({ at: Date.now() }, s) : s);
                                if (s && s.kind === 'routing' && s.resumed && typeof turn.onResumed === 'function') {
                                    const taken = turn.onResumed;
                                    turn.onResumed = null;
                                    try { taken(); } catch (_) { }
                                }
                            }
                            if (window.NymbotTasks) window.NymbotTasks.seen(this, turn, steps);
                            if (window.NymbotTranscripts) window.NymbotTranscripts.steps(this, turn, steps);
                            this.renderProgress(turn);
                        }
                        if (draft) {
                            draftAfter = draft.seq;
                            turn.draft = draft.text;
                            this.renderDraft(turn);
                        }
                    } catch (_) { }
                    const fast = !!turn.draft && !turn.research;
                    await new Promise((r) => {
                        const pause = missed ? 60 : (remote ? 5000 : (fast ? 600 : 2000));
                        missed = false;
                        let timer = setTimeout(() => { wake = null; r(); }, pause);
                        wake = (ms) => {
                            wake = null;
                            clearTimeout(timer);
                            timer = setTimeout(r, ms);
                        };
                    });
                }
            };
            tick().catch(() => { });
        },

        noteContext(turn, step) {
            const tokens = Number(step && step.tokens);
            if (!(tokens > 0)) return;
            turn.context = { tokens, limit: Number(step.limit) > 0 ? Number(step.limit) : 0 };
            if (this.conv && this.conv.id === turn.convId) this.refreshContextChip();
        },

        liveContext(use) {
            if (!this.conv || !use) return null;
            let live = null;
            for (const turn of this.turnsIn(this.conv.id)) {
                if (turn && turn.context && (!live || turn.context.tokens > live.tokens)) live = turn.context;
            }
            if (!live) return null;
            const limit = live.limit || use.limit;
            if (!(limit > 0)) return null;
            return { tokens: live.tokens, limit, percent: Math.max(0, Math.min(100, Math.round(live.tokens * 100 / limit))) };
        },

        noteBranch(turn, step) {
            turn.branches = GitRun.branchSteps((turn.branches || []).concat([step]));
            const conv = Store.conversation(turn.convId);
            try { Chat.rememberBranchStep(step, conv); } catch (_) { }
            this.renderCard(turn);
            if (window.NymbotTasks) window.NymbotTasks.refresh(this);
            if (window.NymbotRuns && window.NymbotRuns.render) window.NymbotRuns.render(this);
        },

        localStep(turn, step) {
            if (!turn || !step) return;
            turn.steps = (turn.steps || []).concat([Object.assign({ at: Date.now() }, step, { local: true })]);
            if (window.NymbotTranscripts) window.NymbotTranscripts.steps(this, turn, [step]);
            this.renderProgress(turn);
        },

        renderDraft(turn) {
            if (!turn) return;
            if (!turn.draft) {
                this.dropDraft(turn);
                return;
            }
            const node = turn.node;
            if (!node || !node.isConnected) return;
            if (!turn.pin) turn.pin = { follow: this.nearBottom(), placed: $('messages').scrollTop };
            let msg = turn.draftNode && turn.draftNode.msg;
            if (!msg || !msg.isConnected) {
                msg = el('div', 'chat-message is-draft');
                msg.dataset.role = 'bot';
                msg.appendChild(el('span', 'message-author bot-author', C.botName));
                const body = el('span', 'message-content');
                body.appendChild(el('div', 'msg-text'));
                msg.appendChild(body);
                const group = el('div', 'message-group group-bot');
                const avatarBox = el('div', 'message-group-avatar');
                const img = document.createElement('img');
                img.className = 'avatar-bubble';
                img.alt = '';
                img.src = C.botAvatar;
                avatarBox.appendChild(img);
                const stack = el('div', 'message-group-stack');
                stack.appendChild(msg);
                group.appendChild(avatarBox);
                group.appendChild(stack);
                $('messages').insertBefore(group, node);
                turn.draftNode = { msg, group };
            }
            const text = msg.querySelector('.msg-text');
            text.innerHTML = MD.render(turn.draft, {
                wrap: this.settings.codeWrap,
                lineNumbers: this.settings.lineNumbers
            });
            text.appendChild(el('span', 'stream-caret'));
            turn.drafted = true;
            this.followTurn(turn);
        },

        dropDraft(turn) {
            const d = turn && turn.draftNode;
            if (!d) return;
            turn.draftNode = null;
            if (d.group) d.group.remove();
            else if (d.msg) d.msg.remove();
            this._draftHandoff = true;
        },

        followTurn(turn) {
            const d = turn && turn.draftNode;
            const node = d && d.msg;
            if (!turn || !turn.pin || !node || !node.isConnected) {
                if (this.nearBottom()) this.scrollToBottom();
                return;
            }
            if (!turn.pin.follow) return;
            const box = $('messages');
            if (Math.abs(box.scrollTop - turn.pin.placed) > 2) {
                turn.pin.follow = false;
                return;
            }
            this._pinnedReply = node;
            turn.pin.placed = this.pinReply(node);
        },

        stopWatchingTurn(turn) {
            if (turn && turn.watch) {
                try { turn.watch(); } catch (_) { }
                turn.watch = null;
            }
            if (turn) {
                turn.draft = null;
                this.dropDraft(turn);
            }
        },

        scrollToBottom(instant) {
            this._pinnedReply = null;
            const box = $('messages');
            if (instant) {
                const before = box.style.scrollBehavior;
                box.style.scrollBehavior = 'auto';
                box.scrollTop = box.scrollHeight;
                box.style.scrollBehavior = before;
            } else {
                box.scrollTop = box.scrollHeight;
            }
            $('jumpBtn').hidden = true;
        },

        nearBottom() {
            const box = $('messages');
            return box.scrollHeight - box.scrollTop - box.clientHeight < 120;
        },

        replyTop(node) {
            const box = $('messages');
            const top = node.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
            return Math.max(0, Math.round(top - REPLY_PIN_MARGIN));
        },

        pinReply(node) {
            const box = $('messages');
            if (!node || !node.isConnected) return box.scrollTop;
            const before = box.style.scrollBehavior;
            box.style.scrollBehavior = 'auto';
            box.scrollTop = Math.min(this.replyTop(node), box.scrollHeight - box.clientHeight);
            box.style.scrollBehavior = before;
            $('jumpBtn').hidden = this.nearBottom() || !!$('messages').querySelector(':scope > .empty');
            return box.scrollTop;
        },

        typeInto(node, message) {
            const speeds = { slow: 26, normal: 12, fast: 5 };
            const step = speeds[this.settings.typewriterSpeed] || 12;
            const target = message.content || '';
            const text = node.querySelector('.msg-text');
            if (!text) return Promise.resolve();
            const caret = el('span', 'stream-caret');
            let at = 0;
            const box = $('messages');
            let follow = true;
            let placed = box.scrollTop;
            return new Promise((resolve) => {
                const whole = () => {
                    clearTimeout(this._typeTimer);
                    if (this._typeFinish === whole) this._typeFinish = null;
                    if (node.isConnected) {
                        text.innerHTML = MD.render(target, {
                            wrap: this.settings.codeWrap,
                            lineNumbers: this.settings.lineNumbers,
                            media: message.task || null
                        });
                        if (window.NymbotRunner) window.NymbotRunner.decorate(text);
                    }
                    resolve();
                };
                this._typeFinish = whole;
                const tick = () => {
                    if (!node.isConnected || document.hidden) { whole(); return; }
                    if (follow && Math.abs(box.scrollTop - placed) > 2) follow = false;
                    at = Math.min(target.length, at + Math.max(2, Math.round(target.length / 90)));
                    const partial = target.slice(0, at);
                    text.innerHTML = MD.render(partial, {
                        wrap: this.settings.codeWrap,
                        lineNumbers: this.settings.lineNumbers,
                        media: message.task || null
                    });
                    text.appendChild(caret);
                    if (follow) placed = this.pinReply(node);
                    if (at >= target.length) {
                        caret.remove();
                        if (this._typeFinish === whole) this._typeFinish = null;
                        if (window.NymbotRunner) window.NymbotRunner.decorate(text);
                        resolve();
                        return;
                    }
                    this._typeTimer = setTimeout(tick, step);
                };
                tick();
            });
        },

        // Sending

        async send(override, target, opts) {
            const conv = target || this.conv;
            if (!conv) return;
            const input = $('input');
            const typed = override != null ? override : input.value.trim();
            if (!typed) return;
            const key = conv.id + '\n' + typed;
            if (this._preparing.has(key)) return;
            this._preparing.add(key);
            const release = () => { this._preparing.delete(key); };
            try {
                return await this.sendNow(conv, typed, override, opts || {}, release);
            } finally {
                release();
            }
        },

        longTextModel(conv) {
            const cat = this.models;
            const picked = (conv && conv.proModel) || (!(conv && (conv.frozenModel || conv.modelPin)) && this.settings && this.settings.proModel) || null;
            const key = picked && picked.key ? picked.key : '';
            const rows = cat && Array.isArray(cat.models) ? cat.models.filter(m => m && m.key && !m.command && (!m.kind || m.kind === 'chat')) : [];
            const row = key ? rows.find(m => m.key === key) : null;
            return {
                label: row ? (row.label || row.key) : (picked ? (picked.label || key) : t('the standard model')),
                context: row ? Number(row.context) || 0 : Number(cat && cat.standardContext) || 128000,
                out: row ? Number(row.outTokens) || 0 : Number(cat && cat.standardOut) || 8192,
                rows
            };
        },

        async longTextGate(conv, wireText) {
            const LT = window.NymLongText;
            const own = LT.bodyCost(wireText);
            const cost = own + Chat.historyCost(conv, this.settings, own, this.models);
            if (cost <= LT.BODY_MAX) return { go: true };
            const model = this.longTextModel(conv);
            const got = LT.contextCheck(cost, model.context, model.out);
            if (got.ok) return { go: true };
            const longer = model.rows
                .filter(m => Number(m.context) > 0 && LT.contextCheck(cost, m.context, m.outTokens).ok)
                .sort((a, b) => Number(a.context) - Number(b.context))[0] || null;
            const chunks = LT.chunksFor(wireText, got.limit);
            const kb = Math.max(1, Math.round(cost / 1024));
            const body = t('This message is about {kb} KB (about {tokens} tokens), and {model} reads at most about {limit} tokens at once. Nothing has been sent or charged yet.', { kb: window.NymbotI18n.count(kb), tokens: window.NymbotI18n.count(got.tokens), model: model.label, limit: window.NymbotI18n.count(got.limit) });
            const choice = await this.ask({
                title: t('Too long for this model'),
                body: longer
                    ? body + ' ' + t('{longer} can read all of it, or it can go as {n} separate questions, each charged as it is sent.', { longer: longer.label || longer.key, n: chunks.length })
                    : body + ' ' + t('It can go as {n} separate questions, each charged as it is sent.', { n: chunks.length }),
                confirm: longer ? t('Switch to {model}', { model: longer.label || longer.key }) : t('Send in {n} parts', { n: chunks.length }),
                alt: longer ? t('Send in {n} parts', { n: chunks.length }) : ''
            });
            if (choice === 'alt') return { go: false, chunks };
            if (!choice) return { go: false };
            return longer ? { go: true, switchTo: longer } : { go: false, chunks };
        },

        async sendNow(conv, typed, override, opts, release) {
            const input = $('input');
            const bare = !!opts.bare;
            if (conv.support) return this.sendSupport(conv, typed, override == null);
            Notify.askOnce();
            this._pinnedReply = null;
            const here = () => !!(this.conv && this.conv.id === conv.id);
            const started = () => {
                release();
            };
            const carried = Array.isArray(opts.attachments);
            const composing = here() && !bare && !carried;
            const attachments = carried ? opts.attachments.slice() : (composing ? this.attachments.slice() : []);
            const quote = carried ? (opts.quote || null) : (composing ? this.quote : null);
            const giving = override == null || !!opts.returns;
            const restore = () => {
                if (!giving) return;
                this.giveBack(conv, { typed, attachments, quote }, true);
            };
            if (override == null) {
                Store.setDraft(conv.id, '');
                if (here()) {
                    input.value = '';
                    this.autoGrow();
                    this.updateHints();
                    this.hideSuggest();
                }
            }
            const clearComposer = () => {
                if (!composing) return;
                if (!here()) {
                    this.dropHeld(conv.id, attachments, quote);
                    return;
                }
                this.attachments = this.attachments.filter(a => !attachments.includes(a));
                if (this.quote === quote) this.quote = null;
                this.renderAttachments();
                this.renderQuote();
            };

            if (override == null && await this.handleCommand(typed)) return;

            if (navigator.onLine === false && !opts.reuse) {
                clearComposer();
                this.holdOffline(conv, typed, attachments, quote, { bare, unattended: !!opts.unattended });
                started();
                return;
            }

            let mention = null;
            if (!bare && Mention.parse(typed)) {
                if (!this.models) await this.loadMentionModels();
                mention = this.models ? Mention.apply(typed, this.models) : { unknown: Mention.parse(typed).name };
                if (mention && mention.model && !mention.text) {
                    this.note(t('Say what to ask {name} after the mention.', { name: mention.model.label }), conv.id);
                    restore();
                    return;
                }
                const wallet = conv.anon ? this.anonBalance : this.balance;
                if (mention && mention.model && wallet.pro != null && !(wallet.pro > 0)) {
                    this.note(t('@{name} answers from your Pro balance, which is empty, so nothing was sent.',
                        { name: mention.model.key }), conv.id, { offer: ['add-pro'] });
                    restore();
                    return;
                }
            }
            const asked = mention && mention.model ? Mention.pinned(mention.model) : null;
            const pick = asked ? { pro: asked, media: null, source: 'chat', fallback: null } : await this.sendPick(conv);
            const runConv = this.withPick(conv, pick);
            let text = asked ? mention.text : (bare ? typed : this.withMediaModel(typed, runConv));

            const research = bare ? null : Research.claim(this, runConv, asked ? text : typed, !opts.unattended);
            if (research && research.blocked) {
                this.note(research.blocked, conv.id, research.pickPro ? { offer: ['pick-pro'] } : null);
                restore();
                return;
            }
            if (research) text = research.question;
            const team = bare ? null : Team.claim(this, runConv, !!research);

            if (!asked && !this.freeAllows()) {
                this.offerUpgrade();
                restore();
                return;
            }

            if (attachments.some(a => (a.kind === 'image' || a.kind === 'video') && !a.url)) {
                const stranded = await this.settleAttachments(attachments);
                if (stranded.length) {
                    const go = await this.ask({
                        title: t('Send without the pictures?'),
                        body: (stranded.length === 1
                            ? t('{name} could not be uploaded, so Nymbot will not be able to see it. Send the message anyway?',
                                { name: stranded[0].name })
                            : t('{names} could not be uploaded, so Nymbot will not be able to see them. Send the message anyway?',
                                { names: stranded.map(a => a.name).join(', ') })),
                        confirm: t('Send anyway')
                    });
                    if (!go) {
                        restore();
                        return;
                    }
                }
            }

            const archiveAt = attachments.findIndex(a => a.kind === 'archive');
            if (archiveAt >= 0) {
                const zip = attachments[archiveAt];
                const anonSigner = conv.anon && window.NymbotAnon ? window.NymbotAnon.signer(window.NymbotAnon.forConv(conv)) : null;
                this.toast(t('Uploading {name}…', { name: zip.name }));
                let up;
                try {
                    up = await Attach().uploadArchive(zip, anonSigner);
                } catch (e) {
                    this.toast((e && e.message) || t('The zip file could not be uploaded.'));
                    restore();
                    return;
                }
                this.updateConversation(conv.id, { archive: { id: up.id, name: up.name }, silent: true });
                conv.archive = { id: up.id, name: up.name };
                attachments.splice(archiveAt, 1);
                this.toast(t('{name} is ready — Pro models can read and edit it in this chat.', { name: up.name }));
                this.refreshToolbar();
            }

            if (window.NymbotDocs && !window.NymbotDocs.loaded(conv.id)) await window.NymbotDocs.load(conv.id);
            const cost = Chat.wireCost(conv, text, { attachments, quote });
            if (cost.over > 0) {
                restore();
                this.toast(Chat.overLimitMessage(
                    Chat.wireTextFor(conv, text, { attachments, quote })));
                return;
            }
            if (!opts.longChecked) {
                const gate = await this.longTextGate(conv, Chat.wireTextFor(conv, text, { attachments, quote }));
                if (gate.switchTo) {
                    this.setModel(gate.switchTo);
                } else if (gate.chunks) {
                    restore();
                    clearComposer();
                    for (let i = 0; i < gate.chunks.length; i++) {
                        await this.send('[Part ' + (i + 1) + ' of ' + gate.chunks.length + ']\n' + gate.chunks[i], conv, { bare: true, longChecked: true });
                    }
                    return;
                } else if (!gate.go) {
                    restore();
                    return;
                }
            }

            if (!opts.unattended && !await this.repoNotice(runConv, text, { attachments, quote })) {
                restore();
                return;
            }

            let maxCost = null;
            if (Caps.any(conv)) {
                const capConv = runConv;
                let est = Caps.estimate(this, text, capConv, { attachments, quote });
                const waived = this._capWaive === conv.id;
                if (team && !waived) {
                    const priced = await Team.estimate(this, capConv, team, team.mode);
                    if (!priced.error) est = { tier: 'pro', low: priced.typical, high: priced.max };
                }
                this._capWaive = null;
                const gate = waived
                    ? { go: true, waived: true }
                    : await Caps.gate(this, capConv, est, { unattended: !!opts.unattended });
                if (!gate.go) {
                    restore();
                    return;
                }
                if (!gate.waived) maxCost = Caps.maxCost(capConv, est.tier === 'pro', this.models);
            }

            clearComposer();

            let mine;
            if (opts.reuse && Store.messages(conv.id).some(m => m.id === opts.reuse.id)) {
                if (opts.replaces) Store.deleteMessage(conv.id, opts.replaces);
                mine = Store.patchMessage(conv.id, opts.reuse.id, Object.assign({ pending: undefined, ts: Date.now() }, conv.seed ? { seed: conv.seed } : {}));
                if (here()) this.renderMessages({ keep: true });
            } else {
                mine = {
                    id: Store.uid(),
                    role: 'self',
                    content: typed,
                    ts: Date.now(),
                    attachments: attachments.map(a => this.attachmentRecord(a)),
                    quote: quote ? quote.slice(0, 200) : null,
                    docs: window.NymbotDocs ? window.NymbotDocs.usage(conv, text, attachments) : null
                };
                if (conv.seed) mine.seed = conv.seed;
                Store.addMessage(conv.id, mine);
                this.showMessage(conv.id, mine);
            }
            if (window.NymbotDocs) {
                window.NymbotDocs.keep(conv.id, attachments)
                    .then(() => { if (here()) window.NymbotDocs.renderTray(this.conv); });
            }
            if (!bare) this.noticeMemories(typed, conv);

            let live = conv;
            if (!live.title) {
                const title = Chat.titleFor(typed);
                live = this.patchChat(live, { title }) || live;
                if (here()) titled(title, t('New chat'));
                this.renderList();
            }

            const turn = this.beginTurn(live, this.runLabel(live, research, team), { asked: mine.id });
            started();
            if (mention && mention.unknown) {
                this.note(t('No model called @{name}, so that went as an ordinary message. Type @ to pick one.',
                    { name: mention.unknown }), live.id);
            }
            await this.runTurn(turn, live, mine, {
                typed, text, asked, pick, research, team, attachments, quote, maxCost,
                override: giving ? null : override, composing: composing || (giving && carried),
                unattended: !!opts.unattended, toppedUp: !!opts.toppedUp, forkOf: opts.forkOf || null,
                onSending: opts.onSending || null
            });
        },

        runLabel(conv, research, team) {
            if (team) return t('Nymbot is leading a team');
            if (research) return t('Nymbot is researching');
            if (Chat.reposFor(conv).length && this.chatModel(conv).pro) return t('Nymbot is reading your repositories');
            return t('Nymbot is thinking');
        },

        async runTurn(turn, conv, mine, ctx) {
            const live = conv;
            const here = () => !!(this.conv && this.conv.id === live.id);
            const asked = ctx.asked;
            const pick = ctx.pick || (asked ? { pro: asked, media: null } : this.chatModel(live));
            ctx.pick = pick;
            const sendConv = this.withPick(live, pick);
            turn.asked = mine.id;
            turn.askedModel = asked;
            turn.pick = pick;
            if (mine.wire) turn.runId = mine.wire;
            if (ctx.research) turn.research = ctx.research.payload;
            if (ctx.team) turn.team = ctx.team;
            if (ctx.research || ctx.team) this.renderProgress(turn);
            try {
                if (!ctx.replay && live.anon && Anon.bind(live)) {
                    await this.fundAnon(sendConv, ctx.text, { attachments: ctx.attachments, quote: ctx.quote });
                }
                if (turn.stopped) return;
                const background = Background && !ctx.replay
                    ? await Background.grantWithPush(this, sendConv, turn, { research: !!ctx.research, team: !!ctx.team })
                    : null;
                const res = await Chat.send(sendConv, ctx.text, this.turnSettings(), {
                    attachments: ctx.attachments, quote: ctx.quote, maxCost: ctx.maxCost,
                    background,
                    research: ctx.research ? ctx.research.payload : null,
                    team: ctx.team,
                    replay: ctx.replay || null,
                    maxRuns: ctx.maxRuns || null,
                    forkOf: ctx.forkOf || null,
                    controller: turn.controller,
                    onStatus: (status) => this.turnStatus(turn, status),
                    onStep: (step) => this.localStep(turn, step),
                    onSlot: (waiting) => this.turnState(turn, { slot: waiting }),
                    onClaiming: (on) => this.turnState(turn, { claiming: on }),
                    onTurn: (eventId, signer, info) => {
                        this.bindRun(turn, live.id, mine, eventId, signer, info);
                        this.watchTurn(turn, eventId, signer);
                        if (typeof ctx.onSending === 'function') { try { ctx.onSending(); } catch (_) { } }
                    }
                });
                this.stopWatchingTurn(turn);
                if (turn.stopped) return;
                await this.acceptReply(turn, live, res);
            } catch (e) {
                this.stopWatchingTurn(turn);
                if (turn.stopped) return;
                const typed = ctx.typed;
                const attachments = ctx.attachments || [];
                const quote = ctx.quote || null;
                if (e && (e.stopped || e.name === 'AbortError')) {
                    if (e.stopped) turn.outcome = 'stopped';
                    this.runNote(turn, t('Stopped.'));
                } else if (e && e.runCap) {
                    this.runCapRefused(turn, live, mine, e, ctx);
                } else if (e && e.offline) {
                    if (navigator.onLine === false) {
                        Store.patchMessage(live.id, mine.id, Object.assign({ pending: 'offline' }, turn.eventId ? { sentAs: turn.eventId } : {}));
                        this.clearInflight(mine.id);
                        if (here()) this.renderMessages({ keep: true });
                    } else {
                        this.unsend(live, mine, { typed, attachments, quote, composing: ctx.composing, override: ctx.override });
                        this.toast(e.message);
                    }
                } else if (e && e.capExceeded) {
                    this.capRefused(live, e, { typed, mine, attachments, quote, override: ctx.override, unattended: !!ctx.unattended });
                } else if (e && e.team && !e.noCredits) {
                    this.teamRefused(live, e, { typed, mine, attachments, quote, override: ctx.override });
                } else if (e && e.noCredits && e.team) {
                    this.creditBalance(true, e.balanceCredits != null ? e.balanceCredits : e.balance, live);
                    this.renderBalance();
                    this.runNote(turn, Team.refusal(e), null, { offer: ['add-pro'] });
                    if (here() && !live.anon) this.openCredits({ tier: 'pro' });
                } else if (e && e.noCredits) {
                    this.creditBalance(e.pro,
                        e.balanceCredits != null ? e.balanceCredits : e.balance, live);
                    if (e.free) {
                        this.free = e.free;
                        Free.observe(e.free.used);
                    }
                    this.renderBalance();
                    if (e.free && !e.pro) {
                        if (here()) {
                            this.offerUpgrade();
                            this.openCredits();
                        }
                        return;
                    }
                    const topped = live.anon
                        ? await this.runAutoTopUp({ force: true, conv: live })
                        : null;
                    if (topped && !ctx.toppedUp) {
                        Store.deleteMessage(live.id, mine.id);
                        if (here()) this.renderMessages({ keep: true });
                        this.note(t('Topped the throwaway key up and sent it again.'), live.id);
                        const again = Object.assign(this.carriedFrom(mine.attachments, quote), { toppedUp: true });
                        setTimeout(() => this.send(typed, Store.conversation(live.id) || live, again), 0);
                    } else if (topped) {
                        this.runNote(turn, t('Topped the throwaway key up. Send that again when you are ready.'));
                    } else {
                        const short = this.creditRefused(turn, e);
                        if (here()) {
                            if (live.anon) this.openAnon(); else this.openCredits({ tier: short.pro ? 'pro' : 'standard' });
                        }
                    }
                } else {
                    const err = {
                        id: Store.uid(),
                        role: 'error',
                        content: (e && e.message) || t('Something went wrong.'),
                        retry: typed,
                        retryAttachments: (mine.attachments || []).length ? mine.attachments : null,
                        retryQuote: quote || null,
                        ts: Date.now()
                    };
                    this.placeMessage(live.id, err, turn);
                    if (e && e.replay) this._replays.set(err.id, { mine, ctx: Object.assign({}, ctx, { replay: e.replay }) });
                }
            } finally {
                this.endTurn(turn);
            }
        },

        bindRun(turn, convId, mine, eventId, signer, info) {
            turn.eventId = eventId;
            turn.signer = signer || null;
            turn.sent = true;
            const wire = info && info.msgId;
            if (wire && (!turn.runId || (mine && !turn.resumed))) turn.runId = wire;
            if (window.NymbotRuns) window.NymbotRuns.startedHere(convId, turn.runId);
            if (info && info.chanRun) turn.chanRun = info.chanRun;
            if (info && info.replay) turn.replay = info.replay;
            if (mine && wire && !turn.resumed) {
                if (!mine.wire) {
                    const kept = Store.patchMessage(convId, mine.id, { wire });
                    if (kept) mine.wire = wire;
                }
                this.markInflight(convId, mine.id, eventId, mine.wire || wire);
            }
            this.renderCard(turn);
        },

        touchTyping() {
            if (!window.matchMedia) return false;
            return window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-hover: hover)').matches;
        },

        enterSends() {
            if (this.settings.sendOnEnter === false) return false;
            return !this.touchTyping() || !!this.settings.enterToSendOnMobile;
        },

        replyIdFor(res) {
            return res && res.wireId ? String(res.wireId).slice(0, 16) : Store.uid();
        },

        landedBefore(convId, id) {
            if (Store.messages(convId).some(x => x.id === id)) return true;
            const Sync = window.NymbotSync;
            return !!(Sync && typeof Sync.graves === 'function' && Sync.graves()[id]);
        },

        takeLanded(turn, convId, id, res) {
            const there = Store.messages(convId).find(x => x.id === id) || null;
            if (!there) return null;
            if (turn.lastReplyId && turn.lastReplyId !== id) Store.patchMessage(convId, turn.lastReplyId, { resume: undefined });
            turn.lastReplyId = id;
            turn.outcome = this.outcomeOf(there, res);
            return there;
        },

        async carriesHere(turn) {
            if (!Background || turn.noCarry || !turn.runId) return true;
            const mine = await Background.own(turn, turn.runId);
            if (!mine) turn.elsewhere = true;
            return mine;
        },

        resumeFrom(res) {
            if (!res || !res.truncated || !res.resumeToken || res.background) return null;
            return { token: res.resumeToken, at: Date.now(), research: !!res.research };
        },

        keepResume(turn, token, research) {
            if (!turn || !turn.lastReplyId) return;
            const last = Store.messages(turn.convId).find(x => x.id === turn.lastReplyId);
            if (!last) return;
            Store.patchMessage(turn.convId, last.id, {
                resume: token ? { token, at: Date.now(), research: !!research } : undefined
            });
        },

        canCarryOn(m) {
            const r = m && m.resume;
            if (!r || !r.token || m.role !== 'bot' || m.pendingTool || m.ask || m.proposal || !this.conv) return false;
            if (Date.now() - (Number(r.at) || 0) > CARRY_FRESH_MS) return false;
            const same = (x) => (m.askedBy && x.askedBy === m.askedBy) || (m.replyTo && x.replyTo === m.replyTo);
            if ([...this.turns.values()].some(x => x.convId === this.conv.id
                && ((m.askedBy && x.asked === m.askedBy) || (m.replyTo && x.runId === m.replyTo)))) return false;
            const msgs = Store.messages(this.conv.id);
            const at = msgs.findIndex(x => x.id === m.id);
            return at !== -1 && !msgs.slice(at + 1).some(x => x.role === 'bot' && same(x));
        },

        carryCard(m) {
            const card = el('div', 'steer-offer carry-offer');
            card.appendChild(el('span', 'carry-hint', t('This task paused with more to do.')));
            const b = el('button', 'btn btn-small', t('Carry on'));
            b.type = 'button';
            b.dataset.act = 'msg-carry';
            b.dataset.id = m.id;
            card.appendChild(b);
            return card;
        },

        async carryOn(m) {
            const conv = this.conv;
            if (!conv || !this.canCarryOn(m)) return;
            const token = m.resume.token;
            const research = !!m.resume.research;
            const kept = Store.patchMessage(conv.id, m.id, { resume: undefined }) || m;
            const turn = this.beginTurn(conv, t('Carrying on where it left off'),
                { asked: m.askedBy || null, runId: m.replyTo || null, resumed: true });
            turn.sent = true;
            turn.manual = true;
            turn.lastReplyId = m.id;
            if (m.pick) turn.pick = m.pick;
            this.replaceMessage(kept);
            this.renderCard(turn);
            try {
                await this.continueRun(turn, { truncated: true, resumeToken: token, research });
            } finally {
                this.endTurn(turn);
            }
        },

        async acceptReply(turn, live, res) {
            if (Array.isArray(res.plan)) turn.plan = res.plan;
            if (res.stopped) {
                turn.stopped = true;
                turn.outcome = 'stopped';
                this.runNote(turn, t('Stopped.'));
                this.chargeFrom(live, res);
                return;
            }
            if (res.handedOff && res.background) {
                this.chargeFrom(live, res);
                await this.continueRun(turn, res);
                return null;
            }
            const rid = this.replyIdFor(res);
            if (this.landedBefore(live.id, rid)) {
                const there = this.takeLanded(turn, live.id, rid, res);
                this.creditBalance(res.pro, res.balanceCredits != null ? res.balanceCredits : res.balance, live);
                if (!res.failed && (res.truncated || res.background)) {
                    if (!res.background && !(await this.carriesHere(turn))) return there;
                    await this.continueRun(turn, res);
                }
                return there;
            }
            const asked = turn.askedModel || null;
            const label = res.modelLabel
                || (res.pro ? (((turn.pick && turn.pick.pro) || asked || live.proModel || this.settings.proModel || {}).label || null) : null);
            const reply = {
                id: rid,
                resume: this.resumeFrom(res),
                role: 'bot',
                content: res.reply,
                thinking: res.thinking || null,
                cost: res.cost || 0,
                pro: !!res.pro,
                model: label,
                ...this.modelStamp(label, [{ key: res.modelKey }, asked, live.mediaModel, live.proModel, this.settings.proModel]),
                sources: res.sources || null,
                team: Team.carry(res),
                followUps: res.followUps || null,
                chanSummary: res.chanSummary || null,
                steerOffer: res.steerOffer || null,
                serverRuns: res.serverRuns || null,
                serverRunCredits: res.serverRunCredits || 0,
                actions: res.actions || null,
                repos: (res.repos && res.repos.length > 1) ? res.repos : null,
                calls: res.modelCalls || 1,
                ...(res.jobCalls > 0 && (res.pendingTool || res.ask || res.proposal) ? { jobCalls: res.jobCalls } : null),
                task: res.taskType || null,
                checkpoint: res.checkpoint || null,
                pendingTool: window.NymbotConnectors ? window.NymbotConnectors.pendingFrom(res) : null,
                ask: res.ask || null,
                proposal: res.proposal || null,
                staged: res.staged || null,
                replyTo: res.replyTo || turn.runId || null,
                askedBy: turn.asked || null,
                ts: Date.now()
            };
            if (reply.checkpoint) Chat.rememberBranches(live, reply.checkpoint);
            const node = this.placeMessage(live.id, reply, turn);
            if (res.background && !res.failed && Background) Background.remember(turn, res);
            if (reply.checkpoint && PrWatch) PrWatch.auto(this, live, reply).catch(() => { });
            turn.lastReplyId = reply.id;
            turn.outcome = this.outcomeOf(reply, res);
            const lifted = Artifacts.harvest(live.id, reply);
            if (node && lifted.length) this.renderArtifactStrip();
            if (node && this.settings.typewriter && !turn.drafted && !this.reducedMotion() && reply.content.length < 12000
                && Store.messages(live.id).slice(-1)[0].id === reply.id) {
                this._typeMore = !!(res.truncated || res.background);
                await this.typeInto(node, reply);
            }
            this.chargeFrom(live, res, reply);
            live = Store.conversation(live.id) || live;
            this.notifyReply(reply);
            if (res.steerMissed && res.steerMissed.length && window.NymbotRuns) {
                window.NymbotRuns.missed(this, live, res.steerMissed).catch(() => { });
            }
            if (res.lowBalance) {
                const topped = live.anon ? await this.runAutoTopUp({ conv: live }) : null;
                if (!topped) {
                    const left = creditAmount(res.balanceCredits != null ? res.balanceCredits : res.balance);
                    this.runNote(turn, res.pro
                        ? t('Pro credits running low: {n} left.', { n: left })
                        : t('Standard credits running low: {n} left.', { n: left }),
                    null, { offer: [res.pro ? 'add-pro' : 'add-standard'] });
                }
            }
            if (!res.failed && (res.background || (res.truncated && await this.carriesHere(turn)))) await this.continueRun(turn, res);
            return reply;
        },

        creditShortfall(e) {
            const text = String((e && e.message) || '');
            const pro = !!(e && e.pro) || /\bPro credits\b/.test(text);
            let need = Number(e && e.required) || 0;
            let have = e && e.balanceCredits != null ? Number(e.balanceCredits) : (e && e.balance != null ? Number(e.balance) : null);
            const said = /(?:needs?|reserves?)(?: at least| up to)? (\d+(?:\.\d+)?) (?:Pro )?credits[\s\S]*?\byou have (\d+(?:\.\d+)?)/i.exec(text);
            if (said) {
                if (!(need > 0)) need = Number(said[1]) || 0;
                if (!(have > 0)) have = Number(said[2]);
            }
            return { pro, need, have: Number.isFinite(have) ? have : null };
        },

        shortfallLine(s) {
            const short = s.have != null && s.have > 0 && s.need > s.have;
            const head = s.pro
                ? (short ? t('You don\'t have enough Pro credits for this.') : t('You\'re out of Pro credits.'))
                : (short ? t('You don\'t have enough Standard credits for this.') : t('You\'re out of Standard credits.'));
            if (s.have == null || !(s.need > s.have)) return head;
            return head + ' ' + t('This needs about {n}; you have {m}.', { n: creditAmount(s.need), m: creditAmount(s.have) });
        },

        withoutCommands(text) {
            return String(text || '')
                .replace(/,? or type \?buy\b[^.]*\./gi, '.')
                .replace(/\s*Type \?buy\b[^.]*\./g, '')
                .trim();
        },

        creditRefused(turn, e) {
            const s = this.creditShortfall(e);
            const text = String((e && e.message) || '').trim();
            const ours = !text || /^You are out of (?:Pro )?credits\.?$/i.test(text)
                || /^This \w+ query needs \d/i.test(text) || /\?model off\b/.test(text);
            this.runNote(turn, ours ? this.shortfallLine(s) : (this.withoutCommands(text) || this.shortfallLine(s)), null,
                { offer: s.pro ? ['add-pro', 'use-standard'] : ['add-standard'] });
            return s;
        },

        freeCapLine(text) {
            const said = String(text || '');
            if (!/\?buy\b/i.test(said)) return said;
            const most = /up to (\d+) requests/i.exec(said);
            return most
                ? t('A free reply is already being written. Wait for it to finish, or get credits to run up to {n} requests at once.', { n: most[1] })
                : t('A free reply is already being written. Wait for it to finish, or get credits to run more at once.');
        },

        outcomeOf(reply, res) {
            if (res && res.failed) return 'failed';
            if (reply && reply.pendingTool) return 'approval';
            if (reply && reply.ask) return 'question';
            if (reply && reply.proposal) return 'approval';
            return res && res.resumeToken ? 'paused' : 'done';
        },

        backgroundDoneNote(turn) {
            const spent = Number(turn && turn.continued) || 0;
            return spent > 0
                ? t('Finished in the background. Credits spent there: {n}.', { n: creditAmount(spent) })
                : t('Finished in the background.');
        },

        chargeFrom(live, res, reply) {
            const spent = reply ? (ServerRun ? ServerRun.totalCost(reply) : reply.cost) : (Number(res.cost) || 0);
            if (spent) Store.recordUsage(spent, !!res.pro);
            if (reply || spent) this.bumpStats(Store.conversation(live.id) || live, spent, !!res.pro);
            this.renderList();
            if (res.free) {
                this.free = res.free;
                Free.spent();
                Free.observe(res.free.used);
            }
            if (res.balance != null || res.balanceCredits != null) {
                this.creditBalance(res.pro, res.balanceCredits != null ? res.balanceCredits : res.balance, live);
            }
            if (live.anon && this.anonBalance.standard == null && this.conv && this.conv.id === live.id) this.refreshAnonBalance().catch(() => { });
            return spent;
        },

        runNote(turn, text, kind, extra) {
            if (turn && window.NymbotTranscripts) window.NymbotTranscripts.note(this, turn, text, kind);
            const m = Object.assign({ id: Store.uid(), role: 'note', content: text, ts: Date.now() }, extra || {});
            if (turn && turn.asked) m.askedBy = turn.asked;
            if (turn && turn.runId) m.replyTo = turn.runId;
            this.placeMessage(turn ? turn.convId : (this.conv && this.conv.id), m, turn);
            return m;
        },

        anchorIndex(list, where) {
            const w = where || {};
            let at = -1;
            if (w.asked) at = list.findIndex(m => m.id === w.asked);
            if (at === -1 && w.replyTo) at = list.findIndex(m => m.role === 'self' && m.wire === w.replyTo);
            if (at === -1) return -1;
            const q = list[at];
            let i = at;
            while (i + 1 < list.length) {
                const n = list[i + 1];
                if (n.role !== 'self' && (n.askedBy === q.id || (q.wire && n.replyTo === q.wire))) i++;
                else break;
            }
            return i;
        },

        placeMessage(convId, m, turn) {
            if (!convId) return null;
            if (turn && turn.asked && !m.askedBy) m.askedBy = turn.asked;
            if (turn && turn.runId && !m.replyTo) m.replyTo = turn.runId;
            if (turn && turn.pick && !m.pick && (m.pendingTool || m.ask || m.proposal)) m.pick = { pro: turn.pick.pro || null, media: turn.pick.media || null };
            if (turn && window.NymbotTranscripts) window.NymbotTranscripts.placed(this, turn, m);
            const list = Store.messages(convId);
            const end = this.anchorIndex(list, { asked: m.askedBy, replyTo: m.replyTo });
            if (end === -1 || end === list.length - 1) {
                Store.addMessage(convId, m);
                const node = this.showMessage(convId, m);
                this.mountTurns();
                return node;
            }
            list.splice(end + 1, 0, m);
            Store.saveMessages(convId, list);
            if (!this.conv || this.conv.id !== convId) return null;
            this.renderMessages({ keep: true });
            return $('messages').querySelector(`.chat-message[data-id="${m.id}"]`);
        },

        holdOffline(conv, typed, attachments, quote, flags) {
            const m = {
                id: Store.uid(),
                role: 'self',
                content: typed,
                ts: Date.now(),
                pending: 'offline',
                attachments: attachments.map(a => this.attachmentRecord(a)),
                quote: quote ? quote.slice(0, 200) : null
            };
            if (flags && flags.unattended) m.unattended = true;
            if (flags && flags.bare) m.bare = true;
            Store.addMessage(conv.id, m);
            this.showMessage(conv.id, m);
            this.watchOnline();
            return m;
        },

        watchOnline() {
            if (this._onlineWatch) return;
            this._onlineWatch = true;
            window.addEventListener('online', () => { this.flushPending().catch(() => { }); });
        },

        async flushPending() {
            if (navigator.onLine === false || this._flushing) return;
            this._flushing = true;
            try {
                const groups = new Map();
                for (const conv of Store.conversations()) {
                    if (!Store.messages(conv.id).some(m => m.role === 'self' && m.pending === 'offline')) continue;
                    const key = this.keyOf(conv);
                    if (!groups.has(key)) groups.set(key, []);
                    groups.get(key).push(conv.id);
                }
                let group = 0;
                for (const ids of groups.values()) {
                    if (group++) await Api.jitter();
                    for (const id of ids) {
                        for (const m of Store.messages(id)) {
                            if (m.role !== 'self' || m.pending !== 'offline') continue;
                            if (navigator.onLine === false) return;
                            const target = Store.conversation(id);
                            if (!target) break;
                            if (m.sentAs) {
                                const had = await this.sentBefore(target, m);
                                if (had === 'wait') {
                                    setTimeout(() => { this.flushPending().catch(() => { }); }, 30000);
                                    return;
                                }
                                if (had) continue;
                            }
                            const opts = Object.assign(this.carriedFrom(m.attachments, m.quote), {
                                reuse: m, unattended: !!m.unattended, bare: !!m.bare
                            });
                            await new Promise((resolve) => {
                                opts.onSending = resolve;
                                Promise.resolve(this.send(m.content, target, opts)).catch(() => { }).then(resolve);
                            });
                        }
                    }
                }
            } finally {
                this._flushing = false;
            }
        },

        async sentBefore(conv, m) {
            const payer = conv.anon && Anon.forConv(conv);
            let res = null;
            try {
                res = await Api.claimRun(m.sentAs, { signer: payer ? Anon.signer(payer) : null, timeout: 15000 });
            } catch (_) {
                res = null;
            }
            if (!res || !res.status) return 'wait';
            if (res.status === 404 || res.status === 400 || res.status === 403 || res.status === 405) {
                Store.patchMessage(conv.id, m.id, { sentAs: undefined });
                return false;
            }
            const kept = Store.patchMessage(conv.id, m.id, { pending: undefined, sentAs: undefined }) || m;
            if (this.conv && this.conv.id === conv.id) this.renderMessages({ keep: true });
            this.markInflight(conv.id, m.id, m.sentAs, m.wire || null);
            this.claimRun(conv, kept, m.sentAs).catch(() => { });
            return true;
        },

        editPending(m) {
            if (!this.conv) return;
            Store.deleteMessage(this.conv.id, m.id);
            this.renderMessages({ keep: true });
            const input = $('input');
            const draft = String(input.value || '').trim();
            input.value = draft ? draft + '\n' + m.content : m.content;
            Store.setDraft(this.conv.id, input.value);
            const back = this.carriedFrom(m.attachments, m.quote);
            if (back.attachments.length) {
                this.attachments = this.attachments.concat(back.attachments);
                this.renderAttachments();
            }
            if (back.quote && !this.quote) {
                this.quote = back.quote;
                this.renderQuote();
            }
            this.autoGrow();
            this.updateHints();
            input.focus();
        },

        async deletePending(m) {
            const convId = this.conv && this.conv.id;
            if (!convId) return;
            const go = await this.ask({
                title: t('Delete this message?'),
                body: t('It has not been sent yet.'),
                confirm: t('Delete'),
                danger: true
            });
            if (!go) return;
            Store.deleteMessage(convId, m.id);
            if (this.conv && this.conv.id === convId) this.renderMessages({ keep: true });
        },

        runCapRefused(turn, conv, mine, err, ctx) {
            const here = !!(this.conv && this.conv.id === conv.id);
            if (err.freeCap) {
                this.runNote(turn, this.freeCapLine(err.message), null, { offer: ['get-credits'] });
                if (here) this.openCredits();
                return;
            }
            const m = {
                id: Store.uid(),
                role: 'note',
                content: err.message,
                runCap: { running: err.running, limit: err.limit, ceiling: err.ceiling },
                ts: Date.now()
            };
            this.placeMessage(conv.id, m, turn);
            this._replays.set(m.id, { mine, ctx: Object.assign({}, ctx, { replay: err.replay || null }) });
        },

        capChoice(m, choice) {
            const conv = this.conv;
            if (!conv || !m.runCap) return;
            const held = this._replays.get(m.id);
            this._replays.delete(m.id);
            const cap = m.runCap;
            const ceiling = Number(cap.ceiling) || Api.RUN_CEILING;
            const more = Math.min(ceiling, (Number(cap.running) || 0) + 1);
            Store.deleteMessage(conv.id, m.id);
            this.renderMessages({ keep: true });
            const mine = held ? held.mine : Store.messages(conv.id).find(x => x.id === m.askedBy) || null;
            if (!mine) return;
            const base = held ? held.ctx : Object.assign(this.carriedFrom(mine.attachments, mine.quote), { typed: mine.content, text: mine.content });
            const ctx = Object.assign({}, base);
            if (choice === 'start') ctx.maxRuns = more;
            if (choice === 'always') {
                this.saveSettings({ maxRuns: more });
                ctx.maxRuns = more;
                Api.refreshSlots();
            }
            const turn = this.beginTurn(conv, this.runLabel(conv, ctx.research, ctx.team), { asked: mine.id, runId: mine.wire || null });
            if (choice === 'wait') {
                turn.waiting = true;
                this.renderCard(turn);
                this.waitForRunEnd(turn).then((go) => {
                    turn.waiting = false;
                    this.renderCard(turn);
                    if (!go || turn.stopped) {
                        if (this.turns.has(turn.id)) this.endTurn(turn);
                        return;
                    }
                    this.runTurn(turn, conv, mine, ctx);
                });
                return;
            }
            this.runTurn(turn, conv, mine, ctx);
        },

        waitForRunEnd(turn) {
            return new Promise((resolve) => {
                let timer = 0;
                const done = (go) => {
                    clearTimeout(timer);
                    const at = this._capWaiters.indexOf(entry);
                    if (at !== -1) this._capWaiters.splice(at, 1);
                    resolve(go);
                };
                const entry = { turn, resolve: done };
                this._capWaiters.push(entry);
                turn.controller.signal.addEventListener('abort', () => done(false), { once: true });
                const check = async () => {
                    const Runs = window.NymbotRuns;
                    const conv = Store.conversation(turn.convId);
                    let next = CAP_WAIT_POLL_MS;
                    if (conv && conv.anon) {
                        const own = Api.chatSigner(conv);
                        const G = Runs && Runs.gate;
                        let res = null;
                        if (own.ok && own.signer && G) {
                            if (G.ready('anon')) {
                                G.stamp('anon');
                                res = await Api.liveRuns(null, { signer: own.signer }).catch(() => null);
                                G.stamp('anon');
                            } else {
                                const due = G.hold('anon');
                                if (due) next = Math.max(1000, due - Date.now());
                            }
                        }
                        const runs = res && res.status === 200 && res.data && Array.isArray(res.data.runs) ? res.data.runs : null;
                        if (runs && this._capWaiters.includes(entry) && runs.filter(r => r && r.replyTo !== turn.runId).length < Api.RUN_LIMIT) {
                            done(true);
                            return;
                        }
                    } else if (Runs && !Identity.isRemote) {
                        const read = await Runs.pollNym(this).catch(() => false);
                        if (read && this._capWaiters.includes(entry) && Runs.nymBusy(this, turn.id) < Api.runsAllowed(Chat.validRuns(this.settings.maxRuns) || Api.RUN_LIMIT)) {
                            done(true);
                            return;
                        }
                        const due = !read && Runs.gate && !(this.conv && this.conv.anon) ? Runs.gate.due.nym : 0;
                        if (due > Date.now()) next = Math.max(1000, due - Date.now());
                    }
                    if (this._capWaiters.includes(entry)) timer = setTimeout(check, next);
                };
                timer = setTimeout(check, CAP_WAIT_POLL_MS);
            });
        },

        retryRun(m) {
            const conv = this.conv;
            const held = this._replays.get(m.id);
            if (!conv || !held) return false;
            this._replays.delete(m.id);
            if (!Store.messages(conv.id).some(x => x.id === held.mine.id)) return false;
            Store.deleteMessage(conv.id, m.id);
            this.renderMessages({ keep: true });
            const turn = this.beginTurn(conv, this.runLabel(conv, held.ctx.research, held.ctx.team), { asked: held.mine.id, runId: held.mine.wire || null });
            this.runTurn(turn, conv, held.mine, held.ctx);
            return true;
        },

        joinTyped(sent, now) {
            const a = String(sent || '').trim();
            const b = String(now || '').trim();
            if (!b || b === a) return a;
            if (!a) return b;
            return a + '\n' + b;
        },

        giveBack(conv, sent, files) {
            if (sent.override != null) return;
            this.intoChat(conv, (now) => this.joinTyped(sent.typed, now),
                files ? (sent.attachments || []) : [], files ? (sent.quote || null) : null);
        },

        intoChat(conv, merge, files, quote) {
            const back = files || [];
            if (!this.conv || this.conv.id !== conv.id) {
                Store.setDraft(conv.id, merge(Store.draft(conv.id)));
                if (back.length || quote) this.holdFiles(conv.id, back, quote || null, true);
                return;
            }
            const input = $('input');
            input.value = merge(input.value);
            Store.setDraft(conv.id, input.value);
            if (back.length || quote) {
                this.attachments = this.mergeFiles(back, this.attachments);
                if (!this.quote && quote) this.quote = quote;
                this.renderAttachments();
                this.renderQuote();
            }
            this.autoGrow();
            this.updateHints();
        },

        mergeFiles(first, rest) {
            return first.concat(rest.filter(a => !first.some(s => s === a || s.id === a.id)));
        },

        holdFiles(convId, files, quote, front) {
            const held = this._held || (this._held = new Map());
            const was = held.get(convId) || { attachments: [], quote: null };
            held.set(convId, {
                attachments: front ? this.mergeFiles(files, was.attachments) : this.mergeFiles(was.attachments, files),
                quote: was.quote || quote || null
            });
        },

        dropHeld(convId, files, quote) {
            const was = this._held && this._held.get(convId);
            if (!was) return;
            const left = {
                attachments: was.attachments.filter(a => !files.includes(a)),
                quote: quote && was.quote === quote ? null : was.quote
            };
            if (left.attachments.length || left.quote) this._held.set(convId, left);
            else this._held.delete(convId);
        },

        attachTo(convId, files) {
            if (!files.length) return;
            if (convId && (!this.conv || this.conv.id !== convId)) {
                this.holdFiles(convId, files, null, false);
                return;
            }
            this.attachments = this.attachments.concat(files);
            this.renderAttachments();
        },

        unsend(conv, mine, sent) {
            Store.deleteMessage(conv.id, mine.id);
            if (this.conv && this.conv.id === conv.id) this.renderMessages({ keep: true });
            this.giveBack(conv, sent, sent.composing);
        },

        async capRefused(conv, err, sent) {
            Store.deleteMessage(conv.id, sent.mine.id);
            const here = !!(this.conv && this.conv.id === conv.id);
            if (here) this.renderMessages({ keep: true });
            if (sent.unattended) {
                this.note(t('Not sent: this reply could go past the chat\'s spending cap, and nobody was here to agree to it.'), conv.id);
                return;
            }
            const choice = await Caps.refused(this, conv, err);
            if (choice === 'send') {
                this._capWaive = conv.id;
                this.send(sent.typed, Store.conversation(conv.id) || conv,
                    { attachments: sent.attachments || [], quote: sent.quote || null, returns: sent.override == null });
                return;
            }
            this.giveBack(conv, sent, true);
        },

        teamRefused(conv, err, sent) {
            Store.deleteMessage(conv.id, sent.mine.id);
            const here = !!(this.conv && this.conv.id === conv.id);
            if (here) this.renderMessages({ keep: true });
            this.note(Team.refusal(err), conv.id);
            this.giveBack(conv, sent, true);
        },

        refreshMic() {
            const Dictate = window.NymbotDictate;
            const button = $('micBtn');
            if (!button) return;
            button.hidden = !(Dictate && Dictate.supported());
            this.renderDictation();
        },

        renderDictation() {
            const state = this.dictation;
            const button = $('micBtn');
            const strip = $('dictateStrip');
            if (!button || !strip) return;
            const Dictate = window.NymbotDictate;
            button.classList.toggle('is-on', state === 'recording');
            button.classList.toggle('is-busy', state === 'starting' || state === 'sending');
            button.setAttribute('aria-pressed', state === 'recording' ? 'true' : 'false');
            const label = state === 'recording' ? t('Stop and transcribe') : t('Dictate a message');
            button.setAttribute('aria-label', label);
            strip.hidden = state !== 'recording' && state !== 'sending';
            strip.classList.toggle('is-sending', state === 'sending');
            $('dictateDone').hidden = state !== 'recording';
            $('dictateCancel').hidden = !state;
            const hint = $('dictateHint');
            const quiet = state === 'recording' && !!Dictate && Dictate.noSound();
            if (hint) {
                hint.hidden = !quiet;
                hint.textContent = quiet ? t('No sound is coming in. Check your microphone.') : '';
            }
            const wave = $('dictateWave');
            if (wave) wave.classList.toggle('is-quiet', quiet);
            if (quiet && !this._dictateHinted) {
                this._dictateHinted = true;
                this.dictationStatus(t('No sound is coming in. Check your microphone.'));
            }
            if (state === 'recording') {
                const clock = (ms) => {
                    const secs = Math.max(0, Math.floor(ms / 1000));
                    return Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
                };
                const elapsed = Dictate.elapsed();
                $('dictateLabel').textContent = t('Listening… {time}', { time: clock(elapsed) });
                $('dictateLeft').textContent = t('{time} left', { time: clock(Dictate.MAX_MS - elapsed + 999) });
                if (this.reducedMotion()) this.drawDictation();
            } else if (state === 'sending') {
                $('dictateLabel').textContent = t('Transcribing…');
                $('dictateLeft').textContent = '';
            }
        },

        dictationStatus(text) {
            const live = $('dictateStatus');
            if (live) live.textContent = text || '';
        },

        drawDictation() {
            const canvas = $('dictateWave');
            const Dictate = window.NymbotDictate;
            if (!canvas || !Dictate || typeof canvas.getContext !== 'function') return;
            const ratio = window.devicePixelRatio || 1;
            const width = Math.max(1, Math.round((canvas.clientWidth || 320) * ratio));
            const height = Math.max(1, Math.round((canvas.clientHeight || 28) * ratio));
            if (canvas.width !== width) canvas.width = width;
            if (canvas.height !== height) canvas.height = height;
            let g = null;
            try { g = canvas.getContext('2d'); } catch (_) { g = null; }
            if (!g) return;
            g.clearRect(0, 0, width, height);
            g.fillStyle = getComputedStyle(canvas).color || '#888';
            if (this.reducedMotion()) {
                const bar = Math.max(2 * ratio, Math.round(Dictate.level() * width));
                const thick = Math.max(2, Math.round(height / 3));
                g.fillRect(0, Math.round((height - thick) / 2), bar, thick);
                this._dictateDrawn = bar;
                return;
            }
            const levels = Dictate.levels();
            const step = Math.max(1, Math.round(5 * ratio));
            const barWidth = Math.max(1, Math.round(3 * ratio));
            const count = Math.floor(width / step);
            let drawn = 0;
            for (let i = 0; i < count; i++) {
                const level = levels[levels.length - count + i] || 0;
                const h = Math.max(Math.round(2 * ratio), Math.round(level * height));
                g.fillRect(i * step, Math.round((height - h) / 2), barWidth, h);
                if (level > 0) drawn++;
            }
            this._dictateDrawn = drawn;
        },

        animateDictation() {
            cancelAnimationFrame(this._dictateFrame);
            this._dictateFrame = null;
            if (this.dictation !== 'recording' || this.reducedMotion()) return;
            const frame = () => {
                if (this.dictation !== 'recording') {
                    this._dictateFrame = null;
                    return;
                }
                this.drawDictation();
                this._dictateFrame = requestAnimationFrame(frame);
            };
            this._dictateFrame = requestAnimationFrame(frame);
        },

        stopDictationTimers() {
            clearInterval(this._dictateTick);
            this._dictateTick = null;
            cancelAnimationFrame(this._dictateFrame);
            this._dictateFrame = null;
        },

        toggleDictation() {
            if (this.dictation === 'recording') return this.finishDictation();
            if (!this.dictation) return this.startDictation();
            return null;
        },

        async startDictation() {
            const Dictate = window.NymbotDictate;
            if (!Dictate || !Dictate.supported()) {
                this.toast(t('This browser cannot record from a microphone.'));
                return;
            }
            this.dictation = 'starting';
            this._dictateConv = this.conv;
            this.renderDictation();
            Dictate.onLimit = () => {
                this.toast(t('That is the two-minute limit for one clip, so it stopped there.'));
                this.finishDictation();
            };
            try {
                if (!await Dictate.start()) return;
            } catch (e) {
                this.dictation = null;
                this.renderDictation();
                const name = e && e.name;
                this.toast(name === 'NotAllowedError' || name === 'SecurityError'
                    ? t('The microphone is blocked. Allow it for this site in your browser settings, then try again.')
                    : (name === 'NotFoundError' || name === 'OverconstrainedError'
                        ? t('No microphone was found.')
                        : t('The microphone could not be started.')));
                return;
            }
            if (this.dictation !== 'starting') {
                Dictate.cancel();
                return;
            }
            this.dictation = 'recording';
            this._dictateHinted = false;
            this.stopDictationTimers();
            this._dictateTick = setInterval(() => this.renderDictation(), 250);
            this.renderDictation();
            this.drawDictation();
            this.animateDictation();
            this.dictationStatus(t('Recording'));
        },

        cancelDictation() {
            const Dictate = window.NymbotDictate;
            this.stopDictationTimers();
            const was = this.dictation;
            this.dictation = null;
            this._dictateRun = null;
            if (Dictate) Dictate.cancel();
            this.renderDictation();
            this.dictationStatus('');
            if (was) this.toast(t('Dictation canceled.'));
        },

        async finishDictation() {
            const Dictate = window.NymbotDictate;
            if (this.dictation !== 'recording' || !Dictate) return;
            this.stopDictationTimers();
            this.dictation = 'sending';
            const from = this._dictateConv || this.conv;
            this._dictateConv = null;
            const run = {};
            this._dictateRun = run;
            this.renderDictation();
            this.dictationStatus(t('Transcribing…'));
            const settle = (message) => {
                if (this._dictateRun !== run) return false;
                this._dictateRun = null;
                this.dictation = null;
                this.renderDictation();
                this.dictationStatus('');
                if (message) this.toast(message);
                return true;
            };
            const blob = await Dictate.stop();
            if (this._dictateRun !== run) return;
            if (Dictate.silent) {
                settle(t('No sound was picked up, so nothing was sent. Check your microphone and try again.'));
                return;
            }
            if (!blob || !blob.size) {
                settle(t('Nothing was recorded.'));
                return;
            }
            let audio;
            try { audio = await Dictate.toDataUrl(blob); } catch (_) { audio = null; }
            if (!audio) {
                settle(t('That recording could not be read.'));
                return;
            }
            if (audio.length > Dictate.MAX_AUDIO_CHARS) {
                settle(t('That clip is too long. Dictation takes up to two minutes at a time.'));
                return;
            }
            if (navigator.onLine === false) {
                settle(t('You are offline, so it could not be transcribed.'));
                return;
            }
            const opts = from && from.anon ? { signer: Anon.signer(Anon.forConv(from)) } : {};
            let data = null;
            try { ({ data } = await Api.transcribe(audio, opts)); } catch (e) { data = { error: e && e.message }; }
            if (this._dictateRun !== run) return;
            if (!data || data.error) {
                settle(this.friendlyError((data && data.error) || t('Transcription failed.')));
                return;
            }
            const said = String(data.text || '').trim();
            if (!said) {
                settle(t('Nothing was heard. Try again a little closer to the microphone.'));
                return;
            }
            settle(null);
            if (!from) return;
            this.intoChat(from, (now) => {
                const draft = String(now || '').replace(/\s+$/, '');
                return draft ? draft + ' ' + said : said;
            });
            if (this.conv && this.conv.id === from.id) $('input').focus();
        },

        friendlyError(text) {
            const raw = String(text || '');
            if (navigator.onLine === false) return t('You are offline, so it could not be transcribed.');
            return raw;
        },

        turnsIn(convId) {
            if (!convId) return [];
            return [...this.turns.values()].filter(x => x.convId === convId)
                .sort((a, b) => a.startedAt - b.startedAt);
        },

        turnOf(convId) {
            const list = this.turnsIn(convId).filter(x => !x.quiet);
            return list[list.length - 1] || null;
        },

        turnById(id) {
            return this.turns.get(id) || null;
        },

        sendingIn(convId) {
            return this.turnsIn(convId).length > 0;
        },

        beginTurn(conv, label, opts) {
            const o = opts || {};
            const turn = {
                id: Store.uid(),
                convId: conv.id,
                asked: o.asked || null,
                runId: o.runId || null,
                startedAt: Date.now(),
                controller: new AbortController(),
                label: label || t('Nymbot is thinking'),
                quiet: !!o.quiet,
                status: null,
                steps: [],
                plan: null,
                watch: null,
                node: null,
                stopped: false,
                continued: 0
            };
            if (o.resumed) turn.resumed = true;
            this.turns.set(turn.id, turn);
            if (window.NymbotTranscripts) window.NymbotTranscripts.begin(this, turn, o);
            if (window.NymbotTasks) window.NymbotTasks.began(this, turn);
            this.mountTurns();
            this.syncFollowUps();
            this.refreshComposer();
            this.renderList();
            this.renderRunning();
            return turn;
        },

        endTurn(turn) {
            if (!turn) return;
            const had = this.turns.get(turn.id) === turn;
            if (had) this.turns.delete(turn.id);
            if (had && turn.context && this.conv && this.conv.id === turn.convId) this.contextChipSoon();
            if (had && window.NymbotRuns && !turn.elsewhere) window.NymbotRuns.settled(turn);
            if (had && window.NymbotLive) window.NymbotLive.ended(turn);
            if (Background && turn.release) Background.disown(turn);
            if (window.NymbotTasks) window.NymbotTasks.ended(this, turn);
            if (had && turn.eventId) {
                Notify.settled(turn.id, {
                    replied: !!turn.lastReplyId,
                    stopped: !!turn.stopped && turn.outcome !== 'stopped',
                    state: turn.outcome || (turn.lastReplyId ? 'done' : 'failed'),
                    startedAt: turn.startedAt
                }).catch(() => { });
            }
            if (had && turn.asked && !turn.resumed) this.clearInflight(turn.asked);
            if (had && turn.lastReplyId && this.conv && this.conv.id === turn.convId) {
                const last = Store.messages(turn.convId).find(x => x.id === turn.lastReplyId);
                if (last && last.resume) this.replaceMessage(last);
            }
            if (turn.node) {
                turn.node.remove();
                turn.node = null;
            }
            if (had && !turn.waiting) {
                const pool = (x) => {
                    const c = Store.conversation(x.convId);
                    return c && c.anon ? c.id : '';
                };
                const mine = pool(turn);
                const next = this._capWaiters.find(w => pool(w.turn) === mine);
                if (next) next.resolve(true);
            }
            this.refreshComposer();
            this.renderList();
            this.syncFollowUps();
            this.renderRunning();
            if (window.NymbotTranscripts) window.NymbotTranscripts.finish(this, turn);
        },

        turnState(turn, patch) {
            if (!turn) return;
            if ('slot' in patch) turn.slot = !!patch.slot;
            if ('claiming' in patch) turn.claiming = !!patch.claiming;
            this.renderCard(turn);
            if (window.NymbotTasks) window.NymbotTasks.refresh(this);
        },

        cardLabel(turn) {
            if (turn.waiting || turn.slot) return t('Waiting for a free slot');
            if (turn.claiming) return t('Still working on that one…');
            return turn.label || t('Nymbot is thinking');
        },

        runCard(turn) {
            const node = el('div', 'bot-thinking');
            node.dataset.run = turn.id;
            const head = el('div', 'bot-thinking-head');
            const img = document.createElement('img');
            img.className = 'avatar-bubble';
            img.src = C.botAvatar;
            img.alt = '';
            head.appendChild(img);
            head.appendChild(el('span', 'bot-thinking-label', this.cardLabel(turn)));
            head.appendChild(el('span', 'typing-dot'));
            head.appendChild(el('span', 'typing-dot'));
            head.appendChild(el('span', 'typing-dot'));
            node.appendChild(head);
            node.appendChild(el('div', 'bot-progress', ''));
            const plan = el('ol', 'run-plan');
            plan.hidden = true;
            plan.setAttribute('aria-label', t('Plan'));
            node.appendChild(plan);
            const actions = el('div', 'run-actions');
            const steer = el('button', 'btn btn-small btn-ghost run-steer', t('Add instructions'));
            steer.prepend(Icons.node('pencil', { size: 14 }));
            steer.type = 'button';
            steer.dataset.act = 'run-steer';
            steer.dataset.run = turn.id;
            const stop = el('button', 'btn btn-small btn-ghost btn-danger-text run-stop', t('Stop'));
            stop.prepend(Icons.node('stop', { size: 14, filled: true }));
            stop.type = 'button';
            stop.dataset.act = 'run-stop';
            stop.dataset.run = turn.id;
            actions.appendChild(steer);
            actions.appendChild(stop);
            node.appendChild(actions);
            return node;
        },

        renderCard(turn) {
            if (turn && window.NymbotTranscripts) window.NymbotTranscripts.observe(this, turn);
            const node = turn && turn.node;
            if (!node) return;
            const label = node.querySelector('.bot-thinking-label');
            if (label) label.textContent = this.cardLabel(turn);
            const steer = node.querySelector('.run-steer');
            if (steer) steer.hidden = !turn.runId || !turn.sent || !!turn.slot || !!turn.waiting;
            const plan = node.querySelector('.run-plan');
            if (plan) this.fillPlan(plan, turn.plan);
            const branches = GitRun.branchSteps(turn.branches);
            let line = node.querySelector('.run-branch');
            if (branches.length && !line) {
                line = el('div', 'run-branch');
                if (plan) plan.before(line); else node.appendChild(line);
            }
            if (line) {
                line.hidden = !branches.length;
                line.textContent = [...new Set(branches.map(b => b.branch))].map(branch => t('Working on branch {branch}', { branch })).join(' · ');
            }
        },

        fillPlan(list, plan) {
            list.innerHTML = '';
            const items = Array.isArray(plan) ? plan : [];
            list.hidden = !items.length;
            for (const item of items) {
                const li = el('li', 'plan-item is-' + (item.state || 'planned'));
                const mark = el('span', 'plan-mark');
                mark.appendChild(item.state === 'done' ? Icons.node('check', { size: 12, weight: 2.4 })
                    : item.state === 'doing' ? Icons.node('dot', { size: 12, filled: true })
                        : Icons.node(item.state === 'skipped' ? 'close' : 'circle', { size: 12 }));
                li.appendChild(mark);
                li.appendChild(el('span', 'plan-text', item.text));
                list.appendChild(li);
            }
        },

        mountTurns() {
            const conv = this.conv;
            if (!conv) return;
            const box = $('messages');
            const msgs = Store.messages(conv.id);
            for (const turn of this.turnsIn(conv.id)) {
                if (turn.quiet) continue;
                if (!turn.node) turn.node = this.runCard(turn);
                const end = this.anchorIndex(msgs, { asked: turn.asked, replyTo: turn.runId });
                let after = null;
                if (end !== -1) {
                    const anchor = box.querySelector(`.chat-message[data-id="${msgs[end].id}"]`);
                    if (!anchor) continue;
                    const group = anchor.closest('.message-group');
                    const stack = anchor.parentNode;
                    if (!group || (stack && stack.lastElementChild !== anchor)) {
                        this.renderMessages({ keep: true });
                        return;
                    }
                    after = group;
                    const draft = turn.draftNode && turn.draftNode.group;
                    if (draft && draft.previousElementSibling === group) after = draft;
                } else {
                    if (box.querySelector('.empty')) box.innerHTML = '';
                    after = box.lastElementChild;
                }
                if (after !== turn.node && (!after || after.nextElementSibling !== turn.node)) {
                    if (after) after.after(turn.node);
                    else box.appendChild(turn.node);
                    if (this._lastGroup && box.lastElementChild !== this._lastGroup) {
                        this._lastGroup = null;
                        this._lastKey = null;
                    }
                }
                this.renderCard(turn);
                this.renderProgress(turn);
            }
            this.mountRemoteCards();
        },

        remoteCard(r) {
            const node = el('div', 'bot-thinking is-remote');
            node.dataset.remote = r.replyTo;
            const head = el('div', 'bot-thinking-head');
            const img = document.createElement('img');
            img.className = 'avatar-bubble';
            img.src = C.botAvatar;
            img.alt = '';
            head.appendChild(img);
            head.appendChild(el('span', 'bot-thinking-label', ''));
            head.appendChild(el('span', 'typing-dot'));
            head.appendChild(el('span', 'typing-dot'));
            head.appendChild(el('span', 'typing-dot'));
            node.appendChild(head);
            node.appendChild(el('div', 'run-where', ''));
            node.appendChild(el('div', 'bot-progress', ''));
            const plan = el('ol', 'run-plan');
            plan.hidden = true;
            plan.setAttribute('aria-label', t('Plan'));
            node.appendChild(plan);
            const actions = el('div', 'run-actions');
            const steer = el('button', 'btn btn-small btn-ghost run-steer', t('Add instructions'));
            steer.prepend(Icons.node('pencil', { size: 14 }));
            steer.type = 'button';
            steer.dataset.act = 'run-steer';
            steer.dataset.run = 'remote:' + r.replyTo;
            const stop = el('button', 'btn btn-small btn-ghost btn-danger-text run-stop', t('Stop'));
            stop.prepend(Icons.node('stop', { size: 14, filled: true }));
            stop.type = 'button';
            stop.dataset.act = 'run-stop';
            stop.dataset.run = 'remote:' + r.replyTo;
            actions.appendChild(steer);
            actions.appendChild(stop);
            node.appendChild(actions);
            return node;
        },

        fillRemoteCard(node, r) {
            const label = node.querySelector('.bot-thinking-label');
            if (label) label.textContent = r.progress || r.label || t('Nymbot is working');
            const where = node.querySelector('.run-where');
            if (where) where.textContent = window.NymbotRuns.elsewhere(this.conv, r) ? t('Running on another device') : t('In the background on Nymbot\'s server');
            const plan = node.querySelector('.run-plan');
            if (plan) this.fillPlan(plan, r.plan);
            const branches = GitRun.branchSteps(r.branches || []);
            let line = node.querySelector('.run-branch');
            if (branches.length && !line) {
                line = el('div', 'run-branch');
                if (plan) plan.before(line); else node.appendChild(line);
            }
            if (line) {
                line.hidden = !branches.length;
                line.textContent = [...new Set(branches.map(b => b.branch))].map(branch => t('Working on branch {branch}', { branch })).join(' · ');
            }
        },

        renderStream(node, r) {
            const v = r.stream;
            if (!v) {
                if (node._stream) {
                    this.dropDraft(node._stream);
                    node._stream = null;
                    node.querySelector('.bot-progress').innerHTML = '';
                }
                return;
            }
            const s = node._stream || (node._stream = { node, convId: node.dataset.conv, runId: r.replyTo });
            const landed = v.draft && Store.messages(s.convId).some(m => m.role === 'bot' && m.replyTo === r.replyTo
                && String(m.content || '').trim().startsWith(v.draft.trim().slice(0, 64)));
            const draft = landed ? '' : v.draft;
            const redraw = draft !== s.draft || !(s.draftNode && s.draftNode.msg.isConnected);
            const steps = JSON.stringify(v.steps);
            Object.assign(s, { steps: v.steps, team: v.team, research: v.research, background: r.background, draft });
            if (steps !== s.drawn || !node.querySelector('.bot-progress').firstChild) {
                s.drawn = steps;
                this.renderProgress(s);
            }
            if (redraw) this.renderDraft(s);
        },

        remoteNode(r, convId) {
            if (!this._remoteCards) this._remoteCards = new Map();
            let node = this._remoteCards.get(r.replyTo);
            if (!node || node.dataset.conv !== convId) {
                node = this.remoteCard(r);
                node.dataset.conv = convId;
                this._remoteCards.set(r.replyTo, node);
            }
            this.fillRemoteCard(node, r);
            return node;
        },

        mountRemoteCards() {
            const box = $('messages');
            if (!box) return;
            if (!this._remoteCards) this._remoteCards = new Map();
            const conv = this.conv;
            const runs = conv && window.NymbotRuns ? window.NymbotRuns.forConv(this, conv) : [];
            const live = new Set(runs.map(r => r.replyTo));
            for (const [id, node] of [...this._remoteCards]) {
                if (live.has(id) && node.dataset.conv === (conv && conv.id)) continue;
                this.dropDraft(node._stream);
                node.remove();
                this._remoteCards.delete(id);
            }
            if (!runs.length) return;
            const msgs = Store.messages(conv.id);
            for (const r of runs) {
                const node = this.remoteNode(r, conv.id);
                const end = this.anchorIndex(msgs, { replyTo: r.replyTo });
                let after = null;
                if (end !== -1) {
                    const anchor = box.querySelector(`.chat-message[data-id="${msgs[end].id}"]`);
                    if (!anchor) continue;
                    after = anchor.closest('.message-group');
                    const stack = anchor.parentNode;
                    if (!after || (stack && stack.lastElementChild !== anchor)) {
                        if (this._remoteRedraw) continue;
                        this._remoteRedraw = true;
                        try { this.renderMessages({ keep: true }); } finally { this._remoteRedraw = false; }
                        return;
                    }
                } else {
                    if (box.querySelector('.empty')) continue;
                    after = box.lastElementChild;
                }
                const draft = node._stream && node._stream.draftNode && node._stream.draftNode.group;
                if (draft && draft.isConnected && (after === draft || draft.previousElementSibling === after)) after = draft;
                if (after !== node) {
                    if (!after) box.appendChild(node);
                    else if (after.nextElementSibling !== node) after.after(node);
                }
                this.renderStream(node, r);
            }
        },

        latestReply(convId) {
            const msgs = Store.messages(convId);
            for (let i = msgs.length - 1; i >= 0; i--) {
                if (msgs[i].role === 'self') return null;
                if (msgs[i].role === 'bot') return msgs[i];
            }
            return null;
        },

        syncFollowUps() {
            const box = $('messages');
            const conv = this.conv;
            const m = conv ? this.latestReply(conv.id) : null;
            const items = m && Chat.followUpsOf(m.followUps);
            const node = items && items.length ? box.querySelector(`.chat-message[data-id="${m.id}"]`) : null;
            const key = node ? m.id + '\n' + items.join('\n') : '';
            let kept = null;
            for (const row of box.querySelectorAll('.follow-ups')) {
                if (!kept && key && row.parentNode === node && row.dataset.key === key) kept = row;
                else row.remove();
            }
            if (kept || !node) return;
            const follow = this.nearBottom();
            const row = el('div', 'follow-ups');
            row.dataset.key = key;
            row.setAttribute('role', 'group');
            row.setAttribute('aria-label', t('Suggested replies'));
            for (const text of items) row.appendChild(this.followUpChip(conv.id, m.id, text));
            const actions = node.querySelector('.msg-actions');
            node.insertBefore(row, actions ? actions.nextSibling : null);
            if (follow) {
                const pin = this._pinnedReply;
                if (pin && pin.isConnected && pin.getBoundingClientRect().top >= box.getBoundingClientRect().top - 2) this.pinReply(pin);
                else this.scrollToBottom();
            }
        },

        followUpChip(convId, id, text) {
            const chip = el('button', 'follow-up');
            chip.type = 'button';
            chip.title = t('Sends this now. Right-click or long-press to edit it first.');
            chip.appendChild(Icons.node('send', { size: 11 }));
            const label = el('span', 'follow-up-text', text);
            label.dir = 'auto';
            chip.appendChild(label);
            let hold = null;
            let held = false;
            const edit = () => {
                clearTimeout(hold);
                held = true;
                this.editFollowUp(text);
            };
            chip.addEventListener('pointerdown', (e) => {
                held = false;
                if (e.pointerType !== 'mouse') hold = setTimeout(edit, 500);
            });
            for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
                chip.addEventListener(type, () => clearTimeout(hold));
            }
            chip.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                if (!held) edit();
            });
            chip.addEventListener('click', (e) => {
                if (held) {
                    held = false;
                    if (e.detail) return;
                }
                if (e.shiftKey) {
                    this.editFollowUp(text);
                    return;
                }
                this.followUp(convId, id, text);
            });
            return chip;
        },

        followUp(convId, id, text) {
            if (!this.conv || this.conv.id !== convId) return;
            const m = this.latestReply(convId);
            const items = m && m.id === id ? Chat.followUpsOf(m.followUps) : null;
            if (!items || !items.includes(text)) return;
            if (this._followedUp === id) return;
            this._followedUp = id;
            for (const row of $('messages').querySelectorAll('.follow-ups')) row.remove();
            Promise.resolve(this.send(text, this.conv, { bare: true })).catch(() => { }).then(() => {
                if (this._followedUp === id) this._followedUp = null;
            });
        },

        editFollowUp(text) {
            if (!this.conv) return;
            const input = $('input');
            const draft = input.value.trim();
            input.value = draft ? draft + ' ' + text : text;
            Store.setDraft(this.conv.id, input.value);
            this.autoGrow();
            this.updateHints();
            input.focus();
            input.setSelectionRange(input.value.length);
        },

        turnLabel(turn, label) {
            turn.label = label;
            this.renderCard(turn);
        },

        turnStatus(turn, text) {
            turn.status = text || null;
            if (text && window.NymbotTranscripts) window.NymbotTranscripts.status(this, turn, text);
            if (this.conv && this.conv.id === turn.convId) this.status(turn.status);
        },

        refreshComposer() {
            const turn = this.turnOf(this.conv && this.conv.id);
            const on = !!turn;
            $('sendBtn').hidden = false;
            $('sendBtn').disabled = false;
            const stop = $('stopBtn');
            stop.hidden = !on;
            stop.setAttribute('aria-label', t('Stop every reply in this chat'));
            this.status(turn ? turn.status : null);
        },

        busyMark() {
            const mark = el('span', 'conv-busy');
            mark.setAttribute('aria-label', t('Nymbot is thinking'));
            for (let i = 0; i < 3; i++) mark.appendChild(el('span', 'typing-dot'));
            return mark;
        },

        showMessage(convId, m) {
            if (!this.conv || this.conv.id !== convId) return null;
            const node = this.appendMessage(m);
            this.syncFollowUps();
            if (this.offersNext(m) && Chat.prewarm) Chat.prewarm(this.conv, m);
            return node;
        },

        stop() {
            const finish = this._typeFinish;
            if (finish) {
                const more = this._typeMore;
                finish();
                if (!more) return;
            }
            clearTimeout(this._typeTimer);
            const conv = this.conv;
            if (!conv) return;
            for (const turn of this.turnsIn(conv.id)) this.stopRun(turn);
        },

        stopRun(turn, opts) {
            if (!turn || turn.stopped) return;
            turn.stopped = true;
            this.stopWatchingTurn(turn);
            this.keepResume(turn, null);
            try { turn.controller.abort(); } catch (_) { }
            if (turn.runId && turn.sent && !turn.waiting) {
                const conv = Store.conversation(turn.convId);
                this.stoppedRun(turn.runId, conv);
                if (window.NymbotRuns) window.NymbotRuns.cancel(this, conv, turn.runId, turn.signer).catch(() => { });
                if (conv && !(opts && opts.gone)) this.keepStoppedBranches(conv, turn.eventId, turn.signer, turn.chanRun || (turn.eventId && !turn.background ? null : turn.runId)).catch(() => { });
            }
            if (!(opts && opts.quiet) && !turn.quiet && turn.asked) this.runNote(turn, t('Stopped.'));
            this.endTurn(turn);
        },

        stoppedRun(run, conv) {
            const seen = this._stoppedRuns || (this._stoppedRuns = new Set());
            if (!run) return;
            seen.add(run);
            if (seen.size > 200) seen.delete(seen.values().next().value);
            if (!conv) return;
            if (conv.anon) {
                if (window.NymbotAnon) window.NymbotAnon.markStopped(conv.id, run);
                return;
            }
            const now = Date.now();
            const held = Store.read('runs_stopped', []);
            const kept = (Array.isArray(held) ? held : []).filter(x => x && x.run !== run && now - (Number(x.at) || 0) < STOPPED_KEEP_MS);
            kept.push({ run, at: now });
            Store.write('runs_stopped', kept.slice(-200));
        },

        isStoppedRun(conv, run) {
            if (!run) return false;
            if (this._stoppedRuns && this._stoppedRuns.has(run)) return true;
            if (conv && conv.anon) return !!window.NymbotAnon && window.NymbotAnon.stoppedIn(conv.id).has(run);
            const held = Store.read('runs_stopped', []);
            const now = Date.now();
            return Array.isArray(held) && held.some(x => x && x.run === run && now - (Number(x.at) || 0) < STOPPED_KEEP_MS);
        },

        async keepStoppedBranches(conv, eventId, signer, run) {
            if (!Chat.reposFor(conv).some(r => r.allowWrites && GitRun.jobBranchesOn(r))) return;
            if (run) {
                const Runs = window.NymbotRuns;
                const G = Runs && Runs.gate;
                const side = conv.anon ? 'anon' : 'nym';
                const last = Date.now() + STOPPED_BRANCH_HELD_MS;
                let until = Date.now() + STOPPED_BRANCH_WAIT_MS;
                const waits = Array.isArray(Chat.CLAIM_WAITS) && Chat.CLAIM_WAITS.length ? Chat.CLAIM_WAITS : [3000];
                for (let i = 0; Date.now() < Math.min(until, last); i++) {
                    const step = waits[Math.min(i, waits.length - 1)];
                    const from = Date.now();
                    await new Promise(done => setTimeout(done, step + Api.jitterMs(Math.floor(step / 4))));
                    if (Date.now() >= Math.min(until, last)) return;
                    if (G && (!G.shown(side) || !G.ready(side))) {
                        until += Date.now() - from;
                        continue;
                    }
                    if (G) G.stamp(side);
                    const got = await Chat.storedData(conv, run).catch(() => null).finally(() => { if (G) G.stamp(side); });
                    if (!got) continue;
                    if (got.checkpoint) Chat.rememberBranches(Store.conversation(conv.id) || conv, got.checkpoint);
                    return;
                }
                return;
            }
            const own = signer ? { ok: true, signer } : Api.chatSigner(conv);
            if (!own.ok) return;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), STOPPED_BRANCH_WAIT_MS);
            try {
                const res = await Chat.claim({ eventId }, { signer: own.signer, controller });
                const mark = res && res.status === 200 && res.data ? res.data.checkpoint : null;
                if (mark) Chat.rememberBranches(Store.conversation(conv.id) || conv, mark);
            } finally {
                clearTimeout(timer);
            }
        },

        showAsked(convId, wire) {
            if (!this.conv || this.conv.id !== convId) return;
            const list = Store.messages(convId);
            const m = list.find(x => x.role === 'self' && x.wire === wire);
            const Ask = window.NymbotAsk;
            const Plan = window.NymbotPlan;
            const mine = (x) => x.replyTo === wire || (m && x.askedBy === m.id);
            const waiting = (Ask ? list.filter(x => Ask.pending(x) && mine(x)).pop() : null) || (Plan ? list.filter(x => Plan.pending(x) && mine(x)).pop() : null);
            const card = waiting ? $('messages').querySelector(`.chat-message[data-id="${waiting.id}"] .ask-card, .chat-message[data-id="${waiting.id}"] .plan-card`) : null;
            if (card) {
                card.scrollIntoView({ block: 'center', behavior: this.reducedMotion() ? 'auto' : 'smooth' });
                const first = card.querySelector('input, button');
                if (first) first.focus({ preventScroll: true });
                return;
            }
            if (!m) return;
            const node = this.shownNode(m.id);
            if (!node) return;
            node.scrollIntoView({ block: 'center', behavior: this.reducedMotion() ? 'auto' : 'smooth' });
            node.classList.add('is-hit');
            setTimeout(() => node.classList.remove('is-hit'), 2200);
        },

        inflight() {
            const held = Store.read('runs_inflight', []);
            return Array.isArray(held) ? held.filter(x => x && x.convId && x.id && x.eventId) : [];
        },

        markInflight(convId, id, eventId, wire) {
            const list = this.inflight().filter(x => x.id !== id);
            list.push({ convId, id, eventId, wire: wire || null, at: Date.now() });
            Store.write('runs_inflight', list.slice(-40));
        },

        clearInflight(id) {
            const list = this.inflight();
            const kept = list.filter(x => x.id !== id);
            if (kept.length !== list.length) Store.write('runs_inflight', kept);
        },

        keyOf(conv) {
            if (!conv || !conv.anon) return '';
            const id = Anon.forConv(conv);
            return id ? id.pk : 'anon';
        },

        offersNext(m) {
            if (!m) return false;
            if (m.role === 'error') return !!m.retry;
            return m.role === 'bot' && ((Array.isArray(m.followUps) && m.followUps.length > 0) || !!m.pendingTool || !!m.ask || !!m.proposal);
        },

        recoverReplies(conv, exclude) {
            if (!conv || conv.support || !Chat.storedReply) return null;
            const msgs = Store.messages(conv.id);
            const now = Date.now();
            const seen = this._recovered || (this._recovered = new Map());
            const busy = (m) => [...this.turns.values()].some(x => x.asked === m.id || (m.wire && x.runId === m.wire));
            const open = [];
            msgs.forEach((m, i) => {
                if (m.role !== 'self' || m.pending || !m.wire || m.wire === exclude || now - (Number(m.ts) || 0) > 86400000 || busy(m)) return;
                if (this.isStoppedRun(conv, m.wire)) return;
                const next = msgs[i + 1];
                if ((next && (next.role === 'bot' || next.role === 'error')) || msgs.some(x => (x.role === 'bot' || x.role === 'error') && (x.askedBy === m.id || x.replyTo === m.wire))) return;
                open.push(m);
            });
            const jobs = [];
            for (const m of open.slice(-3)) {
                const had = seen.get(m.wire);
                if (had && had.p) { jobs.push(had.p); continue; }
                if (had && now - had.at < 20000) continue;
                const rec = { at: now, p: null };
                const own = this.inflight().some(x => x.id === m.id);
                let live = null;
                const onLive = () => {
                    if (busy(m)) return null;
                    const own = Api.chatSigner(conv);
                    live = this.beginTurn(conv, t('Nymbot is thinking'), { asked: m.id, runId: m.wire });
                    live.sent = true;
                    if (own.signer) live.signer = own.signer;
                    this.watchTurn(live, m.wire, own.signer || null);
                    this.renderCard(live);
                    return live.controller.signal;
                };
                rec.p = Chat.storedReply(conv, m.wire, { onLive }).then(async (res) => {
                    if (live && (live.stopped || !this.turns.has(live.id))) return;
                    if (res && res.running) {
                        rec.running = true;
                        if (live) this.endTurn(live);
                        return;
                    }
                    if (!res || (!live && busy(m))) {
                        if (live) this.endTurn(live);
                        return;
                    }
                    const turn = live || this.beginTurn(conv, t('Nymbot is thinking'), { asked: m.id, runId: m.wire });
                    if (live) this.stopWatchingTurn(live);
                    turn.eventId = m.wire;
                    turn.sent = true;
                    turn.noCarry = !own;
                    try {
                        await this.acceptReply(turn, Store.conversation(conv.id) || conv, res);
                    } finally {
                        this.endTurn(turn);
                    }
                }).catch(() => null).finally(() => { rec.p = null; rec.at = rec.running ? 0 : Date.now(); });
                seen.set(m.wire, rec);
                jobs.push(rec.p);
            }
            return jobs.length ? Promise.all(jobs) : null;
        },

        resumeClaims() {
            const now = Date.now();
            for (const rec of this.inflight()) {
                const conv = Store.conversation(rec.convId);
                const msgs = conv ? Store.messages(conv.id) : [];
                const m = msgs.find(x => x.id === rec.id && x.role === 'self');
                const live = [...this.turns.values()].some(x => x.asked === rec.id);
                if (live) continue;
                const end = m ? this.anchorIndex(msgs, { asked: m.id, replyTo: m.wire }) : -1;
                const answered = m ? msgs.slice(msgs.indexOf(m) + 1, end + 1).some(x => x.role === 'bot') : true;
                if (!m || answered || now - rec.at > 3600000) {
                    this.clearInflight(rec.id);
                    continue;
                }
                Api.jitter().then(() => {
                    if (![...this.turns.values()].some(x => x.asked === rec.id)) return this.claimRun(conv, m, rec.eventId);
                    return null;
                }).catch(() => { });
            }
        },

        async claimRun(conv, m, eventId) {
            const turn = this.beginTurn(conv, t('Nymbot is thinking'), { asked: m.id, runId: m.wire || null });
            turn.eventId = eventId;
            turn.sent = true;
            turn.claiming = true;
            const payer = conv.anon && Anon.forConv(conv);
            turn.signer = payer ? Anon.signer(payer) : null;
            this.renderCard(turn);
            try {
                const res = await Chat.claimStored(conv, eventId, { controller: turn.controller, msgId: m.wire || null });
                turn.claiming = false;
                if (turn.stopped) return;
                await this.acceptReply(turn, Store.conversation(conv.id) || conv, res);
            } catch (e) {
                if (turn.stopped) return;
                if (e && e.stopped) {
                    this.runNote(turn, t('Stopped.'));
                } else {
                    const err = {
                        id: Store.uid(),
                        role: 'error',
                        content: (e && e.message) || t('Something went wrong.'),
                        retry: m.content,
                        retryAttachments: (m.attachments || []).length ? m.attachments : null,
                        retryQuote: m.quote || null,
                        ts: Date.now()
                    };
                    this.placeMessage(conv.id, err, turn);
                }
            } finally {
                this.endTurn(turn);
            }
        },

        stopRunById(id) {
            if (window.NymbotRuns && String(id || '').startsWith('remote:')) {
                return window.NymbotRuns.stopRemote(this, String(id).slice(7));
            }
            const turn = this.turnById(id);
            if (turn) this.stopRun(turn);
            return null;
        },

        steerRunById(id) {
            if (!window.NymbotRuns) return null;
            if (String(id || '').startsWith('remote:')) return window.NymbotRuns.steerRemote(this, String(id).slice(7));
            const turn = this.turnById(id);
            return turn ? window.NymbotRuns.steer(this, turn) : null;
        },

        renderRunning() {
            if (window.NymbotRuns) window.NymbotRuns.renderCount(this);
        },

        bumpStats(conv, cost, pro) {
            const now = Store.conversation(conv.id) || conv;
            const stats = Object.assign({ messages: 0, credits: 0 }, now.stats || {});
            stats[Caps.SPENT] = Caps.nextSpent(now, cost, pro, this.models);
            stats.messages += 1;
            stats.credits += cost || 0;
            const next = this.patchChat(conv, { stats });
            Caps.renderBadge(this);
            return next;
        },

        notifyReply(reply) {
            if (this.settings.soundOnReply) this.beep();
            if (this.settings.hapticOnReply && navigator.vibrate) {
                try { navigator.vibrate(12); } catch (_) { }
            }
            if (this.settings.autoSpeak && Speech.canSpeak()) {
                Speech.speak(reply.id, MD.plain(reply.content), {
                    rate: this.settings.speechRate,
                    voiceUri: this.settings.voiceUri
                });
            }
        },

        beep() {
            try {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                if (!Ctx) return;
                const ctx = this._audio || (this._audio = new Ctx());
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.frequency.value = 660;
                gain.gain.value = 0.04;
                osc.connect(gain).connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 0.09);
            } catch (_) { }
        },

        note(text, convId, extra) {
            const id = convId || (this.conv && this.conv.id);
            if (!id) return;
            const m = Object.assign({ id: Store.uid(), role: 'note', content: text, ts: Date.now() }, extra || {});
            Store.addMessage(id, m);
            this.showMessage(id, m);
        },

        message(id) {
            return Store.messages(this.conv.id).find(m => m.id === id) || null;
        },

        messageAction(act, id, anchor) {
            const m = this.message(id);
            if (!m) return;
            if (act.startsWith('msg-offer-')) {
                this.runOffer(act.slice(10));
                return;
            }
            if (act !== 'msg-more') this.closeMessageMenu(true);
            switch (act) {
                case 'msg-more':
                    this.openMessageMenu(m, anchor);
                    return;
                case 'msg-cost':
                    this.openCost(m);
                    return;
                case 'msg-copy':
                    this.writeClipboard(m.content);
                    return;
                case 'msg-transcript':
                    if (window.NymbotTranscripts) window.NymbotTranscripts.openMessage(this, this.conv.id, m.id);
                    return;
                case 'msg-speak':
                    if (Speech.toggleSpeak(m.id, MD.plain(m.content), {
                        rate: this.settings.speechRate, voiceUri: this.settings.voiceUri
                    }) === false) this.toast(t('Stopped reading.'));
                    return;
                case 'msg-regenerate':
                    this.regenerate(m);
                    return;
                case 'msg-resend':
                    this.send(m.content, null, this.carriedFrom(m.attachments, m.quote));
                    return;
                case 'msg-edit':
                    this.editMessage(m);
                    return;
                case 'msg-quote':
                    this.quote = MD.plain(m.content).slice(0, 400);
                    this.renderQuote();
                    $('input').focus();
                    return;
                case 'msg-fork':
                    this.forkAt(m);
                    return;
                case 'msg-up':
                case 'msg-down': {
                    const want = act === 'msg-up' ? 1 : -1;
                    const rating = m.rating === want ? 0 : want;
                    Store.patchMessage(this.conv.id, m.id, { rating });
                    this.replaceMessage(Object.assign({}, m, { rating }));
                    return;
                }
                case 'msg-report':
                    this.reportReply(m);
                    return;
                case 'msg-pin': {
                    const pinned = !m.pinned;
                    Store.patchMessage(this.conv.id, m.id, { pinned });
                    this.replaceMessage(Object.assign({}, m, { pinned }));
                    this.toast(pinned ? t('Saved.') : t('Removed from saved messages.'));
                    return;
                }
                case 'msg-remember': {
                    // Plain text so a memory reads as a sentence in another chat.
                    const text = MD.plain(m.content || '').trim();
                    if (!text) {
                        this.toast(t('There is nothing in that to remember.'));
                        return;
                    }
                    this.rememberText(text.slice(0, 400));
                    return;
                }
                case 'msg-cap-start':
                case 'msg-cap-always':
                case 'msg-cap-wait':
                    this.capChoice(m, act.slice(8));
                    return;
                case 'msg-carry':
                    this.carryOn(m).catch(() => { });
                    return;
                case 'msg-steer-offer':
                    Promise.resolve(this.sendSteerOffer(m)).catch(() => { });
                    return;
                case 'msg-pending-edit':
                    this.editPending(m);
                    return;
                case 'msg-pending-delete':
                    this.deletePending(m);
                    return;
                case 'msg-retry':
                    if (this.retryRun(m)) return;
                    if (m.retry) {
                        const before = Store.messages(this.conv.id);
                        const spot = before.findIndex(x => x.id === m.id);
                        const asked = this.askedBefore(before, spot);
                        const again = this.carriedFrom(m.retryAttachments, m.retryQuote);
                        if (asked && asked.content === m.retry && this.lastExchange(before, spot)) again.reuse = asked;
                        Store.deleteMessage(this.conv.id, m.id);
                        this.renderMessages();
                        this.send(m.retry, null, again);
                    }
                    return;
                case 'msg-rewind':
                    this.rewindTo(m).catch(() => { });
                    return;
                case 'msg-delete': {
                    const conv = this.conv;
                    const snap = this.chatSnapshot(conv);
                    Store.deleteMessage(conv.id, m.id, true);
                    if (m.role === 'self' || m.role === 'bot') this.reseed(conv);
                    this.renderMessages();
                    this.toastUndo(t('Message deleted.'), () => this.restoreSnapshot(snap), () => {
                        const held = Store.messages(conv.id).some(x => x && x.id === m.id);
                        Store.deleteMessage(conv.id, m.id);
                        if (held && this.conv && this.conv.id === conv.id) this.renderMessages({ keep: true });
                    });
                    return;
                }
            }
        },

        async regenerate(botMessage) {
            const msgs = Store.messages(this.conv.id);
            const at = msgs.findIndex(m => m.id === botMessage.id);
            const question = this.askedBefore(msgs, at);
            if (!question) { this.toast(t('There is nothing to ask again.')); return; }
            const again = this.carriedFrom(question.attachments, question.quote);
            if (this.lastExchange(msgs, at)) {
                again.reuse = question;
                again.replaces = botMessage.id;
            }
            await this.send(question.content, null, again);
        },

        askedBefore(msgs, at) {
            for (let i = at - 1; i >= 0; i--) {
                if (msgs[i].role === 'self') return msgs[i];
            }
            return null;
        },

        lastExchange(msgs, at) {
            return at >= 0 && !msgs.slice(at + 1).some(x => x.role === 'self' || x.role === 'bot');
        },

        /// Edits branch by default so the original conversation is kept.
        async editMessage(m) {
            const parent = this.conv;
            const value = await this.ask({
                title: t('Ask this differently'),
                area: true,
                label: t('Your message'),
                value: m.content,
                confirm: t('Send'),
                check: t('Keep this chat and answer on a branch'),
                checkOn: true
            });
            if (value == null || !value.trim()) return;
            const branch = this.dialogChecked;
            const carry = this.carriedFrom(m.attachments, m.quote);
            if (branch) {
                const msgs = Store.messages(parent.id);
                const at = msgs.findIndex(x => x.id === m.id);
                const copy = this.branchFrom(msgs.slice(0, Math.max(0, at)));
                const fork = Store.conversation(copy.id);
                this.open(fork);
                this.toast(t('Sent in a new branch. The original chat is unchanged.'));
                if (m.wire) carry.forkOf = { thread: parent.rootId || '', before: m.wire };
                await this.send(value.trim(), fork, carry);
                return;
            }
            Store.truncateFrom(parent.id, m.id, true);
            this.reseed(parent);
            this.renderMessages();
            await this.send(value.trim(), null, carry);
        },

        attachmentRecord(a) {
            const record = { id: a.id, kind: a.kind, name: a.name, mime: a.mime, size: a.size };
            if (a.kind === 'image') {
                record.dataUrl = a.dataUrl;
                if (a.url) record.url = a.url;
            } else if (a.kind === 'video') {
                if (a.url) record.url = a.url;
            } else if (a.kind === 'text') {
                record.text = a.text;
                record.lang = a.lang || '';
                if (a.truncated) record.truncated = true;
            }
            return record;
        },

        carriedFrom(list, quote) {
            const attachments = (Array.isArray(list) ? list : [])
                .filter(a => a && ((a.kind === 'image' && (a.url || a.dataUrl)) || (a.kind === 'video' && a.url) || (a.kind === 'text' && typeof a.text === 'string')))
                .map(a => Object.assign({}, a));
            return { attachments, quote: quote || null };
        },

        /// Carries the full standing setup so the branch answers like its source; the original is untouched.
        branchFrom(kept) {
            const seed = this.seedFrom(kept);
            const copy = Store.createConversation(Object.assign(Store.setupOf(this.conv), {
                title: (this.conv.title || t('New chat')) + ' ' + t('(branch)'),
                rootId: window.NymbotHex.hex(crypto.getRandomValues(new Uint8Array(32))),
                seed
            }));
            Store.saveMessages(copy.id, kept);
            if (window.NymbotDocs) window.NymbotDocs.copy(this.conv.id, copy.id);
            // Artifacts travel with the branch.
            const ids = new Set(kept.map(x => x.id));
            const carried = Artifacts.all(this.conv.id).filter(a => ids.has(a.messageId));
            if (carried.length) Artifacts.save(copy.id, carried);
            return copy;
        },

        rewindItemLabel(i) {
            if (i.kind === 'files') {
                return {
                    label: i.paths.length === 1
                        ? t('Undo 1 file change in {repo}', { repo: i.repo + (i.branch ? ' · ' + i.branch : '') })
                        : t('Undo {n} file changes in {repo}', { n: i.paths.length, repo: i.repo + (i.branch ? ' · ' + i.branch : '') }),
                    note: i.can ? i.paths.slice(0, 6).join(', ') + (i.paths.length > 6 ? ' …' : '')
                        : (i.why === 'undone' ? t('Already put back.')
                            : t('No commit was recorded to read the old files back from.'))
                };
            }
            if (i.kind === 'pull') {
                return {
                    label: t('Close PR #{n} (unmerged) in {repo}', { n: i.number, repo: i.repo }),
                    note: i.can ? (i.job ? t('Only if it is still open and ends at the commit Nymbot made.') : t('Only if it is still open on {branch}.', { branch: i.branch }))
                        : t('No commit was recorded for it, so it is left alone.')
                };
            }
            if (i.kind === 'revert') {
                return {
                    label: t('Revert merged PR #{n} in {repo} with a new pull request', { n: i.number, repo: i.repo }),
                    note: i.can ? t('Opens a pull request that puts back what it changed on {base}. Nothing is force-pushed.', { base: i.base || '' })
                        : (i.why === 'forge' ? t('This forge cannot open a revert from Nymbot. Revert the merge on the forge.')
                            : t('No commit was recorded for it, so it is left alone.'))
                };
            }
            if (i.kind === 'branch') {
                return {
                    label: t('Delete branch {branch} in {repo}', { branch: i.branch, repo: i.repo }),
                    note: i.can ? t('Only if it still ends at the commit Nymbot made.') : t('No commit was recorded for it, so it is left alone.')
                };
            }
            if (i.kind === 'connector') {
                return {
                    label: t('{connector}: {tool}', { connector: i.connector, tool: i.tool }),
                    note: t('Can\'t be undone from Nymbot') + (i.args ? ' · ' + i.args.slice(0, 120) : '')
                };
            }
            return {
                label: i.count === 1 ? t('1 server run') : t('{n} server runs', { n: i.count }),
                note: t('Sandboxed on the server, so there is nothing to undo.')
            };
        },

        async working(run) {
            this._working++;
            try {
                return await run();
            } finally {
                this._working--;
            }
        },

        async rewindTo(m) {
            const conv = this.conv;
            if (!conv || conv.support) return;
            if (this.sendingIn(conv.id)) {
                this.toast(t('Wait for the reply to finish, or stop it, before rewinding this chat.'));
                return;
            }
            const msgs = Store.messages(conv.id);
            const dropped = Rewind.after(msgs, m.id);
            if (!msgs.some(x => x.id === m.id)) return;
            if (!dropped.length) {
                this.toast(t('Nothing comes after this message.'));
                return;
            }
            const items = Rewind.effects(dropped);
            const ticked = Rewind.picks(items);
            const ok = await this.ask({
                title: t('Rewind to here'),
                body: (dropped.length === 1
                    ? t('This removes the 1 message after this one.')
                    : t('This removes the {n} messages after this one.', { n: dropped.length }))
                    + ' ' + (items.length
                        ? t('They did these things outside the chat. Tick what to undo as well.')
                        : t('They changed nothing outside the chat.')),
                list: items.map(i => Object.assign(this.rewindItemLabel(i), { id: i.id, can: i.can, checked: ticked.has(i.id) })),
                confirm: t('Rewind'),
                danger: true
            });
            if (!ok) return;
            const picks = new Set(this.dialogPicks || []);
            if (this.sendingIn(conv.id)) {
                this.toast(t('Wait for the reply to finish, or stop it, before rewinding this chat.'));
                return;
            }
            const snap = this.chatSnapshot(conv);
            const live = Store.conversation(conv.id) || conv;
            Store.truncateFrom(conv.id, m.id, false);
            this.reseed(live);
            if (this.conv && this.conv.id === conv.id) {
                this.renderMessages();
                this.renderArtifactStrip();
            }
            this.renderList();
            const steps = Rewind.plan(items, picks);
            const results = steps.length ? await this.working(() => Rewind.run(steps, {
                revert: async (item) => {
                    const rows = await Chat.revertMarks(live, [item.mark]);
                    const res = rows[0] || {};
                    if (res.error) throw new Error(res.error);
                    if ((res.failed || []).length) throw new Error(t('Put {done} back; {failed} could not be. Check the repository.', { done: (res.restored || []).length + (res.deleted || []).length, failed: res.failed.length }));
                    return res;
                },
                deleteBranch: (item) => Chat.branchOp(live, item.repo, 'delete', item.job),
                closePull: (item) => Chat.branchOp(live, item.repo, 'close', { branch: item.branch, sha: item.sha, pull: { number: item.number } }),
                revertPull: (item) => Chat.branchOp(live, item.repo, 'revert-pr', { branch: item.branch, base: item.base, sha: item.sha, pull: { number: item.number } })
            })) : [];
            snap.messages = Rewind.settled(snap.messages, results);
            const failed = results.filter(r => !r.ok && !r.gone);
            const ids = dropped.map(x => x.id);
            const text = failed.length
                ? t('Rewound, but {n} of the changes could not be undone: {why}', { n: failed.length, why: failed.map(r => r.error || (r.moved ? t('the branch has new commits since Nymbot made it') : t('the forge could not be reached'))).join('; ') })
                : (results.length
                    ? t('Rewound and undid {n} changes.', { n: results.length })
                    : t('Rewound. {n} messages removed.', { n: dropped.length }));
            this.toastUndo(text, () => this.restoreSnapshot(snap), () => {
                const kept = Store.messages(conv.id);
                const gone = new Set(ids);
                if (kept.some(x => gone.has(x.id))) Store.saveMessages(conv.id, kept.filter(x => !gone.has(x.id)));
                for (const id of ids) Store.bury(id);
            });
        },

        forkAt(m) {
            const msgs = Store.messages(this.conv.id);
            const at = msgs.findIndex(x => x.id === m.id);
            const copy = this.branchFrom(msgs.slice(0, at + 1));
            this.open(Store.conversation(copy.id));
            this.toast(t('Branched. The new chat carries what was said up to that point.'));
        },

        async handleCommand(text) {
            const m = /^\?(\w+|8ball)\s*(.*)$/s.exec(text);
            if (!m) return false;
            const cmd = m[1].toLowerCase();
            const arg = m[2].trim();
            if ((cmd === 'image' || cmd === 'video' || cmd === 'speak') && /^off$/i.test(arg)) {
                this.setMediaModel(null);
                this.note(t('Back to answering in words.'));
                return true;
            }
            if (this.freeOnly() && FREE_LOCKED_COMMANDS.has(cmd) && !/^(off|disconnect|normal)$/i.test(arg)) {
                this.offerCredits({ anon: cmd === 'anon' });
                return true;
            }
            if (cmd === 'research') return Research.handle(this, arg);
            if (!Commands.isLocal(cmd)) return false;

            switch (cmd) {
                case 'help':
                case 'commands':
                    this.note(Commands.helpText());
                    return true;
                case 'balance':
                    await this.refreshBalance(true);
                    return true;
                case 'buy': {
                    const asked = /^(?:(pro|standard|std)\b\s*)?(\d+)?$/i.exec(arg.trim());
                    const tier = asked && asked[1] ? (/^pro$/i.test(asked[1]) ? 'pro' : 'standard') : null;
                    this.openCredits({ tier, amount: asked && asked[2] ? parseInt(asked[2], 10) : null });
                    return true;
                }
                case 'model':
                    if (/^off$/i.test(arg)) {
                        this.setModel(null);
                        this.note(t('Back to Standard auto-routing.'));
                        return true;
                    }
                    await this.openModels(arg);
                    return true;
                case 'compare':
                    await this.openCompare(arg || undefined);
                    return true;
                case 'schedule':
                    this.openSchedules();
                    if (arg) $('schedulePrompt').value = arg;
                    return true;
                case 'ghost':
                    await this.toggleGhost();
                    return true;
                case 'bot':
                    if (/^off$/i.test(arg)) {
                        this.useBot(null);
                        return true;
                    }
                    if (arg) {
                        const hit = Bots.all()
                            .find(b => (b.name || '').toLowerCase().includes(arg.toLowerCase()));
                        if (hit) {
                            this.useBot(hit.id);
                            return true;
                        }
                        this.note(t('No bot by that name.'));
                    }
                    await this.openBots();
                    return true;
                case 'workspace':
                    if (/^off$/i.test(arg)) {
                        this.useWorkspace(null);
                        return true;
                    }
                    if (arg) {
                        const found = Store.workspaces()
                            .find(w => (w.name || '').toLowerCase().includes(arg.toLowerCase()));
                        if (found) {
                            this.useWorkspace(found.id);
                            return true;
                        }
                        this.note(t('No workspace by that name.'));
                    }
                    this.openWorkspaces();
                    return true;
                case 'git':
                case 'repo':
                    return this.gitCommand(cmd, arg);
                case 'anon':
                    this.openAnon();
                    return true;
                case 'gift':
                    if (window.NymbotGift.codeOf(arg)) window.NymbotGift.openRedeem(this, arg.trim());
                    else window.NymbotGift.open(this);
                    return true;
                case 'transfer':
                    this.transfer(this.pubkeyFrom(arg) ? arg.trim() : '');
                    return true;
                case 'persona':
                    if (/^off$/i.test(arg)) {
                        this.conv = this.patchCurrent({ personaId: null });
                        this.refreshToolbar();
                        this.note(t('Persona cleared.'));
                        return true;
                    }
                    if (arg) {
                        const hit = Store.personas().find(p => p.name.toLowerCase().includes(arg.toLowerCase()));
                        if (hit) {
                            this.conv = this.patchCurrent({ personaId: hit.id });
                            this.refreshToolbar();
                            this.note(t('Persona set to {name}.', { name: hit.name }));
                            return true;
                        }
                    }
                    this.openPersonas();
                    return true;
                case 'system':
                    if (arg) {
                        this.conv = this.patchCurrent({ systemPrompt: arg });
                        this.refreshToolbar();
                        this.note(t('Custom instructions saved for this chat.'));
                        return true;
                    }
                    this.openSystem();
                    return true;
                case 'prompt':
                    this.openPrompts(arg);
                    return true;
                case 'skills':
                    window.NymbotSkills.open(this, arg);
                    return true;
                case 'save': {
                    const body = $('input').value.trim() || arg;
                    if (!body) { this.note(t('There is nothing in the composer to save.')); return true; }
                    Store.savePrompt({ title: arg || Chat.titleFor(body), body });
                    this.note(t('Saved to the prompt library.'));
                    return true;
                }
                case 'search':
                    this.openSearch(arg);
                    return true;
                case 'pin': {
                    const pinned = !this.conv.pinned;
                    this.conv = this.patchCurrent({ pinned });
                    this.renderList();
                    this.note(pinned ? t('Pinned.') : t('Unpinned.'));
                    return true;
                }
                case 'archive':
                    this.archiveChat();
                    return true;
                case 'tag':
                    if (arg) {
                        const tags = Array.from(new Set([...(this.conv.tags || []), ...arg.split(',').map(x => x.trim()).filter(Boolean)]));
                        this.conv = this.patchCurrent({ tags });
                        this.renderList();
                        this.note(t('Tagged.'));
                        return true;
                    }
                    this.openTags(this.conv);
                    return true;
                case 'folder':
                    this.openTags(this.conv);
                    return true;
                case 'rename':
                    if (arg) {
                        this.conv = this.patchCurrent({ title: arg });
                        titled(arg, t('New chat'));
                        this.renderList();
                        return true;
                    }
                    this.renameChat();
                    return true;
                case 'fork': {
                    const msgs = Store.messages(this.conv.id);
                    if (!msgs.length) { this.note(t('There is nothing to branch yet.')); return true; }
                    this.forkAt(msgs[msgs.length - 1]);
                    return true;
                }
                case 'export':
                    Exporter.conversation(this.conv, /^(json|txt)$/i.test(arg) ? arg.toLowerCase() : 'md');
                    this.note(t('Downloaded.'));
                    return true;
                case 'stats':
                    this.openStats();
                    return true;
                case 'theme': {
                    const want = /^(dark|light|system|terminal|midnight)$/i.test(arg) ? arg.toLowerCase() : null;
                    if (want) {
                        this.saveSettings({ theme: want });
                        this.note(t('Theme set to {name}.', { name: want }));
                    } else {
                        this.openAppearance();
                    }
                    return true;
                }
                case 'settings':
                    this.openAppearance();
                    return true;
                case 'guide':
                    this.openHelp(arg);
                    return true;
                case 'shortcuts':
                    this.openShortcuts();
                    return true;
                case 'retry': {
                    const msgs = Store.messages(this.conv.id);
                    for (let i = msgs.length - 1; i >= 0; i--) {
                        if (msgs[i].role === 'self') {
                            await this.send(msgs[i].content, null, this.carriedFrom(msgs[i].attachments, msgs[i].quote));
                            return true;
                        }
                    }
                    this.note(t('There is nothing to ask again.'));
                    return true;
                }
                case 'effort':
                    if (arg && !Chat.EFFORT[arg.toLowerCase()]) {
                        this.note(t('Effort is normal, careful or deep.'));
                        return true;
                    }
                    this.cycleEffort(arg ? arg.toLowerCase() : null);
                    return true;
                case 'remember':
                    if (arg) {
                        this.rememberText(arg);
                    } else {
                        this.openMemory();
                        $('memoryText').focus();
                    }
                    return true;
                case 'memory':
                    this.openMemory();
                    return true;
                case 'forget':
                    this.openMemory();
                    await this.clearMemories();
                    return true;
                case 'clear':
                    await this.clearChat();
                    return true;
                default:
                    return false;
            }
        },

        gitCommand(cmd, arg) {
            const repos = Store.repos();
            if (/^list$/i.test(arg) || (cmd === 'git' && /^status$/i.test(arg))) {
                if (!repos.length) { this.note(t('No repositories connected yet.')); return true; }
                const on = new Set(this.conv.repoIds || []);
                this.note(repos.map(r =>
                    `${on.has(r.id) ? '[x]' : '[ ]'} ${r.repo}${r.branch ? '@' + r.branch : ''}${r.allowWrites ? ' (writes)' : ''}`
                ).join('\n'));
                return true;
            }
            const writes = /^writes\s+(on|off)$/i.exec(arg);
            if (writes) {
                const on = /on$/i.test(writes[1]);
                for (const id of this.conv.repoIds || []) Store.updateRepo(id, { allowWrites: on });
                this.refreshToolbar();
                this.note(on ? t('Repository writes on.') : t('Repository writes off.'));
                return true;
            }
            if (/^disconnect|^none$/i.test(arg)) {
                this.conv = this.patchCurrent({ repoIds: [] });
                this.refreshToolbar();
                this.note(t('No repository is in scope for this chat.'));
                return true;
            }
            if (/^all$/i.test(arg)) {
                this.conv = this.patchCurrent({ repoIds: repos.map(r => r.id) });
                this.refreshToolbar();
                this.note(t('Every connected repository is in scope for this chat.'));
                return true;
            }
            const useMatch = /^(?:use\s+)?(.+)$/i.exec(arg);
            if (arg && useMatch) {
                const needle = useMatch[1].toLowerCase();
                const hit = repos.find(r =>
                    r.repo.toLowerCase().includes(needle) || (r.label || '').toLowerCase().includes(needle));
                if (hit) {
                    const on = new Set(this.conv.repoIds || []);
                    if (on.has(hit.id)) on.delete(hit.id); else on.add(hit.id);
                    this.conv = this.patchCurrent({ repoIds: Array.from(on) });
                    this.refreshToolbar();
                    this.note(on.has(hit.id)
                        ? t('{repo} is now in scope for this chat.', { repo: hit.repo })
                        : t('{repo} is no longer in scope for this chat.', { repo: hit.repo }));
                    return true;
                }
            }
            this.openRepos();
            return true;
        },

        updateSuggest() {
            const value = $('input').value;
            const at = Mention.typing(value);
            if (at) { this.showMentionSuggest(at); return; }
            const skills = window.NymbotSkills ? window.NymbotSkills.suggest(value) : null;
            if (skills) { this.showSkillSuggest(skills); return; }
            const m = /^\?(\w*)$/.exec(value);
            if (!m) { this.hideSuggest(); return; }
            const rows = Commands.match(m[1]);
            if (!rows.length) { this.hideSuggest(); return; }
            this.suggestRows = rows;
            this.suggestAt = 0;
            const box = $('suggest');
            box.innerHTML = '';
            rows.forEach((entry, i) => {
                const b = el('button', 'suggest-row' + (i === 0 ? ' is-active' : ''));
                b.type = 'button';
                this.suggestOption(b, i);
                b.appendChild(el('span', 'suggest-name', '?' + entry.name));
                if (entry.args) b.appendChild(el('span', 'suggest-args', entry.args));
                b.appendChild(el('span', 'suggest-hint', entry.hint()));
                b.addEventListener('click', () => this.pickSuggest(i));
                box.appendChild(b);
            });
            box.hidden = false;
            box.scrollTop = 0;
            this.syncSuggestA11y();
        },

        suggestOption(b, i) {
            b.id = 'suggest-' + i;
            b.setAttribute('role', 'option');
            b.setAttribute('aria-selected', String(i === 0));
            b.tabIndex = -1;
        },

        syncSuggestA11y() {
            const input = $('input');
            const open = !$('suggest').hidden && this.suggestRows.length > 0;
            input.setAttribute('aria-autocomplete', 'list');
            input.setAttribute('aria-controls', 'suggest');
            input.setAttribute('aria-expanded', String(open));
            if (open) input.setAttribute('aria-activedescendant', 'suggest-' + this.suggestAt);
            else input.removeAttribute('aria-activedescendant');
        },

        showSkillSuggest(skills) {
            const S = window.NymbotSkills;
            if (!skills.length) { this.hideSuggest(); return; }
            this.suggestRows = skills.map(skill => ({ skill }));
            this.suggestAt = 0;
            const box = $('suggest');
            box.innerHTML = '';
            skills.forEach((skill, i) => {
                const b = el('button', 'suggest-row is-skill' + (i === 0 ? ' is-active' : ''));
                b.type = 'button';
                this.suggestOption(b, i);
                b.appendChild(el('span', 'suggest-name', '/' + S.slugOf(skill)));
                b.appendChild(el('span', 'suggest-hint', S.label(skill) + (S.describe(skill) ? ' · ' + S.describe(skill) : '')));
                b.addEventListener('click', () => this.pickSuggest(i));
                box.appendChild(b);
            });
            box.hidden = false;
            box.scrollTop = 0;
            this.syncSuggestA11y();
        },

        showMentionSuggest(at) {
            if (!this.models) {
                this.hideSuggest();
                this.loadMentionModels();
                return;
            }
            const models = Mention.suggest(at.query, this.models);
            if (!models.length) { this.hideSuggest(); return; }
            this.suggestRows = models.map(m => ({ mention: m, fresh: at.fresh }));
            this.suggestAt = 0;
            const box = $('suggest');
            box.innerHTML = '';
            models.forEach((m, i) => {
                const b = el('button', 'suggest-row is-mention' + (i === 0 ? ' is-active' : ''));
                b.type = 'button';
                this.suggestOption(b, i);
                const mark = Icons.brand(m.authorSlug, { size: 15 });
                mark.classList.add('suggest-mark');
                b.appendChild(mark);
                b.appendChild(el('span', 'suggest-name', '@' + m.key));
                b.appendChild(el('span', 'suggest-hint', m.label));
                b.addEventListener('click', () => this.pickSuggest(i));
                box.appendChild(b);
            });
            box.hidden = false;
            box.scrollTop = 0;
            this.syncSuggestA11y();
        },

        hideSuggest() {
            $('suggest').hidden = true;
            this.suggestRows = [];
            this.syncSuggestA11y();
        },

        moveSuggest(delta) {
            if (!this.suggestRows.length) return false;
            this.suggestAt = (this.suggestAt + delta + this.suggestRows.length) % this.suggestRows.length;
            const rows = $('suggest').querySelectorAll('.suggest-row');
            rows.forEach((r, i) => {
                r.classList.toggle('is-active', i === this.suggestAt);
                r.setAttribute('aria-selected', String(i === this.suggestAt));
            });
            this.syncSuggestA11y();
            const active = rows[this.suggestAt];
            if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
            return true;
        },

        pickSuggest(index) {
            const entry = this.suggestRows[index == null ? this.suggestAt : index];
            if (!entry) return false;
            const input = $('input');
            input.value = entry.skill
                ? '/' + window.NymbotSkills.slugOf(entry.skill) + ' '
                : entry.mention
                    ? Mention.completion(entry.mention, entry.fresh)
                    : '?' + entry.name + (entry.args ? ' ' : '');
            this.hideSuggest();
            this.autoGrow();
            this.updateHints();
            input.focus();
            return true;
        },

        updateHints() {
            const input = $('input');
            const text = input.value;
            const hint = $('costHint');
            let pickPro = false;
            $('costHintAct').hidden = true;
            if (this.conv && this.conv.support) {
                input.setAttribute('placeholder', t('Write to the Nymbot developer'));
                hint.textContent = t('Sent to the developer as an encrypted private message. Free.');
                const over = text.trim().length > SUPPORT_MAX;
                $('lenHint').textContent = over ? t('{n} of {max} characters', { n: num(text.trim().length), max: num(SUPPORT_MAX) }) : '';
                return;
            }
            const opts = { attachments: this.attachments, quote: this.quote };
            const media = this.mediaModel();
            input.setAttribute('placeholder', this.composerPlaceholder(media));
            const mention = this.mentionOf(text);
            const researchHint = Research.hint(this, text);
            if (researchHint) {
                hint.textContent = researchHint;
                pickPro = !this.chatModel().pro;
            } else if (mention && mention.model) {
                hint.textContent = t('{name} answers this one from your Pro balance · {price}', {
                    name: mention.model.label,
                    price: this.modelPrice(mention.model)
                });
            } else if (PicEdit.editing(text, this.attachments, media) && !PicEdit.instruction(text)) {
                hint.textContent = PicEdit.hint();
            } else if (media && text.trim() && !/^[?!@]/.test(text.trim())) {
                hint.textContent = t('{name} · {price}', {
                    name: this.mediaLabel(media),
                    price: this.modelPrice(this.mediaPriced(media))
                });
            } else if (Chat.repoNeedsPro(this.conv, this.settings)) {
                hint.textContent = t('Only a Pro model can read a repository, so this chat answers without it.');
                pickPro = true;
            } else if (this.settings.showTokenEstimate && text.trim() && !/^\?/.test(text.trim()) && !this.proTier() && this.onFreeAllowance()) {
                const left = this.freeLeft();
                hint.textContent = left != null ? t('Free reply · {n} left today', { n: num(left) }) : t('Free reply');
            } else if (this.settings.showTokenEstimate && text.trim() && !/^\?/.test(text.trim())) {
                if (!this.models && Date.now() - (this._pricingTriedAt || 0) > 60000) {
                    this._pricingTriedAt = Date.now();
                    this.loadMentionModels();
                }
                const est = Chat.estimateCredits(text, this.turnSettings(), this.withPick(this.conv, this.chatModel()), opts, this.models);
                hint.textContent = Chat.estimateLine(est, creditAmount);
            } else {
                hint.textContent = '';
            }
            $('costHintAct').hidden = !pickPro;
            this.contextChipSoon();
            const room = text.trim() ? Caps.roomLine(this.conv, this.models) : '';
            if (room) hint.textContent = hint.textContent ? hint.textContent + ' · ' + room : room;
            const len = $('lenHint');
            const parts = text.trim() ? Chat.partSurcharge(this.conv, text, opts) : 0;
            if (parts > 0) {
                len.textContent = t('Sent in {n} parts, +{extra} credits', { n: parts + 1, extra: num(parts) });
            } else {
                len.textContent = text.length > 600 ? t('{n} characters', { n: text.length }) : '';
            }
        },

        mediaName(url, mime) {
            const path = String(url || '').split(/[?#]/)[0];
            const tail = path.slice(path.lastIndexOf('/') + 1) || 'nymbot';
            if (/\.[a-z0-9]{2,5}$/i.test(tail)) return tail;
            const ext = ({
                'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif',
                'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm',
                'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
                'audio/ogg': 'ogg', 'audio/mp4': 'm4a'
            })[String(mime || '').split(';')[0].toLowerCase()];
            return ext ? tail + '.' + ext : tail;
        },

        async saveMedia(url) {
            if (!url) return;
            this.toast(t('Saving…'));
            try {
                const res = await fetch(MD.mediaSrc(url) || url);
                if (!res.ok) throw new Error('HTTP ' + res.status);
                const blob = await res.blob();
                Exporter.saveBlob(this.mediaName(url, blob.type), blob);
                this.toast(t('Saved.'));
            } catch (_) {
                window.open(url, '_blank', 'noopener');
                this.toast(t('Opened it in a new tab — save it from there.'));
            }
        },

        async addFiles(files) {
            if (this.conv && this.conv.support) {
                this.toast(t('Attachments cannot be sent to support.'));
                return;
            }
            const convId = this.conv && this.conv.id;
            const added = [];
            for (const file of files) {
                try {
                    const built = await Attach.fromFile(file);
                    if (built) added.push(built);
                } catch (e) {
                    this.toast(e.message || t('That file could not be attached.'));
                }
            }
            this.attachTo(convId, added);
            for (const a of added) this.uploadAttachment(a);
        },

        /// Uploaded first so the model receives the image rather than its filename.
        async uploadAttachment(attachment) {
            if (!attachment || (attachment.kind !== 'image' && attachment.kind !== 'video') || attachment.url) return;
            if (attachment.uploading) return attachment.uploading;
            attachment.error = null;
            attachment.uploading = Blossom.upload(attachment, { signer: this.uploadSigner() })
                .then(() => { attachment.error = null; }, (e) => {
                    attachment.error = (e && e.message) || t('Upload failed.');
                })
                .then(() => {
                    attachment.uploading = null;
                    if (this.attachments.includes(attachment)) this.renderAttachments();
                });
            this.renderAttachments();
            return attachment.uploading;
        },

        uploadSigner() {
            return Blossom.throwaway();
        },

        async settleAttachments(list) {
            await Promise.all(list.map(a => this.uploadAttachment(a)));
            return list.filter(a => (a.kind === 'image' || a.kind === 'video') && !a.url);
        },

        renderAttachments() {
            this.updateHints();
            const tray = $('attachTray');
            tray.innerHTML = '';
            if (window.NymbotDocs) window.NymbotDocs.renderTray(this.conv);
            if (!this.attachments.length) { tray.hidden = true; return; }
            for (const a of this.attachments) {
                const item = el('span', 'attach-item');
                if (a.kind === 'image') {
                    const img = document.createElement('img');
                    img.src = a.dataUrl;
                    img.alt = '';
                    item.appendChild(img);
                }
                // Lines say more about a pasted wall of text than bytes do.
                const measure = a.uploading
                    ? t('uploading…')
                    : (a.error
                        ? t('not uploaded')
                        : (a.label || (a.lines ? t('{n} lines', { n: a.lines }) : Attach.humanSize(a.size))));
                if (a.error) item.classList.add('is-error');
                if (a.uploading) item.classList.add('is-busy');
                const viewable = a.kind === 'text' && typeof a.text === 'string';
                const label = el(viewable ? 'button' : 'span', viewable ? 'attach-open' : null, `${a.name} · ${measure}`);
                if (viewable) {
                    label.type = 'button';
                    label.dataset.attachmentId = String(a.id || '');
                    label.setAttribute('aria-label', t('Open {name}', { name: a.name }));
                    label.addEventListener('click', () => this.openAttachment(a));
                }
                if (a.error) label.title = a.error;
                item.appendChild(label);
                const x = el('button', null, '×');
                x.type = 'button';
                x.setAttribute('aria-label', t('Remove'));
                x.addEventListener('click', () => {
                    this.attachments = this.attachments.filter(y => y.id !== a.id);
                    this.renderAttachments();
                });
                item.appendChild(x);
                tray.appendChild(item);
            }
            const blind = this.blindNote();
            if (blind) tray.appendChild(el('span', 'attach-note', blind));
            tray.hidden = false;
        },

        renderQuote() {
            const strip = $('replyStrip');
            if (!this.quote) { strip.hidden = true; return; }
            $('replyStripText').textContent = this.quote;
            strip.hidden = false;
        },

        // Balances

        async refreshBalance(announce) {
            if (this.conv && this.conv.anon) return this.refreshAnonBalance(announce);
            const { data } = await Api.balance({});
            if (!data || data.error) {
                if (announce) this.note(t('Could not reach Nymbot to check your balance.'));
                return;
            }
            this.balance = {
                standard: data.balanceCredits != null ? data.balanceCredits : (data.balance || 0),
                pro: data.proBalanceCredits != null ? data.proBalanceCredits : (data.proBalance || 0)
            };
            this._balanceAt = Date.now();
            this.anonBalance = { standard: null, pro: null };
            this.anonBalancePk = null;
            this.free = data.free || this.free || null;
            if (this.free) Free.observe(this.free.used);
            this.renderBalance();
            this.refreshToolbar();
            this.announceModel();
            if (!$('modalCredits').hidden) this.renderCreditBalances();
            if (announce) {
                this.note(t('Your balance: {standard} Standard, {pro} Pro.',
                    { standard: creditAmount(this.balance.standard), pro: creditAmount(this.balance.pro) }));
            }
        },

        async refreshAnonBalance(announce) {
            const conv = this.conv;
            const payer = conv && conv.anon ? Anon.forConv(conv) : null;
            if (!payer) return;
            const mine = await Api.balance({ signer: Anon.signer(payer) });
            const d = mine && mine.data;
            if (!d || d.error) {
                if (announce) this.note(t('Could not reach Nymbot to check your balance.'));
                return;
            }
            Anon.rememberData(payer.pk, d);
            if (this.conv !== conv) return;
            this.anonBalance = {
                standard: d.balanceCredits != null ? d.balanceCredits : (d.balance || 0),
                pro: d.proBalanceCredits != null ? d.proBalanceCredits : (d.proBalance || 0)
            };
            this.anonBalancePk = payer.pk;
            this._balanceAt = Date.now();
            this.renderBalance();
            this.refreshToolbar();
            this.announceModel();
            if (!$('modalCredits').hidden) this.renderCreditBalances();
            if (announce) {
                this.note(t('This chat\'s anonymous balance: {standard} Standard, {pro} Pro.',
                    { standard: creditAmount(this.anonBalance.standard), pro: creditAmount(this.anonBalance.pro) })
                    + ' ' + t('Your nym still holds {standard} Standard and {pro} Pro.',
                        { standard: creditAmount(this.balance.standard), pro: creditAmount(this.balance.pro) }));
            }
        },

        scheduleRestock() {
            clearTimeout(this._restockTimer);
            this._restockTimer = setTimeout(() => this.restockVouchers().catch(() => { }), 120000 + Math.floor(Math.random() * 480000));
        },

        async restockVouchers() {
            if (!this.settings.anonAutoTop || !(Anon.enabled() || Store.conversations().some((c) => c.anon))) return null;
            const busy = [...this.turns.values()].some((x) => { const c = Store.conversation(x.convId); return !!(c && c.anon); });
            if ((this.conv && this.conv.anon) || busy) {
                this.scheduleRestock();
                return null;
            }
            return Anon.restock();
        },

        async fundAnon(conv, text, opts) {
            if (!conv || !conv.anon || !Anon.forConv(conv)) return null;
            const est = Chat.estimateCredits(text, this.turnSettings(), conv, opts || {}, this.models);
            return this.fundAnonTier(conv, est.tier, est.high);
        },

        async fundAnonTier(conv, tier, need) {
            const payer = conv && conv.anon ? Anon.forConv(conv) : null;
            if (!payer) return null;
            const known = this.anonBalancePk === payer.pk ? this.anonBalance[tier === 'pro' ? 'pro' : 'standard'] : null;
            const moved = await Anon.fund(payer, tier, need, known).catch(() => null);
            if (!moved) return null;
            const parts = [];
            if (moved.standard) parts.push(t('{n} Standard', { n: moved.standard }));
            if (moved.pro) parts.push(t('{n} Pro', { n: moved.pro }));
            this.note(t('Moved {what} onto the throwaway key.', { what: parts.join(', ') }), conv.id);
            if (this.conv && this.conv.id === conv.id) await this.refreshAnonBalance().catch(() => { });
            return moved;
        },

        proTier() {
            const pick = this.chatModel();
            return !!pick.pro || this.mediaNeedsPro(pick.media);
        },

        creditBalance(pro, value, conv) {
            if (value == null) return;
            const tier = pro ? 'pro' : 'standard';
            const of = conv || this.conv;
            if (!(of && of.anon)) {
                this.balance[tier] = value;
                this.renderBalance();
                return;
            }
            const payer = Anon.forConv(of);
            const shown = this.conv && this.conv.anon ? Anon.forConv(this.conv) : null;
            if (payer) Anon.remember(payer.pk, tier, value);
            if (!shown || (payer && payer.pk !== shown.pk)) return;
            this.anonBalance[tier] = value;
            this.renderBalance();
        },

        spendingAnon() {
            return !!(this.conv && this.conv.anon);
        },

        renderBalance() {
            const pro = this.proTier();
            const anon = this.spendingAnon();
            const wallet = anon ? this.anonBalance : this.balance;
            const value = wallet[pro ? 'pro' : 'standard'];
            // With no balance, show the free replies left rather than a zero.
            const free = this.freeLeft();
            const onFree = !pro && free != null && (this.freeOnly() || (!anon && !this.balance.standard));
            const chip = $('chipBuy');
            chip.classList.toggle('is-anon', anon);
            const label = onFree
                ? t('Free replies left today: {n}.', { n: num(free) })
                : value == null
                    ? t('Credits')
                    : (pro
                        ? t('Pro credits: {n}. Tap to see or add credits.', { n: creditAmount(value) })
                        : t('Standard credits: {n}. Tap to see or add credits.', { n: creditAmount(value) }));
            chip.title = anon ? t('This chat spends the throwaway key') : label;
            chip.setAttribute('aria-label', label);
            $('chipBuyLabel').textContent = onFree
                ? t('{n} free', { n: num(free) })
                : (value == null ? t('Buy') : (pro ? t('{n} Pro', { n: creditAmount(value) }) : t('{n} Std', { n: creditAmount(value) })));
            const who = $('whoBalance');
            who.hidden = this.balance.standard == null;
            who.textContent = this.balance.standard == null ? ''
                : t('{standard} Standard · {pro} Pro',
                    { standard: creditAmount(this.balance.standard), pro: creditAmount(this.balance.pro) });
        },

        onFreeAllowance() {
            if (this.proTier() || this.spendingAnon()) return false;
            if (this.freeOnly()) return true;
            return this.freeLeft() != null && !this.balance.standard;
        },

        /// A paid balance is never gated by the device count.
        freeAllows() {
            if (this.proTier()) return true;
            if (this.balance.standard > 0) return true;
            if (!this.free || !this.free.limit) return true;
            return Free.allows(this.free.limit, this.balance.standard || 0);
        },

        offerUpgrade() {
            const when = this.free && this.free.resetsAt
                ? window.NymbotI18n.when(this.free.resetsAt, { hour: 'numeric', minute: '2-digit' })
                : null;
            // Whose allowance ran out matters.
            const offer = { offer: ['get-credits'] };
            if (this.free && this.free.netSpent) {
                this.note(when
                    ? t('This address has used today\'s free replies. A new key doesn\'t get another set, because they\'re counted per address too. They come back at {time}.', { time: when })
                    : t('This address has used today\'s free replies. A new key doesn\'t get another set, because they\'re counted per address too.'), null, offer);
                return;
            }
            this.note(when
                ? t('That\'s today\'s free replies used. They come back at {time}.', { time: when })
                : t('That\'s today\'s free replies used.'), null, offer);
        },

        freeOnly() {
            const b = this.balance;
            if (b.standard == null || b.pro == null) return false;
            if (b.standard > 0 || b.pro > 0) return false;
            const a = this.anonBalance || {};
            const held = Anon.lastKnown().total;
            return !(a.standard > 0 || a.pro > 0 || held.standard > 0 || held.pro > 0);
        },

        turnSettings() {
            return this.freeOnly() && this.settings.webSearch
                ? Object.assign({}, this.settings, { webSearch: false })
                : this.settings;
        },

        lockedAct(act, target) {
            if (!this.freeOnly()) return false;
            if (act === 'tier') return target.dataset.tier === 'pro';
            return FREE_LOCKED_ACTS.has(act);
        },

        offerCredits(opts) {
            this.openCredits({
                anon: !!(opts && opts.anon),
                reason: t('That needs credits. Free replies run one small model, without web search, tools or anonymous mode.')
            });
        },

        paidOnly(run, anon) {
            return () => (this.freeOnly() ? this.offerCredits({ anon }) : run());
        },

        /// The lower of the worker's count for this key and the device's; null off the free tier.
        freeLeft() {
            if (!this.free || !this.free.limit) return null;
            const here = Free.state(this.free.limit);
            return Math.min(this.free.left == null ? here.left : this.free.left, here.left);
        },

        renderIdentity() {
            const pk = Identity.pubkey || '';
            const who = $('whoNym');
            who.innerHTML = '';
            if (!pk) return;
            const me = Profile.for(pk);
            const img = $('whoAvatar');
            img.src = me.avatar;
            img.hidden = false;
            who.appendChild(document.createTextNode(this.nickname() || me.name));
            if (me.hasProfile && me.nip05) {
                const tick = el('span', 'who-nip05');
                tick.title = me.nip05;
                tick.appendChild(Icons.node('verified', { size: 11 }));
                who.appendChild(tick);
            }
        },

        // Toolbar

        refreshToolbar() {
            this.railFadeSoon();
            Caps.renderBadge(this);
            const conv = this.conv || {};
            const picked = this.chatModel(conv);
            const model = picked.pro;
            const media = picked.media;
            const pro = !!model || this.mediaNeedsPro(media);
            $('toolbar').classList.toggle('is-pro', pro);
            for (const b of document.querySelectorAll('#toolbar .tier-btn')) {
                b.classList.toggle('is-active', (b.dataset.tier === 'pro') === pro);
            }
            const shown = media || model || null;
            const modelChip = $('chipModel');
            modelChip.classList.toggle('is-active', !!shown);
            modelChip.querySelector('.chip-label').textContent = shown
                ? (shown === media ? this.mediaLabel(media) : shown.label)
                : t('Auto-routed');
            const pick = $('tierPick');
            pick.classList.toggle('is-active', !!shown);
            pick.querySelector('.tier-pick-tier').textContent = pro ? t('Pro') : t('Standard');
            const pickName = pick.querySelector('.tier-pick-model');
            pickName.hidden = !shown;
            pickName.textContent = shown ? modelChip.querySelector('.chip-label').textContent : '';
            const pickBrand = pick.querySelector('.brand-tile');
            if (pickBrand) pickBrand.remove();
            if (shown && shown.slug) pick.insertBefore(Icons.brand(shown.slug, { size: 15 }), pickName);
            if (!this._modelChipIcon) this._modelChipIcon = modelChip.firstElementChild.cloneNode(true);
            modelChip.replaceChild(
                shown && shown.slug
                    ? Icons.brand(shown.slug, { size: 15 })
                    : this._modelChipIcon.cloneNode(true),
                modelChip.firstElementChild);

            const repos = Chat.reposFor(conv);
            const gitChip = $('chipGit');
            gitChip.classList.toggle('is-active', repos.length > 0);
            gitChip.querySelector('.chip-label').textContent = repos.length === 0
                ? t('Git')
                : repos.length === 1
                    ? (repos[0].label || repos[0].repo)
                    : t('{n} repos', { n: repos.length });

            const archiveChip = $('chipArchive');
            if (archiveChip) {
                archiveChip.hidden = !(conv.archive && conv.archive.id);
                archiveChip.querySelector('.chip-label').textContent = conv.archive && conv.archive.name ? conv.archive.name : t('Project');
            }

            const persona = conv.personaId ? Store.persona(conv.personaId) : null;
            const personaChip = $('chipPersona');
            const hasSystem = !!(conv.systemPrompt || '').trim();
            personaChip.classList.toggle('is-active', !!persona || hasSystem);
            personaChip.querySelector('.chip-label').textContent = persona
                ? persona.name
                : hasSystem ? t('Custom') : t('Persona');
            const badge = $('chatPersona');
            badge.hidden = !persona;
            if (persona) {
                badge.innerHTML = '';
                badge.appendChild(Icons.node(persona.icon || 'robot', { size: 11 }));
                badge.appendChild(el('span', null, persona.name));
            }

            if (window.NymbotSkills) window.NymbotSkills.chip(this);

            const due = Store.schedules().filter(s => s.enabled).length;
            const schedChip = $('chipSchedules');
            schedChip.classList.toggle('is-active', due > 0);
            schedChip.querySelector('.chip-label').textContent = due
                ? t('{n} scheduled', { n: due })
                : t('Scheduled');

            const ghostChip = $('chipGhost');
            ghostChip.classList.toggle('is-active', !!conv.ephemeral);
            ghostChip.querySelector('.chip-label').textContent = t('Ghost');

            const bot = Chat.botFor(conv);
            const botChip = $('chipBot');
            botChip.classList.toggle('is-active', !!bot);
            named(botChip.querySelector('.chip-label'), bot ? bot.name : '', t('Bot'));

            const space = Chat.workspaceFor(conv);
            const spaceChip = $('chipWorkspace');
            spaceChip.classList.toggle('is-active', !!space);
            named(spaceChip.querySelector('.chip-label'), space ? space.name : '', t('Workspace'));

            const effortChip = $('chipEffort');
            const effort = Chat.effortOf(conv);
            // Only Pro replies outside repo tasks take effort; repo tasks already loop on their own budget.
            const canEffort = !!model && !media && !repos.length;
            effortChip.hidden = !canEffort;
            effortChip.classList.toggle('is-active', canEffort && effort !== 'normal');
            effortChip.querySelector('.chip-label').textContent = this.effortLabel(effort);

            const webChip = $('chipWeb');
            webChip.classList.toggle('is-active', !!this.settings.webSearch);
            this.refreshContextChip();
            const tray = $('attachTray');
            const noted = tray.querySelector('.attach-note');
            const blind = this.blindNote();
            if (noted && !blind) noted.remove();
            else if (noted) noted.textContent = blind;
            else if (blind && !tray.hidden) tray.appendChild(el('span', 'attach-note', blind));
            Research.refreshChip(this);
            Team.refreshChip(this);

            const anonChip = $('chipAnon');
            const anonOn = !!conv.anon;
            anonChip.classList.toggle('is-active', anonOn);
            anonChip.querySelector('.chip-label').textContent = t('Anon');

            const composer = $('input');
            if (composer) composer.setAttribute('placeholder', this.composerPlaceholder(media));

            this.paintChatMenu(conv);

            if (window.NymbotConnectors) window.NymbotConnectors.refreshChip(this);
            if (ServerRun) ServerRun.refreshChip(this);
            const locked = this.freeOnly();
            for (const id of FREE_LOCKED_CHIPS) {
                const chip = $(id);
                if (!chip) continue;
                chip.classList.toggle('is-locked', locked);
                if (locked) chip.classList.remove('is-active');
                chip.setAttribute('aria-disabled', locked ? 'true' : 'false');
            }
            for (const b of document.querySelectorAll('#toolbar .tier-btn[data-tier="pro"]')) {
                b.classList.toggle('is-locked', locked);
            }
            this.groupChips();
            this.renderContextBar(repos, persona, hasSystem);
            this.renderBalance();
            this.updateHints();
        },

        composerPlaceholder(media) {
            if (PicEdit.pinnedImage(media) && PicEdit.hasPicture(this.attachments)) return PicEdit.hint();
            return media
                ? (media.kind === 'video'
                    ? t('Describe the video to make')
                    : (media.kind === 'speech'
                        ? t('Type what to read aloud')
                        : t('Describe the picture to make')))
                : (window.matchMedia && window.matchMedia('(max-width: 520px)').matches
                    ? t('Ask Nymbot anything')
                    : t('Ask something, or type ? for commands'));
        },

        mentionOf(text) {
            if (!Mention.parse(text)) return null;
            if (!this.models) {
                this.loadMentionModels();
                return null;
            }
            return Mention.apply(text, this.models);
        },

        loadMentionModels() {
            if (this.models || this._mentionLoading) return this._mentionLoading || null;
            this._mentionLoading = Api.models().then((data) => {
                if (data && data.models && !this.models) this.models = data;
                this._mentionLoading = null;
                this.fillMakerMarks();
                this.updateSuggest();
                this.updateHints();
                return this.models;
            }).catch(() => { this._mentionLoading = null; return null; });
            return this._mentionLoading;
        },

        effortLabel(name) {
            switch (name) {
                case 'careful': return t('Careful');
                case 'deep': return t('Deep');
                default: return t('Effort');
            }
        },

        /// Each step adds a model call the balance pays for.
        contextNow() {
            if (!this.conv || this.conv.support || !this.models) return null;
            const input = $('input');
            return Chat.contextUse(input ? input.value : '', this.turnSettings(), this.withPick(this.conv, this.chatModel()),
                { attachments: this.attachments, quote: this.quote }, this.models);
        },

        refreshContextChip() {
            const chip = $('chipContext');
            if (!chip) return;
            let use = null;
            try { use = this.contextNow(); } catch (_) { use = null; }
            chip.hidden = !use;
            if (!use) return;
            const live = this.liveContext(use);
            const percent = live ? live.percent : use.percent;
            chip.querySelector('.context-meter-label').textContent = t('Context') + ' ' + num(percent) + '%';
            chip.classList.toggle('is-active', use.size !== 'standard' || !!use.summary);
            chip.classList.toggle('is-live', !!live);
            chip.classList.toggle('is-full', percent >= CONTEXT_FULL);
            chip.classList.toggle('is-over', percent >= 90);
            chip.title = live
                ? t('While this job runs, the model is reading about {n} tokens: the chat plus the files and tool results it has gathered.', { n: num(live.tokens) })
                : t('What this chat sends to the model, and how much of it');
            const fill = $('contextMeterFill');
            if (fill) fill.style.width = percent + '%';
        },

        contextChipSoon() {
            clearTimeout(this._ctxChip);
            this._ctxChip = setTimeout(() => this.refreshContextChip(), 300);
        },

        openContext() {
            if (!this.conv || this.conv.support) return;
            if (!this.renderContext()) return;
            this.openModal('modalContext');
        },

        renderContext() {
            let use = null;
            try { use = this.contextNow(); } catch (_) { use = null; }
            if (!use) return false;
            const bar = $('ctxBar');
            const legend = $('ctxLegend');
            bar.textContent = '';
            legend.textContent = '';
            const names = {
                system: t("Nymbot's instructions"), standing: t('Your instructions and memory'),
                summary: t('Summary of earlier messages'), messages: t('Messages'), files: t('Files'),
                message: t('This message'), extras: t('Pictures, links and search')
            };
            for (const key of Object.keys(names)) {
                const n = use.parts[key] || 0;
                if (!n) continue;
                const seg = el('span', 'ctx-seg ctx-seg-' + key);
                seg.style.setProperty('flex-grow', String(n));
                bar.appendChild(seg);
                const row = el('li', 'ctx-row');
                row.appendChild(el('span', 'ctx-dot ctx-seg-' + key));
                row.appendChild(el('span', 'ctx-name', names[key]));
                row.appendChild(el('span', 'ctx-n', num(n)));
                legend.appendChild(row);
            }
            const free = el('span', 'ctx-seg ctx-seg-free');
            free.style.setProperty('flex-grow', String(Math.max(0, use.limit - use.used)));
            bar.appendChild(free);
            const total = t('{used} of {limit} tokens ({percent}%)', { used: num(use.used), limit: num(use.limit), percent: num(use.percent) });
            bar.setAttribute('aria-label', total);
            const live = this.liveContext(use);
            $('ctxTotal').textContent = live
                ? t('This job is reading about {used} of {limit} tokens ({percent}%) right now. The parts below are what your next message sends: {total}', { used: num(live.tokens), limit: num(live.limit), percent: num(live.percent), total })
                : total;
            const outside = $('ctxOutside');
            outside.hidden = !use.outside;
            outside.textContent = use.outside === 1
                ? t('1 earlier message is outside what Nymbot reads.')
                : t('{n} earlier messages are outside what Nymbot reads.', { n: num(use.outside) });

            const sizeBlock = $('ctxSizeBlock');
            const sizes = $('ctxSizes');
            sizeBlock.hidden = !use.sizes;
            sizes.textContent = '';
            if (use.sizes) {
                const labels = { short: t('Short'), standard: t('Standard'), long: t('Long') };
                for (const name of Chat.CONTEXT_SIZES) {
                    const spec = use.sizes[name];
                    const btn = el('button', 'ctx-size' + (use.size === name ? ' is-active' : ''));
                    btn.type = 'button';
                    btn.dataset.act = 'context-size';
                    btn.dataset.size = name;
                    btn.setAttribute('role', 'radio');
                    btn.setAttribute('aria-checked', use.size === name ? 'true' : 'false');
                    btn.appendChild(el('span', 'ctx-size-name', labels[name]));
                    btn.appendChild(el('span', 'ctx-size-hint', t('Up to {n} messages, about {k} tokens.', {
                        n: num(spec.turns), k: Math.max(1, Math.round(spec.chars / use.perToken / 1000)) + 'K'
                    })));
                    sizes.appendChild(btn);
                }
            }

            const compactBlock = $('ctxCompactBlock');
            compactBlock.hidden = !use.compact;
            if (use.compact) {
                const busy = this._compacting === this.conv.id;
                const live = this.turnsIn(this.conv.id).length > 0;
                const btn = $('ctxCompact');
                btn.textContent = busy ? t('Compacting…') : t('Compact now');
                btn.disabled = busy || live || !use.compact.ready;
                $('ctxCompactHint').textContent = use.compact.ready || busy
                    ? t('Summarizes the older messages so replies cost less. The messages stay on screen.')
                    : t('There is not enough to compact yet.');
            }

            const summary = $('ctxSummary');
            summary.hidden = !use.summary;
            $('ctxSummaryText').textContent = use.summary ? use.summary.text : '';
            return true;
        },

        contextShown() {
            const modal = $('modalContext');
            return !!modal && !modal.hidden;
        },

        setContextSize(size) {
            if (!this.conv || Chat.CONTEXT_SIZES.indexOf(size) === -1) return;
            this.conv = this.patchCurrent({ contextSize: size === 'standard' ? null : size });
            this.refreshContextChip();
            this.updateHints();
            if (this.contextShown()) this.renderContext();
        },

        async compactNow() {
            const conv = this.conv;
            if (!conv || conv.support || this._compacting) return;
            if (this.freeOnly()) {
                this.toast(t('Compacting needs credits.'));
                return;
            }
            if (this.turnsIn(conv.id).length) return;
            const here = () => !!this.conv && this.conv.id === conv.id;
            this._compacting = conv.id;
            if (this.contextShown()) this.renderContext();
            let res;
            try {
                res = await Chat.compact(this.withPick(conv, this.chatModel()), this.turnSettings());
            } catch (_) {
                res = { ok: false, error: t('Compacting did not finish. Try again.') };
            }
            this._compacting = null;
            const list = Store.messages(conv.id);
            let last = null;
            for (let i = list.length - 1; i >= 0 && !last; i--) {
                if (list[i] && list[i].role === 'bot' && !list[i].pending) last = list[i];
            }
            if (res.ok && last) {
                Store.patchMessage(conv.id, last.id, { chanSummary: res.summary });
                this.note(t('Earlier messages were summarized here. Nymbot reads the summary and the messages after it.'), conv.id);
                this.toast(t('Earlier messages summarized.'));
                this.refreshBalance().catch(() => { });
            } else {
                this.toast(res.ok ? t('Compacting did not finish. Try again.') : res.error);
            }
            if (here()) {
                this.refreshContextChip();
                this.updateHints();
                if (this.contextShown()) this.renderContext();
            }
        },

        cycleEffort(to) {
            const order = ['normal', 'careful', 'deep'];
            const at = order.indexOf(Chat.effortOf(this.conv));
            const next = to && order.indexOf(to) !== -1
                ? to
                : order[(at + 1) % order.length];
            this.conv = this.patchCurrent({ effort: next });
            this.refreshToolbar();
            this.toast(next === 'normal'
                ? t('Normal effort: one pass.')
                : next === 'careful'
                    ? t('Careful: it plans before it answers. Two passes, so about twice the credits.')
                    : t('Deep: it plans, answers, then checks its answer. Three passes, so about three times the credits.'));
        },

        openChipMenu() {
            const rail = $('toolbarRail');
            const list = $('chipMenuList');
            if (!rail || !list) return;
            const head = $('modalChipMenu') && $('modalChipMenu').querySelector('h2');
            if (head) head.textContent = t('This chat');
            const chips = [...rail.querySelectorAll('.chip')].filter(c => !c.hidden);
            const on = chips.filter(c => c.classList.contains('is-active'));
            const off = chips.filter(c => !c.classList.contains('is-active'));
            list.innerHTML = '';

            const section = (title, group) => {
                if (!group.length) return;
                list.appendChild(el('div', 'chip-menu-head', title));
                for (const chip of group) {
                    const row = el('button', 'chip-menu-item'
                        + (chip.classList.contains('is-active') ? ' is-active' : ''));
                    row.type = 'button';
                    const icon = chip.querySelector('svg, img');
                    if (icon) row.appendChild(icon.cloneNode(true));
                    row.appendChild(el('span', 'chip-menu-label',
                        chip.querySelector('.chip-label').textContent));
                    if (chip.classList.contains('is-active')) {
                        const tick = Icons.node('check', { size: 14 });
                        tick.classList.add('chip-menu-on');
                        row.appendChild(tick);
                    }
                    row.addEventListener('click', () => {
                        this.closeModals();
                        chip.click();
                    });
                    list.appendChild(row);
                }
            };

            section(t('On for this chat'), on);
            section(on.length ? t('Also available') : t('Settings'), off);
            this.openModal('modalChipMenu');
        },

        toggleLibrary() {
            const links = $('sidebarLinks');
            const head = $('libraryToggle');
            if (!links || !head) return;
            const open = links.hidden;
            links.hidden = !open;
            head.setAttribute('aria-expanded', open ? 'true' : 'false');
            Store.write('libraryOpen', open);
        },

        restoreLibrary() {
            const links = $('sidebarLinks');
            const head = $('libraryToggle');
            if (!links || !head) return;
            const open = Store.read('libraryOpen', false) === true;
            links.hidden = !open;
            head.setAttribute('aria-expanded', open ? 'true' : 'false');
        },

        sidebarDocked() {
            return !(window.matchMedia && window.matchMedia('(max-width: 720px)').matches);
        },

        restoreSidebar() {
            const side = $('sidebar');
            if (!side) return;
            side.classList.toggle('is-collapsed', Store.read('sidebarCollapsed', false) === true);
            this.refreshSidebarToggle();
            if (window.matchMedia && !this._sidebarWatch) {
                this._sidebarWatch = window.matchMedia('(max-width: 720px)');
                const again = () => this.refreshSidebarToggle();
                if (this._sidebarWatch.addEventListener) this._sidebarWatch.addEventListener('change', again);
                else if (this._sidebarWatch.addListener) this._sidebarWatch.addListener(again);
            }
        },

        refreshSidebarToggle() {
            const button = $('sidebarToggle');
            const side = $('sidebar');
            if (!button || !side) return;
            if (!this.sidebarDocked()) {
                button.setAttribute('aria-label', t('Chats'));
                button.removeAttribute('title');
                button.removeAttribute('aria-expanded');
                return;
            }
            const shown = !side.classList.contains('is-collapsed');
            const label = shown ? t('Hide sidebar') : t('Show sidebar');
            button.setAttribute('aria-label', label);
            button.title = label;
            button.setAttribute('aria-expanded', shown ? 'true' : 'false');
        },

        railFade() {
            const rail = $('toolbarRail');
            if (!rail) return;
            const max = rail.scrollWidth - rail.clientWidth;
            const at = Math.abs(rail.scrollLeft);
            rail.classList.toggle('more-start', max > 1 && at > 1);
            rail.classList.toggle('more-end', max > 1 && at < max - 1);
        },

        railFadeSoon() {
            if (this._railFadeQueued) return;
            this._railFadeQueued = true;
            const run = () => { this._railFadeQueued = false; this.railFade(); };
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
            else setTimeout(run, 0);
        },

        groupChips() {
            const rail = $('toolbarRail');
            if (!rail) return;
            const split = $('toolbarSplit');
            if (!this._chipOrder) {
                this._chipOrder = [...rail.querySelectorAll('.chip')].map(c => c.id);
            }
            const chips = this._chipOrder.map(id => $(id)).filter(Boolean);
            const on = chips.filter(c => c.classList.contains('is-active'));
            const off = chips.filter(c => !c.classList.contains('is-active'));
            split.hidden = !on.length
                || !on.some(c => !c.hidden)
                || !off.some(c => !c.hidden);
            const count = $('chipMenuCount');
            if (count) {
                const live = on.filter(c => !c.hidden).length;
                count.hidden = live === 0;
                count.textContent = live ? String(live) : '';
            }
            const order = [...on, split, ...off];
            if (order.every((node, i) => rail.children[i] === node)) return;
            // Moving nodes resets the rail's scroll, so restore it.
            const left = rail.scrollLeft;
            for (const node of order) rail.appendChild(node);
            rail.scrollLeft = left;
        },

        repoName(r) {
            return (r.label || r.repo) + (r.branch ? '@' + r.branch : '');
        },

        renderRepoPill(repos) {
            const pill = $('repoPill');
            if (!pill) return;
            this._pillRepos = repos;
            pill.textContent = '';
            if (!repos.length) {
                pill.hidden = true;
                return;
            }
            pill.hidden = false;
            pill.appendChild(Icons.node('branch', { size: 11 }));
            const label = repos.length === 1 ? this.repoName(repos[0]) : t('{n} repos', { n: num(repos.length) });
            pill.appendChild(el('span', 'repo-pill-label', label));
            if (repos.some(r => r.allowWrites)) {
                const w = el('span', 'chip-writes');
                w.appendChild(Icons.node('pencil', { size: 10 }));
                pill.appendChild(w);
            }
            pill.title = repos.length === 1 ? repos[0].repo : t('{n} repositories in this chat', { n: num(repos.length) });
        },

        openRepoPill() {
            const repos = this._pillRepos || [];
            const list = $('chipMenuList');
            const modal = $('modalChipMenu');
            if (!list || !modal || !repos.length) return;
            modal.querySelector('h2').textContent = t('Repositories in this chat');
            list.innerHTML = '';
            for (const r of repos) {
                const own = (this.conv.repoIds || []).includes(r.id);
                const row = el('div', 'repo-pill-row');
                row.dataset.repo = r.id;
                row.appendChild(Icons.node(r.allowWrites ? 'pencil' : 'branch', { size: 14 }));
                const text = el('span', 'chip-menu-label');
                text.appendChild(el('span', 'repo-pill-name', this.repoName(r)));
                text.appendChild(el('span', 'repo-pill-sub', !own ? t('From the workspace') : (r.allowWrites ? t('Nymbot can write here') : t('Read only'))));
                row.appendChild(text);
                if (own) {
                    const x = el('button', 'icon-btn repo-pill-remove');
                    x.type = 'button';
                    x.setAttribute('aria-label', t('Remove {repo} from this chat', { repo: r.repo }));
                    x.appendChild(Icons.node('close', { size: 14 }));
                    x.addEventListener('click', () => {
                        this.closeModals();
                        this.conv = this.patchCurrent({ repoIds: (this.conv.repoIds || []).filter(id => id !== r.id) });
                        this.refreshToolbar();
                    });
                    row.appendChild(x);
                }
                list.appendChild(row);
            }
            const settings = el('button', 'chip-menu-item');
            settings.type = 'button';
            settings.appendChild(el('span', 'chip-menu-label', t('Repository settings')));
            settings.addEventListener('click', () => {
                this.closeModals();
                this.openRepos();
            });
            list.appendChild(settings);
            this.openModal('modalChipMenu');
        },

        renderContextBar(repos, persona, hasSystem) {
            const bar = $('contextBar');
            bar.innerHTML = '';
            const chips = [];
            this.renderRepoPill(repos);
            if (hasSystem && persona) {
                const chip = el('button', 'context-chip');
                chip.type = 'button';
                chip.textContent = t('Custom instructions');
                chip.addEventListener('click', () => this.openSystem());
                chips.push(chip);
            }
            for (const c of chips) bar.appendChild(c);
            bar.hidden = chips.length === 0;
        },

        setModel(model) {
            this.pinChatModel({ proModel: model || null, mediaModel: null });
            this.saveSettings({ proModel: model || null, mediaModel: null, tier: model ? 'pro' : 'standard' });
            this.refreshToolbar();
            this.announceModel();
        },

        pinChatModel(patch) {
            this._modelShown = null;
            if (!this.conv || !this.conv.id) return;
            this.conv = this.patchCurrent(Object.assign({ modelPin: true }, patch)) || this.conv;
            this.renderList();
        },

        mediaModel(conv) {
            return this.chatModel(conv).media;
        },

        catalogKeys() {
            const cat = this.models;
            if (!cat || !Array.isArray(cat.models)) return null;
            const rows = cat.models.filter(m => m && m.key);
            return {
                chat: rows.filter(m => !m.command && (!m.kind || m.kind === 'chat')).map(m => m.key),
                media: rows.filter(m => !!m.command).map(m => m.key),
                aliases: cat.aliases || {}
            };
        },

        catalogRow(key) {
            const cat = this.models;
            if (!cat || !Array.isArray(cat.models) || !key) return null;
            const to = (cat.aliases || {})[key];
            return cat.models.find(m => m && m.key === key) || (to ? cat.models.find(m => m && m.key === to) : null) || null;
        },

        lastReplyModel(convId) {
            if (!convId) return null;
            const list = Store.messages(convId);
            for (let i = list.length - 1; i >= 0; i--) {
                const m = list[i];
                if (m && m.role === 'bot') return m.modelKey ? { key: m.modelKey } : null;
            }
            return null;
        },

        proUsable(conv) {
            const own = this.balance || {};
            const anon = conv && conv.anon && this.anonBalance && this.anonBalance.pro > 0;
            return !(own.pro != null && !(own.pro > 0)) || !!anon;
        },

        chatModel(conv) {
            const c = conv || this.conv || {};
            if (c.frozenModel) return { pro: c.proModel || null, media: c.mediaModel || null, source: 'chat', fallback: null };
            const s = this.settings || {};
            const key = (m) => (m && m.key) || null;
            const r = window.NymbotChatModel.resolve({
                chat: { pin: !!c.modelPin, pro: key(c.proModel), media: key(c.mediaModel) },
                reply: this.lastReplyModel(c.id),
                global: { pro: key(s.proModel), media: key(s.mediaModel) },
                catalog: this.catalogKeys(),
                proOk: this.proUsable(c)
            });
            let pro = null;
            let media = null;
            if (r.source === 'chat') {
                pro = r.pro ? c.proModel : null;
                media = r.media ? c.mediaModel : null;
            } else if (r.source === 'global') {
                pro = r.pro ? s.proModel : null;
                media = r.media ? s.mediaModel : null;
            } else if (r.source === 'reply') {
                const row = this.catalogRow(r.pro || r.media);
                const maker = row ? this.makerOf(row) : null;
                const slug = maker ? maker.slug : null;
                if (row && r.pro) pro = { key: r.pro, label: row.label, credits: row.credits, max: row.max, slug };
                if (row && r.media) media = this.mediaFor(row, slug);
            }
            return { pro, media, source: r.source, fallback: r.fallback };
        },

        withPick(conv, pick) {
            return Object.assign({}, conv, { proModel: pick.pro || null, mediaModel: pick.media || null, modelPin: true, frozenModel: true });
        },

        async repoNotice(conv, text, opts) {
            if (window.__nymbotTourSkip || Store.read('repo_notice', false) || !Chat.reposFor(conv).length) return true;
            let est = null;
            try { est = Caps.estimate(this, text, conv, opts); } catch (_) { est = null; }
            if (!est || est.tier !== 'pro' || this.mediaModel(conv)) return true;
            const pick = conv.proModel || this.settings.proModel;
            const fmt = (v) => creditAmount(v >= 10 ? Math.ceil(v) : Math.ceil(v * 100) / 100);
            const low = Number(est.low) || 0;
            const high = Math.max(low, Number(est.high) || 0);
            const body = [
                t('Work on a repository costs more than a chat message. Nymbot searches and reads files, makes changes and checks them, and every step is another call to the model you picked. The cost goes up with the model\'s price, the number of repositories and how large they are.')
            ];
            if (!est.unpriced && high > 0) {
                body.push(t('With {model}, a task here usually costs {low}–{high} Pro credits. A long task can cost more.', {
                    model: (pick && (pick.label || pick.key)) || t('this model'), low: fmt(low), high: fmt(high)
                }));
            }
            body.push(t('Models make mistakes. The one you picked can misread code, miss something or break what worked, so read the changes before you merge them.'));
            body.push(t('You can stop a task at any time, and set a spending cap for each chat.'));
            const go = await this.ask({
                title: t('Before Nymbot works on your repository'),
                body: body.join('\n\n'),
                confirm: t('Start'),
                cancel: t('Not now')
            });
            if (go) Store.write('repo_notice', true);
            return !!go;
        },

        approvalCost(conv, m, extra) {
            if (!conv) return null;
            let est = null;
            try {
                const pick = m && m.pick ? m.pick : this.chatModel(conv);
                est = Chat.estimateCredits(t('Continue.'), this.turnSettings(), this.withPick(conv, pick), { done: m && m.jobCalls > 0 ? m.jobCalls : 0 }, this.models);
            } catch (_) {
                est = null;
            }
            if (!est || est.unpriced) return null;
            const add = Number(extra) > 0 ? Number(extra) : 0;
            const pro = est.tier === 'pro';
            const low = Number(est.low) || 0;
            const top = Math.max(low, (Number(est.max != null && !est.whole ? est.max : est.high) || 0) + add);
            const fmt = (v) => creditAmount(v >= 1 ? Math.ceil(v * 100) / 100 : v);
            const box = el('div', 'pending-tool-cost');
            const range = fmt(low) === fmt(top)
                ? (pro ? t('Estimated cost: about {n} Pro credits', { n: fmt(low) }) : t('Estimated cost: about {n} Standard credits', { n: fmt(low) }))
                : (pro ? t('Estimated cost: {low}–{max} Pro credits', { low: fmt(low), max: fmt(top) }) : t('Estimated cost: {low}–{max} Standard credits', { low: fmt(low), max: fmt(top) }));
            box.appendChild(el('span', 'pending-tool-cost-range', range));
            const wallet = conv.anon ? this.anonBalance : this.balance;
            const have = wallet ? wallet[pro ? 'pro' : 'standard'] : null;
            if (have != null) {
                box.appendChild(el('span', 'pending-tool-cost-have', pro
                    ? t('You have {n} Pro credits', { n: creditAmount(have) })
                    : t('You have {n} Standard credits', { n: creditAmount(have) })));
                if (have < low) {
                    box.classList.add('is-short');
                    box.appendChild(el('span', 'pending-tool-cost-warn', t('Not enough credits to carry on. Top up before you approve.')));
                } else if (have < top) {
                    box.classList.add('is-tight');
                    box.appendChild(el('span', 'pending-tool-cost-warn', t('Your balance may run out before this finishes.')));
                }
                if (have < top && !conv.anon) {
                    const buy = el('button', 'btn btn-small btn-ghost', pro ? t('Add Pro credits') : t('Add Standard credits'));
                    buy.type = 'button';
                    buy.dataset.role = 'buy';
                    buy.addEventListener('click', () => this.openCredits({ tier: pro ? 'pro' : 'standard' }));
                    box.appendChild(buy);
                }
            }
            if (pro) box.appendChild(el('span', 'pending-tool-cost-budget', this.continueLine()));
            return box;
        },

        async runPick(conv, m) {
            if (m && m.pick) return m.pick;
            return this.sendPick(conv);
        },

        async sendPick(conv) {
            let pick = this.chatModel(conv);
            if (!this.models && (pick.pro || pick.media)) {
                await this.loadMentionModels();
                pick = this.chatModel(conv);
            }
            if (pick.fallback && pick.fallback.reason === 'credits') {
                await this.refreshBalance().catch(() => { });
                pick = this.chatModel(conv);
            }
            if (pick.fallback) this.announceModel(true);
            const owned = pick.source === 'reply' || (pick.source === 'global' && !pick.fallback && !this.lastReplyModel(conv.id));
            if (owned && conv.id && !conv.modelPin) {
                const saved = Store.updateConversation(conv.id, { proModel: pick.pro, mediaModel: pick.media, modelPin: true });
                if (saved && this.conv && this.conv.id === conv.id) this.conv = saved;
            }
            return pick;
        },

        modelName(model, media) {
            if (media) return this.mediaLabel(media);
            return model ? model.label || model.key : t('Standard');
        },

        announceModel(sending) {
            const conv = this.conv;
            if (!conv || conv.support) return;
            const pick = this.chatModel(conv);
            const name = this.modelName(pick.pro, pick.media);
            const was = this._modelShown;
            this._modelShown = { id: conv.id, name };
            if (pick.fallback) {
                const stale = Date.now() - (this._balanceAt || 0) > 3000;
                if (pick.fallback.reason === 'credits' && stale && !sending) {
                    if (!this._balanceAsk) {
                        this._balanceAsk = this.refreshBalance().catch(() => { }).then(() => { this._balanceAsk = null; });
                    }
                    return;
                }
                const lostPick = pick.fallback.media
                    ? (conv.mediaModel && conv.mediaModel.key === pick.fallback.media ? conv.mediaModel : (this.settings.mediaModel || { label: pick.fallback.media }))
                    : null;
                const lostPro = conv.proModel && conv.proModel.key === pick.fallback.pro ? conv.proModel : (this.settings.proModel || { key: pick.fallback.pro });
                const lost = lostPick ? (lostPick.label || lostPick.key) : this.modelName(lostPro, null);
                const mark = [conv.id, lost, pick.fallback.reason, name].join('|');
                if (this._fallbackNoted === mark) return;
                this._fallbackNoted = mark;
                if (pick.fallback.reason === 'credits') this.noProCredits(lost);
                else this.toast(t('{model} is not available · using {fallback}', { model: lost, fallback: name }));
                return;
            }
            if (was && was.name !== name) this.toast(t('{model} · this chat\'s model', { model: name }));
        },

        mediaFor(m, slug, res) {
            const pick = this.resolutionFor(m, res);
            const credits = pick && pick.entry.credits != null ? pick.entry.credits : m.credits;
            const media = {
                key: m.key, label: m.label, kind: m.kind || 'image',
                credits, max: pick ? credits : m.max,
                command: this.generatorCommand(m.command),
                slug: m.authorSlug || slug || null
            };
            if (pick) {
                media.resolution = pick.top.res;
                if (!pick.isDefault) {
                    media.res = pick.entry.res;
                    media.command += ' --res ' + media.res;
                }
            }
            if (this.mediaNeedsPro(media)) media.proKey = this.cheapestChatKey();
            return media;
        },

        videoResolutions(m) {
            if (!m || (m.kind || 'chat') !== 'video' || !Array.isArray(m.resolutions)) return [];
            return m.resolutions.filter(r => r && r.res);
        },

        resolutionFor(m, res) {
            const list = this.videoResolutions(m);
            if (!list.length) return null;
            const top = list.find(r => r.res === m.resolution) || list[list.length - 1];
            const want = String(res || '').toLowerCase();
            const hit = want ? list.find(r => String(r.res).toLowerCase() === want) : null;
            return { entry: hit || top, top, isDefault: !hit || hit === top };
        },

        pinnedResolution(media) {
            if (!media || media.kind !== 'video') return null;
            const row = this.models && this.models.models
                ? this.models.models.find(m => m.key === media.key)
                : null;
            const pick = row ? this.resolutionFor(row, media.res) : null;
            if (pick) {
                return {
                    res: pick.entry.res,
                    credits: pick.entry.credits != null ? pick.entry.credits : media.credits,
                    isDefault: pick.isDefault
                };
            }
            if (media.res) return { res: media.res, credits: media.credits, isDefault: false };
            return media.resolution ? { res: media.resolution, credits: media.credits, isDefault: true } : null;
        },

        mediaPriced(media) {
            const pick = this.pinnedResolution(media);
            if (!pick) return media;
            const base = String(media.command || '').replace(/\s+--res(?:olution)?(?:=|\s+)\S+/gi, '');
            const priced = Object.assign({}, media, {
                credits: pick.credits,
                max: pick.credits,
                command: pick.isDefault ? base : base + ' --res ' + pick.res
            });
            if (pick.isDefault) delete priced.res;
            else priced.res = pick.res;
            return priced;
        },

        mediaLabel(media) {
            const pick = this.pinnedResolution(media);
            return pick ? t('{name} · {res}', { name: media.label, res: pick.res }) : media.label;
        },

        mediaNeedsPro(media) {
            return !!(media && (media.kind === 'image' || media.kind === 'video' || media.kind === 'speech'));
        },

        generatorCommand(command) {
            const raw = String(command || '').trim();
            if (/(?:^|\s)(?:--model|-m)[\s=]/.test(raw)) return raw;
            return raw.replace(/^(\?\w+)\s+(\S+)$/, '$1 --model $2');
        },

        clearMediaModel() {
            if (!this.mediaModel()) return;
            this.setMediaModel(null);
        },

        dropProMedia() {
            if (!this.mediaNeedsPro(this.mediaModel())) return;
            this.clearMediaModel();
        },

        cheapestChatKey() {
            if (!this.models || !this.models.models) return null;
            const byKey = new Map(this.models.models.map(m => [m.key, m]));
            let best = null;
            for (const group of this.models.groups || []) {
                for (const key of group.keys) {
                    const m = byKey.get(key);
                    if (!m || (m.kind && m.kind !== 'chat') || m.command) continue;
                    const cost = [m.credits || 0, m.max || m.credits || 0];
                    if (!best || cost[0] < best.cost[0]
                        || (cost[0] === best.cost[0] && cost[1] < best.cost[1])) {
                        best = { cost, key: m.key };
                    }
                }
            }
            return best && best.key;
        },

        setMediaModel(model) {
            const now = this.chatModel();
            this.pinChatModel({ proModel: now.pro || null, mediaModel: model || null });
            this.saveSettings({ mediaModel: model || null });
            this.refreshToolbar();
            this.announceModel();
        },

        withMediaModel(text, conv) {
            const media = this.mediaPriced(this.mediaModel(conv));
            let command = media && media.command;
            if (!command) return text;
            const verb = (/^\?(\w+)/.exec(command) || [])[1] || '';
            const head = /^\?(\w+)\s*([\s\S]*)$/.exec(text);
            if (!head) return /^!/.test(text) ? text : command + ' ' + text;
            const rest = head[2].trim();
            if (head[1].toLowerCase() !== verb.toLowerCase()) return text;
            if (!rest || /^models?$/i.test(rest)) return text;
            if (/(?:^|\s)(?:--model|-m)[\s=]/.test(rest)) return text;
            if (/(?:^|\s)--res(?:olution)?(?:[\s=]|$)/i.test(rest)) {
                command = command.replace(/\s+--res(?:olution)?(?:=|\s+)\S+/gi, '');
            }
            return command + ' ' + rest;
        },

        // Models

        async openModels(filter, pick) {
            const picking = pick && typeof pick.pick === 'function' ? pick : null;
            this.openModal('modalModels', { over: !!(picking && picking.over), from: picking ? picking.from : null });
            this.modelPick = picking;
            const own = picking && picking.catalog ? picking.catalog : null;
            $('modelFilters').hidden = !!own;
            $('modelTools').hidden = !!own;
            $('modelsHint').hidden = !!own;
            $('modelsTitle').textContent = this.modelPick ? this.modelPick.title : t('Nymbot Pro model');
            $('modelOff').hidden = !!this.modelPick && !this.modelPick.none;
            $('modalModels').classList.toggle('is-tiered', !this.modelPick);
            const standard = !this.modelPick && !this.chatModel().pro && !this.mediaNeedsPro(this.chatModel().media);
            $('modelStandard').classList.toggle('is-current', standard);
            $('modelStandard').setAttribute('aria-pressed', standard ? 'true' : 'false');
            this.renderModelBalance();
            $('modelOff').classList.toggle('is-active', !!this.modelPick && !!this.modelPick.none && !this.modelPick.current);
            for (const b of document.querySelectorAll('#modelFilters .pill')) {
                b.hidden = !!this.modelPick && !this.modelPick.media && MEDIA_FILTERS.includes(b.dataset.filter);
            }
            if (this.modelPick) {
                if (own || (!this.modelPick.media && MEDIA_FILTERS.includes(this.modelFilter))) this.setModelFilter('all');
                $('modelSearch').value = '';
            }
            $('modelSearchClear').hidden = !$('modelSearch').value;
            const list = $('modelList');
            if (own) {
                this.renderModels();
                if (!window.matchMedia('(pointer: coarse)').matches) $('modelSearch').focus();
                return;
            }
            if (!this.models) {
                list.innerHTML = '';
                list.appendChild(el('div', 'catalog-wait'));
                this.models = await Api.models();
                if (this.models && this.models.models) this.fillMakerMarks();
            }
            if (!this.models || !this.models.models) {
                this.models = null;
                list.innerHTML = '';
                list.appendChild(el('p', 'hint', t('The model catalog is unavailable right now.')));
                const retry = el('button', 'btn btn-small', t('Try again'));
                retry.type = 'button';
                retry.dataset.role = 'catalog-retry';
                retry.addEventListener('click', () => this.openModels(filter, pick));
                list.appendChild(retry);
                return;
            }
            if (filter) $('modelSearch').value = filter;
            $('modelSearchClear').hidden = !$('modelSearch').value;
            this.renderModels();
            if (this.modelPick && this.modelPick.over && !window.matchMedia('(pointer: coarse)').matches) {
                $('modelSearch').focus();
            }
        },

        renderModelBalance() {
            const box = $('modelBalance');
            const wallet = this.spendingAnon() ? this.anonBalance : this.balance;
            const have = wallet ? wallet.pro : null;
            box.hidden = !!this.modelPick || have == null;
            $('modelBalanceText').textContent = have == null ? '' : t('Pro balance: {n} credits', { n: creditAmount(have) });
        },

        pickFirstModel() {
            if (!this.modelPick) return false;
            const row = $('modelList').querySelector('.model-row:not(:disabled)');
            if (!row) return false;
            row.click();
            return true;
        },

        modelCaps(m) {
            if (!m || m.command || (m.kind || 'chat') !== 'chat') return [];
            const caps = [];
            if (m.vision === true) caps.push({ text: m.video ? t('sees images and video') : t('sees images') });
            else if (m.vision === false) caps.push({ text: t('text only'), off: true });
            if (m.reasoning) caps.push({ text: t('reasoning') });
            const ctx = Number(m.context) || 0;
            if (ctx >= 1000) {
                caps.push({ text: ctx >= 1000000
                    ? t('{n}M context', { n: Math.round(ctx / 100000) / 10 })
                    : t('{n}K context', { n: Math.round(ctx / 1000) }) });
            }
            return caps;
        },

        blindNote() {
            if (!this.attachments.some(a => a.kind === 'image')) return '';
            const pro = this.chatModel().pro;
            const row = pro && pro.key ? this.catalogRow(pro.key) : null;
            if (!row || (row.kind || 'chat') !== 'chat' || row.vision !== false) return '';
            return t('{name} cannot see pictures, so it would answer without this one. Pick a model marked "sees images" to have it looked at.', { name: row.label || pro.key });
        },

        setModelFilter(filter) {
            this.modelFilter = filter || 'all';
            for (const b of document.querySelectorAll('#modelFilters .pill')) {
                b.classList.toggle('is-active', b.dataset.filter === this.modelFilter);
            }
        },

        modelMatchesFilter(m) {
            const text = `${m.key} ${m.label} ${m.description || ''}`.toLowerCase();
            const kind = m.kind || 'chat';
            switch (this.modelFilter) {
                case 'image':
                case 'video':
                case 'speech':
                    return kind === this.modelFilter;
                case 'reasoning':
                    return kind === 'chat' && (!!m.reasoning || /reason|think|o\d|r1|deep/.test(text));
                case 'vision':
                    return kind === 'chat' && (!!m.vision || /vision|image|multimodal|omni|4o|gemini|claude|gpt-4/.test(text));
                case 'code':
                    return kind === 'chat' && /code|coder|dev|engineer|sonnet|opus|qwen|kimi/.test(text);
                case 'favourites': return this.favourites.includes(m.key);
                default: return true;
            }
        },

        modelSearchTerms() {
            return ($('modelSearch').value || '').toLowerCase().split(/\s+/).filter(Boolean);
        },

        modelMatchesSearch(m, terms) {
            if (!terms.length) return true;
            const hay = [m.key, m.label, m.description, m.author, m.kind || 'chat']
                .filter(Boolean).join(' ').toLowerCase();
            return terms.every(term => hay.includes(term));
        },

        modelSortPrice(m) {
            const turn = (m.kind || 'chat') === 'chat' ? this.modelTurnCredits(m) : null;
            return turn != null ? turn.low : (Number(m.credits) || 0);
        },

        sortModels(rows) {
            const byName = (a, b) => String(a.label || '').localeCompare(String(b.label || ''));
            if (this.modelSort === 'name') return rows.slice().sort(byName);
            const dir = this.modelSort === 'price-high' ? -1 : 1;
            return rows.slice().sort((a, b) => {
                const price = this.modelSortPrice(a) - this.modelSortPrice(b);
                if (price) return price * dir;
                const most = (Number(a.max) || Number(a.credits) || 0) - (Number(b.max) || Number(b.credits) || 0);
                if (most) return most * dir;
                return byName(a, b);
            });
        },

        /// A range where the reply's length moves the price.
        modelTurnCredits(m) {
            const usd = Number(this.models && this.models.usdPerCredit) || 0;
            const pin = Number(m.inUsdPerMTok);
            const pout = Number(m.outUsdPerMTok);
            if (!(usd > 0) || !(pin > 0) || !(pout > 0)) return null;
            const floor = Number(this.models.minChargeCredits) || 0;
            const at = (out) =>
                Math.max(floor, (NOMINAL_TURN_IN * pin + out * pout) / 1e6 / usd);
            return { low: at(EST_TYPICAL_OUT), high: at(EST_LONG_OUT) };
        },

        modelPrice(m) {
            if (m && m.credits == null && m.metered === true) return '—';
            const turn = this.modelTurnCredits(m);
            if (turn != null) {
                const low = creditAmount(turn.low);
                const high = creditAmount(turn.high);
                if (low === high) {
                    return low === '1'
                        ? t('~{n} Pro credit a reply', { n: low })
                        : t('~{n} Pro credits a reply', { n: low });
                }
                return t('~{low}–{high} Pro credits a reply', { low, high });
            }
            const span = m.max && m.max !== m.credits;
            const n = span ? `${num(m.credits)}–${num(m.max)}` : num(m.credits);
            return (!span && m.credits === 1) ? t('{n} Pro credit', { n }) : t('{n} Pro credits', { n });
        },

        modelRates(m) {
            if (this.modelTurnCredits(m) == null) return null;
            const usd = (v) => '$' + v;
            return Number(m.cacheReadUsdPerMTok) > 0
                ? t('{in}/M in · {out}/M out · {cached}/M cached', {
                    in: usd(m.inUsdPerMTok), out: usd(m.outUsdPerMTok), cached: usd(m.cacheReadUsdPerMTok) })
                : t('{in}/M in · {out}/M out', { in: usd(m.inUsdPerMTok), out: usd(m.outUsdPerMTok) });
        },

        renderModels() {
            const terms = this.modelSearchTerms();
            const list = $('modelList');
            list.innerHTML = '';
            const picking = this.modelPick && $('modalModels') && !$('modalModels').hidden ? this.modelPick : null;
            const current = picking
                ? { key: picking.current }
                : this.chatModel().pro;
            const media = picking ? null : this.mediaModel();
            const taken = picking && picking.taken ? picking.taken : null;
            const own = picking && picking.catalog ? picking.catalog : null;
            const source = own || this.models;
            const byKey = new Map(source.models.map(m => [m.key, m]));
            const shown = (group) => group.keys
                .map(k => byKey.get(k))
                .filter(m => m && this.modelMatchesSearch(m, terms) && this.modelMatchesFilter(m)
                    && (own || !(picking && !picking.media && (m.command || (m.kind || 'chat') !== 'chat'))));
            const sections = [];
            if (own || this.modelSort === 'provider') {
                for (const group of source.groups || []) {
                    const rows = shown(group);
                    if (rows.length) sections.push({ heading: group.author, rows: rows.map(m => ({ m, group })) });
                }
            } else {
                const rows = [];
                for (const group of this.models.groups || []) {
                    for (const m of shown(group)) rows.push({ m, group });
                }
                const groupOf = new Map(rows.map(r => [r.m.key, r.group]));
                const sorted = this.sortModels(rows.map(r => r.m)).map(m => ({ m, group: groupOf.get(m.key) }));
                if (sorted.length) sections.push({ heading: null, rows: sorted });
            }
            for (const section of sections) {
                if (section.heading) list.appendChild(el('div', 'model-group', section.heading));
                for (const { m, group } of section.rows) {
                    const pinned = m.command
                        ? !!(media && media.key === m.key)
                        : !!(current && current.key === m.key);
                    const row = el('button', 'model-row' + (pinned ? ' is-active' : ''));
                    row.type = 'button';
                    const blocked = !!(taken && taken.key === m.key);
                    const sizes = picking ? [] : this.videoResolutions(m);
                    const held = sizes.length && pinned ? this.pinnedResolution(media) : null;
                    const chosen = sizes.length ? this.resolutionFor(m, held && held.res) : null;
                    const priced = chosen
                        ? Object.assign({}, m, { credits: chosen.entry.credits, max: chosen.entry.credits })
                        : m;
                    if (blocked) row.disabled = true;
                    row.appendChild(Icons.brand(m.authorSlug || group.authorSlug, { size: 22 }));
                    const name = el('span', 'model-name');
                    name.appendChild(el('span', 'model-title', m.label));
                    if (m.description) name.appendChild(el('span', 'model-desc', m.description));
                    const cost = own ? (picking.price ? picking.price(m) : '') : this.modelPrice(priced);
                    if (cost) name.appendChild(el('span', 'model-cost', cost));
                    if (sizes.length > 1 && !blocked) {
                        const picks = el('span', 'model-res');
                        for (const size of sizes) {
                            const on = size === chosen.entry;
                            const chip = el('span', 'model-res-chip' + (on ? ' is-active' : ''));
                            chip.dataset.res = size.res;
                            chip.setAttribute('role', 'button');
                            chip.setAttribute('aria-pressed', on ? 'true' : 'false');
                            chip.title = t('Make videos at {res}', { res: size.res });
                            chip.appendChild(el('span', 'model-res-name', size.res));
                            chip.appendChild(el('span', 'model-res-cost',
                                this.modelPrice({ credits: size.credits != null ? size.credits : m.credits })));
                            chip.addEventListener('click', (e) => {
                                e.stopPropagation();
                                pinGenerator(size.res);
                            });
                            picks.appendChild(chip);
                        }
                        name.appendChild(picks);
                    }
                    if (m.edit) name.appendChild(el('span', 'model-edit', m.needsImage ? t('Edits a picture you send') : t('Can also edit a picture you send')));
                    const rates = own ? null : this.modelRates(m);
                    if (rates) name.appendChild(el('span', 'model-rates', rates));
                    const caps = own ? [] : this.modelCaps(m);
                    if (caps.length) {
                        const strip = el('span', 'model-caps');
                        for (const cap of caps) strip.appendChild(el('span', 'model-cap' + (cap.off ? ' is-off' : ''), cap.text));
                        name.appendChild(strip);
                    }
                    if (blocked) name.appendChild(el('span', 'model-taken', taken.note));
                    row.appendChild(name);
                    if (own) {
                        row.addEventListener('click', () => {
                            this.modelPick = null;
                            if (picking.over) this.closeTop();
                            picking.pick(m);
                        });
                        list.appendChild(row);
                        continue;
                    }
                    const on = this.favourites.includes(m.key);
                    const star = el('span', 'model-star' + (on ? ' is-on' : ''));
                    star.appendChild(Icons.node('star', { size: 13, filled: on }));
                    star.title = t('Star this model');
                    star.addEventListener('click', (e) => {
                        e.stopPropagation();
                        const star = !this.favourites.includes(m.key);
                        this.favourites = star
                            ? this.favourites.concat(m.key)
                            : this.favourites.filter(k => k !== m.key);
                        if (window.NymbotSync) window.NymbotSync.favourite(m.key, star);
                        Store.write('favouriteModels', this.favourites);
                        this.renderModels();
                    });
                    row.appendChild(star);
                    const pinGenerator = (res) => {
                        const off = res == null && pinned;
                        const media = off ? null : this.mediaFor(m, group.authorSlug, res);
                        this.setMediaModel(media);
                        this.closeModals();
                        const label = media ? this.mediaLabel(media) : m.label;
                        this.toast(off
                            ? t('Back to answering in words.')
                            : (m.kind === 'video'
                                ? t('{name} pinned. Every message now makes a video.', { name: label })
                                : (m.kind === 'speech'
                                    ? t('{name} pinned. Every message now comes back as a voice clip.', { name: label })
                                    : t('{name} pinned. Every message now makes a picture.', { name: label }))));
                        $('input').focus();
                    };
                    row.addEventListener('click', () => {
                        if (blocked) return;
                        if (picking) {
                            this.modelPick = null;
                            if (picking.over) this.closeTop();
                            picking.pick(m);
                            return;
                        }
                        if (m.command) {
                            pinGenerator(pinned ? null : (chosen ? chosen.entry.res : null));
                            return;
                        }
                        this.setModel({
                            key: m.key, label: m.label, credits: m.credits, max: m.max,
                            slug: m.authorSlug || group.authorSlug || null
                        });
                        this.closeModals();
                        const fell = this.chatModel().fallback;
                        if (fell && fell.reason === 'credits') this.noProCredits(m.label);
                        else this.toast(t('{name} pinned.', { name: m.label }));
                    });
                    list.appendChild(row);
                }
            }
            if (!list.children.length) list.textContent = t('Nothing matches that.');
        },

        openRepos() {
            this.repoEditing = null;
            this.resetRepoForm();
            this.renderRepos();
            this.openModal('modalRepos');
        },

        renderRepos() {
            const list = $('repoList');
            list.innerHTML = '';
            const repos = Store.repos();
            const on = new Set((this.conv && this.conv.repoIds) || []);
            if (!repos.length) {
                list.appendChild(el('p', 'hint', t('No repositories yet. Add one below and it becomes available to every chat.')));
            }
            for (const r of repos) {
                const row = el('div', 'repo-row' + (on.has(r.id) ? ' is-on' : ''));
                const check = document.createElement('input');
                check.type = 'checkbox';
                check.className = 'repo-check';
                check.checked = on.has(r.id);
                check.disabled = !this.conv;
                check.addEventListener('change', () => {
                    if (!this.conv) return;
                    const next = new Set((this.conv && this.conv.repoIds) || []);
                    if (check.checked) next.add(r.id); else next.delete(r.id);
                    this.conv = this.patchCurrent({ repoIds: Array.from(next) });
                    this.refreshToolbar();
                    this.renderRepos();
                    this.renderList();
                });
                row.appendChild(check);

                const main = el('div', 'repo-main');
                main.appendChild(el('span', 'repo-name', r.label ? `${r.label} — ${r.repo}` : r.repo));
                const bits = [r.provider || 'github'];
                if (r.host) bits.push(r.host);
                if (r.branch) bits.push(r.branch);
                if (r.paths) bits.push(r.paths);
                main.appendChild(el('span', 'repo-sub', bits.join(' · ')));
                if (!r.token) {
                    main.appendChild(el('span', 'repo-sub connector-missing', t('No access token on this device. Edit it to add one.')));
                }
                row.appendChild(main);

                // Noted because the announcement decides where this points.
                if (r.ngit) {
                    const mark = el('span', 'repo-ngit', t('ngit'));
                    mark.title = r.ngit.naddr
                        ? t('Announced on Nostr as {id}', { id: r.ngit.repoId || r.ngit.name })
                        : t('Announced on Nostr');
                    row.appendChild(mark);
                }
                if (r.allowWrites) row.appendChild(el('span', 'repo-writes', t('writes')));
                if (r.allowWrites) {
                    main.appendChild(el('span', 'repo-sub repo-jobs', GitRun.jobBranchesOn(r)
                        ? t('Each job gets its own branch · when done: {choice}', { choice: this.whenDoneLabel(GitRun.whenDoneFor(r, this.settings)) })
                        : t('Commits straight to the working branch, one job at a time')));
                }

                const actions = el('div', 'row-actions');
                const edit = el('button', 'row-btn', t('Edit'));
                edit.type = 'button';
                edit.addEventListener('click', () => this.editRepo(r));
                actions.appendChild(edit);
                if (r.token && r.allowWrites && (r.nymBranches || []).length) {
                    const sweep = el('button', 'row-btn', t('Clean up Nymbot branches'));
                    sweep.type = 'button';
                    sweep.dataset.role = 'repo-cleanup';
                    sweep.addEventListener('click', () => this.cleanupRepoBranches(r, sweep));
                    actions.appendChild(sweep);
                }
                if (r.token) {
                    const drop = el('button', 'row-btn', t('Disconnect'));
                    drop.type = 'button';
                    drop.dataset.role = 'repo-disconnect';
                    drop.addEventListener('click', async () => {
                        const ok = await this.ask({
                            title: t('Disconnect this repository'),
                            body: t('Forget the access token for {repo}? The repository stays listed, and with sync on your other devices forget the token too.', { repo: r.repo }),
                            confirm: t('Disconnect'),
                            danger: true
                        });
                        if (!ok) return;
                        Store.updateRepo(r.id, { token: '' });
                        this.renderRepos();
                        this.refreshToolbar();
                    });
                    actions.appendChild(drop);
                }
                const del = el('button', 'row-btn danger', t('Remove'));
                del.type = 'button';
                del.addEventListener('click', async () => {
                    const ok = await this.ask({
                        title: t('Remove this repository'),
                        body: t('Remove {repo} and its token? With sync on, your other devices drop it too.', { repo: r.repo }),
                        confirm: t('Remove'),
                        danger: true
                    });
                    if (!ok) return;
                    if (PrWatch) PrWatch.stopRepo(this, r).catch(() => { });
                    Store.deleteRepo(r.id);
                    this.conv = Store.conversation(this.conv.id);
                    this.renderRepos();
                    this.refreshToolbar();
                    this.renderList();
                });
                actions.appendChild(del);
                row.appendChild(actions);
                list.appendChild(row);
            }
        },

        editRepo(repo) {
            this.repoEditing = repo.id;
            this.ngitFound = null;
            $('ngitAddress').value = (repo.ngit && repo.ngit.naddr) || '';
            this.closeRepoBrowse();
            $('gitProvider').value = repo.provider || 'github';
            $('gitHost').value = repo.host || '';
            $('gitToken').value = repo.token || '';
            $('gitRepo').value = repo.repo || '';
            $('gitBranch').value = repo.branch || '';
            $('gitPaths').value = repo.paths || '';
            $('gitLabel').value = repo.label || '';
            $('gitWrites').checked = !!repo.allowWrites;
            $('gitApprove').checked = !!repo.approve;
            $('gitJobBranches').checked = GitRun.jobBranchesOn(repo);
            $('gitWhenDone').value = GitRun.whenDoneOf(repo.whenDone);
            $('gitPrWatch').value = PrWatch ? PrWatch.repoChoice(repo.prWatch) : '';
            this.syncJobFields();
            $('repoFormTitle').textContent = t('Edit repository');
            $('repoSaveBtn').textContent = t('Save changes');
            $('repoResetBtn').hidden = false;
            this.modalStatus('gitStatus', '');
        },

        resetRepoForm() {
            this.repoEditing = null;
            this.ngitFound = null;
            $('ngitAddress').value = '';
            this.closeRepoBrowse();
            $('gitProvider').value = 'github';
            $('gitHost').value = '';
            $('gitToken').value = '';
            $('gitRepo').value = '';
            $('gitBranch').value = '';
            $('gitPaths').value = '';
            $('gitLabel').value = '';
            $('gitWrites').checked = true;
            $('gitApprove').checked = false;
            $('gitJobBranches').checked = true;
            $('gitWhenDone').value = '';
            $('gitPrWatch').value = '';
            this.syncJobFields();
            $('repoFormTitle').textContent = t('Add a repository');
            $('repoSaveBtn').textContent = t('Add repository');
            $('repoResetBtn').hidden = true;
            this.modalStatus('gitStatus', '');
        },

        pickedWhenDone(value) {
            const picked = GitRun.whenDoneOf(value);
            if (!picked) return undefined;
            if (picked === GitRun.WHEN_DONE_DEFAULT && !GitRun.whenDoneOf(this.settings.whenDone)) return undefined;
            return picked;
        },

        whenDoneLabel(choice) {
            if (choice === 'merge') return t('Offer a merge');
            if (choice === 'leave') return t('Leave the branch');
            return t('Open a pull request');
        },

        syncJobFields() {
            const on = $('gitJobBranches').checked;
            $('gitWhenDoneField').hidden = !on;
            const fallback = this.whenDoneLabel(GitRun.whenDoneFor(null, this.settings));
            const first = $('gitWhenDone').querySelector('option[value=""]');
            if (first) first.textContent = t('Use the default in Settings ({choice})', { choice: fallback });
            const watchFirst = $('gitPrWatch').querySelector('option[value=""]');
            if (watchFirst && PrWatch) watchFirst.textContent = t('Use the default in Settings ({choice})', { choice: PrWatch.watchDefault(this.settings) ? t('Watch them') : t("Don't watch them") });
        },

        /// Asked directly from this device, so the token goes nowhere it does not already go.
        async browseRepos() {
            const cfg = {
                provider: $('gitProvider').value,
                host: $('gitHost').value.trim(),
                token: $('gitToken').value.trim()
            };
            if (!cfg.token) {
                this.modalStatus('gitStatus', t('Paste a token first, and this will list what it can reach.'), 'warn');
                return;
            }
            if (!GitApi.supports(cfg.provider)) {
                this.modalStatus('gitStatus', t('This provider has no list to ask for. Type the repository in below.'), 'warn');
                return;
            }
            if (GitApi.needsHost(cfg.provider) && !cfg.host) {
                this.modalStatus('gitStatus', t('A self-hosted forge needs its host before it can be asked.'), 'warn');
                return;
            }
            const button = $('repoBrowseBtn');
            button.disabled = true;
            this.modalStatus('gitStatus', t('Asking…'));
            try {
                this.browsed = await GitApi.listRepos(cfg);
                this.browsedPicked = new Set();
                $('repoBrowseFilter').value = '';
                $('repoBrowse').hidden = false;
                this.renderBrowsedRepos();
                this.modalStatus('gitStatus', this.browsed.length
                    ? t('{n} repositories this token can reach.', { n: this.browsed.length })
                    : t('That token reaches no repositories.'), this.browsed.length ? 'ok' : 'warn');
            } catch (e) {
                const why = String(e && e.message || '');
                this.modalStatus('gitStatus', why === 'denied'
                    ? t('That token was refused. Check it has read access to repositories.')
                    : why === 'unreachable'
                        ? t('Could not reach that host from this device. Type the repository in below instead.')
                        : t('The forge answered with an error. Type the repository in below instead.'), 'warn');
            } finally {
                button.disabled = false;
            }
        },

        renderBrowsedRepos() {
            const list = $('repoBrowseList');
            list.innerHTML = '';
            const needle = $('repoBrowseFilter').value.trim().toLowerCase();
            const where = this.gitWhere($('gitProvider').value, $('gitHost').value);
            const known = new Set(Store.repos().filter(r => this.gitWhere(r.provider, r.host) === where)
                .map(r => (r.repo || '').toLowerCase()));
            const rows = (this.browsed || []).filter(r =>
                !needle || r.repo.toLowerCase().includes(needle)
                || (r.description || '').toLowerCase().includes(needle));
            $('repoBrowseCount').textContent = rows.length === (this.browsed || []).length
                ? ''
                : t('{n} of {total}', { n: rows.length, total: (this.browsed || []).length });
            if (!rows.length) {
                list.appendChild(el('p', 'hint', t('Nothing matches that.')));
                return;
            }
            for (const r of rows) {
                const already = known.has(r.repo.toLowerCase());
                const row = el('label', 'repo-browse-row' + (already ? ' is-known' : ''));
                const check = document.createElement('input');
                check.type = 'checkbox';
                check.checked = this.browsedPicked.has(r.repo);
                check.disabled = already;
                check.addEventListener('change', () => {
                    if (check.checked) this.browsedPicked.add(r.repo);
                    else this.browsedPicked.delete(r.repo);
                });
                row.appendChild(check);
                const main = el('div', 'repo-main');
                main.appendChild(el('span', 'repo-name', r.repo));
                const bits = [];
                if (r.branch) bits.push(r.branch);
                bits.push(r.private ? t('private') : t('public'));
                if (already) bits.push(t('already connected'));
                if (r.description) bits.push(r.description);
                main.appendChild(el('span', 'repo-sub', bits.join(' · ')));
                row.appendChild(main);
                list.appendChild(row);
            }
        },

        linkBrowsedRepos() {
            const picked = (this.browsed || []).filter(r => this.browsedPicked.has(r.repo));
            if (!picked.length) {
                this.modalStatus('gitStatus', t('Tick at least one.'), 'warn');
                return;
            }
            const token = $('gitToken').value.trim();
            const provider = $('gitProvider').value;
            const host = $('gitHost').value.trim();
            const allowWrites = $('gitWrites').checked;
            const approve = $('gitApprove').checked;
            const jobBranches = $('gitJobBranches').checked;
            const whenDone = GitRun.whenDoneOf($('gitWhenDone').value);
            const prWatch = PrWatch ? PrWatch.repoChoice($('gitPrWatch').value) : '';
            const next = new Set((this.conv && this.conv.repoIds) || []);
            for (const r of picked) {
                const entry = Store.addRepo({
                    provider, host, token,
                    repo: r.repo,
                    branch: r.branch,
                    paths: '',
                    label: '',
                    allowWrites,
                    approve,
                    jobBranches,
                    whenDone,
                    prWatch
                });
                next.add(entry.id);
            }
            this.conv = this.patchCurrent({ repoIds: Array.from(next) });
            this.closeRepoBrowse();
            this.resetRepoForm();
            this.renderRepos();
            this.refreshToolbar();
            this.renderList();
            this.modalStatus('gitStatus', picked.length === 1
                ? t('Connected {repo}.', { repo: picked[0].repo })
                : t('Connected {n} repositories.', { n: picked.length }), 'ok');
        },

        closeRepoBrowse() {
            $('repoBrowse').hidden = true;
            $('repoBrowseList').innerHTML = '';
            this.browsed = null;
            this.browsedPicked = new Set();
        },

        gitWhere(provider, host) {
            const fallback = { github: 'github.com', gitlab: 'gitlab.com', gitea: 'codeberg.org' };
            return (String(host || '').trim() || fallback[provider || 'github'] || '').toLowerCase();
        },

        async resolveNgit() {
            const typed = ($('ngitAddress').value || '').trim();
            if (!typed) {
                this.modalStatus('gitStatus', t('Paste an naddr or a nostr:// address first.'), 'warn');
                return;
            }
            const button = $('ngitResolveBtn');
            button.disabled = true;
            this.modalStatus('gitStatus', t('Looking that repository up on the relays…'));
            let found;
            try {
                found = await Ngit.resolve(typed);
            } catch (e) {
                button.disabled = false;
                this.modalStatus('gitStatus', (e && e.message) || t('That could not be looked up.'), 'warn');
                return;
            }
            button.disabled = false;
            this.ngitFound = found;
            if (!found.forge) {
                this.modalStatus('gitStatus', found.clone.length
                    ? t('“{name}” is announced, but it is cloned from {where}, which has no API Nymbot can read files through.',
                        { name: found.name, where: found.clone[0] })
                    : t('“{name}” is announced but lists no clone URL, so there is nowhere to read it from.',
                        { name: found.name }), 'warn');
                return;
            }
            const wasWhere = this.gitWhere($('gitProvider').value, $('gitHost').value);
            const nowWhere = this.gitWhere(found.forge.provider, found.forge.host);
            const tokenDropped = !!$('gitToken').value.trim() && wasWhere !== nowWhere;
            if (tokenDropped) $('gitToken').value = '';
            $('gitProvider').value = found.forge.provider;
            $('gitHost').value = found.forge.host;
            $('gitRepo').value = found.forge.repo;
            if (found.head) $('gitBranch').value = found.head;
            if (!$('gitLabel').value.trim()) $('gitLabel').value = found.name || '';
            const parts = [t('Found “{name}”.', { name: found.name })];
            if (found.head) parts.push(t('It says {branch} is current.', { branch: found.head }));
            if (found.forge.guessed) {
                parts.push(t('The host is self-hosted, so the provider is a guess — change it if that is wrong.'));
                parts.push(t('Only paste a token that was created on {host}.', { host: found.forge.host }));
            }
            parts.push(tokenDropped
                ? t('The token you had was for {was}, so it was cleared. Enter a token for {host}.', { was: wasWhere, host: found.forge.host })
                : t('Add a token for {host} to read it.', { host: found.forge.host }));
            this.modalStatus('gitStatus', parts.join(' '), 'ok');
        },

        saveRepo() {
            const cfg = {
                provider: $('gitProvider').value,
                host: $('gitHost').value.trim(),
                token: $('gitToken').value.trim(),
                repo: $('gitRepo').value.trim(),
                branch: $('gitBranch').value.trim(),
                paths: $('gitPaths').value.trim(),
                label: $('gitLabel').value.trim(),
                allowWrites: $('gitWrites').checked,
                approve: $('gitApprove').checked,
                jobBranches: $('gitJobBranches').checked,
                whenDone: GitRun.whenDoneOf($('gitWhenDone').value),
                prWatch: PrWatch ? PrWatch.repoChoice($('gitPrWatch').value) : ''
            };
            // Keeps where it was announced alongside the forge it lives on.
            const found = this.ngitFound;
            if (found && found.forge
                && found.forge.repo === cfg.repo && found.forge.host === cfg.host) {
                cfg.ngit = Ngit.repoFrom(found).ngit;
            }
            if (!cfg.token || !cfg.repo) {
                this.modalStatus('gitStatus', t('A token and a repository are both needed.'), 'warn');
                return;
            }
            const before = this.repoEditing ? Store.repo(this.repoEditing) : null;
            if (before && before.token && cfg.token === before.token
                && this.gitWhere(cfg.provider, cfg.host) !== this.gitWhere(before.provider, before.host)) {
                $('gitToken').value = '';
                this.modalStatus('gitStatus', t('Enter the token for {host} again. A saved token is only sent to the host it was added for.',
                    { host: this.gitWhere(cfg.provider, cfg.host) }), 'warn');
                return;
            }
            let entry;
            if (this.repoEditing) {
                entry = Store.updateRepo(this.repoEditing, cfg);
            } else {
                entry = Store.addRepo(cfg);
                const next = new Set((this.conv && this.conv.repoIds) || []);
                next.add(entry.id);
                this.conv = this.patchCurrent({ repoIds: Array.from(next) });
            }
            this.resetRepoForm();
            this.renderRepos();
            this.refreshToolbar();
            this.renderList();
            this.modalStatus('gitStatus', t('Saved. Pin a Pro model to put it to work.'), 'ok');
        },

        openPersonas() {
            this.personaEditing = null;
            this.resetPersonaForm();
            this.renderPersonas();
            this.openModal('modalPersonas');
        },

        renderPersonas() {
            const list = $('personaList');
            list.innerHTML = '';
            const active = this.conv ? this.conv.personaId : null;
            for (const p of Store.personas()) {
                const row = el('div', 'persona-row' + (p.id === active ? ' is-on' : ''));
                const mark = el('span', 'persona-emoji');
                mark.appendChild(Icons.node(p.icon || 'robot', { size: 17 }));
                row.appendChild(mark);
                const main = el('div', 'persona-main');
                main.appendChild(el('span', 'persona-name', p.name));
                main.appendChild(el('span', 'persona-sub', (p.instructions || '').replace(/\s+/g, ' ').trim()));
                main.style.cursor = 'pointer';
                main.addEventListener('click', () => {
                    this.conv = this.patchCurrent({ personaId: p.id });
                    this.refreshToolbar();
                    this.renderPersonas();
                    this.toast(t('Persona set to {name}.', { name: p.name }));
                });
                row.appendChild(main);
                const actions = el('div', 'row-actions');
                const use = el('button', 'row-btn', p.id === active ? t('In use') : t('Use'));
                use.type = 'button';
                use.addEventListener('click', () => {
                    this.conv = this.patchCurrent({
                        personaId: p.id === active ? null : p.id
                    });
                    this.refreshToolbar();
                    this.renderPersonas();
                });
                actions.appendChild(use);
                const dup = el('button', 'row-btn', t('Copy'));
                dup.type = 'button';
                dup.addEventListener('click', () => {
                    this.personaEditing = null;
                    this.personaIcon = p.icon || 'robot';
                    this.renderPersonaIcons();
                    $('personaName').value = p.name + ' ' + t('(copy)');
                    $('personaBody').value = p.instructions || '';
                    $('personaFormTitle').textContent = t('New persona');
                    $('personaSaveBtn').textContent = t('Save persona');
                    $('personaResetBtn').hidden = false;
                });
                actions.appendChild(dup);
                if (!p.builtin) {
                    const edit = el('button', 'row-btn', t('Edit'));
                    edit.type = 'button';
                    edit.addEventListener('click', () => {
                        this.personaEditing = p.id;
                        this.personaIcon = p.icon || 'robot';
                        this.renderPersonaIcons();
                        $('personaName').value = p.name;
                        $('personaBody').value = p.instructions || '';
                        $('personaFormTitle').textContent = t('Edit persona');
                        $('personaSaveBtn').textContent = t('Save changes');
                        $('personaResetBtn').hidden = false;
                    });
                    actions.appendChild(edit);
                    const del = el('button', 'row-btn danger', t('Delete'));
                    del.type = 'button';
                    del.addEventListener('click', () => {
                        Store.deletePersona(p.id);
                        this.conv = Store.conversation(this.conv.id);
                        this.renderPersonas();
                        this.refreshToolbar();
                    });
                    actions.appendChild(del);
                }
                row.appendChild(actions);
                list.appendChild(row);
            }
        },

        renderPersonaIcons() {
            this.renderIconChoices($('personaIcons'), this.personaIcon, (name) => {
                this.personaIcon = name;
                this.renderPersonaIcons();
            });
        },

        iconName(name) {
            const names = {
                tools: t('Tools'), code: t('Code'), search: t('Magnifying glass'), pen: t('Pen'),
                graduation: t('Graduation cap'), chart: t('Chart'), flask: t('Flask'), scale: t('Scales'),
                compass: t('Compass'), lightbulb: t('Light bulb'), globe: t('Globe'), terse: t('Short lines'),
                robot: t('Robot'), model: t('Model'), person: t('Person'), bolt: t('Lightning bolt')
            };
            return names[name] || name;
        },

        renderIconChoices(box, current, pick) {
            const focused = box.contains(document.activeElement);
            box.innerHTML = '';
            for (const name of Icons.PERSONA_ICONS) {
                const on = name === current;
                const b = el('button', 'icon-choice' + (on ? ' is-active' : ''));
                b.type = 'button';
                b.setAttribute('aria-label', this.iconName(name));
                b.setAttribute('role', 'radio');
                b.setAttribute('aria-checked', String(on));
                b.appendChild(Icons.node(name, { size: 17 }));
                b.addEventListener('click', () => pick(name));
                box.appendChild(b);
                if (on && focused) b.focus();
            }
        },

        resetPersonaForm() {
            this.personaEditing = null;
            this.personaIcon = 'robot';
            this.renderPersonaIcons();
            $('personaName').value = '';
            $('personaBody').value = '';
            $('personaFormTitle').textContent = t('New persona');
            $('personaSaveBtn').textContent = t('Save persona');
            $('personaResetBtn').hidden = true;
            this.modalStatus('personaStatus', '');
        },

        savePersona() {
            const name = $('personaName').value.trim();
            const instructions = $('personaBody').value.trim();
            if (!name || !instructions) {
                this.modalStatus('personaStatus', t('A name and some instructions are both needed.'), 'warn');
                return;
            }
            Store.savePersona({
                id: this.personaEditing || undefined,
                icon: this.personaIcon || 'robot',
                name,
                instructions
            });
            this.resetPersonaForm();
            this.renderPersonas();
            this.modalStatus('personaStatus', t('Saved.'), 'ok');
        },

        openSystem(target) {
            const conv = target || this.conv;
            this.editConvId = conv && conv.id;
            $('systemBody').value = (conv && conv.systemPrompt) || '';
            this.modalStatus('systemStatus', '');
            this.openModal('modalSystem');
        },

        /// Not always the chat on screen: editors open from sidebar rows.
        editChat() {
            return (this.editConvId && Store.conversation(this.editConvId)) || this.conv;
        },

        saveSystem() {
            this.patchChat(this.editChat(), { systemPrompt: $('systemBody').value.trim() });
            this.refreshToolbar();
            this.closeModals();
            this.toast(t('Custom instructions saved for this chat.'));
        },

        openPrompts(filter) {
            this.promptEditing = null;
            this.resetPromptForm();
            if (filter) $('promptSearch').value = filter;
            this.renderPrompts();
            this.openModal('modalPrompts');
        },

        renderPrompts() {
            const term = ($('promptSearch').value || '').toLowerCase().trim();
            const list = $('promptList');
            list.innerHTML = '';
            for (const p of Store.prompts()) {
                if (term && !(`${p.title} ${p.body}`.toLowerCase().includes(term))) continue;
                const row = el('div', 'prompt-row');
                const main = el('div', 'prompt-main');
                main.appendChild(el('span', 'prompt-name', p.title));
                main.appendChild(el('span', 'prompt-sub', p.body.replace(/\s+/g, ' ').trim()));
                main.style.cursor = 'pointer';
                main.addEventListener('click', () => this.insertPrompt(p));
                row.appendChild(main);
                const actions = el('div', 'row-actions');
                const use = el('button', 'row-btn', t('Insert'));
                use.type = 'button';
                use.addEventListener('click', () => this.insertPrompt(p));
                actions.appendChild(use);
                const edit = el('button', 'row-btn', t('Edit'));
                edit.type = 'button';
                edit.addEventListener('click', () => {
                    this.promptEditing = p.id;
                    $('promptTitle').value = p.title;
                    $('promptBody').value = p.body;
                    $('promptFormTitle').textContent = t('Edit prompt');
                    $('promptSaveBtn').textContent = t('Save changes');
                    $('promptResetBtn').hidden = false;
                });
                actions.appendChild(edit);
                const del = el('button', 'row-btn danger', t('Delete'));
                del.type = 'button';
                del.addEventListener('click', () => {
                    Store.deletePrompt(p.id);
                    this.renderPrompts();
                });
                actions.appendChild(del);
                row.appendChild(actions);
                list.appendChild(row);
            }
            if (!list.children.length) list.appendChild(el('p', 'hint', t('Nothing matches that.')));
        },

        async insertPrompt(prompt) {
            let body = prompt.body;
            const blanks = Array.from(new Set((body.match(/\{\{([\p{L}\p{M}\p{N}_]+)\}\}/gu) || [])
                .map(x => x.replace(/[{}]/g, ''))));
            this.closeModals();
            for (const blank of blanks) {
                const value = await this.ask({
                    title: prompt.title,
                    label: blank,
                    area: blank === 'code' || blank === 'diff' || blank === 'text',
                    prompt: !(blank === 'code' || blank === 'diff' || blank === 'text'),
                    confirm: t('Next')
                });
                if (value == null) return;
                body = body.split('{{' + blank + '}}').join(value);
            }
            const input = $('input');
            const draft = input.value.trim();
            input.value = draft ? draft + '\n\n' + body : body;
            this.autoGrow();
            this.updateHints();
            input.focus();
        },

        resetPromptForm() {
            this.promptEditing = null;
            $('promptTitle').value = '';
            $('promptBody').value = '';
            $('promptFormTitle').textContent = t('New prompt');
            $('promptSaveBtn').textContent = t('Save prompt');
            $('promptResetBtn').hidden = true;
            this.modalStatus('promptStatus', '');
        },

        savePrompt() {
            const title = $('promptTitle').value.trim();
            const body = $('promptBody').value.trim();
            if (!title || !body) {
                this.modalStatus('promptStatus', t('A title and a body are both needed.'), 'warn');
                return;
            }
            Store.savePrompt({ id: this.promptEditing || undefined, title, body });
            this.resetPromptForm();
            this.renderPrompts();
            this.modalStatus('promptStatus', t('Saved.'), 'ok');
        },

        openMemory() {
            this.memoryEditing = null;
            this.resetMemoryForm();
            this.renderMemories();
            $('setMemoryCapture').checked = this.settings.memoryCapture !== false;
            this.openModal('modalMemory');
        },

        resetMemoryForm() {
            this.memoryEditing = null;
            $('memoryText').value = '';
            $('memoryTopic').value = '';
            const scope = $('memoryScope');
            scope.innerHTML = '';
            const everywhere = document.createElement('option');
            everywhere.value = '';
            everywhere.textContent = t('Every chat');
            scope.appendChild(everywhere);
            for (const space of Store.workspaces()) {
                const option = document.createElement('option');
                option.value = space.id;
                named(option, space.name, t('Untitled'));
                scope.appendChild(option);
            }
            scope.value = (this.conv && this.conv.workspaceId) || '';
            $('memorySaveBtn').textContent = t('Remember it');
            $('memoryResetBtn').hidden = true;
            this.modalStatus('memoryStatus', '');
        },

        renderMemories() {
            const list = $('memoryList');
            list.innerHTML = '';
            const needle = ($('memorySearch').value || '').trim().toLowerCase();
            const rows = Store.memories().filter(m => !needle
                || m.text.toLowerCase().includes(needle)
                || (m.topic || '').toLowerCase().includes(needle));
            if (!rows.length) {
                list.appendChild(el('p', 'hint', needle
                    ? t('Nothing remembered matches that.')
                    : t('Nothing remembered yet. Tell Nymbot something about how you work, or use the star-and-brain under any message.')));
                return;
            }
            for (const entry of rows) {
                const row = el('div', 'memory-row');
                const main = el('div', 'memory-main');
                const head = el('span', 'memory-topic');
                head.appendChild(document.createTextNode(entry.topic || t('Note')));
                const space = entry.scope ? Store.workspace(entry.scope) : null;
                if (space) head.appendChild(named(el('span', 'memory-scope'), space.name, t('Untitled')));
                if (entry.source === 'chat') {
                    head.appendChild(el('span', 'memory-scope', t('noticed')));
                }
                main.appendChild(head);
                main.appendChild(el('span', 'memory-text', entry.text));
                row.appendChild(main);

                const actions = el('div', 'row-actions');
                const edit = el('button', 'row-btn', t('Edit'));
                edit.type = 'button';
                edit.addEventListener('click', () => {
                    this.memoryEditing = entry.id;
                    $('memoryText').value = entry.text;
                    $('memoryTopic').value = entry.topic || '';
                    $('memoryScope').value = entry.scope || '';
                    $('memorySaveBtn').textContent = t('Save changes');
                    $('memoryResetBtn').hidden = false;
                    $('memoryText').focus();
                });
                actions.appendChild(edit);
                const del = el('button', 'row-btn danger', t('Forget'));
                del.type = 'button';
                del.addEventListener('click', () => {
                    Store.deleteMemory(entry.id);
                    this.renderMemories();
                });
                actions.appendChild(del);
                row.appendChild(actions);
                list.appendChild(row);
            }
        },

        saveMemory() {
            const text = $('memoryText').value.trim();
            if (!text) {
                this.modalStatus('memoryStatus', t('Say what to remember.'), 'warn');
                return;
            }
            Store.saveMemory({
                id: this.memoryEditing || undefined,
                text,
                topic: $('memoryTopic').value.trim(),
                scope: $('memoryScope').value || null,
                source: 'you'
            });
            this.resetMemoryForm();
            this.renderMemories();
            this.modalStatus('memoryStatus', t('Remembered.'), 'ok');
        },

        async clearMemories() {
            const ok = await this.ask({
                title: t('Forget everything'),
                body: t('Throw away everything Nymbot remembers about you? This cannot be undone.'),
                confirm: t('Forget it all'),
                danger: true
            });
            if (!ok) return;
            Store.clearMemories();
            this.renderMemories();
            this.modalStatus('memoryStatus', t('Forgotten.'), 'ok');
        },

        /// Shared by the message action and ?remember.
        rememberText(text, topic) {
            const entry = Store.saveMemory({
                text: String(text || '').trim(),
                topic: topic || '',
                scope: (this.conv && this.conv.workspaceId) || null,
                source: 'you'
            });
            if (!entry) return null;
            this.toastUndo(t('Remembered.'), () => {
                Store.deleteMemory(entry.id);
                this.toast(t('Forgotten.'));
            });
            return entry;
        },

        /// Nothing enters memory without the writer seeing it, with a way to undo.
        noticeMemories(text, conv) {
            if (this.settings.memoryCapture === false) return;
            const Memory = window.NymbotMemory;
            if (!Memory) return;
            const found = Memory.propose(text, conv || this.conv);
            if (!found.length) return;
            const saved = found.map(m => Store.saveMemory(m)).filter(Boolean);
            if (!saved.length) return;
            this.toastUndo(saved.length === 1
                ? t('Remembered: {what}', { what: saved[0].text })
                : t('Remembered {n} things from that.', { n: saved.length }), () => {
                for (const entry of saved) Store.deleteMemory(entry.id);
                this.toast(t('Forgotten.'));
            });
        },

        openPinned() {
            const list = $('pinnedList');
            list.innerHTML = '';
            const rows = Store.pinnedMessages();
            if (!rows.length) {
                list.appendChild(el('p', 'hint', t('Nothing saved yet. Use the star under any message.')));
            }
            for (const { conv, message } of rows) {
                const row = el('div', 'pinned-row');
                const main = el('div', 'pinned-main');
                const searchName = el('span', 'search-name', conv.title || t('New chat'));
                if (conv.title) searchName.dataset.i18nSkip = '';
                main.appendChild(searchName);
                main.appendChild(el('span', 'search-sub', MD.plain(message.content).slice(0, 180)));
                main.style.cursor = 'pointer';
                main.addEventListener('click', () => {
                    this.closeModals();
                    this.open(Store.conversation(conv.id));
                    setTimeout(() => this.jumpToMessage(message.id), 60);
                });
                row.appendChild(main);
                const actions = el('div', 'row-actions');
                const copy = el('button', 'row-btn', t('Copy'));
                copy.type = 'button';
                copy.addEventListener('click', () => this.writeClipboard(message.content));
                actions.appendChild(copy);
                const un = el('button', 'row-btn danger', t('Remove'));
                un.type = 'button';
                un.addEventListener('click', () => {
                    Store.patchMessage(conv.id, message.id, { pinned: false });
                    this.openPinned();
                    if (this.conv.id === conv.id) this.renderMessages();
                });
                actions.appendChild(un);
                row.appendChild(actions);
                list.appendChild(row);
            }
            this.openModal('modalPinned');
        },

        openSearch(term) {
            if (term != null) $('globalSearch').value = term;
            this.renderSearch();
            this.openModal('modalSearch');
            setTimeout(() => $('globalSearch').focus(), 20);
        },

        renderSearch() {
            const term = $('globalSearch').value;
            const list = $('searchList');
            list.innerHTML = '';
            if (!term.trim()) {
                list.appendChild(el('p', 'hint', t('Type to search every message on this device.')));
                return;
            }
            const rows = Store.searchAll(term, { includeArchived: $('searchArchived').checked });
            if (!rows.length) {
                list.appendChild(el('p', 'hint', t('Nothing matches that.')));
                return;
            }
            for (const hit of rows.slice(0, 120)) {
                const row = el('button', 'search-row');
                row.type = 'button';
                const main = el('div', 'search-main');
                const hitName = el('span', 'search-name', hit.conv.title || t('New chat'));
                if (hit.conv.title) hitName.dataset.i18nSkip = '';
                main.appendChild(hitName);
                main.appendChild(el('span', 'search-sub', hit.excerpt));
                row.appendChild(main);
                row.addEventListener('click', () => {
                    this.closeModals();
                    this.open(Store.conversation(hit.conv.id));
                    if (hit.message) setTimeout(() => this.jumpToMessage(hit.message.id), 60);
                });
                list.appendChild(row);
            }
        },

        jumpToMessage(id) {
            const node = this.shownNode(id);
            if (!node) return;
            node.scrollIntoView({ block: 'center' });
            node.classList.add('is-hit');
            setTimeout(() => node.classList.remove('is-hit'), 2200);
        },

        openFind() {
            $('findBar').hidden = false;
            $('findInput').focus();
            $('findInput').select();
        },

        closeFind() {
            $('findBar').hidden = true;
            $('findInput').value = '';
            $('findCount').textContent = '';
            this.findMatches = [];
            for (const n of $('messages').querySelectorAll('.is-hit')) n.classList.remove('is-hit');
        },

        runFind() {
            const term = $('findInput').value.toLowerCase().trim();
            for (const n of $('messages').querySelectorAll('.is-hit')) n.classList.remove('is-hit');
            if (!term) { this.findMatches = []; $('findCount').textContent = ''; return; }
            this.findMatches = Store.messages(this.conv.id)
                .filter(m => (m.content || '').toLowerCase().includes(term))
                .map(m => m.id);
            this.findAt = 0;
            $('findCount').textContent = this.findMatches.length
                ? t('{n} of {total}', { n: 1, total: this.findMatches.length })
                : t('none');
            if (this.findMatches.length) this.jumpToMessage(this.findMatches[0]);
        },

        stepFind(delta) {
            if (!this.findMatches.length) return;
            this.findAt = (this.findAt + delta + this.findMatches.length) % this.findMatches.length;
            $('findCount').textContent = t('{n} of {total}',
                { n: this.findAt + 1, total: this.findMatches.length });
            this.jumpToMessage(this.findMatches[this.findAt]);
        },

        openTags(target) {
            const conv = target || this.editChat();
            this.editConvId = conv.id;
            $('tagInput').value = (conv.tags || []).join(', ');
            const select = $('folderSelect');
            select.innerHTML = '';
            const none = document.createElement('option');
            none.value = '';
            none.textContent = t('No folder');
            select.appendChild(none);
            for (const folder of Store.folders()) {
                const option = document.createElement('option');
                option.value = folder.id;
                named(option, folder.name, '');
                option.selected = folder.id === conv.folderId;
                select.appendChild(option);
            }
            $('newFolder').value = '';
            this.modalStatus('tagStatus', '');
            this.openModal('modalTags');
        },

        saveTags() {
            const tags = $('tagInput').value.split(',').map(x => x.trim()).filter(Boolean);
            this.patchChat(this.editChat(), {
                tags,
                folderId: $('folderSelect').value || null
            });
            this.renderList();
            this.closeModals();
            this.toast(t('Saved.'));
        },

        createFolder() {
            const name = $('newFolder').value.trim();
            if (!name) return;
            const folder = Store.saveFolder({ name });
            const typed = $('tagInput').value;
            this.openTags();
            $('tagInput').value = typed;
            $('folderSelect').value = folder.id;
            this.modalStatus('tagStatus', t('Folder created.'), 'ok');
        },

        openStats(target) {
            const conv = target || this.conv;
            const msgs = Store.messages(conv.id);
            const grid = $('statGrid');
            grid.innerHTML = '';
            const mine = msgs.filter(m => m.role === 'self').length;
            const theirs = msgs.filter(m => m.role === 'bot').length;
            const spentHere = (pro) => msgs.filter(m => m.role === 'bot' && !!m.pro === pro)
                .reduce((n, m) => n + (m.cost || 0), 0);
            const words = msgs.reduce((n, m) => n + MD.plain(m.content).split(/\s+/).filter(Boolean).length, 0);
            const usage = Store.usage();
            const capLine = Caps.usedLine(conv, this.models);
            const cells = [
                [String(mine), t('Messages sent')],
                [String(theirs), t('Replies')],
                [creditAmount(spentHere(false)), t('Standard credits spent here')],
                [creditAmount(spentHere(true)), t('Pro credits spent here')],
                ...(capLine ? [[capLine, t('Spending cap')]] : []),
                [String(words), t('Words exchanged')],
                [creditAmount(Number(usage.standard) || 0), t('Standard credits spent on this device')],
                [creditAmount(Number(usage.pro) || 0), t('Pro credits spent on this device')],
                [String(usage.replies), t('Replies on this device')]
            ];
            for (const [value, label] of cells) {
                const cell = el('div', 'stat-cell');
                cell.appendChild(el('strong', null, value));
                cell.appendChild(el('span', null, label));
                grid.appendChild(cell);
            }
            this.openModal('modalStats');
        },

        openAppearance() {
            const s = this.settings;
            $('setTheme').value = s.theme || 'system';
            $('setDensity').value = s.density || 'comfortable';
            $('setFont').value = String(s.fontScale || 1);
            $('setGrouping').value = s.sidebarGrouping || 'date';
            $('setBubbles').checked = s.bubbles !== false;
            $('setAvatars').checked = s.avatars !== false;
            $('setTimestamps').checked = s.timestamps !== false;
            $('setTypewriter').checked = !!s.typewriter;
            $('setReasoning').checked = !!s.showReasoningByDefault;
            $('setMono').checked = !!s.monospaceReplies;
            $('setLineNumbers').checked = !!s.lineNumbers;
            $('setCodeWrap').checked = !!s.codeWrap;
            $('setMotion').checked = !!s.reduceMotion;
            $('setEnter').checked = s.sendOnEnter !== false;
            $('setEnterTouch').checked = !!s.enterToSendOnMobile;
            $('setEnterTouchField').hidden = !this.touchTyping();
            $('setEstimate').checked = s.showTokenEstimate !== false;
            $('setSound').checked = !!s.soundOnReply;
            $('setHaptic').checked = !!s.hapticOnReply;
            $('setAutoSpeak').checked = !!s.autoSpeak;
            $('replyNotifyField').hidden = !Notify.supported();
            $('setReplyNotify').checked = s.replyNotify !== false && Notify.permission() !== 'denied';
            const events = Object.assign({ done: true, failed: true, waiting: true, paused: true, schedule: true, pr: true, minSeconds: 0 }, s.notify || {});
            $('setNotifyDone').checked = events.done !== false;
            $('setNotifyFailed').checked = events.failed !== false;
            $('setNotifyWaiting').checked = events.waiting !== false;
            $('setNotifyPaused').checked = events.paused !== false;
            $('setNotifySchedule').checked = events.schedule !== false;
            $('setNotifyPr').checked = events.pr !== false;
            $('setNotifyMin').value = String([0, 30, 120].includes(Number(events.minSeconds)) ? Number(events.minSeconds) : 0);
            $('notifyEvents').hidden = !$('setReplyNotify').checked;
            $('setReplyNotify').onchange = () => { $('notifyEvents').hidden = !$('setReplyNotify').checked; };
            $('setAiConsent').checked = window.NymbotAiConsent.allowed();
            $('setAiConsent').onchange = () => {
                const on = $('setAiConsent').checked;
                window.NymbotAiConsent.set(on);
                if (!on) {
                    this.closeModals();
                    this.showAiConsent();
                }
            };
            $('setRate').value = String(s.speechRate || 1);
            $('setAutoDelete').value = String(s.autoDeleteDays || 0);
            $('setAutoContinue').value = String(s.autoContinue || 0);
            $('setBackground').checked = s.backgroundJobs !== false;
            $('setServerSchedules').checked = s.serverSchedules === true;
            $('setScheduleDailyCap').value = String(Background ? Background.dailyCap(this) : 50);
            $('setProgress').checked = s.showProgress !== false;
            $('setMaxRuns').value = String(Chat.validRuns(s.maxRuns) || Api.RUN_LIMIT);
            $('setWhenDone').value = GitRun.whenDoneFor(null, s);
            $('setPrWatch').value = PrWatch && !PrWatch.watchDefault(s) ? 'off' : 'on';
            $('setPrFix').value = PrWatch ? PrWatch.fixMode(s) : 'ask';
            $('setPrFixCap').value = String(PrWatch ? PrWatch.fixCap(s) : 20);
            const policy = s.policy || {};
            $('setPolicyRead').value = policy.readOnlyTools === 'allow' ? 'allow' : 'ask';
            $('setPolicyRuns').value = policy.serverRuns === 'allow' ? 'allow' : 'ask';
            $('setPolicyPlan').value = ['always', 'never'].includes(policy.planFirst) ? policy.planFirst : 'changing';
            $('setNotices').checked = s.notices !== false;
            $('setSync').checked = s.sync !== false;
            this.renderVoices();
            this.renderLanguages();
            $('voiceFields').hidden = !Speech.canSpeak();
            this.modalStatus('appearanceStatus', '');
            this.openModal('modalAppearance');
        },

        renderVoices() {
            const select = $('setVoice');
            select.innerHTML = '';
            const voices = Speech.voices();
            const none = document.createElement('option');
            none.value = '';
            none.textContent = t('Default voice');
            select.appendChild(none);
            for (const v of voices) {
                const option = document.createElement('option');
                option.value = v.voiceURI;
                option.textContent = `${v.name} (${v.lang})`;
                option.selected = v.voiceURI === this.settings.voiceUri;
                select.appendChild(option);
            }
        },

        readAppearance() {
            const notifyWas = this.settings.replyNotify !== false;
            const schedulesWere = this.settings.serverSchedules === true;
            const schedulesOn = $('setServerSchedules').checked;
            const dailyWas = Background ? Background.dailyCap(this) : null;
            const bgWas = this.settings.backgroundJobs;
            const bgOn = $('setBackground').checked;
            const notifyOn = $('setReplyNotify').checked;
            if (notifyOn !== notifyWas) Notify.settingChanged(notifyOn);
            if (notifyOn && Notify.permission() === 'denied') {
                this.toast(t('Notifications are blocked for this site. Allow them in your browser settings.'));
            }
            this.saveSettings({
                theme: $('setTheme').value,
                density: $('setDensity').value,
                fontScale: Number($('setFont').value) || 1,
                sidebarGrouping: $('setGrouping').value,
                bubbles: $('setBubbles').checked,
                avatars: $('setAvatars').checked,
                timestamps: $('setTimestamps').checked,
                typewriter: $('setTypewriter').checked,
                showReasoningByDefault: $('setReasoning').checked,
                monospaceReplies: $('setMono').checked,
                lineNumbers: $('setLineNumbers').checked,
                codeWrap: $('setCodeWrap').checked,
                reduceMotion: $('setMotion').checked,
                sendOnEnter: $('setEnter').checked,
                enterToSendOnMobile: $('setEnterTouch').checked,
                showTokenEstimate: $('setEstimate').checked,
                soundOnReply: $('setSound').checked,
                hapticOnReply: $('setHaptic').checked,
                autoSpeak: $('setAutoSpeak').checked,
                replyNotify: notifyOn,
                notify: Object.assign({}, this.settings.notify || {}, {
                    done: $('setNotifyDone').checked,
                    failed: $('setNotifyFailed').checked,
                    waiting: $('setNotifyWaiting').checked,
                    paused: $('setNotifyPaused').checked,
                    schedule: $('setNotifySchedule').checked,
                    pr: $('setNotifyPr').checked,
                    minSeconds: [0, 30, 120].includes(Number($('setNotifyMin').value)) ? Number($('setNotifyMin').value) : 0
                }),
                voiceUri: $('setVoice').value || null,
                speechRate: Number($('setRate').value) || 1,
                autoDeleteDays: Number($('setAutoDelete').value) || 0,
                autoContinue: Number($('setAutoContinue').value) || 0,
                backgroundJobs: bgOn ? (bgWas === false ? true : bgWas) : false,
                serverSchedules: schedulesOn,
                scheduleDailyCap: Background ? Background.capOf($('setScheduleDailyCap').value) : 50,
                showProgress: $('setProgress').checked,
                maxRuns: Chat.validRuns($('setMaxRuns').value) || Api.RUN_LIMIT,
                whenDone: this.pickedWhenDone($('setWhenDone').value),
                prWatch: $('setPrWatch').value !== 'off',
                prFix: ['off', 'ask', 'auto'].includes($('setPrFix').value) ? $('setPrFix').value : 'ask',
                prFixCap: PrWatch ? PrWatch.fixCap({ prFixCap: $('setPrFixCap').value }) : 20,
                policy: {
                    readOnlyTools: $('setPolicyRead').value === 'allow' ? 'allow' : 'ask',
                    serverRuns: $('setPolicyRuns').value === 'allow' ? 'allow' : 'ask',
                    planFirst: ['always', 'never'].includes($('setPolicyPlan').value) ? $('setPolicyPlan').value : 'changing'
                },
                notices: $('setNotices').checked,
                sync: $('setSync').checked
            });
            if (schedulesWere && !schedulesOn) this.clearServerSchedules();
            else if (Background && schedulesOn && Background.dailyCap(this) !== dailyWas) Background.recap(this).catch(() => { });
            this.refreshNotices(true);
            // Turning it off stops writing and leaves server data for other devices.
            if (this.settings.sync !== false) this.startSync();
            this.renderList();
            this.renderMessages();
            this.refreshToolbar();
        },

        openPolicy() {
            const conv = this.conv;
            if (!conv) return;
            const own = conv.policy || {};
            const pick = (v) => (v === 'allow' || v === 'ask') ? v : '';
            $('chatPolicyRead').value = pick(own.readOnlyTools);
            $('chatPolicyRuns').value = pick(own.serverRuns);
            $('chatPolicyPlan').value = ['always', 'changing', 'never'].includes(own.planFirst) ? own.planFirst : '';
            this.closeChatMenu();
            this.openModal('modalPolicy');
        },

        savePolicy() {
            const conv = this.conv;
            if (!conv) return;
            const policy = {};
            const read = $('chatPolicyRead').value;
            const runs = $('chatPolicyRuns').value;
            if (read === 'allow' || read === 'ask') policy.readOnlyTools = read;
            if (runs === 'allow' || runs === 'ask') policy.serverRuns = runs;
            const plan = $('chatPolicyPlan').value;
            if (['always', 'changing', 'never'].includes(plan)) policy.planFirst = plan;
            this.conv = this.patchChat(conv, { policy: Object.keys(policy).length ? policy : null }) || this.conv;
            this.closeModals();
            this.toast(t('Saved.'));
        },

        openShortcuts() {
            const list = $('shortcutList');
            list.innerHTML = '';
            for (const s of shortcuts()) {
                const row = el('div', 'shortcut-row');
                const keys = el('span', 'shortcut-keys');
                for (const k of s.keys) keys.appendChild(el('kbd', null, k));
                row.appendChild(keys);
                row.appendChild(el('span', null, s.what));
                list.appendChild(row);
            }
            this.openModal('modalShortcuts');
        },

        openArtifact(id) {
            const entry = Artifacts.get(this.conv.id, id);
            if (!entry) return;
            this.keepArtifactEdits();
            const shown = Artifacts.get(this.conv.id, id) || entry;
            this.artifactFrom = null;
            this.artifactReadOnly(false);
            this.artifact = shown;
            this.artifactConv = this.conv.id;
            $('artifactTitle').value = shown.title;
            $('artifactLang').textContent = shown.lang || 'text';
            $('artifactBody').value = shown.body;
            $('artifactSave').hidden = true;
            this.modalStatus('artifactStatus', '');
            $('artifactPanel').hidden = false;
            document.querySelector('.shell').classList.add('has-artifact');
            this.setArtifactTab(Artifacts.previewable(entry.lang) ? 'preview' : 'source');
            this.renderArtifactStrip();
        },

        keepArtifactEdits() {
            const entry = this.artifact;
            const body = $('artifactBody').value;
            if (!entry || entry.attachment || !this.artifactConv || $('artifactSave').hidden || body === entry.body) return;
            $('artifactSave').hidden = true;
            const saved = Artifacts.update(this.artifactConv, entry.id, body);
            if (saved) this.toast(t('Saved as version {n}.', { n: (saved.versions || []).length }));
        },

        openAttachment(a) {
            if (!a || a.kind !== 'text' || typeof a.text !== 'string') return;
            this.keepArtifactEdits();
            const active = document.activeElement;
            const name = String(a.name || t('Pasted text'));
            this.clearPreview('artifactFrame');
            this.artifactFrom = { node: active && active !== document.body ? active : null, id: String(a.id || '') };
            this.artifact = { id: 'attachment:' + String(a.id || ''), title: name, lang: a.lang || '', body: a.text, attachment: true };
            this.artifactReadOnly(true);
            $('artifactTitle').value = name;
            $('artifactLang').textContent = a.lang || 'text';
            $('artifactBody').value = a.text;
            this.modalStatus('artifactStatus', '');
            $('artifactPanel').hidden = false;
            document.querySelector('.shell').classList.add('has-artifact');
            this.setArtifactTab('preview');
            const reader = $('artifactReader');
            reader.tabIndex = -1;
            reader.focus({ preventScroll: true });
        },

        artifactReadOnly(on) {
            $('artifactTitle').readOnly = on;
            $('artifactBody').readOnly = on;
            $('artifactSave').hidden = true;
            const tabs = document.querySelector('.artifact-tabs');
            if (tabs) tabs.hidden = on;
            for (const b of document.querySelectorAll('#artifactPanel [data-act="artifact-export"]')) b.hidden = on;
        },

        closeArtifact() {
            this.keepArtifactEdits();
            const from = this.artifactFrom;
            this.artifactFrom = null;
            this.artifact = null;
            this.artifactReadOnly(false);
            $('artifactPanel').hidden = true;
            this.clearPreview('artifactFrame');
            document.querySelector('.shell').classList.remove('has-artifact');
            this.renderArtifactStrip();
            if (!from) return;
            let back = from.node && from.node.isConnected ? from.node : null;
            if (!back && from.id) back = document.querySelector('button[data-attachment-id="' + CSS.escape(from.id) + '"]');
            if (back) back.focus();
        },

        setArtifactTab(tab) {
            const entry = this.artifact;
            if (!entry) return;
            const canPreview = !!entry.attachment || Artifacts.previewable(entry.lang);
            this.artifactTab = (tab === 'preview' && !canPreview) ? 'source' : tab;
            for (const b of document.querySelectorAll('.artifact-tabs .pill')) {
                b.classList.toggle('is-active', b.dataset.tab === this.artifactTab);
                b.hidden = b.dataset.tab === 'preview' && !canPreview;
            }
            $('artifactPreview').hidden = this.artifactTab !== 'preview';
            $('artifactSource').hidden = this.artifactTab !== 'source';
            $('artifactVersions').hidden = this.artifactTab !== 'versions';
            if (this.artifactTab === 'preview') this.renderArtifactPreview();
            if (this.artifactTab === 'versions') this.renderArtifactVersions();
        },

        renderArtifactPreview() {
            const entry = this.artifact;
            if (!entry) return;
            const lang = (entry.lang || '').toLowerCase();
            const frame = $('artifactFrame');
            const reader = $('artifactReader');
            if (entry.attachment) {
                frame.hidden = true;
                reader.hidden = false;
                reader.innerHTML = '';
                const pre = el('pre', 'code attachment-view');
                const code = document.createElement('code');
                const HL = window.NymbotHighlight;
                if (HL && entry.body.length <= VIEW_HIGHLIGHT_MAX) code.innerHTML = HL.highlight(entry.body, entry.lang);
                else code.textContent = entry.body;
                pre.appendChild(code);
                reader.appendChild(pre);
                return;
            }
            if (lang === 'markdown' || lang === 'md') {
                frame.hidden = true;
                reader.hidden = false;
                reader.innerHTML = MD.render(entry.body, {
                    wrap: this.settings.codeWrap,
                    lineNumbers: this.settings.lineNumbers
                });
                return;
            }
            reader.hidden = true;
            frame.hidden = false;
            this.showPreview('artifactFrame', lang === 'svg'
                ? `<link rel="stylesheet" href="${location.origin}/app/css/svg-frame.css"><body>${entry.body}</body>`
                : entry.body);
        },

        showPreview(id, html) {
            const old = $(id);
            if (!old) return null;
            const frame = old.cloneNode(false);
            frame.removeAttribute('srcdoc');
            this._previewWaits = this._previewWaits || {};
            if (this._previewWaits[id]) window.removeEventListener('message', this._previewWaits[id]);
            const ready = (e) => {
                if (e.source !== frame.contentWindow || (e.origin && e.origin !== 'null') || !e.data || e.data.type !== 'nymbot-preview-ready') return;
                window.removeEventListener('message', ready);
                if (this._previewWaits[id] === ready) delete this._previewWaits[id];
                frame.contentWindow.postMessage({ type: 'nymbot-preview', html: String(html || '') }, '*');
            };
            this._previewWaits[id] = ready;
            window.addEventListener('message', ready);
            frame.src = '/app/preview.html';
            old.replaceWith(frame);
            return frame;
        },

        clearPreview(id) {
            const old = $(id);
            if (!old) return;
            this._previewWaits = this._previewWaits || {};
            if (this._previewWaits[id]) {
                window.removeEventListener('message', this._previewWaits[id]);
                delete this._previewWaits[id];
            }
            const frame = old.cloneNode(false);
            frame.removeAttribute('src');
            frame.removeAttribute('srcdoc');
            old.replaceWith(frame);
        },

        renderArtifactVersions() {
            const entry = this.artifact;
            if (!entry) return;
            const list = $('versionList');
            list.innerHTML = '';
            const versions = (entry.versions || []).slice().reverse();
            versions.forEach((v, i) => {
                const at = versions.length - i;
                const row = el('div', 'version-row' + (i === 0 ? ' is-current' : ''));
                const main = el('div', 'version-main');
                main.appendChild(el('span', 'version-name', t('Version {n}', { n: at })));
                main.appendChild(el('span', 'version-sub',
                    `${this.dayLabel(v.at)} ${this.timeLabel(v.at)} · `
                    + t('{n} lines', { n: String(v.body || '').split('\n').length })));
                row.appendChild(main);
                if (i !== 0) {
                    const back = el('button', 'row-btn', t('Restore'));
                    back.type = 'button';
                    back.addEventListener('click', () => {
                        const index = (entry.versions || []).length - 1 - i;
                        const updated = Artifacts.revert(this.conv.id, entry.id, index);
                        if (updated) {
                            this.artifact = updated;
                            $('artifactBody').value = updated.body;
                            this.renderArtifactVersions();
                            this.toast(t('Restored.'));
                        }
                    });
                    row.appendChild(back);
                }
                list.appendChild(row);
            });
            if (!versions.length) list.appendChild(el('p', 'hint', t('No versions yet.')));
        },

        saveArtifact() {
            const entry = this.artifact;
            if (!entry || entry.attachment) return;
            const updated = Artifacts.update(this.conv.id, entry.id, $('artifactBody').value);
            if (!updated) return;
            this.artifact = updated;
            $('artifactSave').hidden = true;
            this.modalStatus('artifactStatus',
                t('Saved as version {n}.', { n: (updated.versions || []).length }), 'ok');
            this.renderMessages();
            if (this.artifactTab === 'preview') this.renderArtifactPreview();
        },

        renderArtifactStrip() {
            const made = Artifacts.all(this.conv.id);
            const chip = $('chipArtifacts');
            chip.hidden = made.length === 0;
            // Made files count as a setting in force, so the chip sorts with the active ones.
            chip.classList.toggle('is-active', made.length > 0);
            chip.querySelector('.chip-label').textContent = made.length === 1
                ? t('1 artifact')
                : t('{n} artifacts', { n: made.length });
            this.groupChips();
        },

        openArtifactList() {
            const made = Artifacts.all(this.conv.id).slice().reverse();
            const list = $('artifactList');
            list.innerHTML = '';
            if (!made.length) {
                list.appendChild(el('p', 'hint',
                    t('Nothing yet. A reply with a whole file in it lands here.')));
            }
            for (const a of made) {
                const row = el('div', 'repo-row');
                const main = el('div', 'repo-main');
                main.appendChild(named(el('span', 'repo-name'), a.title, ''));
                main.appendChild(el('span', 'repo-sub', [
                    a.lang || 'text',
                    t('{n} lines', { n: a.body.split('\n').length }),
                    t('v{n}', { n: (a.versions || []).length })
                ].join(' · ')));
                main.style.cursor = 'pointer';
                main.addEventListener('click', () => {
                    this.closeModals();
                    this.openArtifact(a.id);
                });
                row.appendChild(main);
                const actions = el('div', 'row-actions');
                const open = el('button', 'row-btn', t('Open'));
                open.type = 'button';
                open.addEventListener('click', () => {
                    this.closeModals();
                    this.openArtifact(a.id);
                });
                actions.appendChild(open);
                const del = el('button', 'row-btn danger', t('Delete'));
                del.type = 'button';
                del.addEventListener('click', () => {
                    Artifacts.remove(this.conv.id, a.id);
                    if (this.artifact && this.artifact.id === a.id) this.closeArtifact();
                    this.openArtifactList();
                    this.renderArtifactStrip();
                    this.renderMessages();
                });
                actions.appendChild(del);
                row.appendChild(actions);
                list.appendChild(row);
            }
            this.openModal('modalArtifacts');
        },

        renderMenuCounts() {
            const show = (id, n) => {
                const node = $(id);
                if (node) node.textContent = n ? String(n) : '';
            };
            show('workspaceCount', Store.workspaces().length);
            show('botCount', Bots.all().length);
            show('scheduleCount', Store.schedules().filter(s => s.enabled).length);
            if (!this._artifactWatch) {
                this._artifactWatch = true;
                this._artifactCountStale = true;
                Store.watch((key) => {
                    if (key === 'conversations' || String(key).startsWith('artifacts_')) {
                        this._artifactCountStale = true;
                    }
                    if (key === 'workspaces' || key === 'bots' || key === 'schedules') {
                        queueMicrotask(() => this.renderMenuCounts());
                    }
                });
            }
            if (!this._artifactCountStale || this._artifactCountPending) return;
            this._artifactCountPending = true;
            const run = () => {
                this._artifactCountPending = false;
                this._artifactCountStale = false;
                show('artifactCount', this.artifactIndex().length);
            };
            if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 2000 });
            else setTimeout(run, 300);
        },

        updateConvFade() {
            const list = $('convList');
            const fade = $('convFade');
            if (!list || !fade) return;
            if (!this._convFadeWired) {
                this._convFadeWired = true;
                list.addEventListener('scroll', () => this.updateConvFade(), { passive: true });
                if (window.ResizeObserver) new ResizeObserver(() => this.updateConvFade()).observe(list);
                window.addEventListener('resize', () => this.updateConvFade());
                window.addEventListener('resize', () => this.railFadeSoon());
                window.addEventListener('resize', () => { const node = $('toast'); if (node && !node.hidden) this.placeToast(node); });
                const rail = $('toolbarRail');
                if (rail) rail.addEventListener('scroll', () => this.railFade(), { passive: true });
            }
            const left = list.scrollHeight - list.scrollTop - list.clientHeight;
            fade.classList.toggle('is-visible', list.clientHeight > 0 && left > 2);
        },

        artifactKind(lang) {
            const l = String(lang || '').toLowerCase();
            if (['html', 'htm', 'svg', 'xml'].includes(l)) return 'page';
            if (['markdown', 'md', 'txt', 'text', ''].includes(l)) return 'doc';
            if (['json', 'csv', 'tsv', 'yaml', 'yml', 'toml', 'sql'].includes(l)) return 'data';
            return 'code';
        },

        artifactIndex() {
            const rows = [];
            for (const conv of Store.conversations()) {
                if (conv.ephemeral || Store._ghosts.has(conv.id)) continue;
                const list = Store.read('artifacts_' + conv.id, []);
                if (!Array.isArray(list)) continue;
                for (const a of list) {
                    if (a && a.id) rows.push({ a, conv, kind: this.artifactKind(a.lang) });
                }
            }
            const when = (a) => a.updatedAt || a.createdAt || 0;
            return rows.sort((x, y) => when(y.a) - when(x.a));
        },

        openArtifactLibrary() {
            this.artifactLibrary = { rows: this.artifactIndex(), kind: 'all', limit: 100 };
            this._artifactCountStale = false;
            $('artifactCount').textContent = this.artifactLibrary.rows.length
                ? String(this.artifactLibrary.rows.length) : '';
            const search = $('artifactLibrarySearch');
            if (!this._artifactLibraryWired) {
                this._artifactLibraryWired = true;
                search.addEventListener('input', () => {
                    if (this.artifactLibrary) this.artifactLibrary.limit = 100;
                    this.renderArtifactLibrary();
                });
                search.addEventListener('keydown', (e) => {
                    if (e.key !== 'ArrowDown') return;
                    const first = $('artifactLibraryList').querySelector('.artifact-open');
                    if (first) { e.preventDefault(); first.focus(); }
                });
                $('artifactLibraryList').addEventListener('keydown', (e) => this.artifactLibraryKey(e));
            }
            search.value = '';
            this.setArtifactLibraryKind('all');
            this.openModal('modalArtifactLibrary');
        },

        setArtifactLibraryKind(kind) {
            if (!this.artifactLibrary) return;
            this.artifactLibrary.kind = kind;
            this.artifactLibrary.limit = 100;
            for (const pill of document.querySelectorAll('#artifactLibraryKinds [data-kind]')) {
                const on = pill.dataset.kind === kind;
                pill.classList.toggle('is-active', on);
                pill.setAttribute('aria-pressed', on ? 'true' : 'false');
            }
            this.renderArtifactLibrary();
        },

        artifactLibraryMatches() {
            const lib = this.artifactLibrary;
            if (!lib) return [];
            const term = ($('artifactLibrarySearch').value || '').trim().toLowerCase();
            return lib.rows.filter((row) => {
                if (lib.kind !== 'all' && row.kind !== lib.kind) return false;
                if (!term) return true;
                return String(row.a.title || '').toLowerCase().includes(term)
                    || String(row.a.lang || '').toLowerCase().includes(term)
                    || String(row.conv.title || '').toLowerCase().includes(term)
                    || String(row.a.body || '').toLowerCase().includes(term);
            });
        },

        renderArtifactLibrary() {
            const lib = this.artifactLibrary;
            const list = $('artifactLibraryList');
            if (!lib || !list) return;
            list.innerHTML = '';
            const matches = this.artifactLibraryMatches();
            $('artifactLibraryStatus').textContent = !lib.rows.length
                ? t('Nothing yet. A reply with a whole file in it lands here.')
                : matches.length === 1 ? t('1 artifact') : t('{n} artifacts', { n: matches.length });
            if (lib.rows.length && !matches.length) {
                list.appendChild(el('p', 'hint', t('Nothing matches that.')));
            }
            for (const row of matches.slice(0, lib.limit)) list.appendChild(this.artifactLibraryRow(row));
            if (matches.length > lib.limit) {
                const more = el('button', 'btn btn-small artifact-more', t('Show more'));
                more.type = 'button';
                more.addEventListener('click', () => {
                    lib.limit += 100;
                    this.renderArtifactLibrary();
                });
                list.appendChild(more);
            }
        },

        artifactLibraryRow({ a, conv }) {
            const row = el('div', 'repo-row artifact-row');
            row.setAttribute('role', 'listitem');
            row.dataset.artifact = a.id;
            row.dataset.conv = conv.id;
            const main = el('div', 'repo-main');
            const open = el('button', 'artifact-open');
            open.type = 'button';
            open.appendChild(named(el('span', 'repo-name'), a.title, t('Untitled')));
            const lines = String(a.body || '').split('\n').length;
            const sub = el('span', 'repo-sub', [
                a.lang || 'text',
                t('{n} lines', { n: lines }),
                conv.title || t('New chat'),
                this.dayLabel(a.updatedAt || a.createdAt || Date.now())
            ].join(' · '));
            if (conv.anon) sub.appendChild(el('span', 'conv-badge', t('Anon')));
            open.appendChild(sub);
            open.setAttribute('aria-label', t('Open {title} from {chat}', {
                title: a.title || t('Untitled'), chat: conv.title || t('New chat')
            }));
            open.addEventListener('click', () => this.openLibraryArtifact(conv.id, a.id));
            main.appendChild(open);
            row.appendChild(main);
            const actions = el('div', 'row-actions');
            const button = (label, act, run) => {
                const b = el('button', 'row-btn', label);
                b.type = 'button';
                b.dataset.libraryAct = act;
                b.setAttribute('aria-label', label + ': ' + (a.title || t('Untitled')));
                b.addEventListener('click', run);
                actions.appendChild(b);
            };
            button(t('Copy'), 'copy', () => this.writeClipboard(a.body || ''));
            button(t('Download'), 'download', () => {
                Exporter.download(Artifacts.fileName(a), 'text/plain', a.body || '');
            });
            button(t('Go to chat'), 'chat', () => this.goToArtifactChat(conv.id, a.messageId));
            row.appendChild(actions);
            return row;
        },

        artifactLibraryKey(e) {
            const buttons = [...$('artifactLibraryList').querySelectorAll('.artifact-open')];
            if (!buttons.length) return;
            const row = e.target.closest('.artifact-row');
            const at = row ? buttons.indexOf(row.querySelector('.artifact-open')) : -1;
            let next = null;
            if (e.key === 'ArrowDown') next = buttons[Math.min(buttons.length - 1, at + 1)];
            else if (e.key === 'ArrowUp') {
                if (at <= 0) { e.preventDefault(); $('artifactLibrarySearch').focus(); return; }
                next = buttons[at - 1];
            } else if (e.key === 'Home') next = buttons[0];
            else if (e.key === 'End') next = buttons[buttons.length - 1];
            if (!next) return;
            e.preventDefault();
            next.focus();
            next.scrollIntoView({ block: 'nearest' });
        },

        openLibraryArtifact(convId, id) {
            const conv = Store.conversation(convId);
            if (!conv) { this.toast(t('That chat is gone.')); return; }
            this.closeModals({ keepFocus: true });
            if (!this.conv || this.conv.id !== conv.id) this.open(conv);
            this.openArtifact(id);
        },

        goToArtifactChat(convId, messageId) {
            const conv = Store.conversation(convId);
            if (!conv) { this.toast(t('That chat is gone.')); return; }
            this.closeModals({ keepFocus: true });
            this.open(conv);
            if (messageId) setTimeout(() => this.jumpToMessage(messageId), 60);
        },

        /// Undo restores each touched path from the commit the branch stood on before the run.
        checkpointCard(m) {
            const mark = m.checkpoint;
            const marks = [mark].concat(Array.isArray(mark.also) ? mark.also : []).filter(x => x && x.repo);
            const withPaths = marks.filter(x => (x.paths || []).length);
            const pending = withPaths.filter(x => !x.undone);
            const card = el('div', 'checkpoint-card' + (withPaths.length && !pending.length ? ' is-undone' : ''));
            for (const x of marks) {
                const head = el('div', 'checkpoint-head');
                head.appendChild(Icons.node('branch', { size: 13 }));
                head.appendChild(el('span', 'checkpoint-repo', x.repo + (x.branch ? ' · ' + x.branch : '')));
                card.appendChild(head);
                const bits = [];
                if ((x.paths || []).length) {
                    bits.push(x.paths.length === 1
                        ? t('1 file changed')
                        : t('{n} files changed', { n: x.paths.length }));
                }
                for (const name of x.branches || []) bits.push(t('branch {name}', { name }));
                if ((x.pulls || []).length) {
                    bits.push(x.pulls.length === 1
                        ? t('1 pull request')
                        : t('{n} pull requests', { n: x.pulls.length }));
                }
                if (bits.length) card.appendChild(el('div', 'checkpoint-what', bits.join(' · ')));
                if ((x.paths || []).length) card.appendChild(el('div', 'checkpoint-paths', x.paths.join(', ')));
                if (x.undone && marks.length > 1) card.appendChild(el('div', 'checkpoint-note', t('Put back.')));
            }
            const jobs = GitRun.jobsOf(mark);
            const conv = this.conv;
            for (const job of jobs) {
                card.appendChild(GitRun.branchChip(job, {
                    provider: job.provider,
                    watch: PrWatch ? PrWatch.chipOptions(conv, job) : null,
                    onAction: (act, button) => this.branchAction(m, job, act, button)
                }));
            }
            for (const pr of GitRun.openPulls(mark)) {
                const row = el('div', 'staged-actions');
                const prJob = { repo: pr.repo, branch: pr.branch, pull: { number: pr.number, url: pr.url } };
                const prWatch = PrWatch ? PrWatch.chipOptions(conv, prJob) : null;
                if (prWatch) {
                    const live = PrWatch.liveText(prWatch.live);
                    if (live) card.appendChild(el('div', 'branch-chip-state branch-chip-live', '#' + pr.number + ' · ' + live));
                    const watchBtn = el('button', 'btn btn-small btn-ghost', prWatch.on ? t('Stop watching PR #{n}', { n: pr.number }) : t('Watch PR #{n}', { n: pr.number }));
                    watchBtn.type = 'button';
                    watchBtn.dataset.act = 'pull-watch';
                    watchBtn.dataset.pull = String(pr.number);
                    watchBtn.setAttribute('aria-pressed', prWatch.on ? 'true' : 'false');
                    watchBtn.addEventListener('click', () => PrWatch.toggle(this, conv, m, prJob, watchBtn));
                    row.appendChild(watchBtn);
                }
                const close = el('button', 'btn btn-small btn-ghost', t('Close PR #{n}', { n: pr.number }));
                close.type = 'button';
                close.dataset.act = 'pull-close';
                close.dataset.pull = String(pr.number);
                close.addEventListener('click', () => this.closeRecordedPull(m, pr, close));
                row.appendChild(close);
                card.appendChild(row);
            }
            if (jobs.length && !withPaths.length) return card;
            if (withPaths.length && !pending.length) {
                card.appendChild(el('div', 'checkpoint-note', t('Put back.')));
                return card;
            }
            const undo = GitRun.undoMarks(mark);
            if (!undo.length) {
                card.appendChild(el('div', 'checkpoint-note',
                    t('This one cannot be undone from here — no commit was recorded to read the old files back from.')));
                return card;
            }
            const button = el('button', 'btn btn-small', t('Undo these changes'));
            button.type = 'button';
            button.dataset.act = 'checkpoint-undo';
            button.addEventListener('click', () => this.revertCheckpoint(m, button));
            card.appendChild(button);
            if (marks.some(x => (x.branches || []).length || (x.pulls || []).length)) {
                card.appendChild(el('div', 'checkpoint-note',
                    t('Files only. A branch or pull request it opened is left where it is.')));
            }
            for (const x of pending.filter(x => !undo.includes(x))) {
                card.appendChild(el('div', 'checkpoint-note',
                    t('{repo} cannot be put back from here: no commit was recorded to read its old files back from.', { repo: x.repo })));
            }
            return card;
        },

        patchMark(convId, m, fix) {
            const fresh = Store.messages(convId).find(x => x.id === m.id) || m;
            const mark = fresh.checkpoint;
            if (!mark) return;
            const next = fix(mark, true) || mark;
            if (Array.isArray(mark.also)) next.also = mark.also.map(x => fix(x, false) || x);
            Store.patchMessage(convId, m.id, { checkpoint: next });
            this.replaceMessage(Store.messages(convId).find(x => x.id === m.id) || m);
        },

        async closeRecordedPull(m, pr, button) {
            const conv = this.conv;
            const convId = conv.id;
            const ok = await this.ask({
                title: t('Close pull request'),
                body: t('Close pull request #{n} in {repo} without merging? Only if it is still open on {branch}. The branch stays, and it can be reopened on the forge.',
                    { n: pr.number, repo: pr.repo, branch: pr.branch }),
                confirm: t('Close it'),
                danger: true
            });
            if (!ok) return;
            if (button) button.disabled = true;
            const mark = (x) => Object.assign({}, x, { prs: (x.prs || []).map(p => Number(p.number) === pr.number ? Object.assign({}, p, { closed: true }) : p) });
            try {
                await this.working(() => Chat.branchOp(conv, pr.repo, 'close', { branch: pr.branch, sha: '', pull: { number: pr.number } }));
                this.patchMark(convId, m, (x) => x.repo === pr.repo ? mark(x) : x);
                this.note(t('Closed pull request #{n}.', { n: pr.number }), convId);
            } catch (e) {
                if (button) button.disabled = false;
                if (e && e.merged) {
                    this.patchMark(convId, m, (x) => x.repo === pr.repo
                        ? Object.assign({}, x, { prs: (x.prs || []).map(p => Number(p.number) === pr.number ? Object.assign({}, p, { merged: true }) : p) }) : x);
                }
                this.note((e && e.message) || t('The forge could not be reached.'), convId);
            }
        },

        patchJob(convId, m, branch, patch) {
            const fresh = Store.messages(convId).find(x => x.id === m.id) || m;
            const mark = fresh.checkpoint;
            if (!mark) return;
            const fix = (x) => x && x.job && x.job.branch === branch ? Object.assign({}, x, { job: Object.assign({}, x.job, patch) }) : x;
            const next = fix(mark);
            if (Array.isArray(mark.also)) next.also = mark.also.map(fix);
            Store.patchMessage(convId, m.id, { checkpoint: next });
            this.replaceMessage(Store.messages(convId).find(x => x.id === m.id) || m);
        },

        async branchAction(m, job, act, button) {
            const conv = this.conv;
            const convId = conv.id;
            if (act === 'branch-watch') {
                if (PrWatch) await PrWatch.toggle(this, conv, m, job, button);
                return;
            }
            if (act === 'branch-delete') {
                const ok = await this.ask({
                    title: t('Delete this branch'),
                    body: t('Delete {branch} from {repo}? Only if it still ends at the commit Nymbot made; nothing on {base} changes.',
                        { branch: job.branch, repo: job.repo, base: job.base }),
                    confirm: t('Delete'),
                    danger: true
                });
                if (!ok) return;
            }
            if (act === 'branch-merge') {
                const ok = await this.ask({
                    title: t('Merge this branch'),
                    body: t('Merge {branch} into {base} in {repo} with a merge commit? Nothing is force-pushed.',
                        { branch: job.branch, base: job.base, repo: job.repo }),
                    confirm: t('Merge')
                });
                if (!ok) return;
            }
            if (act === 'branch-close') {
                const ok = await this.ask({
                    title: t('Close pull request'),
                    body: t('Close pull request #{n} in {repo} without merging? Only if it still ends at the commit Nymbot made. The branch stays, and it can be reopened on the forge.',
                        { n: job.pull && job.pull.number, repo: job.repo }),
                    confirm: t('Close it'),
                    danger: true
                });
                if (!ok) return;
            }
            if (act === 'branch-revert') {
                const ok = await this.ask({
                    title: t('Revert this merge'),
                    body: t('Open a new pull request in {repo} that puts back every file pull request #{n} changed on {base}? Nothing is force-pushed and no history is rewritten.',
                        { repo: job.repo, n: job.pull && job.pull.number, base: job.base }),
                    confirm: t('Open the revert')
                });
                if (!ok) return;
            }
            const op = { 'branch-pr': 'pr', 'branch-merge': 'merge', 'branch-update': 'update', 'branch-delete': 'delete',
                'branch-close': 'close', 'branch-revert': 'revert-pr' }[act];
            if (!op) return;
            if (button) button.disabled = true;
            try {
                const res = await this.working(() => Chat.branchOp(conv, job.repo, op, job));
                if (op === 'pr') {
                    this.patchJob(convId, m, job.branch, { pull: res.pull || job.pull, merged: !!res.merged || job.merged, fallback: undefined });
                    if (res.pull && res.pull.url) window.open(res.pull.url, '_blank', 'noopener');
                } else if (op === 'merge') {
                    this.patchJob(convId, m, job.branch, { merged: true, conflict: false, pull: res.pull || job.pull });
                    this.note(t('Merged {branch} into {base}.', { branch: job.branch, base: job.base }), convId);
                } else if (op === 'close') {
                    this.patchJob(convId, m, job.branch, { closed: true });
                    this.note(res.already ? t('Pull request #{n} was already closed.', { n: job.pull.number })
                        : t('Closed pull request #{n}.', { n: job.pull.number }), convId);
                } else if (op === 'revert-pr') {
                    this.patchJob(convId, m, job.branch, { reverted: { branch: res.branch || '', base: res.base || '', sha: res.sha || '', pull: res.pull || null } });
                    this.note(t('Opened pull request #{n} to revert the merge, on {branch}.', { n: res.pull && res.pull.number, branch: res.branch }), convId);
                } else if (op === 'update') {
                    this.patchJob(convId, m, job.branch, { conflict: false, sha: res.sha || job.sha });
                    this.note(res.upToDate ? t('{branch} already has everything from {base}.', { branch: job.branch, base: job.base })
                        : t('Updated {branch} with a merge commit from {base}.', { branch: job.branch, base: job.base }), convId);
                } else {
                    this.patchJob(convId, m, job.branch, { deleted: true });
                    this.note(t('Deleted {branch}.', { branch: job.branch }), convId);
                }
            } catch (e) {
                if (button) button.disabled = false;
                if (e && e.merged && op === 'close') {
                    this.patchJob(convId, m, job.branch, { merged: true });
                    this.note(e.message, convId);
                    return;
                }
                if (e && (op === 'close' || op === 'revert-pr') && (e.gone || e.notMerged)) {
                    this.note(e.message, convId);
                    return;
                }
                if (e && e.conflict && op === 'revert-pr') {
                    this.note(e.message, convId);
                    return;
                }
                if (e && e.conflict) {
                    this.patchJob(convId, m, job.branch, { conflict: true, pull: e.pull || job.pull });
                    this.note(t('This branch conflicts with {base}. Open the PR to resolve it, or ask Nymbot to update the branch.', { base: job.base }), convId);
                    return;
                }
                if (e && e.gone) {
                    this.patchJob(convId, m, job.branch, { deleted: true });
                    this.note(t('That branch is already gone.'), convId);
                    return;
                }
                if (e && e.moved) {
                    this.note(t('The branch has new commits since Nymbot made it, so it was left alone.'), convId);
                    return;
                }
                if (e && e.unsupported && op === 'revert-pr') {
                    this.note(e.message, convId);
                    return;
                }
                if (e && e.unsupported) {
                    this.note(op === 'update'
                        ? t('This forge cannot update the branch without rebasing. Open the PR to update it.')
                        : t('This forge has no pull request API Nymbot can use, so the branch was left as it is.'), convId);
                    return;
                }
                this.note((e && e.message) || t('The forge could not be reached.'), convId);
            }
        },

        async cleanupRepoBranches(repo, button) {
            if (button) button.disabled = true;
            try {
                const res = await Chat.cleanupBranches(repo);
                const n = (res.deleted || []).length + (res.gone || []).length;
                this.toast(n ? t('Cleaned up {n} Nymbot branches.', { n }) : t('No Nymbot branches were ready to clean up.'));
            } catch (e) {
                this.toast((e && e.message) || t('The forge could not be reached.'));
            } finally {
                if (button) button.disabled = false;
                this.renderRepos();
            }
        },

        stagedCard(m) {
            return GitRun.stagedCard(m.staged, {
                code: (body, lang) => MD.code(body, lang, { wrap: this.settings.codeWrap }),
                onApply: (apply, discard) => this.applyStaged(m, apply, discard),
                onDiscard: () => this.discardStaged(m)
            });
        },

        async applyStaged(m, apply, discard) {
            const conv = this.conv;
            const convId = conv.id;
            const staged = m.staged;
            apply.disabled = true;
            if (discard) discard.disabled = true;
            apply.textContent = t('Applying…');
            const marks = [];
            let done = 0;
            try {
                for (const one of GitRun.all(staged)) {
                    const res = await Chat.applyStaged(Store.conversation(convId) || conv, one);
                    if (res.checkpoint) marks.push(res.checkpoint);
                    done++;
                }
            } catch (e) {
                apply.disabled = false;
                if (discard) discard.disabled = false;
                apply.textContent = t('Apply');
                if (done) this.keepStagedMarks(convId, m, marks, GitRun.restOf(staged, done));
                this.note((e && e.message) || t('Could not apply those changes.'), convId);
                return;
            }
            this.keepStagedMarks(convId, m, marks, GitRun.settled(staged, 'applied'));
            this.note(t('Applied: {n} file(s) committed as one commit.', {
                n: marks.reduce((n, k) => n + (k.paths || []).length, 0)
            }), convId);
        },

        keepStagedMarks(convId, m, marks, staged) {
            const patch = { staged };
            const fresh = Store.messages(convId).find(x => x.id === m.id) || m;
            if (marks.length) patch.checkpoint = GitRun.joined(fresh.checkpoint, marks);
            Store.patchMessage(convId, m.id, patch);
            this.replaceMessage(Store.messages(convId).find(x => x.id === m.id) || m);
        },

        discardStaged(m) {
            const convId = this.conv.id;
            Store.patchMessage(convId, m.id, { staged: GitRun.settled(m.staged, 'discarded') });
            this.replaceMessage(Store.messages(convId).find(x => x.id === m.id) || m);
        },

        async revertCheckpoint(m, button) {
            const conv = this.conv;
            const convId = conv.id;
            const marks = GitRun.undoMarks(m.checkpoint);
            if (!marks.length) return;
            const files = marks.reduce((n, x) => n + x.paths.length, 0);
            const ok = await this.ask({
                title: t('Undo these changes'),
                body: marks.length === 1
                    ? t('Put {n} file(s) back to how they were before this reply, on {branch}? This commits them as they were — nothing is erased from the history.', { n: files, branch: marks[0].branch })
                    : t('Put {n} file(s) in {repos} repositories back to how they were before this reply? Each repository gets a commit with them as they were — nothing is erased from the history.', { n: files, repos: marks.length }),
                confirm: t('Undo them'),
                danger: true
            });
            if (!ok) return;
            button.disabled = true;
            button.textContent = t('Putting it back…');
            let rows;
            try {
                rows = await this.working(() => Chat.revertMarks(Store.conversation(convId) || conv, marks));
            } catch (e) {
                button.disabled = false;
                button.textContent = t('Undo these changes');
                this.note((e && e.message) || t('Could not put that back.'), convId);
                return;
            }
            const clean = (r) => !r.error && !(r.failed || []).length;
            this.patchMark(convId, m, (x) => {
                const r = rows.find(y => y.mark.repo === x.repo && (y.mark.branch || '') === (x.branch || ''));
                return r && clean(r) ? Object.assign({}, x, { undone: true }) : x;
            });
            const said = (r) => {
                const done = (r.restored || []).length + (r.deleted || []).length;
                if (r.error) return r.error;
                if ((r.failed || []).length) return t('Put {done} back; {failed} could not be. Check the repository.', { done, failed: r.failed.length });
                return t('Put back: {n} file(s) are as they were before that reply.', { n: done });
            };
            this.note(rows.length === 1 ? said(rows[0]) : rows.map(r => r.repo + ': ' + said(r)).join('\n'), convId);
        },

        citationCards(sources, id) {
            const cards = sources.filter(s => s && typeof s === 'object' && !Array.isArray(s)).slice(0, 8);
            if (!cards.length) return null;
            const label = cards.length === 1
                ? t('1 source')
                : t('{n} sources', { n: cards.length });
            const wrap = el('div', 'citations');
            const list = el('div', 'citations-list');
            cards.forEach((s, i) => list.appendChild(this.citationCard(s, i)));
            if (cards.length <= 2) {
                wrap.appendChild(el('p', 'citations-head', label));
                wrap.appendChild(list);
                return wrap;
            }
            const toggle = el('button', 'citations-toggle');
            toggle.type = 'button';
            list.id = 'citations-' + id;
            toggle.setAttribute('aria-controls', list.id);
            const marks = el('span', 'citations-marks');
            marks.setAttribute('aria-hidden', 'true');
            for (const s of cards) {
                const { host, title } = this.citationInfo(s);
                marks.appendChild(this.citationMark(host, title));
            }
            toggle.appendChild(marks);
            toggle.appendChild(el('span', 'citations-count', label));
            toggle.appendChild(Icons.node('chevron', { size: 12 }));
            const show = (open) => {
                list.hidden = !open;
                toggle.setAttribute('aria-expanded', String(open));
                toggle.title = open ? t('Hide sources') : t('Show sources');
                wrap.classList.toggle('is-open', open);
                if (open) this.openCitations.add(id);
                else this.openCitations.delete(id);
            };
            toggle.addEventListener('click', () => show(list.hidden));
            wrap.appendChild(toggle);
            wrap.appendChild(list);
            show(this.openCitations.has(id));
            return wrap;
        },

        citationInfo(s) {
            const url = typeof s.url === 'string' && /^https?:\/\//i.test(s.url) ? s.url : '';
            let host = '';
            try {
                host = url ? new URL(url).hostname.replace(/^www\./, '') : '';
            } catch (_) { }
            const title = s.title || s.name || host || t('source');
            return { url, host, title };
        },

        citationMark(host, title) {
            const mark = el('span', 'citation-mark',
                (host || title).slice(0, 1).toUpperCase());
            if (host) {
                const icon = el('img', 'citation-icon');
                icon.src = `https://${C.apiHost}/api/proxy?action=favicon&host=`
                    + encodeURIComponent(host);
                icon.alt = '';
                icon.loading = 'lazy';
                icon.referrerPolicy = 'no-referrer';
                icon.addEventListener('load', () => mark.classList.add('has-icon'));
                icon.addEventListener('error', () => { icon.remove(); window.NymbotEdge.nudge(); });
                mark.appendChild(icon);
            }
            return mark;
        },

        citationCard(s, i) {
            const { url, host, title } = this.citationInfo(s);
            const card = el(url ? 'a' : 'div', 'citation');
            if (url) {
                card.href = url;
                card.target = '_blank';
                card.rel = 'noopener noreferrer';
            }
            card.appendChild(this.citationMark(host, title));
            const main = el('span', 'citation-main');
            main.appendChild(el('strong', null, `${i + 1}. ${title}`));
            if (host) main.appendChild(el('span', 'citation-host', host));
            const snippet = s.snippet || s.description || s.excerpt || '';
            if (snippet) main.appendChild(el('span', 'citation-snippet', snippet));
            card.appendChild(main);
            if (url) card.appendChild(Icons.node('link', { size: 12 }));
            return card;
        },

        // Reply cost

        /// What the worker charged and said it did, not a re-estimate.
        costRows(m) {
            const pro = this.replyIsPro(m);
            const credits = (m.costCredits != null ? m.costCredits : m.cost) + (Number(m.serverRunCredits) || 0);
            const sats = credits * C.satsPerCredit[pro ? 'pro' : 'standard'];
            const charged = window.amount(credits, 3);
            const rows = [
                [t('Charged'), pro ? t('{n} Pro credits', { n: charged }) : t('{n} Standard credits', { n: charged })],
                [t('Tier'), pro ? t('Pro') : t('Standard')],
                [t('Model'), m.model || t('Auto-routed')],
                [t('At today\'s price'), sats > 0 && sats < 1 ? t('under 1 sat') : t('{n} sats', { n: num(sats) })]
            ];
            if (m.calls && m.calls > 1) {
                rows.push([t('Model calls'), String(m.calls)]);
            }
            if (m.repos && m.repos.length) {
                rows.push([t('Repositories read'), m.repos.join(', ')]);
            }
            if (m.sources && m.sources.length) {
                rows.push([t('Sources read'), String(m.sources.length)]);
            }
            if (Number(m.serverRunCredits) > 0) {
                rows.push([t('Server runs'), t('{n} Pro credits', { n: window.amount(m.serverRunCredits, 3) })]);
            }
            for (const row of Team.costRows(this, m)) rows.push(row);
            rows.push([t('When'), `${this.dayLabel(m.ts)} ${this.timeLabel(m.ts)}`]);
            return rows;
        },

        openCost(m) {
            const box = $('costRows');
            box.innerHTML = '';
            for (const [label, value] of this.costRows(m)) {
                const row = el('div', 'cost-row');
                row.appendChild(el('span', 'cost-label', label));
                row.appendChild(el('span', 'cost-value', value));
                box.appendChild(row);
            }
            const pro = this.replyIsPro(m);
            const least = Number(this.models && this.models.minChargeCredits) || 0;
            $('costNote').textContent = pro
                ? t('A Pro reply costs the model\'s base and then scales with the length of the answer, up to that model\'s cap. The cap is held when you send and only the real cost is taken.')
                : (least > 0
                    ? t('A Standard reply is metered on the tokens it used, at the rates of the model the router picked for it, with a minimum of {min} Standard credits.', { min: window.amount(least, 3) })
                    : t('A Standard reply is metered on the tokens it used, at the rates of the model the router picked for it.'));
            const add = $('costAdd');
            add.textContent = pro ? t('Add Pro credits') : t('Add Standard credits');
            add.dataset.tier = pro ? 'pro' : 'standard';
            this.openModal('modalCost');
        },

        // Help

        helpTopics() {
            return [
                {
                    title: t('Asking, and what it costs'),
                    body: t('Every reply is paid for a message at a time, in credits you buy over Lightning. Standard replies are auto-routed; Pro pins a model you choose. The toolbar says which is answering and roughly what the next reply will cost. Type ? in the composer for the full list of commands.')
                },
                {
                    title: t('How a reply is priced'),
                    body: t('Replies are metered on the tokens they actually use, not a flat price per message, and charged in thousandths of a credit — so a short question costs a fraction of one and a long answer costs more. Context you have already sent is billed at a cached rate, a tenth of the fresh one, so a long conversation does not re-pay for its own history. Coding and reasoning cost more per token because they use bigger models, and a repo task costs more only because every one of its calls carries the file trees. Tap the price on any reply to see exactly what it was charged.'),
                    link: { href: 'https://nymbot.ai/docs/credits/', label: t('Every model and what it costs') }
                },
                {
                    title: t('Artifacts'),
                    body: t('A reply that contains a whole page, script or document opens beside the chat instead of scrolling away. Edit it there and every save is kept as a version you can restore. Rewriting the same file in a later reply updates the artifact rather than making a second copy.')
                },
                {
                    title: t('Comparing two models'),
                    body: t('Compare sends one prompt to two models at once, each on its own thread, so neither sees the other\'s answer. Keep the one you prefer and the chat carries on from it. Two replies means two charges.')
                },
                {
                    title: t('Pictures, links and files'),
                    body: t('Attach a picture and it is uploaded to the same public media hosts Nymchat uses, so the model is handed the image itself rather than the file\'s name — on Pro that needs a model that can see, and on Standard routing a picture is routed to one automatically. Paste a link and the page is fetched and read before the reply is written. A text or code file travels as its text; anything long enough to be a document belongs in a workspace, which searches the whole of it.')
                },
                {
                    title: t('Pictures and video'),
                    body: t('?image draws from a description, and ?image models lists the frontier generators a Pro model unlocks. ?video makes a short clip and is Pro only — every video model is provider-hosted, so there is no Standard-tier generator; ?video models lists them with their prices, and a picture in the same message becomes the frame it animates. Picking a generator in the model picker pins it, so every message after that is a generation: it takes over the model chip until you pick it again, switch back to Standard, or send ?image off. Nothing is charged if a generation fails.')
                },
                {
                    title: t('Workspaces'),
                    body: t('A workspace is standing context a run of chats shares: instructions, reference files and repositories. Every message in one carries that context, not just the first, so it still applies deep into a long chat. The files stay on this device: they are searched here against what you asked, and only the passages that bear on it travel with the message.')
                },
                {
                    title: t('Bots'),
                    body: t('A bot is a way of answering: a name, standing instructions, a model and a few openers. Share one as a link or publish it under your npub. A shared bot carries none of your repositories, tokens or files — only how it answers.')
                },
                {
                    title: t('Repositories'),
                    body: t('Paste a token and Nymbot lists what it can reach, so you tick the repositories you want rather than typing each name exactly right. Pro replies read their code and, with writes on, commit, branch and open pull requests. The list is asked for by this device, straight from the forge; access tokens are stored only here and sent per request — never stored server-side or published to relays.')
                },
                {
                    title: t('Memory'),
                    body: t('Standing facts Nymbot carries between chats: what to call you, what you work on, how you want answers written. Kept one entry at a time so you can read the list, correct the line that is wrong and throw away the one you never meant to save — a rolling summary cannot be argued with. Facts you mention in passing are noticed and always said out loud, with one tap to take them back; turn the noticing off and ?remember still works. They live on this device, and the few that bear on a question travel inside that message. A ghost chat neither reads them nor adds to them.')
                },
                {
                    title: t('What a long chat remembers'),
                    body: t('A reply is given the most recent stretch of the conversation, decided by a budget rather than a fixed number of messages — so a few long turns get the room they need instead of each being clipped to the same short length. Your instructions, the repositories in scope and the part of a workspace that bears on the question ride every message, so they still apply on turn fifty. Anything the window cannot hold is listed for the model as a line each, and a Pro reply can read those turns back in full when the answer depends on them. Looking back is one more model call, so it costs one more base credit — and only when it happens.')
                },
                {
                    title: t('Keeping the chat list in order'),
                    body: t('Every row in the sidebar carries the same menu the chat header does, behind the … button: rename, pin, archive, duplicate, tag, export or delete. It acts on that row\'s chat, so tidying the list never moves you off the one you are reading.')
                },
                {
                    title: t('Ghost chats and auto-delete'),
                    body: t('A ghost chat is never written to this device and publishes no archive copy: it is gone when you close the app. Auto-delete sweeps chats older than the window you choose when the app opens, and never touches a pinned one.')
                },
                {
                    title: t('Undoing what a repo run changed'),
                    body: t('A reply that wrote to a repository says what it touched: the repository, the branch, and every file. Undo puts them back — each path is read at the commit the branch stood on before the run and committed as it was. That is a revert, not a rewrite: what Nymbot did stays in the history, it is simply no longer the state of the branch. It costs nothing, because it touches no model. Files only: a branch or pull request it opened is left where it is, because closing somebody\'s pull request on their behalf is not an undo.')
                },
                {
                    title: t('A branch for each job'),
                    body: t('With "Each job gets its own branch" on, which it is unless you turn it off, a repository job commits to a new branch named nymbot/ and a short id, made from the working branch when it first commits. Every step of the job and its continuations go on that one branch, and so do your follow-ups in the same chat while the branch is still open, so several jobs on one repository run side by side and nothing lands on the working branch without you. When it finishes it opens a pull request, offers a merge or leaves the branch, as you choose under When done in Settings or for each repository. The reply shows the branch with Open PR, Merge and Delete. A merge is a merge commit, and nothing is ever force-pushed. If it conflicts, open the pull request to resolve it or ask Nymbot to update the branch. Changes to CI and workflow files still wait for your review. Clean up Nymbot branches deletes the ones this account recorded whose pull request is merged or closed, or that are a week old with nothing left to merge, and never one that has moved since. Turn the option off to commit straight to the working branch, for example main, one job at a time.')
                },
                {
                    title: t('Long tasks, and carrying them on'),
                    body: this.continueLine()
                        + ' ' + t('Turn on "Keep long tasks going on the server while the app is closed" and, once a task runs out of room, Nymbot\'s server carries it on by itself for up to 6 hours, within the same budget, and notifies you when it finishes. It keeps the task\'s progress and settings, including repository and connector tokens, sealed with a key the server holds, and deletes them when the task ends. Stop and Add instructions still work. Never for anonymous chats or the free allowance.')
                },
                {
                    title: t('Asking a question differently'),
                    body: t('Under any message you sent, "Ask this differently" reopens it. By default the chat you had stays exactly as it is and the new answer arrives on a branch carrying everything said before that question — along with the repositories, persona, workspace, model and effort it was set to, and the files those messages produced. Untick the box and it rewrites in place instead, throwing away everything after it. That used to be the only behavior; it is no longer the default, because nothing about it could be undone.')
                },
                {
                    title: t('Asking it to think harder'),
                    body: t('The Effort chip on a Pro chat says how much work each reply is worth. Normal is one pass. Careful plans the answer before writing it, and Deep also reads its answer back against the question and corrects it before you see it. Each step is another model call, so a careful reply costs about twice a normal one and a deep reply about three times — the toolbar says the range before you send. A repo task ignores it: it already loops on a budget of its own.')
                },
                Research.helpTopic(),
                Team.helpTopic(),
                ...(window.NymbotTasks ? [window.NymbotTasks.helpTopic()] : []),
                {
                    title: t('Several requests at once'),
                    body: t('You do not have to wait for a reply before asking the next thing. Every message you send starts its own run straight away, and its reply, progress and any approval it needs appear right under the message that asked. Up to 3 requests run at once across your chats; change that under Requests at once in Settings, up to 10. Anything past the limit waits for a free slot and says so. Each running request has its own Stop and Add instructions, and the Stop in the composer stops every reply in the chat. Running now, in the menu, lists what is running on all your devices.')
                },
                {
                    title: t('Watching it work'),
                    body: t('While a reply is generating, Nymbot reports what it is doing under the question that asked: what it routed to, what it searched for, which files it is reading, which model call it is on, and the model\'s own reasoning as each call returns. It is scoped to the key that asked — in anonymous mode that is the throwaway key, so watching reveals nothing the message did not.')
                },
                {
                    title: t('Scheduled prompts'),
                    body: t('A prompt Nymbot sends for you: once, hourly, daily or weekly. By default it runs while the app is open, and a run that came due while it was shut fires once when you come back. Turn on server schedules in Settings and each schedule can instead notify you when it is due (the server keeps only the time), or run on Nymbot\'s server while the app is closed (the server keeps the prompt, sealed, and spends up to the cap you set per run). Turning the switch off, deleting a schedule or wiping the app deletes the server copy at once.')
                        + ' ' + t('Notifications in this app go through your browser\'s push service (Google\'s, in Chrome). What they carry is encrypted, so the push service cannot read it.')
                },
                {
                    title: t('Anonymous mode'),
                    body: t('Anonymous mode routes a chat through a throwaway key funded by blind vouchers, so the credits cannot be matched to your nym. Turn on the automatic transfer and the key tops itself up rather than being funded by hand.')
                },
                {
                    title: t('Your keys and your data'),
                    body: t('Your private key lives on this device. Your public key — npub or hex — is how somebody addresses you and is safe to share. The post-quantum recovery code is what lets a second device hold the same encryption key. Export everything from Settings; there is no account on a server to recover from.')
                },
                {
                    title: t('Writing, pasting and exporting'),
                    body: t('Write in markdown: fenced blocks, inline code and the rest render in your own messages the same way they do in the replies. Ctrl/Cmd+B, I and E format what you have selected, and Ctrl/Cmd+Shift+E opens a code block. Paste something long and it goes in as an attachment rather than filling the composer. Have replies read aloud from Settings. Attach text, code and images. Any conversation exports as Markdown, plain text or JSON.')
                },
                {
                    title: t('Keyboard'),
                    body: t('Command palette with Ctrl/Cmd+K, new chat with Ctrl/Cmd+Shift+O, find in chat with Ctrl/Cmd+F, search everything with Ctrl/Cmd+Shift+F. The full list is under Keyboard shortcuts in Settings.')
                }
            ];
        },

        openHelp(term) {
            $('helpMail').href = 'mailto:' + C.supportEmail;
            $('helpMail').textContent = t('Email {address}', { address: C.supportEmail });
            $('helpSearch').value = term || '';
            this.renderHelp();
            this.openModal('modalHelp');
        },

        renderHelp() {
            const needle = ($('helpSearch').value || '').toLowerCase().trim();
            const box = $('helpBody');
            box.innerHTML = '';
            const topics = this.helpTopics().filter(x => !needle
                || x.title.toLowerCase().includes(needle)
                || x.body.toLowerCase().includes(needle));
            if (!topics.length) {
                box.appendChild(el('p', 'hint',
                    t('Nothing in the guide matches that. The knowledge base is fuller, or email us.')));
                return;
            }
            for (const topic of topics) {
                const item = el('details', 'help-topic');
                if (needle) item.open = true;
                const head = el('summary', null, topic.title);
                item.appendChild(head);
                item.appendChild(el('p', null, topic.body));
                if (topic.link) {
                    const a = el('a', 'help-link', topic.link.label);
                    a.href = topic.link.href;
                    a.target = '_blank';
                    a.rel = 'noopener';
                    item.appendChild(a);
                }
                box.appendChild(item);
            }
        },

        openAbout(opts) {
            $('aboutVersion').textContent = C.version;
            this.modalStatus('aboutContactStatus', '');
            this.renderBuildCheck();
            this.renderCanaryCheck();
            this.openModal('modalAbout');
            if (opts && opts.contact) {
                const head = $('aboutContactHead');
                const field = $('aboutContactMessage');
                if (head) head.scrollIntoView({ block: 'start' });
                if (field) field.focus({ preventScroll: true });
            }
        },

        openSupportContact() {
            this.openAbout({ contact: true });
        },

        reportDraft(m) {
            const words = String(m.content || '').trim();
            const cut = words.length > REPORT_QUOTE_MAX ? words.slice(0, REPORT_QUOTE_MAX).trimEnd() + '…' : words;
            const quoted = cut.split('\n').map(line => line ? '> ' + line : '>').join('\n');
            const who = [m.model, m.ts ? new Date(m.ts).toISOString() : ''].filter(Boolean).join(' · ');
            return quoted + (who ? '\n> — ' + who : '') + '\n\n';
        },

        reportReply(m) {
            if (!m || m.role !== 'bot') return;
            const field = $('aboutContactMessage');
            const topic = $('aboutContactTopic');
            if (topic) topic.value = REPORT_TOPIC;
            if (field) field.value = this.reportDraft(m);
            this.openAbout({ contact: true });
            if (field) {
                const end = field.value.length;
                try { field.setSelectionRange(end, end); } catch (_) { }
                field.scrollTop = field.scrollHeight;
            }
        },

        openApi() {
            const Keys = window.NymbotApiKeys;
            return Keys ? Keys.open(this) : null;
        },

        aboutStatus(id, text, kind) {
            const node = $(id);
            node.textContent = text || '';
            node.className = 'about-status' + (kind ? ' is-' + kind : '');
        },

        renderBuildCheck() {
            const Integrity = window.NymbotIntegrity;
            if (!Integrity) return;
            this.aboutStatus('aboutBuildStatus', t('Verifying…'), 'checking');
            Integrity.verify().then((r) => {
                const known = r.commit && r.commit !== 'unknown';
                const commit = $('aboutBuildCommit');
                if (known) {
                    commit.href = C.sourceRepo + '/commit/' + r.commit;
                    commit.textContent = t('Commit {commit}', { commit: r.commit.slice(0, 7) });
                    $('aboutBuildProvenance').href = C.sourceRepo + '/commit/' + r.commit + '/checks';
                }
                const hash = $('aboutBuildHash');
                hash.textContent = r.bundleHash ? r.bundleHash.slice(0, 12) : '';
                hash.title = r.bundleHash || '';
                const counts = { n: r.verified, total: r.total };
                if (r.state === 'verified') {
                    this.aboutStatus('aboutBuildStatus', t('Verified ({n}/{total})', counts), 'ok');
                } else if (r.state === 'mirror') {
                    this.aboutStatus('aboutBuildStatus', t('Verified build, not the official app'), 'warn');
                } else if (r.state === 'mismatch') {
                    this.aboutStatus('aboutBuildStatus', r.strayScripts > 0
                        ? t('Mismatch ({n}/{total}), unrecognized inline script', counts)
                        : t('Mismatch ({n}/{total})', counts), 'bad');
                } else if (r.state === 'unofficial') {
                    this.aboutStatus('aboutBuildStatus', t('Unofficial build ({n}/{total})', counts), 'bad');
                } else {
                    this.aboutStatus('aboutBuildStatus', t('Provenance unreachable ({n}/{total})', counts), 'warn');
                }
            }).catch(() => {
                this.aboutStatus('aboutBuildStatus', t('Unavailable offline'), 'checking');
            });
        },

        renderCanaryCheck() {
            const Canary = window.NymbotCanary;
            if (!Canary) return;
            const note = $('aboutCanaryNote');
            const sig = $('aboutCanarySig');
            const date = $('aboutCanaryDate');
            const eventLink = $('aboutCanaryEvent');
            const anchor = $('aboutCanaryAnchor');
            this.aboutStatus('aboutCanaryStatus', t('Checking…'), 'checking');
            note.textContent = '';
            sig.textContent = '';
            sig.className = 'about-sig';
            date.textContent = '';
            eventLink.hidden = true;
            anchor.hidden = true;
            const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : '');
            Canary.check().then((c) => {
                if (c.state === 'gone') {
                    this.aboutStatus('aboutCanaryStatus', t('Canary removed'), 'bad');
                    note.textContent = t('The signed canary is no longer published. Treat this as a serious warning.');
                    return;
                }
                date.textContent = [
                    c.updatedAt ? t('updated {date}', { date: day(c.updatedAt) }) : '',
                    c.dueBy ? t('due {date}', { date: day(c.dueBy) }) : ''
                ].filter(Boolean).join(' \u00b7 ');
                if (c.sig === 'valid') {
                    sig.textContent = t('signature valid');
                    sig.className = 'about-sig is-ok';
                } else if (c.sig === 'invalid') {
                    sig.textContent = t('signature invalid');
                    sig.className = 'about-sig is-bad';
                } else {
                    sig.textContent = t('unsigned');
                }
                if (c.id && c.sig === 'valid') {
                    let ref = c.id;
                    try {
                        ref = NT().nip19.neventEncode({ id: c.id, author: c.pubkey, relays: C.relays.slice(0, 2) });
                    } catch (_) { }
                    eventLink.href = 'https://njump.me/' + ref;
                    eventLink.hidden = false;
                }
                const block = c.btcBlock;
                if (block && block.height && /^[0-9a-f]{64}$/.test(String(block.hash || ''))) {
                    anchor.textContent = t('Bitcoin block {height}', { height: num(block.height) });
                    anchor.href = 'https://mempool.space/block/' + block.hash;
                    anchor.hidden = false;
                }
                if (c.state === 'forged') {
                    this.aboutStatus('aboutCanaryStatus', t('Signature invalid'), 'bad');
                    note.textContent = t('The canary signature does not match the Nymbot developer key. Do not trust this canary.');
                } else if (c.state === 'unsigned') {
                    this.aboutStatus('aboutCanaryStatus', t('Not signed yet'), 'warn');
                    note.textContent = t('The canary has not been signed by the Nymbot developer yet, so it does not vouch for anything.');
                } else if (c.state === 'ok') {
                    this.aboutStatus('aboutCanaryStatus', t('All clear'), 'ok');
                    note.textContent = c.statement || t('No secret government requests have been received.');
                } else if (c.overdue) {
                    this.aboutStatus('aboutCanaryStatus', t('Update overdue'), 'warn');
                    note.textContent = t('The canary was not refreshed on schedule, so a silenced request such as a National Security Letter or FISA order cannot be ruled out.');
                } else {
                    this.aboutStatus('aboutCanaryStatus', t('Not all clear'), 'bad');
                    note.textContent = t('The developer no longer states that no secret government request has been received.');
                }
            }).catch(() => {
                this.aboutStatus('aboutCanaryStatus', t('Unavailable offline'), 'checking');
            });
        },

        async sendDeveloperMessage(topic, text) {
            return Support.send(text, { topic });
        },

        async sendSupport(conv, text, typed) {
            if (this._supportSending) return;
            const input = $('input');
            if (text.length > SUPPORT_MAX) {
                this.toast(t('That is over 2000 characters. Shorten it and send it again.'));
                return;
            }
            if (this.attachments.length) {
                this.attachments = [];
                this.renderAttachments();
                this.toast(t('Attachments cannot be sent to support.'));
            }
            if (!Relays.connected) {
                this.toast(t('Not connected to a relay. Try again once connected.'));
                return;
            }
            this._supportSending = true;
            $('sendBtn').disabled = true;
            try {
                const accepted = await Support.send(text);
                if (accepted > 0) {
                    if (typed && this.conv && this.conv.id === conv.id && input.value.trim() === text) {
                        input.value = '';
                        this.autoGrow();
                        this.updateHints();
                    }
                    Store.setDraft(conv.id, '');
                } else {
                    this.toast(t('No relay took the message. Try again.'));
                }
            } catch (_) {
                this.toast(t('Could not send the message. Try again.'));
            } finally {
                this._supportSending = false;
                $('sendBtn').disabled = false;
            }
        },

        async sendAboutContact() {
            if (this._aboutSending) return;
            const input = $('aboutContactMessage');
            const text = (input.value || '').trim();
            if (!text) {
                this.modalStatus('aboutContactStatus', t('Write a message first.'), 'warn');
                return;
            }
            if (text.length > 2000) {
                this.modalStatus('aboutContactStatus', t('That is over 2000 characters. Shorten it and send it again.'), 'warn');
                return;
            }
            if (!Relays.connected) {
                this.modalStatus('aboutContactStatus', t('Not connected to a relay. Try again once connected.'), 'warn');
                return;
            }
            const topic = $('aboutContactTopic').value || 'General feedback';
            const button = $('aboutContactSend');
            this._aboutSending = true;
            button.disabled = true;
            this.modalStatus('aboutContactStatus', t('Sending…'));
            try {
                const accepted = await this.sendDeveloperMessage(topic, text);
                if (accepted > 0) {
                    input.value = '';
                    this.modalStatus('aboutContactStatus', t('Message sent. Thanks for reaching out.'), 'ok');
                } else {
                    this.modalStatus('aboutContactStatus', t('No relay took the message. Try again.'), 'warn');
                }
            } catch (_) {
                this.modalStatus('aboutContactStatus', t('Could not send the message. Try again.'), 'warn');
            } finally {
                this._aboutSending = false;
                button.disabled = false;
            }
        },

        watchAvatars() {
            const box = $('messages');
            const tidy = () => {
                let taken = false;
                for (let n = box.lastElementChild; n; n = n.previousElementSibling) {
                    if (n.classList.contains('group-self')) taken = false;
                    else if (n.classList.contains('group-bot')) {
                        n.classList.toggle('avatar-below', taken);
                        taken = true;
                    }
                }
            };
            new MutationObserver(tidy).observe(box, { childList: true });
            tidy();
        },

        /// Capture because scroll does not bubble; passive so it never delays scrolling.
        watchScrolling() {
            const fades = new WeakMap();
            document.addEventListener('scroll', (e) => {
                const node = e.target === document || e.target === window
                    ? document.documentElement
                    : e.target;
                if (!node || !node.classList) return;
                node.classList.add('is-scrolling');
                clearTimeout(fades.get(node));
                fades.set(node, setTimeout(() => node.classList.remove('is-scrolling'), 900));
            }, { capture: true, passive: true });
        },

        // Scheduled prompts

        openSchedules() {
            if (!this.scheduleEditing) this.resetScheduleForm();
            this.renderScheduleServer();
            this.renderSchedules();
            this.openModal('modalSchedules');
            if (Background && Background.schedulesOn(this)) {
                Background.refresh(this).then((got) => { if (got) this.renderSchedules(); }).catch(() => { });
                Background.collect(this).catch(() => { });
            }
        },

        scheduleServerMode() {
            const picked = document.querySelector('#scheduleServerField input[name="scheduleServer"]:checked');
            return picked && (picked.value === 'run' || picked.value === 'notify') ? picked.value : '';
        },

        scheduleAnon() {
            return !!(this.scheduleChat() || {}).anon;
        },

        renderScheduleServer(mode, cap) {
            const field = $('scheduleServerField');
            const on = !!(Background && Background.schedulesOn(this));
            const anon = on && this.scheduleAnon();
            field.hidden = !on || anon;
            const note = $('scheduleAnonNote');
            note.hidden = !anon;
            note.textContent = anon ? t('Server schedules aren\'t available in anonymous chats; this one runs on this device.') : '';
            if (mode !== undefined) {
                for (const r of field.querySelectorAll('input[name="scheduleServer"]')) r.checked = r.value === (mode || '');
            }
            if (anon) {
                for (const r of field.querySelectorAll('input[name="scheduleServer"]')) r.checked = r.value === '';
            }
            if (cap !== undefined) $('scheduleServerCap').value = String(cap || 5);
            if (!field.dataset.wired) {
                field.dataset.wired = '1';
                field.addEventListener('change', () => this.renderScheduleServer());
                $('scheduleHere').addEventListener('change', () => this.renderScheduleServer());
            }
            const run = this.scheduleServerMode() === 'run';
            $('scheduleRunFields').hidden = !run;
            $('scheduleConsent').textContent = Background
                ? Background.consentText(Number($('scheduleServerCap').value) || 5) : '';
        },

        scheduleServerLine(entry) {
            if (!entry.server || !Background || !Background.schedulesOn(this)) return '';
            if (entry.serverOff) return t('The server stopped running this after 3 failures in a row. Save it again to retry.');
            if (!entry.serverSha) return entry.serverError || '';
            const date = entry.serverExpiresAt ? this.dayLabel(entry.serverExpiresAt) : '';
            return entry.server === 'run'
                ? t('Runs on the server until {date}', { date })
                : t('Notifies you when due until {date}', { date });
        },

        async clearServerSchedules() {
            if (!Background) return;
            const ok = await Background.clear(this);
            this.toast(ok
                ? t('The server\'s copies of your schedules were deleted.')
                : t('Could not reach the server to delete its copies of your schedules. Try again from Settings.'));
            if (!$('modalSchedules').hidden) this.renderSchedules();
        },

        localInputValue(ts) {
            const d = new Date(ts);
            const pad = (n) => String(n).padStart(2, '0');
            return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
                + `T${pad(d.getHours())}:${pad(d.getMinutes())}`;
        },

        resetScheduleForm() {
            this.scheduleEditing = null;
            $('scheduleTitle').value = '';
            $('schedulePrompt').value = '';
            $('scheduleRepeat').value = 'daily';
            $('scheduleWhen').value = this.localInputValue(Date.now() + 3600000);
            $('scheduleHere').checked = false;
            $('scheduleRunChanges').checked = false;
            this.renderScheduleServer('', 5);
            $('scheduleFormTitle').textContent = t('New scheduled prompt');
            this.modalStatus('scheduleStatus', '');
        },

        scheduleChat() {
            if (!$('scheduleHere').checked) return null;
            const entry = this.scheduleEditing ? Store.schedule(this.scheduleEditing) : null;
            return (entry && entry.convId && Store.conversation(entry.convId)) || this.conv || null;
        },

        editSchedule(id) {
            const entry = Store.schedule(id);
            if (!entry) return;
            this.scheduleEditing = id;
            $('scheduleTitle').value = entry.title || '';
            $('schedulePrompt').value = entry.prompt || '';
            $('scheduleRepeat').value = entry.repeat || 'once';
            $('scheduleWhen').value = this.localInputValue(entry.nextAt || Date.now());
            $('scheduleHere').checked = !!entry.convId;
            $('scheduleRunChanges').checked = entry.runChanges === true;
            this.renderScheduleServer(entry.server || '', entry.serverCap || 5);
            $('scheduleFormTitle').textContent = t('Edit scheduled prompt');
            this.modalStatus('scheduleStatus', '');
        },

        repeatLabel(repeat) {
            switch (repeat) {
                case 'hourly': return t('Every hour');
                case 'daily': return t('Every day');
                case 'weekly': return t('Every week');
                default: return t('Once');
            }
        },

        renderSchedules() {
            const list = $('scheduleList');
            list.innerHTML = '';
            const all = Store.schedules();
            if (!all.length) {
                list.appendChild(el('p', 'hint',
                    t('Nothing scheduled. A standing question — a digest, a check on a repository — goes here.')));
            }
            for (const entry of all) {
                const row = el('div', 'repo-row' + (entry.enabled ? ' is-on' : ' is-paused'));
                row.dataset.schedule = entry.id;
                const main = el('div', 'repo-main');
                main.appendChild(el('span', 'repo-name', entry.title || t('Untitled')));
                const when = entry.enabled
                    ? `${this.dayLabel(entry.nextAt)} ${this.timeLabel(entry.nextAt)}`
                    : t('Paused');
                main.appendChild(el('span', 'repo-sub', [
                    this.repeatLabel(entry.repeat),
                    when,
                    entry.runs ? t('{n} runs', { n: entry.runs }) : t('never run')
                ].join(' · ')));
                const chatId = entry.convId || entry.lastConvId || null;
                const chat = chatId ? Store.conversation(chatId) : null;
                const where = entry.convId
                    ? (chat ? (chat.title || t('New chat')) : t('Its chat was deleted'))
                    : t('A new chat each run');
                const last = entry.lastError
                    ? t('Last run failed: {error}', { error: entry.lastError })
                    : entry.lastRunAt
                        ? t('Last run {when}', { when: `${this.dayLabel(entry.lastRunAt)} ${this.timeLabel(entry.lastRunAt)}` })
                        : '';
                main.appendChild(el('span', 'repo-sub schedule-chat', last ? `${where} · ${last}` : where));
                const serverLine = this.scheduleServerLine(entry);
                if (serverLine) main.appendChild(el('span', 'repo-sub schedule-server-line', serverLine));
                row.appendChild(main);
                const actions = el('div', 'row-actions');
                if (chat) {
                    const go = el('button', 'row-btn', t('Go to chat'));
                    go.type = 'button';
                    go.dataset.scheduleAct = 'chat';
                    go.addEventListener('click', () => {
                        this.closeModals({ keepFocus: true });
                        this.open(chat);
                    });
                    actions.appendChild(go);
                }
                const toggle = el('button', 'row-btn', entry.enabled ? t('Pause') : t('Resume'));
                toggle.type = 'button';
                toggle.addEventListener('click', async () => {
                    const saved = Store.saveSchedule(Object.assign({}, entry, { enabled: !entry.enabled }));
                    this.renderSchedules();
                    this.refreshToolbar();
                    if (!Background || !entry.server || !Background.schedulesOn(this)) return;
                    if (!saved.enabled) {
                        if (entry.serverSha) {
                            await Background.remove(this, entry.id);
                            Store.saveSchedule(Object.assign({}, saved, { serverSha: null, serverExpiresAt: 0 }));
                        }
                    } else {
                        const got = await Background.put(this, saved, entry.server, entry.serverCap || 5);
                        if (!got.ok) Store.saveSchedule(Object.assign({}, Store.schedule(entry.id) || saved, { serverSha: null, serverError: got.error }));
                    }
                    this.renderSchedules();
                });
                actions.appendChild(toggle);
                const now = el('button', 'row-btn', t('Run now'));
                now.type = 'button';
                now.addEventListener('click', () => this.runSchedule(entry.id));
                actions.appendChild(now);
                const edit = el('button', 'row-btn', t('Edit'));
                edit.type = 'button';
                edit.addEventListener('click', () => this.editSchedule(entry.id));
                actions.appendChild(edit);
                const del = el('button', 'row-btn danger', t('Delete'));
                del.type = 'button';
                del.addEventListener('click', () => {
                    if (Background && (entry.server || entry.serverSha)) Background.remove(this, entry.id).catch(() => { });
                    Store.deleteSchedule(entry.id);
                    if (this.scheduleEditing === entry.id) this.resetScheduleForm();
                    this.renderSchedules();
                    this.refreshToolbar();
                });
                actions.appendChild(del);
                row.appendChild(actions);
                list.appendChild(row);
            }
        },

        async saveScheduleForm() {
            const prompt = ($('schedulePrompt').value || '').trim();
            if (!prompt) {
                this.modalStatus('scheduleStatus', t('Give it something to ask.'), 'warn');
                return;
            }
            const when = $('scheduleWhen').value
                ? new Date($('scheduleWhen').value).getTime()
                : Date.now();
            if (!Number.isFinite(when)) {
                this.modalStatus('scheduleStatus', t('That is not a time.'), 'warn');
                return;
            }
            const serverOn = !!(Background && Background.schedulesOn(this));
            const mode = serverOn && !this.scheduleAnon() ? this.scheduleServerMode() : '';
            const cap = Number($('scheduleServerCap').value) || 5;
            if (mode === 'run') {
                const yes = await this.ask({
                    title: t('Run this on the server?'),
                    body: Background.consentText(cap),
                    confirm: t('Run it on the server')
                });
                if (!yes) return;
            }
            if (mode === 'notify' && Notify.permission() === 'default') await Notify.ask();
            const prior = this.scheduleEditing ? Store.schedule(this.scheduleEditing) : null;
            const saved = Store.saveSchedule(Object.assign({}, prior || {}, {
                id: this.scheduleEditing || undefined,
                title: ($('scheduleTitle').value || '').trim() || Chat.titleFor(prompt),
                prompt,
                repeat: $('scheduleRepeat').value,
                nextAt: when,
                convId: (this.scheduleChat() || { id: null }).id,
                runChanges: $('scheduleRunChanges').checked,
                enabled: true
            }));
            let status = t('Saved.');
            let tone = 'ok';
            if (serverOn && mode) {
                const got = await Background.put(this, saved, mode, cap);
                if (got.ok) {
                    status = mode === 'run'
                        ? t('Saved. The server will run it while the app is closed.')
                        : t('Saved. The server will notify you when it is due.');
                } else {
                    Store.saveSchedule(Object.assign({}, Store.schedule(saved.id) || saved, {
                        server: null, serverSha: null, serverExpiresAt: 0, serverError: ''
                    }));
                    if (prior && prior.serverSha) await Background.remove(this, saved.id);
                    status = got.error;
                    tone = 'warn';
                }
            } else if (prior && (prior.server || prior.serverSha)) {
                if (Background && prior.serverSha) await Background.remove(this, saved.id);
                Store.saveSchedule(Background ? Background.dropServer(Store.schedule(saved.id) || saved) : saved);
            }
            this.resetScheduleForm();
            this.renderSchedules();
            this.refreshToolbar();
            this.modalStatus('scheduleStatus', status, tone);
        },

        advance(entry) {
            const step = { hourly: 3600000, daily: 86400000, weekly: 604800000 }[entry.repeat];
            if (!step) return Object.assign({}, entry, { enabled: false, runs: (entry.runs || 0) + 1 });
            // Skip to the next future slot so missed runs do not pile up.
            const now = Date.now();
            const days = entry.server ? 0 : { daily: 1, weekly: 7 }[entry.repeat] || 0;
            const from = entry.nextAt || now;
            const slot = (n) => {
                if (!days) return from + n * step;
                const d = new Date(from);
                d.setDate(d.getDate() + n * days);
                return d.getTime();
            };
            let n = Math.max(0, Math.floor((now - from) / step));
            while (slot(n) <= now) n++;
            const next = slot(n);
            return Object.assign({}, entry, {
                nextAt: next, runs: (entry.runs || 0) + 1, lastRunAt: Date.now()
            });
        },

        busyHere() {
            return !!this.conv && (Store.messages(this.conv.id).length > 0 || !!$('input').value.trim() || this.attachments.length > 0
                || !!document.querySelector('.modal:not([hidden])'));
        },

        async runSchedule(id, beside) {
            const entry = Store.schedule(id);
            if (!entry) return;
            const target = entry.convId ? Store.conversation(entry.convId) : null;
            const conv = target || this.newConversation({ title: entry.title, workspaceId: null });
            const stay = !!beside && this.busyHere();
            if (!stay) {
                if (!this.conv || this.conv.id !== conv.id) this.open(conv);
                this.closeModals();
            }
            Store.saveSchedule(Object.assign(this.advance(entry), { lastConvId: conv.id, lastRunAt: Date.now() }));
            this.renderSchedules();
            this.refreshToolbar();
            const running = t('Running “{name}”.', { name: entry.title || t('Untitled') });
            this.note(running, conv.id);
            if (stay && this.conv.id !== conv.id) {
                this.renderList();
                this.toastAction(running, t('Go to chat'), () => {
                    const there = Store.conversation(conv.id);
                    if (there) { this.closeModals({ keepFocus: true }); this.open(there); }
                });
            }
            await this.send(entry.prompt, Store.conversation(conv.id) || conv, { unattended: true });
        },

        dueSchedules() {
            const now = Date.now();
            return Store.schedules().filter(s => s.enabled && (s.nextAt || 0) <= now
                && !(Background && Background.runsOnServer(this, s)));
        },

        async runDueSchedules() {
            if (Background) {
                const now = Date.now();
                for (const s of Store.schedules()) {
                    if (s.enabled && (s.nextAt || 0) <= now && Background.runsOnServer(this, s)) {
                        const next = this.advance(s);
                        Store.saveSchedule(Object.assign({}, s, { nextAt: next.nextAt, enabled: next.enabled }));
                    }
                }
                Background.collect(this).catch(() => { });
            }
            if (PrWatch) PrWatch.tick(this).catch(() => { });
            const due = this.dueSchedules();
            if (!due.length) return;
            await this.runSchedule(due[0].id, true);
        },

        startScheduler() {
            if (this._schedulerTimer) clearInterval(this._schedulerTimer);
            this._schedulerTimer = setInterval(() => {
                this.runDueSchedules().catch(() => { });
            }, 60000);
        },

        // Ghost mode

        /// Moves or restores on-disk messages so toggling never loses a conversation.
        async toggleGhost() {
            if (!this.conv) return;
            const on = !this.conv.ephemeral;
            if (on) {
                const go = await this.ask({
                    title: t('Make this a ghost chat?'),
                    body: t('Nothing it says will be written to this device, and no archive copy will be published. It is gone when you close the app.'),
                    confirm: t('Make it a ghost')
                });
                if (!go) return;
                Store.makeGhost(this.conv.id);
                this.conv = this.patchCurrent({ ephemeral: true });
            } else {
                this.conv = this.patchCurrent({ ephemeral: false });
                Store.unmakeGhost(this.conv.id);
            }
            this.refreshToolbar();
            this.renderList();
            this.toast(on
                ? t('Ghost chat. Nothing here is being kept.')
                : t('This chat is being kept again.'));
        },

        // Bots

        async openBots() {
            this.renderBotIcons();
            await this.fillBotModels();
            this.renderBots();
            this.openModal('modalBots');
        },

        async fillBotModels() {
            if (!this.models) {
                try { this.models = await Api.models(); } catch (_) { }
            }
            this.renderBotModel();
        },

        botModelFor(key, label) {
            if (!key) return null;
            const full = this.models ? (this.models.models || []).find(m => m.key === key) : null;
            return full || { key, label: label || null };
        },

        renderBotModel() {
            this.renderModelSlot($('botModel'), this.botModel || null, {
                label: t('Model'),
                empty: t('Auto-routed (Standard)'),
                note: t('Nymbot picks the model for each message')
            });
        },

        pickBotModel() {
            const current = this.botModel || null;
            this.openModels(null, {
                over: true,
                from: $('botModel'),
                title: t('Pick the bot\'s model'),
                current: current ? current.key : null,
                none: true,
                media: true,
                pick: (m) => {
                    this.botModel = m || null;
                    this.renderBotModel();
                }
            });
        },

        renderBotIcons() {
            this.renderIconChoices($('botIcons'), this.botIcon, (name) => {
                this.botIcon = name;
                this.renderBotIcons();
            });
        },

        resetBotForm() {
            this.botEditing = null;
            this.botIcon = 'robot';
            $('botName').value = '';
            $('botTagline').value = '';
            $('botInstructions').value = '';
            $('botStarters').value = '';
            this.botModel = null;
            this.renderBotModel();
            Caps.fillBotForm(null);
            $('botFormTitle').textContent = t('New bot');
            this.modalStatus('botStatus', '');
            this.renderBotIcons();
        },

        editBot(id) {
            const bot = Bots.get(id);
            if (!bot) return;
            this.botEditing = id;
            this.botIcon = bot.icon || 'robot';
            $('botName').value = bot.name || '';
            $('botTagline').value = bot.tagline || '';
            $('botInstructions').value = bot.instructions || '';
            $('botStarters').value = (bot.starters || []).join('\n');
            this.botModel = this.botModelFor(bot.modelKey, bot.modelLabel);
            this.renderBotModel();
            Caps.fillBotForm(bot);
            $('botFormTitle').textContent = t('Edit bot');
            this.modalStatus('botStatus', '');
            this.renderBotIcons();
        },

        renderBots() {
            const list = $('botList');
            list.innerHTML = '';
            const bots = Bots.all();
            const active = this.conv && this.conv.botId;
            if (!bots.length) {
                list.appendChild(el('p', 'hint',
                    t('No bots yet. Make one, or add a link somebody sent you.')));
            }
            for (const bot of bots) {
                const row = el('div', 'repo-row' + (bot.id === active ? ' is-on' : ''));
                const mark = el('span', 'persona-emoji');
                mark.appendChild(Icons.node(bot.icon || 'robot', { size: 15 }));
                row.appendChild(mark);
                const main = el('div', 'repo-main');
                main.appendChild(named(el('span', 'repo-name'), bot.name, t('Untitled')));
                main.appendChild(named(el('span', 'repo-sub'), bot.tagline || bot.modelLabel, t('Auto-routed')));
                main.style.cursor = 'pointer';
                main.addEventListener('click', () => this.useBot(
                    bot.id === active ? null : bot.id));
                row.appendChild(main);
                const actions = el('div', 'row-actions');
                const use = el('button', 'row-btn',
                    bot.id === active ? t('In this chat') : t('Use here'));
                use.type = 'button';
                use.addEventListener('click', () => this.useBot(
                    bot.id === active ? null : bot.id));
                actions.appendChild(use);
                const share = el('button', 'row-btn', t('Share'));
                share.type = 'button';
                share.addEventListener('click', () => this.shareBot(bot.id));
                actions.appendChild(share);
                const edit = el('button', 'row-btn', t('Edit'));
                edit.type = 'button';
                edit.addEventListener('click', () => this.editBot(bot.id));
                actions.appendChild(edit);
                const del = el('button', 'row-btn danger', t('Delete'));
                del.type = 'button';
                del.addEventListener('click', () => {
                    Bots.remove(bot.id);
                    if (this.conv && this.conv.botId === bot.id) this.useBot(null);
                    if (this.botEditing === bot.id) this.resetBotForm();
                    this.renderBots();
                });
                actions.appendChild(del);
                row.appendChild(actions);
                list.appendChild(row);
            }
            const add = el('button', 'btn', t('Add a shared bot'));
            add.type = 'button';
            add.addEventListener('click', () => this.openAddBot());
            list.appendChild(add);
        },

        saveBot() {
            const name = ($('botName').value || '').trim();
            if (!name) {
                this.modalStatus('botStatus', t('Give the bot a name.'), 'warn');
                return;
            }
            const caps = Caps.readBotForm();
            if (!caps) {
                this.modalStatus('botStatus', t('Caps are whole numbers of sats.'), 'warn');
                return;
            }
            const found = this.botModel || null;
            const key = found ? found.key : null;
            const saved = Bots.save({
                id: this.botEditing || undefined,
                name,
                tagline: ($('botTagline').value || '').trim(),
                icon: this.botIcon,
                instructions: ($('botInstructions').value || '').trim(),
                modelKey: key,
                modelLabel: found ? (found.label || null) : null,
                starters: ($('botStarters').value || '').split('\n')
                    .map(x => x.trim()).filter(Boolean),
                ...caps
            });
            this.resetBotForm();
            this.renderBots();
            this.refreshToolbar();
            this.modalStatus('botStatus', t('Saved {name}.', { name: saved.name }), 'ok');
        },

        useBot(id) {
            if (!this.conv) return;
            const bot = id ? Bots.get(id) : null;
            const patch = { botId: id };
            const botMedia = this.conv.mediaModel && this.conv.mediaModel.fromBot;
            if (bot && bot.modelKey) {
                const full = this.models
                    ? (this.models.models || []).find(m => m.key === bot.modelKey)
                    : null;
                if (full && full.command) {
                    const maker = this.makerOf(full);
                    patch.mediaModel = Object.assign(this.mediaFor(full, maker && maker.slug), { fromBot: true });
                } else {
                    patch.proModel = full || { key: bot.modelKey, label: bot.modelLabel || bot.modelKey };
                    if (botMedia) patch.mediaModel = null;
                }
            } else if (!id) {
                patch.proModel = null;
                if (botMedia) patch.mediaModel = null;
            } else if (botMedia) {
                patch.mediaModel = null;
            }
            this.conv = this.patchCurrent(patch);
            this.renderBots();
            this.refreshToolbar();
            this.renderMessages();
            this.toast(bot
                ? t('{name} is answering this chat.', { name: bot.name })
                : t('Back to plain Nymbot.'));
        },

        shareBot(id) {
            const bot = Bots.get(id);
            if (!bot) return;
            this.sharingBot = id;
            const link = Bots.link(bot);
            named($('shareBotTitle'), bot.name, t('Share this bot'));
            $('shareBotLink').value = link;
            $('shareBotAddr').hidden = !bot.naddr;
            $('shareBotNaddr').value = bot.naddr || '';
            this.modalStatus('shareBotStatus', '');
            this.openModal('modalShareBot');
            try {
                QR.draw($('shareBotQr'), link, { width: 240 });
            } catch (_) {
                this.modalStatus('shareBotStatus',
                    t('That bot is too big for a QR code — send the link instead.'));
            }
        },

        /// Always signed by the account, never a throwaway key: publishing claims authorship.
        async publishBot() {
            const bot = Bots.get(this.sharingBot);
            if (!bot) return;
            this.modalStatus('shareBotStatus', t('Publishing…'));
            try {
                const signed = await Identity.signEvent(Bots.event(bot, Identity.pubkey));
                const accepted = await Relays.publish(signed, 5000);
                if (!accepted) {
                    this.modalStatus('shareBotStatus',
                        t('No relay accepted it. Check your connection and try again.'), 'warn');
                    return;
                }
                const naddr = Bots.naddr(bot, Identity.pubkey);
                Bots.save(Object.assign({}, bot, { naddr, author: Identity.pubkey }));
                $('shareBotAddr').hidden = !naddr;
                $('shareBotNaddr').value = naddr;
                this.renderBots();
                this.modalStatus('shareBotStatus',
                    t('Published to {n} relays. Republishing replaces it rather than making a second copy.',
                        { n: accepted }), 'ok');
            } catch (e) {
                this.modalStatus('shareBotStatus', (e && e.message) || t('The request failed.'), 'warn');
            }
        },

        openAddBot() {
            this.pendingBot = null;
            $('addBotInput').value = '';
            $('addBotPreview').hidden = true;
            $('addBotAccept').hidden = true;
            this.modalStatus('addBotStatus', '');
            this.openModal('modalAddBot');
        },

        async fetchBot() {
            const text = ($('addBotInput').value || '').trim();
            if (!text) {
                this.modalStatus('addBotStatus', t('Paste a link or an address first.'), 'warn');
                return;
            }
            let bot = Bots.fromLink(text);
            if (!bot) {
                const pointer = Bots.pointerFor(text.replace(/^nostr:/i, ''));
                if (!pointer) {
                    this.modalStatus('addBotStatus', t('That is not a bot link or address.'), 'warn');
                    return;
                }
                this.modalStatus('addBotStatus', t('Looking it up on the relays…'));
                let events = [];
                try {
                    events = await Relays.fetch(Bots.filterFor(pointer), 5000);
                } catch (_) { }
                const newest = Bots.newestFor(events, pointer);
                bot = newest ? Bots.fromEvent(newest) : null;
                if (!bot) {
                    this.modalStatus('addBotStatus',
                        t('No relay had that bot. It may have been unpublished.'), 'warn');
                    return;
                }
            }
            this.pendingBot = bot;
            this.showBotPreview(bot);
        },

        showBotPreview(bot) {
            const box = $('addBotPreview');
            box.innerHTML = '';
            box.hidden = false;
            const head = el('div', 'bot-preview-head');
            head.appendChild(Icons.node(bot.icon || 'robot', { size: 16 }));
            head.appendChild(named(el('strong'), bot.name, ''));
            box.appendChild(head);
            if (bot.tagline) box.appendChild(named(el('p', 'bot-preview-line'), bot.tagline, ''));
            box.appendChild(el('p', 'bot-preview-line',
                bot.modelLabel ? t('Model: {name}', { name: bot.modelLabel }) : t('Auto-routed')));
            if (bot.instructions) {
                box.appendChild(el('pre', 'bot-preview-body', bot.instructions));
            }
            box.appendChild(el('p', 'hint',
                t('Instructions from a stranger are still instructions. Read them before you use it.')));
            $('addBotAccept').hidden = false;
            this.modalStatus('addBotStatus', '');
        },

        acceptBot() {
            if (!this.pendingBot) return;
            const saved = Bots.save(this.pendingBot);
            this.pendingBot = null;
            this.closeModals();
            this.renderBots();
            this.toast(t('Added {name}.', { name: saved.name }));
            this.openBots();
        },

        /// The fragment is dropped at once so a reload does not re-offer the bot.
        offerBotFromUrl() {
            const hash = location.hash || '';
            if (!/(^|[#&])bot=/.test(hash)) return;
            const bot = Bots.fromLink(hash);
            history.replaceState(null, '', location.pathname + location.search);
            if (!bot) return;
            this.pendingBot = bot;
            this.openModal('modalAddBot');
            $('addBotInput').value = '';
            this.showBotPreview(bot);
        },

        async offerShareFromUrl() {
            const hash = location.hash || '';
            if (!/(^|[#&])share=/.test(hash)) return;
            const m = /(?:^|[#&])share=([0-9a-f]{32})(?:&|$)/.exec(hash);
            try { history.replaceState(null, '', location.pathname + location.search); } catch (_) { }
            if (this.conv) this.showChatInUrl(this.conv);
            const share = m ? await this.takeShare(m[1]) : null;
            if (!share) {
                this.toast(t('That share could not be read. Try sharing it again.'));
                return;
            }
            this.offerShare(share);
        },

        async takeShare(id) {
            if (typeof caches === 'undefined' || !/^[0-9a-f]{32}$/.test(String(id))) return null;
            let cache;
            try { cache = await caches.open(SHARE_CACHE); } catch (_) { return null; }
            const base = new URL('/app/share-target/' + id, location.origin).href;
            try {
                const res = await cache.match(base);
                if (!res) return null;
                const meta = await res.json();
                const list = Array.isArray(meta.files) ? meta.files.slice(0, SHARE_MAX_FILES) : [];
                const files = [];
                for (let i = 0; i < list.length; i++) {
                    const hit = await cache.match(base + '/' + i);
                    if (!hit) continue;
                    const blob = await hit.blob();
                    const info = list[i] || {};
                    files.push(new File([blob], shareLabel(info.name), { type: String(info.type || blob.type || '') }));
                }
                const text = typeof meta.text === 'string' ? meta.text : '';
                if (!text.trim() && !files.length) return null;
                return { text, files };
            } catch (_) {
                return null;
            } finally {
                try {
                    for (const key of await cache.keys()) {
                        if (key.url === base || key.url.startsWith(base + '/')) await cache.delete(key);
                    }
                } catch (_) { }
            }
        },

        offerShare(share) {
            this.openModal('modalShareTarget');
            this.pendingShare = share;
            const text = String(share.text || '').trim().replace(/\s+/g, ' ');
            const clipped = text.length > 80 ? text.slice(0, 80) + '…' : text;
            const n = share.files.length;
            const count = n ? (n === 1 ? t('1 file') : t('{n} files', { n })) : '';
            const summary = [count, clipped].filter(Boolean).join(' · ');
            $('shareTargetSummary').textContent = summary;
            $('shareTargetSummary').toggleAttribute('data-i18n-skip', !!clipped);
            $('shareTargetSummary').hidden = !summary;
            const search = $('shareTargetSearch');
            search.value = '';
            search.hidden = this.shareTargets('').length <= SHARE_SEARCH_ABOVE;
            this.renderShareTargets();
        },

        shareTargets(term) {
            const needle = String(term || '').toLowerCase().trim();
            return Store.conversations()
                .filter(c => !c.archived && !c.support)
                .filter(c => !needle
                    || (c.title || '').toLowerCase().includes(needle)
                    || (c.tags || []).some(x => String(x).toLowerCase().includes(needle)))
                .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        },

        renderShareTargets() {
            const list = $('shareTargetList');
            list.innerHTML = '';
            const fresh = el('button', 'chip-menu-item');
            fresh.type = 'button';
            fresh.dataset.share = 'new';
            fresh.appendChild(Icons.node('plus', { size: 14 }));
            fresh.appendChild(el('span', 'chip-menu-label', t('New chat')));
            fresh.addEventListener('click', () => this.acceptShare(null));
            list.appendChild(fresh);
            const all = this.shareTargets('');
            const shown = this.shareTargets($('shareTargetSearch').value);
            if (all.length) list.appendChild(el('div', 'chip-menu-head', t('Your chats')));
            for (const conv of shown) {
                const row = el('button', 'chip-menu-item'
                    + (this.conv && this.conv.id === conv.id ? ' is-active' : ''));
                row.type = 'button';
                row.dataset.share = conv.id;
                if (conv.pinned) row.appendChild(Icons.node('pin', { size: 11, filled: true }));
                row.appendChild(named(el('span', 'chip-menu-label'), conv.title, t('New chat')));
                row.addEventListener('click', () => this.acceptShare(conv));
                list.appendChild(row);
            }
            if (all.length && !shown.length) list.appendChild(el('p', 'hint share-target-none', t('No chat matches that.')));
        },

        async acceptShare(conv) {
            const share = this.pendingShare;
            this.closeModals();
            if (!share) return;
            const target = conv ? Store.conversation(conv.id) : null;
            if (target) {
                if (!this.conv || this.conv.id !== target.id) this.open(target);
            } else if (!this.conv || Store.messages(this.conv.id).length) {
                this.open(this.newConversation());
            }
            const input = $('input');
            const text = String(share.text || '').trim();
            if (text) {
                const draft = input.value.trim();
                input.value = draft ? draft + '\n\n' + text : text;
                Store.setDraft(this.conv.id, input.value);
                this.autoGrow();
                this.updateHints();
            }
            if (share.files.length) await this.addFiles(share.files);
            input.focus();
        },

        // Workspaces

        openWorkspaces() {
            if (!this.workspaceDraft) this.resetWorkspaceForm();
            this.renderWorkspaces();
            this.openModal('modalWorkspaces');
        },

        resetWorkspaceForm() {
            this.workspaceEditing = null;
            this.workspaceDraft = { instructions: '', files: [], repoIds: [] };
            $('workspaceName').value = '';
            $('workspaceInstructions').value = '';
            $('workspaceFormTitle').textContent = t('New workspace');
            this.modalStatus('workspaceStatus', '');
            this.renderWorkspaceForm();
        },

        editWorkspace(id) {
            const space = Store.workspace(id);
            if (!space) return;
            this.workspaceEditing = id;
            this.workspaceDraft = {
                instructions: space.instructions || '',
                files: (space.files || []).map(f => Object.assign({}, f)),
                repoIds: (space.repoIds || []).slice()
            };
            $('workspaceName').value = space.name || '';
            $('workspaceInstructions').value = space.instructions || '';
            $('workspaceFormTitle').textContent = t('Edit workspace');
            this.modalStatus('workspaceStatus', '');
            this.renderWorkspaceForm();
        },

        renderWorkspaces() {
            const list = $('workspaceList');
            list.innerHTML = '';
            const spaces = Store.workspaces();
            const active = this.conv && this.conv.workspaceId;
            if (!spaces.length) {
                list.appendChild(el('p', 'hint',
                    t('No workspaces yet. One holds the instructions, files and repositories a run of chats shares.')));
            }
            for (const space of spaces) {
                const row = el('div', 'repo-row' + (space.id === active ? ' is-on' : ''));
                const main = el('div', 'repo-main');
                main.appendChild(named(el('span', 'repo-name'), space.name, t('Untitled')));
                main.appendChild(el('span', 'repo-sub', [
                    t('{n} files', { n: (space.files || []).length }),
                    t('{n} repos', { n: (space.repoIds || []).length })
                ].join(' · ')));
                main.style.cursor = 'pointer';
                main.addEventListener('click', () => this.useWorkspace(
                    space.id === active ? null : space.id));
                row.appendChild(main);
                const actions = el('div', 'row-actions');
                const use = el('button', 'row-btn',
                    space.id === active ? t('In this chat') : t('Use here'));
                use.type = 'button';
                use.addEventListener('click', () => this.useWorkspace(
                    space.id === active ? null : space.id));
                actions.appendChild(use);
                const edit = el('button', 'row-btn', t('Edit'));
                edit.type = 'button';
                edit.addEventListener('click', () => this.editWorkspace(space.id));
                actions.appendChild(edit);
                const del = el('button', 'row-btn danger', t('Delete'));
                del.type = 'button';
                del.addEventListener('click', async () => {
                    const go = await this.ask({
                        title: t('Delete this workspace?'),
                        body: t('Chats that used it keep everything already said, but stop starting with its context.'),
                        confirm: t('Delete')
                    });
                    if (!go) return;
                    Store.deleteWorkspace(space.id);
                    if (this.conv && this.conv.workspaceId === space.id) {
                        this.conv = Store.conversation(this.conv.id);
                    }
                    if (this.workspaceEditing === space.id) this.resetWorkspaceForm();
                    this.renderWorkspaces();
                    this.refreshToolbar();
                });
                actions.appendChild(del);
                row.appendChild(actions);
                list.appendChild(row);
            }
        },

        renderWorkspaceForm() {
            const draft = this.workspaceDraft;
            const picks = $('workspaceRepos');
            picks.innerHTML = '';
            const repos = Store.repos();
            if (!repos.length) {
                picks.appendChild(el('p', 'hint',
                    t('Connect a repository first and it can be attached here.')));
            }
            for (const repo of repos) {
                const on = draft.repoIds.includes(repo.id);
                const pick = el('button', 'repo-pick' + (on ? ' is-on' : ''),
                    repo.label || repo.repo);
                pick.type = 'button';
                pick.addEventListener('click', () => {
                    draft.repoIds = on
                        ? draft.repoIds.filter(x => x !== repo.id)
                        : draft.repoIds.concat([repo.id]);
                    this.renderWorkspaceForm();
                });
                picks.appendChild(pick);
            }

            const files = $('workspaceFiles');
            files.innerHTML = '';
            if (!draft.files.length) {
                files.appendChild(el('p', 'hint',
                    t('No files yet. Text and code go in whole; nothing is uploaded anywhere.')));
            }
            draft.files.forEach((file, i) => {
                const row = el('div', 'file-row');
                row.appendChild(Icons.node('copy', { size: 14 }));
                const main = el('div', 'file-main');
                main.appendChild(el('span', 'file-name', file.name));
                main.appendChild(el('span', 'file-sub',
                    Attach.humanSize(file.body.length)));
                row.appendChild(main);
                const del = el('button', 'row-btn danger', t('Remove'));
                del.type = 'button';
                del.addEventListener('click', () => {
                    draft.files.splice(i, 1);
                    this.renderWorkspaceForm();
                });
                row.appendChild(del);
                files.appendChild(row);
            });
        },

        async addWorkspaceFiles(fileList) {
            const draft = this.workspaceDraft;
            let added = 0;
            for (const file of Array.from(fileList || [])) {
                try {
                    const built = await Attach.fromFile(file);
                    if (!built || built.kind !== 'text') {
                        this.modalStatus('workspaceStatus',
                            t('Only text and code can be project knowledge.'), 'warn');
                        continue;
                    }
                    draft.files.push({
                        id: Store.uid(),
                        name: built.name,
                        mime: built.mime,
                        body: built.text
                    });
                    added++;
                } catch (e) {
                    this.modalStatus('workspaceStatus', (e && e.message) || t('That file could not be read.'), 'warn');
                }
            }
            if (added) this.modalStatus('workspaceStatus', '');
            this.renderWorkspaceForm();
        },

        saveWorkspace() {
            const name = ($('workspaceName').value || '').trim();
            if (!name) {
                this.modalStatus('workspaceStatus', t('Give the workspace a name.'), 'warn');
                return;
            }
            const draft = this.workspaceDraft;
            const saved = Store.saveWorkspace({
                id: this.workspaceEditing || undefined,
                name,
                instructions: ($('workspaceInstructions').value || '').trim(),
                files: draft.files,
                repoIds: draft.repoIds
            });
            this.resetWorkspaceForm();
            this.renderWorkspaces();
            this.refreshToolbar();
            this.modalStatus('workspaceStatus', t('Saved {name}.', { name: saved.name }), 'ok');
        },

        useWorkspace(id) {
            if (!this.conv) return;
            this.conv = this.patchCurrent({ workspaceId: id });
            this.renderWorkspaces();
            this.refreshToolbar();
            this.toast(id
                ? t('This chat starts with that workspace.')
                : t('This chat is on its own again.'));
        },

        // Compare

        async openCompare(prefill) {
            this.openModal('modalCompare');
            $('compareGrid').hidden = true;
            $('compareGrid').innerHTML = '';
            this.compare = null;
            this.comparePicks = { a: null, b: null };
            this.modalStatus('compareStatus', '');
            const text = prefill != null ? prefill : ($('input').value || '').trim();
            if (text) $('comparePrompt').value = text;

            const slots = $('compareSlots');
            slots.hidden = true;
            $('compareTotal').hidden = true;
            if (!this.models) {
                const wait = el('div', 'catalog-wait');
                slots.parentNode.insertBefore(wait, slots);
                try { this.models = await Api.models(); } catch (_) { this.models = null; }
                wait.remove();
            }
            if (!this.compareModels().length) {
                this.modalStatus('compareStatus',
                    t('The model catalog is unavailable right now.'), 'warn');
                return;
            }
            const current = this.chatModel().pro;
            this.comparePicks = this.compareDefaults(current ? current.key : null);
            slots.hidden = false;
            this.renderCompareSlots();
        },

        compareModels() {
            const models = (this.models && this.models.models) || [];
            return models.filter(m => m && m.key && (m.kind || 'chat') === 'chat' && !m.command);
        },

        compareMaker(m) {
            const group = ((this.models && this.models.groups) || []).find(g => (g.keys || []).includes(m.key)) || {};
            return Icons.canonical(m.authorSlug || group.authorSlug || m.author || '');
        },

        compareDefaults(pinned) {
            const chats = this.compareModels();
            if (!chats.length) return { a: null, b: null };
            const rank = (m) => {
                const starred = this.favourites.includes(m.key) ? 0 : 1;
                const at = POPULAR_MAKERS.indexOf(this.compareMaker(m));
                return starred * 100 + (at < 0 ? POPULAR_MAKERS.length : at);
            };
            const order = new Map(chats.map((m, i) => [m.key, i]));
            const ranked = chats.slice().sort((x, y) => rank(x) - rank(y) || order.get(x.key) - order.get(y.key));
            const a = chats.find(m => m.key === pinned) || ranked[0];
            const others = ranked.filter(m => m.key !== a.key);
            const b = others.find(m => this.compareMaker(m) !== this.compareMaker(a)) || others[0] || null;
            return { a, b };
        },

        compareRange(m) {
            const turn = this.modelTurnCredits(m);
            if (turn) return turn;
            const low = Number(m.credits) || 0;
            return { low, high: Math.max(low, Number(m.max) || low) };
        },

        compareTotalLabel(a, b) {
            const x = this.compareRange(a), y = this.compareRange(b);
            const low = creditAmount(x.low + y.low);
            const high = creditAmount(x.high + y.high);
            return low === high
                ? t('Both replies together: ~{n} credits', { n: low })
                : t('Both replies together: ~{low}–{high} credits', { low, high });
        },

        renderCompareSlots() {
            const picks = this.comparePicks || { a: null, b: null };
            const busy = !!this._compareBusy;
            for (const [slot, id, tag] of [['a', 'compareA', t('Model A')], ['b', 'compareB', t('Model B')]]) {
                const button = $(id);
                button.disabled = busy;
                this.renderModelSlot(button, picks[slot], { tag, empty: t('Pick a model') });
            }
            const total = $('compareTotal');
            total.hidden = !(picks.a && picks.b);
            total.textContent = picks.a && picks.b ? this.compareTotalLabel(picks.a, picks.b) : '';
        },

        renderModelSlot(button, m, opts) {
            const o = opts || {};
            button.innerHTML = '';
            button.dataset.key = m ? m.key : '';
            const maker = m ? this.makerOf(m) : null;
            const name = m ? (m.label || m.key) : o.empty;
            button.setAttribute('aria-label', t('{slot}: {name}', { slot: o.tag || o.label, name }));
            if (maker) {
                button.appendChild(Icons.brand(maker.slug, { size: 32 }));
            } else {
                const glyph = el('span', 'compare-slot-glyph');
                glyph.appendChild(Icons.node('model', { size: 20 }));
                button.appendChild(glyph);
            }
            const text = el('span', 'compare-slot-text');
            if (o.tag || maker) {
                const kicker = el('span', 'compare-slot-kicker');
                if (o.tag) kicker.appendChild(el('span', 'compare-slot-tag', o.tag));
                if (maker) kicker.appendChild(document.createTextNode((o.tag ? ' · ' : '') + maker.name));
                text.appendChild(kicker);
            }
            text.appendChild(el('span', 'compare-slot-name', name));
            const priced = m && (m.credits != null || this.modelTurnCredits(m));
            if (priced) text.appendChild(el('span', 'compare-slot-cost', this.modelPrice(m)));
            else if (!m && o.note) text.appendChild(el('span', 'compare-slot-note', o.note));
            button.appendChild(text);
            const change = el('span', 'compare-slot-change', t('Change'));
            change.appendChild(Icons.node('chevron', { size: 16 }));
            button.appendChild(change);
            for (const child of button.children) child.setAttribute('aria-hidden', 'true');
        },

        pickCompare(slot) {
            if (this._compareBusy || !this.comparePicks) return;
            const first = slot === 'a';
            const current = this.comparePicks[first ? 'a' : 'b'];
            const other = this.comparePicks[first ? 'b' : 'a'];
            this.openModels(null, {
                over: true,
                from: $(first ? 'compareA' : 'compareB'),
                title: first ? t('Pick Model A') : t('Pick Model B'),
                current: current ? current.key : null,
                taken: other ? {
                    key: other.key,
                    note: first ? t('Already picked as Model B') : t('Already picked as Model A')
                } : null,
                pick: (m) => {
                    if (!this.comparePicks || (other && other.key === m.key)) return;
                    this.comparePicks[first ? 'a' : 'b'] = m;
                    this.modalStatus('compareStatus', '');
                    this.renderCompareSlots();
                }
            });
        },

        compareSeed(limit) {
            return this.seedFrom(Store.messages(this.conv.id), limit);
        },

        seedFrom(kept, limit) {
            return kept
                .filter(x => x.role === 'self' || x.role === 'bot')
                .slice(-(limit || 8))
                .map(x => `${x.role === 'self' ? 'User' : 'Assistant'}: ${MD.plain(x.content).slice(0, 700)}`)
                .join('\n\n');
        },

        reseed(conv) {
            Store.setThread(conv.id, []);
            return this.patchChat(conv, {
                rootId: window.NymbotHex.hex(crypto.getRandomValues(new Uint8Array(32))),
                seed: this.seedFrom(Store.messages(conv.id)) || null
            });
        },

        chatSnapshot(conv) {
            const live = Store.conversation(conv.id) || conv;
            return {
                id: conv.id,
                messages: Store.messages(conv.id).slice(),
                thread: Store.thread(conv.id).slice(),
                rootId: live.rootId,
                seed: live.seed || null,
                stats: live.stats || null
            };
        },

        restoreSnapshot(snap) {
            const conv = Store.conversation(snap.id);
            if (!conv) return;
            Store.saveMessages(snap.id, snap.messages);
            Store.setThread(snap.id, snap.thread);
            const next = this.patchChat(conv, { rootId: snap.rootId, seed: snap.seed, stats: snap.stats });
            if (this.conv && next && next.id === this.conv.id) {
                this.renderMessages();
                this.renderArtifactStrip();
            }
            this.renderList();
        },

        async runCompare() {
            if (this._compareBusy) return;
            const conv = this.conv;
            if (!conv) return;
            const seed = this.seedFrom(Store.messages(conv.id));
            const text = ($('comparePrompt').value || '').trim();
            if (!text) {
                this.modalStatus('compareStatus', t('Type a prompt for both of them first.'), 'warn');
                return;
            }
            const picks = this.comparePicks || {};
            const a = picks.a, b = picks.b;
            if (!a || !b || a.key === b.key) {
                this.modalStatus('compareStatus', t('Pick two different models.'), 'warn');
                return;
            }

            // Both answers come from frontier models, so both are charged to the Pro balance.
            const price = (a.credits || 1) + (b.credits || 1);
            const estimates = [a, b].map(m => Chat.estimateCredits(text, this.settings, Object.assign({}, conv, { proModel: m, mediaModel: null }), {}, this.models));
            if (conv.anon) {
                this._compareBusy = true;
                this.renderCompareSlots();
                await this.fundAnonTier(conv, 'pro', Math.max(price, estimates.reduce((n, e) => n + (Number(e.high) || 0), 0)));
                this._compareBusy = false;
                this.renderCompareSlots();
                if (this.conv !== conv && (!this.conv || this.conv.id !== conv.id)) return;
            }
            const have = (conv.anon ? this.anonBalance : this.balance).pro;
            if (have != null && have < price) {
                this.modalStatus('compareStatus',
                    t('Comparing spends Pro credits: {n} for these two, and you have {have}.',
                        { n: num(price), have: creditAmount(have) }), 'warn');
                const add = el('button', 'btn btn-small btn-ghost status-act', t('Add Pro credits'));
                add.type = 'button';
                add.addEventListener('click', () => this.openCredits({ tier: 'pro' }));
                $('compareStatus').appendChild(add);
                return;
            }
            let maxCost = null;
            if (Caps.any(conv)) {
                const [estA, estB] = estimates;
                const low = Math.max(price, (Number(estA.low) || 0) + (Number(estB.low) || 0));
                const high = Math.max(price, (Number(estA.max) || Number(estA.high) || 0) + (Number(estB.max) || Number(estB.high) || 0));
                const gate = await Caps.gate(this, conv, { tier: 'pro', low, high });
                if (!gate.go) return;
                const room = gate.waived ? null : Caps.maxCost(conv, true, this.models);
                if (room != null) maxCost = Math.max(0.001, Math.floor(room / 2 * 1000) / 1000);
            }
            const go = await this.ask({
                title: t('Ask both?'),
                body: t('{a} and {b} each answer once, so this costs two replies — about {n} Pro credits.',
                    { a: a.label, b: b.label, n: num(price) }),
                confirm: t('Ask both')
            });
            if (!go) return;

            const live = Store.conversation(conv.id) || conv;
            const turn = this.beginTurn(live, null, { quiet: true });
            this.modalStatus('compareStatus', t('Waiting on both…'));
            $('compareGrid').hidden = false;
            $('compareGrid').innerHTML = '';
            this._compareBusy = true;
            this.renderCompareSlots();
            let out;
            try {
                out = await Chat.compare(live, text, this.settings, [a, b], {
                    seed,
                    maxCost,
                    controller: turn.controller
                });
            } catch (e) {
                this.endTurn(turn);
                this._compareBusy = false;
                this.renderCompareSlots();
                this.modalStatus('compareStatus', (e && e.message) || t('The request failed.'), 'warn');
                return;
            }
            this.endTurn(turn);
            this._compareBusy = false;
            this.renderCompareSlots();
            this.compare = { prompt: text, runs: out, convId: conv.id };
            const spent = out.reduce((n, r) => n + ((r.result && r.result.cost) || 0), 0);
            Store.recordUsage(spent, true);
            this.bumpStats(Store.conversation(conv.id) || live, spent, true);
            const balance = out.map(r => r.result).filter(r => r && r.balance != null).pop();
            if (balance) {
                this.creditBalance(balance.pro,
                    balance.balanceCredits != null ? balance.balanceCredits : balance.balance, live);
            }
            this.modalStatus('compareStatus', out.every(r => r.ok)
                ? t('Both answered. Keep the one you want to carry on from.')
                : t('One of them did not answer.'), out.every(r => r.ok) ? 'ok' : 'warn');
            this.renderCompare();
        },

        renderCompare() {
            const grid = $('compareGrid');
            grid.innerHTML = '';
            if (!this.compare) { grid.hidden = true; return; }
            grid.hidden = false;
            this.compare.runs.forEach((run, i) => {
                const col = el('div', 'compare-col');
                const head = el('div', 'compare-head');
                head.appendChild(Icons.node('model', { size: 13 }));
                head.appendChild(el('span', 'compare-name', run.model.label));
                const maker = this.makerOf(run.model);
                if (maker) head.appendChild(this.makerMark(maker));
                if (run.ok) {
                    head.appendChild(el('span', 'compare-cost',
                        t('{n} credits', { n: creditAmount(run.result.costCredits != null ? run.result.costCredits : (run.result.cost || 0)) })));
                }
                col.appendChild(head);
                const body = el('div', 'compare-body' + (run.ok ? '' : ' is-error'));
                if (run.ok) {
                    body.innerHTML = MD.render(run.result.reply, {
                        wrap: this.settings.codeWrap,
                        lineNumbers: this.settings.lineNumbers
                    });
                } else {
                    body.textContent = run.error;
                }
                col.appendChild(body);
                const foot = el('div', 'compare-foot');
                if (run.ok) {
                    const keep = el('button', 'btn btn-primary', t('Keep this one'));
                    keep.type = 'button';
                    keep.addEventListener('click', () => this.keepCompare(i));
                    foot.appendChild(keep);
                    const copy = el('button', 'btn', t('Copy'));
                    copy.type = 'button';
                    copy.addEventListener('click', () => this.writeClipboard(run.result.reply));
                    foot.appendChild(copy);
                }
                col.appendChild(foot);
                grid.appendChild(col);
            });
        },

        /// The worker never saw this turn, so the chat takes a fresh thread with the transcript as its seed.
        keepCompare(index) {
            const run = this.compare && this.compare.runs[index];
            if (!run || !run.ok) return;
            const cid = this.compare.convId || (this.conv && this.conv.id);
            if (!cid) return;
            const here = () => !!(this.conv && this.conv.id === cid);

            const mine = {
                id: Store.uid(), role: 'self', content: this.compare.prompt, ts: Date.now()
            };
            const reply = {
                id: Store.uid(),
                role: 'bot',
                content: run.result.reply,
                thinking: run.result.thinking || null,
                cost: run.result.cost || 0,
                pro: run.result.pro !== false,
                model: run.model.label,
                ...this.modelStamp(run.model.label, [run.model]),
                sources: run.result.sources || null,
                team: Team.carry(run.result),
                followUps: run.result.followUps || null,
                serverRuns: run.result.serverRuns || null,
                serverRunCredits: run.result.serverRunCredits || 0,
                calls: run.result.modelCalls || 1,
                task: run.result.taskType || null,
                ts: Date.now()
            };
            Store.addMessage(cid, mine);
            Store.addMessage(cid, reply);
            Artifacts.harvest(cid, reply);

            let kept = Store.updateConversation(cid, {
                rootId: window.NymbotHex.hex(crypto.getRandomValues(new Uint8Array(32))),
                seed: this.seedFrom(Store.messages(cid))
            });
            Store.dropThread(cid);
            if (!kept.title) {
                kept = Store.updateConversation(cid, { title: Chat.titleFor(this.compare.prompt) });
                if (here()) titled(kept.title, t('New chat'));
            }
            if (here()) this.conv = kept;

            this.compare = null;
            this.closeModals();
            if (here()) {
                $('input').value = '';
                Store.setDraft(cid, '');
                this.autoGrow();
                this.renderMessages();
                this.renderArtifactStrip();
            }
            this.renderList();
            this.toast(t('Kept {model}.', { model: run.model.label }));
        },

        codeAction(act, id, node) {
            const block = document.querySelector(`.code-block[data-code-id="${id}"]`)
                || (node && node.closest('.code-block'));
            if (!block) return;
            const source = block.querySelector('.code-source');
            const body = source ? source.value : '';
            if (act === 'code-copy') {
                this.writeClipboard(body);
            } else if (act === 'code-wrap') {
                block.classList.toggle('is-wrapped');
            } else if (act === 'code-download') {
                const lang = (node && node.dataset.lang) || 'txt';
                const ext = { js: 'js', ts: 'ts', dart: 'dart', py: 'py', json: 'json', html: 'html', css: 'css', sh: 'sh', sql: 'sql', md: 'md' }[lang] || 'txt';
                Exporter.download('snippet.' + ext, 'text/plain', body);
            } else if (act === 'code-preview') {
                this.openModal('modalPreview');
                this.showPreview('previewFrame', body);
            }
        },

        async importBackup(file) {
            try {
                const payload = await Exporter.readFile(file);
                const choice = await this.ask({
                    title: t('Import a backup'),
                    body: t('Add these conversations to the ones already here, or replace everything?'),
                    confirm: t('Add'),
                    alt: t('Replace everything'),
                    altDanger: true,
                    cancel: t('Cancel')
                });
                if (!choice) return;
                if (choice === 'alt') {
                    const sure = await this.ask({
                        title: t('Replace everything?'),
                        body: t('Every conversation on this device is deleted and replaced with the ones in the backup. This cannot be undone.'),
                        confirm: t('Replace everything'),
                        danger: true
                    });
                    if (!sure) return;
                }
                const mode = choice === 'alt' ? 'replace' : 'merge';
                const count = Store.importAll(payload, mode);
                const skipped = mode === 'merge'
                    ? Math.max(0, (payload.conversations || []).length - count)
                    : 0;
                this.settings = Store.settings();
                this.applyAppearance();
                this.renderList();
                const list = Store.conversations();
                this.open(list.length ? list[0] : this.newConversation());
                this.modalStatus('appearanceStatus', skipped
                    ? t('Imported {n} conversations. {m} were already here, so they were skipped.', { n: count, m: skipped })
                    : t('Imported {n} conversations.', { n: count }), 'ok');
            } catch (e) {
                this.modalStatus('appearanceStatus', t('That file could not be read.'), 'warn');
            }
        },

        // Anonymous mode

        openAnon() {
            const s = this.settings;
            $('anonToggle').checked = Anon.enabled();
            $('anonAutoTop').checked = !!s.anonAutoTop;
            $('anonAutoFloor').value = String(s.anonAutoTopFloor ?? 10);
            $('anonAutoAmount').value = String(s.anonAutoTopAmount ?? 25);
            $('anonAutoTier').value = s.anonAutoTopTier || 'both';
            this.syncAnonFields();
            $('anonStatus').textContent = '';
            $('anonBalances').textContent = t('Checking balances…');
            this.openModal('modalAnon');
            const inAnonChat = !!(this.conv && this.conv.anon);
            const payer = inAnonChat ? Anon.forConv(this.conv) : (Anon.ready() ? Anon.forConv(null) : null);
            Anon.balances(payer).then((b) => {
                const box = $('anonBalances');
                box.innerHTML = '';
                box.appendChild(el('div', null, t('Your nym: {standard} Standard · {pro} Pro',
                    { standard: b.identity ?? '–', pro: b.identityPro ?? '–' })));
                const last = Anon.lastKnown();
                const here = payer ? last.keys[payer.pk] : null;
                box.appendChild(el('div', null, (inAnonChat
                    ? t('This chat\'s key: {standard} Standard · {pro} Pro', { standard: (here && here.standard) ?? '–', pro: (here && here.pro) ?? '–' })
                    : t('Throwaway key: {standard} Standard · {pro} Pro', { standard: (here && here.standard) ?? '–', pro: (here && here.pro) ?? '–' }))));
                if (Object.keys(last.keys).length > 1) {
                    box.appendChild(el('div', null, t('All throwaway keys, as of each one\'s last use: {standard} Standard · {pro} Pro',
                        { standard: last.total.standard, pro: last.total.pro })));
                }
                const held = Anon.vouchers();
                if (held.standard || held.pro) {
                    box.appendChild(el('div', null, t('Vouchers on this device: {standard} Standard · {pro} Pro',
                        { standard: held.standard, pro: held.pro })));
                }
            }).catch(() => { $('anonBalances').textContent = t('Could not read the balances.'); });
        },

        syncAnonFields() {
            const limits = $('anonLimits');
            if (limits) {
                limits.textContent = [
                    t('Push notifications for anonymous chats are off; you\'ll be notified while the app is open.'),
                    t('Saved memories, server schedules and background runs stay out of anonymous chats.'),
                    t('A repository you use in one still sends its access token with each request, never stored, and that token can tell the forge and Nymbot which account it belongs to.')
                ].join(' ');
            }
            const on = Anon.enabled();
            const auto = !!this.settings.anonAutoTop;
            $('anonFunding').hidden = !on;
            $('anonOffHint').hidden = on;
            $('anonAutoFields').hidden = !auto;
            $('anonAutoTier').hidden = !auto;
            $('anonAutoTierLabel').hidden = !auto;
        },

        setAnon(on) {
            Anon.setEnabled(on);
            this.syncAnonFields();
            const conv = this.conv;
            if (conv && !!conv.anon !== on) {
                const empty = !Store.messages(conv.id).some(m => m.role === 'self' || m.role === 'bot');
                if (empty) {
                    this.conv = Store.updateConversation(conv.id, { anon: on });
                    this.anonTitle(on);
                    this.renderList();
                    this.modalStatus('anonStatus', on
                        ? t('This chat is anonymous now.')
                        : t('This chat uses your nym now.'), 'ok');
                } else if (on) {
                    this.open(this.newConversation());
                    this.renderList();
                    this.modalStatus('anonStatus',
                        t('Opened a new anonymous chat. The one you were in started under your nym, so it stays that way.'), 'ok');
                } else {
                    this.modalStatus('anonStatus',
                        t('New chats use your nym. This one started anonymously, so it stays that way.'), 'ok');
                }
            }
            this.refreshToolbar();
            this.renderBalance();
        },

        async runAutoTopUp(options) {
            const opts = options || {};
            const conv = opts.conv || (this.conv && this.conv.anon ? this.conv : null);
            if (!this.settings.anonAutoTop || !(Anon.enabled() || conv)) return null;
            const identity = conv ? Anon.forConv(conv) : (Anon.ready() ? Anon.forConv(null) : null);
            if (!identity) return null;
            const moved = await Anon.autoTopUp(Object.assign({}, opts, { identity, held: !!conv })).catch(() => null);
            if (!moved) return null;
            const parts = [];
            if (moved.standard) parts.push(t('{n} Standard', { n: moved.standard }));
            if (moved.pro) parts.push(t('{n} Pro', { n: moved.pro }));
            const text = t('Moved {what} onto the throwaway key.', { what: parts.join(', ') });
            if (opts.announce) this.toast(text);
            else if (conv || this.conv) this.note(text, (conv || this.conv).id);
            if (!conv) this.refreshBalance();
            else if (this.conv && this.conv.id === conv.id) this.refreshAnonBalance().catch(() => { });
            if (!$('modalAnon').hidden) this.openAnon();
            return moved;
        },

        async moveCredits() {
            const amount = parseInt($('anonAmount').value, 10);
            const tier = $('anonTier').value === 'pro' ? 'pro' : 'standard';
            const inAnonChat = !!(this.conv && this.conv.anon);
            if (!Anon.enabled() && !inAnonChat) {
                this.modalStatus('anonStatus', t('Turn anonymous mode on first.'), 'warn');
                return;
            }
            this.modalStatus('anonStatus', t('Moving credits…'));
            try {
                const payer = inAnonChat ? Anon.forConv(this.conv) : null;
                const credited = await Anon.moveCredits(amount, tier, payer);
                this.modalStatus('anonStatus', tier === 'pro'
                    ? t('Moved {n} Pro credits onto the throwaway key.', { n: num(credited) })
                    : t('Moved {n} credits onto the throwaway key.', { n: num(credited) }), 'ok');
                $('anonAmount').value = '';
                this.openAnon();
            } catch (e) {
                this.modalStatus('anonStatus', e.message || t('Could not move credits.'), 'warn');
            }
        },

        // Credits

        openCredits(opts) {
            const o = opts || {};
            if (!this.invoice && !this._invoiceRestored) this.invoice = this.restoreInvoice();
            this._invoiceRestored = true;
            const live = this.invoice;
            const anonChat = !!(this.conv && this.conv.anon);
            $('creditReason').textContent = o.reason || '';
            $('creditReason').hidden = !o.reason;
            $('creditMore').hidden = anonChat;
            $('creditAnonRow').hidden = anonChat;
            $('creditAnon').checked = !!o.anon && !anonChat;
            $('creditMore').open = !!o.anon && !anonChat;
            const asked = o.tier === 'pro' || o.tier === 'standard' ? o.tier : null;
            const amount = Number(o.amount) > 0 ? Math.floor(Number(o.amount)) : null;
            if (live) {
                $('creditAmount').value = live.credits;
                this.setCreditTier(live.tier);
                this.showInvoice(live);
                this.modalStatus('creditStatus', live.paid
                    ? t('Your payment arrived. Tap Add my credits to finish.')
                    : t('Pay {sats} sats. This updates the moment it settles.', { sats: num(live.sats) }));
            } else {
                this.resetInvoice();
                $('creditStatus').textContent = '';
                this.creditTier = asked || (this.proTier() ? 'pro' : 'standard');
                if (asked || amount) this.setCreditTier(this.creditTier, amount);
                else this.showCreditStep1();
            }
            this.renderCreditBalances();
            this.openModal('modalCredits');
            if (live && !live.paid && !live.polling) this.pollInvoice(live);
            this.resumeInvoices().catch(() => { });
        },

        showCreditStep1() {
            $('creditStep1').hidden = false;
            $('creditStep2').hidden = true;
            $('creditBack').hidden = true;
            $('creditsTitle').textContent = t('Credits');
            this.renderCreditBalances();
        },

        setCreditTier(tier, amount) {
            if (tier !== 'standard' && tier !== 'pro') return;
            if (this.invoice && !this.invoice.paid && this.invoice.tier !== tier) this.resetInvoice();
            this.creditTier = tier;
            $('creditStep1').hidden = true;
            $('creditStep2').hidden = false;
            $('creditBack').hidden = false;
            $('creditsTitle').textContent = tier === 'pro' ? t('Add Pro credits') : t('Add Standard credits');
            if (!this.invoice) {
                $('creditAmount').value = amount > 0 ? amount : CREDIT_DEFAULT;
                $('creditStatus').textContent = '';
            }
            this.renderCreditHave();
            this.renderCreditPresets();
            this.creditSats();
            if (!this.models) {
                const loading = this.loadMentionModels();
                if (loading) loading.then(() => {
                    if ($('creditStep2').hidden || this.creditTier !== tier) return;
                    this.renderCreditPresets();
                    this.creditSats();
                });
            }
        },

        creditBack() {
            if (this.invoice && !$('invoiceBox').hidden) {
                this.resetInvoice();
                $('creditStatus').textContent = '';
                this.creditSats();
                return;
            }
            this.showCreditStep1();
        },

        renderCreditHave() {
            const tier = this.creditTier === 'pro' ? 'pro' : 'standard';
            const value = this.balance[tier];
            const price = t('{n} sats per credit', { n: num(C.satsPerCredit[tier]) });
            const have = value == null ? '' : (tier === 'pro'
                ? t('You have {n} Pro credits', { n: creditAmount(value) })
                : t('You have {n} Standard credits', { n: creditAmount(value) }));
            $('creditHave').textContent = have ? have + ' · ' + price : price;
        },

        renderCreditPresets() {
            const grid = $('amountGrid');
            grid.innerHTML = '';
            const tier = this.creditTier === 'pro' ? 'pro' : 'standard';
            for (const n of CREDIT_PRESETS[tier]) {
                const sats = n * C.satsPerCredit[tier];
                const extra = this.creditsWithBonus(n, sats) - n;
                const b = el('button', 'credit-preset');
                b.type = 'button';
                b.dataset.credits = String(n);
                b.appendChild(el('span', 'credit-preset-main',
                    t('{credits} credits · {sats} sats', { credits: num(n), sats: num(sats) })));
                if (extra > 0) b.appendChild(el('span', 'credit-preset-bonus', t('+{n} bonus', { n: num(extra) })));
                b.addEventListener('click', () => { $('creditAmount').value = n; this.creditSats(); });
                grid.appendChild(b);
            }
            this.markCreditPreset();
        },

        markCreditPreset() {
            const credits = parseInt($('creditAmount').value, 10) || 0;
            for (const b of document.querySelectorAll('#amountGrid .credit-preset')) {
                const on = Number(b.dataset.credits) === credits;
                b.classList.toggle('is-active', on);
                b.setAttribute('aria-pressed', String(on));
            }
        },

        keptInvoices() {
            const list = Store.read('pendingInvoices', []);
            const now = Date.now();
            return (Array.isArray(list) ? list : [])
                .filter(x => x && /^[0-9a-f]{64}$/i.test(x.invoiceId || '') && now - (Number(x.createdAt) || 0) < INVOICE_KEPT_MS);
        },

        keepInvoice(invoice) {
            const rest = this.keptInvoices().filter(x => x.invoiceId !== invoice.id);
            rest.push({
                invoiceId: invoice.id, pr: invoice.pr, tier: invoice.tier, credits: invoice.credits,
                sats: invoice.sats, anon: !!(invoice.opts && invoice.opts.signer),
                anonPk: invoice.opts && invoice.opts.signer ? invoice.opts.signer.pubkey : null,
                createdAt: invoice.createdAt || Date.now(),
                paid: !!invoice.paid
            });
            Store.write('pendingInvoices', rest.slice(-8));
        },

        forgetInvoice(id) {
            Store.write('pendingInvoices', this.keptInvoices().filter(x => x.invoiceId !== id));
        },

        invoiceOpts(kept) {
            if (!kept.anon) return {};
            const payer = Anon.identity(kept.anonPk) || Anon.forConv(null);
            return payer ? { signer: Anon.signer(payer) } : null;
        },

        restoreInvoice() {
            const kept = this.keptInvoices().filter(x => x.pr);
            for (let i = kept.length - 1; i >= 0; i--) {
                const opts = this.invoiceOpts(kept[i]);
                if (!opts) continue;
                const k = kept[i];
                return {
                    id: k.invoiceId, pr: k.pr, tier: k.tier === 'pro' ? 'pro' : 'standard',
                    credits: k.credits, sats: k.sats, opts, paid: !!k.paid, createdAt: k.createdAt
                };
            }
            return null;
        },

        async resumeInvoices() {
            if (this._resumingInvoices) return;
            this._resumingInvoices = true;
            try {
                const held = Store.read('pendingInvoices', null);
                if (held != null && (!Array.isArray(held) || held.length !== this.keptInvoices().length)) {
                    Store.write('pendingInvoices', this.keptInvoices());
                }
                for (const kept of this.keptInvoices()) {
                    if (this.invoice && this.invoice.id === kept.invoiceId) continue;
                    const opts = this.invoiceOpts(kept);
                    if (!opts) continue;
                    let check;
                    try { check = (await Api.checkInvoice(kept.invoiceId, opts)).data; } catch (_) { continue; }
                    if (this.invoice && this.invoice.id === kept.invoiceId) continue;
                    if (check && check.claimed) { this.forgetInvoice(kept.invoiceId); continue; }
                    if (check && /unknown or expired/i.test(check.error || '')) { this.forgetInvoice(kept.invoiceId); continue; }
                    if (!check || !check.paid) continue;
                    let data;
                    try { data = (await Api.claimCredits(kept.invoiceId, opts)).data; } catch (_) { continue; }
                    if (data && !data.error) {
                        this.forgetInvoice(kept.invoiceId);
                        const tier = kept.tier === 'pro' ? 'pro' : 'standard';
                        if (!opts.signer) {
                            this.balance[tier] = data.balanceCredits != null ? data.balanceCredits : data.balance;
                            this.renderBalance();
                            this.renderCreditBalances();
                        }
                        this.toast(tier === 'pro'
                            ? t('A payment from earlier arrived: {n} Pro credits added.', { n: num(kept.credits || 0) })
                            : t('A payment from earlier arrived: {n} Standard credits added.', { n: num(kept.credits || 0) }));
                    } else if (data && /already claimed/i.test(data.error || '')) {
                        this.forgetInvoice(kept.invoiceId);
                    }
                }
            } finally {
                this._resumingInvoices = false;
            }
        },

        renderCreditBalances() {
            if (!$('creditBalances')) return;
            for (const tier of ['standard', 'pro']) {
                const value = this.balance[tier];
                const pro = tier === 'pro';
                $(pro ? 'creditHavePro' : 'creditHaveStandard').textContent =
                    value == null ? '—' : t('{n} credits', { n: creditAmount(value) });
                $(pro ? 'creditPricePro' : 'creditPriceStandard').textContent =
                    t('{n} sats per credit', { n: num(C.satsPerCredit[tier]) });
            }
            const onFree = this.onFreeAllowance();
            const free = this.freeLeft();
            $('creditFree').hidden = !onFree;
            $('creditFree').textContent = !onFree ? ''
                : (free != null ? t('Free replies left today: {n}.', { n: num(free) }) : t('You\'re on today\'s free replies.'));
            if (!$('creditStep2').hidden) this.renderCreditHave();
        },

        showInvoice(invoice) {
            $('invoiceText').value = invoice.pr;
            $('invoiceOpen').href = 'lightning:' + invoice.pr;
            try { QR.draw($('invoiceQr'), invoice.pr.toUpperCase(), { width: 240 }); } catch (_) { }
            $('invoiceBox').hidden = false;
            $('creditPick').hidden = true;
            $('creditCheck').hidden = false;
            $('creditBuy').textContent = invoice.paid ? t('Add my credits') : t('New invoice');
            window.NymbotWallet.paintPay();
        },

        resetInvoice() {
            this.invoice = null;
            $('invoiceBox').hidden = true;
            $('creditPick').hidden = false;
            $('invoiceText').value = '';
            $('invoiceOpen').href = '#';
            const canvas = $('invoiceQr');
            const ctx = canvas.getContext ? canvas.getContext('2d') : null;
            if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
            $('creditCheck').hidden = true;
            $('creditBuy').textContent = t('Create invoice');
        },

        creditWorking(on) {
            this.creditBusy = on;
            $('creditBuy').disabled = on;
            $('creditCheck').disabled = on;
        },

        async checkPaid() {
            const invoice = this.invoice;
            if (!invoice || this.creditBusy) return;
            if (invoice.paid) { await this.claimInvoice(invoice); return; }
            this.creditWorking(true);
            this.modalStatus('creditStatus', t('Checking your payment…'));
            let data;
            try {
                ({ data } = await Api.checkInvoice(invoice.id, invoice.opts));
            } finally {
                this.creditWorking(false);
            }
            if (this.invoice !== invoice) return;
            if (data && data.paid) {
                this.markPaid(invoice);
                await this.claimInvoice(invoice);
                return;
            }
            this.modalStatus('creditStatus', (data && data.error)
                || t('Not paid yet. Finish paying in your wallet, then tap it again.'), 'warn');
        },

        creditsWithBonus(credits, sats) {
            const permille = Math.round((1 + this.bulkBonus(sats)) * 1000);
            return Math.floor((credits * permille) / 1000);
        },

        bulkBonus(sats) {
            const rows = (this.models && this.models.bulkBonus) || [];
            const key = this.creditTier === 'pro' ? 'proSats' : 'standardSats';
            let best = 0;
            for (const row of rows) {
                const at = Number(row && row[key]) || 0;
                if (at > 0 && sats >= at) best = Math.max(best, Number(row.bonus) || 0);
            }
            return best;
        },

        creditSats() {
            const credits = Math.max(0, parseInt($('creditAmount').value, 10) || 0);
            const sats = credits * C.satsPerCredit[this.creditTier];
            const live = this.invoice;
            if (live && !live.paid && (live.credits !== credits || live.tier !== this.creditTier)) {
                this.resetInvoice();
                this.modalStatus('creditStatus',
                    t('That invoice was for a different amount. Create a new one.'), 'warn');
            }
            this.renderCreditPricingNote();
            this.markCreditPreset();
            if (!credits) { $('creditSats').textContent = ''; return; }
            const bonus = this.bulkBonus(sats);
            const got = this.creditsWithBonus(credits, sats);
            const line = this.creditTier === 'pro'
                ? t('{credits} Pro credits = {sats} sats', { credits: num(credits), sats: num(sats) })
                : t('{credits} Standard credits = {sats} sats', { credits: num(credits), sats: num(sats) });
            $('creditSats').textContent = got > credits
                ? line + ' ' + t('— you get {n}, with the {pct}% bulk bonus',
                    { n: num(got), pct: num(Math.round(bonus * 100)) })
                : line;
        },

        renderCreditPricingNote() {
            const box = $('creditPricingNote');
            if (!box) return;
            box.innerHTML = '';
            box.appendChild(document.createTextNode(this.creditTier === 'pro'
                ? t('Every reply is metered on the tokens it uses, so an ordinary question costs a fraction of a credit. Context you have already sent is billed at a tenth of the fresh rate, so a long chat does not re-pay for its own history.')
                : t('Every reply is metered on the tokens it uses, so a short question costs a fraction of a credit. Coding and reasoning questions cost more, because they are routed to bigger models.')));
            box.appendChild(document.createTextNode(' '));
            const a = el('a', null, t('Every model and what it costs'));
            a.href = 'https://nymbot.ai/docs/credits/';
            a.target = '_blank';
            a.rel = 'noopener';
            box.appendChild(a);
        },

        async buyCredits() {
            if (this.creditBusy) return;
            if (this.invoice && this.invoice.paid) { await this.claimInvoice(this.invoice); return; }

            const credits = Math.max(0, parseInt($('creditAmount').value, 10) || 0);
            if (!credits) { this.modalStatus('creditStatus', t('Enter how many credits to buy.'), 'warn'); return; }
            const sats = credits * C.satsPerCredit[this.creditTier];
            const tier = this.creditTier;

            this.resetInvoice();
            this.creditWorking(true);
            this.modalStatus('creditStatus', t('Creating an invoice…'));

            const toAnon = !$('creditAnonRow').hidden && $('creditAnon').checked;
            const opts = this.conv && this.conv.anon
                ? { signer: Anon.signer(Anon.forConv(this.conv)) }
                : (toAnon ? { signer: Anon.signer(Anon.forConv(null)) } : {});
            let data;
            try {
                ({ data } = await Api.createInvoice(sats, tier, null, opts));
            } finally {
                this.creditWorking(false);
            }
            if (!data || data.error || !data.pr) {
                this.modalStatus('creditStatus', (data && data.error) || t('Could not create an invoice.'), 'warn');
                return;
            }
            const invoice = { id: data.invoiceId, pr: data.pr, tier, credits, sats, opts, paid: false, createdAt: Date.now() };
            this.invoice = invoice;
            this.keepInvoice(invoice);
            this.showInvoice(invoice);
            this.creditSats();
            if (this.invoice !== invoice) return;
            this.modalStatus('creditStatus', t('Pay {sats} sats. This updates the moment it settles.', { sats: num(sats) }));
            this.pollInvoice(invoice);
        },

        async claimInvoice(invoice) {
            if (this.creditBusy) return false;
            this.creditWorking(true);
            this.modalStatus('creditStatus', t('Adding your credits…'));
            let data;
            try {
                ({ data } = await Api.claimCredits(invoice.id, invoice.opts));
            } finally {
                this.creditWorking(false);
            }
            if (data && (!data.error || /already claimed/i.test(data.error))) this.forgetInvoice(invoice.id);
            if (this.invoice !== invoice) return true;

            if (data && !data.error) {
                const value = data.balanceCredits != null ? data.balanceCredits : data.balance;
                const anonPk = invoice.opts && invoice.opts.signer ? invoice.opts.signer.pubkey : null;
                const here = this.conv && this.conv.anon ? Anon.forConv(this.conv) : null;
                if (anonPk) {
                    Anon.remember(anonPk, invoice.tier, value);
                    if (here && here.pk === anonPk) this.anonBalance[invoice.tier] = value;
                } else {
                    this.balance[invoice.tier] = value;
                }
                this.refreshToolbar();
                // Refresh the modal's balances, which are what the buyer is looking at.
                this.renderCreditBalances();
                this.resetInvoice();
                this.modalStatus('creditStatus', anonPk && !here
                    ? (invoice.tier === 'pro'
                        ? t('Credited to the throwaway key: {balance} Pro credits. Start an anonymous chat to spend them.',
                            { balance: creditAmount(data.balance) })
                        : t('Credited to the throwaway key: {balance} Standard credits. Start an anonymous chat to spend them.',
                            { balance: creditAmount(data.balance) }))
                    : (invoice.tier === 'pro'
                        ? t('Credited. Pro balance: {balance}. Create a new invoice to buy more.',
                            { balance: creditAmount(data.balance) })
                        : t('Credited. Standard balance: {balance}. Create a new invoice to buy more.',
                            { balance: creditAmount(data.balance) })), 'ok');
                return true;
            }
            if (data && /already claimed/i.test(data.error || '')) {
                this.resetInvoice();
                this.modalStatus('creditStatus',
                    t('That payment was already credited. Create a new invoice to buy more.'), 'ok');
                return true;
            }
            this.markPaid(invoice);
            this.modalStatus('creditStatus',
                (data && data.error) || t('Your payment could not be credited yet.'), 'warn');
            return false;
        },

        markPaid(invoice) {
            invoice.paid = true;
            if (this.keptInvoices().some(x => x.invoiceId === invoice.id)) this.keepInvoice(invoice);
            if (this.invoice === invoice) $('creditBuy').textContent = t('Add my credits');
            window.NymbotWallet.paintPay();
        },

        async pollInvoice(invoice) {
            invoice.polling = true;
            try {
                await this.pollInvoiceOnce(invoice);
            } finally {
                invoice.polling = false;
            }
        },

        async pollInvoiceOnce(invoice) {
            for (let i = 0; i < 90; i++) {
                await new Promise(r => setTimeout(r, 2000));
                if (this.invoice !== invoice) return;
                if (this.creditBusy) continue;
                let data;
                try { ({ data } = await Api.checkInvoice(invoice.id, invoice.opts)); } catch (_) { continue; }
                if (this.invoice !== invoice) return;
                if (data && /unknown or expired/i.test(data.error || '')) {
                    this.forgetInvoice(invoice.id);
                    this.resetInvoice();
                    this.modalStatus('creditStatus', t('That invoice has expired. Create a new one.'), 'warn');
                    return;
                }
                if (!data || !data.paid) continue;
                this.markPaid(invoice);
                if (await this.claimInvoice(invoice)) return;
                if (this.invoice !== invoice) return;
            }
            if (this.invoice !== invoice) return;
            if (invoice.paid) {
                this.modalStatus('creditStatus',
                    t('Your payment arrived but the credits are not added yet. Tap Add my credits to try again.'), 'warn');
                return;
            }
            this.modalStatus('creditStatus',
                t('Still waiting on this payment. If you have paid, tap I\u2019ve paid — otherwise create a new invoice.'), 'warn');
        },

        // Identity

        openSettings() {
            $('settingsWho').textContent = Identity.method === 'nip07'
                ? t('Signed in with a browser extension, which holds your key.')
                : Identity.isRemote
                    ? t('Signed in with: Remote signer')
                    : t('Your key lives on this device and nowhere else.');
            $('signerRow').hidden = !Identity.isRemote;
            $('googleBackupRow').hidden = !(KB.enabled && Identity.isLocal && !!Identity._sk);
            $('appleBackupRow').hidden = !(KB.apple.enabled && Identity.isLocal && !!Identity._sk);
            this.orderBackupButtons();
            $('passkeyBackupRow').hidden = !(KB.passkey.available() && Identity.isLocal && !!Identity._sk);
            $('setNpub').value = Identity.pubkey
                ? NT().nip19.npubEncode(Identity.pubkey)
                : '';
            $('setHex').value = Identity.pubkey || '';
            $('setNickname').value = this.nickname();
            const nsecRow = $('setNsec').closest('.reveal-row');
            $('setNsecLabel').hidden = !Identity.isLocal;
            if (Identity.isLocal) {
                nsecRow.hidden = false;
                $('setNsec').value = NT().nip19.nsecEncode(Identity._sk);
                $('setNsec').type = 'password';
            } else {
                nsecRow.hidden = true;
            }
            $('setRoot').value = Identity.rootCode() || '';
            // Covered on every open so a revealed secret is not left for the next viewer.
            $('setRoot').type = 'password';
            this.coverSecrets();
            // One code per account: Nymbot and Nymchat derive the same key from it.
            $('rootHint').textContent = Identity.rootLocked
                ? t('This account already advertises a key this device cannot derive. Paste the code from the device that made it — Nymbot or Nymchat, it is the same code — to link this one. Until then replies come back without the post-quantum layer, and anything another device saved will not open.')
                : t('One code for the account, not for the app. Paste it into another device — or into Nymchat — and both hold the same post-quantum key.');
            const usage = Store.usage();
            $('usageLine').textContent = t('{replies} replies, {credits} credits spent on this device.',
                { replies: num(usage.replies), credits: num(usage.credits) });
            $('settingsStatus').textContent = '';
            if (window.NymbotVault) window.NymbotVault.render();
            this.openModal('modalSettings');
        },

        coverSecrets() {
            for (const btn of document.querySelectorAll('[data-act="toggle-secret"]')) {
                const f = $(btn.dataset.target);
                if (f) f.type = 'password';
                btn.textContent = t('Show');
            }
        },

        /// A build with no packs offers English only.
        renderLanguages() {
            const select = $('langSelect');
            const I18n = window.NymbotI18n;
            const languages = [{ code: 'en', name: 'English' }, ...(I18n.available || [])];
            select.innerHTML = '';
            for (const lang of languages) {
                const option = document.createElement('option');
                option.value = lang.code;
                // The endonym, so a reader can find their own language.
                option.textContent = lang.native || lang.name || lang.code;
                option.selected = lang.code === I18n.lang;
                select.appendChild(option);
            }
            select.disabled = languages.length < 2;
        },

        async linkRoot() {
            const code = $('linkRoot').value.trim();
            if (!code) return;
            if (!Identity.pubkey || !Identity.kemForCode(code, 0)) {
                this.modalStatus('settingsStatus', t('That does not look like a recovery code.'), 'warn');
                return;
            }
            const held = Identity.rootCode();
            if (held && held === code && !Identity.rootLocked) {
                this.modalStatus('settingsStatus', t('This device already uses that code.'), 'ok');
                return;
            }
            this.modalStatus('settingsStatus', t('Checking the code against the account…'), '');
            let stored = null;
            let announced = null;
            try { stored = await Sync.rootRecord(this.signInAs(Identity.pubkey, Identity._sk, Identity.remote)); } catch (_) { stored = null; }
            try { announced = await PQ.resolve(Identity.pubkey); } catch (_) { announced = null; }
            const record = (stored && stored.record) || null;
            const rowPresent = !!(stored && stored.present);
            const bytes = window.NymCrypto.pqRootDecode(code);
            const fingerprint = window.NymCrypto.pqRootFingerprint(bytes);
            let replace = false;
            if (record && record.fp && record.fp !== fingerprint) {
                const ok = await this.ask({
                    title: t('Replace the recovery code?'),
                    body: t('This code does not match the recovery code the account currently uses.\n\nIf the current code was created by mistake, you can replace it with this one. Every device on this account — Nymbot or Nymchat — will then need this code, and anything sealed to the current code stays readable only on devices that still hold it.'),
                    confirm: t('Replace'),
                    cancel: t('Keep the current code'),
                    danger: true
                });
                if (!ok) {
                    this.modalStatus('settingsStatus', t('That code does not match the root this account recorded. Check you copied it from the right account.'), 'warn');
                    return;
                }
                replace = true;
            }
            let epoch = 0;
            if (!replace && announced && announced.pk) {
                const matched = this.epochMatching(code, announced.pk);
                if (matched == null && !(record && record.fp)) {
                    this.modalStatus('settingsStatus', t('That code does not match the key this account advertises. Check you copied it from the right account.'), 'warn');
                    return;
                }
                if (matched != null) epoch = matched;
            }
            try {
                Identity.adoptRootCode(code, epoch);
            } catch (e) {
                this.modalStatus('settingsStatus', t('That does not look like a recovery code.'), 'warn');
                return;
            }
            Sync.forget();
            if (replace || !rowPresent || !record) {
                try { await Sync.publishRootRecord(); } catch (_) { }
            }
            try { await PQ.announce(replace ? { force: true } : undefined); } catch (_) { }
            Sync.run().catch(() => { });
            this.openSettings();
            this.modalStatus('settingsStatus', replace
                ? t('Replaced. This account now uses the code you pasted.')
                : t('Linked. This device now derives the same post-quantum key.'), 'ok');
        },

        async transfer(prefill) {
            const target = await this.ask({
                title: t('Move your whole balance'),
                body: t('Every credit on this key moves to the key you name. There is no undo.'),
                prompt: true,
                value: prefill || '',
                label: t('Move your whole balance to which public key? (npub, or hex, 64 characters)'),
                confirm: t('Move'),
                danger: true
            });
            if (!target) return;
            const key = this.pubkeyFrom(target);
            if (!key) {
                this.transferStatus(t('That is not a public key. Paste an npub or a 64-character hex key.'), 'warn');
                return;
            }
            let data = null;
            try { ({ data } = await Api.transferCredits(key)); } catch (e) { data = { error: e && e.message }; }
            if (!data || data.error) {
                this.transferStatus((data && data.error) || t('The transfer failed.'), 'warn');
                return;
            }
            this.transferStatus(t('Moved.'), 'ok');
            this.refreshBalance();
        },

        pubkeyFrom(text) {
            const raw = String(text || '').trim().replace(/^nostr:/i, '');
            if (/^[0-9a-f]{64}$/i.test(raw)) return raw.toLowerCase();
            if (/^npub1/i.test(raw)) {
                try {
                    const decoded = NT().nip19.decode(raw.toLowerCase());
                    if (decoded && decoded.type === 'npub' && /^[0-9a-f]{64}$/.test(decoded.data)) return decoded.data;
                } catch (_) { }
            }
            return null;
        },

        transferStatus(text, kind) {
            if (!$('modalSettings').hidden) this.modalStatus('settingsStatus', text, kind);
            else this.toast(text);
        },

        async wipe() {
            let ok;
            for (;;) {
                const local = Identity.isLocal && Identity._sk;
                const parts = [
                    t('On this device: your key, every conversation, your settings and your library.'),
                    t('On our servers: your synced chats, settings and library, your Nymbot conversation history, API keys, background tasks and schedules, shared links, and your credits and purchase records.'),
                    t("Public relays: anything sent to Nostr relays is kept by the relay operators and can't be deleted by us."),
                    t('Key backups you saved to iCloud or Google Drive stay there. Delete them in that service if you no longer want them.'),
                    t('Any remaining Nymbot credits will be lost. To keep them, use Move my whole balance first.'),
                    t('Other devices signed in to this account will also be wiped the next time they connect.'),
                    t('This cannot be undone.')
                ];
                const money = window.NymbotWallet.leaveLine();
                if (money) parts.unshift(money);
                if (local) parts.push(t('Your private key is only on this device. Copy it first if you want to sign in again later.'));
                ok = await this.ask({
                    title: t('Delete account data and wipe device?'),
                    body: parts.join('\n\n'),
                    confirm: t('Delete'),
                    danger: true,
                    alt: local ? t('Copy my private key') : null
                });
                if (ok !== 'alt' || !local) break;
                const sk = Identity._sk instanceof Uint8Array
                    ? Identity._sk
                    : Uint8Array.from((String(Identity._sk).match(/../g) || []).map(h => parseInt(h, 16)));
                await this.writeClipboard(NT().nip19.nsecEncode(sk));
            }
            if (ok !== true) return;
            this.closeModals();
            const overlay = this.deletingOverlay();
            if (this._deletedTimer) clearInterval(this._deletedTimer);
            this._deletedWiping = true;
            const marked = await Promise.race([
                Sync.markDeleted().catch(() => false),
                new Promise((done) => setTimeout(() => done(false), 12000))
            ]);
            const purgedOnly = await Promise.race([
                Sync.purge().catch(() => false),
                new Promise((done) => setTimeout(() => done(false), 12000))
            ]);
            await Promise.race([
                Promise.all([
                    window.NymbotDocs ? window.NymbotDocs.wipe().catch(() => { }) : null,
                    this.clearCaches(),
                    this.dropDatabases()
                ]),
                new Promise((done) => setTimeout(done, 3000))
            ]);
            Store.wipe();
            Identity.forget();
            const sweep = () => {
                try { Store.wipe(); } catch (_) { }
                try { localStorage.clear(); sessionStorage.clear(); } catch (_) { }
            };
            sweep();
            setInterval(sweep, 250);
            window.addEventListener('pagehide', sweep);
            overlay.done(purgedOnly && marked);
        },

        async dropDatabases() {
            try {
                if (!window.indexedDB || typeof indexedDB.databases !== 'function') return;
                const list = (await indexedDB.databases()) || [];
                await Promise.all(list.filter(d => d && d.name).map(d => new Promise((resolve) => {
                    try {
                        const req = indexedDB.deleteDatabase(d.name);
                        req.onsuccess = req.onerror = req.onblocked = () => resolve();
                    } catch (_) { resolve(); }
                    setTimeout(resolve, 1500);
                })));
            } catch (_) { }
        },

        deletingOverlay() {
            const ov = el('div', 'delete-done-overlay');
            ov.setAttribute('role', 'alertdialog');
            ov.setAttribute('aria-live', 'polite');
            const status = el('p', 'delete-done-status', t('Deleting your account data on our servers…'));
            ov.appendChild(status);
            document.body.appendChild(ov);
            return {
                done(purged) {
                    ov.textContent = '';
                    const panel = el('div', 'delete-done');
                    const h = el('h2', '', t('Account data deleted'));
                    h.id = 'deleteDoneTitle';
                    ov.setAttribute('aria-labelledby', 'deleteDoneTitle');
                    panel.appendChild(h);
                    panel.appendChild(el('p', '', purged
                        ? t('Your key, conversations and settings are gone from this device, and your account data is gone from our servers.')
                        : t("Your key, conversations and settings are gone from this device. We couldn't reach our servers to delete your account data there.")));
                    panel.appendChild(el('p', '', t('Anything already on public relays stays there.')));
                    const b = el('button', 'btn btn-primary', t('Done'));
                    b.type = 'button';
                    b.addEventListener('click', () => {
                        try { localStorage.clear(); sessionStorage.clear(); } catch (_) { }
                        location.reload();
                    });
                    panel.appendChild(b);
                    ov.appendChild(panel);
                    b.focus();
                }
            };
        },

        openDeleteAccount() {
            this.openAppearance();
            setTimeout(() => {
                const b = $('deleteAccountBtn');
                if (!b) return;
                b.scrollIntoView({ block: 'center' });
                b.focus();
            }, 60);
        },

        async clearCaches() {
            try {
                const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
                if (sw) sw.postMessage({ type: 'nymbot-wipe-media' });
            } catch (_) { }
            try {
                if (!window.caches) return;
                const keys = await caches.keys();
                await Promise.all(keys.map(k => caches.delete(k)));
            } catch (_) { }
        },

        // Chat menu

        /// A row's menu acts on that row's chat, which need not be on screen.
        openChatMenu(convId, anchor) {
            const menu = $('chatMenu');
            const open = !menu.hidden && this.menuConvId === convId;
            this.closeChatMenu();
            if (open) return;
            this.menuConvId = convId || null;
            const conv = this.menuChat();
            if (!conv) return;
            this.paintChatMenu(conv);
            if (anchor) {
                // Anchored to the row and kept inside the viewport.
                const box = anchor.getBoundingClientRect();
                menu.classList.add('is-floating');
                menu.hidden = false;
                const height = menu.offsetHeight;
                const width = menu.offsetWidth;
                menu.style.top = Math.max(8, Math.min(box.bottom + 4, innerHeight - height - 8)) + 'px';
                menu.style.left = Math.max(8, Math.min(box.right - width, innerWidth - width - 8)) + 'px';
            } else {
                menu.hidden = false;
            }
        },

        paintChatMenu(conv) {
            const menu = $('chatMenu');
            if (!menu) return;
            const icons = {
                'menu-find': 'search', 'share-transcript': 'share',
                'rename-chat': 'pencil', 'pin-chat': 'pin', 'archive-chat': 'archive', 'fork-chat': 'branch',
                'open-system': 'person', 'open-tags': 'workspace', 'open-stats': 'chart', 'open-caps': 'wallet', 'open-policy': 'tools',
                'export-md': 'artifacts', 'export-txt': 'terse', 'export-json': 'code',
                'copy-transcript': 'copy', 'share-chat': 'link', 'clear-chat': 'broom', 'delete-chat': 'trash',
                'export-menu': 'save'
            };
            menu.querySelectorAll('button[data-act]').forEach((button) => {
                const name = icons[button.dataset.act];
                if (!name) return;
                let label = button.querySelector('.menu-label');
                if (!label) {
                    label = document.createElement('span');
                    label.className = 'menu-label';
                    label.textContent = button.textContent.trim();
                    button.textContent = '';
                    button.appendChild(label);
                }
                const was = button.querySelector('svg.icon');
                if (was) was.remove();
                const filled = button.dataset.act === 'pin-chat' && !!(conv && conv.pinned);
                button.insertBefore(Icons.node(name, { size: 16, filled }), label);
            });
            const share = $('menuShareTranscript');
            if (share) share.hidden = typeof navigator.share !== 'function';
            menu.querySelectorAll('button[data-act]').forEach((button) => {
                if (SUPPORT_HIDDEN_ACTS.has(button.dataset.act)) button.hidden = !!(conv && conv.support);
            });
            if (!conv) return;
            $('menuPin').querySelector('.menu-label').textContent = conv.pinned ? t('Unpin') : t('Pin');
            $('menuArchive').querySelector('.menu-label').textContent = conv.archived ? t('Unarchive') : t('Archive');
        },

        closeChatMenu() {
            const menu = $('chatMenu');
            menu.hidden = true;
            menu.classList.remove('is-floating');
            menu.style.top = '';
            menu.style.left = '';
            this.menuConvId = null;
            this.foldExports(false);
        },

        menuChat() {
            return (this.menuConvId && Store.conversation(this.menuConvId)) || this.conv;
        },

        foldExports(open) {
            const group = $('menuExports');
            const head = $('menuExport');
            if (!group || !head) return;
            group.hidden = !open;
            head.setAttribute('aria-expanded', open ? 'true' : 'false');
            if (!open) return;
            const menu = $('chatMenu');
            if (menu && menu.classList.contains('is-floating')) {
                const box = menu.getBoundingClientRect();
                if (box.bottom > innerHeight - 8) menu.style.top = Math.max(8, innerHeight - box.height - 8) + 'px';
            }
            const last = group.lastElementChild;
            if (last && last.scrollIntoView) last.scrollIntoView({ block: 'nearest' });
        },

        /// Keeps the on-screen copy in step when it is the same chat.
        patchChat(conv, patch) {
            if (this.conv && conv && conv.id === this.conv.id) return this.patchCurrent(patch);
            const next = Store.updateConversation(conv.id, patch);
            if (this.conv && next && next.id === this.conv.id) this.conv = next;
            return next;
        },

        patchCurrent(patch) {
            const conv = this.conv;
            if (!conv) return null;
            const change = Object.assign({}, patch);
            const next = Store.updateConversation(conv.id, Object.assign({}, change));
            if (next) {
                this.conv = next;
                return next;
            }
            delete change.silent;
            const kept = Object.assign({}, conv, change, { updatedAt: Date.now() });
            this.conv = Store.reviveConversation(kept) || kept;
            return this.conv;
        },

        async clearChat(target) {
            const conv = target || this.conv;
            const snap = this.chatSnapshot(conv);
            // A fresh root id resets the model's context, since the worker scopes history to it.
            const rootId = window.NymbotHex.hex(crypto.getRandomValues(new Uint8Array(32)));
            const cleared = Store.messages(conv.id).map(m => m && m.id).filter(Boolean);
            Store.saveMessages(conv.id, []);
            Store.setThread(conv.id, []);
            const next = this.patchChat(conv, { rootId, seed: null, stats: { messages: 0, credits: 0 } });
            if (this.conv && next && next.id === this.conv.id) this.renderMessages();
            this.toastUndo(t('Cleared.'), () => this.restoreSnapshot(snap), () => {
                const back = new Set(Store.messages(conv.id).map(m => m && m.id));
                for (const id of cleared) if (!back.has(id)) Store.bury(id);
            });
        },

        async renameChat(target) {
            const conv = target || this.conv;
            const title = await this.ask({
                title: t('Name this chat'),
                prompt: true,
                label: t('Chat name'),
                value: conv.title || '',
                confirm: t('Rename')
            });
            if (title == null) return;
            const next = this.patchChat(conv, { title: title.trim() || t('New chat') });
            if (this.conv && next.id === this.conv.id) titled(next.title, t('New chat'));
            this.renderList();
        },

        pinChat(target) {
            const conv = target || this.conv;
            const next = this.patchChat(conv, { pinned: !conv.pinned });
            this.refreshToolbar();
            this.renderList();
            this.toast(next.pinned ? t('Pinned.') : t('Unpinned.'));
        },

        archiveChat(target) {
            const conv = target || this.conv;
            const archived = !conv.archived;
            const next = this.patchChat(conv, { archived });
            this.renderList();
            this.toast(archived ? t('Archived.') : t('Unarchived.'));
            // Only step off a chat you are actually looking at.
            if (archived && this.conv && next.id === this.conv.id) {
                const list = Store.conversations().filter(c => !c.archived);
                this.open(list.length ? list[0] : this.newConversation());
            }
        },

        async deleteChat(target) {
            const conv = target || this.conv;
            const ok = await this.ask({
                title: t('Delete this chat'),
                body: t('Delete this chat? Its messages are encrypted to your key and cannot be recovered.'),
                confirm: t('Delete'),
                danger: true
            });
            if (!ok) return;
            const wasOpen = !!this.conv && conv.id === this.conv.id;
            const Runs = window.NymbotRuns;
            for (const turn of this.turnsIn(conv.id)) this.stopRun(turn, { quiet: true, gone: true });
            if (Runs) for (const r of Runs.forConv(this, conv)) Runs.stopRemote(this, r.replyTo, true).catch(() => { });
            Store.deleteConversation(conv.id);
            if (!wasOpen) { this.renderList(); return; }
            const list = Store.conversations().filter(c => !c.archived);
            this.open(list.length ? list[0] : this.newConversation());
        },

        openPalette() {
            $('paletteInput').value = '';
            this.renderPalette();
            this.closeModals();
            $('scrim').hidden = false;
            $('palette').hidden = false;
            setTimeout(() => $('paletteInput').focus(), 20);
        },

        closePalette() {
            $('palette').hidden = true;
            if (!document.querySelector('.modal:not([hidden])')) $('scrim').hidden = true;
        },

        paletteEntries(term) {
            const needle = term.toLowerCase().trim();
            const rows = [];
            const actions = [
                { label: t('New chat'), hint: MODIFIER + '+Shift+O', run: () => this.open(this.newConversation()) },
                { label: t('Search every chat'), hint: MODIFIER + '+Shift+F', run: () => this.openSearch('') },
                { label: t('Pick a model'), hint: MODIFIER + '+Shift+M', run: this.paidOnly(() => this.openModels()) },
                { label: t('Repositories'), hint: MODIFIER + '+Shift+G', run: this.paidOnly(() => this.openRepos()) },
                { label: t('Personas'), hint: '', run: () => this.openPersonas() },
                { label: t('Custom instructions'), hint: '', run: () => this.openSystem() },
                { label: t('Prompt library'), hint: MODIFIER + '+Shift+P', run: () => this.openPrompts() },
                { label: t('Skills'), hint: '/', run: () => window.NymbotSkills.open(this) },
                { label: t('Saved messages'), hint: '', run: () => this.openPinned() },
                { label: t('Settings'), hint: '', run: () => this.openAppearance() },
                { label: t('Delete account data and wipe device'), hint: '', run: () => this.openDeleteAccount() },
                { label: t('Memory'), hint: '', run: () => this.openMemory() },
                { label: t('Keyboard shortcuts'), hint: '', run: () => this.openShortcuts() },
                { label: t('About Nymbot'), hint: '', run: () => this.openAbout() },
                { label: t('API keys'), hint: '', run: () => this.openApi() },
                { label: t('Credits'), hint: '', run: () => this.openCredits() },
                { label: t('Wallet'), hint: '', run: () => window.NymbotWallet.open(this) },
                { label: t('Anonymous chat'), hint: '', run: this.paidOnly(() => this.openAnon(), true) },
                { label: t('Identity'), hint: '', run: () => this.openSettings() },
                { label: t('Chat statistics'), hint: '', run: () => this.openStats() },
                { label: t('Export this chat as Markdown'), hint: '', run: () => Exporter.conversation(this.conv, 'md') },
                { label: t('Tags and folder'), hint: '', run: () => this.openTags(this.conv) },
                { label: t('Clear this chat'), hint: '', run: () => this.clearChat() }
            ];
            for (const a of actions) {
                if (!needle || a.label.toLowerCase().includes(needle)) {
                    rows.push({ group: t('Actions'), name: a.label, hint: a.hint, run: a.run });
                }
            }
            for (const entry of Commands.match(needle, needle ? 8 : 6)) {
                rows.push({
                    group: t('Commands'),
                    name: '?' + entry.name,
                    mono: true,
                    hint: entry.hint(),
                    run: () => {
                        const input = $('input');
                        input.focus();
                        if (!entry.args) { this.handleCommand('?' + entry.name).then((done) => done ? null : this.send('?' + entry.name)); return; }
                        input.value = '?' + entry.name + ' ' + input.value.trim();
                        this.autoGrow();
                        this.updateHints();
                    }
                });
            }
            if (needle) {
                for (const conv of Store.conversations()) {
                    if (!(conv.title || '').toLowerCase().includes(needle)) continue;
                    rows.push({
                        group: t('Chats'),
                        name: conv.title || t('New chat'),
                        hint: conv.archived ? t('archived') : '',
                        nameTyped: !!conv.title,
                        run: () => this.open(Store.conversation(conv.id))
                    });
                    if (rows.length > 40) break;
                }
                for (const hit of Store.searchAll(needle).slice(0, 8)) {
                    if (!hit.message) continue;
                    rows.push({
                        group: t('Messages'),
                        name: hit.excerpt.slice(0, 70),
                        hint: hit.conv.title || t('New chat'),
                        nameTyped: true,
                        hintTyped: !!hit.conv.title,
                        run: () => {
                            this.open(Store.conversation(hit.conv.id));
                            setTimeout(() => this.jumpToMessage(hit.message.id), 60);
                        }
                    });
                }
            }
            return rows.slice(0, 40);
        },

        renderPalette() {
            const rows = this.paletteEntries($('paletteInput').value);
            this.paletteRows = rows;
            this.paletteAt = 0;
            const list = $('paletteList');
            list.innerHTML = '';
            let group = null;
            rows.forEach((row, i) => {
                if (row.group !== group) {
                    group = row.group;
                    list.appendChild(el('div', 'palette-group', group));
                }
                const b = el('button', 'palette-row' + (i === 0 ? ' is-active' : ''));
                b.type = 'button';
                b.dataset.index = String(i);
                const name = el('span', 'palette-name');
                if (row.mono) {
                    const mono = el('span', 'mono', row.name);
                    name.appendChild(mono);
                } else {
                    name.textContent = row.name;
                }
                if (row.nameTyped) name.dataset.i18nSkip = '';
                b.appendChild(name);
                const hint = el('span', 'palette-hint', row.hint || '');
                if (row.hintTyped) hint.dataset.i18nSkip = '';
                b.appendChild(hint);
                b.addEventListener('click', () => this.runPalette(i));
                list.appendChild(b);
            });
            if (!rows.length) list.appendChild(el('div', 'palette-group', t('Nothing matches that.')));
        },

        movePalette(delta) {
            if (!this.paletteRows.length) return;
            this.paletteAt = (this.paletteAt + delta + this.paletteRows.length) % this.paletteRows.length;
            const rows = $('paletteList').querySelectorAll('.palette-row');
            rows.forEach((r) => r.classList.toggle('is-active', Number(r.dataset.index) === this.paletteAt));
            const active = $('paletteList').querySelector('.palette-row.is-active');
            if (active) active.scrollIntoView({ block: 'nearest' });
        },

        runPalette(index) {
            const row = this.paletteRows[index == null ? this.paletteAt : index];
            if (!row) return;
            this.closePalette();
            row.run();
        },

        // Chrome

        /// On a phone the drawer covers its button, so the scrim is its way out.
        tourSteps() {
            return [
                {
                    title: t('Welcome to Nymbot'),
                    body: t('A one-minute tour of where everything lives. Skip it whenever you like, and take it again any time from Help.')
                },
                {
                    sel: '#convList', side: true,
                    title: t('Your chats'),
                    body: t('Every chat lives here, kept on this device and synced end-to-end encrypted to your others. Search them, filter to pinned, repo, anonymous or archived chats, and use a chat\'s menu to pin, tag or share it.')
                },
                {
                    sel: '#libraryToggle', side: true,
                    title: t('Menu'),
                    body: t('Everything beyond the chat: GitHub repositories and connectors, your prompt library, skills, personas, workspaces and bots, artifacts, scheduled jobs and what is running now.')
                },
                {
                    sel: '.who-box', side: true,
                    title: t('Your identity'),
                    body: t('Your nym and avatar. Tap it to back up your key and recovery code, lock the app with a PIN or link another device. Your credit balance sits beside it.')
                },
                {
                    sel: ['.tier-switch', '#tierPick'], side: false,
                    title: t('Standard or Pro'),
                    body: t('Standard models are quick and cheap. Pro brings the strongest models for hard problems, code and long documents. Switch per chat at any time.')
                },
                {
                    sel: ['#toolbarRail', '#chipMenu'], side: false,
                    title: t('Model and tools'),
                    body: t('Pick a model or let Nymbot route each message. Turn on web search, deep research, a team of agents, anonymous mode, a Git repository to work in and more. Tools that are on light up.')
                },
                {
                    sel: '#chipMenu', side: false, with: '#toolbarRail',
                    title: t('Everything for this chat'),
                    body: t('All of this chat\'s settings in one list, including the tools that do not fit on screen.')
                },
                {
                    sel: '#chipBuy', side: false,
                    title: t('Credits'),
                    body: t('Top up with Bitcoin over Lightning. No account, no email and no subscription: you pay only for what you use, and Standard and Pro messages draw on their own credits.')
                },
                {
                    sel: '#messages', side: false,
                    title: t('Messages'),
                    body: t('Replies stream in here. Hover over or long-press a message to copy, edit, retry, branch the chat, read it aloud or save it.')
                },
                {
                    sel: '.composer-row', side: false,
                    title: t('Compose'),
                    body: t('Type here, or dictate with the mic. Attach files, images or a zip, mention a repository or bot with @ and type / for commands. Markdown works.')
                },
                {
                    sel: '#tasksBtn', side: false,
                    title: t('Tasks'),
                    body: t('Long jobs keep going here while you chat: background replies, repository changes, research and scheduled runs. Approve plans and steps from this panel.')
                }
            ];
        },

        maybeTour() {
            if (!this._tourDue) return;
            this._tourDue = false;
            if (window.__nymbotTourSkip || Store.settings().tutorialSeen) return;
            const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            const synced = this._synced ? Promise.race([this._synced, pause(8000)]) : pause(900);
            synced.then(async () => {
                for (let tries = 0; tries < 40; tries++) {
                    if (Store.settings().tutorialSeen) return;
                    if (this.tourBlocked()) { await pause(1500); continue; }
                    this.startTour();
                    return;
                }
            });
        },

        tourBlocked() {
            return !$('shell') || $('shell').hidden
                || !!document.querySelector('.modal:not([hidden]), .dialog:not([hidden])')
                || !$('palette').hidden
                || !$('gate').hidden || !$('reveal').hidden || !$('aiConsent').hidden;
        },

        startTour() {
            if (this._tour) return;
            const narrow = window.matchMedia && window.matchMedia('(max-width: 720px)').matches;
            const sidebar = $('sidebar');
            const present = (step) => {
                if (!step.sel) return true;
                if (step.with && !this.tourNode({ sel: step.with })) return false;
                return !!this.tourNode(step) || !!step.side;
            };
            this._tour = {
                steps: this.tourSteps().filter(present),
                at: 0,
                narrow,
                wasOpen: sidebar.classList.contains('is-open'),
                wasCollapsed: sidebar.classList.contains('is-collapsed'),
                from: document.activeElement
            };
            if (!narrow && this._tour.wasCollapsed) sidebar.classList.remove('is-collapsed');
            $('tour').hidden = false;
            this._tourKeys = (e) => this.tourKey(e);
            this._tourPlace = () => this.placeTour();
            document.addEventListener('keydown', this._tourKeys, true);
            window.addEventListener('resize', this._tourPlace);
            this.showTourStep(0, 1);
        },

        tourTarget(step) {
            if (!step || !step.sel) return null;
            return this.tourNode(step);
        },

        tourNode(step) {
            for (const sel of [].concat(step.sel)) {
                const node = document.querySelector(sel);
                if (!node || node.closest('[hidden]')) continue;
                const r = node.getBoundingClientRect();
                if (r.width >= 2 && r.height >= 2) return node;
            }
            return null;
        },

        showTourStep(at, dir) {
            const tour = this._tour;
            if (!tour) return;
            const steps = tour.steps;
            let i = Math.max(0, Math.min(at, steps.length - 1));
            const settle = (step) => {
                if (!tour.narrow || step.side === undefined) return;
                this.toggleSidebar(step.side);
                if (!step.side) $('scrim').hidden = true;
            };
            for (let guard = 0; guard < steps.length; guard++) {
                const step = steps[i];
                settle(step);
                if (!step.sel || this.tourTarget(step)) break;
                const next = i + dir;
                if (next < 0 || next >= steps.length) break;
                i = next;
            }
            tour.at = i;
            const step = steps[i];
            $('tourTitle').textContent = step.title;
            $('tourBody').textContent = step.body;
            $('tourProgress').textContent = t('Step {n} of {total}', { n: i + 1, total: steps.length });
            $('tourPrev').hidden = i === 0;
            $('tourNext').textContent = i === steps.length - 1 ? t('Done') : t('Next');
            clearTimeout(this._tourTimer);
            this._tourTimer = setTimeout(() => {
                this.placeTour();
                $('tourCard').focus({ preventScroll: true });
            }, tour.narrow && step.side !== undefined ? 240 : 0);
        },

        placeTour() {
            const tour = this._tour;
            if (!tour) return;
            const step = tour.steps[tour.at];
            const node = this.tourTarget(step);
            const spot = $('tourSpot');
            const card = $('tourCard');
            const vw = window.innerWidth;
            const vh = window.innerHeight;
            const edge = 12;
            $('tour').classList.toggle('is-center', !node);
            const cw = card.offsetWidth;
            const ch = card.offsetHeight;
            if (!node) {
                Object.assign(spot.style, { top: (vh / 2) + 'px', left: (vw / 2) + 'px', width: '0px', height: '0px' });
                card.style.left = Math.max(edge, (vw - cw) / 2) + 'px';
                card.style.top = Math.max(edge, (vh - ch) / 2) + 'px';
                return;
            }
            node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            const r = node.getBoundingClientRect();
            const pad = 6;
            const top = Math.max(4, r.top - pad);
            const left = Math.max(4, r.left - pad);
            const width = Math.min(vw - 4, r.right + pad) - left;
            const height = Math.min(vh - 4, r.bottom + pad) - top;
            Object.assign(spot.style, { top: top + 'px', left: left + 'px', width: width + 'px', height: height + 'px' });
            const room = { below: vh - (top + height), above: top, right: vw - (left + width), left };
            const middle = left + width / 2 - cw / 2;
            const level = Math.min(vh - ch - edge, Math.max(edge, top));
            let x = middle;
            let y = vh - ch - edge;
            if (room.below >= ch + edge * 2) y = top + height + edge;
            else if (room.above >= ch + edge * 2) y = top - ch - edge;
            else if (room.right >= cw + edge * 2) { x = left + width + edge; y = level; }
            else if (room.left >= cw + edge * 2) { x = left - cw - edge; y = level; }
            x = Math.max(edge, Math.min(x, vw - cw - edge));
            y = Math.max(edge, Math.min(y, vh - ch - edge));
            card.style.left = x + 'px';
            card.style.top = y + 'px';
        },

        tourKey(e) {
            if (!this._tour) return;
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.endTour(); return; }
            if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); this.tourNext(); return; }
            if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); this.tourPrev(); return; }
            if (e.key === 'Tab') {
                const items = [...$('tourCard').querySelectorAll('button:not([hidden])')];
                if (!items.length) return;
                const first = items[0];
                const last = items[items.length - 1];
                const here = document.activeElement;
                if (!$('tourCard').contains(here)) { e.preventDefault(); first.focus(); }
                else if (e.shiftKey && (here === first || here === $('tourCard'))) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && here === last) { e.preventDefault(); first.focus(); }
            }
        },

        tourNext() {
            const tour = this._tour;
            if (!tour) return;
            if (tour.at >= tour.steps.length - 1) { this.endTour(); return; }
            this.showTourStep(tour.at + 1, 1);
        },

        tourPrev() {
            const tour = this._tour;
            if (!tour || tour.at === 0) return;
            this.showTourStep(tour.at - 1, -1);
        },

        endTour() {
            const tour = this._tour;
            if (!tour) return;
            this._tour = null;
            clearTimeout(this._tourTimer);
            document.removeEventListener('keydown', this._tourKeys, true);
            window.removeEventListener('resize', this._tourPlace);
            $('tour').hidden = true;
            if (tour.narrow) {
                this.toggleSidebar(tour.wasOpen);
                if (!tour.wasOpen) $('scrim').hidden = true;
            } else if (tour.wasCollapsed) {
                $('sidebar').classList.add('is-collapsed');
            }
            if (!Store.settings().tutorialSeen) {
                this.saveSettings({ tutorialSeen: true });
            }
            const back = tour.from;
            if (back && back.isConnected && typeof back.focus === 'function') back.focus({ preventScroll: true });
        },

        toggleSidebar(force) {
            if (force === undefined && window.matchMedia && !window.matchMedia('(max-width: 720px)').matches) {
                const hide = !$('sidebar').classList.contains('is-collapsed');
                $('sidebar').classList.toggle('is-collapsed', hide);
                Store.write('sidebarCollapsed', hide);
                this.refreshSidebarToggle();
                this.railFadeSoon();
                return;
            }
            const open = force === undefined
                ? !$('sidebar').classList.contains('is-open')
                : force;
            $('sidebar').classList.toggle('is-open', open);
            if (open) $('scrim').hidden = false;
            else if (!document.querySelector('.modal:not([hidden])') && $('palette').hidden) $('scrim').hidden = true;
        },

        languageChosen() {
            try {
                return localStorage.getItem(C.storagePrefix + 'lang_chosen') === 'true';
            } catch (_) { return true; }
        },

        markLanguageChosen() {
            try { localStorage.setItem(C.storagePrefix + 'lang_chosen', 'true'); } catch (_) { }
        },

        maybeFirstLanguage() {
            const I18n = window.NymbotI18n;
            if (this.languageChosen()) return;
            if (!I18n || !(I18n.available || []).length) return;
            this.renderFirstLanguages();
            $('gate').inert = true;
            $('modalFirstLang').hidden = false;
            setTimeout(() => { try { $('firstLangSearch').focus(); } catch (_) { } }, 60);
        },

        renderFirstLanguages(query) {
            const I18n = window.NymbotI18n;
            const list = $('firstLangList');
            const q = String(query || '').trim().toLowerCase();
            const all = [{ code: 'en', name: 'English' }, ...(I18n.available || [])];
            const match = (l) => !q
                || (l.native || '').toLowerCase().includes(q)
                || (l.name || '').toLowerCase().includes(q)
                || l.code.toLowerCase().includes(q);
            list.innerHTML = '';
            const shown = all.filter(match);
            if (!shown.length) {
                list.appendChild(el('p', 'hint', t('No language by that name.')));
                return;
            }
            for (const lang of shown) {
                const row = el('button', 'lang-row');
                row.type = 'button';
                row.dataset.lang = lang.code;
                if (lang.code === I18n.lang) row.classList.add('is-active');
                row.appendChild(el('span', 'lang-name', lang.native || lang.name || lang.code));
                if (lang.native && lang.name && lang.native !== lang.name) {
                    row.appendChild(el('span', 'lang-sub', lang.name));
                }
                list.appendChild(row);
            }
        },

        pickFirstLanguage(code) {
            const I18n = window.NymbotI18n;
            if (!code || code === I18n.lang) {
                this.skipFirstLanguage();
                return;
            }
            this.markLanguageChosen();
            I18n.setLang(code);
        },

        skipFirstLanguage() {
            this.markLanguageChosen();
            $('modalFirstLang').hidden = true;
            $('gate').inert = false;
        },

        openModal(id, opts) {
            const over = !!(opts && opts.over) && !!document.querySelector('.modal:not([hidden])');
            const from = document.activeElement;
            if (!over) {
                const keep = this._modalFrom;
                const already = !!document.querySelector('.modal:not([hidden])');
                this.closeModals({ keepFocus: true });
                this._modalFrom = already ? keep : from;
            }
            $('scrim').hidden = false;
            const modal = $(id);
            modal.classList.toggle('is-over', over);
            if (over) {
                this._overFrom = opts.from || from;
                for (const m of document.querySelectorAll('.modal:not([hidden])')) m.inert = true;
            }
            this.labelModal(modal);
            modal.inert = false;
            modal.hidden = false;
            $('shell').inert = true;
            this.focusModal(modal);
        },

        labelModal(modal) {
            if (modal.dataset.labelled) return;
            modal.dataset.labelled = '1';
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-modal', 'true');
            const heading = modal.querySelector('h2');
            if (heading) {
                if (!heading.id) heading.id = modal.id + 'Title';
                modal.setAttribute('aria-labelledby', heading.id);
            }
        },

        focusModal(modal) {
            const card = modal.querySelector('.modal-card') || modal;
            if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
                const active = document.activeElement;
                if (active && active !== document.body && typeof active.blur === 'function') active.blur();
                if (!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '-1');
                card.focus({ preventScroll: true });
                return;
            }
            const first = [...card.querySelectorAll('input, select, textarea, button, [href], [tabindex]:not([tabindex="-1"])')]
                .find(n => !n.disabled && !n.hidden && n.getAttribute('data-act') !== 'close-modal'
                    && n.getClientRects().length && !(n.type === 'hidden'));
            if (first) first.focus({ preventScroll: true });
            else {
                if (!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '-1');
                card.focus({ preventScroll: true });
            }
        },

        watchKeyboard() {
            const vv = window.visualViewport;
            const root = document.documentElement;
            const typing = () => {
                const el = document.activeElement;
                if (!el || !el.matches || !el.matches('input, textarea, select, [contenteditable="true"]')) return null;
                return el.closest('.modal, .gate, .palette') ? el : null;
            };
            const reveal = () => {
                const el = typing();
                if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
            };
            const fit = () => {
                const steady = !vv || Math.abs((vv.scale || 1) - 1) < 0.01;
                const height = steady && vv ? vv.height : window.innerHeight;
                const top = steady && vv ? vv.offsetTop : 0;
                root.style.setProperty('--vv-height', Math.round(height) + 'px');
                root.style.setProperty('--vv-top', Math.round(top) + 'px');
                requestAnimationFrame(reveal);
            };
            if (vv) {
                vv.addEventListener('resize', fit);
                vv.addEventListener('scroll', fit);
            }
            window.addEventListener('resize', fit);
            window.addEventListener('resize', () => this.autoGrow());
            document.addEventListener('focusin', () => {
                if (typing()) setTimeout(reveal, 300);
            });
            fit();
        },

        closeTop() {
            const top = document.querySelector('.modal.is-over:not([hidden])');
            if (!top) {
                this.closeModals();
                return;
            }
            top.hidden = true;
            top.classList.remove('is-over');
            for (const m of document.querySelectorAll('.modal:not([hidden])')) m.inert = false;
            if (top.id === 'modalModels') this.modelPick = null;
            const from = this._overFrom;
            this._overFrom = null;
            if (from && from.isConnected && typeof from.focus === 'function') from.focus();
        },

        closeModals(opts) {
            this.modelPick = null;
            this.pendingShare = null;
            this._overFrom = null;
            const wasOpen = !!document.querySelector('.modal:not([hidden])');
            for (const m of document.querySelectorAll('.modal.is-over')) m.classList.remove('is-over');
            for (const m of document.querySelectorAll('.modal')) m.inert = false;
            if ($('shell')) $('shell').inert = false;
            const from = this._modalFrom;
            this._modalFrom = null;
            if (wasOpen && !(opts && opts.keepFocus) && from && from.isConnected && typeof from.focus === 'function') {
                setTimeout(() => {
                    const now = document.activeElement;
                    const left = now && now.closest ? now.closest('.modal') : null;
                    const stale = !now || now === document.body || !!(left && left.hidden);
                    if (!document.querySelector('.modal:not([hidden])') && stale) from.focus({ preventScroll: true });
                }, 0);
            }
            $('sidebar').classList.remove('is-open');
            $('scrim').hidden = true;
            $('palette').hidden = true;
            for (const m of document.querySelectorAll('.modal')) m.hidden = true;
            this.closeChatMenu();
            if ($('previewFrame')) this.clearPreview('previewFrame');
        },

        ask(options) {
            const o = options || {};
            this.settleDialog(false);
            const from = document.activeElement;
            this._dialogFrom = from && from !== document.body ? from : null;
            $('dialogTitle').textContent = o.title || '';
            const body = $('dialogBody');
            body.textContent = o.body || '';
            body.hidden = !o.body;
            const field = $('dialogField');
            const input = $('dialogInput');
            const areaBox = $('dialogArea');
            const area = $('dialogTextarea');
            const isArea = !!o.area;
            const isPrompt = !!o.prompt || isArea;
            field.hidden = !o.prompt || isArea;
            areaBox.hidden = !isArea;
            input.value = (o.prompt && !isArea) ? (o.value || '') : '';
            area.value = isArea ? (o.value || '') : '';
            input.placeholder = o.placeholder || '';
            area.placeholder = o.placeholder || '';
            $('dialogLabel').textContent = o.label || '';
            $('dialogAreaLabel').textContent = o.label || '';
            // Optional second question, read back as `dialogChecked`.
            this.renderDialogList(o.list);
            $('dialogCheckRow').hidden = !o.check;
            $('dialogCheckLabel').textContent = o.check || '';
            $('dialogCheck').checked = !!o.checkOn;
            this.dialogChecked = !!o.checkOn;
            const confirm = $('dialogConfirm');
            confirm.textContent = o.confirm || t('OK');
            confirm.classList.toggle('btn-danger', !!o.danger);
            confirm.classList.toggle('btn-primary', !o.danger);
            $('dialogCancel').textContent = o.cancel || t('Cancel');
            const alt = $('dialogAlt');
            alt.hidden = !o.alt;
            alt.textContent = o.alt || '';
            alt.classList.toggle('btn-danger', !!o.altDanger);
            $('dialogScrim').hidden = false;
            $('dialog').hidden = false;
            this._dialogPrompt = isPrompt;
            this._dialogArea = isArea;
            if (isArea) { area.focus(); area.select(); }
            else if (o.prompt) { input.focus(); input.select(); }
            else { confirm.focus(); }
            return new Promise((resolve) => { this._dialogResolve = resolve; });
        },

        renderDialogList(list) {
            const box = $('dialogList');
            box.innerHTML = '';
            box.hidden = !(Array.isArray(list) && list.length);
            for (const item of list || []) {
                const row = el('label', 'dialog-list-row' + (item.can ? '' : ' is-fixed'));
                const box2 = document.createElement('input');
                box2.type = 'checkbox';
                box2.dataset.id = item.id;
                box2.checked = !!item.can && item.checked !== false;
                box2.disabled = !item.can;
                if (!item.can) box2.hidden = true;
                row.appendChild(box2);
                const text = el('span', 'dialog-list-text');
                text.appendChild(el('span', 'dialog-list-label', item.label || ''));
                if (item.note) text.appendChild(el('span', 'dialog-list-note', item.note));
                row.appendChild(text);
                box.appendChild(row);
            }
        },

        settleDialog(ok) {
            const resolve = this._dialogResolve;
            if (!resolve) return;
            this.dialogChecked = $('dialogCheck').checked;
            this.dialogPicks = Array.from($('dialogList').querySelectorAll('input[type=checkbox]'))
                .filter(x => x.checked && !x.disabled).map(x => x.dataset.id);
            const value = this._dialogArea ? $('dialogTextarea').value : $('dialogInput').value;
            this._dialogResolve = null;
            $('dialog').hidden = true;
            $('dialogScrim').hidden = true;
            const from = this._dialogFrom;
            this._dialogFrom = null;
            setTimeout(() => {
                if (this.dialogOpen() || !from || !from.isConnected || typeof from.focus !== 'function') return;
                const now = document.activeElement;
                if (now && now !== document.body && !$('dialog').contains(now)) return;
                if (from.closest && from.closest('[hidden], [inert]')) return;
                from.focus({ preventScroll: true });
            }, 0);
            if (ok === 'alt') {
                resolve('alt');
                return;
            }
            resolve(this._dialogPrompt ? (ok ? value : null) : !!ok);
        },

        dialogOpen() { return !$('dialog').hidden; },

        holdDialogFocus(e) {
            const box = $('dialog');
            const stops = [...box.querySelectorAll('input, select, textarea, button, [href], [tabindex]:not([tabindex="-1"])')]
                .filter(n => !n.disabled && n.getClientRects().length);
            if (!stops.length) { e.preventDefault(); return; }
            const first = stops[0];
            const last = stops[stops.length - 1];
            const now = document.activeElement;
            if (!box.contains(now)) { e.preventDefault(); first.focus(); return; }
            if (e.shiftKey && now === first) { e.preventDefault(); last.focus(); return; }
            if (!e.shiftKey && now === last) { e.preventDefault(); first.focus(); }
        },

        modalStatus(id, text, kind) {
            const node = $(id);
            node.textContent = text || '';
            node.className = 'modal-status' + (kind ? ' is-' + kind : '');
        },

        status(text) {
            const node = $('composerStatus');
            node.textContent = text || '';
            node.hidden = !text;
        },

        toast(text) {
            this.commitToast();
            this.showToast(text, 4000);
        },

        toastAction(text, label, run) {
            this.commitToast();
            this.showToast(text, 8000, label, run);
        },

        showToast(text, ms, label, run) {
            const node = $('toast');
            const close = () => {
                node.hidden = true;
                clearTimeout(this._toastTimer);
            };
            node.textContent = '';
            node.appendChild(el('span', 'toast-text', text));
            if (label) {
                const button = el('button', 'toast-undo', label);
                button.type = 'button';
                button.addEventListener('click', () => {
                    close();
                    this._toastCommit = null;
                    try { run(); } catch (_) { }
                });
                node.appendChild(button);
            }
            node.hidden = true;
            this.placeToast(node);
            node.hidden = false;
            clearTimeout(this._toastTimer);
            this._toastTimer = setTimeout(() => {
                close();
                this.commitToast();
            }, ms);
        },

        placeToast(node) {
            const composer = document.querySelector('#shell:not([hidden]) .composer');
            const box = composer && !document.querySelector('.modal:not([hidden])') ? composer.getBoundingClientRect() : null;
            const high = document.documentElement.clientHeight;
            const over = box && box.width > 0 && box.top > high / 3 && box.top < high;
            node.style.setProperty('--toast-lift', over ? Math.round(high - box.top) + 'px' : '');
            node.style.setProperty('--toast-mid', over ? Math.round(box.left + box.width / 2) + 'px' : '');
        },

        noProCredits(model) {
            this.toastAction(t('{model} runs on Pro credits, and you have none yet.', { model }), t('Add Pro credits'),
                () => this.runOffer('add-pro'));
        },

        commitToast() {
            const commit = this._toastCommit;
            this._toastCommit = null;
            if (commit) {
                try { commit(); } catch (_) { }
            }
        },

        toastUndo(text, undo, commit) {
            this.commitToast();
            this._toastCommit = commit || null;
            this.showToast(text, 8000, t('Undo'), undo);
        },

        /// Toggles marks off a selection that already carries them instead of nesting.
        wrapSelection(mark) {
            const input = $('input');
            const value = input.value;
            const from = input.selectionStart;
            const to = input.selectionEnd;
            const picked = value.slice(from, to);

            if (mark === 'fence') {
                // A block wants its own lines, whatever the caret was next to.
                const before = value.slice(0, from);
                const after = value.slice(to);
                const lead = (!before || /\n$/.test(before)) ? '' : '\n';
                const tail = (!after || /^\n/.test(after)) ? '' : '\n';
                const body = picked || '';
                const open = lead + '```\n';
                const close = '\n```' + tail;
                input.value = before + open + body + close + after;
                const at = from + open.length;
                input.setSelectionRange(at, at + body.length);
            } else if (picked.startsWith(mark) && picked.endsWith(mark)
                && picked.length >= mark.length * 2) {
                const bare = picked.slice(mark.length, picked.length - mark.length);
                input.value = value.slice(0, from) + bare + value.slice(to);
                input.setSelectionRange(from, from + bare.length);
            } else {
                input.value = value.slice(0, from) + mark + picked + mark + value.slice(to);
                const at = from + mark.length;
                input.setSelectionRange(at, at + picked.length);
            }
            input.focus();
            this.autoGrow();
            this.updateHints();
            Store.setDraft(this.conv.id, input.value);
        },

        autoGrow() {
            const input = $('input');
            const lines = Array.from(input.children).filter(n => n.offsetHeight > 0);
            if (!lines.length) { input.style.height = ''; return; }
            const css = getComputedStyle(input);
            const top = lines[0].getBoundingClientRect().top;
            const text = lines[lines.length - 1].getBoundingClientRect().bottom - top;
            const pad = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
            const edge = parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth);
            const need = Math.ceil(text + pad + edge);
            const room = Math.max(120, window.innerHeight * 0.4);
            input.style.height = Math.min(need, room) + 'px';
            if (need <= input.offsetHeight) input.scrollTop = 0;
            else this.showCaret(input, parseFloat(css.paddingTop), parseFloat(css.paddingBottom));
        },

        showCaret(input, above, below) {
            const sel = window.getSelection();
            if (!sel || !sel.rangeCount || !input.contains(sel.focusNode)) return;
            const range = document.createRange();
            range.setStart(sel.focusNode, sel.focusOffset);
            const rects = range.getClientRects();
            let at = rects.length ? rects[rects.length - 1] : null;
            if (!at) {
                let line = sel.focusNode;
                while (line !== input && line.parentNode !== input) line = line.parentNode;
                if (line === input) line = input.children[Math.min(sel.focusOffset, input.children.length - 1)];
                at = line.getBoundingClientRect();
            }
            const box = input.getBoundingClientRect();
            const low = at.bottom + below - (box.top + input.clientTop + input.clientHeight);
            const high = at.top - above - (box.top + input.clientTop);
            if (low > 0) input.scrollTop += Math.ceil(low);
            else if (high < 0) input.scrollTop += Math.floor(high);
        },

        async writeClipboard(text) {
            let done = false;
            try {
                await navigator.clipboard.writeText(text);
                done = true;
            } catch (_) {
                const field = document.createElement('textarea');
                field.value = text;
                (document.querySelector('.modal:not([hidden])') || document.body).appendChild(field);
                field.select();
                try { done = document.execCommand('copy'); } catch (__) { }
                field.remove();
            }
            this.toast(done ? t('Copied.') : t('Could not copy. Select the text and copy it yourself.'));
            return done;
        },

        // Wiring

        handlers() {
            return {
                'gate-generate': () => this.gateGenerate(),
                'gate-show-import': () => { this.showGateRemote(false); $('gateImport').hidden = false; $('gateNsec').focus(); },
                'gate-show-remote': () => this.showGateRemote(true),
                'gate-cancel-remote': () => this.showGateRemote(false),
                'gate-bunker': () => this.gateBunker(),
                'gate-nostrconnect': () => this.gateNostrConnect(),
                'gate-signer-cancel': () => this.cancelSigner(),
                'signer-auth': () => this.openSignerAuth(),
                'signer-disconnect': () => this.disconnectSigner(),
                'gate-cancel-import': () => { $('gateImport').hidden = true; },
                'gate-import': () => this.gateImport(),
                'gate-extension': () => this.gateExtension(),
                'gate-google': () => this.gateGoogle(),
                'gate-passkey': () => this.gatePasskey(),
                'passkey-backup': () => this.backupWithPasskey(),
                'keybackup-save': () => this.backupToGoogle(),
                'keybackup-remove': () => this.removeGoogleBackups(),
                'gate-apple': () => this.gateCloud('apple'),
                'applebackup-save': () => this.backupToCloud('apple'),
                'applebackup-remove': () => this.removeCloudBackups('apple'),
                'apple-cancel': () => this.cancelAppleSignIn(),
                'pin-submit': () => this.submitPin(),
                'pin-cancel': () => { if (!this._pinBusy) this.closePin(null); },
                'nickname-save': () => this.saveNicknameField(),
                'nickname-clear': () => this.clearNicknameField(),
                'reveal-save': () => {
                    const lines = [t('Nymbot recovery keys'), '', t('Anyone who has this file can open your account. Keep it somewhere safe and never share it.'), ''];
                    if (!$('revealNsecRow').hidden) lines.push(t('Private key (nsec)'), $('revealNsec').value, '');
                    lines.push(t('Post-quantum recovery code'), $('revealRoot').value, '');
                    Exporter.download('nymbot-recovery-keys.txt', 'text/plain', lines.join('\n'));
                },
                'reveal-done': () => { $('reveal').hidden = true; this._tourDue = true; this.enter(); },
                'start-tour': () => { this.closeModals(); this.startTour(); },
                'tour-next': () => this.tourNext(),
                'tour-prev': () => this.tourPrev(),
                'tour-skip': () => this.endTour(),
                'ai-consent-accept': () => { window.NymbotAiConsent.set(true); this.enter(); },
                'ai-consent-decline': () => { window.NymbotAiConsent.set(false); this.showAiConsent(); },
                'copy': (target) => this.copy(target.dataset.target),
                'new-chat': () => this.open(this.newConversation()),
                'toggle-sidebar': () => this.toggleSidebar(),
                'close-sidebar': () => this.toggleSidebar(false),
                'open-settings': () => this.openSettings(),
                'open-palette': () => this.openPalette(),
                // Items read the chat before the menu closes, which forgets the row.
                'chat-menu': () => this.openChatMenu(this.conv && this.conv.id, null),
                'rename-chat': () => { const c = this.menuChat(); this.closeChatMenu(); this.renameChat(c); },
                'pin-chat': () => { const c = this.menuChat(); this.closeChatMenu(); this.pinChat(c); },
                'archive-chat': () => { const c = this.menuChat(); this.closeChatMenu(); this.archiveChat(c); },
                'fork-chat': () => {
                    const c = this.menuChat();
                    this.closeChatMenu();
                    const copy = Store.duplicateConversation(c.id, (c.title || t('New chat')) + ' ' + t('(copy)'));
                    if (copy) this.open(Store.conversation(copy.id));
                },
                'open-system': () => { const c = this.menuChat(); this.closeChatMenu(); this.openSystem(c); },
                'open-tags': () => { const c = this.menuChat(); this.closeChatMenu(); this.openTags(c); },
                'open-stats': () => { const c = this.menuChat(); this.closeChatMenu(); this.openStats(c); },
                'open-caps': () => { const c = this.menuChat(); this.closeChatMenu(); Caps.openEditor(this, c); },
                'export-menu': () => { const group = $('menuExports'); this.foldExports(!!(group && group.hidden)); },
                'export-md': () => { const c = this.menuChat(); this.closeChatMenu(); Exporter.conversation(c, 'md'); },
                'export-txt': () => { const c = this.menuChat(); this.closeChatMenu(); Exporter.conversation(c, 'txt'); },
                'export-json': () => { const c = this.menuChat(); this.closeChatMenu(); Exporter.conversation(c, 'json'); },
                'copy-transcript': () => {
                    const c = this.menuChat();
                    this.closeChatMenu();
                    this.writeClipboard(Exporter.clipboardMarkdown(c));
                },
                'share-chat': () => { const c = this.menuChat(); this.closeChatMenu(); window.NymbotShare.openFor(this, c); },
                'menu-find': () => {
                    const c = this.menuChat();
                    this.closeChatMenu();
                    if (c && (!this.conv || this.conv.id !== c.id)) this.open(c);
                    this.openFind();
                },
                'share-transcript': () => {
                    const c = this.menuChat();
                    this.closeChatMenu();
                    if (!c || typeof navigator.share !== 'function') return;
                    navigator.share({ title: c.title || t('Nymbot chat'), text: Exporter.clipboardMarkdown(c) }).catch(() => { });
                },
                'clear-chat': () => { const c = this.menuChat(); this.closeChatMenu(); this.clearChat(c); },
                'delete-chat': () => { const c = this.menuChat(); this.closeChatMenu(); this.deleteChat(c); },
                'conv-filter': (target) => {
                    this.convFilter = target.dataset.filter;
                    for (const b of document.querySelectorAll('#sidebarFilters .pill')) {
                        b.classList.toggle('is-active', b === target);
                    }
                    this.renderList();
                },
                'model-filter': (target) => {
                    this.setModelFilter(target.dataset.filter);
                    this.renderModels();
                },
                'notice-dismiss': () => this.dismissNotice(),
                'notice-prev': () => this.pageNotice(-1),
                'notice-next': () => this.pageNotice(1),
                'notice-try': () => this.tryNoticeModel(),
                'tier': (target) => {
                    if (target.dataset.tier === 'pro') { this.openModels(); return; }
                    this.dropProMedia();
                    this.setModel(null);
                },
                'open-models': () => this.openModels(),
                'open-help': () => this.openHelp(),
                'open-about': () => this.openAbout(),
                'help-message-support': () => this.openSupportContact(),
                'open-api': () => this.openApi(),
                'about-send': () => this.sendAboutContact(),
                'open-schedules': () => this.openSchedules(),
                'schedule-save': () => this.saveScheduleForm(),
                'schedule-reset': () => this.resetScheduleForm(),
                'toggle-ghost': () => this.toggleGhost(),
                'open-bots': () => this.openBots(),
                'bot-save': () => this.saveBot(),
                'bot-reset': () => this.resetBotForm(),
                'bot-model-pick': () => this.pickBotModel(),
                'bot-copy-link': () => this.writeClipboard($('shareBotLink').value),
                'bot-publish': () => this.publishBot(),
                'bot-fetch': () => this.fetchBot(),
                'bot-accept': () => this.acceptBot(),
                'open-workspaces': () => this.openWorkspaces(),
                'workspace-save': () => this.saveWorkspace(),
                'workspace-reset': () => this.resetWorkspaceForm(),
                'workspace-add-file': () => $('workspaceFileInput').click(),
                'open-compare': () => this.openCompare(),
                'compare-run': () => this.runCompare(),
                'open-artifacts': () => this.openArtifactList(),
                'open-artifact-library': () => this.openArtifactLibrary(),
                'artifact-kind': (target) => this.setArtifactLibraryKind(target.dataset.kind),
                'artifact-open': (target) => this.openArtifact(target.dataset.artifact),
                'artifact-close': () => this.closeArtifact(),
                'artifact-tab': (target) => this.setArtifactTab(target.dataset.tab),
                'artifact-save': () => this.saveArtifact(),
                'artifact-copy': () => {
                    if (this.artifact) this.writeClipboard($('artifactBody').value);
                },
                'artifact-download': () => {
                    const a = this.artifact;
                    if (!a) return;
                    Exporter.download(Artifacts.fileName(a), 'text/plain', $('artifactBody').value);
                },
                'open-chip-menu': () => this.openChipMenu(),
                'toggle-library': () => this.toggleLibrary(),
                'open-repos': () => this.openRepos(),
                'open-personas': () => this.openPersonas(),
                'open-prompts': () => this.openPrompts(),
                'open-skills': () => window.NymbotSkills.open(this),
                'skill-save': () => window.NymbotSkills.saveForm(this),
                'skill-reset': () => window.NymbotSkills.resetForm(this),
                'open-pinned': () => this.openPinned(),
                'cycle-effort': () => this.cycleEffort(),
                'open-context': () => this.openContext(),
                'open-repo-pill': () => this.openRepoPill(),
                'context-size': (target) => this.setContextSize(target.dataset.size),
                'context-compact': () => this.compactNow(),
                'open-memory': () => this.openMemory(),
                'memory-save': () => this.saveMemory(),
                'memory-reset': () => this.resetMemoryForm(),
                'memory-clear': () => this.clearMemories(),
                'open-appearance': () => this.openAppearance(),
                'open-shortcuts': () => this.openShortcuts(),
                'open-anon': () => this.openAnon(),
                'open-credits': () => this.openCredits(),
                'credit-add': (target) => this.setCreditTier(target.dataset.tier),
                'credit-back': () => this.creditBack(),
                'credit-redeem': () => { if (window.NymbotGift) window.NymbotGift.openRedeem(this, ''); },
                'cost-add': (target) => this.openCredits({ tier: target.dataset.tier === 'pro' ? 'pro' : 'standard' }),
                'model-add-pro': () => this.runOffer('add-pro'),
                'toggle-research': () => Research.toggle(this),
                'show-earlier': () => this.showEarlier(),
                'clear-archive': async () => {
                    const c = this.conv;
                    if (!c || !c.archive) return;
                    const go = await this.ask({
                        title: t('Stop using {name}?', { name: c.archive.name }),
                        body: t('Nymbot will no longer read or edit this project in this chat. Attach the zip again to bring it back.'),
                        confirm: t('Stop using it')
                    });
                    if (!go) return;
                    this.updateConversation(c.id, { archive: null, silent: true });
                    c.archive = null;
                    this.refreshToolbar();
                },
                'toggle-web': () => {
                    this.saveSettings({ webSearch: !this.settings.webSearch });
                    this.refreshToolbar();
                },
                'close-modal': () => this.closeTop(),
                'dictate': () => this.toggleDictation(),
                'dictate-cancel': () => this.cancelDictation(),
                'compare-pick': (b) => this.pickCompare(b.dataset.slot),
                'model-search-clear': () => {
                    $('modelSearch').value = '';
                    $('modelSearchClear').hidden = true;
                    this.renderModels();
                    $('modelSearch').focus();
                },
                'first-lang-skip': () => this.skipFirstLanguage(),
                'model-off': () => {
                    const picking = this.modelPick;
                    if (picking && picking.none) {
                        this.modelPick = null;
                        if (picking.over) this.closeTop();
                        picking.pick(null);
                        return;
                    }
                    this.dropProMedia();
                    this.setModel(null);
                    this.closeModals();
                },
                'repo-save': () => this.saveRepo(),
                'ngit-resolve': () => this.resolveNgit(),
                'repo-browse': () => this.browseRepos(),
                'repo-link': () => this.linkBrowsedRepos(),
                'repo-browse-close': () => this.closeRepoBrowse(),
                'repo-reset': () => this.resetRepoForm(),
                'repo-none': () => {
                    this.conv = this.patchCurrent({ repoIds: [] });
                    this.renderRepos();
                    this.refreshToolbar();
                    this.renderList();
                },
                'repo-all': () => {
                    this.conv = this.patchCurrent({ repoIds: Store.repos().map(r => r.id) });
                    this.renderRepos();
                    this.refreshToolbar();
                    this.renderList();
                },
                'persona-save': () => this.savePersona(),
                'persona-reset': () => this.resetPersonaForm(),
                'persona-off': () => {
                    this.conv = this.patchCurrent({ personaId: null });
                    this.refreshToolbar();
                    this.renderPersonas();
                },
                'system-save': () => this.saveSystem(),
                'system-clear': () => { $('systemBody').value = ''; this.saveSystem(); },
                'prompt-save': () => this.savePrompt(),
                'prompt-reset': () => this.resetPromptForm(),
                'tags-save': () => this.saveTags(),
                'folder-create': () => this.createFolder(),
                'export-all': () => Exporter.everything(),
                'import-open': () => $('importPicker').click(),
                'reset-appearance': () => {
                    this.settings = Store.resetAppearance();
                    this.applyAppearance();
                    this.openAppearance();
                    this.renderMessages();
                    this.renderList();
                    this.refreshToolbar();
                },
                'anon-move': () => this.moveCredits(),
                'anon-rotate': async () => {
                    const ok = await this.ask({
                        title: t('Rotate the throwaway key'),
                        body: t('Rotate the throwaway key? Its balance becomes anonymous vouchers kept on this device, and whichever key runs short uses them as it needs credits. Chats already started keep their own key.'),
                        confirm: t('Rotate'),
                        danger: true
                    });
                    if (!ok) return;
                    await Anon.rotate(true);
                    this.openAnon();
                },
                'credit-buy': () => this.buyCredits(),
                'credit-check': () => this.checkPaid(),
                // The recovery code derives the PQ key, so it is covered like the nsec.
                'toggle-secret': (target) => {
                    const f = $(target.dataset.target);
                    if (!f) return;
                    f.type = f.type === 'password' ? 'text' : 'password';
                    target.textContent = f.type === 'password' ? t('Show') : t('Hide');
                },
                'dialog-confirm': () => this.settleDialog(true),
                'dialog-cancel': () => this.settleDialog(false),
                'dialog-alt': () => this.settleDialog('alt'),
                'link-root': () => this.linkRoot(),
                'transfer': () => this.transfer(),
                'wipe': () => this.wipe(),
                'send': () => this.send(),
                'stop': () => this.stop(),
                'run-stop': (target) => this.stopRunById(target.dataset.run),
                'run-steer': (target) => this.steerRunById(target.dataset.run),
                'open-running': () => window.NymbotRuns && window.NymbotRuns.open(this),
                'running-open': (target) => window.NymbotRuns && window.NymbotRuns.openRun(this, target.dataset.key),
                'open-policy': () => this.openPolicy(),
                'policy-save': () => this.savePolicy(),
                'attach': () => $('filePicker').click(),
                'save-media': (target) => this.saveMedia(target.dataset.url),
                'cancel-quote': () => { this.quote = null; this.renderQuote(); },
                'scroll-bottom': () => this.scrollToBottom(),
                'find-in-chat': () => this.openFind(),
                'find-close': () => this.closeFind(),
                'find-next': () => this.stepFind(1),
                'find-prev': () => this.stepFind(-1)
            };
        },

        bind() {
            const handlers = Object.assign(this.handlers(),
                window.NymbotConnectors ? window.NymbotConnectors.handlers(this) : {},
                ServerRun ? ServerRun.handlers(this) : {},
                Team.handlers(this),
                window.NymbotTasks ? window.NymbotTasks.handlers(this) : {},
                window.NymbotTranscripts ? window.NymbotTranscripts.handlers(this) : {},
                window.NymbotGift.handlers(this),
                window.NymbotWallet.handlers(this),
                window.NymbotApiKeys ? window.NymbotApiKeys.handlers(this) : {},
                window.NymbotVault ? window.NymbotVault.handlers(this) : {});

            document.addEventListener('click', (e) => {
                const target = e.target.closest('[data-act]');
                if (!e.target.closest('#msgMenu, [data-act="msg-more"]')) this.closeMessageMenu();
                if (!target) {
                    if (!e.target.closest('#chatMenu, .conv-menu')) this.closeChatMenu();
                    return;
                }
                if (this.dialogOpen() && !e.target.closest('#dialog')) return;
                const act = target.dataset.act;
                if (act.startsWith('msg-')) {
                    e.preventDefault();
                    this.messageAction(act, target.dataset.id, target);
                    return;
                }
                if (act.startsWith('code-')) {
                    e.preventDefault();
                    this.codeAction(act, target.dataset.codeId, target);
                    return;
                }
                if (handlers[act] && this.lockedAct(act, target)) {
                    e.preventDefault();
                    this.offerCredits({ anon: act === 'open-anon' });
                    return;
                }
                if (handlers[act]) { e.preventDefault(); handlers[act](target); }
            });

            const settled = (e) => {
                const media = e.target;
                if (!media || !media.classList || !media.classList.contains('msg-media')) return;
                const box = media.closest('.msg-media-box');
                if (box) box.classList.remove('is-loading');
            };
            for (const type of ['load', 'loadedmetadata', 'error']) {
                document.addEventListener(type, settled, true);
            }

            $('scrim').addEventListener('click', () => { this.closePalette(); this.closeModals(); });
            const syncInert = () => {
                const open = !!document.querySelector('.modal:not([hidden])');
                if ($('shell').inert !== open) $('shell').inert = open;
            };
            const watch = new MutationObserver(syncInert);
            for (const m of document.querySelectorAll('.modal')) watch.observe(m, { attributes: true, attributeFilter: ['hidden'] });
            $('dialogScrim').addEventListener('click', () => this.settleDialog(false));

            window.addEventListener('storage', (e) => this.otherTab(e));

            window.addEventListener('nymbot:chats-trimmed', (e) => {
                const n = (e && e.detail && e.detail.count) || 1;
                clearTimeout(this._trimNote);
                this._trimNote = setTimeout(() => {
                    this.toast(n === 1
                        ? t('This device keeps 500 chats, so the oldest unpinned one was removed here.')
                        : t('This device keeps 500 chats, so the {n} oldest unpinned ones were removed here.', { n }));
                    this.renderList();
                }, 50);
            });

            const composing = (e) => e.isComposing || e.keyCode === 229;
            document.addEventListener('keydown', (e) => {
                if (composing(e)) return;
                const mod = e.metaKey || e.ctrlKey;
                const inField = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ''))
                    || !!(e.target.closest && e.target.closest('[contenteditable="true"]'));

                if (e.key === 'Tab' && this.dialogOpen()) { this.holdDialogFocus(e); return; }

                if (e.key === 'Escape') {
                    if (e.shiftKey && this.sending) { this.stop(); return; }
                    if (this._appleCancel) { this.cancelAppleSignIn(); return; }
                    if (this.dictation && !this.dialogOpen()) { this.cancelDictation(); return; }
                    if (this.dialogOpen()) this.settleDialog(false);
                    else if (!$('modalFirstLang').hidden) this.skipFirstLanguage();
                    else if (!$('palette').hidden) this.closePalette();
                    else if (document.querySelector('.modal:not([hidden])')) this.closeTop();
                    else if (!$('msgMenu').hidden) this.closeMessageMenu(true);
                    else if (!$('chatMenu').hidden) this.closeChatMenu();
                    else if ($('suggest').hidden === false) this.hideSuggest();
                    else if (!$('findBar').hidden && document.activeElement === $('findInput')) this.closeFind();
                    else if (this.artifact) this.closeArtifact();
                    else this.closeTop();
                    return;
                }

                if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); this.openPalette(); return; }
                if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); this.openSearch(''); return; }
                if (mod && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); this.openFind(); return; }
                if (mod && (e.key.toLowerCase() === 'n' || (e.shiftKey && e.key.toLowerCase() === 'o'))) { e.preventDefault(); this.open(this.newConversation()); return; }
                if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); this.toggleSidebar(); return; }
                if (mod && !e.shiftKey && !e.altKey && e.key === '\\') { e.preventDefault(); this.toggleSidebar(); return; }
                if (mod && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); this.paidOnly(() => this.openModels())(); return; }
                if (mod && e.shiftKey && e.key.toLowerCase() === 'g') { e.preventDefault(); this.paidOnly(() => this.openRepos())(); return; }
                if (mod && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); this.openPrompts(); return; }
                // Not R: Ctrl/Cmd+Shift+R is the browser's hard refresh.
                if (mod && e.shiftKey && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    this.handleCommand('?retry');
                    return;
                }
                if (mod && e.shiftKey && (e.code === 'Semicolon' || e.key === ';' || e.key === ':')) {
                    e.preventDefault();
                    const msgs = Store.messages(this.conv.id).filter(m => m.role === 'bot');
                    if (msgs.length) this.writeClipboard(msgs[msgs.length - 1].content);
                    return;
                }
                if (!inField && e.key === '/') {
                    e.preventDefault();
                    $('input').focus();
                    return;
                }
            });

            $('paletteInput').addEventListener('input', () => this.renderPalette());
            $('paletteInput').addEventListener('keydown', (e) => {
                if (composing(e)) return;
                if (e.key === 'ArrowDown') { e.preventDefault(); this.movePalette(1); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); this.movePalette(-1); }
                else if (e.key === 'Enter') { e.preventDefault(); this.runPalette(); }
            });

            $('dialogInput').addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !composing(e)) { e.preventDefault(); this.settleDialog(true); }
            });
            $('dialogTextarea').addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.settleDialog(true); }
            });

            const input = $('input');
            if (window.NymbotCompose) window.NymbotCompose.attach(input);
            input.addEventListener('input', () => {
                this.autoGrow();
                this.updateSuggest();
                this.updateHints();
                if (this.conv) Store.setDraft(this.conv.id, input.value);
                if (this.conv && input.value.trim() && Chat.warm) Chat.warm(this.conv);
            });
            input.addEventListener('keydown', (e) => {
                if (composing(e)) return;
                // Inside the composer Cmd/Ctrl+B means bold, not the sidebar toggle.
                const mod = e.metaKey || e.ctrlKey;
                if (mod && !e.altKey) {
                    const key = e.key.toLowerCase();
                    const wrap = e.shiftKey
                        ? (key === 'e' ? 'fence' : null)
                        : ({ b: '**', i: '*', e: '`' })[key] || null;
                    if (wrap) {
                        e.preventDefault();
                        e.stopPropagation();
                        this.wrapSelection(wrap);
                        return;
                    }
                }
                if (!$('suggest').hidden) {
                    if (e.key === 'ArrowDown') { e.preventDefault(); this.moveSuggest(1); return; }
                    if (e.key === 'ArrowUp') { e.preventDefault(); this.moveSuggest(-1); return; }
                    if (e.key === 'Tab') { e.preventDefault(); this.pickSuggest(); return; }
                    if (e.key === 'Enter' && !e.shiftKey) {
                        const typed = input.value.trim().toLowerCase();
                        if (!this.suggestRows.some(r => (r.skill ? '/' + window.NymbotSkills.slugOf(r.skill) === typed : !r.mention && '?' + r.name === typed))) {
                            e.preventDefault();
                            this.pickSuggest();
                            return;
                        }
                        this.hideSuggest();
                    }
                }
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    this.send();
                    return;
                }
                if (e.key === 'Enter' && !e.shiftKey && this.enterSends()) {
                    e.preventDefault();
                    this.send();
                    return;
                }
                if (e.key === 'ArrowUp' && !input.value.trim()) {
                    const msgs = Store.messages(this.conv.id).filter(m => m.role === 'self');
                    if (msgs.length) {
                        e.preventDefault();
                        input.value = msgs[msgs.length - 1].content;
                        this.autoGrow();
                        this.updateHints();
                    }
                }
            });
            input.addEventListener('paste', async (e) => {
                const data = e.clipboardData;
                if (!data) return;
                if (this.conv && this.conv.support) {
                    if (Array.from(data.items || []).some(i => i.kind === 'file')) {
                        e.preventDefault();
                        this.toast(t('Attachments cannot be sent to support.'));
                    }
                    return;
                }
                const files = Array.from(data.items || []).filter(i => i.kind === 'file');
                if (files.length) {
                    e.preventDefault();
                    const convId = this.conv && this.conv.id;
                    const built = await Attach.fromClipboard(data.items,
                        (err) => this.toast((err && err.message) || t('That file could not be attached.')));
                    this.attachTo(convId, built);
                    for (const a of built) this.uploadAttachment(a);
                    return;
                }
                // Long pastes become an attachment.
                const pasted = data.getData('text/plain') || '';
                if (!Attach.pasteIsLong(pasted)) return;
                e.preventDefault();
                if (window.NymLongText.bodyCost(pasted) > window.NymLongText.LONG_MAX) {
                    this.toast(Chat.overLimitMessage(pasted));
                    return;
                }
                this.attachments = this.attachments.concat([Attach.fromText(pasted)]);
                this.renderAttachments();
                this.updateHints();
                input.focus();
            });

            const drop = document.querySelector('.main');
            if (drop) {
                // dragenter/dragleave fire per child, so depth is counted rather than toggled.
                let depth = 0;
                const carriesFiles = (e) => {
                    const dt = e.dataTransfer;
                    if (!dt) return false;
                    if (dt.types && dt.types.length) {
                        return Array.prototype.indexOf.call(dt.types, 'Files') !== -1
                            || Array.prototype.indexOf.call(dt.types, 'text/plain') !== -1;
                    }
                    return true;
                };
                const showDrop = (on) => {
                    depth = on ? depth : 0;
                    drop.classList.toggle('is-dropping', on);
                };
                drop.addEventListener('dragenter', (e) => {
                    if (!carriesFiles(e)) return;
                    e.preventDefault();
                    depth++;
                    drop.classList.add('is-dropping');
                });
                drop.addEventListener('dragover', (e) => {
                    if (!carriesFiles(e)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'copy';
                });
                drop.addEventListener('dragleave', () => {
                    depth = Math.max(0, depth - 1);
                    if (!depth) drop.classList.remove('is-dropping');
                });
                drop.addEventListener('drop', async (e) => {
                    e.preventDefault();
                    showDrop(false);
                    const dt = e.dataTransfer;
                    if (!dt) return;
                    if (dt.files && dt.files.length) {
                        await this.addFiles(Array.from(dt.files));
                        this.updateHints();
                        return;
                    }
                    const text = dt.getData('text/plain') || '';
                    if (!text.trim()) return;
                    if (window.NymLongText.bodyCost(text) > window.NymLongText.LONG_MAX) {
                        this.toast(Chat.overLimitMessage(text));
                        return;
                    } else if (Attach.pasteIsLong(text)) {
                        this.attachments = this.attachments.concat([Attach.fromText(text)]);
                        this.renderAttachments();
                    } else {
                        const input = $('input');
                        const join = input.value && !/\s$/.test(input.value) ? ' ' : '';
                        input.value = input.value + join + text;
                        this.autoGrow();
                        input.focus();
                    }
                    this.updateHints();
                });
            }

            $('filePicker').addEventListener('change', (e) => {
                this.addFiles(Array.from(e.target.files || []));
                e.target.value = '';
            });
            $('helpSearch').addEventListener('input', () => this.renderHelp());
            $('workspaceFileInput').addEventListener('change', (e) => {
                this.addWorkspaceFiles(e.target.files);
                e.target.value = '';
            });
            $('importPicker').addEventListener('change', (e) => {
                const file = (e.target.files || [])[0];
                if (file) this.importBackup(file);
                e.target.value = '';
            });

            $('messages').addEventListener('scroll', () => {
                $('jumpBtn').hidden = this.nearBottom() || !!$('messages').querySelector(':scope > .empty');
            });

            $('artifactBody').addEventListener('input', () => {
                if (!this.artifact || this.artifact.attachment) return;
                $('artifactSave').hidden = $('artifactBody').value === this.artifact.body;
            });
            $('artifactTitle').addEventListener('change', () => {
                if (!this.artifact || this.artifact.attachment) return;
                const updated = Artifacts.rename(this.conv.id, this.artifact.id,
                    $('artifactTitle').value.trim() || this.artifact.title);
                if (updated) {
                    this.artifact = updated;
                    this.renderMessages();
                }
            });

            $('convSearch').addEventListener('input', () => {
                clearTimeout(this._convSearchTimer);
                this._convSearchTimer = setTimeout(() => this.renderList(), 150);
            });
            $('shareTargetSearch').addEventListener('input', () => this.renderShareTargets());
            $('modelSearch').addEventListener('input', () => {
                $('modelSearchClear').hidden = !$('modelSearch').value;
                this.renderModels();
            });
            $('modelSearch').addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !composing(e) && this.pickFirstModel()) e.preventDefault();
            });
            $('msgMenu').addEventListener('keydown', (e) => this.messageMenuKey(e));
            $('messages').addEventListener('scroll', () => {
                const from = this._msgMenuFrom;
                if (!from) return;
                const box = $('messages').getBoundingClientRect();
                const at = from.getBoundingClientRect();
                if (!from.isConnected || at.bottom < box.top || at.top > box.bottom) this.closeMessageMenu();
            }, { passive: true });
            $('modelList').addEventListener('touchmove', () => {
                if (document.activeElement === $('modelSearch')) $('modelSearch').blur();
            }, { passive: true });
            $('modelSort').addEventListener('change', () => {
                this.modelSort = $('modelSort').value || 'provider';
                if (this.models && this.models.models) this.renderModels();
            });
            $('promptSearch').addEventListener('input', () => this.renderPrompts());
            $('repoBrowseFilter').addEventListener('input', () => this.renderBrowsedRepos());
            $('gitJobBranches').addEventListener('change', () => this.syncJobFields());
            $('memorySearch').addEventListener('input', () => this.renderMemories());
            $('setMemoryCapture').addEventListener('change', (e) => {
                this.saveSettings({ memoryCapture: e.target.checked });
            });
            $('globalSearch').addEventListener('input', () => this.renderSearch());
            $('searchArchived').addEventListener('change', () => this.renderSearch());
            $('findInput').addEventListener('input', () => this.runFind());
            $('findInput').addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !composing(e)) { e.preventDefault(); this.stepFind(e.shiftKey ? -1 : 1); }
            });
            $('creditAmount').addEventListener('input', () => this.creditSats());
            $('anonToggle').addEventListener('change', (e) => this.setAnon(e.target.checked));
            $('anonAutoTop').addEventListener('change', (e) => {
                this.saveSettings({ anonAutoTop: e.target.checked });
                this.syncAnonFields();
                if (e.target.checked) this.runAutoTopUp({ announce: true });
            });
            for (const [id, key] of [['anonAutoFloor', 'anonAutoTopFloor'],
                ['anonAutoAmount', 'anonAutoTopAmount']]) {
                $(id).addEventListener('change', (e) => {
                    const n = Math.max(key === 'anonAutoTopAmount' ? 1 : 0,
                        parseInt(e.target.value, 10) || 0);
                    e.target.value = String(n);
                    this.saveSettings({ [key]: n });
                });
            }
            $('anonAutoTier').addEventListener('change', (e) => {
                this.saveSettings({ anonAutoTopTier: e.target.value });
            });
            $('gateNsec').addEventListener('keydown', (e) => {
                if (e.key === 'Enter') this.gateImport();
            });
            for (const id of ['pinInput', 'pinAgain']) {
                $(id).addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') { e.preventDefault(); this.submitPin(); }
                    if (e.key === 'Escape' && !this._pinBusy) this.closePin(null);
                });
            }
            $('setNickname').addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !composing(e)) this.saveNicknameField();
            });
            $('firstLangSearch').addEventListener('input', (e) => {
                this.renderFirstLanguages(e.target.value);
            });
            $('firstLangList').addEventListener('click', (e) => {
                const row = e.target.closest('.lang-row');
                if (row) this.pickFirstLanguage(row.dataset.lang);
            });
            $('langSelect').addEventListener('change', (e) => {
                window.NymbotI18n.setLang(e.target.value);
            });

            for (const node of $('modalAppearance').querySelectorAll('input, select')) {
                if (NON_SETTING_CONTROLS.has(node.id)) continue;
                node.addEventListener('change', () => this.readAppearance());
            }

            if (Speech.canSpeak() && window.speechSynthesis) {
                window.speechSynthesis.onvoiceschanged = () => {
                    if (!$('modalAppearance').hidden) this.renderVoices();
                };
            }

            window.addEventListener('beforeunload', () => {
                if (this.conv) Store.setDraft(this.conv.id, $('input').value);
            });
        },

        gateError(message) {
            const node = $('gateError');
            node.textContent = message || '';
            node.hidden = !message;
        },

        async gateGenerate() {
            const sk = NT().generateSecretKey();
            try {
                await this.signInWithSecret(sk, { pq: Identity.newRootCode(), fresh: true });
            } catch (e) {
                this.gateError(e.message || t('Could not create a key.'));
            } finally {
                KB.wipe(sk);
            }
        },

        async gateImport() {
            try {
                const sk = Identity.readSecret($('gateNsec').value);
                if (await this.signInWithSecret(sk)) $('gateNsec').value = '';
            } catch (e) {
                this.gateError(e.message || t('That key could not be read.'));
            }
        },

        async signInWithSecret(sk, restored) {
            const pubkey = NT().getPublicKey(sk);
            const carried = this.backupRootCode(restored);
            const verdict = restored && restored.fresh && carried.code
                ? { status: 'mint', root: null, adopt: window.NymCrypto.pqRootDecode(carried.code) }
                : await this.rootForSignIn(this.signInAs(pubkey, sk), carried.code);
            if (!verdict) return false;
            Identity.importSecret(sk, verdict.root, verdict.epoch);
            this.takeGateNickname();
            this.afterSignIn(verdict, [carried.note, verdict.note].filter(Boolean).join(' '));
            return true;
        },

        backupRootCode(restored) {
            if (!restored || (!restored.pq && !restored.pqBad)) return { code: null, note: '' };
            if (restored.pq && Identity.kemForCode(restored.pq, 0)) return { code: restored.pq, note: '' };
            return { code: null, note: t('The post-quantum recovery code in the backup could not be read, so it was skipped.') };
        },

        pinDialog(o) {
            this.closePin(null);
            $('pinTitle').textContent = o.title || '';
            $('pinBody').textContent = o.body || '';
            $('pinBody').hidden = !o.body;
            $('pinFields').hidden = false;
            $('pinAgainRow').hidden = !o.twice;
            $('pinWarn').hidden = !o.twice;
            if (this._pinWarnText == null) this._pinWarnText = $('pinWarn').textContent;
            $('pinWarn').textContent = o.warn || this._pinWarnText;
            $('pinPick').hidden = true;
            $('pinSubmit').hidden = false;
            $('pinSubmit').disabled = false;
            $('pinSubmit').textContent = o.confirm || t('Continue');
            this.modalStatus('pinStatus', '');
            $('pinScrim').hidden = false;
            $('pinDialog').hidden = false;
            this._pin = o;
            $('pinInput').focus();
            return new Promise((resolve) => { this._pinResolve = resolve; });
        },

        pinPick(o) {
            this.closePin(null);
            $('pinTitle').textContent = o.title || '';
            $('pinBody').textContent = o.body || '';
            $('pinBody').hidden = !o.body;
            $('pinFields').hidden = true;
            $('pinWarn').hidden = true;
            $('pinSubmit').hidden = true;
            this.modalStatus('pinStatus', '');
            const list = $('pinPick');
            list.innerHTML = '';
            o.items.forEach((label, i) => {
                const button = el('button', 'btn', label);
                button.type = 'button';
                button.addEventListener('click', () => this.closePin(i));
                list.appendChild(button);
            });
            list.hidden = false;
            $('pinScrim').hidden = false;
            $('pinDialog').hidden = false;
            this._pin = o;
            return new Promise((resolve) => { this._pinResolve = resolve; });
        },

        closePin(value) {
            const resolve = this._pinResolve;
            this._pinResolve = null;
            this._pin = null;
            $('pinInput').value = '';
            $('pinAgain').value = '';
            $('pinPick').innerHTML = '';
            $('pinDialog').hidden = true;
            $('pinScrim').hidden = true;
            if (resolve) resolve(value);
        },

        async submitPin() {
            const o = this._pin;
            if (!o || !o.check || this._pinBusy) return;
            const pin = $('pinInput').value;
            if (!KB.validPin(pin)) {
                this.modalStatus('pinStatus', t('The PIN must be 4 to 8 digits.'), 'warn');
                return;
            }
            if (o.twice && $('pinAgain').value !== pin) {
                this.modalStatus('pinStatus', t('The two PINs do not match.'), 'warn');
                return;
            }
            const wait = o.limited ? KB.waitMs() : 0;
            if (wait) {
                this.modalStatus('pinStatus', t('Too many wrong PINs. Wait {seconds} s before trying again.', { seconds: Math.ceil(wait / 1000) }), 'warn');
                return;
            }
            this._pinBusy = true;
            $('pinSubmit').disabled = true;
            this.modalStatus('pinStatus', o.busy || t('Unlocking…'));
            let result;
            try {
                result = await o.check(pin);
            } catch (e) {
                result = { error: e.message || t('Something went wrong. Try again.') };
            } finally {
                this._pinBusy = false;
                $('pinSubmit').disabled = false;
            }
            if (this._pin !== o) return;
            if (result && result.error) {
                this.modalStatus('pinStatus', result.error, 'warn');
                $('pinInput').select();
                return;
            }
            this.closePin(result);
        },

        wrongPinSeconds() {
            return Math.ceil(KB.failed() / 1000);
        },

        shortNpub(pubkey) {
            const npub = NT().nip19.npubEncode(pubkey);
            return npub.slice(0, 12) + '…' + npub.slice(-6);
        },

        cloud(kind) {
            if (kind === 'apple') {
                const A = KB.apple;
                return {
                    kind,
                    api: A,
                    context: A.CONTEXT,
                    enabled: () => A.enabled,
                    signIn: () => A.signIn((signedIn) => this.appleSignInDialog(signedIn)),
                    backups: () => A.list(),
                    waiting: t('Waiting for Apple…'),
                    looking: t('Looking for a backup in your iCloud…'),
                    failed: t('Apple backup did not work. Try again.'),
                    unlockTitle: t('Unlock your Apple backup'),
                    newBody: t('There is no backup in this Apple account yet, so a new key is made on this device. Choose a PIN: the key is encrypted with it here, and only that encrypted copy goes to your iCloud.'),
                    saving: t('Saving to iCloud…'),
                    backupTitle: t('Back up to Apple'),
                    backupBody: t('Choose a PIN. Your key and post-quantum recovery code are encrypted with it on this device, and only that encrypted copy is stored in your iCloud.'),
                    replaceBody: t('Your iCloud already had a backup of this key under the same PIN. Remove the older copy and keep only the new one?'),
                    done: t('Backed up to Apple.'),
                    none: t('There are no backups in this Apple account.'),
                    removeBody: t('Delete the backup of this key from your iCloud? The key stays on this device; only the encrypted copy in iCloud is removed.'),
                    removed: t('Removed from iCloud.'),
                    warn: t('Nobody can recover this PIN, not even us. Write it down somewhere safe. Anyone who has both your Apple account and this PIN can open your key.')
                };
            }
            return {
                kind: 'google',
                api: KB,
                context: KB.CONTEXT,
                enabled: () => KB.enabled,
                signIn: () => KB.signIn(),
                backups: () => this.googleBackups(),
                waiting: t('Waiting for Google…'),
                looking: t('Looking for a backup in your Google Drive…'),
                failed: t('Google backup did not work. Try again.'),
                unlockTitle: t('Unlock your Google backup'),
                newBody: t('There is no backup in this Google account yet, so a new key is made on this device. Choose a PIN: the key is encrypted with it here, and only that encrypted copy goes to your Google Drive.'),
                saving: t('Uploading to Google Drive…'),
                backupTitle: t('Back up to Google'),
                backupBody: t('Choose a PIN. Your key and post-quantum recovery code are encrypted with it on this device, and only that encrypted copy is stored in your Google Drive.'),
                replaceBody: t('Your Google Drive already had a backup of this key under the same PIN. Remove the older copy and keep only the new one?'),
                done: t('Backed up to Google.'),
                none: t('There are no backups in this Google account.'),
                removeBody: t('Delete the backup of this key from your Google Drive? The key stays on this device; only the encrypted copy in Google Drive is removed.'),
                removed: t('Removed from Google Drive.'),
                warn: t('Nobody can recover this PIN, not even us. Write it down somewhere safe. Anyone who has both your Google account and this PIN can open your key.')
            };
        },

        showBackupNote() {
            const cloud = KB.enabled || KB.apple.enabled;
            const passkey = KB.passkey.available();
            $('gateBackupNote').hidden = !cloud && !passkey;
            $('gateBackupCloud').hidden = !cloud;
            $('gateBackupPasskey').hidden = cloud || !passkey;
            $('gateBackupGoogle').hidden = !KB.enabled;
            $('gateBackupApple').hidden = !KB.apple.enabled;
            $('gateBackupKey').hidden = !passkey;
        },

        orderBackupButtons() {
            const appleFirst = KB.appleFirst();
            const pairs = [['gateGoogleRow', 'gateAppleRow'], ['googleBackupRow', 'appleBackupRow']];
            for (const [google, apple] of pairs) {
                const g = $(google);
                const a = $(apple);
                if (!g || !a || !g.parentNode) continue;
                if (appleFirst) g.parentNode.insertBefore(a, g);
                else g.parentNode.insertBefore(a, g.nextSibling);
            }
        },

        appleSignInDialog(signedIn) {
            $('appleScrim').hidden = false;
            $('appleDialog').hidden = false;
            const cancelled = new Promise((_, reject) => {
                this._appleCancel = () => reject(Object.assign(new Error(t('Apple sign-in was closed before it finished.')), { canceled: true }));
            });
            const close = () => {
                this._appleCancel = null;
                $('appleDialog').hidden = true;
                $('appleScrim').hidden = true;
            };
            return Promise.race([signedIn, cancelled]).then((v) => { close(); return v; }, (e) => { close(); throw e; });
        },

        cancelAppleSignIn() {
            if (this._appleCancel) this._appleCancel();
        },

        async googleBackups() {
            const files = await KB.list();
            return Promise.all(files.map(async (f) => ({ id: f.id, payload: await KB.download(f.id) })));
        },

        openBackups(backups, key) {
            const found = [];
            for (const b of backups) {
                const opened = KB.open(b.payload, key);
                if (!opened) continue;
                const sk = opened.sk;
                const pubkey = NT().getPublicKey(sk);
                const same = found.find((f) => f.pubkey === pubkey);
                if (same) {
                    same.ids.push(b.id);
                    if (!same.pq && opened.pq) { same.pq = opened.pq; same.pqBad = false; }
                    KB.wipe(sk);
                } else {
                    found.push({ pubkey, sk, pq: opened.pq, pqBad: opened.pqBad, ids: [b.id] });
                }
            }
            return found;
        },

        gateGoogle() {
            return this.gateCloud('google');
        },

        async gateCloud(kind) {
            if (this._cloudBusy) return;
            this._cloudBusy = true;
            const p = this.cloud(kind);
            this.gateError('');
            try {
                this.gateBusy(p.waiting);
                const account = await p.signIn();
                this.gateBusy(p.looking);
                const backups = await p.backups();
                this.gateBusy('');
                if (backups.length) await this.restoreFromCloud(p, account, backups);
                else await this.newKeyWithCloud(p, account);
            } catch (e) {
                this.gateBusy('');
                if (!e || !e.canceled) this.gateError((e && e.message) || p.failed);
            } finally {
                p.api.signOut();
                this._cloudBusy = false;
            }
        },

        async restoreFromCloud(p, account, backups) {
            const found = await this.pinDialog({
                title: p.unlockTitle,
                body: t('Enter the PIN you chose when you backed up your key. The encrypted copy is opened here on this device, and the PIN never leaves it.'),
                confirm: t('Unlock'),
                busy: t('Unlocking…'),
                limited: true,
                check: async (pin) => {
                    const key = await KB.deriveKey(pin, account, p.context);
                    const opened = this.openBackups(backups, key);
                    KB.wipe(key);
                    if (!opened.length) return { error: t('Wrong PIN. Wait {seconds} s before trying again.', { seconds: this.wrongPinSeconds() }) };
                    KB.succeeded();
                    return opened;
                }
            });
            if (!found) return;
            try {
                let chosen = found[0];
                if (found.length > 1) {
                    const i = await this.pinPick({
                        title: t('Choose a key'),
                        body: t('This PIN opens more than one backed-up key. Pick the one to sign in with.'),
                        items: found.map((f) => this.shortNpub(f.pubkey))
                    });
                    if (i == null) return;
                    chosen = found[i];
                }
                await this.signInWithSecret(chosen.sk, chosen);
            } finally {
                found.forEach((f) => KB.wipe(f.sk));
            }
        },

        async newKeyWithCloud(p, account) {
            const sk = NT().generateSecretKey();
            const code = Identity.newRootCode();
            const done = await this.pinDialog({
                title: t('Choose a PIN for your backup'),
                body: p.newBody,
                confirm: t('Back up and continue'),
                busy: t('Encrypting…'),
                twice: true,
                warn: p.warn,
                check: async (pin) => {
                    const key = await KB.deriveKey(pin, account, p.context);
                    let payload;
                    try { payload = KB.encrypt(sk, key, code); } finally { KB.wipe(key); }
                    this.modalStatus('pinStatus', p.saving);
                    await p.api.upload(payload);
                    return true;
                }
            });
            try {
                if (done) await this.signInWithSecret(sk, { pq: code, fresh: true });
            } finally {
                KB.wipe(sk);
            }
        },

        backupToGoogle() {
            return this.backupToCloud('google');
        },

        async backupToCloud(kind) {
            const p = this.cloud(kind);
            if (!p.enabled() || !Identity.isLocal || !Identity._sk || this._cloudBusy) return;
            this._cloudBusy = true;
            const own = Identity.pubkey;
            try {
                this.modalStatus('settingsStatus', p.waiting);
                const account = await p.signIn();
                this.modalStatus('settingsStatus', '');
                const made = await this.pinDialog({
                    title: p.backupTitle,
                    body: p.backupBody,
                    confirm: t('Back up'),
                    busy: t('Encrypting…'),
                    twice: true,
                    warn: p.warn,
                    check: async (pin) => {
                        const key = await KB.deriveKey(pin, account, p.context);
                        try {
                            const payload = KB.encrypt(Identity._sk, key, Identity.rootCode());
                            this.modalStatus('pinStatus', p.saving);
                            const uploaded = await p.api.upload(payload);
                            const others = (await p.backups()).filter((b) => b.id !== uploaded.id);
                            const older = [];
                            for (const f of this.openBackups(others, key)) {
                                if (f.pubkey === own) older.push(...f.ids);
                                KB.wipe(f.sk);
                            }
                            return { older };
                        } finally {
                            KB.wipe(key);
                        }
                    }
                });
                if (!made) return;
                if (made.older.length) {
                    const replace = await this.ask({
                        title: t('Replace the older backup?'),
                        body: p.replaceBody,
                        confirm: t('Replace'),
                        cancel: t('Keep both')
                    });
                    if (replace === true) for (const id of made.older) await p.api.remove(id);
                }
                this.modalStatus('settingsStatus', p.done, 'ok');
            } catch (e) {
                if (e && e.canceled) this.modalStatus('settingsStatus', '');
                else this.modalStatus('settingsStatus', (e && e.message) || p.failed, 'warn');
            } finally {
                p.api.signOut();
                this._cloudBusy = false;
            }
        },

        removeGoogleBackups() {
            return this.removeCloudBackups('google');
        },

        async removeCloudBackups(kind) {
            const p = this.cloud(kind);
            if (!p.enabled() || !Identity.isLocal || this._cloudBusy) return;
            this._cloudBusy = true;
            const own = Identity.pubkey;
            try {
                this.modalStatus('settingsStatus', p.waiting);
                const account = await p.signIn();
                this.modalStatus('settingsStatus', p.looking);
                const backups = await p.backups();
                if (!backups.length) {
                    this.modalStatus('settingsStatus', p.none, 'ok');
                    return;
                }
                this.modalStatus('settingsStatus', '');
                const found = await this.pinDialog({
                    title: t('Remove backups'),
                    body: t('Enter the PIN of the backups to remove. Only backups of this key that open with it are deleted.'),
                    confirm: t('Find backups'),
                    busy: t('Unlocking…'),
                    limited: true,
                    check: async (pin) => {
                        const key = await KB.deriveKey(pin, account, p.context);
                        const ids = [];
                        for (const f of this.openBackups(backups, key)) {
                            if (f.pubkey === own) ids.push(...f.ids);
                            KB.wipe(f.sk);
                        }
                        KB.wipe(key);
                        if (!ids.length) return { error: t('No backup of this key opens with that PIN. Wait {seconds} s before trying again.', { seconds: this.wrongPinSeconds() }) };
                        KB.succeeded();
                        return { ids };
                    }
                });
                if (!found) return;
                const sure = await this.ask({
                    title: t('Remove backups'),
                    body: p.removeBody,
                    confirm: t('Remove'),
                    danger: true
                });
                if (sure !== true) return;
                for (const id of found.ids) await p.api.remove(id);
                this.modalStatus('settingsStatus', p.removed, 'ok');
            } catch (e) {
                if (e && e.canceled) this.modalStatus('settingsStatus', '');
                else this.modalStatus('settingsStatus', (e && e.message) || p.failed, 'warn');
            } finally {
                p.api.signOut();
                this._cloudBusy = false;
            }
        },

        async gatePasskey() {
            if (this._passkeyBusy) return;
            this._passkeyBusy = true;
            this.gateError('');
            let found = null;
            let offer = null;
            try {
                this.gateBusy(t('Waiting for your passkey…'));
                found = await KB.passkey.restore((text) => this.gateBusy(text));
                this.gateBusy('');
                if (found) {
                    await this.signInWithSecret(found.sk, found);
                } else {
                    this.gateError(t('No key backup is linked to this passkey.'));
                    offer = t('No key backup is linked to this passkey. If you are new here, you can create a key now and back it up with a new passkey.');
                }
            } catch (e) {
                this.gateBusy('');
                this.gateError(e.message || t('Passkey backup did not work. Try again.'));
                if (e && e.canceled) offer = t('No passkey was used. If you don\'t have a passkey backup yet, you can create a key now and back it up with a new passkey.');
            } finally {
                if (found) KB.wipe(found.sk);
                this._passkeyBusy = false;
            }
            if (!offer) return;
            const pick = await this.pinPick({
                title: t('Continue with a passkey'),
                body: offer,
                items: [t('Create a new key and back it up with a passkey')]
            });
            if (pick === 0) await this.newKeyWithPasskey();
        },

        async newKeyWithPasskey() {
            if (this._passkeyBusy) return;
            this._passkeyBusy = true;
            this.gateError('');
            const sk = NT().generateSecretKey();
            const code = Identity.newRootCode();
            let note;
            try {
                this.gateBusy(t('Creating your passkey…'));
                const done = await KB.passkey.backup(sk, code, (text) => this.gateBusy(text));
                note = done.via === 'prf'
                    ? t('Backed up with your passkey. The encrypted copy is on Nostr relays.')
                    : t('Backed up inside your passkey.');
            } catch (e) {
                note = t('Your new key is signed in, but it was not backed up. {reason} You can try again in Settings → Identity → Back up with a passkey.',
                    { reason: e.message || t('Passkey backup did not work.') });
            } finally {
                this.gateBusy('');
                this._passkeyBusy = false;
            }
            $('revealNote').textContent = note;
            $('revealNote').hidden = false;
            try {
                const signed = await this.signInWithSecret(sk, { pq: code, fresh: true });
                if (signed && $('reveal').hidden) this.toast(note);
            } catch (e) {
                this.gateError(e.message || t('Could not create a key.'));
            } finally {
                KB.wipe(sk);
            }
        },

        async backupWithPasskey() {
            if (!KB.passkey.available() || !Identity.isLocal || !Identity._sk || this._passkeyBusy) return;
            const sure = await this.ask({
                title: t('Back up with a passkey'),
                body: t('You\'ll be asked to create a new passkey. There is no PIN: the passkey protects your key. Your key and post-quantum recovery code are encrypted on this device, and only the encrypted copy is kept on Nostr relays, under a separate key that is not linked to your account. Some passkey providers keep it inside the passkey instead.'),
                confirm: t('Create passkey')
            });
            if (sure !== true || !Identity.isLocal || !Identity._sk || this._passkeyBusy) return;
            this._passkeyBusy = true;
            try {
                this.modalStatus('settingsStatus', t('Creating your passkey…'));
                const done = await KB.passkey.backup(Identity._sk, Identity.rootCode(), (text) => this.modalStatus('settingsStatus', text));
                this.modalStatus('settingsStatus', done.via === 'prf'
                    ? t('Backed up with your passkey. The encrypted copy is on Nostr relays.')
                    : t('Backed up inside your passkey.'), 'ok');
            } catch (e) {
                this.modalStatus('settingsStatus', e.message || t('Passkey backup did not work. Try again.'), 'warn');
            } finally {
                this._passkeyBusy = false;
            }
        },

        watchExtension() {
            let left = 60;
            const look = () => {
                $('gateExtension').hidden = !window.nostr;
                if (!window.nostr && !$('gate').hidden && left-- > 0) setTimeout(look, 300);
            };
            look();
        },

        async gateExtension() {
            if (this._extensionBusy) return;
            this._extensionBusy = true;
            this.gateError('');
            try {
                const pubkey = await Identity.extensionPubkey();
                const verdict = await this.rootForSignIn(this.signInAs(pubkey, null));
                if (!verdict) return;
                await Identity.useExtension(verdict.root, verdict.epoch);
                this.takeGateNickname();
                this.afterSignIn(verdict);
            } catch (e) {
                this.gateError((e && e.message) || t('The extension refused.'));
            } finally {
                this._extensionBusy = false;
            }
        },

        showGateRemote(show) {
            $('gateRemote').hidden = !show;
            if (show) {
                $('gateImport').hidden = true;
                $('gateBunker').focus();
            } else {
                this.cancelSigner();
            }
        },

        signerPairing(client) {
            this._pairing = client;
            const busy = !!client;
            $('gateSignerCancelRow').hidden = !busy;
            $('gateBunkerGo').disabled = busy;
            $('gateConnectGo').disabled = busy;
            if (!busy) {
                $('gateConnect').hidden = true;
                this.gateBusy('');
            }
        },

        cancelSigner() {
            const client = this._pairing;
            this.signerPairing(null);
            if (client) client.close(t('Canceled.'));
        },

        async gateBunker() {
            if (this._pairing) return;
            this.gateError('');
            let started = null;
            let client;
            try {
                this.gateBusy(t('Waiting for your signer…'));
                client = await Nip46.bunker($('gateBunker').value, {
                    started: (c) => { started = c; this.signerPairing(c); }
                });
            } catch (e) {
                if (started && this._pairing !== started) return;
                this.signerPairing(null);
                this.gateError(e.message || t('The signer did not accept the connection.'));
                return;
            }
            if (this._pairing !== client) { client.close(); return; }
            $('gateBunker').value = '';
            await this.gateRemoteSignIn(client);
        },

        async gateNostrConnect() {
            if (this._pairing) return;
            this.gateError('');
            let client;
            try {
                client = Nip46.offer({ relays: $('gateSignerRelay').value.split(/[\s,]+/).filter(Boolean) });
            } catch (e) {
                this.gateError(e.message);
                return;
            }
            this.signerPairing(client);
            const link = client.connectUri;
            $('gateConnectLink').value = link;
            try { QR.draw($('gateConnectQr'), link, { width: 240 }); } catch (_) { }
            $('gateConnect').hidden = false;
            this.gateBusy(t('Waiting for your signer…'));
            try {
                await client.waitForSigner();
            } catch (e) {
                if (this._pairing !== client) return;
                this.signerPairing(null);
                client.close();
                this.gateError(e.message || t('No signer answered in time. Try again.'));
                return;
            }
            if (this._pairing !== client) { client.close(); return; }
            await this.gateRemoteSignIn(client);
        },

        async gateRemoteSignIn(client) {
            this.signerPairing(null);
            try {
                const verdict = await this.rootForSignIn(this.signInAs(client.pubkey, null, client));
                if (!verdict) { client.close(); return; }
                Identity.useRemote(client, verdict.root, verdict.epoch);
                $('gateRemote').hidden = true;
                this.takeGateNickname();
                this.afterSignIn(verdict);
            } catch (e) {
                client.close();
                this.gateError(e.message || t('The signer did not accept the connection.'));
            }
        },

        watchSigner() {
            const show = () => {
                const auth = this._signerAuth || null;
                $('signerAuth').hidden = !auth;
                $('signerWait').hidden = !Nip46.waiting && !auth;
            };
            Nip46.onWaiting((waiting) => {
                if (!waiting) this._signerAuth = null;
                show();
            });
            Nip46.onAuthUrl((url) => {
                this._signerAuth = /^https:\/\//i.test(url) ? url : null;
                show();
            });
        },

        openSignerAuth() {
            const url = this._signerAuth;
            if (!url) return;
            let parsed = null;
            try { parsed = new URL(url); } catch (_) { parsed = null; }
            if (!parsed || parsed.protocol !== 'https:') return;
            window.open(parsed.href, '_blank', 'noopener,noreferrer');
        },

        async disconnectSigner() {
            if (!Identity.isRemote) return;
            const ok = await this.ask({
                title: t('Disconnect signer'),
                body: [t('Disconnect your signer and wipe this device? Your conversations and settings here are removed from this device only. Your synced copy stays on the server, and signing back in with the same signer brings it back.'), window.NymbotWallet.leaveLine()].filter(Boolean).join('\n\n'),
                confirm: t('Disconnect'),
                danger: true
            });
            if (ok !== true) return;
            Identity.disconnect();
            await Promise.race([
                Promise.all([
                    window.NymbotDocs ? window.NymbotDocs.wipe().catch(() => { }) : null,
                    this.clearCaches(),
                    this.dropDatabases()
                ]),
                new Promise((done) => setTimeout(done, 3000))
            ]);
            Store.wipe();
            Identity.forget();
            location.reload();
        },

        /// Re-asked on each signed-in launch until the worker answers; a rootless device leaves others reading "no root".
        async settleRoot() {
            if (!Identity.pubkey) return;
            let stored;
            try {
                stored = await Sync.rootRecord(this.signInAs(Identity.pubkey, Identity._sk, Identity.remote));
            } catch (_) { return; }
            if (!stored) return;
            const fingerprint = Identity.rootFingerprint();
            if (!stored.present) {
                if (fingerprint) { await Sync.publishRootRecord(); return; }
                let announced = null;
                try { announced = await PQ.resolve(Identity.pubkey); } catch (_) { announced = null; }
                if (announced && announced.pk) {
                    Identity.rootLocked = true;
                    return;
                }
                // The account has no root, so mint it now.
                const shown = Identity.mintRoot();
                if (!shown) return;
                await Sync.publishRootRecord();
                this.renderIdentity();
                this.toast(t('Your post-quantum recovery code is ready. Open Identity to save it — nobody can reissue it.'));
                return;
            }
            // An unreadable row still proves a root exists; only a matching fingerprint proves we hold it.
            if (fingerprint && (!stored.record || stored.record.fp === fingerprint)) return;
            Identity.rootLocked = true;
        },

        /// Stands in for the identity while the gate asks what the account already holds.
        signInAs(pubkey, sk, remote) {
            const T = NT();
            return {
                pubkey,
                sign: (event) => sk
                    ? T.finalizeEvent(Object.assign({}, event, { pubkey }), sk)
                    : remote
                        ? remote.sign(Object.assign({}, event, { pubkey }))
                        : window.nostr.signEvent(Object.assign({}, event, { pubkey })),
                open: (blob) => sk
                    ? T.nip44.decrypt(blob, T.nip44.getConversationKey(sk, pubkey))
                    : remote
                        ? remote.nip44Decrypt(pubkey, blob)
                        : window.nostr.nip44.decrypt(pubkey, blob)
            };
        },

        /// D1's root row decides, relays second; returns null, or a `link`, `locked` or `mint` verdict.
        async rootForSignIn(account, carried) {
            this.gateError('');
            this.gateBusy(t('Checking whether this key already has a post-quantum root…'));
            let stored = null;
            let announced = null;
            try {
                stored = await Sync.rootRecord(account);
            } catch (_) {
                stored = null;
            }
            try {
                Relays.connect();
                announced = await PQ.resolve(account.pubkey);
            } catch (_) {
                announced = null;
            } finally {
                this.gateBusy('');
            }
            const record = (stored && stored.record) || null;
            const rowPresent = !!(stored && stored.present);
            const advertised = (announced && announced.pk) || null;
            if (!rowPresent && !advertised) {
                const own = carried ? window.NymCrypto.pqRootDecode(carried) : null;
                // Neither D1 nor the relays know a root: a never-used key.
                if (stored) return { status: 'mint', root: null, adopt: own };
                if (own) return { status: 'unknown', root: own, epoch: 0 };
                // Neither source answered: sign in without minting, since a second root strands everything sealed to the first.
                return { status: 'unknown', root: null };
            }

            let note = '';
            if (carried) {
                const checked = this.checkRootCode(carried, record, advertised);
                if (!checked.error) return { status: 'link', root: checked.root, epoch: checked.epoch, rowPresent };
                note = t('The post-quantum recovery code in the backup does not match this account, so it was skipped.');
            }
            const body = t('Your settings and conversations are sealed to it, and so are your replies. Paste the recovery code from the device that made it — Identity → Post-quantum recovery code, in Nymbot or Nymchat.\n\nWithout it this device can still chat, but it cannot open anything the other one saved.');
            const code = await this.ask({
                title: t('This key already has a post-quantum root'),
                body: note ? note + '\n\n' + body : body,
                prompt: true,
                label: t('Recovery code'),
                placeholder: 'nympq1…',
                confirm: t('Link this device'),
                cancel: t('Carry on without it')
            });
            const typed = code == null ? '' : String(code).trim();
            // Either way of saying "not now": sign in, do not mint, paste the code in Identity later.
            if (!typed) return { status: 'locked', root: null, rowPresent, note };
            const checked = this.checkRootCode(typed, record, advertised);
            if (checked.error) {
                this.gateError(checked.error);
                return null;
            }
            return { status: 'link', root: checked.root, epoch: checked.epoch, rowPresent, note };
        },

        checkRootCode(code, record, advertised) {
            if (!Identity.kemForCode(code, 0)) {
                return { error: t('That is not a recovery code. It starts with nympq1.') };
            }
            const bytes = window.NymCrypto.pqRootDecode(code);
            // The record states the account's root exactly, epoch-free.
            if (record && record.fp
                && window.NymCrypto.pqRootFingerprint(bytes) !== record.fp) {
                return { error: t('That code does not match the root this account recorded. Check you copied it from the right account.') };
            }
            let epoch = 0;
            if (advertised) {
                const matched = this.epochMatching(code, advertised);
                if (matched == null && !(record && record.fp)) {
                    return { error: t('That code does not match the key this account advertises. Check you copied it from the right account.') };
                }
                if (matched != null) epoch = matched;
            }
            return { root: bytes, epoch };
        },

        /// The epoch of `code` whose key the account advertises, or null.
        epochMatching(code, announced) {
            for (let epoch = 0; epoch <= PQ_EPOCH_SCAN; epoch++) {
                const derived = Identity.kemForCode(code, epoch);
                if (derived && this.sameKem(derived, announced)) return epoch;
            }
            return null;
        },

        sameKem(a, b) {
            if (!a || !b || a.length !== b.length) return false;
            for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
            return true;
        },

        gateBusy(text) {
            const node = $('gateBusy');
            if (!node) return;
            node.textContent = text || '';
            node.hidden = !text;
        },

        /// A key with no root gets one now, with the same reveal as a new key.
        afterSignIn(verdict, note) {
            this._tourDue = true;
            const status = (verdict && verdict.status) || 'mint';
            const say = (text) => this.toast([note, text].filter(Boolean).join(' '));
            if (status === 'link' && Identity.kemPk) {
                // Record the row so the next device asks for the code instead of minting a rival root.
                if (!verdict.rowPresent) Sync.publishRootRecord().catch(() => { });
                this.enter();
                if (note) say('');
                return;
            }
            if (status === 'unknown') {
                // Not locked: nobody could be asked, and `settleRoot` picks it up.
                Identity.rootLocked = false;
                this.enter();
                say(t('Could not check whether this key already has a post-quantum root. It will be settled the next time this device reaches the network.'));
                return;
            }
            if (status === 'mint') {
                const shown = Identity.mintRoot(verdict && verdict.adopt);
                if (!shown) { this.enter(); return; }
                Sync.publishRootRecord().catch(() => { });
                if (note) say('');
                $('revealNsec').value = Identity._sk ? NT().nip19.nsecEncode(Identity._sk) : '';
                $('revealNsecRow').hidden = !Identity._sk;
                $('revealRoot').value = shown;
                $('gate').hidden = true;
                $('reveal').hidden = false;
                return;
            }
            this.enter();
            say(t('Linked without the post-quantum code. Open Identity to paste it when you have it.'));
        },

        copy(id) {
            const field = $(id);
            if (!field) return;
            this.writeClipboard(field.value).catch(() => { });
        }
    };

    window.NymbotUI = UI;
    UI.start();
})();
