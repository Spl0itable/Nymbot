(function () {
    'use strict';

    const N = () => window.NymNwc;
    const E = () => window.NymEcash;
    const K = () => window.NymCashuToken;
    const Ln = () => window.NymLnInvoice;
    const Store = () => window.NymbotStore;
    const Vault = () => window.NymbotVault;
    const UI = () => window.NymbotUI;
    const POCKET = 'ecash';
    const LINK = 'nwc';
    const AHEAD_MS = 24 * 60 * 60 * 1000;
    const ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const DEFAULT_TOP = [500, 1000, 5000, 10000];

    const $ = (id) => document.getElementById(id);
    const make = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    };
    const num = (n) => window.NymbotI18n.count(n);
    const sats = (n) => (n === 1 ? t('1 sat') : t('{n} sats', { n: num(n) }));
    const say = (text) => { const ui = UI(); if (ui) ui.toast(text); };

    function walletError(e) {
        switch (e && e.code) {
            case 'net':
            case 'lost': return t('Couldn\'t reach your wallet. Check your connection and try again.');
            case 'late': return t('Your wallet didn\'t answer. Check that it is online and try again.');
            case 'short': return t('Not enough in your Lightning wallet.');
            case 'quota': return t('This is over the spending limit you set for this link in your wallet app.');
            case 'refused': return t('Your wallet doesn\'t let Nymbot do this. Change what the link may do in your wallet app.');
            case 'unlinked': return t('Your wallet no longer accepts this link. Make a new one and link it again.');
            case 'slow': return t('Your wallet is busy. Try again in a moment.');
            case 'cannot': return t('Your wallet can\'t do this over the link.');
            case 'link': return t('This isn\'t a wallet link. It starts with nostr+walletconnect://');
            default: return e && e.reason
                ? t('Your wallet refused: {reason}', { reason: e.reason })
                : t('Your wallet couldn\'t do that. Try again.');
        }
    }

    function pocketError(e) {
        switch (e && e.code) {
            case 'net': return t('Couldn\'t reach the mint. Check your connection and try again.');
            case 'mint': return e.reason ? t('The mint refused: {reason}', { reason: e.reason }) : t('That didn\'t go through. Try again.');
            case 'setup': return t('Pick a mint first.');
            case 'address': return t('That isn\'t a mint address. It starts with https://');
            case 'amount': return t('Enter an amount in sats.');
            case 'full': return t('The pocket holds at most {cap} sats. Cash some out first.', { cap: num(e.cap) });
            case 'short': return e.need
                ? t('Not enough in the pocket. This needs {need} sats with the fee.', { need: num(e.need) })
                : t('Not enough in the pocket.');
            case 'have': return t('This ecash is already in your pocket.');
            case 'spent': return t('Someone already claimed this ecash.');
            case 'pending': return t('The mint hasn\'t confirmed yet. The money is safe, and Nymbot checks again by itself.');
            case 'recount': return t('Some of this money was already spent from another copy of the pocket. The balance is right again now.');
            case 'forged': return t('This ecash is fake: the mint didn\'t sign it.');
            case 'locked-token': return t('This ecash is locked to one key. Open it in the wallet it was made for.');
            case 'unit': return t('This ecash isn\'t in sats, so the pocket can\'t hold it. Open it in another wallet.');
            case 'newer': return t('This mint uses a newer kind of ecash that Nymbot can\'t read yet.');
            case 'nosats': return t('This mint doesn\'t handle sats.');
            case 'token': return t('This isn\'t valid ecash.');
            case 'badmint': return t('The mint sent a wrong answer. Pick another mint.');
            case 'small': return t('This amount is smaller than the fee.');
            case 'inuse': return t('This mint still holds money or has something in progress.');
            case 'words': return t('These 12 words aren\'t right. Check the spelling and the order.');
            case 'notempty': return t('Empty the pocket first. Restoring replaces it.');
            case 'storage': return t('This device couldn\'t save the pocket. Free some space and try again.');
            case 'locked': return t('The pocket can\'t be opened right now. Reopen Nymbot and try again.');
            case 'address2': return t('Enter a Lightning invoice or an address like name@example.com.');
            case 'invoice': return t('This invoice has expired or has no amount.');
            case 'lnurl': return t('That Lightning address didn\'t answer. Check it and try again.');
            case 'range': return t('This address takes between {min} and {max} sats.', { min: num(e.min), max: num(e.max) });
            default: return t('That didn\'t go through. Try again.');
        }
    }

    const fault = (e) => (N() && e instanceof N().NwcError ? walletError(e) : pocketError(e));

    let box = null;

    function pocket() {
        if (box) return box;
        const covered = () => Vault() && Vault().covers(POCKET);
        const wait = async () => { if (Vault()) await Vault().settled(); };
        let soon = 0;
        box = new (E().EcashPocket)({
            load: () => {
                if (covered() && Vault().locked()) return '{';
                const held = Store().read(POCKET, null);
                return held ? JSON.stringify(held) : null;
            },
            save: (json) => {
                if (json === null) { Store().drop(POCKET); return true; }
                return Store().write(POCKET, JSON.parse(json));
            },
            fetch: async (url, opts) => { await wait(); return fetch(url, opts); },
            lock: (fn) => {
                const run = async () => {
                    if (covered()) await Vault().pull(POCKET);
                    try { return await fn(); } finally {
                        await wait();
                        if (covered() && !(await Vault().saved(POCKET))) say(pocketError({ code: 'storage' }));
                    }
                };
                return navigator.locks && navigator.locks.request ? navigator.locks.request('nymbot-ecash', run) : run();
            },
            changed: () => {
                if (soon) return;
                soon = setTimeout(() => { soon = 0; refresh(); }, 60);
            }
        });
        return box;
    }

    let repaint = null;

    function refresh() {
        if (repaint) repaint();
        paintPay();
    }

    const shape = (r) => (r && typeof r === 'object' && Number.isSafeInteger(r.at) && r.at > 0
        ? { uri: String(r.uri || ''), name: String(r.name || '').slice(0, 40), at: r.at } : null);
    const linkRow = () => shape(Store().read(LINK, null));
    let live = null;

    function wallet() {
        const row = linkRow();
        const uri = row ? row.uri : '';
        if (live && live.uri === uri) return live;
        if (live) live.client.close();
        live = null;
        const link = uri && N().parse(uri);
        if (link) live = { uri, name: row.name, client: client(link) };
        return live;
    }

    function client(link) {
        return new (N().NwcClient)(link, { socket: (url) => new WebSocket(url) });
    }

    const nameOf = (w) => (w && w.name) || t('Lightning wallet');

    function nextAt() {
        const mine = linkRow();
        return Math.max(Date.now(), mine ? mine.at + 1 : 0);
    }

    async function link(uri) {
        const parsed = N().parse(uri);
        if (!parsed) throw new (N().NwcError)('link');
        const c = client(parsed);
        let name = '';
        try { name = await c.name(); } finally { c.close(); }
        if (!Store().write(LINK, { uri: String(uri).trim(), name, at: nextAt() })) throw { code: 'storage' };
        return wallet();
    }

    function unlink() {
        Store().write(LINK, { uri: '', name: '', at: nextAt() });
        wallet();
    }

    function syncMerge(got) {
        const theirs = shape(got);
        if (!theirs || theirs.at > Date.now() + AHEAD_MS || (theirs.uri && !N().parse(theirs.uri))) return false;
        const mine = linkRow();
        if ((mine && mine.at >= theirs.at) || (!theirs.uri && !mine)) return false;
        if (!Store().write(LINK, theirs)) return false;
        refresh();
        return true;
    }

    async function askJson(url) {
        const stop = new AbortController();
        const timer = setTimeout(() => stop.abort(), 15000);
        try {
            const via = 'https://' + window.NymbotConfig.apiHost + '/api/proxy?action=json&url=' + encodeURIComponent(url);
            const res = await fetch(via, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
            if (!res.ok) throw { code: 'lnurl' };
            return await res.json();
        } catch (_) { throw { code: 'lnurl' }; } finally { clearTimeout(timer); }
    }

    async function invoiceFor(address, amount) {
        const [name, host] = address.split('@');
        const info = await askJson('https://' + host + '/.well-known/lnurlp/' + encodeURIComponent(name));
        const msat = amount * 1000;
        if (!info || typeof info.callback !== 'string' || !/^https:\/\//i.test(info.callback)) throw { code: 'lnurl' };
        if (msat < Number(info.minSendable) || msat > Number(info.maxSendable)) {
            throw { code: 'range', min: Math.ceil(info.minSendable / 1000), max: Math.floor(info.maxSendable / 1000) };
        }
        const cb = new URL(info.callback);
        cb.searchParams.set('amount', String(msat));
        const got = await askJson(cb.toString());
        const inv = got && Ln().decode(String(got.pr || ''));
        if (!inv || inv.sats !== amount) throw { code: 'lnurl' };
        return inv.pr;
    }

    let syncing = false;
    let checked = 0;

    async function check() {
        const v = pocket().view();
        if (v.locked || (!v.ready && !v.waiting.length) || syncing || navigator.onLine === false) return;
        syncing = true;
        checked = Date.now();
        try {
            const r = await pocket().sync({ sent: true });
            if (r.got > 0) say(t('{sats} arrived in your ecash pocket.', { sats: sats(r.got) }));
        } catch (_) { } finally { syncing = false; }
    }

    function start() {
        const turn = () => {
            if (document.visibilityState !== 'visible') return;
            let busy = false;
            try { busy = pocket().busy(); } catch (_) { return; }
            if (busy || (pocket().view().sent.length && Date.now() - checked > 5 * 60 * 1000)) check();
        };
        setInterval(turn, 20 * 1000);
        window.addEventListener('online', () => setTimeout(turn, 1500));
        document.addEventListener('visibilitychange', turn);
        window.addEventListener('storage', async (e) => {
            const P = window.NymbotConfig.storagePrefix;
            if (e.key !== P + POCKET && e.key !== P + LINK) return;
            const name = e.key.slice(P.length);
            if (Vault() && Vault().covers(name)) await Vault().pull(name);
            refresh();
        });
        turn();
    }

    function leaveLine() {
        const v = pocket().view();
        const held = v.balance + v.sent.reduce((n, x) => n + x.amount, 0);
        return held ? t('Your ecash pocket holds {sats}. It is deleted too. Without its 12 words that money is lost.', { sats: sats(held) }) : '';
    }

    let paying = '';
    let byHand = '';

    function paintPay() {
        const ui = UI();
        const panel = $('invoicePay');
        const invoice = ui && ui.invoice;
        if (!panel) return;
        panel.textContent = '';
        const other = $('invoiceOther');
        if (!invoice || invoice.paid || $('invoiceBox').hidden) { other.hidden = false; panel.hidden = true; return; }
        panel.hidden = false;
        const w = wallet();
        const v = pocket().view();
        const cash = v.ready && v.balance >= invoice.sats;
        const add = (id, cls, text, run) => {
            const b = make('button', 'btn' + cls, text);
            b.type = 'button';
            b.id = id;
            b.disabled = id !== 'payByHand' && (invoice.sent || paying === invoice.id);
            b.addEventListener('click', run);
            panel.appendChild(b);
        };
        if (w) add('payNwc', ' btn-primary', t('Pay {sats} with {wallet}', { sats: sats(invoice.sats), wallet: nameOf(w) }), () => payLinked(invoice));
        if (cash) add('payPocket', w ? '' : ' btn-primary', t('Pay from ecash pocket ({sats})', { sats: sats(v.balance) }), () => open(ui, { to: 'pay', pr: invoice.pr }));
        const quick = !!w || cash;
        other.hidden = quick && byHand !== invoice.id;
        if (quick && byHand !== invoice.id) add('payByHand', ' btn-ghost', t('Pay with another wallet'), () => { byHand = invoice.id; paintPay(); });
        if (!w) add('payLink', ' btn-ghost', t('Link your wallet to pay in one tap'), () => open(ui, { to: 'link' }));
    }

    function settled(ui, invoice) {
        invoice.sent = true;
        if (ui.invoice !== invoice) return;
        ui.modalStatus('creditStatus', t('Paid. Waiting for confirmation…'));
        if (!invoice.polling) ui.pollInvoice(invoice);
    }

    async function payLinked(invoice) {
        const ui = UI();
        const w = wallet();
        if (!w || paying) return;
        paying = invoice.id;
        paintPay();
        const here = () => ui.invoice === invoice;
        ui.modalStatus('creditStatus', t('Paying…'));
        try {
            const r = await w.client.pay(invoice.pr);
            if (r.paid) settled(ui, invoice);
            else {
                if (here()) ui.modalStatus('creditStatus', t('Your wallet hasn\'t confirmed yet. The payment may still go through, so check your wallet before you pay again.'), 'warn');
                invoice.sent = true;
                if (!invoice.polling && here()) ui.pollInvoice(invoice);
            }
        } catch (e) {
            if (here()) ui.modalStatus('creditStatus', fault(e), 'warn');
            else say(fault(e));
        } finally {
            paying = '';
            paintPay();
        }
    }

    function open(ui, begin) {
        const go = begin || { to: 'wallet' };
        const p = pocket();
        const modal = $('modalWallet');
        const host = $('walletBody');
        const session = {};
        modal._session = session;
        const alive = () => modal._session === session && !modal.hidden;
        repaint = null;

        const button = (b) => {
            const n = make('button', 'btn' + (b.cls ? ' ' + b.cls : ''), b.text);
            n.type = 'button';
            if (b.id) n.id = b.id;
            if (b.off) n.disabled = true;
            n.addEventListener('click', b.run);
            return n;
        };
        const small = (b) => button(Object.assign({}, b, { cls: 'btn-small' + (b.cls ? ' ' + b.cls : '') }));
        const quiet = (b) => button(Object.assign({}, b, { cls: 'btn-ghost btn-small' }));
        const text = (s) => make('p', 'modal-lede', s);

        const paint = (title, parts, buttons) => {
            const inside = host.contains(document.activeElement);
            repaint = null;
            $('walletTitle').textContent = title;
            host.textContent = '';
            const body = make('div', 'wallet-page');
            parts.filter(Boolean).forEach((x) => body.appendChild(x));
            const status = make('p', 'modal-status');
            status.id = 'walletStatus';
            status.setAttribute('role', 'status');
            body.appendChild(status);
            const foot = make('footer');
            (buttons || []).filter(Boolean).forEach((b) => foot.appendChild(b instanceof Node ? b : button(b)));
            if (foot.childNodes.length) body.appendChild(foot);
            host.appendChild(body);
            modal.querySelector('.modal-card').scrollTop = 0;
            if (inside) {
                const first = body.querySelector('button, input, textarea');
                if (first) first.focus({ preventScroll: true });
            }
            const view = {
                here: () => alive() && body.isConnected,
                status: (m, kind) => ui.modalStatus('walletStatus', m, kind),
                lock: (on) => { body.querySelectorAll('button, input, textarea').forEach((x) => { x.disabled = on; }); },
                run: async (fn) => {
                    view.status('');
                    view.lock(true);
                    try {
                        const out = await fn();
                        if (view.here()) view.lock(false);
                        return out;
                    } catch (e) {
                        if (view.here()) { view.lock(false); view.status(fault(e), 'warn'); }
                        else say(fault(e));
                        return undefined;
                    }
                }
            };
            return view;
        };

        const shut = () => { if (alive()) ui.closeTop(); };
        const back = (run) => ({ id: 'walletBack', text: t('Back'), run: () => (run || pocketHome)() });
        const drawQr = (value) => {
            const c = make('canvas', 'wallet-qr');
            c.width = 240;
            c.height = 240;
            c.setAttribute('role', 'img');
            c.setAttribute('aria-label', t('Invoice as a QR code'));
            try { window.NymbotQR.draw(c, value.toUpperCase(), { width: 240 }); } catch (_) { return null; }
            return c;
        };
        const field = (id, label, opts) => {
            const g = make('div', 'wallet-field');
            const l = make('label', null, label);
            l.htmlFor = id;
            const i = make(opts && opts.rows ? 'textarea' : 'input');
            i.id = id;
            i.autocomplete = 'off';
            i.spellcheck = false;
            i.setAttribute('data-i18n-skip', '');
            if (!(opts && opts.rows)) i.type = 'text';
            Object.assign(i, opts || {});
            g.append(l, i);
            return { g, i };
        };
        const amountField = () => field('walletAmount', t('Amount in sats'), { inputMode: 'numeric', maxLength: 7 });
        const amountOf = (i) => {
            const n = Number(i.value.replace(/[^0-9]/g, ''));
            if (!Number.isSafeInteger(n) || n < 1) throw { code: 'amount' };
            return n;
        };
        const enter = (i, fn) => i.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing && i.tagName !== 'TEXTAREA') { e.preventDefault(); fn(); }
        });
        const copy = (id, value, label, cls) => ({
            id, cls, text: label || t('Copy'), run: async (e) => {
                const b = e.currentTarget;
                try { await navigator.clipboard.writeText(value); b.textContent = t('Copied'); } catch (_) { }
            }
        });
        const outside = (href, label) => {
            const a = make('a', 'btn', label);
            a.href = href;
            return a;
        };
        const code = (value, label) => {
            const a = make('textarea', 'wallet-code');
            a.readOnly = true;
            a.rows = 4;
            a.value = value;
            a.setAttribute('aria-label', label);
            a.addEventListener('click', () => a.select());
            return a;
        };
        const row = (main, sub, tail) => {
            const r = make('div', 'gift-row');
            const words = make('div', 'gift-row-text');
            words.append(make('strong', null, main), make('span', 'gift-row-state', sub));
            r.appendChild(words);
            if (typeof tail === 'string') r.appendChild(make('span', 'wallet-n', tail));
            else if (tail && tail.length) {
                const acts = make('div', 'gift-row-actions');
                tail.forEach((b) => acts.appendChild(small(b)));
                r.appendChild(acts);
            }
            return r;
        };
        const list = (title, rows) => {
            if (!rows.length) return null;
            const g = make('div', 'wallet-list');
            g.appendChild(make('h3', null, title));
            rows.forEach((r) => g.appendChild(r));
            return g;
        };
        const when = (ms) => {
            try { return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch (_) { return new Date(ms).toISOString().slice(0, 16); }
        };
        const big = (value, sub) => {
            const b = make('div', 'wallet-balance');
            b.appendChild(make('div', 'wallet-balance-n', value));
            if (sub) b.appendChild(make('div', 'hint', sub));
            return b;
        };
        const mintName = (url) => {
            const m = p.view().mints.find((x) => x.url === url) || E().SUGGESTED.find((x) => x.url === url);
            return (m && m.name) || K().mintLabel(url);
        };
        const quick = (input, values) => {
            const g = make('div', 'wallet-quick');
            values.forEach((n) => g.appendChild(small({ text: num(n), run: () => { input.value = String(n); input.focus(); } })));
            return g;
        };

        const card = (id, title, sub, amount, buttons) => {
            const c = make('section', 'credit-card');
            c.id = id;
            c.append(make('h3', 'credit-card-name', title));
            const n = make('p', 'credit-card-amount', amount || '');
            n.hidden = !amount;
            c.append(n, make('p', 'credit-card-what', sub));
            const acts = make('div', 'wallet-acts');
            buttons.forEach((b) => acts.appendChild(button(b)));
            if (buttons.length) c.appendChild(acts);
            return { c, n };
        };

        const home = (note) => {
            const w = wallet();
            const v = p.view();
            const ln = w
                ? card('walletLn', nameOf(w), t('Your linked Lightning wallet'), '…', [
                    { id: 'walletPay', text: t('Pay'), run: () => lnPay(w) },
                    { id: 'walletReceive', text: t('Receive'), run: () => lnReceive(w) },
                    { id: 'walletUnlink', cls: 'btn-ghost', text: t('Unlink'), run: async () => {
                        const ok = await ui.ask({
                            title: t('Unlink wallet'),
                            body: t('Nymbot can no longer pay from this wallet on any of your devices. Your money stays in it. Remove the link in your wallet app too.'),
                            confirm: t('Unlink'),
                            danger: true
                        });
                        if (!ok) return;
                        unlink();
                        if (alive()) home();
                    } }
                ])
                : card('walletLn', t('Lightning wallet'), t('Link your own wallet to buy credits and pay invoices in one tap, with no code to scan.'), '', [
                    { id: 'walletLink', cls: 'btn-primary', text: t('Link a wallet'), run: () => linkPage() }
                ]);
            const ec = v.ready
                ? card('walletCash', t('Ecash pocket'), t('Digital cash on this device, for credits or to hand to someone.'), sats(v.balance), [{ id: 'walletPocket', text: t('Open'), run: () => pocketHome() }])
                : card('walletCash', t('Ecash pocket'), v.locked ? pocketError({ code: 'locked' }) : t('Keep a little digital cash on this device, for credits or to hand to someone.'), '', v.locked ? [] : [{ id: 'walletPocket', text: t('Set up'), run: () => setup() }]);
            const cards = make('div', 'credit-cards');
            cards.append(ln.c, ec.c);
            const view = paint(t('Wallet'), [cards, make('p', 'hint', t('This is your own money. Your Nymbot credits are separate, and nothing is paid until you tap a pay button.'))], []);
            if (note) view.status(note);
            repaint = () => { if (alive()) { if (view.here()) home(); } };
            if (w) w.client.balance().then((n) => { ln.n.textContent = sats(n); }, (e) => {
                ln.n.hidden = true;
                if (e.code !== 'cannot' && e.code !== 'refused' && view.here()) view.status(walletError(e), 'warn');
            });
        };

        const linkPage = () => {
            const f = field('walletUri', t('Wallet link'), { rows: 3, placeholder: 'nostr+walletconnect://…' });
            const direct = go.to === 'link';
            const view = paint(t('Link a Lightning wallet'), [
                text(t('In your wallet app, make a Nostr Wallet Connect (NWC) link and paste it here. Alby Hub, Coinos, Primal, Zeus and others have it.')), f.g,
                make('p', 'hint', t('Give the link a spending limit in your wallet app. The link syncs to your other devices, encrypted with your key, and Nymbot only pays when you tap a pay button.'))
            ], [direct ? { id: 'walletCancel', text: t('Cancel'), run: shut } : back(home), { id: 'walletLinkGo', cls: 'btn-primary', text: t('Link'), run: () => view.run(async () => {
                view.status(t('Asking your wallet…'));
                await link(f.i.value);
                say(t('Wallet linked.'));
                if (!alive()) return;
                if (direct) shut();
                else home();
                paintPay();
            }) }]);
            f.i.focus();
        };

        const linkedPay = (view, w, pr, after) => view.run(async () => {
            view.status(t('Paying…'));
            const r = await w.client.pay(pr);
            if (!alive()) return;
            if (r.paid) after(r);
            else view.status(t('Your wallet hasn\'t confirmed yet. The payment may still go through, so check your wallet before you pay again.'), 'warn');
        });

        const lnPay = (w) => {
            const to = field('walletTo', t('Lightning invoice or address'));
            const a = amountField();
            const isAddress = () => ADDRESS.test(to.i.value.trim());
            const sync = () => { a.g.hidden = !isAddress(); };
            to.i.addEventListener('input', sync);
            const next = () => view.run(async () => {
                const s = to.i.value.trim();
                const pr = isAddress() ? await invoiceFor(s, amountOf(a.i)) : s;
                const inv = Ln().decode(pr);
                if (!inv) throw { code: 'address2' };
                if (inv.sats == null || Ln().expired(inv.expiresAt)) throw { code: 'invoice' };
                if (!view.here()) return;
                const ask = paint(t('Pay'), [big(sats(inv.sats), isAddress() ? s : inv.note || t('Lightning invoice')), text(t('From {wallet}', { wallet: nameOf(w) }))], [
                    back(() => lnPay(w)),
                    { id: 'walletPayGo', cls: 'btn-primary', text: t('Pay'), run: () => linkedPay(ask, w, inv.pr, () => {
                        say(t('Paid {sats} from {wallet}.', { sats: sats(inv.sats), wallet: nameOf(w) }));
                        home();
                    }) }
                ]);
            });
            enter(to.i, next);
            enter(a.i, next);
            const view = paint(t('Pay'), [to.g, a.g], [back(home), { id: 'walletPayNext', cls: 'btn-primary', text: t('Next'), run: next }]);
            sync();
            to.i.focus();
        };

        const lnReceive = (w) => {
            const a = amountField();
            const next = () => view.run(async () => {
                const n = amountOf(a.i);
                const pr = await w.client.invoice(n, '');
                if (!view.here()) return;
                const show = paint(t('Receive'), [big(sats(n), t('To {name}', { name: nameOf(w) })), drawQr(pr), code(pr, t('Lightning invoice'))], [back(home), copy('walletCopy', pr, t('Copy invoice'), 'btn-primary')]);
                (async () => {
                    while (show.here()) {
                        await new Promise((r) => setTimeout(r, 3000));
                        if (!show.here() || !(await w.client.settled(pr)) || !show.here()) continue;
                        say(t('{sats} arrived in {wallet}.', { sats: sats(n), wallet: nameOf(w) }));
                        home();
                    }
                })();
            });
            enter(a.i, next);
            const view = paint(t('Receive'), [a.g], [back(home), { id: 'walletReceiveGo', cls: 'btn-primary', text: t('Next'), run: next }]);
            a.i.focus();
        };

        const setup = () => {
            const g = make('div', 'wallet-mints');
            g.setAttribute('role', 'radiogroup');
            g.setAttribute('aria-label', t('Mint'));
            const own = make('input');
            own.id = 'walletMintUrl';
            own.type = 'url';
            own.placeholder = 'https://';
            own.autocomplete = 'off';
            own.hidden = true;
            own.setAttribute('aria-label', t('Mint address'));
            const picked = () => g.querySelector('input[name="walletMint"]:checked').value;
            const pick = (value, name, sub) => {
                const l = make('label', 'gift-row');
                const i = make('input');
                i.type = 'radio';
                i.name = 'walletMint';
                i.value = value;
                i.checked = value === E().SUGGESTED[0].url;
                i.addEventListener('change', () => { own.hidden = picked() !== 'own'; if (!own.hidden) own.focus(); });
                const words = make('span', 'gift-row-text');
                words.append(make('strong', null, name), make('span', 'gift-row-state', sub));
                l.append(i, words);
                return l;
            };
            E().SUGGESTED.forEach((m) => g.appendChild(pick(m.url, m.name, K().mintLabel(m.url))));
            g.append(pick('own', t('Another mint'), t('Type its address')), own);
            const view = paint(t('Ecash pocket'), [
                text(t('A small pocket of digital cash. Buy credits with it, or hand sats to anyone as a line of text.')),
                text(t('Ecash is issued by a mint. The mint holds the real bitcoin and you hold its coins, so only keep what you would carry in cash. If the mint shuts down, the money is gone. Nymbot does not run any mint and cannot get money back.')),
                make('h3', null, t('Choose who holds your money')), g,
                make('p', 'hint', t('The pocket stays on this device and holds up to {cap} sats.', { cap: num(E().CAP) }))
            ], [back(home), { id: 'walletRestoreGo', text: t('Restore'), run: () => restore(setup) }, { id: 'walletStart', cls: 'btn-primary', text: t('Start'), run: () => view.run(async () => {
                await p.addMint(picked() === 'own' ? own.value : picked());
                try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (_) { }
                if (alive()) pocketHome();
            }) }]);
        };

        const pocketHome = (note) => {
            const v = p.view();
            if (v.locked) { paint(t('Ecash pocket'), [text(pocketError({ code: 'locked' }))], [back(home)]); return; }
            if (!v.ready) { setup(); return; }
            const held = v.mints.filter((m) => m.balance > 0);
            const grid = make('div', 'wallet-grid');
            [
                { id: 'walletTopUp', text: t('Top up'), run: () => topUp() },
                { id: 'walletCashOut', text: t('Cash out'), run: () => cashOut(), off: !v.balance },
                { id: 'walletSend', text: t('Make ecash'), run: () => send(), off: !v.balance },
                { id: 'walletClaim', text: t('Claim ecash'), run: () => receive() }
            ].forEach((b) => grid.appendChild(button(b)));
            const nudge = v.balance && !v.backedUp ? make('div', 'wallet-nudge') : null;
            if (nudge) nudge.append(make('span', null, t('If this device is lost, only 12 words can bring this money back.')), small({ id: 'walletBackUp', text: t('Write them down'), run: () => words() }));
            const doing = v.pending.map((x) => (x.kind === 'mint'
                ? row(t('Top up {sats}', { sats: sats(x.amount) }), t('Waiting for your payment'), [
                    { text: t('Show'), run: () => topUpWait(x) },
                    { text: t('Cancel'), run: (e) => { e.currentTarget.disabled = true; p.cancelTopUp(x.id).catch(() => { }); } }])
                : row(x.kind === 'melt' ? t('Paying {sats}', { sats: sats(x.amount) }) : t('Exchanging {sats}', { sats: sats(x.amount) }), t('Waiting for the mint'), [])))
                .concat(v.waiting.map((x) => row(t('Receiving {sats}', { sats: sats(x.amount) }), x.checked ? t('Not confirmed yet, signature checked') : t('Not confirmed yet'), x.busy ? [] : [{ text: t('Remove'), run: async () => {
                    const ok = await ui.ask({ title: t('Remove ecash'), body: t('Remove this ecash? If nobody claimed it yet, you lose it.'), confirm: t('Remove'), danger: true });
                    if (ok) p.forget(x.id).catch(() => { });
                } }])));
            const sent = v.sent.map((x) => row(sats(x.amount), when(x.at), [
                copy('', x.token),
                { text: t('Take back'), run: (e) => { e.currentTarget.disabled = true; takeBack(x.id); } }
            ]));
            const names = { top: t('Topped up'), in: t('Received'), out: t('Sent'), back: t('Taken back'), late: t('Too late, already claimed'), pay: t('Paid'), found: t('Restored') };
            const log = v.log.slice(0, 8).map((l) => row(
                (names[l.k] || t('Received')) + (l.k === 'pay' && l.to ? ' · ' + l.to : ''),
                when(l.at) + (l.fee ? ' · ' + t('fee {sats}', { sats: sats(l.fee) }) : ''),
                (l.k === 'out' || l.k === 'pay' ? '−' : l.k === 'late' ? '' : '+') + sats(l.amount)));
            const links = make('div', 'wallet-links');
            links.append(quiet({ id: 'walletMints', text: t('Mints'), run: () => mints() }), quiet({ id: 'walletWords', text: t('12 words'), run: () => words() }), quiet({ id: 'walletRestore', text: t('Restore'), run: () => restore() }));
            const cardEl = modal.querySelector('.modal-card');
            const at = cardEl.scrollTop;
            const focused = host.contains(document.activeElement) ? document.activeElement.id : '';
            const again = $('walletGridMark') ? at : 0;
            grid.id = 'walletGridMark';
            const view = paint(t('Ecash pocket'), [
                big(sats(v.balance), held.length > 1 ? t('Held by {n} mints', { n: held.length }) : t('Held by {mint}', { mint: mintName(held.length ? held[0].url : v.main) })),
                grid, nudge, list(t('In progress'), doing), list(t('Not claimed yet'), sent), list(t('Activity'), log), links
            ], [back(home)]);
            if (again) cardEl.scrollTop = again;
            if (focused && $(focused)) $(focused).focus({ preventScroll: true });
            if (note) view.status(note);
            repaint = () => { if (view.here()) pocketHome(); };
        };

        const takeBack = async (id) => {
            try {
                const r = await p.takeBack(id);
                say(r.waiting ? t('You\'re offline. Nymbot takes it back when you\'re online, unless someone claims it first.') : t('You took back {sats}.', { sats: sats(r.got || 0) }));
            } catch (e) { say(fault(e)); }
            if (alive()) pocketHome();
        };

        const send = () => {
            const v = p.view();
            const a = amountField();
            const n = field('walletNote', t('Note (optional)'), { maxLength: K().NOTE_MAX });
            const next = () => view.run(async () => {
                const amount = amountOf(a.i);
                if (amount > v.balance) throw { code: 'short' };
                let r;
                try { r = await p.send(amount, n.i.value.trim()); } catch (e) {
                    if (e.code === 'net' && p.view().pending.some((o) => o.kind === 'swap')) throw { code: 'pending' };
                    throw e;
                }
                if (view.here()) made(r);
            });
            enter(a.i, next);
            enter(n.i, next);
            const view = paint(t('Make ecash'), [
                big(sats(v.balance), t('In your pocket')), a.g, n.g,
                make('p', 'hint', t('You get a line of text to copy. Whoever claims it first has the money.'))
            ], [back(), { id: 'walletSendGo', cls: 'btn-primary', text: t('Make ecash'), run: next }]);
            a.i.focus();
        };

        const made = (r) => {
            paint(t('Ecash'), [big(sats(r.amount), mintName(r.mint)), code(r.token, t('Ecash')), make('p', 'hint', t('Send this text to anyone. They can claim it in Nymbot, in Nymchat or in any Cashu wallet.'))], [back(), copy('walletCopy', r.token, t('Copy'), 'btn-primary')]);
        };

        const receive = () => {
            const f = field('walletPaste', t('Paste ecash here'), { rows: 4, placeholder: 'cashuB…' });
            const view = paint(t('Claim ecash'), [f.g], [back(), { id: 'walletPasteGo', cls: 'btn-primary', text: t('Next'), run: () => view.run(async () => {
                const raw = f.i.value.trim();
                if (!K().decode(raw)) throw { code: 'token' };
                await token(raw);
            }) }]);
            f.i.focus();
        };

        const states = (s) => ({
            sent: t('Not claimed yet'), claimed: t('Claimed'), back: t('You took it back'), added: t('In your pocket'),
            spent: t('Already claimed'), waiting: t('Waiting for internet')
        }[s]);

        const token = async (raw) => {
            const r = await p.look(raw);
            if (!alive()) return;
            const tk = r.token;
            const parts = [big(tk.unit === 'sat' ? sats(tk.amount) : num(tk.amount) + ' ' + tk.unit, K().mintLabel(tk.mint)), tk.note ? make('p', 'wallet-note', tk.note) : null];
            const others = [copy('walletCopy', tk.token), outside('cashu:' + tk.token, t('Open in wallet'))];
            if (r.status !== 'new') {
                const mine = r.status === 'sent' ? p.view().sent.find((x) => x.id === r.key) : null;
                parts.push(text(states(r.status)));
                paint(t('Ecash'), parts, mine ? [back(), copy('walletCopy', tk.token), { id: 'walletTakeBack', cls: 'btn-primary', text: t('Take back'), run: (e) => { e.currentTarget.disabled = true; takeBack(mine.id); } }] : [back()]);
                return;
            }
            const bad = tk.unit !== 'sat' ? 'unit' : tk.locked ? 'locked-token' : tk.newer ? 'newer' : '';
            if (bad) {
                parts.push(text(pocketError({ code: bad })));
                paint(t('Ecash'), parts, [back(), ...others]);
                return;
            }
            if (!r.known) parts.push(text(t('This money is held by {mint}. Nymbot has not checked this mint. If it shuts down or refuses to pay, the money is gone.', { mint: K().mintLabel(tk.mint) })));
            const view = paint(t('Claim ecash?'), parts, [back(), ...others, { id: 'walletClaimGo', cls: 'btn-primary', text: t('Claim'), run: () => view.run(async () => {
                const got = await p.receive(tk.token, { trust: true });
                say(got.waiting
                    ? (got.checked
                        ? t('{sats} kept for when you\'re online. The mint\'s signature is real, but until the mint confirms it, the sender could still spend it first.', { sats: sats(got.amount) })
                        : t('{sats} kept for when you\'re online. It isn\'t yours until the mint confirms it.', { sats: sats(got.amount) }))
                    : t('{sats} added to your ecash pocket.', { sats: sats(got.got) }));
                if (view.here()) pocketHome();
            }) }]);
        };

        const topUp = () => {
            const v = p.view();
            const a = amountField();
            const next = () => view.run(async () => {
                const r = await p.topUp(amountOf(a.i));
                if (view.here()) topUpWait(r);
            });
            enter(a.i, next);
            const view = paint(t('Top up'), [text(t('You pay a Lightning invoice, and {mint} gives you ecash for it.', { mint: mintName(v.main) })), a.g, quick(a.i, DEFAULT_TOP)], [back(), { id: 'walletTopUpGo', cls: 'btn-primary', text: t('Next'), run: next }]);
            a.i.focus();
        };

        const topUpWait = (r) => {
            const w = wallet();
            const hand = make('div', 'wallet-hand');
            const qr = drawQr(r.pr);
            if (qr) hand.appendChild(qr);
            hand.appendChild(code(r.pr, t('Lightning invoice')));
            const acts = make('div', 'wallet-acts');
            acts.append(button(copy('walletCopy', r.pr, t('Copy invoice'))), outside('lightning:' + r.pr, t('Open in wallet')));
            hand.appendChild(acts);
            hand.hidden = !!w;
            const other = w ? quiet({ id: 'walletByHand', text: t('Pay with another wallet'), run: () => { hand.hidden = false; other.remove(); } }) : null;
            const view = paint(t('Top up'), [big(sats(r.amount), w ? t('To your ecash pocket') : t('Pay this invoice from your wallet')), other, hand], [
                back(), w ? { id: 'walletLinkedPay', cls: 'btn-primary', text: t('Pay with {wallet}', { wallet: nameOf(w) }), run: () => linkedPay(view, w, r.pr, () => { view.status(t('Paid. Waiting for confirmation…')); }) } : null
            ]);
            (async () => {
                while (view.here()) {
                    await new Promise((next) => setTimeout(next, 3000));
                    if (!view.here()) return;
                    let s = null;
                    try { s = await p.checkTopUp(r.id); } catch (_) { }
                    if (!s || !s.paid) continue;
                    say(t('{sats} added to your ecash pocket.', { sats: sats(r.amount) }));
                    if (view.here()) pocketHome();
                    return;
                }
            })();
        };

        const cashOut = () => {
            const v = p.view();
            const w = wallet();
            let mine = !!w;
            const to = field('walletTo', t('Lightning invoice or address'));
            const a = amountField();
            const isAddress = () => ADDRESS.test(to.i.value.trim());
            const where = w ? text(t('To {name}', { name: nameOf(w) })) : null;
            const sync = () => { a.g.hidden = !mine && !isAddress(); to.g.hidden = mine; if (where) where.hidden = !mine; };
            const invoice = (n) => (mine ? w.client.invoice(n, t('From my ecash pocket')) : invoiceFor(to.i.value.trim(), n));
            const label = () => (mine ? nameOf(w) : isAddress() ? to.i.value.trim() : '');
            const swap = w ? quiet({ id: 'walletOtherWay', text: t('Send it somewhere else'), run: () => {
                mine = !mine;
                swap.textContent = mine ? t('Send it somewhere else') : t('Send it to {wallet}', { wallet: nameOf(w) });
                sync();
            } }) : null;
            to.i.addEventListener('input', sync);
            a.g.appendChild(small({ id: 'walletAll', text: t('Everything'), run: () => view.run(async () => {
                const best = v.mints.reduce((x, m) => (m.balance > x.balance ? m : x));
                let n = best.balance;
                for (let i = 0; i < 5 && n > 0; i++) {
                    try {
                        const q = await p.quote(await invoice(n), best.url);
                        if (view.here()) review(q, label());
                        return;
                    } catch (e) {
                        if (e.code !== 'short') throw e;
                        n -= Math.max(1, (e.need || n) - best.balance);
                    }
                }
                throw { code: 'small' };
            }) }));
            const next = () => view.run(async () => {
                let pr = to.i.value.trim();
                if (mine || isAddress()) {
                    const n = amountOf(a.i);
                    if (n > v.balance) throw { code: 'short' };
                    pr = await invoice(n);
                } else {
                    const inv = Ln().decode(pr);
                    if (!inv) throw { code: 'address2' };
                    if (inv.sats == null || Ln().expired(inv.expiresAt)) throw { code: 'invoice' };
                    pr = inv.pr;
                }
                const q = await p.quote(pr);
                if (view.here()) review(q, label());
            });
            enter(to.i, next);
            enter(a.i, next);
            const view = paint(t('Cash out'), [big(sats(v.balance), t('In your pocket')), where, to.g, a.g, swap], [back(), { id: 'walletCashOutGo', cls: 'btn-primary', text: t('Next'), run: next }]);
            sync();
        };

        const review = (q, to) => {
            const inv = Ln().decode(q.pr);
            const direct = go.to === 'pay';
            const invoice = direct && ui.invoice && ui.invoice.pr === q.pr ? ui.invoice : null;
            const view = paint(t('Pay from pocket'), [
                big(sats(q.amount), to || (invoice ? t('Nymbot credits') : (inv && inv.note) || t('Lightning invoice'))),
                text(t('Fee: up to {sats}. What the payment does not use comes back to your pocket.', { sats: sats(q.reserve + q.inFee) })),
                invoice ? make('p', 'hint', t('Purchases are final and non-refundable.')) : null
            ], [direct ? { id: 'walletCancel', text: t('Cancel'), run: shut } : back(), { id: 'walletPayGo', cls: 'btn-primary', text: t('Pay'), run: () => view.run(async () => {
                view.status(t('Paying…'));
                const r = await p.pay(Object.assign({ to: invoice ? t('Nymbot credits') : to }, q));
                if (r.failed) throw { code: 'retry' };
                say(r.paid ? t('Paid {sats} from your ecash pocket.', { sats: sats(q.amount) }) : t('The payment is on its way. The pocket shows when it arrives.'));
                if (view.here()) { if (direct) shut(); else pocketHome(); }
                if (invoice) settled(ui, invoice);
            }) }]);
        };

        const payInvoice = async (pr) => {
            const view = paint(t('Pay from pocket'), [text(t('Asking the mint…'))], [{ id: 'walletCancel', text: t('Cancel'), run: shut }]);
            try { const q = await p.quote(pr); if (view.here()) review(q, ''); } catch (e) { if (view.here()) view.status(fault(e), 'warn'); }
        };

        const mints = () => {
            const v = p.view();
            const rows = v.mints.map((m) => row(m.name, [K().mintLabel(m.url), sats(m.balance), m.main ? t('Used for top-ups') : ''].filter(Boolean).join(' · '), m.main ? [] : [
                { text: t('Use'), run: async () => { await p.setMain(m.url); if (alive()) mints(); } },
                { text: t('Remove'), run: () => view.run(async () => { await p.removeMint(m.url); if (alive()) mints(); }) }
            ]));
            const f = field('walletMintUrl', t('Add a mint'), { type: 'url', placeholder: 'https://' });
            const add = () => view.run(async () => { await p.addMint(f.i.value, { main: false }); if (alive()) mints(); });
            enter(f.i, add);
            const g = make('div', 'wallet-list');
            g.append(...rows);
            const view = paint(t('Mints'), [text(t('Each mint holds the money for its own coins. A mint can see your internet address and the amounts, but not who you give ecash to. Use Tor or a VPN to hide your address.')), g, f.g], [back(), { id: 'walletMintAdd', cls: 'btn-primary', text: t('Add'), run: add }]);
        };

        const words = () => {
            const ol = make('ol', 'wallet-words');
            ol.setAttribute('data-i18n-skip', '');
            p.words().split(' ').forEach((w) => ol.appendChild(make('li', null, w)));
            const at = make('p', 'wallet-urls', p.view().mints.map((m) => m.url).join('\n'));
            at.setAttribute('data-i18n-skip', '');
            paint(t('Your 12 words'), [
                text(t('Write these on paper, in this order. Anyone who sees them can take the money.')), ol,
                text(t('Write down the mint address too. You need both to get the money back.')), at
            ], [back(), { id: 'walletWordsDone', cls: 'btn-primary', text: t('I wrote them down'), run: async () => { await p.markBackedUp(); if (alive()) pocketHome(); } }]);
        };

        const restore = (from) => {
            const f = field('walletPhrase', t('Your 12 words'), { rows: 3 });
            const m = field('walletMintUrl', t('Mint address'), { type: 'url', value: p.view().main || E().SUGGESTED[0].url });
            const view = paint(t('Restore pocket'), [f.g, m.g, make('p', 'hint', t('Do not use the same 12 words on two devices at once. The two pockets would get in each other\'s way.'))], [back(from), { id: 'walletRestoreDo', cls: 'btn-primary', text: t('Restore'), run: () => view.run(async () => {
                view.status(t('Looking for your money…'));
                const got = await p.restore(f.i.value, m.i.value);
                say(t('Found {sats}.', { sats: sats(got.got) }));
                if (alive()) pocketHome();
            }) }]);
            f.i.focus();
        };

        if (go.to === 'pay') payInvoice(go.pr);
        else if (go.to === 'link') linkPage();
        else home();
        ui.openModal('modalWallet', go.to === 'wallet' ? null : { over: true });
        if (p.view().ready) check();
    }

    window.NymbotWallet = {
        open,
        start,
        link,
        unlink,
        wallet,
        pocket,
        paintPay,
        leaveLine,
        syncCopy: linkRow,
        syncMerge,
        handlers: (ui) => ({ 'open-wallet': () => open(ui) })
    };
})();
