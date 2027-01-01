(function () {
    'use strict';

// Caps what a model usefully reads in one turn; longer documents belong in a workspace.
    const MAX_TEXT_BYTES = 96 * 1024;
    const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
    const MAX_IMAGE_SOURCE_BYTES = 25 * 1024 * 1024;
    const MAX_IMAGE_EDGE = 1280;
    const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
    const MAX_DOC_BYTES = 50 * 1024 * 1024;
    const VIDEO_NAME = /\.(mp4|m4v|webm|mov)$/i;
    const MAX_ARCHIVE_BYTES = 10 * 1024 * 1024;
    const ARCHIVE_NAME = /\.zip$/i;

    const TEXTUAL = /\.(txt|md|markdown|json|jsonl|ya?ml|toml|ini|cfg|conf|env|csv|tsv|log|sql|sh|bash|zsh|fish|ps1|bat|js|mjs|cjs|jsx|ts|tsx|dart|py|rb|go|rs|java|kt|kts|swift|c|h|cc|cpp|hpp|cs|php|lua|r|scala|clj|ex|exs|erl|hs|ml|vue|svelte|html|htm|xml|svg|css|scss|less|gradle|properties|lock|diff|patch|gitignore|dockerfile|makefile)$/i;

    const BARE_TEXT = /^(dockerfile|containerfile|makefile|gemfile|rakefile|procfile|jenkinsfile|vagrantfile|brewfile|justfile|license|readme|changelog|authors|codeowners)$/i;

    function looksTextual(file) {
        if (!file) return false;
        if (BARE_TEXT.test(file.name || '')) return true;
        if (/^text\//i.test(file.type)) return true;
        if (/^application\/(json|xml|x-yaml|yaml|javascript|x-sh|sql)/i.test(file.type)) return true;
        if (!file.type && TEXTUAL.test(file.name || '')) return true;
        return TEXTUAL.test(file.name || '');
    }

    function langFor(name) {
        const ext = String(name || '').split('.').pop().toLowerCase();
        const map = {
            js: 'js', mjs: 'js', cjs: 'js', jsx: 'jsx', ts: 'ts', tsx: 'tsx',
            dart: 'dart', py: 'py', rb: 'ruby', go: 'go', rs: 'rust', java: 'java',
            kt: 'kotlin', swift: 'swift', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', hpp: 'cpp',
            cs: 'csharp', php: 'php', lua: 'lua', sh: 'sh', bash: 'sh', zsh: 'sh',
            sql: 'sql', json: 'json', yml: 'yaml', yaml: 'yaml', toml: 'toml',
            md: 'markdown', markdown: 'markdown', html: 'html', htm: 'html', xml: 'xml',
            svg: 'svg', css: 'css', scss: 'scss', less: 'less', csv: 'csv',
            diff: 'diff', patch: 'diff', vue: 'html', svelte: 'html'
        };
        return map[ext] || '';
    }

    function readAsText(file) {
        if (file && typeof file.text === 'function') {
            return file.text().then(t => String(t || ''));
        }
        return legacyRead(file, 'text');
    }

    async function readAsDataUrl(file) {
        if (file && typeof file.arrayBuffer === 'function') {
            const bytes = new Uint8Array(await file.arrayBuffer());
            let binary = '';
            for (let i = 0; i < bytes.length; i += 0x8000) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
            }
            return 'data:' + (file.type || 'application/octet-stream')
                + ';base64,' + btoa(binary);
        }
        return legacyRead(file, 'dataUrl');
    }

    function legacyRead(file, as) {
        return new Promise((resolve, reject) => {
            if (typeof FileReader === 'undefined') {
                reject(new Error('unreadable'));
                return;
            }
            const r = new FileReader();
            r.onload = () => resolve(String(r.result || ''));
            r.onerror = () => reject(new Error('unreadable'));
            if (as === 'text') r.readAsText(file); else r.readAsDataURL(file);
        });
    }

    function shrinkImage(dataUrl, type) {
        return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(img.width, img.height));
                if (scale >= 1 && dataUrlBytes(dataUrl) <= MAX_IMAGE_BYTES) { resolve(dataUrl); return; }
                const canvas = document.createElement('canvas');
                canvas.width = Math.round(img.width * scale);
                canvas.height = Math.round(img.height * scale);
                const ctx = canvas.getContext('2d');
                if (!ctx) { resolve(dataUrl); return; }
                const as = (mime) => {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    if (mime === 'image/jpeg') {
                        ctx.fillStyle = '#fff';
                        ctx.fillRect(0, 0, canvas.width, canvas.height);
                    }
                    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                    return canvas.toDataURL(mime, 0.85);
                };
                try {
                    const clear = type === 'image/png' ? as('image/png') : '';
                    resolve(clear && dataUrlBytes(clear) <= MAX_IMAGE_BYTES ? clear : as('image/jpeg'));
                } catch (_) { resolve(dataUrl); }
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
        });
    }

    function dataUrlBytes(dataUrl) {
        const text = String(dataUrl || '');
        const comma = text.indexOf(',');
        const body = comma >= 0 ? text.slice(comma + 1) : text;
        const pad = body.endsWith('==') ? 2 : (body.endsWith('=') ? 1 : 0);
        return Math.max(0, Math.floor(body.length * 3 / 4) - pad);
    }

    async function fromFile(file) {
        if (!file) return null;
        if (/^image\//i.test(file.type)) {
            if (file.size > MAX_IMAGE_SOURCE_BYTES) throw new Error(t('That image is too large — 25 MB is the limit.'));
            const raw = await readAsDataUrl(file);
            const shrunk = await shrinkImage(raw, file.type);
            const bytes = dataUrlBytes(shrunk);
            if (bytes > MAX_IMAGE_BYTES) throw new Error(t('That image is still over 4 MB after shrinking it, so it cannot be sent.'));
            return {
                id: window.NymbotStore.uid(),
                kind: 'image',
                name: file.name || 'image',
                mime: shrunk === raw ? file.type : (/^data:([^;,]+)/.exec(shrunk) || [])[1] || file.type,
                size: shrunk === raw ? file.size : bytes,
                dataUrl: shrunk
            };
        }
        if (/^video\//i.test(file.type) || (!file.type && VIDEO_NAME.test(file.name || ''))) {
            if (file.size > MAX_VIDEO_BYTES) throw new Error(t('That video is too large — 50 MB is the limit.'));
            return {
                id: window.NymbotStore.uid(),
                kind: 'video',
                name: file.name || 'video',
                mime: file.type || 'video/mp4',
                size: file.size,
                file
            };
        }
        if (ARCHIVE_NAME.test(file.name || '') || /^application\/(x-)?zip(-compressed)?$/i.test(file.type || '')) {
            if (file.size > MAX_ARCHIVE_BYTES) throw new Error(t('That zip file is too large — 10 MB is the limit.'));
            return {
                id: window.NymbotStore.uid(),
                kind: 'archive',
                name: file.name || 'project.zip',
                mime: 'application/zip',
                size: file.size,
                file
            };
        }
        const Docs = window.NymbotDocs;
        if (Docs && Docs.handles(file)) return Docs.fromFile(file);
        if (!looksTextual(file)) throw new Error(t('Only text, code, document, zip, image and video files can be attached.'));
        if (file.size > MAX_DOC_BYTES) throw new Error(t('That document is too large — 50 MB is the limit.'));
        if (file.size > MAX_TEXT_BYTES && Docs) {
            return Docs.fromText(await readAsText(file), { name: file.name || 'file.txt', mime: file.type || 'text/plain', size: file.size });
        }
        if (file.size > MAX_TEXT_BYTES) throw new Error(t('That file is too large to send in a message — 96 KB is the limit. Add it to a workspace instead, where the whole file is searched.'));
        const text = await readAsText(file);
        return {
            id: window.NymbotStore.uid(),
            kind: 'text',
            name: file.name || 'file.txt',
            mime: file.type || 'text/plain',
            size: file.size,
            lang: langFor(file.name),
            text
        };
    }

    const PASTE_AS_FILE_CHARS = 1500;
    const PASTE_AS_FILE_LINES = 30;

    function pasteIsLong(text) {
        const body = String(text || '');
        if (body.length >= PASTE_AS_FILE_CHARS) return true;
        return body.split('\n').length >= PASTE_AS_FILE_LINES;
    }

    function fromText(text, name) {
        const body = String(text || '');
        return {
            id: window.NymbotStore.uid(),
            kind: 'text',
            name: name || t('Pasted text'),
            mime: 'text/plain',
            size: body.length,
            lang: '',
            lines: body.split('\n').length,
            text: body
        };
    }

    async function uploadArchive(attachment, signer) {
        const Api = window.NymbotApi;
        if (!Api || !attachment || attachment.kind !== 'archive' || !attachment.file) throw new Error(t('That zip file could not be read.'));
        const bytes = new Uint8Array(await attachment.file.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        const res = await Api.call('archive-put', { name: attachment.name, data: btoa(binary) }, { signer, timeout: 240000 });
        const data = res && res.data;
        if (!res || res.status !== 200 || !data || !data.id) throw new Error((data && data.error) || t('The zip file could not be uploaded.'));
        return { id: String(data.id), name: String(data.name || attachment.name), files: Number(data.files) || 0 };
    }

    async function fromClipboard(items, onError) {
        const out = [];
        const files = Array.from(items || [])
            .filter(item => item.kind === 'file')
            .map(item => item.getAsFile())
            .filter(Boolean);
        for (const file of files) {
            try {
                const built = await fromFile(file);
                if (built) out.push(built);
            } catch (e) {
                if (typeof onError === 'function') onError(e);
            }
        }
        return out;
    }

    function fenceFor(text) {
        const longest = Math.max(0, ...(String(text || '').match(/^\s*`{3,}/gm) || []).map(m => m.trim().length));
        return '`'.repeat(longest ? longest + 1 : 3);
    }

    function wireBlock(attachment) {
        if (!attachment) return '';
        if (attachment.kind === 'doc' || attachment.kind === 'archive') return '';
        if (attachment.kind === 'text') {
            const fence = fenceFor(attachment.text);
            return `\n\n--- attached file: ${attachment.name} ---\n${fence}${attachment.lang || ''}\n${attachment.text}\n${fence}`;
        }
        if (attachment.kind === 'video') {
            if (attachment.url) return `\n\n--- attached video: ${attachment.name} ---\n${attachment.url}`;
            return `\n\n--- attached video: ${attachment.name} (${((attachment.size || 0) / (1024 * 1024)).toFixed(1)} MB, could not be uploaded — you cannot see this one) ---`;
        }
        if (attachment.url) {
            return `\n\n--- attached image: ${attachment.name} ---\n${attachment.url}`;
        }
        return `\n\n--- attached image: ${attachment.name} (${Math.round((attachment.size || 0) / 1024)} KB, could not be uploaded — you cannot see this one) ---`;
    }

    function humanSize(bytes) {
        const n = Number(bytes) || 0;
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
        return (n / (1024 * 1024)).toFixed(1) + ' MB';
    }

    window.NymbotAttach = {
        fromFile, fromClipboard, fromText, pasteIsLong, uploadArchive,
        wireBlock, humanSize, looksTextual, langFor, dataUrlBytes
    };
})();
