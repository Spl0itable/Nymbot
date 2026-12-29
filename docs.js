(function () {
    'use strict';

    var nav = document.getElementById('docs-nav');
    var main = document.getElementById('docs-main');
    if (!nav || !main) return;

    var toggle = document.querySelector('.docs-nav-toggle');
    var scrim = null;
    var openedBySearch = false;

    // The scrim must sit inside `.docs-shell`, a stacking context, or it covers the drawer and swallows its clicks.
    var scrimHost = document.querySelector('.docs-shell') || document.body;

    var isOffCanvas = function () {
        return window.matchMedia('(max-width: 900px)').matches;
    };

    var closeNav = function () {
        openedBySearch = false;
        nav.classList.remove('is-open');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
        if (scrim) {
            scrim.remove();
            scrim = null;
        }
    };

    var openNav = function () {
        nav.classList.add('is-open');
        if (toggle) toggle.setAttribute('aria-expanded', 'true');
        if (!scrim) {
            scrim = document.createElement('div');
            scrim.className = 'docs-nav-scrim';
            scrim.addEventListener('click', closeNav);
            scrimHost.appendChild(scrim);
        }
    };

    if (toggle) {
        toggle.addEventListener('click', function () {
            if (nav.classList.contains('is-open')) closeNav();
            else openNav();
        });
    }

    // Following a link inside the drawer should reveal the page behind it.
    nav.addEventListener('click', function (e) {
        if (e.target.closest('a') && isOffCanvas()) closeNav();
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && nav.classList.contains('is-open')) {
            closeNav();
            if (toggle) toggle.focus();
        }
    });

    // A drawer left open across a resize would sit over a desktop layout.
    window.addEventListener('resize', function () {
        if (!isOffCanvas() && nav.classList.contains('is-open')) closeNav();
    });

    // The nav scrolls on its own; bring the current page into view without moving the page.
    var here = nav.querySelector('a[aria-current="page"]');
    if (here) {
        var navBox = nav.getBoundingClientRect();
        var hereBox = here.getBoundingClientRect();
        if (hereBox.bottom > navBox.bottom || hereBox.top < navBox.top) {
            nav.scrollTop += hereBox.top - navBox.top - navBox.height / 3;
        }
    }

    // Every page ships the whole nav tree, so filtering it is a site-wide search needing no index.

    var search = document.getElementById('docs-search');
    var empty = document.querySelector('.docs-nav-empty');

    // Case-folded with accents dropped; without Unicode normalization only case is folded.
    var fold = function (text) {
        var lower = String(text).toLowerCase();
        return lower.normalize ? lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : lower;
    };

    if (search) {
        var items = [].slice.call(nav.querySelectorAll('li'));
        var groups = [].slice.call(nav.querySelectorAll('.docs-nav-group'));
        var haystacks = items.map(function (li) {
            var link = li.querySelector(':scope > a');
            return fold(link ? link.textContent : li.textContent);
        });

        var runFilter = function () {
            var query = fold(search.value.trim());
            if (!query) {
                nav.classList.remove('is-filtering');
                items.forEach(function (li) { li.hidden = false; });
                groups.forEach(function (g) { g.hidden = false; });
                if (empty) empty.hidden = true;
                return;
            }
            nav.classList.add('is-filtering');
            var hits = 0;
            // Deepest first, so a parent can see whether any child matched.
            for (var i = items.length - 1; i >= 0; i--) {
                var li = items[i];
                var self = haystacks[i].indexOf(query) !== -1;
                var child = !!li.querySelector('li:not([hidden])');
                li.hidden = !(self || child);
                if (!li.hidden) hits++;
            }
            groups.forEach(function (group) {
                group.hidden = !group.querySelector('li:not([hidden])');
            });
            if (empty) empty.hidden = hits > 0;
        };

        var showResults = function () {
            if (!isOffCanvas()) return;
            if (search.value.trim()) {
                if (!nav.classList.contains('is-open')) {
                    openNav();
                    openedBySearch = true;
                }
                nav.scrollTop = 0;
            } else if (openedBySearch) {
                closeNav();
            }
        };

        search.addEventListener('input', function () {
            runFilter();
            showResults();
        });
        search.addEventListener('focus', showResults);
        search.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && isOffCanvas()) search.blur();
            if (e.key !== 'Escape') return;
            search.value = '';
            runFilter();
        });
        nav.addEventListener('touchmove', function () {
            if (document.activeElement === search) search.blur();
        }, { passive: true });

        // `/` focuses search unless the reader is typing elsewhere.
        document.addEventListener('keydown', function (e) {
            if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
            var el = document.activeElement;
            if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
            e.preventDefault();
            if (isOffCanvas() && !nav.classList.contains('is-open')) openNav();
            search.focus();
            search.select();
        });

        // A filter typed, then restored from the back-forward cache.
        if (search.value) runFilter();
    }

    var tocLinks = [].slice.call(document.querySelectorAll('.docs-toc a[href^="#"]'));
    if (tocLinks.length === 0) return;

    var targets = tocLinks
        .map(function (link) {
            return { link: link, el: document.getElementById(decodeURIComponent(link.hash.slice(1))) };
        })
        .filter(function (pair) { return pair.el; });
    if (targets.length === 0) return;

    var current = null;
    var setActive = function (pair) {
        if (pair === current) return;
        if (current) current.link.classList.remove('is-active');
        if (pair) pair.link.classList.add('is-active');
        current = pair;
    };

    // Plain measurement: headings are zero-height anchors, so an IntersectionObserver answers the wrong question.
    var update = function () {
        var line = window.scrollY + 120;
        var found = targets[0];
        for (var i = 0; i < targets.length; i++) {
            if (targets[i].el.getBoundingClientRect().top + window.scrollY <= line) found = targets[i];
            else break;
        }
        // At the bottom the last section may never cross the line, so mark it current.
        if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) {
            found = targets[targets.length - 1];
        }
        setActive(found);
    };

    var ticking = false;
    var onScroll = function () {
        if (ticking) return;
        ticking = true;
        window.requestAnimationFrame(function () {
            ticking = false;
            update();
        });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    update();
})();

