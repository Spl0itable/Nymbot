(function () {
    'use strict';

    const HL = () => window.NymbotHighlight;

    function esc(s) {
        return String(s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function unesc(s) {
        return String(s)
            .replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
    }

    function safeUrl(href) {
        const u = String(href || '').trim();
        return /^(https?:\/\/|mailto:)/i.test(u) ? u : '';
    }

    const RX_LINK_HOST = /(?<![a-z0-9-])((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{1,59}))(?![a-z0-9])/g;
    const RX_LINK_IGNORABLE = /[­͏؜ᅟᅠ឴឵᠋-᠏​-‏‪-‮⁠-⁯ㅤ︀-️﻿ﾠ]/g;
    const RX_LINK_DOTS = /[․。︒﹒｡]/g;
    const RX_LINK_MARKERS = /[*_~|`\\“”«»]/g;
    const RX_LINK_RUN = /[\p{L}\p{N}\p{M}.-]+/gu;
    const LINK_FILE_EXTS = new Set(['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'json', 'md', 'mdx', 'py', 'ipynb', 'rb', 'php', 'kt', 'kts', 'swift', 'dart', 'go', 'cpp', 'hpp', 'cs', 'css', 'scss', 'sass', 'less', 'html', 'htm', 'xml', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'env', 'txt', 'csv', 'tsv', 'log', 'lock', 'sql', 'bash', 'zsh', 'bat', 'cmd', 'vue', 'svelte', 'lua', 'scala', 'exs', 'erl', 'hs', 'clj', 'gradle', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'tar', 'gz', 'tgz', 'exe', 'dll', 'dmg', 'apk', 'ipa', 'wasm', 'wav']);
    const RX_MD_LINK = /\[([^\[\]\n]*)\]\((?:&lt;((?:(?!&gt;)[^\s\u0000])+)&gt;|((?:[^\s()\u0000]|\([^\s()\u0000]*\))+))\)/g;
    const RX_URL = /https?:\/\/(?:(?!&(?:lt|gt|quot);)[^\s<>"\u0000、。〈-】！（），．：；？‘’“”«»…])+/g;

    function linkHost(url) {
        try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { return ''; }
    }

    function linkLabelText(label) {
        return String(label)
            .replace(RX_LINK_IGNORABLE, '')
            .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
            .replace(RX_LINK_DOTS, '.')
            .replace(RX_LINK_MARKERS, '')
            .trim()
            .toLowerCase();
    }

    function linkLabelDisguises(label, target) {
        const host = linkHost(target);
        const text = linkLabelText(label);
        if (!host || !text || /^https?:\/\//.test(text)) return true;
        const tld = host.slice(host.lastIndexOf('.') + 1);
        RX_LINK_HOST.lastIndex = 0;
        let m;
        while ((m = RX_LINK_HOST.exec(text)) !== null) {
            const named = m[1].replace(/^www\./, '');
            const ext = named.slice(named.lastIndexOf('.') + 1);
            if (LINK_FILE_EXTS.has(ext) && ext !== tld) continue;
            if (host !== named && !host.endsWith('.' + named)) return true;
        }
        const runs = text.replace(RX_LINK_HOST, ' ').match(RX_LINK_RUN) || [];
        return runs.some((run) => /\p{L}\.\p{L}/u.test(run) && /[^\x00-\x7F]/.test(run));
    }

    function trimLinkEnd(url) {
        let u = url;
        const count = (s, ch) => s.split(ch).length - 1;
        for (;;) {
            const last = u.charAt(u.length - 1);
            if (last === ';' && /&(?:[a-z]+|#[0-9]+|#x[0-9a-f]+);$/i.test(u)) break;
            if ('.,;:!?\''.indexOf(last) !== -1) { u = u.slice(0, -1); continue; }
            if (last === ')' && count(u, '(') < count(u, ')')) { u = u.slice(0, -1); continue; }
            if (last === ']' && count(u, '[') < count(u, ']')) { u = u.slice(0, -1); continue; }
            if (last === '}' && count(u, '{') < count(u, '}')) { u = u.slice(0, -1); continue; }
            break;
        }
        return u;
    }

    function trustedHosts() {
        const C = window.NymbotConfig || {};
        const B = window.NymbotBlossom;
        const hosts = new Set();
        if (C.apiHost) hosts.add(String(C.apiHost).toLowerCase());
        for (const h of Array.isArray(C.mediaHosts) ? C.mediaHosts : []) hosts.add(String(h).toLowerCase());
        const urls = [].concat(B && Array.isArray(B.HOSTS) ? B.HOSTS : [], Array.isArray(C.shareHosts) ? C.shareHosts : []);
        for (const h of urls) {
            try { hosts.add(new URL(h).hostname.toLowerCase()); } catch (_) { }
        }
        return hosts;
    }

    function trusted(raw) {
        let u;
        try { u = new URL(String(raw || '').trim()); } catch (_) { return false; }
        if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
        const host = u.hostname.toLowerCase();
        for (const h of trustedHosts()) {
            if (h.startsWith('.') ? host.endsWith(h) : host === h) return true;
        }
        return false;
    }

    function mediaSrc(raw) {
        let u;
        try { u = new URL(String(raw || '').trim()); } catch (_) { return ''; }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
        if (trusted(u.href)) return u.href;
        const C = window.NymbotConfig || {};
        return C.apiHost ? `https://${C.apiHost}/api/proxy?url=${encodeURIComponent(u.href)}` : '';
    }

    function gate(inner, url, kind) {
        let host = '';
        try { host = new URL(url).hostname; } catch (_) { }
        const label = kind === 'video' ? t('Load video') : (kind === 'audio' ? t('Load audio') : t('Load image'));
        return `<span class="msg-media-gate">`
            + `<button type="button" class="msg-media-load" data-act="load-media"`
            + ` title="${esc(t('Load from {host}', { host }))}">`
            + `<span class="msg-media-load-label">${esc(label)}</span>`
            + `<span class="msg-media-host">${esc(host)}</span></button>`
            + `<template>${inner}</template></span>`;
    }

    function reveal(e) {
        const btn = e.target && e.target.closest ? e.target.closest('[data-act="load-media"]') : null;
        if (!btn) return;
        const box = btn.parentElement;
        const tpl = box && box.classList.contains('msg-media-gate') ? box.querySelector('template') : null;
        if (!tpl) return;
        e.preventDefault();
        e.stopPropagation();
        const frag = document.importNode(tpl.content, true);
        for (const media of frag.querySelectorAll('img, audio, video')) {
            const wrap = media.closest('.msg-media-box');
            if (!wrap) continue;
            const settle = () => wrap.classList.remove('is-loading');
            for (const type of ['load', 'loadedmetadata', 'error']) media.addEventListener(type, settle);
        }
        box.replaceWith(frag);
    }

    if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('click', reveal, true);
    }

    const MARK = '\u0000';
    const HOLD = /\u0000(\d+)\u0000/g;

    function emphasis(out) {
        out = out.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
        out = out.replace(/\*\*(?![\s*])((?:[^*\n]|\*(?![\s*])[^*\n]*[^*\s]\*|\*(?=\s))+)(?<!\s)\*\*/g, '<strong>$1</strong>');
        out = out.replace(/(^|[^*\w])\*(?!\s)([^*\n]+)(?<!\s)\*(?!\w)/g, '$1<em>$2</em>');
        out = out.replace(/(^|[^_\p{L}\p{N}])__([^_\n]+)__(?![\p{L}\p{N}_])/gu, '$1<strong>$2</strong>');
        out = out.replace(/(^|[^_\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}_])/gu, '$1<em>$2</em>');
        out = out.replace(/~~(?!\s)([^~\n]+)(?<!\s)~~/g, '<del>$1</del>');
        out = out.replace(/(?<![=!<>])==(?![\s=])([^=\n]+)(?<!\s)==(?!=)/g, '<mark>$1</mark>');
        out = out.replace(/\^\(([^)\n]+)\)/g, '<sup>$1</sup>');
        out = out.replace(/\[\^(\d+)\]/g, '<sup class="md-footnote">$1</sup>');
        return out;
    }

    function inline(text) {
        let out = esc(String(text).replace(/\u0000/g, '�'));

        const held = [];
        const hold = (html, plainText) => {
            held.push({ html, text: plainText });
            return `${MARK}${held.length - 1}${MARK}`;
        };
        const flat = (s) => s.replace(HOLD, (_, i) => held[Number(i)].text);
        const restore = (s) => s.replace(HOLD, (_, i) => restore(held[Number(i)].html));

        out = out.replace(/`([^`\n]+)`/g, (_, c) => hold(`<code>${c}</code>`, c));

        const math = (body, display) => {
            const tex = unesc(body);
            const drawn = window.NymbotMath ? window.NymbotMath.render(tex, display) : null;
            return hold(drawn ? `<span class="md-math${display ? ' is-display' : ''}">${drawn}</span>` : `<span class="md-math is-raw">${body}</span>`, body);
        };
        out = out.replace(/\$\$([^$\n]{1,2000})\$\$/g, (m, body) => math(body, true));
        out = out.replace(/\\\[([^\n]{1,2000}?)\\\]/g, (m, body) => math(body, true));
        out = out.replace(/\\\(([^\n]{1,1000}?)\\\)/g, (m, body) => math(body, false));
        out = out.replace(/(^|[^\\$\w])\$(?!\s)([^$\n]{1,200})(?<!\s)\$(?![\w$])/g, (m, pre, body) =>
            (/^[\d.,]+\s*(?:and|or|to|vs\.?|[-–\/,+])\s*$/i.test(body) ? m : pre + math(body, false)));

        out = out.replace(/!\[([^\]\n]*)\]\(([^)\s\u0000]+)\)/g, (m, alt, href) => {
            const raw = unesc(href).trim();
            const u = /^https?:\/\//i.test(raw) ? mediaSrc(raw) : '';
            if (!u) return m;
            const label = esc(unesc(flat(alt)));
            const img = `<img class="msg-media" src="${esc(u)}" alt="${label}" loading="lazy" referrerpolicy="no-referrer">`;
            return hold(trusted(raw) ? img : gate(img, raw, 'image'), label);
        });
        out = out.replace(RX_MD_LINK, (m, label, angled, bare) => {
            const raw = unesc(angled || bare).trim();
            if (/^(?:lightning|bitcoin):/i.test(raw)) return m;
            const labelHtml = emphasis(label);
            if (/^mailto:/i.test(raw) && label) {
                return hold(`<a href="${esc(raw)}" target="_blank" rel="noopener noreferrer">${labelHtml}</a>`, flat(label));
            }
            if (!/^https?:\/\/./i.test(raw) || !safeUrl(raw)) return label;
            const shown = unesc(flat(labelHtml).replace(/<[^>]*>/g, ''));
            const hide = linkLabelDisguises(shown, raw);
            return hold(`<a href="${esc(raw)}" target="_blank" rel="noopener noreferrer">${hide ? esc(raw) : labelHtml}</a>`, hide ? esc(raw) : flat(label));
        });
        out = out.replace(/\[(https?:\/\/[^\s\[\]<>"\u0000]+)\](?!\()/g, '$1');
        out = out.replace(/&lt;(https?:\/\/(?:(?!&(?:lt|gt);)[^\s<>"\u0000])+)&gt;/g, '$1');
        out = out.replace(RX_URL, (u) => {
            const link = trimLinkEnd(u);
            const href = /^https?:\/\/./i.test(link) ? safeUrl(unesc(link)) : '';
            return href ? hold(`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${link}</a>`, link) + u.slice(link.length) : u;
        });

        return restore(emphasis(out));
    }

    const SAVE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none"'
        + ' stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
        + '<path d="M12 3v12"></path><polyline points="7 11 12 16 17 11"></polyline>'
        + '<path d="M4 20h16"></path></svg>';

    function mediaBox(inner, url, waits) {
        const cls = waits ? 'msg-media-box is-loading' : 'msg-media-box';
        const spinner = waits
            ? `<span class="msg-media-wait" role="status"`
              + ` aria-label="${esc(t('Loading'))}"></span>`
            : '';
        return `<figure class="${cls}">${inner}${spinner}`
            + `<button class="msg-media-save" type="button" data-act="save-media"`
            + ` data-url="${esc(url)}"`
            + ` aria-label="${esc(t('Save this file'))}">${SAVE_ICON}</button></figure>`;
    }

    function mediaFor(url, kind) {
        const bare = !/\.[a-z0-9]{2,5}(\?|$)/i.test(url);
        const src = mediaSrc(url);
        if (!src) return null;
        const shown = (html, what) => (trusted(url) ? html : gate(html, url, what));
        if (/\.(png|jpe?g|gif|webp|avif|bmp)(\?|$)/i.test(url) || (bare && kind === 'image')) {
            return shown(mediaBox(`<img class="msg-media" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">`, url, true), 'image');
        }
        if (/\.(mp3|wav|ogg|m4a|opus|flac)(\?|$)/i.test(url) || (bare && kind === 'speak')) {
            return shown(mediaBox(`<audio class="msg-media" controls preload="none" referrerpolicy="no-referrer" src="${esc(src)}"></audio>`, url), 'audio');
        }
        if (/\.(mp4|webm|mov)(\?|$)/i.test(url) || (bare && kind === 'video')) {
            return shown(mediaBox(`<video class="msg-media" controls preload="metadata" referrerpolicy="no-referrer" src="${esc(src)}"></video>`, url, true), 'video');
        }
        return null;
    }

    /// Anything before the first file header is kept under an empty path so a bare hunk still renders.
    function diffFiles(source) {
        const files = [];
        let current = null;
        let oldNo = 0;
        let newNo = 0;
        const start = (path) => {
            current = { path, lines: [], added: 0, removed: 0 };
            files.push(current);
        };
        for (const raw of String(source || '').replace(/\r\n/g, '\n').split('\n')) {
            const git = /^diff --git a\/(\S+) b\/(\S+)/.exec(raw);
            if (git) { start(git[2]); continue; }
            if (raw.startsWith('+++ ')) {
                const path = raw.slice(4).trim().replace(/^b\//, '');
                if (path !== '/dev/null') {
                    if (current && !current.lines.length) files.pop();
                    start(path);
                }
                continue;
            }
            if (/^(--- |index |new file|deleted file|similarity index|rename )/.test(raw)) continue;
            const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
            if (hunk) {
                if (!current) start('');
                oldNo = Number(hunk[1]);
                newNo = Number(hunk[2]);
                current.lines.push({ kind: 'hunk', text: raw });
                continue;
            }
            if (!current) {
                if (!raw.trim()) continue;
                start('');
            }
            if (raw.startsWith('+')) {
                current.lines.push({ kind: 'add', text: raw, newNo: newNo++ });
                current.added++;
            } else if (raw.startsWith('-')) {
                current.lines.push({ kind: 'del', text: raw, oldNo: oldNo++ });
                current.removed++;
            } else if (raw.startsWith('\\')) {
                current.lines.push({ kind: 'meta', text: raw });
            } else {
                current.lines.push({ kind: 'ctx', text: raw, oldNo: oldNo++, newNo: newNo++ });
            }
        }
        return files.filter(f => f.lines.length);
    }

    function diffBlock(body) {
        const files = diffFiles(body);
        if (!files.length) return '';
        const id = 'diff-' + Math.random().toString(36).slice(2, 10);
        const panels = files.map(file => {
            const rows = file.lines.map(line => [
                `<div class="diff-line is-${line.kind}">`,
                `<span class="diff-no">${line.oldNo == null ? '' : line.oldNo}</span>`,
                `<span class="diff-no">${line.newNo == null ? '' : line.newNo}</span>`,
                `<span class="diff-text">${esc(line.text)}</span>`,
                '</div>'
            ].join('')).join('');
            return [
                '<div class="diff-file">',
                '<div class="diff-head">',
                `<span class="diff-path">${esc(file.path || t('patch'))}</span>`,
                `<span class="diff-added">+${file.added}</span>`,
                `<span class="diff-removed">\u2212${file.removed}</span>`,
                '</div>',
                `<div class="diff-body">${rows}</div>`,
                '</div>'
            ].join('');
        }).join('');
        return [
            `<div class="diff-block" data-code-id="${id}">`,
            '<div class="code-head">',
            `<span class="code-lang">diff</span>`,
            `<span class="code-lines">${files.length} ${files.length === 1 ? t('file') : t('files')}</span>`,
            '<span class="code-actions">',
            `<button type="button" class="code-btn" data-act="code-copy" data-code-id="${id}">${esc(t('Copy'))}</button>`,
            '</span>',
            '</div>',
            panels,
            `<textarea class="code-source" hidden readonly>${esc(body)}</textarea>`,
            '</div>'
        ].join('');
    }

    function codeBlock(body, lang, options) {
        if (lang === 'diff' || lang === 'patch') {
            const rendered = diffBlock(body);
            if (rendered) return rendered;
        }
        const opts = options || {};
        const hl = HL();
        const label = hl ? hl.displayName(lang) : (lang || 'text');
        const highlighted = hl ? hl.highlight(body, lang) : esc(body);
        const canPreview = hl && hl.previewable(lang);
        const lines = body.split('\n');
        const gutter = opts.lineNumbers
            ? `<span class="code-gutter" aria-hidden="true">${lines.map((_, i) => i + 1).join('\n')}</span>`
            : '';
        const id = 'code-' + Math.random().toString(36).slice(2, 10);
        return [
            `<div class="code-block${opts.wrap ? ' is-wrapped' : ''}" data-code-id="${id}">`,
            '<div class="code-head">',
            `<span class="code-lang">${esc(label)}</span>`,
            `<span class="code-lines">${esc(lines.length === 1 ? t('1 line') : t('{n} lines', { n: lines.length }))}</span>`,
            '<span class="code-actions">',
            canPreview ? `<button type="button" class="code-btn" data-act="code-preview" data-code-id="${id}">${esc(t('Preview'))}</button>` : '',
            `<button type="button" class="code-btn" data-act="code-wrap" data-code-id="${id}">${esc(t('Wrap'))}</button>`,
            `<button type="button" class="code-btn" data-act="code-download" data-code-id="${id}" data-lang="${esc(label)}">${esc(t('Save'))}</button>`,
            `<button type="button" class="code-btn" data-act="code-copy" data-code-id="${id}">${esc(t('Copy'))}</button>`,
            '</span>',
            '</div>',
            `<pre class="code"${lang ? ` data-lang="${esc(lang)}"` : ''}>${gutter}<code>${highlighted}</code></pre>`,
            `<textarea class="code-source" hidden readonly>${esc(body)}</textarea>`,
            '</div>'
        ].join('');
    }

    function tableBlock(rows, align) {
        const head = rows[0] || [];
        const body = rows.slice(1);
        const cell = (text, i, tag) => {
            const a = align[i] ? ` class="md-align-${align[i]}"` : '';
            return `<${tag}${a}>${inline(text)}</${tag}>`;
        };
        return [
            '<div class="table-wrap"><table class="md-table">',
            '<thead><tr>', head.map((c, i) => cell(c, i, 'th')).join(''), '</tr></thead>',
            '<tbody>',
            body.map(r => `<tr>${Array.from({ length: Math.max(r.length, head.length) }, (_, i) => cell(r[i] || '', i, 'td')).join('')}</tr>`).join(''),
            '</tbody></table></div>'
        ].join('');
    }

    function splitRow(line) {
        return line.replace(/^\s*\|/, '').replace(/(?<!\\)\|\s*$/, '')
            .split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
    }

    function isTableDivider(line) {
        return /^\s*\|?[\s:-]*-[\s|:-]*\|?\s*$/.test(line) && line.includes('-');
    }

    function indentOf(line) {
        return (String(line).match(/^\s*/) || [''])[0].length;
    }

    const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

    const OPEN_FENCE = /^\s*(`{3,}|~{3,})/;

    function shutsFence(line, mark) {
        const text = line.trim();
        return text.startsWith(mark) && text.split(mark[0]).join('') === '';
    }

    function listBlock(lines, start, ordered, opts) {
        const items = [];
        const base = indentOf(lines[start]);
        let i = start;
        let first = 1;
        while (i < lines.length) {
            const m = LIST_ITEM.exec(lines[i]);
            if (!m || m[1].length !== base || /^\d/.test(m[2]) !== ordered) break;
            if (!items.length && ordered) first = parseInt(m[2], 10) || 0;
            const inset = base + m[2].length + 1;
            const body = [m[3]];
            let fence = (OPEN_FENCE.exec(m[3]) || [])[1] || null;
            i++;
            while (i < lines.length) {
                const cur = lines[i];
                const depth = indentOf(cur);
                if (fence) {
                    body.push(cur.slice(Math.min(depth, inset)));
                    i++;
                    if (shutsFence(cur, fence)) fence = null;
                    continue;
                }
                if (!cur.trim()) {
                    let j = i;
                    while (j < lines.length && !lines[j].trim()) j++;
                    if (j >= lines.length || indentOf(lines[j]) <= base) break;
                    body.push('');
                    i = j;
                    continue;
                }
                if (depth <= base) break;
                fence = (OPEN_FENCE.exec(cur) || [])[1] || null;
                body.push(cur.slice(Math.min(depth, inset)));
                i++;
            }
            items.push(body);
            let j = i;
            while (j < lines.length && !lines[j].trim()) j++;
            if (j > i && j < lines.length && LIST_ITEM.test(lines[j])) i = j;
        }
        const tag = ordered ? 'ol' : 'ul';
        const open = ordered && first !== 1 ? `<ol start="${first}">` : `<${tag}>`;
        const inside = Object.assign({}, opts, { item: true });
        const html = open + items.map((body) => {
            const task = /^\[([ xX])\]\s+(.*)$/.exec(body[0]);
            if (task) body[0] = task[2];
            const drawn = render(body.join('\n'), inside);
            const lead = /^<p>([\s\S]*?)<\/p>\n?/.exec(drawn);
            const text = lead ? lead[1] : '';
            const rest = lead ? drawn.slice(lead[0].length) : drawn;
            if (!task) return `<li>${text}${rest}</li>`;
            return `<li class="task-item"><input type="checkbox" disabled${task[1] === ' ' ? '' : ' checked'}><span>${text}</span>${rest}</li>`;
        }).join('') + `</${tag}>`;
        return { html, next: i };
    }

    function isTable(line, next) {
        if (line.indexOf('|') === -1 || next === undefined || !isTableDivider(next)) return false;
        if (/^\s*\|/.test(line)) return true;
        return next.indexOf('|') !== -1 && !LIST_ITEM.test(line) && splitRow(line).length === splitRow(next).length;
    }

    const FENCE_LANGS = new Set([
        'js', 'javascript', 'ts', 'typescript', 'jsx', 'tsx', 'py', 'python', 'dart', 'json',
        'bash', 'sh', 'shell', 'zsh', 'html', 'css', 'scss', 'sql', 'go', 'rust', 'rs', 'java',
        'c', 'cpp', 'h', 'cs', 'csharp', 'kotlin', 'kt', 'swift', 'ruby', 'rb', 'php', 'yaml',
        'yml', 'toml', 'xml', 'md', 'markdown', 'diff', 'patch', 'text', 'txt', 'plaintext',
        'lua', 'r', 'scala', 'perl', 'ini', 'dockerfile', 'makefile', 'nix', 'graphql'
    ]);

    function render(src, options) {
        const opts = options || {};
        const lines = String(src || '').replace(/\r\n/g, '\n').split('\n');
        const out = [];
        let i = 0;

        while (i < lines.length) {
            const line = lines[i];

            const fence = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
            if (fence) {
                const mark = fence[1];
                const endRe = new RegExp('^(.*?)\\s*' + mark + mark[0] + '*\\s*$');
                let rest = fence[2];
                let lang = '';
                const body = [];
                let closed = false;
                if (rest.trim()) {
                    const single = endRe.exec(rest);
                    if (single) { rest = single[1]; closed = true; }
                }
                const info = rest.trim();
                if (/^[\w+#.-]*$/.test(info)) {
                    lang = info;
                } else {
                    const first = /^([A-Za-z][\w+#.-]{0,15})\s+(.+)$/.exec(info);
                    if (first && FENCE_LANGS.has(first[1].toLowerCase())) {
                        lang = first[1];
                        body.push(first[2]);
                    } else {
                        body.push(rest.replace(/^\s/, ''));
                    }
                }
                i++;
                if (!closed) {
                    while (i < lines.length) {
                        const end = endRe.exec(lines[i]);
                        if (end) {
                            if (end[1].trim()) body.push(end[1]);
                            i++;
                            break;
                        }
                        body.push(lines[i++]);
                    }
                }
                const Files = window.NymbotFiles;
                const fileInfo = fence[2].replace(/^[`~]+/, '');
                if (Files && Files.isPending(fileInfo)) {
                    out.push(Files.pendingCard(fileInfo));
                    continue;
                }
                out.push(codeBlock(body.join('\n'), lang, opts));
                continue;
            }

            if (isTable(line, lines[i + 1])) {
                const head = splitRow(line);
                const align = splitRow(lines[i + 1]).map((c) => {
                    if (/^:.*:$/.test(c)) return 'center';
                    if (/:$/.test(c)) return 'right';
                    if (/^:/.test(c)) return 'left';
                    return '';
                });
                const rows = [head];
                i += 2;
                while (i < lines.length && /\|/.test(lines[i]) && lines[i].trim()) {
                    rows.push(splitRow(lines[i++]));
                }
                out.push(tableBlock(rows, align));
                continue;
            }

            const heading = /^(#{1,6})\s+(.*)$/.exec(line);
            if (heading) {
                const level = Math.min(heading[1].length + 2, 6);
                out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
                i++;
                continue;
            }

            if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) { out.push('<hr>'); i++; continue; }

            const callout = /^\s*>\s*\[!(\w+)\]\s*(.*)$/.exec(line);
            if (callout) {
                const kind = callout[1].toLowerCase();
                const body = callout[2] ? [callout[2]] : [];
                i++;
                while (i < lines.length && /^\s*>\s?/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
                out.push(`<div class="callout is-${esc(kind)}"><span class="callout-tag">${esc(kind)}</span>${render(body.join('\n'), opts)}</div>`);
                continue;
            }

            if (/^\s*>\s?/.test(line)) {
                const body = [];
                while (i < lines.length && /^\s*>\s?/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
                out.push(`<blockquote>${render(body.join('\n'), opts)}</blockquote>`);
                continue;
            }

            if (/^(\s*)([-*+]|\d+[.)])\s+/.test(line)) {
                const ordered = /^\s*\d+[.)]\s+/.test(line);
                const block = listBlock(lines, i, ordered, opts);
                out.push(block.html);
                i = block.next;
                continue;
            }

            if (!line.trim()) { i++; continue; }

            const opener = /^\s*(\$\$|\\\[)\s*(.*)$/.exec(line);
            if (opener) {
                const closer = opener[1] === '$$' ? '$$' : '\\]';
                const body = [];
                let j = i;
                let rest = opener[2];
                let closed = false;
                while (true) {
                    const end = rest.indexOf(closer);
                    if (end !== -1 && !rest.slice(end + closer.length).trim()) {
                        body.push(rest.slice(0, end));
                        closed = true;
                        break;
                    }
                    if (end !== -1) break;
                    body.push(rest);
                    j++;
                    if (j >= lines.length || j - i > 60) break;
                    rest = lines[j];
                }
                const tex = body.join('\n').trim();
                if (closed && tex) {
                    const drawn = window.NymbotMath ? window.NymbotMath.render(tex, true) : null;
                    out.push(drawn
                        ? `<div class="md-math-block">${drawn}</div>`
                        : `<pre class="md-math-block is-raw">${esc(tex)}</pre>`);
                    i = j + 1;
                    continue;
                }
            }

            const para = [];
            while (i < lines.length && lines[i].trim()
                && !/^\s*(?:```|~~~)/.test(lines[i]) && !/^#{1,6}\s/.test(lines[i])
                && !/^\s*>\s?/.test(lines[i]) && !/^(\s*)([-*+]|\d+[.)])\s+/.test(lines[i])
                && !isTable(lines[i], lines[i + 1])) {
                para.push(lines[i++]);
            }
            if (!para.length) para.push(lines[i++]);
            const text = para.join('\n');
            const bare = text.trim();
            const files = window.NymbotFiles && !opts.item ? window.NymbotFiles.paragraph(bare) : null;
            const media = !files && !opts.item && /^https?:\/\/\S+$/.test(bare)
                ? mediaFor(bare, opts.media) : null;
            out.push(files || media || `<p>${inline(text).replace(/\n/g, '<br>')}</p>`);
        }

        return out.join('\n');
    }

    function plain(src) {
        return String(src || '')
            .replace(/```[\s\S]*?```/g, ' ')
            .replace(/`([^`]+)`/g, '$1')
            .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
            .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
            .replace(/[#*_>|~]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    window.NymbotMarkdown = {
        render,
        code: (body, lang, options) => codeBlock(String(body || ''), lang || '', options),
        mediaSrc,
        trusted,
        escape: esc,
        plain,
        inline,
        diffFiles
    };
})();
