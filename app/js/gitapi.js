(function () {
    'use strict';

    /// Queried from the device over CORS so the token never reaches the worker or a relay.

    const HOST_RE = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{1,5})?$/;
    const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa', '.corp', '.intranet', '.private', '.localdomain'];
    const REBIND_DOMAINS = ['nip.io', 'sslip.io', 'xip.io', 'nip.direct', 'traefik.me', 'backname.io', 'localtest.me', 'lvh.me', 'vcap.me',
        'lacolhost.com', 'localho.st', '1u.ms', 'rbndr.us', 'rebind.it', 'rebind.network'];
    const OWN_DOMAINS = ['nymbot.ai', 'nymbot.pages.dev', 'nymchat.app', 'nymchat.pages.dev'];

    function hostBlocked(h) {
        if (!h || h === 'localhost' || h === 'metadata' || h === 'metadata.google.internal' || h === 'instance-data') return true;
        if (BLOCKED_SUFFIXES.some((suf) => h.endsWith(suf))) return true;
        if (REBIND_DOMAINS.some((d) => h === d || h.endsWith('.' + d))) return true;
        if (OWN_DOMAINS.some((d) => h === d || h.endsWith('.' + d))) return true;
        if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+)){0,3}$/i.test(h)) {
            const m = /^(0|\d{1,3})\.(0|\d{1,3})\.(0|\d{1,3})\.(0|\d{1,3})$/.exec(h);
            if (!m) return true;
            const a = Number(m[1]), b = Number(m[2]), c = Number(m[3]), d = Number(m[4]);
            if (a > 255 || b > 255 || c > 255 || d > 255) return true;
            if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
            if (a === 169 && b === 254) return true;
            if (a === 172 && b >= 16 && b <= 31) return true;
            if (a === 192 && b === 168) return true;
            if (a === 100 && b >= 64 && b <= 127) return true;
        }
        return false;
    }

    function cleanHost(raw, fallback) {
        const s = String(raw || fallback || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
        if (!s || !HOST_RE.test(s) || s.indexOf('.') === -1) return '';
        let u;
        try { u = new URL('https://' + s); } catch (_) { return ''; }
        if (u.username || u.password || u.pathname !== '/' || u.search || u.hash) return '';
        if (u.port && u.port !== '443' && u.port !== '8443') return '';
        const h = u.hostname.toLowerCase().replace(/\.+$/, '');
        if (!h || h.indexOf('.') === -1 || hostBlocked(h)) return '';
        return u.port ? `${h}:${u.port}` : h;
    }

    const PROVIDERS = {
        github: {
            base: (host) => {
                const h = cleanHost(host, 'github.com');
                if (!h) return '';
                return h === 'github.com' ? 'https://api.github.com' : `https://${h}/api/v3`;
            },
            path: '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member',
            headers: (token) => ({
                Authorization: 'Bearer ' + token,
                Accept: 'application/vnd.github+json'
            }),
            read: (body) => (Array.isArray(body) ? body : []).map((r) => ({
                repo: r.full_name,
                branch: r.default_branch || '',
                private: !!r.private,
                description: r.description || ''
            }))
        },
        gitlab: {
            base: (host) => {
                const h = cleanHost(host, 'gitlab.com');
                return h ? `https://${h}/api/v4` : '';
            },
            path: '/projects?membership=true&per_page=100&order_by=last_activity_at',
            headers: (token) => ({ 'PRIVATE-TOKEN': token }),
            read: (body) => (Array.isArray(body) ? body : []).map((r) => ({
                repo: r.path_with_namespace,
                branch: r.default_branch || '',
                private: r.visibility !== 'public',
                description: r.description || ''
            }))
        },
        gitea: {
            base: (host) => {
                const h = cleanHost(host, '');
                return h ? `https://${h}/api/v1` : '';
            },
            path: '/user/repos?limit=100',
            headers: (token) => ({ Authorization: 'token ' + token }),
            read: (body) => (Array.isArray(body) ? body : []).map((r) => ({
                repo: r.full_name,
                branch: r.default_branch || '',
                private: !!r.private,
                description: r.description || ''
            }))
        }
    };

    // Codeberg is Forgejo, which is Gitea's API.
    PROVIDERS.codeberg = Object.assign({}, PROVIDERS.gitea, {
        base: (host) => {
            const h = cleanHost(host, 'codeberg.org');
            return h ? `https://${h}/api/v1` : '';
        }
    });

    function needsHost(provider) {
        return provider === 'gitea';
    }

    function supports(provider) {
        return Object.prototype.hasOwnProperty.call(PROVIDERS, provider || 'github');
    }

    const PAGES_MAX = 10;
    const PAGE_FULL = 50;

    async function listRepos(cfg) {
        const provider = PROVIDERS[cfg.provider || 'github'];
        if (!provider) throw new Error('unsupported');
        if (!cfg.token) throw new Error('token');
        if (needsHost(cfg.provider) && !cfg.host) throw new Error('host');
        const base = provider.base(cfg.host);
        if (!base) throw new Error('host');
        const found = new Map();
        for (let page = 1; page <= PAGES_MAX; page++) {
            const url = base + provider.path + (page > 1 ? '&page=' + page : '');
            let res;
            try {
                res = await fetch(url, { headers: provider.headers(cfg.token), redirect: 'error' });
            } catch (e) {
                // A network error and a CORS refusal are indistinguishable here.
                if (page > 1) break;
                throw new Error('unreachable');
            }
            if (page > 1 && !res.ok) break;
            if (res.status === 401 || res.status === 403) throw new Error('denied');
            if (!res.ok) throw new Error('failed:' + res.status);
            const body = await res.json();
            const before = found.size;
            for (const row of provider.read(body)) if (row.repo) found.set(row.repo, row);
            if (!Array.isArray(body) || body.length < PAGE_FULL || found.size === before) break;
        }
        const rows = [...found.values()];
        rows.sort((a, b) => a.repo.localeCompare(b.repo));
        return rows;
    }

    window.NymbotGitApi = { listRepos, supports, needsHost, cleanHost, providers: Object.keys(PROVIDERS) };
})();
