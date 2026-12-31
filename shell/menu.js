// SlateTavern UI · Lightweight Floating Context Menu.

import { icon } from './icons.js';
import { h, guard, uiZoom } from './util.js';

let activeMenu = null;
let activeAnchor = null;
let outsideCleanups = [];

function ensureLayer() {
    let layer = document.getElementById('stx-layer');
    if (!layer) {
        layer = h('div');
        layer.id = 'stx-layer';
        document.body.append(layer);
    }
    return layer;
}

export function isMenuOpen() {
    return !!activeMenu;
}

export function closeMenu() {
    for (const fn of outsideCleanups) fn();
    outsideCleanups = [];
    const restore = activeMenu?.contains(document.activeElement);
    activeMenu?.remove();
    activeMenu = null;
    if (activeAnchor) {
        activeAnchor.classList.remove('is-open');
        activeAnchor.setAttribute('aria-expanded', 'false');
        if (restore && activeAnchor.isConnected) activeAnchor.focus?.({ preventScroll: true });
        activeAnchor = null;
    }
}

export function openMenu(anchor, items, { align = 'start', id = '' } = {}) {
    closeMenu();
    const list = (items || []).filter(Boolean);
    if (!list.length) return null;

    const menu = guard(h('div', 'stx-menu'));
    if (id) menu.id = id;
    menu.setAttribute('role', 'menu');

    for (const item of list) {
        if (item.separator) {
            menu.append(h('div', 'stx-menu-sep'));
            continue;
        }
        const btn = h('button', 'stx-menu-item');
        btn.type = 'button';
        btn.setAttribute('role', 'menuitem');
        if (item.danger) btn.classList.add('is-danger');
        if (item.checked) btn.classList.add('is-checked');
        if (item.disabled) btn.disabled = true;

        btn.innerHTML = `${item.icon ? icon(item.icon, 15) : '<span style="width:15px;display:inline-block"></span>'}`
            + `<span class="stx-menu-label"></span>`
            + (item.hint ? `<span class="stx-menu-hint"></span>` : '');
        btn.querySelector('.stx-menu-label').textContent = item.label || '';
        if (item.hint) btn.querySelector('.stx-menu-hint').textContent = item.hint;

        btn.addEventListener('click', e => {
            e.stopPropagation();
            if (btn.disabled) return;
            closeMenu();
            try { item.onSelect?.(); } catch (err) { console.error('[SlateTavern] menu action failed', err); }
        });
        menu.append(btn);
    }

    ensureLayer().append(menu);
    activeMenu = menu;

    if (anchor instanceof Element) {
        activeAnchor = anchor;
        anchor.classList.add('is-open');
        anchor.setAttribute('aria-expanded', 'true');
        positionMenu(menu, anchor.getBoundingClientRect(), align);
    } else if (anchor && typeof anchor.x === 'number') {
        positionMenu(menu, { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y }, align);
    }

    const onDown = e => {
        if (!menu.contains(e.target) && !(anchor instanceof Element && anchor.contains(e.target))) {
            closeMenu();
        }
    };
    const onKey = e => {
        if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); }
    };
    const onResize = () => closeMenu();

    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize, { passive: true });
    outsideCleanups.push(
        () => document.removeEventListener('pointerdown', onDown, true),
        () => document.removeEventListener('keydown', onKey, true),
        () => window.removeEventListener('resize', onResize),
    );
    return menu;
}

function positionMenu(menu, rect, align) {
    const z = uiZoom();
    const pad = 10;
    const mw = menu.offsetWidth || 210;
    const mh = menu.offsetHeight || 200;
    const vw = window.innerWidth / z;
    const vh = window.innerHeight / z;
    const r = {
        left: rect.left / z,
        right: rect.right / z,
        top: rect.top / z,
        bottom: rect.bottom / z,
    };

    let left = align === 'end' ? r.right - mw : r.left;
    left = Math.max(pad, Math.min(left, vw - mw - pad));

    let top = r.bottom + 6;
    if (top + mh > vh - pad && r.top - mh - 6 >= pad) {
        top = r.top - mh - 6;
    } else {
        top = Math.max(pad, Math.min(top, vh - mh - pad));
    }

    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
}
