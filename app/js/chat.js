(function () {
    'use strict';

    const C = window.NymbotConfig;
    const Store = window.NymbotStore;
    const Identity = window.NymbotIdentity;
    const Relays = window.NymbotRelays;
    const PQ = window.NymbotPQ;
    const Wire = window.NymbotWire;
    const Api = window.NymbotApi;
    const Anon = window.NymbotAnon;
    const Attach = () => window.NymbotAttach;
    const Hex = window.NymbotHex;

    const CLEANUP_EVERY_MS = 6 * 60 * 60 * 1000;

    let chanClient = null;
    let pulledAt = 0;
    let pulling = null;
    const PULL_FRESH_MS = 20000;
    const NO_GATE = Object.freeze({ shown: () => true, slot: () => 0, ready: () => true, acted: () => { } });

    function sockHooks() {
        const R = window.NymbotRuns;
        if (!R || typeof R.chanHooks !== 'function') return NO_GATE;
        return R.chanHooks(() => Identity.pubkey, () => {
            const ui = window.NymbotUI;
            const conv = ui && ui.conv;
            return conv && conv.anon ? conv.anonPk : Identity.pubkey;
        });
    }

    function chan() {
        if (chanClient || !window.NymbotChanClient || !window.NymbotChannel || typeof WebSocket !== 'function') return chanClient;
        chanClient = window.NymbotChanClient.create({
            socket: (u) => new WebSocket(u),
            url: () => 'wss://' + C.apiHost + '/api',
            botPk: () => C.botPubkey,
            store: {
                get: (k) => { try { return Store.read('chan:' + k, null); } catch (_) { return null; } },
                set: (k, v) => { try { Store.write('chan:' + k, v); } catch (_) { } }
            },
            open: (wrap, key) => key.open(wrap),
            shown: (u) => sockHooks().shown(u),
            slot: (u) => sockHooks().slot(u),
            ready: (u) => sockHooks().ready(u),
            acted: (u, late) => sockHooks().acted(u, late),
            claim: async (run, key) => {
                const res = await Api.call('pm-claim', { run }, { timeout: 20000, signer: key.signer || null });
                return res && res.status === 200 ? res.data : null;
            }
        });
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && chanClient) chanClient.resumed(); });
        window.addEventListener('online', () => { if (chanClient) chanClient.resumed(); });
        window.addEventListener('pageshow', (e) => { if (e.persisted && chanClient) chanClient.resumed(); });
        return chanClient;
    }

    function chanKey(conv, payer) {
        const NT = window.NostrTools;
        if (conv && conv.anon) {
            const id = payer || Anon.forConv(conv);
            if (!id) return null;
            const sender = Anon.sender(id);
            return {
                pubkey: sender.pubkey,
                sk: sender.sk,
                sign: async (tmpl) => NT.finalizeEvent(tmpl, sender.sk),
                signer: Anon.signer(id),
                pq: (() => { const kp = Anon.kem(id); return kp ? window.NymbotChannel.encodeFrame(kp.publicKey) : null; })(),
                open: async (wrap) => {
                    for (const recipient of Anon.openers(id, wrap)) {
                        const got = await Wire.openWrap(wrap, recipient).catch(() => null);
                        if (got && got.rumor) return got;
                    }
                    return null;
                }
            };
        }
        if (!Identity.pubkey) return null;
        const own = !Identity.rootLocked && PQ.selfKeys ? PQ.selfKeys() : null;
        return {
            pubkey: Identity.pubkey,
            sk: Identity._sk || null,
            sign: (tmpl) => Identity.signEvent(tmpl),
            encrypt: (pk, text) => Identity.encryptTo(pk, text),
            signer: null,
            pq: own && own.kemPk ? window.NymbotChannel.encodeFrame(own.kemPk) : null,
            open: (wrap) => Wire.openWrap(wrap, null)
        };
    }

    let chanProbe = null;

    function pullFresh() {
        const Sync = window.NymbotSync;
        if (!Sync || typeof Sync.run !== 'function' || !Sync.enabled()) return Promise.resolve();
        if (pulling) return pulling;
        if (Date.now() - pulledAt < PULL_FRESH_MS) return Promise.resolve();
        pulling = Promise.resolve(Sync.run()).catch(() => null).finally(() => { pulledAt = Date.now(); pulling = null; });
        return pulling;
    }

    function recoverStored(conv, exclude) {
        const ui = window.NymbotUI;
        return ui && typeof ui.recoverReplies === 'function' ? ui.recoverReplies(conv, exclude) : null;
    }

    function chanHistory(conv, exclude, room) {
        const CC = window.NymbotChanClient;
        return CC.contextFor({ threaded: !!conv.rootId, seed: conv.seed || null, messages: CC.storeRows(Store.messages(conv.id), exclude || null), room: room || 0 });
    }

    const CHAN_DROP = ['wrap', 'wraps', 'parts', 'history', 'eventId', 'resume', 'pendingAnswer', 'pqAnnouncement', 'pqClassical',
        'runApprove', 'runDecline', 'mcpApprove', 'mcpDecline'];

    function chanOpts(extra) {
        const out = Object.assign({}, extra);
        for (const k of CHAN_DROP) delete out[k];
        return out;
    }

    function chanFailText(code) {
        if (code === 'rate' || code === 'busy') return t('Too many requests just now. Try again in a moment.');
        if (code === 'credits') return t('You are out of credits.');
        if (code === 'expired') return t('That continuation has expired or was already used. Ask again and Nymbot will start it fresh.');
        return t('Nymbot could not open a secure connection for this message. Try again.');
    }

    function chanResult(fin) {
        if (fin && !fin.error) return { status: 200, data: window.NymbotChanClient.dataOf(fin) };
        const code = fin ? fin.error : 'lost';
        const info = (fin && fin.info) || {};
        if (code === 'lost') return { status: 0, data: { lost: true } };
        const data = Object.assign({}, info, { error: info.message || chanFailText(code) });
        if (code === 'credits' && !data.runCap) data.noCredits = true;
        if (code === 'expired') data.resumeExpired = true;
        if (code === 'failed' || code === 'tamper' || code === 'wrong-seal' || code === 'malformed') data.retryable = true;
        return { status: code === 'credits' ? 402 : (code === 'rate' ? 429 : (code === 'expired' ? 410 : 500)), data };
    }

    function splitThinking(text) {
        const patterns = [
            /^\s*<think>([\s\S]*?)<\/think>\s*/i,
            /^\s*<thinking>([\s\S]*?)<\/thinking>\s*/i,
            /^\s*<reasoning>([\s\S]*?)<\/reasoning>\s*/i
        ];
        for (const re of patterns) {
            const m = re.exec(text || '');
            if (m) return { thinking: m[1].trim(), body: (text || '').slice(m[0].length) };
        }
        return { thinking: null, body: text || '' };
    }

    function actionsOf(raw) {
        if (!Array.isArray(raw)) return null;
        const out = [];
        for (const a of raw.slice(0, 40)) {
            if (!a || typeof a !== 'object' || typeof a.tool !== 'string' || !a.tool) continue;
            out.push({
                connector: String(a.connector || '').slice(0, 80),
                tool: a.tool.slice(0, 128),
                args: String(a.args || '').slice(0, 200),
                at: Number(a.at) > 0 ? Number(a.at) : Date.now(),
                error: a.error === true ? true : undefined
            });
        }
        return out.length ? out : null;
    }

    function steerOfferOf(raw) {
        if (!raw || typeof raw !== 'object' || typeof raw.text !== 'string') return null;
        const text = raw.text.trim();
        return text ? { text } : null;
    }

    function followUpsOf(raw) {
        if (!Array.isArray(raw)) return null;
        const out = [];
        const seen = new Set();
        for (const item of raw) {
            if (typeof item !== 'string') continue;
            const text = item.replace(/\s+/g, ' ').trim();
            const key = text.toLowerCase();
            if (text.length < 2 || text.length > 80 || /^[?!/@]/.test(text)
                || /[<>\x00-\x1f\x7f]|https?:\/\//i.test(text) || seen.has(key)) continue;
            seen.add(key);
            out.push(text);
            if (out.length === 3) break;
        }
        return out.length ? out : null;
    }

    function titleFor(text) {
        let title = String(text || '')
            .replace(/```[\s\S]*?```/g, ' ')
            .replace(/[`*_>#|]/g, '')
            .replace(/https?:\/\/\S+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        if (!title) return t('New chat');
        const cmd = /^\?(\w+)\s*(.*)$/.exec(title);
        if (cmd) title = cmd[2] || cmd[1];
        const skill = /^\/([A-Za-z0-9-]+)\s*(.*)$/.exec(title);
        if (skill) title = skill[2] || skill[1].replace(/-/g, ' ');
        title = title.replace(/^[!\s]+/, '');
        if (title.length <= 48) return title.charAt(0).toUpperCase() + title.slice(1);
        const cut = title.slice(0, 48);
        const space = cut.lastIndexOf(' ');
        return (space > 24 ? cut.slice(0, space) : cut).replace(/[,;:.\-]$/, '') + '…';
    }

    // Knowledge is retrieved per message because the worker truncates historical turns.
    const KNOWLEDGE_CHUNK_MAX = 1200;
    const KNOWLEDGE_SEND_CAP = 5000;
    const KNOWLEDGE_FILE_CAP = 24000;

    // Knowledge contains blank lines, so the end of the per-turn context is marked explicitly for the worker to strip.
    const STANDING_END = '[end of standing context]';

    function terms(text) {
        return window.NymbotDocs.tokens(text);
    }

    const TERMS_KEPT = 2000;
    const passageTerms = new Map();

    function termsOf(chunk) {
        const text = chunk.heading + ' ' + chunk.text;
        let got = passageTerms.get(text);
        if (!got) {
            if (passageTerms.size >= TERMS_KEPT) passageTerms.clear();
            got = terms(text);
            passageTerms.set(text, got);
        }
        return got;
    }

    function workspaceFor(conv) {
        return conv && conv.workspaceId ? Store.workspace(conv.workspaceId) : null;
    }

    function botFor(conv) {
        const Bots = window.NymbotBots;
        return conv && conv.botId && Bots ? Bots.get(conv.botId) : null;
    }

    /// Own repositories first, then the workspace's, deduplicated.
    function reposFor(conv) {
        const space = workspaceFor(conv);
        const ids = (Array.isArray(conv.repoIds) ? conv.repoIds : [])
            .concat(space && Array.isArray(space.repoIds) ? space.repoIds : []);
        const seenId = new Set();
        const seenWhere = new Set();
        const out = [];
        for (const id of ids) {
            if (seenId.has(id)) continue;
            seenId.add(id);
            const repo = Store.repo(id);
            if (!repo || repo.enabled === false || !repo.token || !repo.repo) continue;
            const where = [repo.provider || 'github', repo.host || '',
                repo.repo, repo.branch || ''].join('|');
            if (seenWhere.has(where)) continue;
            seenWhere.add(where);
            out.push(repo);
        }
        return out;
    }

    /// Markdown headings are carried onto the passages beneath them.
    function chunkFile(file) {
        const body = String(file.body || '').slice(0, KNOWLEDGE_FILE_CAP);
        const name = file.name || 'untitled';
        const chunks = [];
        let heading = '';
        let buffer = [];
        let at = 0;

        const flush = () => {
            const text = buffer.join('\n\n').trim();
            buffer = [];
            if (!text) return;
            chunks.push({ file: name, at: at++, heading, text });
        };

        for (const para of body.split(/\n\s*\n/)) {
            const block = para.trim();
            if (!block) continue;
            const head = /^(#{1,6})\s+(.*)$/.exec(block.split('\n')[0]);
            if (head) {
                flush();
                heading = head[2].trim();
            }
            // Oversized paragraphs are cut rather than dropped; a long table or code block is often the answer.
            if (block.length > KNOWLEDGE_CHUNK_MAX) {
                flush();
                for (let i = 0; i < block.length; i += KNOWLEDGE_CHUNK_MAX) {
                    buffer.push(block.slice(i, i + KNOWLEDGE_CHUNK_MAX));
                    flush();
                }
                continue;
            }
            const running = buffer.join('\n\n').length;
            if (running + block.length > KNOWLEDGE_CHUNK_MAX) flush();
            buffer.push(block);
        }
        flush();
        return chunks;
    }

    /// BM25 on device, deliberately not embeddings: no model call or download per message.
    function rankChunks(chunks, query) {
        const want = terms(query);
        if (!want.length || !chunks.length) return [];
        const K = 1.2;
        const B = 0.75;
        const docs = chunks.map(termsOf);
        const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length || 1;
        const df = new Map();
        for (const doc of docs) {
            for (const term of new Set(doc)) df.set(term, (df.get(term) || 0) + 1);
        }
        const scored = chunks.map((chunk, i) => {
            const doc = docs[i];
            const freq = new Map();
            for (const term of doc) freq.set(term, (freq.get(term) || 0) + 1);
            let score = 0;
            for (const term of new Set(want)) {
                const tf = freq.get(term) || 0;
                if (!tf) continue;
                const n = df.get(term) || 0;
                const idf = Math.log(1 + (chunks.length - n + 0.5) / (n + 0.5));
                score += idf * (tf * (K + 1)) / (tf + K * (1 - B + B * doc.length / avg));
            }
            return { chunk, score };
        });
        return scored.filter(x => x.score > 0).sort((a, b) => b.score - a.score);
    }

    /// When nothing matches, each file's opening goes instead.
    function knowledgeBlock(space, query) {
        const files = (space && space.files) || [];
        if (!files.length) return '';
        const chunks = [];
        for (const file of files) chunks.push(...chunkFile(file));
        if (!chunks.length) return '';

        let budget = KNOWLEDGE_SEND_CAP;
        const picked = [];
        const take = (chunk) => {
            if (picked.includes(chunk) || chunk.text.length > budget) return;
            budget -= chunk.text.length;
            picked.push(chunk);
        };
        for (const hit of rankChunks(chunks, query)) take(hit.chunk);
        if (!picked.length) {
            for (const file of files) {
                const first = chunks.find(c => c.file === (file.name || 'untitled'));
                if (first) take(first);
            }
        }
        if (!picked.length) return '';

        // Back into document order, so passages from one file read forwards.
        picked.sort((a, b) => a.file.localeCompare(b.file) || a.at - b.at);
        const names = files.map(f => f.name || 'untitled');
        const parts = [];
        let last = null;
        for (const chunk of picked) {
            const label = chunk.file + (chunk.heading ? ' — ' + chunk.heading : '');
            if (label !== last) parts.push('--- ' + label + ' ---');
            last = label;
            parts.push(chunk.text);
        }
        const partial = picked.length < chunks.length;
        return '[project knowledge]\n'
            + 'Files in this workspace: ' + names.join(', ') + '.\n'
            + (partial ? 'The passages below are the parts that match this question.\n' : '')
            + parts.join('\n\n');
    }

    function repoPayload(repo) {
        return {
            provider: repo.provider || 'github',
            host: repo.host || '',
            token: repo.token,
            repo: repo.repo,
            branch: repo.branch || '',
            allowWrites: !!repo.allowWrites,
            approve: !!repo.approve,
            jobBranches: window.NymbotGitRun.jobBranchesOn(repo),
            whenDone: window.NymbotGitRun.whenDoneFor(repo, Store.settings()),
            paths: repo.paths || '',
            label: repo.label || repo.repo,
            ...(repo.ngit ? {
                ngit: {
                    naddr: repo.ngit.naddr || '',
                    repoId: repo.ngit.repoId || '',
                    name: repo.ngit.name || '',
                    web: repo.ngit.web || '',
                    maintainers: (repo.ngit.maintainers || []).slice(0, 8)
                }
            } : {})
        };
    }

    /// Sent every message; the worker strips these blocks from historical turns.
    function standingContext(conv, repos, query, skills) {
        const parts = [];
        const space = workspaceFor(conv);
        const bot = botFor(conv);
        const personaId = conv.personaId || (space ? space.personaId : null);
        const persona = personaId ? Store.persona(personaId) : null;
        const instructions = [
            bot ? (bot.instructions || '') : '',
            persona ? persona.instructions : '',
            space ? (space.instructions || '') : '',
            conv.systemPrompt || ''
        ].filter(Boolean).join('\n\n').trim();
        if (instructions) {
            parts.push('[custom instructions]\n' + instructions);
        }
        for (const block of skills || []) parts.push(block);
        if (repos.length > 1) {
            parts.push('[repositories in scope]\n' + repos.map((r, i) =>
                `${i + 1}. ${r.repo}${r.branch ? '@' + r.branch : ''} (${r.provider || 'github'}${r.allowWrites ? ', writable' : ', read-only'})${r.paths ? ' paths: ' + r.paths : ''}`
            ).join('\n') + '\nRefer to a repository by its name when you cite a file.');
        }
        if (space) {
            const knowledge = knowledgeBlock(space, query);
            if (knowledge) parts.push(knowledge);
        }
        const Memory = window.NymbotMemory;
        if (Memory) {
            const remembered = Memory.block(conv, query);
            if (remembered) parts.push(remembered);
        }
        return parts;
    }

    function wireTextFor(conv, text, opts) {
        const repos = reposFor(conv);
        const used = window.NymbotSkills ? window.NymbotSkills.wire(conv, text) : { text, blocks: [] };
        text = used.text;
        const attachments = opts.attachments || [];
        const attachText = attachments.map(a => Attach() ? Attach().wireBlock(a) : '').join('');
        const docText = window.NymbotDocs ? window.NymbotDocs.wireFor(conv, text, attachments) : '';
        const preamble = preambleFor(conv, repos, text, used.blocks);
        const quoted = opts.quote
            ? `> ${String(opts.quote).replace(/\n/g, '\n> ')}\n\n`
            : '';
        return preamble + quoted + text + attachText + docText;
    }

    function connectorsFor(conv) {
        return window.NymbotConnectors ? window.NymbotConnectors.forConv(conv) : [];
    }

    function pickedModel(conv, settings) {
        if (conv && (conv.frozenModel || conv.modelPin)) return conv.proModel || null;
        return (conv && conv.proModel) || (settings && settings.proModel) || null;
    }

    function repoNeedsPro(conv, settings) {
        return reposFor(conv || {}).length > 0
            && !pickedModel(conv, settings);
    }

    function overLimitMessage(wireText) {
        const kb = Math.round(Wire.bodyCost(wireText) / 1024);
        const max = Math.round(Wire.LONG_MAX / 1024);
        return t('This message is {n} KB, and the most one question can carry is about {max} KB. Put a long file in a workspace instead, where the whole of it is searched rather than sent.', { n: kb, max: max });
    }

    function preambleFor(conv, repos, query, skills) {
        const standing = standingContext(conv, repos, query, skills);
        const parts = standing.length
            ? [standing.join('\n\n') + '\n\n' + STANDING_END]
            : [];
        // Past the marker because the seed is cleared after the first message and nothing re-sends it.
        if (conv.seed) {
            parts.push('[earlier in this conversation]\n' + conv.seed);
        }
        return parts.length ? parts.join('\n\n') + '\n\n' : '';
    }

    // Model calls per reply: careful plans first, deep also checks its answer; charged per call.
    const EFFORT = { normal: 1, careful: 2, deep: 3 };

    const BUSY_WAITS = [4000, 9000, 16000];
    const CLAIM_MS = 60 * 60 * 1000;
    const HEX64 = /^[0-9a-f]{64}$/;

    function validRuns(n) {
        const v = Number(n);
        if (v === -1) return -1;
        return Number.isInteger(v) && v >= 1 ? Math.min(10, v) : null;
    }

    function policyFor(conv, settings) {
        const own = (conv && conv.policy) || {};
        const base = (settings && settings.policy) || {};
        const pick = (mine, fallback) => (mine === 'allow' || mine === 'ask') ? mine : (fallback === 'allow' ? 'allow' : 'ask');
        const plans = ['always', 'changing', 'never'];
        return {
            readOnlyTools: pick(own.readOnlyTools, base.readOnlyTools),
            serverRuns: pick(own.serverRuns, base.serverRuns),
            planFirst: plans.includes(own.planFirst) ? own.planFirst : (plans.includes(base.planFirst) ? base.planFirst : 'changing')
        };
    }

    function linkOf(rumor, data) {
        const tag = rumor && Array.isArray(rumor.tags) ? rumor.tags.find(x => Array.isArray(x) && x[0] === 'nymreply') : null;
        const run = tag && HEX64.test(String(tag[1] || '')) ? String(tag[1]) : (data && HEX64.test(String(data.replyTo || '')) ? String(data.replyTo) : null);
        const leg = tag && HEX64.test(String(tag[2] || '')) ? String(tag[2]) : (data && HEX64.test(String(data.askedId || '')) ? String(data.askedId) : null);
        return { replyTo: run, askedId: leg };
    }

    function planOf(raw) {
        if (!Array.isArray(raw)) return null;
        const states = new Set(['planned', 'doing', 'done', 'skipped']);
        const out = raw.filter(x => x && typeof x.text === 'string' && x.text.trim())
            .slice(0, 20)
            .map(x => ({ text: x.text.replace(/\s+/g, ' ').trim().slice(0, 120), state: states.has(x.state) ? x.state : 'planned' }));
        return out;
    }

    const HELD_MAX = 8;
    const HELD_SEND = 4;
    const HELD_BYTES = 96 * 1024;
    const heldWraps = new Map();

    function holdWraps(convId, events) {
        if (!convId) return;
        const list = (heldWraps.get(convId) || []).concat(events.filter(e => e && /^[0-9a-f]{64}$/i.test(e.id || '')));
        heldWraps.set(convId, list.slice(-HELD_MAX));
    }

    function heldHistory(convId, threadIds) {
        const list = heldWraps.get(convId) || [];
        const want = new Set(threadIds || []);
        const out = [];
        let bytes = 0;
        for (let i = list.length - 1; i >= 0 && out.length < HELD_SEND; i--) {
            const e = list[i];
            if (!want.has(e.id)) continue;
            bytes += String(e.content || '').length;
            if (bytes > HELD_BYTES) break;
            out.unshift(e);
        }
        return out;
    }

    function pause(ms, signal) {
        return new Promise(resolve => {
            let timer = 0;
            const done = () => {
                clearTimeout(timer);
                if (signal) signal.removeEventListener('abort', done);
                resolve();
            };
            timer = setTimeout(done, ms);
            if (signal) signal.addEventListener('abort', done);
        });
    }

    function effortOf(conv) {
        const name = conv && conv.effort;
        return EFFORT[name] ? name : 'normal';
    }

    function effortCalls(conv) { return EFFORT[effortOf(conv)] || 1; }

    /// Each extra wrap costs a credit, so the surcharge is quoted before sending.
    function partSurcharge(conv, text, options) {
        const parts = Wire.split(wireTextFor(conv || {}, text || '', options || {})).length;
        return Math.max(0, parts - 1);
    }

    function estBudgets(pricing) {
        return (pricing && pricing.estimate) || {};
    }

    function estTokens(chars, b) {
        const per = Number(b && b.charsPerToken) > 0 ? Number(b.charsPerToken) : 4;
        return Math.ceil(Math.max(0, Number(chars) || 0) / per);
    }

    function estMessages(conv) {
        if (conv && Array.isArray(conv.messages)) return conv.messages;
        if (!conv || !conv.id || !Store || typeof Store.messages !== 'function') return [];
        const list = Store.messages(conv.id);
        return Array.isArray(list) ? list : [];
    }

    function historyRoom(conv, settings, cost, pricing) {
        const catalog = pricing || (window.NymbotUI && window.NymbotUI.models) || null;
        const row = catalogModel(pickedModel(conv, settings), catalog);
        const own = !!(row && Number(row.context) > 0);
        const context = own ? Number(row.context) : Number(catalog && catalog.standardContext) || 128000;
        const out = own ? Number(row.outTokens) || 0 : Number(catalog && catalog.standardOut) || 8192;
        return window.NymLongText.historyRoom(cost, context, out);
    }

    function historyFiles(conv, settings, cost, pricing) {
        const CC = window.NymbotChanClient;
        if (!conv || !CC || typeof CC.keptFiles !== 'function') return [];
        return CC.keptFiles({ threaded: !!conv.rootId, seed: conv.seed || null, messages: CC.storeRows(estMessages(conv)), room: historyRoom(conv, settings, cost, pricing) });
    }

    function historyCost(conv, settings, cost, pricing) {
        return historyFiles(conv, settings, cost, pricing).reduce(function (n, f) { return n + Wire.bodyCost(f); }, 0);
    }

    const CONTEXT_SIZES = ['short', 'standard', 'long'];

    function summaryOf(conv) {
        const list = estMessages(conv);
        for (let i = list.length - 1; i >= 0; i--) {
            const m = list[i];
            if (!m) continue;
            const s = m.role === 'bot' ? m.chanSummary : null;
            if (s && typeof s.text === 'string' && s.text) return { text: s.text, upto: Number(s.upto) || 0, id: m.id };
            if (m.role === 'self' && m.seed) break;
        }
        return null;
    }

    function estHistory(conv, all) {
        const sum = all ? null : summaryOf(conv);
        const upto = sum && sum.upto > 0 ? sum.upto : 0;
        return estMessages(conv).filter(function (m) {
            return m && (m.role === 'self' || m.role === 'bot') && !(upto && (Number(m.ts) || 0) <= upto);
        }).map(function (m) {
            return { bot: m.role === 'bot', text: String((m.content != null ? m.content : m.text) || '') };
        }).filter(function (h) { return h.text; });
    }

    function contextSizes(b) {
        const sizes = b && b.history && b.history.sizes;
        return sizes && sizes.short && sizes.standard && sizes.long ? sizes : null;
    }

    function contextSizeOf(conv, b) {
        const name = conv && conv.contextSize;
        return (name === 'short' || name === 'long') && contextSizes(b) ? name : 'standard';
    }

    function estSummaryChars(conv, b) {
        const sum = summaryOf(conv);
        return sum ? sum.text.length + ((b.compact && b.compact.headChars) || 0) : 0;
    }

    function estWindow(history, b, size) {
        const base = b.history;
        if (!base) return { chars: history.reduce(function (n, x) { return n + x.text.length; }, 0), kept: history, dropped: 0 };
        const sizes = contextSizes(b);
        const h = Object.assign({}, base, sizes && sizes[size] ? sizes[size] : null);
        const recent = history.slice(-h.turns);
        let budget = h.chars;
        let chars = 0;
        const kept = [];
        for (let i = recent.length - 1; i >= 0; i--) {
            if (budget < h.turnMinChars) break;
            const len = Math.min(recent[i].text.length, h.turnChars, budget);
            budget -= len;
            chars += len;
            kept.unshift(recent[i]);
        }
        return { chars: chars, kept: kept, dropped: history.length - kept.length };
    }

    function estPattern(b, name) {
        const src = b.patterns && b.patterns[name];
        return src ? new RegExp(src, 'gi') : null;
    }

    function estUrls(text, b, bare, attached, max) {
        const out = [];
        const add = function (u) { if (u && out.indexOf(u) === -1 && out.length < max) out.push(u); };
        const tagged = estPattern(b, attached);
        let m;
        while (tagged && (m = tagged.exec(text)) !== null) add(m[1]);
        const plain = estPattern(b, bare);
        while (plain && (m = plain.exec(text)) !== null) add(m[0]);
        return out;
    }

    function estLinks(text, b, kept) {
        const skip = b.patterns && b.patterns.linkSkip ? new RegExp(b.patterns.linkSkip, 'i') : null;
        const max = (b.links && b.links.pages) || 0;
        const out = [];
        const scan = function (body) {
            const all = estPattern(b, 'link');
            let m;
            while (all && out.length < max && (m = all.exec(body)) !== null) {
                const url = m[0].replace(/[.,;:!?]+$/, '');
                if (skip && skip.test(url)) continue;
                if (out.indexOf(url) === -1) out.push(url);
            }
        };
        scan(text);
        const back = (b.links && b.links.back) || 0;
        const asked = (kept || []).filter(function (x) { return x && !x.bot && x.text; });
        for (let i = asked.length - 1, seen = 0; i >= 0 && seen < back && out.length < max; i--, seen++) scan(asked[i].text);
        return out.length;
    }

    function estMedia(wire, kept, model, b) {
        const canSee = model ? !!model.vision : true;
        if (!canSee) return { images: 0, videos: 0 };
        const maxImages = b.maxImages || 0;
        const video = b.video || {};
        const shown = estUrls(wire, b, 'image', 'attachedImage', maxImages).length;
        const clips = estUrls(wire, b, 'video', 'attachedVideo', video.max || 0).length;
        const watches = !!(model && model.video);
        const frames = !watches && clips ? Math.min(video.frames || 0, maxImages - shown) : 0;
        let room = maxImages - shown - frames;
        let videoRoom = watches ? (video.max || 0) - clips : 0;
        let images = shown + frames;
        let videos = watches ? clips : 0;
        const asked = kept.filter(function (h) { return !h.bot; }).slice(-(b.visionHistoryTurns || 0)).reverse();
        for (let i = 0; i < asked.length && (room > 0 || videoRoom > 0); i++) {
            const pics = Math.min(room, estUrls(asked[i].text, b, 'image', 'attachedImage', maxImages).length);
            const films = Math.min(videoRoom, watches ? estUrls(asked[i].text, b, 'video', 'attachedVideo', video.max || 0).length : 0);
            room -= pics;
            videoRoom -= films;
            images += pics;
            videos += films;
        }
        return { images: images, videos: videos };
    }

    function estInput(wire, history, model, web, b, files, more) {
        const tier = model ? 'pro' : 'standard';
        const shape = more || {};
        const win = estWindow(history, b, shape.size);
        const media = estMedia(wire, win.kept, model, b);
        const video = b.video || {};
        const links = b.links || {};
        const recall = b.recall || {};
        const index = model && win.dropped
            ? Math.min(win.dropped, recall.indexMax || 0) * (recall.lineChars || 0) : 0;
        return {
            tokens: ((b.systemTokens && b.systemTokens[tier]) || 0) + (b.scaffoldTokens || 0)
                + estTokens(wire.length + win.chars + index + (Number(files) || 0) + (Number(shape.summary) || 0), b)
                + media.images * (b.imageTokens || 0)
                + media.videos * (video.seconds || 0) * (video.tokensPerSecond || 0)
                + estLinks(wire, b, win.kept) * estTokens(links.chars || 0, b)
                + (web ? ((b.webTokens && b.webTokens[tier]) || 0) : 0),
            dropped: win.dropped
        };
    }

    function estPrice(rates, inTok, outTok, legs, cached) {
        const pin = Number(rates.inUsdPerMTok);
        const pout = Number(rates.outUsdPerMTok);
        if (!(pin > 0) || !(pout > 0)) return null;
        const pcr = Number(rates.cacheReadUsdPerMTok) > 0 ? Number(rates.cacheReadUsdPerMTok) : pin * 0.1;
        const n = Math.max(1, legs);
        return (inTok * pin + inTok * (n - 1) * (cached ? pcr : pin)
            + outTok * n * pout + outTok * n * (n - 1) / 2 * pin) / 1e6;
    }

    function estLookups(rates, b, inTok, outTok, rounds, cached) {
        const more = b.webMore;
        const n = Math.floor(Number(rounds) || 0);
        if (!more || n < 1 || rates.looksUp !== true) return 0;
        const pin = Number(rates.inUsdPerMTok);
        const pcr = Number(rates.cacheReadUsdPerMTok) > 0 ? Number(rates.cacheReadUsdPerMTok) : pin * 0.1;
        const step = outTok + (Number(more.stepTokens) || 0);
        return (inTok * n * (cached ? pcr : pin) + step * n * (n + 1) / 2 * pin + outTok * n * Number(rates.outUsdPerMTok)) / 1e6;
    }

    function repoSteps(rp, count) {
        const repos = Math.floor(Number(count) || 0);
        if (!rp || repos < 1 || !(Number(rp.lowCalls) > 0) || !(Number(rp.highCalls) > 0)) return null;
        const extra = repos - 1;
        const step = Number(rp.stepTokens) || 0;
        const keep = Number(rp.carrySteps) || 0;
        return {
            low: Number(rp.lowCalls) + extra * (Number(rp.addLowCalls) || 0),
            high: Number(rp.highCalls) + extra * (Number(rp.addHighCalls) || 0),
            low0: Number(rp.lowCalls),
            high0: Number(rp.highCalls),
            carried: function (n) {
                let total = 0;
                for (let i = 2; i <= n; i++) total += Math.min(i - 1, keep);
                return total * step;
            }
        };
    }

    const JOBS_KEY = 'repo_jobs';
    const JOBS_MAX = 24;
    const JOBS_USED = 12;
    const SIZES_KEY = 'repo_sizes';
    const SIZES_MAX = 60;
    const sizesHere = new Map();
    const jobsSeen = new Set();

    function sizeScale(work, files) {
        const size = work.size || {};
        const usual = Number(size.files);
        if (!(files > 0) || !(usual > 0)) return 1;
        const scale = 1 + (Number(size.step) || 0) * Math.log2(files / usual);
        return Math.min(Number(size.high) || 1, Math.max(Number(size.low) || 1, scale));
    }

    function workCalls(work, repos, sizes) {
        const scales = Array.from({ length: Math.max(1, repos) }, function (_, i) { return sizeScale(work, sizes ? sizes[i] : 0); })
            .sort(function (a, b) { return b - a; });
        const more = scales.slice(1).reduce(function (n, x) { return n + x; }, 0);
        const low = Number(work.lowCalls) * scales[0] + more * (Number(work.addLowCalls) || 0);
        const high = Number(work.highCalls) * scales[0] + more * (Number(work.addHighCalls) || 0);
        return { low: low, high: high, mid: (low + high) / 2 };
    }

    function workTree(agent, work, repos, sizes) {
        const usual = agent.treeTokens || 0;
        const entries = Number(work.treeEntries) || 0;
        if (!entries || !sizes || !sizes.some(function (n) { return n > 0; })) return usual;
        const each = Math.max(60, Math.floor(entries / Math.max(1, repos)));
        let listed = 0;
        for (let i = 0; i < repos; i++) listed += Math.min(sizes[i] > 0 ? sizes[i] : each, each);
        return listed * (Number(work.treeEntryTokens) || 0);
    }

    function workCap(model, work, start) {
        return Math.max(start, Math.min(Number(work.maxTokens) || Infinity, Number(model.context) > 0 ? Number(model.context) * 0.8 : Infinity));
    }

    function workPrice(model, work, start, out, calls, cached) {
        const pin = Number(model.inUsdPerMTok);
        const pout = Number(model.outUsdPerMTok);
        const read = !cached ? pin : (Number(model.cacheReadUsdPerMTok) > 0 ? Number(model.cacheReadUsdPerMTok) : pin * 0.1);
        const wrote = cached && Number(model.cacheWriteUsdPerMTok) > 0 ? Number(model.cacheWriteUsdPerMTok) : pin;
        const step = Number(work.stepTokens) || 0;
        const cap = workCap(model, work, start);
        let kept = 0;
        for (let i = 2; i <= calls; i++) kept += Math.min(start + (i - 2) * step, cap);
        return ((start + (calls - 1) * step) * wrote + kept * read + calls * out * pout) / 1e6;
    }

    function quantile(list, q) {
        const sorted = list.slice().sort(function (a, b) { return a - b; });
        const at = (sorted.length - 1) * q;
        const below = Math.floor(at);
        const next = Math.min(below + 1, sorted.length - 1);
        return sorted[below] + (sorted[next] - sorted[below]) * (at - below);
    }

    function workLearned(work, repos, jobs, sizes) {
        const mine = workCalls(work, repos, sizes);
        const calls = [];
        const rates = [1];
        (jobs || []).slice(-JOBS_USED).forEach(function (j) {
            if (!j || !(j.calls > 0) || !(j.repos > 0)) return;
            calls.push(j.calls / (workCalls(work, j.repos).mid * (j.size > 0 ? j.size : 1)));
            if (j.cost > 0 && j.pred > 0) rates.push(j.cost / j.pred);
        });
        const share = calls.length / (calls.length + 3);
        const blend = function (usual, q) { return calls.length ? usual * (1 - share) + quantile(calls, q) * share : usual; };
        return { low: blend(mine.low / mine.mid, 0.2), high: blend(mine.high / mine.mid, 0.85),
            rate: Math.min(3, Math.max(1 / 3, quantile(rates, 0.5))), jobs: calls.length };
    }

    function workBudget(b) {
        const work = b.agent && b.agent.work;
        return work && Number(work.lowCalls) > 0 && Number(work.highCalls) >= Number(work.lowCalls) ? work : null;
    }

    function repoJobs() {
        const held = Store.read(JOBS_KEY, []);
        return Array.isArray(held) ? held.filter(function (j) { return j && typeof j === 'object'; }) : [];
    }

    function keepRepoJob(conv, job, pricing) {
        const model = catalogModel(job.model, pricing);
        const b = estBudgets(pricing);
        const work = workBudget(b);
        const usd = Number(pricing && pricing.usdPerCredit) || 0;
        const calls = Math.floor(Number(job.calls) || 0);
        const repos = Math.floor(Number(job.repos) || 0);
        if (!conv || conv.anon || Store.isGhost(conv.id) || !work || !model || !(usd > 0) || calls < 2 || repos < 1 || !(job.cost > 0)
            || estPrice(model, 1, 1, 1, false) == null) return false;
        const agent = b.agent || {};
        const reasons = model.reasoning === true;
        const sizes = Array.isArray(job.sizes) ? job.sizes : null;
        const start = ((b.systemTokens && b.systemTokens.pro) || 0) + (b.scaffoldTokens || 0) + (agent.toolTokens || 0) + workTree(agent, work, repos, sizes);
        const out = ((reasons ? b.reasoningOutTokens : b.typicalOutTokens) + (reasons ? b.reasoningLongOutTokens : b.longOutTokens)) / 2 || 0;
        const pred = workPrice(model, work, start, out, calls, model.cachesLegs === true) / usd;
        const row = { at: Date.now(), calls: calls, repos: repos, cost: Math.round(job.cost * 1000) / 1000, pred: Math.round(pred * 1000) / 1000,
            size: Math.round(workCalls(work, repos, sizes).mid / workCalls(work, repos).mid * 1000) / 1000 };
        Store.write(JOBS_KEY, repoJobs().concat([row]).slice(-JOBS_MAX));
        return true;
    }

    function sizesKept() {
        const held = Store.read(SIZES_KEY, []);
        return Array.isArray(held) ? held.filter(function (r) { return r && typeof r.repo === 'string' && r.files > 0; }) : [];
    }

    function jobSizes(raw) {
        return (Array.isArray(raw) ? raw : []).slice(0, SIZES_MAX)
            .filter(function (r) { return r && typeof r.repo === 'string' && r.repo && Number(r.files) > 0; })
            .map(function (r) { return { repo: r.repo.slice(0, 200), host: String(r.host || '').slice(0, 200), files: Math.floor(Number(r.files)) }; });
    }

    function keepRepoSizes(conv, raw) {
        const rows = jobSizes(raw);
        if (!conv || !rows.length) return;
        const where = function (r) { return r.repo.toLowerCase() + '|' + (r.host || '').toLowerCase(); };
        for (const r of rows) sizesHere.set(where(r), r);
        if (conv.anon || Store.isGhost(conv.id)) return;
        const held = sizesKept();
        const same = rows.every(function (r) { return held.some(function (h) { return where(h) === where(r) && h.files === r.files; }); });
        if (same) return;
        const fresh = new Set(rows.map(where));
        Store.write(SIZES_KEY, held.filter(function (h) { return !fresh.has(where(h)); }).concat(rows).slice(-SIZES_MAX));
    }

    function repoSizes(repos) {
        const known = sizesKept().concat([...sizesHere.values()]);
        return repos.map(function (r) {
            const hit = known.filter(function (k) {
                return k.repo.toLowerCase() === String(r.repo || '').toLowerCase()
                    && (!k.host || !r.host || k.host.toLowerCase() === String(r.host).toLowerCase());
            }).pop();
            return hit ? hit.files : 0;
        });
    }

    function noteRepoWork(conv, data, res, pricing) {
        const job = data && data.job && typeof data.job === 'object' ? data.job : null;
        if (!job || !conv) return;
        keepRepoSizes(conv, job.sizes);
        if (data.background || res.resumeToken || data.pendingTool || res.ask || res.proposal || res.failed || res.stopped || res.truncated) return;
        const id = data.event && data.event.id ? String(data.event.id) : '';
        if (!id || jobsSeen.has(id)) return;
        jobsSeen.add(id);
        if (jobsSeen.size > 200) jobsSeen.delete(jobsSeen.values().next().value);
        keepRepoJob(conv, { model: { key: String(job.model || '') }, repos: Number(job.repos), calls: Number(job.calls), cost: Number(job.credits),
            sizes: jobSizes(job.sizes).map(function (r) { return r.files; }) }, pricing);
    }

    function estTurn(opts) {
        const pricing = opts.pricing || {};
        const b = estBudgets(pricing);
        const model = opts.model || null;
        const cached = !!(model && model.cachesLegs === true);
        const floor = Number(pricing.minChargeCredits) || 0;
        const input = estInput(opts.wire, opts.history, model, opts.web, b, opts.files, { size: opts.size, summary: opts.summary });
        const agent = b.agent || {};
        const look = opts.web && !opts.agent && b.webMore ? b.webMore : null;
        const typicalOf = function (reasons, ceiling) {
            return Math.min(ceiling, reasons ? (b.reasoningOutTokens || 0) : (b.typicalOutTokens || 0));
        };
        const longOf = function (reasons, ceiling) {
            const long = reasons ? (b.reasoningLongOutTokens || 0) : (b.longOutTokens || 0);
            return Math.min(ceiling, long > 0 ? long : typicalOf(reasons, ceiling));
        };
        if (!model) {
            const usd = Number(pricing.standardUsdPerCredit) || 0;
            const routes = (pricing.standardRoutes || []).filter(function (r) { return estPrice(r, 1, 1, 1, false) != null; });
            if (!routes.length || !(usd > 0)) return null;
            const general = routes.filter(function (r) { return r.task === 'general'; });
            const usual = general.length ? general : routes;
            const priced = function (r, out) { return estPrice(r, input.tokens, out, 1, false) / usd; };
            const low = Math.max(floor, Math.min.apply(null, usual.map(function (r) { return priced(r, typicalOf(r.reasoning === true, r.maxTokens || 0)); })));
            const looked = function (r, rounds) {
                return look ? estLookups(r, b, input.tokens, typicalOf(r.reasoning === true, r.maxTokens || 0), rounds, r.cachesLegs === true) / usd : 0;
            };
            const long = function (r) { return priced(r, longOf(r.reasoning === true, r.maxTokens || 0)); };
            const most = function (r) { return priced(r, r.maxTokens || 0); };
            const top = function (list, of) { return Math.max.apply(null, list.map(of)); };
            const high = Math.max(low, top(usual, function (r) { return long(r) + looked(r, look && look.longCalls); }));
            const max = Math.max(high, top(routes, function (r) { return most(r) + looked(r, look && look.calls); }));
            return { low: low, high: high, max: max, firm: Math.max(low, top(usual, long), top(routes, most)) };
        }
        const usd = Number(pricing.usdPerCredit) || 0;
        if (!(usd > 0) || estPrice(model, 1, 1, 1, false) == null) return null;
        const ceiling = Number(model.outTokens) > 0 ? Number(model.outTokens) : (b.typicalOutTokens || 0);
        const reasons = model.reasoning === true;
        const lowLegs = opts.agent ? (agent.typicalCalls || 1) : opts.calls;
        const longLegs = opts.agent ? (agent.longCalls || lowLegs) : opts.calls;
        const maxLegs = opts.agent ? (agent.calls || 1)
            : opts.calls + (input.dropped ? ((b.recall && b.recall.calls) || 0) : 0);
        const workIn = input.tokens + (opts.agent ? (agent.toolTokens || 0) + (agent.treeTokens || 0) : 0);
        const most = estPrice(model, input.tokens + (opts.agent ? (agent.inTokens || 0) : 0), ceiling, maxLegs, cached) / usd;
        const work = opts.agent && opts.repos > 0 ? workBudget(b) : null;
        if (work) {
            const repos = Math.floor(opts.repos);
            const sizes = opts.sizes || null;
            const learned = workLearned(work, repos, opts.jobs, sizes);
            const mid = workCalls(work, repos, sizes).mid;
            const done = Math.max(0, Math.floor(Number(opts.done) || 0));
            const begin = input.tokens + (agent.toolTokens || 0) + workTree(agent, work, repos, sizes);
            const from = done ? Math.min(begin + done * (Number(work.stepTokens) || 0), workCap(model, work, begin)) : begin;
            const all = Math.round(mid * learned.low);
            const lowN = done ? Math.max(2, all - done) : Math.max(1, all);
            const highN = done ? Math.max(lowN + 2, Math.round(mid * learned.high) - done) : Math.max(lowN + 1, Math.round(mid * learned.high));
            const priced = function (n, out) { return workPrice(model, work, from, out, n, cached) * learned.rate / usd; };
            const lowWork = Math.max(floor, priced(lowN, typicalOf(reasons, ceiling)));
            const highWork = Math.max(lowWork, priced(highN, longOf(reasons, ceiling)));
            return { low: lowWork, high: highWork, max: Math.max(highWork, most), jobs: learned.jobs, whole: true };
        }
        const repo = repoSteps(agent.repo, opts.agent ? opts.repos : 0);
        if (repo) {
            const priced = function (n, out) {
                return (estPrice(model, workIn, out, n, cached) + repo.carried(n) * Number(model.inUsdPerMTok) / 1e6) / usd;
            };
            const lowRepo = Math.max(floor, priced(repo.low, typicalOf(reasons, ceiling)));
            const highRepo = Math.max(lowRepo, priced(repo.high, longOf(reasons, ceiling)));
            return { low: lowRepo, high: highRepo, max: Math.max(highRepo, most) };
        }
        const low = Math.max(floor, estPrice(model, workIn, typicalOf(reasons, ceiling), lowLegs, cached) / usd);
        const long = estPrice(model, workIn, longOf(reasons, ceiling), longLegs, cached) / usd;
        const looked = function (rounds) { return look ? estLookups(model, b, input.tokens, typicalOf(reasons, ceiling), rounds, cached) / usd : 0; };
        const high = Math.max(low, long + looked(look && look.longCalls));
        const max = Math.max(high, most + looked(look && look.calls));
        return { low: low, high: high, max: max, firm: Math.max(low, long, most) };
    }

    function catalogModel(saved, pricing) {
        if (!saved || !pricing || !Array.isArray(pricing.models)) return saved;
        const aliases = pricing.aliases || {};
        const find = (k) => pricing.models.find(m => m && m.key === k && (!m.kind || m.kind === 'chat'));
        const row = find(saved.key) || (aliases[saved.key] ? find(aliases[saved.key]) : null);
        return row ? Object.assign({}, saved, row) : saved;
    }

    function estimateCredits(text, settings, conv, options, pricing) {
        const extra = partSurcharge(conv, text, options);
        const model = catalogModel(pickedModel(conv, settings), pricing);
        const wire = wireTextFor(conv || {}, text || '', options || {});
        const web = !!((settings && settings.webSearch) || (options && options.web));
        const history = estHistory(conv);
        const files = historyFiles(conv, settings, Wire.bodyCost(wire), pricing).join('').length;
        const reads = contextSizeOf(conv, estBudgets(pricing));
        const summary = estSummaryChars(conv, estBudgets(pricing));
        const unpriced = !!(pricing && pricing.priceUnavailable === true);
        if (!model) {
            const std = unpriced ? null : estTurn({ wire: wire, history: history, files: files, model: null, web: web, pricing: pricing,
                size: reads, summary: summary });
            if (std) {
                return { tier: 'standard', low: std.low + extra, high: std.high + extra, max: std.max + extra, firm: std.firm + extra,
                    parts: extra + 1, metered: true };
            }
            return { tier: 'standard', low: 1 + extra, high: 1 + extra, max: 1 + extra, parts: extra + 1, unpriced: unpriced };
        }
        const attached = reposFor(conv || {});
        const repoCount = attached.length;
        const repoTask = repoCount > 0 || connectorsFor(conv || {}).length > 0;
        const calls = repoTask ? 1 : effortCalls(conv);
        const pro = unpriced ? null : estTurn({ wire: wire, history: history, files: files, model: model, web: web, pricing: pricing,
            calls: calls, agent: repoTask, repos: repoCount, size: reads, summary: summary, jobs: repoCount ? repoJobs() : null,
            sizes: repoCount ? repoSizes(attached) : null, done: options && options.done });
        if (pro) {
            return { tier: 'pro', low: pro.low + extra, high: pro.high + extra, max: pro.max + extra, firm: (pro.firm == null ? pro.max : pro.firm) + extra,
                calls, parts: extra + 1, repoTask, metered: true, whole: pro.whole === true };
        }
        const size = String(text || '').length;
        const bump = size > 4000 ? 2 : size > 1200 ? 1 : 0;
        const base = (repoTask ? model.repoCredits : model.credits) || model.credits || 1;
        const worst = (repoTask ? model.repoMax : model.max) || model.max || base;
        const more = repoSteps(estBudgets(pricing).agent && estBudgets(pricing).agent.repo, repoCount);
        const lowScale = more ? more.low / more.low0 : 1;
        const highScale = more ? more.high / more.high0 : 1;
        const low = base * calls * lowScale + extra;
        const firm = Math.max(low, (worst + bump) * calls * highScale + extra);
        const look = web && !repoTask && model.looksUp === true ? estBudgets(pricing).webMore || {} : {};
        return { tier: 'pro', low, high: firm + base * (look.longCalls || 0), max: firm + base * (look.calls || 0), firm, calls,
            parts: extra + 1, repoTask, unpriced: unpriced };
    }

    function compactPlan(conv, pricing) {
        const c = estBudgets(pricing).compact;
        const CC = window.NymbotChanClient;
        if (!c || !conv || !CC || typeof CC.compactFor !== 'function') return null;
        const got = CC.compactFor({ threaded: !!conv.rootId, seed: conv.seed || null, messages: CC.storeRows(estMessages(conv)) },
            c.keep, c.maxRows);
        return { count: got.count, ready: got.count >= c.minRows, fold: got.fold, summary: got.summary };
    }

    function contextUse(text, settings, conv, options, pricing) {
        const b = estBudgets(pricing);
        const model = catalogModel(pickedModel(conv, settings), pricing);
        const tier = model ? 'pro' : 'standard';
        const chat = conv || {};
        const wire = wireTextFor(chat, text || '', options || {});
        const standing = wireTextFor(chat, '', {});
        const web = !!((settings && settings.webSearch) || (options && options.web));
        const size = contextSizeOf(chat, b);
        const sum = summaryOf(chat);
        const history = estHistory(chat);
        const win = estWindow(history, b, size);
        const media = estMedia(wire, win.kept, model, b);
        const video = b.video || {};
        const links = b.links || {};
        const recall = b.recall || {};
        const index = model && win.dropped ? Math.min(win.dropped, recall.indexMax || 0) * (recall.lineChars || 0) : 0;
        const files = historyFiles(chat, settings, Wire.bodyCost(wire), pricing).join('').length;
        const parts = {
            system: ((b.systemTokens && b.systemTokens[tier]) || 0) + (b.scaffoldTokens || 0),
            standing: estTokens(standing.length, b),
            summary: sum ? estTokens(estSummaryChars(chat, b), b) : 0,
            messages: estTokens(win.chars + index, b),
            files: estTokens(files, b),
            message: estTokens(Math.max(0, wire.length - standing.length), b),
            extras: media.images * (b.imageTokens || 0)
                + media.videos * (video.seconds || 0) * (video.tokensPerSecond || 0)
                + estLinks(wire, b, win.kept) * estTokens(links.chars || 0, b)
                + (web ? ((b.webTokens && b.webTokens[tier]) || 0) : 0)
        };
        const used = Object.keys(parts).reduce(function (n, k) { return n + parts[k]; }, 0);
        const own = !!(model && Number(model.context) > 0);
        const limit = own ? Number(model.context) : Number(pricing && pricing.standardContext) || 128000;
        return {
            parts: parts, used: used, limit: limit,
            percent: Math.max(0, Math.min(100, Math.round(used * 100 / limit))),
            kept: win.kept.length, outside: Math.max(0, estHistory(chat, true).length - win.kept.length),
            size: size, sizes: contextSizes(b), perToken: Number(b.charsPerToken) > 0 ? Number(b.charsPerToken) : 4,
            summary: sum, compact: compactPlan(chat, pricing)
        };
    }

    function estimateLine(est, amount) {
        const fmt = amount || function (v) { return String(v); };
        const pro = est.tier === 'pro';
        if (est.unpriced) {
            return pro ? t('— Pro credits (price unavailable right now)') : t('— Standard credits (price unavailable right now)');
        }
        if (!est.metered) {
            if (pro) {
                return fmt(est.low) === fmt(est.high)
                    ? t('About {n} Pro credits', { n: fmt(est.low) })
                    : t('About {low}–{high} Pro credits', { low: fmt(est.low), high: fmt(est.high) });
            }
            return est.low === 1 ? t('1 Standard credit') : t('{n} Standard credits', { n: fmt(est.low) });
        }
        const top = Number(est.max) || 0;
        const low = fmt(est.low);
        const high = fmt(est.high);
        const max = fmt(top >= 1 ? Math.ceil(top) : top);
        const same = low === high;
        if (max === high) {
            if (pro) {
                return same ? t('About {n} Pro credits', { n: low }) : t('About {low}–{high} Pro credits', { low, high });
            }
            return same ? t('{n} Standard credits', { n: low }) : t('About {low}–{high} Standard credits', { low, high });
        }
        if (pro) {
            return same
                ? t('About {n} Pro credits (up to {max})', { n: low, max })
                : t('About {low}–{high} Pro credits (up to {max})', { low, high, max });
        }
        return same
            ? t('About {n} Standard credits (up to {max})', { n: low, max })
            : t('About {low}–{high} Standard credits (up to {max})', { low, high, max });
    }

    const Chat = {
        onStatus: null,
        controller: null,

        _say(text) { if (this.onStatus) this.onStatus(text); },

        abort() {
            if (this.controller) {
                try { this.controller.abort(); } catch (_) { }
                this.controller = null;
                return true;
            }
            return false;
        },

        /// Assembled exactly as `send` does, so the composer can price a message before committing it.
        wireTextFor(conv, text, options) {
            return wireTextFor(conv, text, options || {});
        },

        wireCost(conv, text, options) {
            const used = Wire.bodyCost(wireTextFor(conv, text, options || {}));
            const max = Wire.LONG_MAX;
            return { used, max, over: Math.max(0, used - max) };
        },

        overLimitMessage,
        repoNeedsPro,
        partSurcharge,

        async send(conv, text, settings, options) {
            if (conv && conv.support) throw new Error(t('Support messages go to the developer, not to Nymbot.'));
            const opts = options || {};
            const say = (line) => {
                if (typeof opts.onStatus === 'function') opts.onStatus(line);
                else this._say(line);
            };
            const anon = !!conv.anon;
            const payer = anon ? Anon.bind(conv) : null;
            if (anon && !payer) {
                throw new Error(t('This chat is anonymous, but no throwaway key could be used on this device, so nothing was sent.'));
            }
            const signer = anon ? Anon.signer(payer) : null;
            const repos = reposFor(conv);
            if (repos.length && !opts.replay) this.cleanupSoon(conv);
            const ghost = !!conv.ephemeral;
            const viaChan = await this.channelFor(conv, opts, payer);
            let prepared = opts.replay && opts.replay.extra && (!viaChan || opts.replay.rumor) ? opts.replay : null;
            if (!prepared) prepared = await this.prepare(conv, text, settings, opts, { anon, payer, repos, ghost, chan: viaChan });
            const extra = Object.assign({}, prepared.extra);
            const runs = validRuns(opts.maxRuns != null ? opts.maxRuns : (anon ? null : settings && settings.maxRuns));
            if (runs) extra.maxRuns = runs;
            else delete extra.maxRuns;
            const replay = { extra: Object.assign({}, extra), msgId: prepared.msgId, isFresh: prepared.isFresh, partWraps: prepared.partWraps, rumor: prepared.rumor || null, rumors: prepared.rumors || null, text: prepared.text || null };
            if (typeof opts.onTurn === 'function') {
                const chanRun = viaChan ? ((window.NymbotChanClient.splitToken(opts.resume || '') || {}).run || (prepared.rumor ? window.NymbotChanClient.runOf(prepared.rumor) : null)) : null;
                try { opts.onTurn(extra.eventId, signer, { msgId: prepared.msgId, replay, chanRun }); } catch (_) { }
            }

            const controller = opts.controller || new AbortController();
            const ownsController = !opts.controller;
            if (ownsController) this.controller = controller;
            const stoppedErr = () => {
                const err = new Error(t('Stopped.'));
                err.name = 'AbortError';
                err.stopped = true;
                return err;
            };
            const fail = (err, data) => {
                if (data && data.checkpoint) {
                    try { this.rememberBranches(conv, data.checkpoint); } catch (_) { }
                    err.checkpoint = data.checkpoint;
                }
                err.eventId = extra.eventId;
                err.msgId = prepared.msgId;
                err.replay = replay;
                if (data && HEX64.test(String(data.replyTo || ''))) err.replyTo = data.replyTo;
                return err;
            };
            let status, data;
            if (viaChan) {
                const release = await Api.holdSlot(controller.signal, opts.onSlot, signer && signer.pubkey ? signer.pubkey : '');
                try {
                    if (release) ({ status, data } = await this.chanSend(conv, prepared, extra, opts, viaChan, controller, settings));
                } finally {
                    if (release) release();
                    if (ownsController && this.controller === controller) this.controller = null;
                }
                if (!release || controller.signal.aborted) throw fail(stoppedErr(), data);
                if (data && data.lost) {
                    const err = fail(new Error(t('Nymbot could not finish that one. Try again; it will not be charged twice.')));
                    err.late = true;
                    throw err;
                }
            } else try {
                let waited = 0;
                let late = false;
                for (;;) {
                    let res = await Api.call('pm', extra, {
                        timeout: C.pmTimeoutMs,
                        signer,
                        controller,
                        onSlot: opts.onSlot
                    });
                    if (res.aborted || controller.signal.aborted) throw fail(stoppedErr());
                    const dropped = !res.status && !res.aborted && !res.timedOut && navigator.onLine !== false;
                    if ((res.data && res.data.pending) || res.timedOut || dropped) {
                        late = true;
                        say(t('Still working on that one…'));
                        if (typeof opts.onClaiming === 'function') { try { opts.onClaiming(true); } catch (_) { } }
                        res = await this.claim(extra, { signer, controller, onSlot: opts.onSlot });
                        if (controller.signal.aborted) throw fail(stoppedErr());
                        if (typeof opts.onClaiming === 'function') { try { opts.onClaiming(false); } catch (_) { } }
                    }
                    ({ status, data } = res);
                    if (status === 426 && data && data.code === 'channel-required') {
                        const cc = chan();
                        if (cc) cc.markOffered();
                    }
                    if (data && data.lost) {
                        const err = fail(new Error(t('Nymbot could not finish that one. Try again; it will not be charged twice.')));
                        err.late = true;
                        if (data.resumable && data.resumeToken) {
                            err.resumeToken = data.resumeToken;
                            err.resumable = true;
                            err.failed = true;
                        }
                        throw err;
                    }
                    if (data && data.runCap === true) break;
                    const failed = status >= 400 || !data || !!data.error;
                    if (!late && failed && !(data && data.noCredits) && waited < BUSY_WAITS.length
                        && Api.busy(status, data) && !controller.signal.aborted) {
                        const wait = BUSY_WAITS[waited++];
                        say(t('Too many requests just now — waiting {n} seconds rather than asking again straight away.',
                            { n: Math.round(wait / 1000) }));
                        await pause(wait, controller.signal);
                        if (controller.signal.aborted) throw fail(stoppedErr());
                        continue;
                    }
                    break;
                }
            } finally {
                if (ownsController && this.controller === controller) this.controller = null;
            }

            if (data && data.runCap === true) {
                const err = fail(new Error(data.error || t('The request failed.')), data);
                err.runCap = true;
                err.freeCap = data.free === true;
                err.running = Number(data.running) || 0;
                err.limit = Number(data.limit) || 0;
                err.ceiling = Number(data.ceiling) || 0;
                err.reserve = data.reserve && typeof data.reserve === 'object' ? data.reserve : null;
                err.balance = Number(data.balance) || 0;
                throw err;
            }
            if (data && data.noCredits) {
                const err = fail(new Error(data.error
                    || (data.pro ? t('You are out of Pro credits.') : t('You are out of credits.'))), data);
                err.noCredits = true;
                err.pro = !!data.pro;
                err.balance = data.balanceCredits != null
                    ? data.balanceCredits : (data.balance || 0);
                err.balanceCredits = data.balanceCredits;
                err.free = data.free || null;
                err.team = !!data.team;
                err.required = Number(data.required) || 0;
                if (data.resumable && data.resumeToken) {
                    err.resumeToken = data.resumeToken;
                    err.resumable = true;
                }
                throw err;
            }
            if (status >= 400 || !data || data.error) {
                const err = fail(new Error((data && data.error) || t('The request failed.')), data);
                if (!status && data && data.offline) err.offline = true;
                if (data && data.team) err.team = true;
                if (data && data.capExceeded) {
                    err.capExceeded = true;
                    err.required = Number(data.required) || 0;
                    err.pro = !!data.pro;
                }
                if (data && data.resumable && data.resumeToken) {
                    err.resumeToken = data.resumeToken;
                    err.resumable = true;
                    err.failed = data.failed === true || (status !== 502 && status !== 504 && !Api.busy(status, data));
                }
                if (data && data.retryable) err.retryable = true;
                if (data && data.resumeExpired) err.resumeExpired = true;
                if (data && data.pendingInvalid) err.pendingInvalid = String(data.pendingInvalid);
                if (data && data.priceUnavailable) err.priceUnavailable = true;
                throw err;
            }
            return this.settle(conv, data, {
                anon, payer, ghost, repos, isFresh: prepared.isFresh, eventId: extra.eventId,
                msgId: prepared.msgId, partWraps: prepared.partWraps || []
            });
        },

        channel() { return chan(); },

        async chanData(conv, wrap) {
            const key = chanKey(conv, null);
            const opened = key ? await key.open(wrap) : null;
            if (!opened || !opened.rumor || !opened.seal) return null;
            const run = window.NymbotChannel.readRunRumor(opened.rumor, { botPk: C.botPubkey, userPk: key.pubkey, seal: opened.seal });
            return window.NymbotChanClient.dataOf({ phase: run.phase, wrap, info: {}, opened: { seal: opened.seal, rumor: opened.rumor, run } });
        },

        async steerChan(conv, run, text, sealed) {
            const cc = chan();
            if (!cc || !(cc.offered() || sealed === true)) return false;
            const key = chanKey(conv || {}, null);
            return key ? cc.steerFrom(key, run, String(text || '')) : false;
        },

        async runSealed(conv, run, sealed) {
            const cc = chan();
            const key = cc ? chanKey(conv || {}, null) : null;
            return key ? cc.openSealed(key, run, sealed).catch(() => null) : null;
        },

        chanReady() {
            const cc = chan();
            if (!cc) return Promise.resolve(false);
            if (cc.offered()) return Promise.resolve(true);
            if (!chanProbe) {
                const key = chanKey({}, null);
                const probe = key ? Promise.resolve().then(() => cc.channel(key)).catch(() => null).then(() => cc.offered()) : Promise.resolve(false);
            chanProbe = probe;
            probe.then((ok) => { if (!ok && chanProbe === probe) chanProbe = null; });
            }
            return chanProbe;
        },

        chanJob(conv) {
            const cc = chan();
            if (!cc || !cc.offered()) return null;
            const key = chanKey(conv || {}, null);
            return { pq: key && key.pq ? key.pq : null };
        },

        warm(conv) {
            const cc = chan();
            if (!cc || !conv || conv.support) return;
            const key = chanKey(conv, null);
            if (key) cc.warm(key);
            if (window.NymbotChanClient.pullAllowed(conv)) pullFresh();
            if (cc.offered()) recoverStored(conv, null);
        },

        prewarm(conv, m) {
            const cc = chan();
            const CC = window.NymbotChanClient;
            if (!cc || !conv || conv.support || !cc.offered()) return;
            const token = m ? ((m.proposal && m.proposal.token) || (m.pendingTool && m.pendingTool.token) || (m.ask && m.ask.token) || '') : '';
            if (token && !CC.splitToken(String(token))) return;
            if (CC.pullAllowed(conv)) pullFresh();
            recoverStored(conv, null);
        },

        async storedData(conv, run) {
            const cc = chan();
            if (!cc || !conv || !run) return null;
            const key = chanKey(conv, conv.anon ? Anon.forConv(conv) : null);
            return key ? cc.claimed(key, run) : null;
        },

        async storedReply(conv, run, hooks) {
            const cc = chan();
            if (!cc || !conv || !run) return null;
            const payer = conv.anon ? Anon.forConv(conv) : null;
            const key = chanKey(conv, payer);
            if (!key) return null;
            const fin = await cc.stored(key, run, hooks);
            if (fin && fin.running) return { running: true };
            if (!fin || fin.error) return null;
            const res = chanResult(fin);
            if (res.status !== 200 || !res.data) return null;
            return this.settle(conv, res.data, {
                anon: !!conv.anon, payer, ghost: !!conv.ephemeral, repos: reposFor(conv), isFresh: false,
                eventId: run, msgId: run, partWraps: []
            });
        },

        async compact(conv, settings) {
            const failed = t('Compacting did not finish. Try again.');
            if (!conv || conv.support) return { ok: false, error: failed };
            const plan = compactPlan(conv, window.NymbotUI && window.NymbotUI.models);
            if (!plan || !plan.ready) return { ok: false, error: t('There is not enough to compact yet.') };
            const anon = !!conv.anon;
            const payer = anon ? Anon.bind(conv) : null;
            if (anon && !payer) return { ok: false, error: failed };
            const key = await this.channelFor(conv, {}, payer);
            const cc = chan();
            if (!key || !cc) return { ok: false, error: t('Compacting is not available right now. Try again in a moment.') };
            const senderPubkey = anon ? Anon.sender(payer).pubkey : Identity.pubkey;
            const bare = Wire.rumor('compact', C.botPubkey, conv.rootId, Wire.sharedId(), senderPubkey, null);
            const rumor = Object.assign({}, bare, { id: window.NostrTools.getEventHash(bare) });
            const opts = { compact: true };
            const model = pickedModel(conv, settings);
            if (model) opts.proModel = model.key;
            let fin;
            try {
                fin = await cc.turn(key, {
                    rumor: rumor, rumors: null, history: [], summary: plan.summary, fold: plan.fold, attachments: [], pq: key.pq, opts: opts
                }, {});
            } catch (e) {
                return { ok: false, error: failed };
            }
            const res = chanResult(fin);
            const data = res.data || {};
            const sum = data.chanSummary;
            if (res.status !== 200 || !sum || typeof sum.text !== 'string' || !sum.text) {
                return { ok: false, error: res.status && data.error ? data.error : failed, noCredits: !!data.noCredits };
            }
            return { ok: true, summary: { text: sum.text, upto: Number(sum.upto) || 0 }, pro: !!data.pro };
        },

        async channelFor(conv, opts, payer) {
            const cc = chan();
            if (!cc) return null;
            if (opts.resume && !window.NymbotChanClient.splitToken(opts.resume)) return null;
            const key = chanKey(conv, payer);
            if (!key) return null;
            if (cc.offered()) return key;
            try {
                await cc.channel(key);
                return key;
            } catch (e) {
                if (cc.offered()) return key;
                return null;
            }
        },

        async chanSend(conv, prepared, extra, opts, key, controller, settings) {
            const cc = chan();
            const CC = window.NymbotChanClient;
            const token = CC.splitToken(opts.resume || '');
            const turnOpts = chanOpts(extra);
            let fin;
            try {
                if (token) {
                    const pa = opts.pendingAnswer && typeof opts.pendingAnswer === 'object' ? opts.pendingAnswer : null;
                    let then = null;
                    if (pa && pa.decision) then = { approve: true, body: { kind: 'plan', id: String(pa.id || ''), ok: pa.decision === 'approve', decision: String(pa.decision), edits: pa.edits || null } };
                    else if (pa) then = { body: { q: String(pa.id || ''), answer: pa.skipped ? [] : pa.answers, text: prepared.text || (prepared.rumor ? prepared.rumor.content : '') } };
                    else if (opts.runApprove || opts.runDecline) then = { approve: true, body: { kind: 'tool', id: String(opts.runApprove || opts.runDecline), ok: !!opts.runApprove } };
                    else if (opts.mcpApprove || opts.mcpDecline) then = { approve: true, body: { kind: 'connector', id: String(opts.mcpApprove || opts.mcpDecline), ok: !!opts.mcpApprove } };
                    fin = await cc.resume(key, opts.resume, then, turnOpts, key.pq, { signal: controller.signal });
                } else {
                    await CC.preTurn({ anon: !CC.pullAllowed(conv), fresh: prepared.isFresh, pull: pullFresh, fetch: () => recoverStored(conv, prepared.msgId), open: () => cc.channel(key), cap: CC.PULL_CAP_MS });
                    const sent = prepared.text != null ? Wire.bodyCost(prepared.text) : (prepared.rumors || [prepared.rumor]).filter(Boolean).reduce((n, r) => n + Wire.bodyCost(String(r.content || '')), 0);
                    const h = prepared.isFresh ? { history: [], fold: [], summary: null } : chanHistory(conv, prepared.msgId, historyRoom(conv, settings, sent, null));
                    fin = await cc.turn(key, {
                        rumor: prepared.rumor, rumors: prepared.rumors, history: h.history, summary: h.summary, fold: h.fold, attachments: [], pq: key.pq, opts: turnOpts
                    }, { signal: controller.signal });
                }
            } catch (e) {
                return { status: 0, data: { error: (e && e.said) || chanFailText(e && e.code), retryable: true, chanFailed: (e && e.code) || 'dead' } };
            }
            return chanResult(fin);
        },

        async prepare(conv, text, settings, opts, ctx) {
            if (!PQ.botKey && !ctx.chan) { try { await PQ.resolveBot(); } catch (_) { } }
            const { anon, payer, repos, ghost } = ctx;
            const sender = anon ? Anon.sender(payer) : null;
            const senderPubkey = anon ? sender.pubkey : Identity.pubkey;
            const payerKem = anon ? Anon.kem(payer) : null;
            const selfKemPk = anon
                ? (payerKem ? payerKem.publicKey : null)
                : (Identity.rootLocked || !Identity._kem ? null : Identity.kemPk);
            const attachments = opts.attachments || [];
            const isFresh = opts.fresh === true || /^\s*!\s*\S/.test(text);
            const wireText = wireTextFor(conv, text, opts);
            if (!window.NymLongText.check(wireText).ok) {
                throw new Error(overLimitMessage(wireText));
            }
            const bodies = Wire.split(wireText);
            const botKem = PQ.botKey ? PQ.botKey.pk : null;
            const msgId = Wire.sharedId();
            if (typeof opts.onStep === 'function') {
                try { opts.onStep({ kind: 'stage', stage: 'encrypting', local: true }); } catch (_) { }
            }
            const partIds = [];
            const partWraps = [];
            const partRumors = [];
            let wrap = null;
            for (let i = 0; i < bodies.length; i++) {
                const rumor = Wire.rumor(bodies[i], C.botPubkey, conv.rootId, msgId, senderPubkey,
                    bodies.length > 1 ? { index: i + 1, of: bodies.length } : null);
                partRumors.push(rumor);
                if (!ctx.chan) {
                    wrap = await Wire.wrap(rumor, C.botPubkey, botKem, sender);
                    Relays.publish(wrap, 5000);
                    partIds.push(wrap.id);
                    partWraps.push(wrap);
                }
                if (!ghost) {
                    try {
                        const selfWrap = await Wire.wrap(rumor, senderPubkey, selfKemPk, sender);
                        Relays.publish(selfWrap, 3000);
                    } catch (_) { }
                }
            }

            const model = pickedModel(conv, settings);
            const media = conv.frozenModel || conv.modelPin ? (conv.mediaModel || null) : (conv.mediaModel || settings.mediaModel);
            const chanRun = ctx.chan ? ((window.NymbotChanClient.splitToken(opts.resume || '') || {}).run || msgId) : null;
            const extra = {
                eventId: ctx.chan ? chanRun : wrap.id,
                wrap,
                fresh: isFresh,
                followUps: true,
                draft: true,
                ask: true,
                lang: window.NymbotI18n.choice
            };
            if (ctx.chan) delete extra.wrap;
            if (!isFresh && !ctx.chan) {
                const handed = heldHistory(conv.id, Store.thread(conv.id));
                if (handed.length) extra.history = handed;
            }
            if (partIds.length > 1) {
                extra.parts = partIds;
                extra.wraps = partWraps;
            }
            if (opts.resume) extra.resume = opts.resume;
            if (opts.pendingAnswer && typeof opts.pendingAnswer === 'object') extra.pendingAnswer = opts.pendingAnswer;
            if (!anon && opts.background && typeof opts.background === 'object') extra.background = opts.background;
            if (Number(opts.maxCost) > 0) extra.maxCost = Number(opts.maxCost);
            if (Number(opts.budget) > 0 && Number.isFinite(Number(opts.budget))) extra.budget = Number(opts.budget);
            const proTurn = !!(model || (media && media.proKey));
            const connectors = window.NymbotConnectors && !conv.anon && proTurn && (!opts.research || opts.team)
                ? window.NymbotConnectors.payloadFor(conv) : [];
            if (connectors.length) extra.mcp = connectors;
            if (opts.mcpApprove) extra.mcpApprove = opts.mcpApprove;
            if (opts.mcpDecline) extra.mcpDecline = opts.mcpDecline;
            const announcement = anon ? Anon.announcement(payer) : PQ.selfAnnouncement;
            if (announcement) extra.pqAnnouncement = announcement;
            else if (!anon && (Identity.rootLocked || !PQ.selfKeys())) extra.pqClassical = true;
            if (settings.webSearch || opts.web) extra.web = true;
            if (attachments.length) {
                extra.attachments = attachments.map(a => ({
                    kind: a.kind, name: a.name, mime: a.mime, size: a.size,
                    ...(a.kind === 'image' ? { dataUrl: a.dataUrl } : {})
                }));
            }
            if (!model && media && media.proKey) extra.proModel = media.proKey;
            if (model) {
                extra.proModel = model.key;
                const effort = effortOf(conv);
                if (effort !== 'normal' && !repos.length && !connectors.length) extra.effort = effort;
            }
            const reads = contextSizeOf(conv, estBudgets(window.NymbotUI && window.NymbotUI.models));
            if (reads !== 'standard') extra.context = reads;
            if (model) {
                if (repos.length) {
                    extra.git = repoPayload(repos[0]);
                    extra.repos = repos.map(repoPayload);
                    if (conv.serverRuns || opts.serverRuns) extra.serverRuns = true;
                    if (opts.runApprove) extra.runApprove = opts.runApprove;
                    if (opts.runDecline) extra.runDecline = opts.runDecline;
                }
                else if (conv.archive && conv.archive.id) extra.archive = { id: String(conv.archive.id), name: String(conv.archive.name || '') };
                if (opts.research) extra.research = opts.research;
                if (opts.team) extra.team = opts.team;
            }
            extra.policy = policyFor(conv, anon ? null : settings);
            if (opts.forkOf && typeof opts.forkOf === 'object' && HEX64.test(String(opts.forkOf.before || ''))) {
                extra.forkOf = { thread: String(opts.forkOf.thread || ''), before: String(opts.forkOf.before) };
            }
            if (opts.runKind === 'compare') extra.runKind = 'compare';
            const rumors = ctx.chan ? partRumors.map(r => Object.assign({}, r, { id: window.NostrTools.getEventHash(r) })) : null;
            const rumor = rumors ? rumors[0] : null;
            return { extra, msgId, isFresh, partWraps, rumor, rumors, text: wireText, pq: ctx.chan ? ctx.chan.pq : null };
        },

        async claim(extra, opts) {
            const options = opts || {};
            const controller = options.controller;
            const waits = Array.isArray(this.CLAIM_WAITS) && this.CLAIM_WAITS.length ? this.CLAIM_WAITS : [3000];
            const began = Date.now();
            let step = 0;
            let resent = false;
            while (!(controller && controller.signal.aborted) && Date.now() - began < CLAIM_MS) {
                const base = waits[Math.min(step, waits.length - 1)];
                const wait = (step < waits.length ? base : Math.min(60000, base * Math.pow(2, step - waits.length + 1)))
                    + Api.jitterMs(Math.round(base / 4));
                step++;
                await pause(wait, controller ? controller.signal : null);
                if (controller && controller.signal.aborted) break;
                const res = await Api.claimRun(extra.eventId, { signer: options.signer, controller });
                if (res.aborted) break;
                if (res.status === 200 && res.data && !res.data.pending && !res.data.unknown) return res;
                if (res.status === 202 || (res.data && res.data.pending)) continue;
                if (res.status === 404 && res.data && res.data.unknown) return { status: 0, data: { lost: true } };
                if (res.status === 0 && !res.timedOut) continue;
                if (res.status === 400 || res.status === 403 || res.status === 405) {
                    if (resent) continue;
                    const again = await Api.call('pm', extra, { timeout: C.pmTimeoutMs, signer: options.signer, controller, onSlot: options.onSlot });
                    if (again.aborted) break;
                    if (again.data && again.data.pending) { resent = true; continue; }
                    if (again.timedOut) continue;
                    return again;
                }
                if (res.status >= 400) return res;
            }
            if (controller && controller.signal.aborted) return { status: 0, aborted: true, data: { error: t('Stopped.') } };
            return { status: 0, data: { lost: true } };
        },

        async settle(conv, data, ctx) {
            const { anon, payer, ghost } = ctx;
            if (!data.event) throw new Error(t('Nymbot sent no reply.'));
            const handedOff = data.handedOff === true && !!data.background;
            if (!ghost && !handedOff) {
                Relays.publish(data.event, 3000);
                if (data.selfEvent && /^[0-9a-f]{64}$/i.test(data.selfEvent.id || '')) {
                    Relays.publish(data.selfEvent, 3000);
                }
            }
            const opened = data.chanOpened ? data.chanOpened : anon
                ? await this.openReply(data.event, payer)
                : await Wire.unwrapBot(data.event, null);
            if (!opened || !opened.rumor) throw new Error(t('Nymbot replied, but this device could not decrypt it.'));

            if (!ctx.isFresh && ctx.eventId) {
                const ids = Store.thread(conv.id);
                if (!ids.includes(ctx.eventId)) {
                    ids.push(ctx.eventId);
                    if (data.selfEvent && data.selfEvent.id && !handedOff) ids.push(data.selfEvent.id);
                    Store.setThread(conv.id, ids);
                }
                holdWraps(conv.id, (ctx.partWraps || []).concat(data.selfEvent && !handedOff ? [data.selfEvent] : []));
            }

            if (conv.seed) Store.updateConversation(conv.id, { seed: null, silent: true });

            const split = splitThinking(opened.rumor.content || '');
            const Ask = window.NymbotAsk;
            const took = Ask ? Ask.take(split.body) : { text: split.body, ask: null };
            if (took.ask) split.body = took.text;
            const Plan = window.NymbotPlan;
            const proposed = Plan ? Plan.take(split.body) : { text: split.body, plan: null };
            if (proposed.plan) split.body = proposed.text;
            const link = linkOf(opened.rumor, data);
            if (data.checkpoint) {
                try { this.rememberBranches(conv, data.checkpoint); } catch (_) { }
            }
            const res = {
                reply: split.body,
                wireId: HEX64.test(String(data.event.id || '')) ? String(data.event.id).toLowerCase() : null,
                thinking: split.thinking,
                cost: data.costCredits != null ? data.costCredits : (data.cost || 0),
                balance: typeof data.balance === 'number' ? data.balance : null,
                balanceCredits: typeof data.balanceCredits === 'number'
                    ? data.balanceCredits : null,
                dustMilli: typeof data.dustMilli === 'number' ? data.dustMilli : 0,
                pro: !!data.pro,
                modelCalls: data.modelCalls || 1,
                jobCalls: data.job && Number(data.job.calls) > 0 ? Math.floor(Number(data.job.calls)) : 0,
                lowBalance: !!data.lowBalance,
                truncated: !!data.truncated,
                failed: data.failed === true,
                capStopped: !!data.capStopped,
                checkpoint: data.checkpoint || null,
                pendingTool: data.pendingTool && data.pendingTool.kind !== 'question' && data.pendingTool.kind !== 'plan' ? data.pendingTool : null,
                staged: data.staged && typeof data.staged === 'object' ? data.staged : null,
                stalled: !!data.stalled,
                retryAfterMs: Number(data.retryAfterMs) || 0,
                resumeToken: data.resumeToken || null,
                nextReserve: data.nextReserve || 0,
                background: data.background && typeof data.background === 'object' && HEX64.test(String(data.background.runId || '')) && data.background.waiting !== true
                    ? { runId: String(data.background.runId), until: Number(data.background.until) || 0 } : null,
                handedOff,
                ask: Ask && took.ask ? Ask.record(took, data) : null,
                proposal: Plan && proposed.plan ? Plan.record(proposed, data) : null,
                research: !!data.research,
                taskType: data.taskType || null,
                modelLabel: data.modelLabel || null,
                modelKey: typeof data.proModel === 'string' ? data.proModel : null,
                sources: Array.isArray(data.sources) ? data.sources : null,
                team: data.team && typeof data.team === 'object' && Array.isArray(data.team.workers) ? data.team : null,
                followUps: followUpsOf(data.followUps),
                chanSummary: data.chanSummary && typeof data.chanSummary.text === 'string' ? data.chanSummary : null,
                steerOffer: steerOfferOf(data.steerOffer),
                serverRuns: Array.isArray(data.serverRuns) && data.serverRuns.length ? data.serverRuns : null,
                serverRunCredits: Number(data.serverRunCredits) > 0 ? Number(data.serverRunCredits) : 0,
                actions: actionsOf(data.actions),
                free: data.free || null,
                repos: (ctx.repos || []).map(r => r.repo),
                stopped: data.stopped === true,
                steerMissed: Array.isArray(data.steerMissed) ? data.steerMissed.filter(id => typeof id === 'string' && /^[0-9a-f]{24}$/.test(id)) : [],
                plan: planOf(data.plan),
                replyTo: link.replyTo,
                askedId: link.askedId,
                msgId: ctx.msgId || null,
                eventId: ctx.eventId
            };
            try { noteRepoWork(conv, data, res, window.NymbotUI && window.NymbotUI.models); } catch (_) { }
            return res;
        },

        async claimStored(conv, eventId, opts) {
            const options = opts || {};
            const anon = !!conv.anon;
            const payer = anon ? Anon.forConv(conv) : null;
            const signer = payer ? Anon.signer(payer) : null;
            const cc = chan();
            const key = cc && cc.live(eventId) ? chanKey(conv, payer) : null;
            const res = key
                ? chanResult(await cc.join(key, eventId, { signal: options.controller ? options.controller.signal : null }))
                : await this.claim({ eventId }, { signer, controller: options.controller });
            if (res.aborted) {
                const err = new Error(t('Stopped.'));
                err.name = 'AbortError';
                err.stopped = true;
                throw err;
            }
            if (!res.data || res.data.lost || res.status !== 200) {
                const err = new Error(t('Nymbot could not finish that one. Try again; it will not be charged twice.'));
                err.late = true;
                err.eventId = eventId;
                throw err;
            }
            return this.settle(conv, res.data, {
                anon, payer, ghost: !!conv.ephemeral, repos: reposFor(conv), isFresh: !!options.isFresh,
                eventId, msgId: options.msgId || null, partWraps: []
            });
        },

        /// Each model runs on its own thread so neither sees the other; two replies, two charges.
        async compare(conv, text, settings, models, options) {
            const opts = options || {};
            const runs = models.filter(Boolean).map(model => ({
                model,
                scratch: Object.assign({}, conv, {
                    id: 'cmp-' + Store.uid(),
                    rootId: Hex.hex(crypto.getRandomValues(new Uint8Array(32))),
                    proModel: model,
                    seed: opts.seed || conv.seed || null
                })
            }));
            if (runs.length < 2) throw new Error(t('Pick two models to compare.'));

            const controller = opts.controller || new AbortController();
            if (!opts.controller) this.controller = controller;
            let settled;
            try {
                settled = await Promise.allSettled(runs.map(r => this.send(
                    r.scratch, text, settings,
                    {
                        attachments: opts.attachments || [], quote: opts.quote, controller,
                        maxCost: opts.maxCost || null,
                        runKind: 'compare',
                        fresh: true
                    }
                )));
            } finally {
                if (this.controller === controller) this.controller = null;
                for (const r of runs) Store.dropThread(r.scratch.id);
            }

            return runs.map((r, i) => ({
                model: r.model,
                ok: settled[i].status === 'fulfilled',
                result: settled[i].status === 'fulfilled' ? settled[i].value : null,
                error: settled[i].status === 'rejected'
                    ? ((settled[i].reason && settled[i].reason.message) || t('The request failed.'))
                    : null
            }));
        },

        onProgress(eventId, fn) {
            const cc = chan();
            return cc && typeof cc.watch === 'function' ? cc.watch(eventId, fn) : () => { };
        },

        /// Advisory: a failure returns nothing rather than disturbing the turn.
        async progress(eventId, after, opts) {
            const options = opts || {};
            const cc = options.run ? null : chan();
            const held = cc ? cc.progress(eventId) : null;
            if (held || (cc && cc.holds(eventId))) {
                const got = held || { steps: [], draft: null, plan: null };
                if (typeof options.onDraft === 'function' && got.draft && got.draft.seq > (options.draftAfter || 0)) options.onDraft(got.draft);
                const plan = planOf(got.plan);
                if (typeof options.onPlan === 'function' && plan) options.onPlan(plan);
                return got.steps.filter(x => x && x.n > (after || 0));
            }
            try {
                const ask = options.run
                    ? { run: eventId, leg: options.leg || undefined, after: after || 0, draftAfter: options.draftAfter || 0 }
                    : { eventId, after: after || 0, draftAfter: options.draftAfter || 0 };
                const res = await Api.call('pm-progress', ask, { timeout: 8000, signer: options.signer || null });
                const data = res && res.status === 200 && res.data && typeof res.data === 'object' ? res.data : null;
                if (!data) return [];
                if (options.run && typeof options.onLeg === 'function') {
                    options.onLeg(data && HEX64.test(String(data.leg || '')) ? String(data.leg).toLowerCase() : null);
                }
                if (options.run && data && data.stalled === true && typeof options.onStall === 'function') options.onStall();
                const draft = data && data.draft;
                if (typeof options.onDraft === 'function' && draft && typeof draft.text === 'string'
                    && Number(draft.seq) > 0) {
                    options.onDraft({ text: draft.text, seq: Number(draft.seq) });
                }
                const plan = planOf(data && data.plan);
                if (typeof options.onPlan === 'function' && plan) options.onPlan(plan);
                return Array.isArray(data && data.steps) ? data.steps : [];
            } catch (_) {
                return [];
            }
        },

        titleFor,
        splitThinking,
        policyFor,
        planOf,
        linkOf,
        validRuns,
        CLAIM_WAITS: [3000, 6000, 12000, 24000, 48000, 60000],
        followUpsOf,
        actionsOf,
        reposFor,
        repoPayload,
        connectorsFor,
        workspaceFor,
        botFor,
        knowledgeBlock,
        chunkFile,
        rankChunks,

        async openReply(event, identity) {
            for (const recipient of Anon.openers(identity, event)) {
                try {
                    const opened = await Wire.unwrapBot(event, recipient);
                    if (opened && opened.rumor) return opened;
                } catch (_) { }
            }
            return null;
        },

        /// Reverts each written path to the pre-run commit; history is kept and no model is charged.
        async revertMarks(conv, marks) {
            const repos = reposFor(conv);
            const out = [];
            const sent = [];
            for (const mark of marks || []) {
                const repo = repos.find(r => r.repo === mark.repo);
                const row = { repo: mark.repo, branch: mark.branch || '', mark };
                out.push(row);
                if (!repo) { row.error = t('That repository is no longer connected.'); continue; }
                if (!repo.allowWrites) { row.error = t('Writes are off for that repository.'); continue; }
                sent.push({
                    row,
                    entry: {
                        git: repoPayload(repo),
                        checkpoint: {
                            repo: mark.repo,
                            provider: mark.provider || '',
                            host: mark.host || '',
                            branch: mark.branch,
                            baseSha: mark.baseSha,
                            paths: mark.paths || [],
                            branches: mark.branches || [],
                            pulls: mark.pulls || []
                        }
                    }
                });
            }
            if (!sent.length) return out;
            const anon = !!conv.anon;
            const signer = anon ? Anon.signer(Anon.forConv(conv)) : null;
            const { status, data } = await Api.call('pm-revert', { marks: sent.map(x => x.entry) }, { signer });
            if (status >= 400 || !data || data.error || !Array.isArray(data.results)) {
                throw new Error((data && data.error) || t('Could not put that back.'));
            }
            sent.forEach((x, i) => {
                const got = data.results[i] || { error: t('Could not put that back.') };
                Object.assign(x.row, {
                    restored: got.restored || [], deleted: got.deleted || [], failed: got.failed || [],
                    error: got.error || ''
                });
            });
            return out;
        },

        ownerOf(conv) {
            if (!conv || !conv.anon) return null;
            const id = Anon.forConv(conv);
            return id ? id.pk : null;
        },

        rememberBranches(conv, mark) {
            const GitRun = window.NymbotGitRun;
            const jobs = GitRun.jobsOf(mark);
            if (!jobs.length) return 0;
            const repos = reposFor(conv);
            const owner = this.ownerOf(conv);
            let n = 0;
            for (const job of jobs) {
                const repo = repos.find(r => r.repo === job.repo);
                if (!repo || !job.sha) continue;
                const fresh = Store.repo(repo.id) || repo;
                Store.updateRepo(repo.id, { nymBranches: GitRun.remember(fresh.nymBranches, Object.assign({}, job, { owner })) });
                n++;
            }
            return n;
        },

        rememberBranchStep(step, conv, owner) {
            const GitRun = window.NymbotGitRun;
            if (!step || !GitRun.isJobBranch(step.branch) || !/^[0-9a-f]{40,64}$/i.test(String(step.sha || ''))) return false;
            const pool = conv ? reposFor(conv) : Store.repos();
            const repo = pool.find(r => r.repo === step.repo && r.allowWrites);
            if (!repo) return false;
            const fresh = Store.repo(repo.id) || repo;
            const had = (fresh.nymBranches || []).find(r => r.branch === step.branch);
            if (had && had.sha === step.sha) return false;
            const by = conv ? this.ownerOf(conv) : (owner !== undefined ? GitRun.ownerOf(owner) : (had ? GitRun.ownerOf(had.owner) : null));
            Store.updateRepo(repo.id, {
                nymBranches: GitRun.remember(fresh.nymBranches, {
                    branch: step.branch, base: step.base || (had && had.base) || '', sha: step.sha,
                    pull: had ? had.pull : null, owner: by
                }, had ? had.at : undefined)
            });
            return true;
        },

        async branchOp(conv, repoName, op, job) {
            const repo = reposFor(conv).find(r => r.repo === repoName);
            if (!repo) throw new Error(t('That repository is no longer connected.'));
            if (!repo.allowWrites) throw new Error(t('Writes are off for that repository.'));
            const anon = !!conv.anon;
            const signer = anon ? Anon.signer(Anon.forConv(conv)) : null;
            const { status, data } = await Api.call('git-branch', {
                git: repoPayload(repo),
                op,
                branch: job.branch,
                base: job.base || '',
                sha: job.sha || '',
                pull: job.pull && job.pull.number ? { number: job.pull.number } : null
            }, { signer });
            const out = data || {};
            if (status >= 400 || out.error) {
                const err = new Error(out.error || t('The forge could not be reached.'));
                err.conflict = !!out.conflict;
                err.moved = !!out.moved;
                err.gone = !!out.gone;
                err.unsupported = !!out.unsupported;
                err.merged = !!out.merged;
                err.notMerged = !!out.notMerged;
                err.paths = Array.isArray(out.paths) ? out.paths : [];
                err.pull = out.pull || null;
                throw err;
            }
            const GitRun = window.NymbotGitRun;
            const fresh = Store.repo(repo.id) || repo;
            if (op === 'delete') {
                Store.updateRepo(repo.id, { nymBranches: GitRun.forget(fresh.nymBranches, [job.branch]) });
            } else if (op === 'revert-pr') {
                if (GitRun.isJobBranch(out.branch)) {
                    Store.updateRepo(repo.id, { nymBranches: GitRun.remember(fresh.nymBranches, {
                        branch: out.branch, base: out.base || '', sha: out.sha || '', pull: out.pull || null, owner: this.ownerOf(conv)
                    }) });
                }
            } else if (op === 'close') {
                return out;
            } else if (out.sha && op === 'update') {
                Store.updateRepo(repo.id, { nymBranches: GitRun.remember(fresh.nymBranches, Object.assign({}, job, { sha: out.sha, pull: out.pull || job.pull, owner: this.ownerOf(conv) })) });
            } else if (out.pull) {
                const had = (fresh.nymBranches || []).find(r => r.branch === job.branch);
                if (had) Store.updateRepo(repo.id, { nymBranches: GitRun.remember(fresh.nymBranches, Object.assign({}, had, { pull: out.pull })) });
            }
            return out;
        },

        async cleanupBranches(repo, opts) {
            const options = opts || {};
            const GitRun = window.NymbotGitRun;
            const out = { deleted: [], gone: [], kept: [] };
            const all = (repo && Array.isArray(repo.nymBranches)) ? repo.nymBranches : [];
            if (!repo || !repo.allowWrites || !repo.token || !all.length) return out;
            const groups = new Map();
            for (const r of all) {
                const owner = GitRun.ownerOf(r && r.owner);
                if ('owner' in options && owner !== options.owner) continue;
                if (!groups.has(owner)) groups.set(owner, []);
                groups.get(owner).push(r);
            }
            let first = null;
            let sent = 0;
            let landed = 0;
            for (const [owner, rows] of groups) {
                const id = owner ? Anon.identity(owner) : null;
                if (owner && !id) continue;
                if (sent++) await Api.jitter();
                const list = rows.slice(-20);
                const { status, data } = await Api.call('git-branch', {
                    git: repoPayload(repo),
                    op: 'cleanup',
                    branches: list.map(r => ({ branch: r.branch, sha: r.sha, base: r.base, pull: r.pull, at: r.at }))
                }, { signer: id ? Anon.signer(id) : null });
                if (status >= 400 || !data || data.error) {
                    if (!first) first = new Error((data && data.error) || t('The forge could not be reached.'));
                    continue;
                }
                landed++;
                for (const k of ['deleted', 'gone', 'kept']) out[k] = out[k].concat(Array.isArray(data[k]) ? data[k] : []);
                const done = (data.deleted || []).concat(data.gone || []);
                const fresh = Store.repo(repo.id) || repo;
                if (done.length) Store.updateRepo(repo.id, { nymBranches: GitRun.forget(fresh.nymBranches, done) });
            }
            if (first && !landed) throw first;
            return out;
        },

        cleanupSoon(conv) {
            const now = Date.now();
            const owner = this.ownerOf(conv);
            if (conv.anon && !owner) return;
            this._cleaned = this._cleaned || {};
            for (const repo of reposFor(conv)) {
                if (!repo.allowWrites || !(repo.nymBranches || []).some(r => window.NymbotGitRun.ownerOf(r && r.owner) === owner)) continue;
                const key = repo.id + ':' + (owner || '');
                if (now - (this._cleaned[key] || 0) < CLEANUP_EVERY_MS) continue;
                this._cleaned[key] = now;
                this.cleanupBranches(repo, { owner }).catch(() => { });
            }
        },

        async applyStaged(conv, staged) {
            const repos = reposFor(conv);
            const repo = repos.find(r => r.repo === staged.repo);
            if (!repo) throw new Error(t('That repository is no longer connected.'));
            if (!repo.allowWrites) throw new Error(t('Writes are off for that repository.'));
            const anon = !!conv.anon;
            const signer = anon ? Anon.signer(Anon.forConv(conv)) : null;
            const { status, data } = await Api.call('git-apply', {
                git: repoPayload(repo),
                staged: {
                    repo: staged.repo,
                    branch: staged.branch,
                    baseSha: staged.baseSha || null,
                    message: staged.message || '',
                    files: staged.files || []
                }
            }, { signer });
            if (status >= 400 || !data || data.error) {
                const err = new Error((data && data.error) || t('Could not apply those changes.'));
                err.conflict = (data && data.conflict) || null;
                throw err;
            }
            return data;
        },

        estimateCredits,
        contextUse,
        contextSizeOf(conv) { return contextSizeOf(conv, estBudgets(window.NymbotUI && window.NymbotUI.models)); },
        summaryOf,
        CONTEXT_SIZES,
        historyCost,
        estimateLine,
        estTurn,
        keepRepoJob,
        keepRepoSizes,
        noteRepoWork,
        repoJobs,
        repoSizes,
        effortOf,
        effortCalls,
        EFFORT,
        preambleFor
    };

    window.NymbotChat = Chat;
})();
