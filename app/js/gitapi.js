(function () {
    'use strict';

    /// Queried from the device over CORS so the token never reaches the worker or a relay.

    const HOST_RE = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{1,5})?$/;

    function cleanHost(raw, fallback) {
        const s = String(raw || fallback || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase();
        if (!s || !HOST_RE.test(s) || s.indexOf('.') === -1) return '';
        let u;
        try { u = new URL('https://' + s); } catch (_) { return ''; }
        if (u.username || u.password || u.pathname !== '/' || u.search || u.hash) return '';
        if (u.port && (Number(u.port) < 1 || Number(u.port) > 65535)) return '';
        const h = u.hostname.toLowerCase().replace(/\.+$/, '');
        if (!h || h.indexOf('.') === -1) return '';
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

    async function listRepos(cfg) {
        const provider = PROVIDERS[cfg.provider || 'github'];
        if (!provider) throw new Error('unsupported');
        if (!cfg.token) throw new Error('token');
        if (needsHost(cfg.provider) && !cfg.host) throw new Error('host');
        const base = provider.base(cfg.host);
        if (!base) throw new Error('host');
        const url = base + provider.path;
        let res;
        try {
            res = await fetch(url, { headers: provider.headers(cfg.token), redirect: 'error' });
        } catch (e) {
            // A network error and a CORS refusal are indistinguishable here.
            throw new Error('unreachable');
        }
        if (res.status === 401 || res.status === 403) throw new Error('denied');
        if (!res.ok) throw new Error('failed:' + res.status);
        const body = await res.json();
        const rows = provider.read(body).filter((r) => r.repo);
        rows.sort((a, b) => a.repo.localeCompare(b.repo));
        return rows;
    }

    window.NymbotGitApi = { listRepos, supports, needsHost, cleanHost, providers: Object.keys(PROVIDERS) };
})();
