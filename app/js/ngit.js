// Repositories announced on Nostr (NIP-34).
(function () {
    'use strict';

    const Relays = window.NymbotRelays;
    const NT = () => window.NostrTools;

    const KIND_REPO = 30617;
    const KIND_STATE = 30618;

    // The relays an naddr does not name.
    const FALLBACK_RELAYS = [
        'wss://relay.ngit.dev',
        'wss://relay.damus.io',
        'wss://nos.lol',
        'wss://relay.primal.net'
    ];

    function tagValues(event, name) {
        const out = [];
        for (const tag of (event && event.tags) || []) {
            if (!Array.isArray(tag) || tag[0] !== name) continue;
            for (let i = 1; i < tag.length; i++) {
                if (typeof tag[i] === 'string' && tag[i]) out.push(tag[i]);
            }
        }
        return out;
    }

    function firstTag(event, name) {
        const all = tagValues(event, name);
        return all.length ? all[0] : '';
    }

    function parseAddress(input) {
        const text = String(input || '').trim();
        if (!text) return null;

        const naddr = /^(?:nostr:)?(naddr1[0-9a-z]+)$/i.exec(text);
        if (naddr) return fromNaddr(naddr[1]);

        // nostr://<naddr> — the same thing wearing a URL.
        const wrapped = /^nostr:\/\/(naddr1[0-9a-z]+)\/?$/i.exec(text);
        if (wrapped) return fromNaddr(wrapped[1]);

        // nostr://<npub|nip05>[/<relay-hint>]/<identifier>, each part percent-encoded.
        const url = /^nostr:\/\/(.+)$/i.exec(text);
        if (url) {
            const parts = url[1].split('/').filter(Boolean).map(decodeURIComponent);
            if (parts.length < 2) return null;
            const who = parts[0];
            const identifier = parts[parts.length - 1];
            const hint = parts.length > 2 ? parts[1] : '';
            const pubkey = toPubkey(who);
            if (!pubkey) return null;
            return {
                pubkey,
                identifier,
                relays: hint ? secureRelays([withScheme(hint)]) : [],
                nip05: /^[0-9a-f]{64}$/i.test(who) || /^npub1/i.test(who) ? '' : who
            };
        }
        return null;
    }

    const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa', '.corp', '.intranet', '.private', '.localdomain'];
    const REBIND_DOMAINS = ['nip.io', 'sslip.io', 'xip.io', 'nip.direct', 'traefik.me', 'backname.io', 'localtest.me', 'lvh.me', 'vcap.me',
        'lacolhost.com', 'localho.st', '1u.ms', 'rbndr.us', 'rebind.it', 'rebind.network'];
    const BLOCKED_HOSTS = { 'localhost': 1, 'metadata': 1, 'metadata.google.internal': 1, 'instance-data': 1, 'ip6-localhost': 1, 'ip6-loopback': 1 };

    function isPrivateRelayHost(rawHost) {
        const host = String(rawHost || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
        if (!host) return true;
        if (host.includes(':')) {
            if (host.includes('%')) return true;
            if (host === '::' || host === '::1' || /^0*:0*:0*:0*:0*:0*:0*:0*1?$/.test(host)) return true;
            if (/^f[cd]/.test(host) || /^fe[89a-f]/.test(host) || /^ff/.test(host)) return true;
            if (/^(?:0*:){0,5}(?:ffff:)?\d+\.\d+\.\d+\.\d+$/.test(host)) return true;
            if (/^(?:0+:){5}(?:0+:0*[0-9a-f]{1,4}:[0-9a-f]{1,4}|ffff:[0-9a-f]{1,4}:[0-9a-f]{1,4})$/.test(host)) return true;
            if (/^0+:/.test(host)) return true;
            if (/^0*100:(?::|(?:0+:)+)/.test(host) || /^2001:(?::|0*:|0*db8:|0*10:|0*20:|0*2:(?:0*:|$))/.test(host)) return true;
            if (/^0*64:ff9b(?::1)?:/i.test(host) || /^2002:/.test(host)) return true;
            if (/^::/.test(host)) return true;
            return false;
        }
        if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+)){0,3}$/i.test(host)) {
            const m = /^(0|\d{1,3})\.(0|\d{1,3})\.(0|\d{1,3})\.(0|\d{1,3})$/.exec(host);
            if (!m) return true;
            const a = Number(m[1]), b = Number(m[2]), c = Number(m[3]), d = Number(m[4]);
            if (a > 255 || b > 255 || c > 255 || d > 255) return true;
            if (a === 0 || a === 10 || a === 127) return true;
            if (a === 169 && b === 254) return true;
            if (a === 172 && b >= 16 && b <= 31) return true;
            if (a === 192 && b === 168) return true;
            if (a === 100 && b >= 64 && b <= 127) return true;
            if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
            if (a === 198 && (b === 18 || b === 19)) return true;
            if (a === 198 && b === 51 && c === 100) return true;
            if (a === 203 && b === 0 && c === 113) return true;
            if (a >= 224) return true;
            return false;
        }
        if (Object.prototype.hasOwnProperty.call(BLOCKED_HOSTS, host) || !host.includes('.')) return true;
        for (const suf of BLOCKED_SUFFIXES) {
            if (host.endsWith(suf)) return true;
        }
        for (const d of REBIND_DOMAINS) {
            if (host === d || host.endsWith('.' + d)) return true;
        }
        return !/^[a-z0-9.-]+$/.test(host);
    }

    function secureRelayUrl(raw) {
        if (typeof raw !== 'string') return '';
        const s = raw.trim();
        if (!s || s.length > 512 || !/^wss:\/\//i.test(s)) return '';
        let u;
        try { u = new URL(s); } catch (_) { return ''; }
        if (u.protocol !== 'wss:' || u.username || u.password || u.search || u.hash) return '';
        if (u.port && u.port !== '443') return '';
        if (isPrivateRelayHost(u.hostname)) return '';
        return 'wss://' + u.hostname.toLowerCase().replace(/\.+$/, '') + (u.pathname === '/' ? '' : u.pathname);
    }

    function secureRelays(urls) {
        const out = [];
        const seen = new Set();
        for (const u of urls || []) {
            const ok = secureRelayUrl(u);
            if (ok && !seen.has(ok)) {
                seen.add(ok);
                out.push(ok);
            }
        }
        return out;
    }

    function withScheme(host) {
        const s = String(host || '').trim();
        if (!s) return '';
        if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return /^wss:\/\//i.test(s) ? s : '';
        return 'wss://' + s;
    }

    function toPubkey(who) {
        if (/^[0-9a-f]{64}$/i.test(who)) return who.toLowerCase();
        if (/^npub1/i.test(who)) {
            try {
                const d = NT().nip19.decode(who);
                return d.type === 'npub' ? d.data : null;
            } catch (_) { return null; }
        }
        // A NIP-05 name needs a lookup this module does not do.
        return null;
    }

    function fromNaddr(naddr) {
        try {
            const d = NT().nip19.decode(naddr);
            if (d.type !== 'naddr' || !d.data) return null;
            if (d.data.kind !== KIND_REPO) return null;
            return {
                pubkey: d.data.pubkey,
                identifier: d.data.identifier,
                relays: Array.isArray(d.data.relays) ? secureRelays(d.data.relays.map(withScheme)) : []
            };
        } catch (_) { return null; }
    }

    function newest(events, address, kind) {
        const T = NT();
        let best = null;
        for (const ev of events || []) {
            if (!ev || typeof ev.created_at !== 'number' || !ev.sig) continue;
            if (!address || ev.pubkey !== address.pubkey || ev.kind !== kind) continue;
            const d = (Array.isArray(ev.tags) ? ev.tags : []).find(tag => Array.isArray(tag) && tag[0] === 'd');
            if (!d || d[1] !== address.identifier) continue;
            if (best && ev.created_at <= best.created_at) continue;
            try {
                if (T.getEventHash(ev) !== ev.id) continue;
                if (!T.verifyEvent(ev)) continue;
            } catch (_) { continue; }
            best = ev;
        }
        return best;
    }

    function forgeFor(cloneUrl) {
        let parsed;
        try {
            parsed = new URL(String(cloneUrl).replace(/^git\+/, ''));
        } catch (_) { return null; }
        if (!/^https?:$/.test(parsed.protocol)) return null;
        const host = parsed.hostname.toLowerCase();
        const path = parsed.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '');
        const segments = path.split('/').filter(Boolean);
        if (segments.length < 2) return null;

        if (host === 'github.com' || host === 'www.github.com') {
            return { provider: 'github', host: 'github.com', repo: segments.slice(0, 2).join('/') };
        }
        if (host === 'gitlab.com' || host === 'www.gitlab.com') {
            // GitLab allows nested groups, which the worker accepts up to four.
            return { provider: 'gitlab', host: 'gitlab.com', repo: segments.slice(0, 4).join('/') };
        }
        if (host === 'codeberg.org') {
            return { provider: 'gitea', host: 'codeberg.org', repo: segments.slice(0, 2).join('/') };
        }
        // Self-hosted.
        const provider = /gitlab/.test(host) ? 'gitlab' : 'gitea';
        return {
            provider,
            host,
            repo: segments.slice(0, provider === 'gitlab' ? 4 : 2).join('/'),
            guessed: true
        };
    }

    const Ngit = {
        KIND_REPO,
        KIND_STATE,
        parseAddress,
        forgeFor,
        tagValues,
        secureRelays,

        async resolve(input) {
            const address = parseAddress(input);
            if (!address) {
                throw new Error(t('That is not a repository address. Paste an naddr, or a nostr:// URL from the repository page.'));
            }
            if (!address.pubkey) {
                throw new Error(t('That address names its owner by a NIP-05 name, which this app cannot look up yet. Use the naddr instead.'));
            }
            const where = secureRelays([].concat(address.relays || [], FALLBACK_RELAYS));
            const filter = {
                kinds: [KIND_REPO],
                authors: [address.pubkey],
                '#d': [address.identifier],
                limit: 4
            };
            // Both the pool and the announcement's own relays, for repos not mirrored to the usual ones.
            const events = [].concat(
                await Relays.fetch(filter, 5000),
                await Relays.fetchFrom(where, filter, 6000));
            const announcement = newest(events, address, KIND_REPO);
            if (!announcement) {
                throw new Error(t('No repository announcement was found at that address. It may be on relays this app is not connected to.'));
            }

            const clone = tagValues(announcement, 'clone');
            const relays = secureRelays(tagValues(announcement, 'relays'));
            let forge = null;
            for (const url of clone) {
                forge = forgeFor(url);
                if (forge && !forge.guessed) break;
            }
            if (!forge && clone.length) forge = forgeFor(clone[0]);

            const state = await this.state(address, relays);
            return {
                address,
                naddr: this.naddrFor(address),
                repoId: address.identifier,
                owner: address.pubkey,
                name: firstTag(announcement, 'name') || address.identifier,
                description: firstTag(announcement, 'description'),
                web: tagValues(announcement, 'web'),
                clone,
                relays,
                maintainers: tagValues(announcement, 'maintainers'),
                euc: (announcement.tags || []).filter(x => x[0] === 'r' && x[2] === 'euc').map(x => x[1])[0] || '',
                forge,
                head: state.head,
                refs: state.refs,
                announcedAt: announcement.created_at
            };
        },

        /// The branch the repository says is current, from its kind-30618.
        async state(address, extraRelays) {
            const where = secureRelays([].concat(
                address.relays || [], extraRelays || [], FALLBACK_RELAYS));
            let events = [];
            try {
                const filter = {
                    kinds: [KIND_STATE],
                    authors: [address.pubkey],
                    '#d': [address.identifier],
                    limit: 4
                };
                events = [].concat(
                    await Relays.fetch(filter, 4000),
                    await Relays.fetchFrom(where, filter, 5000));
            } catch (_) { events = []; }
            const state = newest(events, address, KIND_STATE);
            if (!state) return { head: '', refs: {} };
            const refs = {};
            for (const tag of state.tags || []) {
                if (!Array.isArray(tag) || typeof tag[0] !== 'string') continue;
                if (tag[0].indexOf('refs/') === 0 && tag[1]) refs[tag[0]] = tag[1];
            }
            let head = '';
            const raw = firstTag(state, 'HEAD');
            const named = /^ref:\s*refs\/heads\/(.+)$/.exec(raw || '');
            if (named) head = named[1].trim();
            return { head, refs };
        },

        naddrFor(address) {
            try {
                return NT().nip19.naddrEncode({
                    kind: KIND_REPO,
                    pubkey: address.pubkey,
                    identifier: address.identifier,
                    relays: (address.relays || []).slice(0, 3)
                });
            } catch (_) { return ''; }
        },

        repoFrom(resolved, extra) {
            if (!resolved.forge) {
                throw new Error(t('That repository is announced, but none of its clone URLs is on a git host Nymbot can read files from.'));
            }
            return Object.assign({
                provider: resolved.forge.provider,
                host: resolved.forge.host,
                repo: resolved.forge.repo,
                branch: resolved.head || '',
                ngit: {
                    naddr: resolved.naddr,
                    repoId: resolved.repoId,
                    owner: resolved.owner,
                    name: resolved.name,
                    web: resolved.web[0] || '',
                    relays: resolved.relays.slice(0, 6),
                    maintainers: resolved.maintainers.slice(0, 8),
                    euc: resolved.euc,
                    guessedForge: !!resolved.forge.guessed
                }
            }, extra || {});
        }
    };

    window.NymbotNgit = Ngit;
})();
