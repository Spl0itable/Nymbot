(function () {
    'use strict';

    const P = window.NymbotConfig.storagePrefix;
    const MSG_CAP = 800;
    // A memory is one standing fact: short, and capped in number so the list stays readable.
    const MEMORY_TEXT_CAP = 400;
    const MEMORY_MAX = 200;

    const SPILL = /^(?:msgs|tx|artifacts)_/;
    const SPILL_DB = P + 'spill';
    const spilled = new Map();
    let spillDb = null;
    let spillReady = null;

    function spillOpen() {
        if (spillDb) return spillDb;
        spillDb = new Promise((resolve) => {
            try {
                if (!window.indexedDB) { resolve(null); return; }
                const req = indexedDB.open(SPILL_DB, 1);
                req.onupgradeneeded = () => { try { req.result.createObjectStore('kv'); } catch (_) { } };
                req.onsuccess = () => {
                    const db = req.result;
                    db.onversionchange = () => { spillDb = null; db.close(); };
                    resolve(db);
                };
                req.onerror = () => resolve(null);
                req.onblocked = () => resolve(null);
            } catch (_) { resolve(null); }
        });
        return spillDb;
    }

    function spillDrop() {
        const held = spillDb;
        spillDb = null;
        spilled.clear();
        if (!held) return;
        held.then((db) => {
            if (!db) return;
            db.close();
            indexedDB.deleteDatabase(SPILL_DB);
        }).catch(() => { });
    }

    function spillSave(full, text) {
        spillOpen().then((db) => {
            if (!db) return;
            try {
                const store = db.transaction('kv', 'readwrite').objectStore('kv');
                if (text == null) store.delete(full); else store.put(text, full);
            } catch (_) { }
        });
    }

    function spillLoad() {
        if (spillReady) return spillReady;
        spillReady = spillOpen().then((db) => new Promise((resolve) => {
            if (!db) { resolve(); return; }
            try {
                const req = db.transaction('kv', 'readonly').objectStore('kv').openCursor();
                req.onsuccess = () => {
                    const c = req.result;
                    if (!c) { resolve(); return; }
                    if (typeof c.key === 'string' && typeof c.value === 'string' && !spilled.has(c.key)) {
                        let held = null;
                        try { held = localStorage.getItem(c.key); } catch (_) { held = null; }
                        if (held == null) {
                            spilled.set(c.key, c.value);
                            bump(c.key);
                        }
                        else spillSave(c.key, null);
                    }
                    c.continue();
                };
                req.onerror = () => resolve();
            } catch (_) { resolve(); }
        })).catch(() => { });
        return spillReady;
    }

    const revs = new Map();
    let epoch = 0;
    const lowered = new Map();

    function bump(full) {
        revs.set(full, (revs.get(full) || 0) + 1);
    }

    if (typeof window.addEventListener === 'function') {
        window.addEventListener('storage', (e) => {
            if (e.key == null) epoch++;
            else bump(e.key);
        });
    }

    function getRaw(full) {
        if (spilled.has(full)) return spilled.get(full);
        try { return localStorage.getItem(full); } catch (_) { return null; }
    }

    function spill(full, text) {
        bump(full);
        spilled.set(full, text);
        spillSave(full, text);
        try { localStorage.removeItem(full); } catch (_) { }
    }

    function makeRoom(need) {
        const found = [];
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (!k || k.indexOf(P) !== 0 || !SPILL.test(k.slice(P.length))) continue;
                const v = localStorage.getItem(k);
                if (v != null) found.push([k, v]);
            }
        } catch (_) { return false; }
        if (!found.length) return false;
        found.sort((a, b) => b[1].length - a[1].length);
        let freed = 0;
        for (const [k, v] of found) {
            spill(k, v);
            freed += v.length;
            if (freed >= need * 2 + 262144) break;
        }
        return true;
    }

    function putRaw(full, text, spillable) {
        bump(full);
        try { localStorage.setItem(full, text); return true; } catch (_) { }
        if (spillable) { spill(full, text); return true; }
        for (let i = 0; i < 6; i++) {
            if (!makeRoom(text.length)) return false;
            try { localStorage.setItem(full, text); return true; } catch (_) { }
        }
        return false;
    }

    function load(key, fallback) {
        const V = window.NymbotVault;
        if (V && V.covers(key)) return V.read(key, fallback);
        try {
            const raw = getRaw(P + key);
            return raw == null ? fallback : JSON.parse(raw);
        } catch (_) { return fallback; }
    }

    function scrub(key, value) {
        if (key !== 'settings' || !value || typeof value !== 'object' || !('git' in value)) return value;
        const copy = Object.assign({}, value);
        delete copy.git;
        return copy;
    }

    function read(key, fallback) {
        if (key === 'settings') migrateGit();
        return scrub(key, load(key, fallback));
    }

    function migrateGit() {
        const held = load('settings', null);
        if (!held || typeof held !== 'object' || !('git' in held)) return;
        const legacy = held.git;
        const done = load('gitMigrated', false) === true || Array.isArray(load('repos', null));
        if (!done && legacy && legacy.repo && legacy.token) {
            if (!write('repos', [Object.assign({ id: uid(), enabled: true }, legacy)])) return;
        }
        write('gitMigrated', true);
        write('settings', scrub('settings', held));
    }

    let carryMoved = false;

    function moveCarryDefault() {
        if (carryMoved) return;
        const raw = load('settings', null);
        if (!raw || typeof raw !== 'object') return;
        if (raw.autoContinueDefault === -1) {
            carryMoved = true;
            return;
        }
        if ('git' in raw) return;
        const held = read('settings', null);
        if (!held || typeof held !== 'object') return;
        const patch = { autoContinueDefault: -1 };
        const keys = ['autoContinueDefault'];
        if (held.autoContinue == null || Number(held.autoContinue) === 25) {
            patch.autoContinue = -1;
            keys.push('autoContinue');
        }
        if (write('settings', Object.assign({}, held, patch))) {
            carryMoved = true;
            markSettings(keys);
        }
    }

    const QUIET = /^(?:draft_|thread_|sync_|free_|view_|chan:|runs_inflight$|runs_here$|repo_jobs$|repo_sizes$|repo_notice$|ecash$)/;
    const watchers = [];

    // Applying server data is not a local change; without this the sync fed itself.
    let muted = 0;
    let aside = 0;
    const CHAT_KEY = /^(?:msgs|tx|artifacts)_(.+)$/;

    let flags = null;
    function flagged() {
        const V = window.NymbotVault;
        const text = V && V.covers('conversations') ? V.text('conversations') : getRaw(P + 'conversations');
        if (flags && flags.text === text) return flags;
        const anon = new Set();
        const ghost = new Set();
        let list = null;
        try { list = text ? JSON.parse(text) : []; } catch (_) { list = []; }
        for (const c of Array.isArray(list) ? list : []) {
            if (!c || !c.id) continue;
            if (c.anon) anon.add(c.id);
            if (c.ephemeral) ghost.add(c.id);
        }
        flags = { text, anon, ghost };
        return flags;
    }

    function anonChat(id) {
        return flagged().anon.has(id);
    }

    function keptAside(key) {
        if (aside) return true;
        const m = CHAT_KEY.exec(key);
        return !!(m && anonChat(m[1]));
    }

    function anonOnly(before, after) {
        const held = new Map();
        for (const c of Array.isArray(before) ? before : []) if (c && c.id) held.set(c.id, c);
        let changed = false;
        for (const c of after) {
            if (!c || !c.id) return false;
            const was = held.get(c.id);
            held.delete(c.id);
            if (was && JSON.stringify(was) === JSON.stringify(c)) continue;
            if (!c.anon) return false;
            changed = true;
        }
        for (const c of held.values()) {
            if (!c.anon) return false;
            changed = true;
        }
        return changed;
    }

    function announce(key) {
        if (muted || QUIET.test(key)) return;
        const anon = keptAside(key);
        for (const fn of watchers) {
            try { fn(key, anon); } catch (_) { }
        }
    }

    function write(key, value) {
        value = scrub(key, value);
        if (key === 'settings' && !(value && value.autoContinueDefault === -1)) carryMoved = false;
        const V = window.NymbotVault;
        if (V && V.covers(key)) {
            let done;
            try { done = V.write(key, JSON.stringify(value)); } catch (_) { return false; }
            if (done === true) announce(key);
            return !!done;
        }
        try {
            const next = JSON.stringify(value);
            if (spilled.has(P + key)) {
                if (spilled.get(P + key) === next) return true;
                spill(P + key, next);
                announce(key);
                return true;
            }
            if (localStorage.getItem(P + key) === next) return true;
            if (!putRaw(P + key, next, SPILL.test(key))) return false;
            announce(key);
            return true;
        } catch (_) { return false; }
    }

    function markSettings(keys) {
        if (!keys.length) return;
        const held = load('sync_settings_dirty', []);
        const dirty = new Set(Array.isArray(held) ? held : []);
        for (const k of keys) dirty.add(k);
        write('sync_settings_dirty', [...dirty]);
    }

    function drop(key) {
        bump(P + key);
        if (window.NymbotVault) window.NymbotVault.drop(key);
        if (spilled.has(P + key)) {
            spilled.delete(P + key);
            spillSave(P + key, null);
        }
        try { localStorage.removeItem(P + key); } catch (_) { }
        announce(key);
    }

    function anonKeys() {
        const held = load('anonChats', null);
        return held && typeof held === 'object' && !Array.isArray(held) ? held : {};
    }

    function putConversations(list) {
        const V = window.NymbotVault;
        if (V && V.locked()) return write('conversations', list);
        const keys = {};
        for (const c of list) if (c && c.id && typeof c.anonPk === 'string') keys[c.id] = c.anonPk;
        const held = load('anonChats', null);
        if (JSON.stringify(keys) !== JSON.stringify(held || {})) {
            aside++;
            try {
                if (Object.keys(keys).length) {
                    if (!write('anonChats', keys)) return false;
                } else if (held != null) drop('anonChats');
            } finally { aside--; }
        }
        return write('conversations', list.map((c) => {
            if (!c || typeof c.anonPk !== 'string') return c;
            const copy = Object.assign({}, c);
            delete copy.anonPk;
            return copy;
        }));
    }

    function uid() {
        const b = crypto.getRandomValues(new Uint8Array(8));
        return Array.from(b).map(x => x.toString(16).padStart(2, '0')).join('');
    }

    function nextId(id, taken) {
        const half = (text, seed) => {
            let h = seed;
            for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
            return h.toString(16).padStart(8, '0');
        };
        for (let n = 1; ; n++) {
            const made = half(`${id}~${n}`, 0x811c9dc5) + half(`${n}~${id}`, 0x811c9dc5);
            if (!taken[made]) return made;
        }
    }

    const SETUP = ['anon', 'anonPk', 'ephemeral', 'folderId', 'tags', 'repoIds', 'connectorIds', 'personaId', 'workspaceId', 'botId',
        'systemPrompt', 'proModel', 'mediaModel', 'modelPin', 'effort', 'contextSize', 'capSats', 'askAboveSats', 'serverRuns',
        'archive', 'team', 'policy', 'skillId'];

    const CHAT_MAX = 500;

    const DEFAULT_SETTINGS = {
        tier: 'standard',
        tutorialSeen: false,
        proModel: null,
        mediaModel: null,
        anon: false,
        anonAutoTop: true,
        anonAutoTopFloor: 10,
        anonAutoTopAmount: 25,
        anonAutoTopTier: 'both',
        autoDeleteDays: 0,
        // Only the passive noticing; explicit saves work either way.
        memoryCapture: true,
        // Spend limit for continuing a repo task past its tool-call cap: 0 is never, -1 is the whole balance.
        autoContinue: -1,
        autoContinueDefault: -1,
        showProgress: true,
        notices: true,
        // Sealed to your own key and readable from every device you sign in on.
        sync: true,
        theme: 'system',
        density: 'comfortable',
        fontScale: 1,
        bubbles: true,
        avatars: true,
        timestamps: true,
        typewriter: true,
        typewriterSpeed: 'normal',
        sendOnEnter: true,
        soundOnReply: false,
        hapticOnReply: true,
        autoSpeak: false,
        replyNotify: true,
        notify: { done: true, failed: true, waiting: true, paused: true, schedule: true, pr: true, minSeconds: 0 },
        prWatch: true,
        prFix: 'ask',
        prFixCap: 20,
        voiceUri: null,
        speechRate: 1,
        showReasoningByDefault: false,
        codeWrap: false,
        lineNumbers: false,
        reduceMotion: false,
        monospaceReplies: false,
        webSearch: false,
        showTokenEstimate: true,
        confirmSend: false,
        enterToSendOnMobile: false,
        sidebarGrouping: 'date',
        defaultPersona: null,
        defaultRepos: []
    };

    const APPEARANCE = ['theme', 'density', 'fontScale', 'sidebarGrouping', 'bubbles', 'avatars', 'timestamps', 'typewriter',
        'typewriterSpeed', 'showReasoningByDefault', 'monospaceReplies', 'lineNumbers', 'codeWrap', 'reduceMotion'];

    const DEFAULT_PERSONAS = [
        {
            id: 'builtin-engineer',
            builtin: true,
            icon: 'tools',
            name: 'Staff engineer',
            instructions: 'You are a meticulous staff software engineer. Prefer precise, working code over prose. Name the files and lines you mean. Call out edge cases, failure modes and the cheapest correct fix. Never invent APIs — say when you are unsure.'
        },
        {
            id: 'builtin-reviewer',
            builtin: true,
            icon: 'search',
            name: 'Code reviewer',
            instructions: 'Review the code as a demanding reviewer would. Report only real defects and concrete simplifications, most severe first, each with the failing scenario that proves it. No praise, no summary of what the code does.'
        },
        {
            id: 'builtin-writer',
            builtin: true,
            icon: 'pen',
            name: 'Editor',
            instructions: 'You are a ruthless editor. Cut every sentence that carries no information. Prefer plain words, active voice and concrete nouns. Preserve the author\'s meaning and voice exactly.'
        },
        {
            id: 'builtin-socratic',
            builtin: true,
            icon: 'graduation',
            name: 'Tutor',
            instructions: 'Teach by building the idea up from what the reader already knows. Give one worked example before any abstraction, check understanding with a single pointed question, and never dump a wall of definitions.'
        },
        {
            id: 'builtin-analyst',
            builtin: true,
            icon: 'chart',
            name: 'Analyst',
            instructions: 'Answer with structure: the claim, the evidence, the uncertainty. Quantify wherever a number exists. State explicitly which parts are estimates and what would change your mind.'
        },
        {
            id: 'builtin-terse',
            builtin: true,
            icon: 'terse',
            name: 'Terse',
            instructions: 'Answer in as few words as the question allows. No preamble, no restating the question, no closing offer of further help.'
        }
    ];

    const DEFAULT_PROMPTS = [
        { id: 'p-explain', title: 'Explain this code', body: 'Explain what this code does, then name the three things most likely to break it:\n\n```\n{{code}}\n```' },
        { id: 'p-review', title: 'Review a diff', body: 'Review this diff for correctness bugs and simplifications. Most severe first, each with a concrete failing case.\n\n```diff\n{{diff}}\n```' },
        { id: 'p-tests', title: 'Write tests', body: 'Write thorough tests for the following, covering the boundary and failure cases as well as the happy path:\n\n```\n{{code}}\n```' },
        { id: 'p-refactor', title: 'Refactor', body: 'Refactor this for clarity without changing behavior. Show the diff and say what each change buys.\n\n```\n{{code}}\n```' },
        { id: 'p-commit', title: 'Commit message', body: 'Write a commit message for this diff: a subject under 60 characters in the imperative, then a body explaining why rather than what.\n\n```diff\n{{diff}}\n```' },
        { id: 'p-summarise', title: 'Summarize', body: 'Summarize the following in {{count}} bullet points, keeping every number and name intact:\n\n{{text}}' },
        { id: 'p-translate', title: 'Translate', body: 'Translate the following into {{language}}, preserving tone and formatting:\n\n{{text}}' },
        { id: 'p-brainstorm', title: 'Brainstorm', body: 'Give me {{count}} genuinely different approaches to {{goal}}. For each: the idea in one line, why it might win, and what would sink it.' }
    ];

    function mergeById(held, incoming) {
        const out = Array.isArray(held) ? held.slice() : [];
        const keyOf = (item) => (item && typeof item === 'object' && item.id != null)
            ? 'id:' + String(item.id) : 'raw:' + JSON.stringify(item);
        const at = new Map(out.map((item, i) => [keyOf(item), i]));
        for (const item of incoming) {
            const key = keyOf(item);
            if (at.has(key)) {
                out[at.get(key)] = item;
            } else {
                at.set(key, out.length);
                out.push(item);
            }
        }
        return out;
    }

    const Store = {
        uid,
        read,
        write,
        drop,

        ready() { return spillLoad(); },

        putRaw(full, text) { return putRaw(full, text, false); },
        rev(key) { return epoch + ':' + (revs.get(P + key) || 0); },

        spilledKeys() { return Array.from(spilled.keys()); },

        /// Runs `fn` without waking the watchers; nestable, never swallows.
        quiet(fn) {
            muted++;
            try { return fn(); } finally { muted--; }
        },

        aside(fn) {
            aside++;
            try { return fn(); } finally { aside--; }
        },

        watch(fn) {
            watchers.push(fn);
            return () => {
                const at = watchers.indexOf(fn);
                if (at !== -1) watchers.splice(at, 1);
            };
        },

        DEFAULT_SETTINGS,
        DEFAULT_PERSONAS,

        identity() { return read('identity', null); },
        setIdentity(id) { return write('identity', id); },
        clearIdentity() { drop('identity'); },
        signer() { return read('signer', null); },
        setSigner(session) { return write('signer', session); },
        clearSigner() { drop('signer'); },

        settings() {
            moveCarryDefault();
            return Object.assign({}, DEFAULT_SETTINGS, read('settings', {}));
        },
        setSettings(patch) {
            const before = this.settings();
            const next = Object.assign({}, before, patch);
            markSettings(Object.keys(patch || {}).filter(k => JSON.stringify(before[k]) !== JSON.stringify(next[k])));
            write('settings', next);
            return next;
        },
        resetAppearance() {
            return this.setSettings(Object.fromEntries(APPEARANCE.map(k => [k, DEFAULT_SETTINGS[k]])));
        },

        repos() {
            migrateGit();
            const list = read('repos', null);
            return Array.isArray(list) ? list : [];
        },

        saveRepos(list) {
            write('repos', list.slice(0, 500));
            return list;
        },

        repo(id) { return this.repos().find(r => r.id === id) || null; },

        addRepo(cfg) {
            const list = this.repos();
            const entry = Object.assign({ id: uid(), enabled: true, addedAt: Date.now() }, cfg, { updatedAt: Date.now() });
            const at = list.findIndex(r =>
                r.repo === entry.repo && (r.host || '') === (entry.host || '') && r.provider === entry.provider);
            const before = at === -1 ? '' : (list[at].token || '');
            if ('token' in entry && (entry.token || '') !== before) entry.tokenAt = Date.now();
            if (at === -1) list.push(entry);
            else { entry.id = list[at].id; list[at] = Object.assign(list[at], entry); }
            this.saveRepos(list);
            return entry;
        },

        updateRepo(id, patch) {
            const list = this.repos();
            const i = list.findIndex(r => r.id === id);
            if (i === -1) return null;
            const stamped = patch && 'token' in patch && (patch.token || '') !== (list[i].token || '')
                ? Object.assign({}, patch, { tokenAt: Date.now() }) : patch;
            list[i] = Object.assign(list[i], stamped, { updatedAt: Date.now() });
            if (!list[i].token) delete list[i].token;
            this.saveRepos(list);
            return list[i];
        },

        deleteRepo(id) {
            this.bury(id);
            this.saveRepos(this.repos().filter(r => r.id !== id));
            for (const conv of this.conversations()) {
                if (Array.isArray(conv.repoIds) && conv.repoIds.includes(id)) {
                    this.updateConversation(conv.id, { repoIds: conv.repoIds.filter(x => x !== id) });
                }
            }
        },

        personas() {
            const custom = read('personas', []);
            return DEFAULT_PERSONAS.concat(Array.isArray(custom) ? custom : []);
        },

        customPersonas() {
            const custom = read('personas', []);
            return Array.isArray(custom) ? custom : [];
        },

        persona(id) { return this.personas().find(p => p.id === id) || null; },

        savePersona(persona) {
            const list = this.customPersonas();
            const entry = Object.assign({ id: persona.id || uid() }, persona, { builtin: false });
            // Entries from before the icon set carried an emoji.
            if (!entry.icon || !/^[a-z]+$/.test(entry.icon)) entry.icon = 'robot';
            delete entry.emoji;
            entry.updatedAt = Date.now();
            const i = list.findIndex(p => p.id === entry.id);
            if (i === -1) list.push(entry); else list[i] = entry;
            write('personas', list.slice(0, 500));
            return entry;
        },

        deletePersona(id) {
            this.bury(id);
            write('personas', this.customPersonas().filter(p => p.id !== id));
            for (const conv of this.conversations()) {
                if (conv.personaId === id) this.updateConversation(conv.id, { personaId: null });
            }
        },

        prompts() {
            const stored = read('prompts', null);
            if (Array.isArray(stored)) return stored;
            write('prompts', DEFAULT_PROMPTS);
            return DEFAULT_PROMPTS.slice();
        },

        savePrompt(prompt) {
            const list = this.prompts();
            const entry = Object.assign({ id: prompt.id || uid() }, prompt, { updatedAt: Date.now() });
            const i = list.findIndex(p => p.id === entry.id);
            if (i === -1) list.unshift(entry); else list[i] = entry;
            write('prompts', list.slice(0, 500));
            return entry;
        },

        deletePrompt(id) {
            this.bury(id);
            write('prompts', this.prompts().filter(p => p.id !== id));
        },

        folders() {
            const list = read('folders', []);
            return Array.isArray(list) ? list : [];
        },

        saveFolder(folder) {
            const list = this.folders();
            const entry = Object.assign({ id: folder.id || uid() }, folder, { updatedAt: Date.now() });
            const i = list.findIndex(f => f.id === entry.id);
            if (i === -1) list.push(entry); else list[i] = entry;
            write('folders', list.slice(0, 500));
            return entry;
        },

        deleteFolder(id) {
            this.bury(id);
            write('folders', this.folders().filter(f => f.id !== id));
            for (const conv of this.conversations()) {
                if (conv.folderId === id) this.updateConversation(conv.id, { folderId: null });
            }
        },

        schedules() {
            const list = read('schedules', []);
            return Array.isArray(list) ? list : [];
        },

        schedule(id) { return this.schedules().find(s => s.id === id) || null; },

        saveSchedule(entry) {
            const list = this.schedules();
            const next = Object.assign({
                id: uid(), title: '', prompt: '', repeat: 'once',
                convId: null, nextAt: Date.now(), lastRunAt: 0, lastError: '',
                enabled: true, runs: 0, createdAt: Date.now()
            }, entry);
            if (!next.id) next.id = uid();
            next.updatedAt = Date.now();
            const i = list.findIndex(s => s.id === next.id);
            if (i === -1) list.push(next); else list[i] = next;
            write('schedules', list.slice(0, 200));
            return next;
        },

        deleteSchedule(id) {
            this.bury(id);
            write('schedules', this.schedules().filter(s => s.id !== id));
        },

        /// Separate entries so each can be corrected; only those relevant to a question ever leave the device.
        memories() {
            const list = read('memories', []);
            return Array.isArray(list) ? list : [];
        },

        memory(id) { return this.memories().find(m => m.id === id) || null; },

        saveMemory(memory) {
            const list = this.memories();
            const entry = Object.assign({
                id: uid(), text: '', topic: '', scope: null,
                source: 'you', convId: null, createdAt: Date.now()
            }, memory);
            if (!entry.id) entry.id = uid();
            entry.text = String(entry.text || '').trim().slice(0, MEMORY_TEXT_CAP);
            entry.topic = String(entry.topic || '').trim().slice(0, 60);
            entry.updatedAt = Date.now();
            if (!entry.text) return null;
            const same = list.findIndex(m => m.id !== entry.id
                && m.scope === entry.scope
                && m.text.toLowerCase() === entry.text.toLowerCase());
            if (same !== -1) list.splice(same, 1);
            const at = list.findIndex(m => m.id === entry.id);
            if (at === -1) list.unshift(entry); else list[at] = entry;
            write('memories', list.slice(0, MEMORY_MAX));
            return entry;
        },

        deleteMemory(id) {
            this.bury(id);
            write('memories', this.memories().filter(m => m.id !== id));
        },

        clearMemories(scope) {
            const all = this.memories();
            const kept = scope === undefined ? [] : all.filter(m => m.scope !== scope);
            for (const m of all) {
                if (m && m.id && !kept.includes(m)) this.bury(m.id);
            }
            write('memories', kept);
        },

        workspaces() {
            const list = read('workspaces', []);
            return Array.isArray(list) ? list : [];
        },

        workspace(id) { return this.workspaces().find(w => w.id === id) || null; },

        saveWorkspace(workspace) {
            const list = this.workspaces();
            const entry = Object.assign({
                id: uid(), name: '', instructions: '', files: [],
                repoIds: [], personaId: null, createdAt: Date.now()
            }, workspace);
            if (!entry.id) entry.id = uid();
            entry.updatedAt = Date.now();
            entry.files = (entry.files || []).slice(0, 40);
            entry.repoIds = (entry.repoIds || []).slice(0, 40);
            const i = list.findIndex(w => w.id === entry.id);
            if (i === -1) list.push(entry); else list[i] = entry;
            write('workspaces', list.slice(0, 200));
            return entry;
        },

        deleteWorkspace(id) {
            this.bury(id);
            write('workspaces', this.workspaces().filter(w => w.id !== id));
            for (const conv of this.conversations()) {
                if (conv.workspaceId === id) {
                    this.updateConversation(conv.id, { workspaceId: null, silent: true });
                }
            }
        },

        conversations() {
            const list = read('conversations', []);
            if (!Array.isArray(list)) return [];
            const keys = anonKeys();
            return list.map(c => (c && c.id && typeof c.anonPk !== 'string' && typeof keys[c.id] === 'string' ? Object.assign({}, c, { anonPk: keys[c.id] }) : c));
        },

        fitConversations(list) {
            if (list.length <= CHAT_MAX) return list;
            const over = list.length - CHAT_MAX;
            const empty = (c) => !c.title && !c.pinned && !c.support && !read('msgs_' + c.id, null);
            const order = list.map((c, i) => ({ c, i }))
                .filter(x => x.c && x.c.id && !x.c.pinned && !x.c.support)
                .sort((a, b) => (empty(b.c) - empty(a.c)) || ((a.c.updatedAt || 0) - (b.c.updatedAt || 0)) || (b.i - a.i));
            const gone = new Set(order.slice(0, over).map(x => x.c.id));
            if (!gone.size) return list.slice(0, CHAT_MAX);
            for (const id of gone) {
                drop('msgs_' + id);
                drop('thread_' + id);
                drop('draft_' + id);
                drop('artifacts_' + id);
                drop('tx_' + id);
            }
            try {
                window.dispatchEvent(new CustomEvent('nymbot:chats-trimmed', { detail: { count: gone.size } }));
            } catch (_) { }
            return list.filter(c => !gone.has(c.id)).slice(0, CHAT_MAX);
        },

        saveConversations(list) {
            const kept = this.fitConversations(list);
            if (anonOnly(this.conversations(), kept)) return this.aside(() => putConversations(kept));
            return putConversations(kept);
        },

        sealAnonKeys() {
            const V = window.NymbotVault;
            if (V && V.locked()) return;
            const list = read('conversations', []);
            if (!Array.isArray(list) || !list.some(c => c && typeof c.anonPk === 'string')) return;
            this.aside(() => putConversations(this.conversations()));
        },

        conversation(id) {
            return this.conversations().find(c => c.id === id) || null;
        },

        createConversation(patch) {
            const conv = Object.assign({
                id: uid(),
                title: '',
                createdAt: Date.now(),
                updatedAt: Date.now(),
                pinned: false,
                archived: false,
                folderId: null,
                tags: [],
                repoIds: [],
                personaId: null,
                workspaceId: null,
                botId: null,
                systemPrompt: '',
                proModel: null,
                mediaModel: null,
                seed: null,
                stats: { messages: 0, credits: 0 }
            }, patch || {});
            const list = this.conversations();
            list.unshift(conv);
            this.saveConversations(list);
            return conv;
        },

        setupOf(conv) {
            const out = {};
            for (const key of SETUP) if (conv && conv[key] != null) out[key] = JSON.parse(JSON.stringify(conv[key]));
            return out;
        },

        updateConversation(id, patch) {
            const list = this.conversations();
            const i = list.findIndex(c => c.id === id);
            if (i === -1) return null;
            const bump = patch && patch.silent ? false : true;
            if (patch) delete patch.silent;
            list[i] = Object.assign(list[i], patch, bump ? { updatedAt: Date.now() } : {});
            const conv = list[i];
            if (bump) {
                list.splice(i, 1);
                list.unshift(conv);
            }
            this.saveConversations(list);
            return conv;
        },

        reviveConversation(conv) {
            if (!conv || !conv.id) return null;
            const Sync = window.NymbotSync;
            if (Sync && typeof Sync.graves === 'function' && Sync.graves()[conv.id]) return null;
            const list = this.conversations();
            if (list.some(c => c.id === conv.id)) return this.updateConversation(conv.id, {});
            const copy = Object.assign({}, conv);
            delete copy.silent;
            list.unshift(copy);
            this.saveConversations(list);
            return this.conversation(conv.id) || copy;
        },

        deleteConversation(id) {
            this.bury(id);
            this._ghosts.delete(id);
            if (window.NymbotArtifacts) window.NymbotArtifacts._ghosts.delete(id);
            this.saveConversations(this.conversations().filter(c => c.id !== id));
            drop('msgs_' + id);
            drop('thread_' + id);
            drop('draft_' + id);
            drop('artifacts_' + id);
            drop('tx_' + id);
            this._ghostTx.delete(id);
            if (window.NymbotAnon && window.NymbotAnon.tidyStopped) window.NymbotAnon.tidyStopped([id]);
        },

        duplicateConversation(id, title) {
            const source = this.conversation(id);
            if (!source) return null;
            const copy = this.createConversation(Object.assign(this.setupOf(source), {
                title: title || source.title,
                rootId: window.NymbotHex.hex(crypto.getRandomValues(new Uint8Array(32)))
            }));
            if (window.NymbotDocs) window.NymbotDocs.copy(id, copy.id);
            this.saveMessages(copy.id, this.messages(id));
            return copy;
        },

        /// Ghost chats live only in memory and vanish with the tab.
        _ghosts: new Map(),

        _ghostTx: new Map(),

        _txCache: new Map(),

        transcripts(convId) {
            if (this.isGhost(convId)) return (this._ghostTx.get(convId) || []).slice();
            let raw = null;
            raw = getRaw(P + 'tx_' + convId);
            const hit = this._txCache.get(convId);
            if (hit && hit.raw === raw) return hit.list.slice();
            let list = [];
            try { list = raw ? JSON.parse(raw) : []; } catch (_) { list = []; }
            if (!Array.isArray(list)) list = [];
            this._txCache.set(convId, { raw, list });
            return list.slice();
        },

        saveTranscripts(convId, list) {
            const kept = (Array.isArray(list) ? list : []).map(x => Object.assign({}, x, { conv: convId }));
            if (this.isGhost(convId)) {
                this._ghostTx.set(convId, kept);
                drop('tx_' + convId);
                return;
            }
            this._ghostTx.delete(convId);
            if (!kept.length) drop('tx_' + convId);
            else write('tx_' + convId, kept);
        },

        /// Remembered long enough that every other device has been online since.
        bury(id) {
            if (!id) return;
            const Sync = window.NymbotSync;
            if (Sync && typeof Sync.bury === 'function') Sync.bury(id);
        },

        /// Either signal is enough.
        isGhost(convId) {
            if (this._ghosts.has(convId)) return true;
            return flagged().ghost.has(convId);
        },

        messages(convId) {
            if (this.isGhost(convId)) return (this._ghosts.get(convId) || []).slice();
            const list = read('msgs_' + convId, []);
            return Array.isArray(list) ? list : [];
        },

        searchText(convId) {
            if (this.isGhost(convId)) return this.messages(convId).map(m => (m.content || '').toLowerCase()).join('\u0000');
            const stamp = epoch + ':' + (revs.get(P + 'msgs_' + convId) || 0);
            const held = lowered.get(convId);
            if (held && held.stamp === stamp) return held.text;
            const text = this.messages(convId).map(m => (m.content || '').toLowerCase()).join('\u0000');
            lowered.set(convId, { stamp, text });
            return text;
        },

        saveMessages(convId, list) {
            const kept = list.slice(-MSG_CAP);
            if (this.isGhost(convId)) {
                this._ghosts.set(convId, kept);
                drop('msgs_' + convId);
                return;
            }
            this._ghosts.delete(convId);
            write('msgs_' + convId, kept);
        },

        makeGhost(convId) {
            const list = read('msgs_' + convId, []);
            this._ghosts.set(convId, Array.isArray(list) ? list : []);
            drop('msgs_' + convId);
            const tx = read('tx_' + convId, []);
            this._ghostTx.set(convId, Array.isArray(tx) ? tx : []);
            drop('tx_' + convId);
            const Artifacts = window.NymbotArtifacts;
            if (Artifacts) {
                const lifted = read('artifacts_' + convId, []);
                Artifacts._ghosts.set(convId, Array.isArray(lifted) ? lifted : []);
                drop('artifacts_' + convId);
            }
        },

        unmakeGhost(convId) {
            const kept = this._ghosts.get(convId) || [];
            this._ghosts.delete(convId);
            write('msgs_' + convId, kept.slice(-MSG_CAP));
            const tx = this._ghostTx.get(convId) || [];
            this._ghostTx.delete(convId);
            if (tx.length) write('tx_' + convId, tx);
            const Artifacts = window.NymbotArtifacts;
            if (Artifacts) {
                const lifted = Artifacts._ghosts.get(convId) || [];
                Artifacts._ghosts.delete(convId);
                write('artifacts_' + convId, lifted);
            }
        },

        sweepOldChats(days) {
            const cutoff = Date.now() - (days || 0) * 86400000;
            const waiting = (c) => c.support && (this.messages(c.id).slice(-1)[0] || {}).role === 'self';
            const doomed = this.conversations().filter(c => c.ephemeral
                || (days > 0 && !c.pinned && !waiting(c) && (c.updatedAt || 0) < cutoff));
            for (const conv of doomed) this.deleteConversation(conv.id);
            return doomed.length;
        },

        addMessage(convId, msg) {
            const list = this.messages(convId);
            list.push(msg);
            this.saveMessages(convId, list);
            return msg;
        },

        patchMessage(convId, msgId, patch) {
            const list = this.messages(convId);
            const i = list.findIndex(m => m.id === msgId);
            if (i === -1) return null;
            list[i] = Object.assign(list[i], { updatedAt: Date.now() }, patch);
            this.saveMessages(convId, list);
            return list[i];
        },

        deleteMessage(convId, msgId, undoable) {
            if (!undoable && !this.isGhost(convId)) this.bury(msgId);
            this.saveMessages(convId, this.messages(convId).filter(m => m.id !== msgId));
        },

        truncateFrom(convId, msgId, inclusive) {
            const list = this.messages(convId);
            const i = list.findIndex(m => m.id === msgId);
            if (i === -1) return list;
            const kept = list.slice(0, inclusive ? i : i + 1);
            if (inclusive && !this.isGhost(convId)) for (const m of list.slice(i)) this.bury(m.id);
            this.saveMessages(convId, kept);
            return kept;
        },

        pinnedMessages() {
            const out = [];
            for (const conv of this.conversations()) {
                if (!this.isGhost(conv.id)) {
                    const raw = getRaw(P + 'msgs_' + conv.id);
                    if (!raw || raw.indexOf('"pinned":true') === -1) continue;
                }
                for (const m of this.messages(conv.id)) {
                    if (m.pinned) out.push({ conv, message: m });
                }
            }
            return out.sort((a, b) => (b.message.ts || 0) - (a.message.ts || 0));
        },

        searchAll(term, options) {
            const opts = options || {};
            const needle = String(term || '').toLowerCase().trim();
            if (!needle) return [];
            const out = [];
            for (const conv of this.conversations()) {
                if (!opts.includeArchived && conv.archived) continue;
                if ((conv.title || '').toLowerCase().includes(needle)) {
                    out.push({ conv, message: null, excerpt: conv.title });
                }
                if (!this.searchText(conv.id).includes(needle)) continue;
                for (const m of this.messages(conv.id)) {
                    const body = (m.content || '').toLowerCase();
                    const at = body.indexOf(needle);
                    if (at === -1) continue;
                    const from = Math.max(0, at - 40);
                    out.push({
                        conv,
                        message: m,
                        excerpt: (from > 0 ? '…' : '') + m.content.slice(from, at + needle.length + 80).trim()
                    });
                    if (out.length > 300) return out;
                }
            }
            return out;
        },

        draft(convId) { return read('draft_' + convId, '') || ''; },
        setDraft(convId, text) {
            if (!text) drop('draft_' + convId);
            else write('draft_' + convId, text);
        },

        thread(convId) {
            const ids = read('thread_' + convId, []);
            return Array.isArray(ids) ? ids : [];
        },

        setThread(convId, ids) {
            write('thread_' + convId, ids.slice(-40));
        },

        dropThread(convId) { drop('thread_' + convId); },

        usage() {
            return Object.assign({ credits: 0, replies: 0, since: Date.now() }, read('usage', {}));
        },

        recordUsage(cost, pro) {
            const u = this.usage();
            const tier = pro ? 'pro' : 'standard';
            u.credits += cost || 0;
            u[tier] = (Number(u[tier]) || 0) + (cost || 0);
            u.replies += 1;
            this.aside(() => write('usage', u));
            return u;
        },

        exportAll() {
            return {
                version: 2,
                exportedAt: Date.now(),
                settings: this.settings(),
                folders: this.folders(),
                personas: this.customPersonas(),
                prompts: this.prompts(),
                skills: (function () { const k = read('skills', []); return Array.isArray(k) ? k : []; })(),
                workspaces: this.workspaces(),
                memories: this.memories(),
                schedules: this.schedules(),
                bots: (function () { const b = read('bots', []); return Array.isArray(b) ? b : []; })(),
                conversations: this.conversations().filter(c => !c.support).map(c => {
                    const out = { conversation: c, messages: this.messages(c.id) };
                    const tx = this.transcripts(c.id);
                    if (tx.length) out.transcripts = tx;
                    return out;
                })
            };
        },

        importAll(payload, mode) {
            if (!payload || !Array.isArray(payload.conversations)) throw new Error('unreadable');
            const names = ['folders', 'personas', 'prompts', 'skills', 'workspaces', 'memories', 'schedules', 'bots']
                .filter(name => Array.isArray(payload[name]));
            const Sync = window.NymbotSync;
            const graves = Sync && typeof Sync.graves === 'function' ? Sync.graves() : {};
            const ids = new Map();
            for (const name of names) {
                for (const item of payload[name]) if (item && item.id && graves[item.id]) ids.set(item.id, nextId(item.id, graves));
            }
            if (mode === 'replace') {
                for (const c of this.conversations()) if (!c.support) this.deleteConversation(c.id);
                for (const name of names) {
                    const kept = new Set(payload[name].map(item => item && item.id));
                    const held = read(name, []);
                    for (const item of Array.isArray(held) ? held : []) if (item && item.id && !kept.has(item.id)) this.bury(item.id);
                }
            }
            let count = 0;
            const list = this.conversations();
            const have = new Map();
            for (const c of list) {
                have.set(c.id, c.id);
                if (c.importedFrom) have.set(c.importedFrom, c.id);
            }
            for (const entry of payload.conversations) {
                const source = entry && entry.conversation ? entry.conversation : {};
                const original = source.importedFrom || source.id || null;
                if (source.id && source.support !== true) ids.set(source.id, have.get(original) || uid());
            }
            const moved = (v) => {
                if (typeof v === 'string') return ids.get(v) || v;
                if (Array.isArray(v)) return v.map(moved);
                if (!v || typeof v !== 'object') return v;
                return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, moved(x)]));
            };
            for (const name of names) {
                const incoming = payload[name].map(moved);
                write(name, mode === 'replace' ? incoming : mergeById(read(name, []), incoming));
            }
            for (const entry of payload.conversations) {
                const source = entry && entry.conversation ? entry.conversation : {};
                if (source.support === true) continue;
                const original = source.importedFrom || source.id || null;
                if (original && have.has(original)) continue;
                const conv = Object.assign(moved(source), { id: ids.get(source.id) || uid(), importedFrom: original });
                if (original) have.set(original, conv.id);
                list.unshift(conv);
                this.saveMessages(conv.id, Array.isArray(entry.messages) ? entry.messages : []);
                const T = window.NymbotTranscripts;
                if (T && Array.isArray(entry.transcripts) && entry.transcripts.length) {
                    this.saveTranscripts(conv.id, T.Core.mergeList([], entry.transcripts));
                }
                count++;
            }
            this.saveConversations(list);
            return count;
        },

        wipe() {
            epoch++;
            lowered.clear();
            if (window.NymbotVault) window.NymbotVault.clear();
            spillDrop();
            const keys = [];
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith(P)) keys.push(k);
            }
            for (const k of keys) localStorage.removeItem(k);
        }
    };

    window.NymbotStore = Store;
})();
