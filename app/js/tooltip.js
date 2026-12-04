(function () {
    'use strict';

    const TARGETS = 'button, [role="button"], a[href]';
    const DELAY_MS = 500;
    const WARM_MS = 300;
    const HOLD_MS = 500;
    const LINGER_MS = 1500;
    const CLICK_MS = 600;
    const SLOP_PX = 10;
    const GAP_PX = 6;
    const EDGE_PX = 8;

    let tip = null;
    let current = null;
    let pending = null;
    let source = null;
    let showTimer = null;
    let lingerTimer = null;
    let holdTimer = null;
    let press = null;
    let held = null;
    let quiet = null;
    let hiddenAt = 0;

    function bubble() {
        if (!tip) {
            tip = document.createElement('div');
            tip.className = 'tooltip';
            tip.id = 'tooltip';
            tip.setAttribute('role', 'tooltip');
            tip.setAttribute('data-i18n-skip', '');
            tip.hidden = true;
            document.body.appendChild(tip);
        }
        return tip;
    }

    function labelOf(el) {
        return (el.getAttribute('aria-label') || '').trim();
    }

    function drawn(node) {
        const box = node.getBoundingClientRect();
        return box.width > 1 && box.height > 1 && getComputedStyle(node).visibility !== 'hidden';
    }

    function iconOnly(el) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const parent = node.parentElement;
            if (/\p{L}/u.test(node.nodeValue) && parent && !parent.closest('svg') && drawn(parent)) return false;
        }
        return true;
    }

    function buttonAt(node) {
        const el = node && node.closest ? node.closest(TARGETS) : null;
        return el && el !== tip ? el : null;
    }

    function tipped(el) {
        return !!el && !!labelOf(el) && iconOnly(el);
    }

    function place(el) {
        const box = el.getBoundingClientRect();
        const width = tip.offsetWidth;
        const height = tip.offsetHeight;
        const viewW = document.documentElement.clientWidth || window.innerWidth;
        const viewH = document.documentElement.clientHeight || window.innerHeight;
        let top = box.top - height - GAP_PX;
        const below = top < EDGE_PX;
        if (below) top = box.bottom + GAP_PX;
        top = Math.max(EDGE_PX, Math.min(top, viewH - height - EDGE_PX));
        const left = Math.max(EDGE_PX, Math.min(box.left + box.width / 2 - width / 2, viewW - width - EDGE_PX));
        tip.style.top = Math.round(top) + 'px';
        tip.style.left = Math.round(left) + 'px';
        tip.dataset.side = below ? 'below' : 'above';
    }

    function hide() {
        clearTimeout(showTimer);
        clearTimeout(lingerTimer);
        pending = null;
        source = null;
        if (current) hiddenAt = Date.now();
        current = null;
        if (tip) tip.hidden = true;
    }

    function show(el, why) {
        clearTimeout(showTimer);
        clearTimeout(lingerTimer);
        pending = null;
        const text = el && el.isConnected && drawn(el) ? labelOf(el) : '';
        if (!text) {
            hide();
            return;
        }
        bubble().textContent = text;
        tip.hidden = false;
        current = el;
        source = why;
        place(el);
    }

    function soon(el, why) {
        if (current || Date.now() - hiddenAt < WARM_MS) {
            show(el, why);
            return;
        }
        clearTimeout(showTimer);
        pending = el;
        source = why;
        showTimer = setTimeout(() => show(el, why), DELAY_MS);
    }

    function cancelHold() {
        clearTimeout(holdTimer);
        holdTimer = null;
        press = null;
    }

    document.addEventListener('pointerover', (e) => {
        if (e.pointerType === 'touch') return;
        const el = buttonAt(e.target);
        if (el && (el === current || el === pending || el === quiet)) return;
        quiet = null;
        if (tipped(el)) soon(el, 'hover');
        else if (source === 'hover') hide();
    });

    document.addEventListener('pointerout', (e) => {
        if (e.pointerType === 'touch' || e.relatedTarget) return;
        quiet = null;
        if (source === 'hover') hide();
    });

    document.addEventListener('focusin', (e) => {
        const el = buttonAt(e.target);
        if (el !== e.target || !tipped(el)) return;
        let keyboard = false;
        try { keyboard = el.matches(':focus-visible'); } catch (_) { }
        if (keyboard) soon(el, 'focus');
    });

    document.addEventListener('focusout', (e) => {
        if (e.target === current || e.target === pending) hide();
    });

    document.addEventListener('pointerdown', (e) => {
        held = null;
        cancelHold();
        hide();
        const el = buttonAt(e.target);
        quiet = el;
        if (e.pointerType === 'mouse' || e.button > 0 || !tipped(el)) return;
        press = { el, id: e.pointerId, x: e.clientX, y: e.clientY };
        holdTimer = setTimeout(() => {
            holdTimer = null;
            held = el;
            show(el, 'touch');
        }, HOLD_MS);
    }, true);

    document.addEventListener('pointermove', (e) => {
        if (!press || e.pointerId !== press.id) return;
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP_PX) cancelHold();
    }, { capture: true, passive: true });

    for (const type of ['pointerup', 'pointercancel']) {
        document.addEventListener(type, () => {
            cancelHold();
            if (!held) return;
            const was = held;
            setTimeout(() => { if (held === was) held = null; }, CLICK_MS);
            if (current) {
                clearTimeout(lingerTimer);
                lingerTimer = setTimeout(hide, LINGER_MS);
            }
        }, true);
    }

    document.addEventListener('contextmenu', (e) => {
        const el = buttonAt(e.target);
        if (!el || !((press && press.el === el) || held === el)) return;
        e.preventDefault();
        if (held === el) return;
        cancelHold();
        held = el;
        show(el, 'touch');
    }, true);

    window.addEventListener('click', (e) => {
        if (held) {
            held = null;
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
        }
        if (current || pending) hide();
    }, true);

    window.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || !(current || pending)) return;
        const shown = !!current;
        hide();
        if (!shown) return;
        e.preventDefault();
        e.stopImmediatePropagation();
    }, true);

    document.addEventListener('scroll', () => { if (current || pending) hide(); }, { capture: true, passive: true });
    window.addEventListener('resize', () => { if (current || pending) hide(); });
    window.addEventListener('blur', () => {
        cancelHold();
        hide();
    });
})();