(function () {
    'use strict';

    var mount = document.getElementById('priceSheet');
    if (!mount) return;

    var num = function (n) {
        return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    };

    var TURN_IN = 3000;
    var TURN_OUT = 700;

    var credits = function (n) {
        if (n === Math.round(n)) return num(n);
        if (n > 0 && n < 0.01) return '<0.01';
        return n.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    };

    var turnPrice = function (m, sheet) {
        var usd = Number(sheet && sheet.usdPerCredit) || 0;
        var pin = Number(m.inUsdPerMTok);
        var pout = Number(m.outUsdPerMTok);
        if (!(usd > 0) || !(pin > 0) || !(pout > 0)) return null;
        var spend = (TURN_IN * pin + TURN_OUT * pout) / 1e6 / usd;
        var floor = Number(sheet.minChargeCredits) || 0;
        return spend < floor ? floor : spend;
    };

    var price = function (m, sheet) {
        var turn = turnPrice(m, sheet);
        if (turn !== null) return '~' + credits(turn);
        var span = m.max && m.max !== m.credits;
        var n = span ? num(m.credits) + '–' + num(m.max) : num(m.credits);
        return (!span && m.credits === 1) ? n + ' credit' : n + ' credits';
    };

    var REPO_FRESH = 23500;
    var REPO_CACHED = 65000;
    var REPO_OUT = 4200;

    var repoPrice = function (m, sheet) {
        var usd = Number(sheet && sheet.usdPerCredit) || 0;
        var pin = Number(m.inUsdPerMTok);
        var pout = Number(m.outUsdPerMTok);
        if (usd > 0 && pin > 0 && pout > 0) {
            var pcr = Number(m.cacheReadUsdPerMTok) > 0 ? Number(m.cacheReadUsdPerMTok) : pin * 0.1;
            var spend = (REPO_FRESH * pin + REPO_CACHED * pcr + REPO_OUT * pout) / 1e6 / usd;
            return '~' + credits(spend);
        }
        if (!m.repoCredits) return '';
        var span = m.repoMax && m.repoMax !== m.repoCredits;
        return span ? num(m.repoCredits) + '–' + num(m.repoMax) : num(m.repoCredits);
    };

    var rate = function (usd) {
        if (!(usd > 0)) return '—';
        return '$' + (usd < 1 ? usd.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
            : usd.toFixed(2)) + ' / 1M';
    };

    var say = function (text, cls) {
        mount.innerHTML = '';
        var p = document.createElement('p');
        if (cls) p.className = cls;
        p.textContent = text;
        mount.appendChild(p);
    };

    var render = function (data) {
        var models = (data && data.models) || [];
        var groups = (data && data.groups) || [];
        if (!models.length) return say('The model list could not be loaded just now.', 'hint');
        var byKey = {};
        models.forEach(function (m) { byKey[m.key] = m; });

        var wrap = document.createElement('div');
        wrap.className = 'docs-table-wrap';
        var table = document.createElement('table');
        var anyRepo = models.some(function (m) { return !!m.repoCredits; });
        var anyRate = models.some(function (m) { return m.inUsdPerMTok > 0; });
        var head = '<thead><tr><th>Model</th><th>A typical turn</th>'
            + (anyRepo ? '<th>A repo task</th>' : '')
            + (anyRate ? '<th>Input</th><th>Output</th><th>Cached input</th>' : '')
            + '<th>Context</th></tr></thead>';
        table.innerHTML = head;
        var body = document.createElement('tbody');

        groups.forEach(function (group) {
            var rows = (group.keys || []).map(function (k) { return byKey[k]; })
                .filter(function (m) { return m && m.priced !== false; });
            if (!rows.length) return;
            var head = document.createElement('tr');
            head.className = 'price-maker';
            var cell = document.createElement('th');
            cell.setAttribute('colspan', String(3 + (anyRepo ? 1 : 0) + (anyRate ? 3 : 0)));
            var marks = window.NymbotBrands;
            if (marks && group.authorSlug) {
                cell.appendChild(marks.mark(group.authorSlug, 18));
            }
            cell.appendChild(document.createTextNode(group.author));
            head.appendChild(cell);
            body.appendChild(head);
            rows.forEach(function (m) {
                var tr = document.createElement('tr');
                var cells = [m.label, price(m, data)];
                if (anyRepo) cells.push(repoPrice(m, data) || '—');
                if (anyRate) {
                    cells.push(rate(m.inUsdPerMTok), rate(m.outUsdPerMTok),
                        rate(m.cacheReadUsdPerMTok));
                }
                cells.push(m.context ? num(m.context) + ' tokens' : '—');
                cells.forEach(function (text, i) {
                    var td = document.createElement(i === 0 ? 'th' : 'td');
                    td.textContent = text;
                    tr.appendChild(td);
                });
                body.appendChild(tr);
            });
        });

        if (!body.children.length) return say('The model list could not be loaded just now.', 'hint');
        table.appendChild(body);
        wrap.appendChild(table);
        mount.innerHTML = '';
        mount.appendChild(wrap);

        var note = document.createElement('p');
        note.className = 'hint';
        note.textContent = 'Live from the same catalog the app reads, so this page and the '
            + 'model picker can never disagree. Where a model has per-million-token rates, '
            + 'that is what you are charged on: the tokens a reply actually used, billed in '
            + 'thousandths of a credit, so a short question costs a fraction of one. Repeated '
            + 'context is billed at the cached rate rather than the full one, which is why a '
            + 'long chat does not re-pay for its own history. "A typical turn" prices '
            + num(TURN_IN) + ' tokens in and ' + num(TURN_OUT) + ' out, all of it fresh — a '
            + 'real turn part-way into a conversation is usually cheaper, because most of what '
            + 'it sends is a cache hit. A repo call is priced on a measured six-leg task: '
            + num(REPO_FRESH) + ' fresh input tokens, ' + num(REPO_CACHED) + ' read from cache '
            + 'and ' + num(REPO_OUT) + ' out. A dash means that model is billed per reply instead.';
        mount.appendChild(note);
    };

    fetch('/api/models', { headers: { 'Accept': 'application/json' } }).then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
    }).then(render).catch(function () {
        say('The model list could not be loaded just now — it is in the app under ?model.', 'hint');
    });
})();
