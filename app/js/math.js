(function () {
    'use strict';

    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const words = (s) => esc(s).replace(/^ +| +$/g, (m) => '\u00a0'.repeat(m.length));

    const LETTERS = {
        alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
        theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π',
        varpi: 'ϖ', rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ', phi: 'ϕ',
        varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ',
        Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω', hbar: 'ℏ', ell: 'ℓ',
        infty: '∞', partial: '∂', nabla: '∇', emptyset: '∅', varnothing: '∅', aleph: 'ℵ', Re: 'ℜ', Im: 'ℑ',
        imath: 'ı', jmath: 'ȷ', angle: '∠', triangle: '△', square: '□', top: '⊤', bot: '⊥', degree: '°',
        ldots: '…', dots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱', prime: '′', forall: '∀', exists: '∃',
        nexists: '∄', neg: '¬', lnot: '¬', checkmark: '✓', dagger: '†', star: '⋆', circ: '∘', bullet: '∙'
    };

    const OPS = {
        cdot: '⋅', times: '×', div: '÷', pm: '±', mp: '∓', ast: '∗', oplus: '⊕', ominus: '⊖', otimes: '⊗',
        odot: '⊙', cup: '∪', cap: '∩', setminus: '∖', wedge: '∧', land: '∧', vee: '∨', lor: '∨',
        leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠', approx: '≈', equiv: '≡', sim: '∼',
        simeq: '≃', cong: '≅', propto: '∝', ll: '≪', gg: '≫', prec: '≺', succ: '≻', preceq: '⪯', succeq: '⪰',
        in: '∈', notin: '∉', ni: '∋', subset: '⊂', supset: '⊃', subseteq: '⊆', supseteq: '⊇', nsubseteq: '⊈',
        to: '→', rightarrow: '→', leftarrow: '←', gets: '←', leftrightarrow: '↔', Rightarrow: '⇒',
        Leftarrow: '⇐', Leftrightarrow: '⇔', implies: '⟹', impliedby: '⟸', iff: '⟺', mapsto: '↦',
        longrightarrow: '⟶', longleftarrow: '⟵', uparrow: '↑', downarrow: '↓', nearrow: '↗', searrow: '↘',
        hookrightarrow: '↪', rightharpoonup: '⇀', rightleftharpoons: '⇌', perp: '⊥', parallel: '∥',
        mid: '∣', nmid: '∤', vdash: '⊢', models: '⊨', therefore: '∴', because: '∵', colon: ':',
        langle: '⟨', rangle: '⟩', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', lbrace: '{', rbrace: '}',
        lvert: '|', rvert: '|', lVert: '‖', rVert: '‖', vert: '|', Vert: '‖', backslash: '\\',
        triangleq: '≜', doteq: '≐', lesssim: '≲', gtrsim: '≳', asymp: '≍', bowtie: '⋈', lt: '<', gt: '>'
    };

    const BIG = {
        sum: '∑', prod: '∏', coprod: '∐', bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigotimes: '⨂',
        bigvee: '⋁', bigwedge: '⋀', int: '∫', iint: '∬', iiint: '∭', oint: '∮'
    };
    const INTEGRALS = new Set(['int', 'iint', 'iiint', 'oint']);

    const FUNCS = new Set(['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh',
        'tanh', 'coth', 'log', 'ln', 'lg', 'exp', 'det', 'dim', 'ker', 'deg', 'gcd', 'hom', 'arg', 'Pr']);
    const LIMITS = new Set(['lim', 'max', 'min', 'sup', 'inf', 'limsup', 'liminf', 'argmax', 'argmin']);

    const SPACES = { ',': '0.167em', ':': '0.222em', ';': '0.278em', '!': '-0.167em', ' ': '0.333em', quad: '1em', qquad: '2em', enspace: '0.5em', thinspace: '0.167em' };

    const ACCENTS = { hat: '^', widehat: '^', bar: '¯', overline: '¯', vec: '→', overrightarrow: '→', tilde: '~', widetilde: '~', dot: '˙', ddot: '¨', check: 'ˇ', breve: '˘' };

    const FENCES = { matrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'], Bmatrix: ['{', '}'], vmatrix: ['|', '|'], Vmatrix: ['‖', '‖'], cases: ['{', ''] };

    const BB = { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' };
    const CAL = { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' };
    const FRAK = { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' };

    function styled(text, kind) {
        let out = '';
        for (const ch of String(text)) {
            const code = ch.codePointAt(0);
            const upper = code >= 65 && code <= 90;
            const lower = code >= 97 && code <= 122;
            const digit = code >= 48 && code <= 57;
            if (kind === 'bb') {
                if (BB[ch]) out += BB[ch];
                else if (upper) out += String.fromCodePoint(0x1D538 + code - 65);
                else if (lower) out += String.fromCodePoint(0x1D552 + code - 97);
                else if (digit) out += String.fromCodePoint(0x1D7D8 + code - 48);
                else out += ch;
            } else if (kind === 'cal') {
                if (CAL[ch]) out += CAL[ch];
                else if (upper) out += String.fromCodePoint(0x1D49C + code - 65);
                else if (lower) out += String.fromCodePoint(0x1D4B6 + code - 97);
                else out += ch;
            } else if (kind === 'frak') {
                if (FRAK[ch]) out += FRAK[ch];
                else if (upper) out += String.fromCodePoint(0x1D504 + code - 65);
                else if (lower) out += String.fromCodePoint(0x1D51E + code - 97);
                else out += ch;
            } else if (kind === 'bold') {
                if (upper) out += String.fromCodePoint(0x1D400 + code - 65);
                else if (lower) out += String.fromCodePoint(0x1D41A + code - 97);
                else if (digit) out += String.fromCodePoint(0x1D7CE + code - 48);
                else out += ch;
            } else out += ch;
        }
        return out;
    }

    function tokens(src) {
        const out = [];
        const s = String(src);
        let i = 0;
        let gap = false;
        const push = (tk) => {
            if (gap) tk.sp = true;
            gap = false;
            out.push(tk);
        };
        while (i < s.length) {
            const ch = s[i];
            if (/\s/.test(ch)) { i++; gap = true; continue; }
            if (ch === '%') {
                while (i < s.length && s[i] !== '\n') i++;
                continue;
            }
            if (ch === '\\') {
                const word = /^[A-Za-z]+\*?/.exec(s.slice(i + 1));
                if (word) {
                    push({ t: 'cmd', v: word[0].replace(/\*$/, '') });
                    i += 1 + word[0].length;
                    continue;
                }
                const next = s[i + 1];
                if (next === undefined) { i++; continue; }
                push(next === '\\' ? { t: 'row' } : { t: 'cmd', v: next });
                i += 2;
                continue;
            }
            if (ch === '{') { push({ t: 'open' }); i++; continue; }
            if (ch === '}') { push({ t: 'close' }); i++; continue; }
            if (ch === '^') { push({ t: 'sup' }); i++; continue; }
            if (ch === '_') { push({ t: 'sub' }); i++; continue; }
            if (ch === '&') { push({ t: 'cell' }); i++; continue; }
            const num = /^\d+(?:\.\d+)?/.exec(s.slice(i));
            if (num) { push({ t: 'num', v: num[0] }); i += num[0].length; continue; }
            const cp = String.fromCodePoint(s.codePointAt(i));
            push({ t: /[A-Za-z]/.test(cp) ? 'id' : 'chr', v: cp });
            i += cp.length;
        }
        return out;
    }

    function convert(src, display) {
        const toks = tokens(src);
        let at = 0;
        let depth = 0;

        const peek = () => toks[at];
        const row = (items) => (items.length === 1 ? items[0] : `<mrow>${items.join('')}</mrow>`);
        const mo = (v, attrs) => `<mo${attrs || ''}>${esc(v)}</mo>`;

        function rawGroup(spaced) {
            const tk = peek();
            if (!tk) return '';
            if (tk.t !== 'open') {
                at++;
                return tk.v || '';
            }
            at++;
            let level = 1;
            let text = '';
            while (at < toks.length && level > 0) {
                const cur = toks[at++];
                const gap = spaced && cur.sp ? ' ' : '';
                if (cur.t === 'open') { level++; text += gap; }
                else if (cur.t === 'close') { level--; text += gap; }
                else if (cur.t === 'cmd') text += gap + (SPACES[cur.v] ? ' ' : (/^[A-Za-z]/.test(cur.v) ? (LETTERS[cur.v] || OPS[cur.v] || cur.v) : cur.v));
                else if (cur.t === 'sub') text += gap + '_';
                else if (cur.t === 'sup') text += gap + '^';
                else if (cur.t === 'cell') text += gap + '&';
                else text += gap + (cur.v != null ? cur.v : '');
            }
            return text;
        }

        function arg() {
            const tk = peek();
            if (!tk) return '<mrow></mrow>';
            if (tk.t === 'open') {
                at++;
                const inner = sequence('close');
                if (peek() && peek().t === 'close') at++;
                return row(inner);
            }
            return atom() || '<mrow></mrow>';
        }

        function optional() {
            const tk = peek();
            if (!tk || tk.t !== 'chr' || tk.v !== '[') return null;
            at++;
            const inner = sequence(']');
            if (peek() && peek().t === 'chr' && peek().v === ']') at++;
            return row(inner);
        }

        function fence() {
            const tk = toks[at++];
            if (!tk) return '';
            if (tk.t === 'cmd') {
                if (tk.v === '{' || tk.v === '}') return tk.v;
                if (tk.v === '|') return '‖';
                return OPS[tk.v] || '';
            }
            return tk.v === '.' ? '' : (tk.v || '');
        }

        function table(name) {
            const rows = [[[]]];
            if (name === 'array' && peek() && peek().t === 'open') rawGroup();
            while (at < toks.length) {
                const tk = peek();
                if (tk.t === 'cmd' && tk.v === 'end') {
                    at++;
                    rawGroup();
                    break;
                }
                if (tk.t === 'row') { at++; rows.push([[]]); continue; }
                if (tk.t === 'cell') { at++; rows[rows.length - 1].push([]); continue; }
                if (tk.t === 'cmd' && (tk.v === 'hline' || tk.v === 'nonumber' || tk.v === 'notag')) { at++; continue; }
                const cellRow = rows[rows.length - 1];
                const node = atomWithScripts();
                if (node) cellRow[cellRow.length - 1].push(node);
            }
            const kept = rows.filter((r, i) => i < rows.length - 1 || r.some(c => c.length));
            const aligned = /^(?:align|aligned|alignat|split|eqnarray|gather|gathered)$/.test(name);
            const body = kept.map(r => '<mtr>' + r.map((c, i) => {
                const side = name === 'cases' ? 'left' : (aligned ? (i % 2 ? 'left' : 'right') : '');
                return `<mtd${side ? ` class="md-math-${side}"` : ''}>${row(c)}</mtd>`;
            }).join('') + '</mtr>').join('');
            const grid = `<mtable${aligned ? ' class="md-math-aligned" displaystyle="true"' : ''}>${body}</mtable>`;
            const f = FENCES[name];
            if (!f || (!f[0] && !f[1])) return grid;
            return `<mrow>${f[0] ? mo(f[0], ' stretchy="true"') : ''}${grid}${f[1] ? mo(f[1], ' stretchy="true"') : ''}</mrow>`;
        }

        function command(name) {
            if (LETTERS[name]) return `<mi>${esc(LETTERS[name])}</mi>`;
            if (OPS[name]) return mo(OPS[name]);
            if (BIG[name]) return mo(BIG[name], INTEGRALS.has(name) ? '' : ' movablelimits="true"');
            if (FUNCS.has(name) || LIMITS.has(name)) return `<mi>${esc(name)}</mi>`;
            if (SPACES[name]) return `<mspace width="${SPACES[name]}"></mspace>`;
            if (ACCENTS[name]) {
                const base = arg();
                const wide = /^(?:overline|widehat|widetilde|overrightarrow|bar)$/.test(name);
                return `<mover accent="true">${base}${mo(ACCENTS[name], wide ? ' stretchy="true"' : ' stretchy="false"')}</mover>`;
            }
            switch (name) {
                case 'frac': case 'dfrac': case 'tfrac': case 'cfrac': {
                    const top = arg();
                    const bottom = arg();
                    return `<mfrac>${top}${bottom}</mfrac>`;
                }
                case 'binom': case 'dbinom': case 'tbinom': {
                    const top = arg();
                    const bottom = arg();
                    return `<mrow>${mo('(')}<mfrac linethickness="0">${top}${bottom}</mfrac>${mo(')')}</mrow>`;
                }
                case 'sqrt': {
                    const index = optional();
                    const body = arg();
                    return index ? `<mroot>${body}${index}</mroot>` : `<msqrt>${body}</msqrt>`;
                }
                case 'underline': return `<munder>${arg()}${mo('_', ' stretchy="true"')}</munder>`;
                case 'overbrace': return `<mover>${arg()}${mo('⏞', ' stretchy="true"')}</mover>`;
                case 'underbrace': return `<munder>${arg()}${mo('⏟', ' stretchy="true"')}</munder>`;
                case 'overset': case 'stackrel': {
                    const over = arg();
                    const base = arg();
                    return `<mover>${base}${over}</mover>`;
                }
                case 'underset': {
                    const under = arg();
                    const base = arg();
                    return `<munder>${base}${under}</munder>`;
                }
                case 'text': case 'textrm': case 'textnormal': case 'mbox': case 'hbox':
                    return `<mtext>${words(rawGroup(true))}</mtext>`;
                case 'textbf': return `<mtext class="md-math-bold">${words(rawGroup(true))}</mtext>`;
                case 'textit': return `<mtext class="md-math-italic">${words(rawGroup(true))}</mtext>`;
                case 'texttt': case 'mathtt': return `<mtext class="md-math-mono">${words(rawGroup(true))}</mtext>`;
                case 'mathrm': case 'operatorname': case 'mathsf': case 'mathit':
                    return `<mi mathvariant="normal">${esc(rawGroup())}</mi>`;
                case 'mathbf': case 'boldsymbol': case 'bm': return `<mi mathvariant="normal">${esc(styled(rawGroup(), 'bold'))}</mi>`;
                case 'mathbb': return `<mi mathvariant="normal">${esc(styled(rawGroup(), 'bb'))}</mi>`;
                case 'mathcal': case 'mathscr': return `<mi mathvariant="normal">${esc(styled(rawGroup(), 'cal'))}</mi>`;
                case 'mathfrak': return `<mi mathvariant="normal">${esc(styled(rawGroup(), 'frak'))}</mi>`;
                case 'boxed': return `<mrow class="md-math-boxed">${arg()}</mrow>`;
                case 'not': return `<mrow>${arg()}${mo('\u0338')}</mrow>`;
                case 'pmod': return `<mrow>${mo('(')}<mi>mod</mi><mspace width="0.333em"></mspace>${arg()}${mo(')')}</mrow>`;
                case 'bmod': case 'mod': return '<mi>mod</mi>';
                case 'left': {
                    const open = fence();
                    const inner = sequence('right');
                    let close = '';
                    if (peek() && peek().t === 'cmd' && peek().v === 'right') {
                        at++;
                        close = fence();
                    }
                    return `<mrow>${open ? mo(open, ' stretchy="true"') : ''}${row(inner)}${close ? mo(close, ' stretchy="true"') : ''}</mrow>`;
                }
                case 'middle': return mo(fence(), ' stretchy="true"');
                case 'big': case 'Big': case 'bigg': case 'Bigg': case 'bigl': case 'bigr': case 'Bigl': case 'Bigr':
                case 'biggl': case 'biggr': case 'Biggl': case 'Biggr': case 'bigm': case 'Bigm':
                    return mo(fence());
                case 'begin': return table(rawGroup().trim());
                case 'displaystyle': case 'textstyle': case 'scriptstyle': case 'limits': case 'nolimits':
                case 'rm': case 'bf': case 'it': case 'label': case 'tag': case 'nonumber': case 'notag': case 'hline':
                    if (name === 'label' || name === 'tag') rawGroup();
                    return '';
                case '{': case '}': return mo(name);
                case '|': return mo('‖');
                case '%': case '$': case '#': case '&': case '_': return mo(name);
                default: return `<mtext>${esc('\\' + name)}</mtext>`;
            }
        }

        function atom() {
            const tk = toks[at];
            if (!tk) return '';
            if (++depth > 400) throw new Error('deep');
            at++;
            let out = '';
            if (tk.t === 'open') {
                const inner = sequence('close');
                if (peek() && peek().t === 'close') at++;
                out = `<mrow>${inner.join('')}</mrow>`;
            } else if (tk.t === 'num') out = `<mn>${esc(tk.v)}</mn>`;
            else if (tk.t === 'id') out = `<mi>${esc(tk.v)}</mi>`;
            else if (tk.t === 'cmd') out = command(tk.v);
            else if (tk.t === 'chr') {
                if (tk.v === "'") {
                    let n = 1;
                    while (peek() && peek().t === 'chr' && peek().v === "'") { at++; n++; }
                    out = mo('′'.repeat(n));
                } else if (tk.v === '-') out = mo('−');
                else if (tk.v === '*') out = mo('∗');
                else if (/[()\[\]|]/.test(tk.v)) out = mo(tk.v, ' stretchy="false"');
                else if (/[\p{L}]/u.test(tk.v)) out = `<mi>${esc(tk.v)}</mi>`;
                else out = mo(tk.v);
            } else if (tk.t === 'row') out = '<mspace linebreak="newline"></mspace>';
            else if (tk.t === 'cell') out = '';
            else if (tk.t === 'sub' || tk.t === 'sup') { at--; out = '<mrow></mrow>'; }
            depth--;
            return out;
        }

        function atomWithScripts() {
            const start = toks[at];
            let base = atom();
            const limits = !!display && start && start.t === 'cmd'
                && ((BIG[start.v] && !INTEGRALS.has(start.v)) || LIMITS.has(start.v));
            let sub = null;
            let sup = null;
            while (peek() && (peek().t === 'sub' || peek().t === 'sup')) {
                const kind = toks[at++].t;
                const value = arg();
                if (kind === 'sub') sub = sub == null ? value : sub;
                else sup = sup == null ? value : `<mrow>${sup}${value}</mrow>`;
            }
            if (peek() && peek().t === 'chr' && peek().v === "'" && sub != null && sup == null) {
                let n = 0;
                while (peek() && peek().t === 'chr' && peek().v === "'") { at++; n++; }
                sup = mo('′'.repeat(n));
            }
            if (sub == null && sup == null) return base;
            if (!base) base = '<mrow></mrow>';
            if (limits) {
                if (sub != null && sup != null) return `<munderover>${base}${sub}${sup}</munderover>`;
                return sub != null ? `<munder>${base}${sub}</munder>` : `<mover>${base}${sup}</mover>`;
            }
            if (sub != null && sup != null) return `<msubsup>${base}${sub}${sup}</msubsup>`;
            return sub != null ? `<msub>${base}${sub}</msub>` : `<msup>${base}${sup}</msup>`;
        }

        function sequence(until) {
            const items = [];
            while (at < toks.length) {
                const tk = toks[at];
                if (until === 'close' && tk.t === 'close') break;
                if (until === 'right' && tk.t === 'cmd' && tk.v === 'right') break;
                if (until === ']' && tk.t === 'chr' && tk.v === ']') break;
                if (tk.t === 'close') { at++; continue; }
                const node = atomWithScripts();
                if (node) items.push(node);
            }
            return items;
        }

        const lines = [[]];
        while (at < toks.length) {
            if (toks[at].t === 'row') { at++; lines.push([]); continue; }
            if (toks[at].t === 'close') { at++; continue; }
            const node = atomWithScripts();
            if (node) lines[lines.length - 1].push(node);
        }
        const kept = lines.filter(l => l.length);
        if (!kept.length) return '';
        if (kept.length === 1) return kept[0].join('');
        return `<mtable${display ? ' displaystyle="true"' : ''}>` + kept.map(l => `<mtr><mtd>${row(l)}</mtd></mtr>`).join('') + '</mtable>';
    }

    function render(tex, display) {
        const src = String(tex || '').trim();
        if (!src || src.length > 6000) return null;
        let body;
        try { body = convert(src, !!display); } catch (_) { return null; }
        if (!body) return null;
        const label = esc(src);
        return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="${display ? 'block' : 'inline'}" aria-label="${label}" data-tex="${label}">${body}</math>`;
    }

    function supported() {
        if (typeof document === 'undefined' || !document.createElementNS) return false;
        try {
            const el = document.createElementNS('http://www.w3.org/1998/Math/MathML', 'mspace');
            return typeof window.MathMLElement === 'function' && el instanceof window.MathMLElement;
        } catch (_) { return false; }
    }

    window.NymbotMath = { render, supported, convert };
})();
