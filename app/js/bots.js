(function () {
    'use strict';

    const Store = window.NymbotStore;
    const NT = () => window.NostrTools;

    const KIND = 30078;
    const D_PREFIX = 'nym-bot-';
    const CAP = 200;

    function encode(text) {
        const bytes = new TextEncoder().encode(text);
        let binary = '';
        for (const b of bytes) binary += String.fromCharCode(b);
        return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function decode(payload) {
        const padded = String(payload || '').replace(/-/g, '+').replace(/_/g, '/');
        const binary = atob(padded + '==='.slice((padded.length + 3) % 4));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        return new TextDecoder().decode(bytes);
    }

    function slug(name) {
        const plain = String(name || 'bot').toLowerCase()
            .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
        if (plain) return plain;
        let h = 0x811c9dc5;
        for (const b of new TextEncoder().encode(String(name).trim())) h = Math.imul(h ^ b, 0x01000193) >>> 0;
        return 'bot-' + h.toString(16).padStart(8, '0');
    }

    /// Shares only what defines the bot: never repositories, tokens, knowledge files or transcript.
    function shareable(bot) {
        return {
            v: 1,
            name: String(bot.name || '').slice(0, 60),
            tagline: String(bot.tagline || '').slice(0, 160),
            icon: /^[a-z]+$/.test(bot.icon || '') ? bot.icon : 'robot',
            instructions: String(bot.instructions || '').slice(0, 6000),
            greeting: String(bot.greeting || '').slice(0, 400),
            model: bot.modelKey ? String(bot.modelKey).slice(0, 80) : null,
            modelLabel: bot.modelLabel ? String(bot.modelLabel).slice(0, 80) : null,
            starters: (bot.starters || []).slice(0, 6).map(s => String(s).slice(0, 200))
        };
    }

    const Bots = {
        all() {
            const list = Store.read('bots', []);
            return Array.isArray(list) ? list : [];
        },

        get(id) { return this.all().find(b => b.id === id) || null; },

        save(bot) {
            const list = this.all();
            const entry = Object.assign({
                name: '', tagline: '', icon: 'robot', instructions: '',
                greeting: '', modelKey: null, modelLabel: null, starters: [],
                author: '', naddr: '', createdAt: Date.now()
            }, bot);
            if (!entry.id) entry.id = Store.uid();
            entry.updatedAt = Date.now();
            entry.starters = (entry.starters || []).filter(Boolean).slice(0, 6);
            const i = list.findIndex(b => b.id === entry.id);
            if (i === -1) list.push(entry); else list[i] = entry;
            Store.write('bots', list.slice(-CAP));
            return entry;
        },

        remove(id) {
            Store.bury(id);
            Store.write('bots', this.all().filter(b => b.id !== id));
        },

        /// The bot rides in the URL fragment, which browsers never send to a server.
        link(bot, origin) {
            const base = (origin || location.origin) + '/app/';
            return base + '#bot=' + encode(JSON.stringify(shareable(bot)));
        },

        /// Returns null for anything that is not a bot, so a stray fragment is ignored rather than trusted.
        fromLink(text) {
            const raw = String(text || '');
            const at = raw.indexOf('bot=');
            const payload = at === -1 ? raw : raw.slice(at + 4);
            let parsed;
            try {
                parsed = JSON.parse(decode(payload.split('&')[0]));
            } catch (_) {
                return null;
            }
            if (!parsed || typeof parsed !== 'object' || !parsed.name) return null;
            const clean = shareable(parsed);
            return {
                name: clean.name,
                tagline: clean.tagline,
                icon: clean.icon,
                instructions: clean.instructions,
                greeting: clean.greeting,
                modelKey: clean.model,
                modelLabel: clean.modelLabel,
                starters: clean.starters
            };
        },

        /// Replaceable kind 30078; signed by the account, never the throwaway key.
        event(bot, pubkey) {
            return {
                kind: KIND,
                pubkey,
                created_at: Math.floor(Date.now() / 1000),
                tags: [
                    ['d', D_PREFIX + slug(bot.name)],
                    ['title', String(bot.name || '').slice(0, 60)],
                    ['t', 'nymbot']
                ],
                content: JSON.stringify(shareable(bot))
            };
        },

        naddr(bot, pubkey) {
            const nt = NT();
            if (!nt || !nt.nip19 || !nt.nip19.naddrEncode) return '';
            try {
                return nt.nip19.naddrEncode({
                    identifier: D_PREFIX + slug(bot.name),
                    pubkey,
                    kind: KIND
                });
            } catch (_) {
                return '';
            }
        },

        fromEvent(event) {
            if (!event || event.kind !== KIND) return null;
            let parsed;
            try { parsed = JSON.parse(event.content || '{}'); } catch (_) { return null; }
            if (!parsed || !parsed.name) return null;
            const clean = shareable(parsed);
            return {
                name: clean.name,
                tagline: clean.tagline,
                icon: clean.icon,
                instructions: clean.instructions,
                greeting: clean.greeting,
                modelKey: clean.model,
                modelLabel: clean.modelLabel,
                starters: clean.starters,
                author: event.pubkey
            };
        },

        newestFor(events, pointer) {
            const T = NT();
            if (!T || !pointer) return null;
            let newest = null;
            for (const evt of events || []) {
                if (!evt || evt.kind !== KIND || evt.pubkey !== pointer.pubkey || !evt.sig) continue;
                const d = (Array.isArray(evt.tags) ? evt.tags : []).find(tag => Array.isArray(tag) && tag[0] === 'd');
                if (!d || d[1] !== pointer.identifier) continue;
                if (newest && (evt.created_at || 0) <= (newest.created_at || 0)) continue;
                try {
                    if (T.getEventHash(evt) !== evt.id) continue;
                    if (!T.verifyEvent(evt)) continue;
                } catch (_) { continue; }
                newest = evt;
            }
            return newest;
        },

        filterFor(pointer) {
            return {
                kinds: [KIND],
                authors: [pointer.pubkey],
                '#d': [pointer.identifier],
                limit: 2
            };
        },

        pointerFor(naddr) {
            const nt = NT();
            if (!nt || !nt.nip19) return null;
            try {
                const decoded = nt.nip19.decode(String(naddr || '').trim());
                if (decoded.type !== 'naddr') return null;
                const data = decoded.data;
                if (data.kind !== KIND) return null;
                return { pubkey: data.pubkey, identifier: data.identifier, kind: data.kind };
            } catch (_) {
                return null;
            }
        },

        slug,
        shareable,
        encode,
        decode,
        KIND,
        D_PREFIX
    };

    window.NymbotBots = Bots;
})();
