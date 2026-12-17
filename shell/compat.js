// SlateTavern UI · Third-Party Extension Auto-Discovery & Compatibility Layer.
// Solves key adaptation issues:
// 1. Discovers any third-party drawers / buttons injected into #top-settings-holder
//    (e.g. Memory/Summary plugins, Trackers, Preset/Regex/TavernHelper topbar icons)
//    and exposes them in BOTH the Header Extension Dock AND the Settings Modal Nav.
// 2. Keeps floating panels in #movingDivs co-existable & click-to-front instead of
//    forcibly closing sibling plugin panels.

import { BUILTIN_DRAWER_IDS, clickSt, openSettings, getSettings } from './util.js';
import { syncFloating } from './header.js';
import { renderRailExtensions } from './sidebar.js';

let holderMo = null;
let movingMo = null;
let movingClick = null;
let scanTimer = 0;
let topZ = 4010;

function extractFaClass(el) {
    const iconEl = el?.querySelector?.('[class*="fa-"]') || (el?.className?.includes?.('fa-') ? el : null);
    if (!iconEl) return '';
    return [...iconEl.classList]
        .filter(c => c.startsWith('fa') && c !== 'fa-fw')
        .join(' ');
}

function discoverTopbarExtensions() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return;

    const dockItems = [];
    const drawerPages = [];

    for (const child of holder.children) {
        if (child.id === 'stx-topbar-host') continue;

        if (child.classList.contains('drawer')) {
            const content = child.querySelector(':scope > .drawer-content');
            const panelId = content?.id || '';
            if (panelId && BUILTIN_DRAWER_IDS.has(panelId)) continue;
            // Ignore hidden/empty placeholder drawers with no icon
            const toggle = child.querySelector(':scope > .drawer-toggle');
            const iconNode = toggle?.querySelector('.drawer-icon') || toggle;
            if (!iconNode) continue;

            const title = iconNode.getAttribute('title')
                || toggle?.getAttribute('title')
                || content?.querySelector('h3, h4, b')?.textContent?.trim()
                || panelId
                || '第三方扩展';
            const faClass = extractFaClass(iconNode);

            if (panelId) {
                drawerPages.push({ panelId, name: title.slice(0, 18), faClass });
                dockItems.push({
                    name: title,
                    title,
                    faClass,
                    onOpen: () => openSettings(`extdrawer:${panelId}`),
                });
            } else {
                const trigger = toggle || iconNode;
                dockItems.push({
                    name: title,
                    title,
                    faClass,
                    onOpen: () => clickSt(trigger),
                });
            }
        } else if (child.matches?.('button, .menu_button, .drawer-icon, [role="button"]')) {
            // Standalone third-party topbar trigger button (e.g. TauriTavern or modal plugin)
            if (child.id === 'tauritavern_settings_button') continue; // Dedicated entry in Settings
            const title = child.getAttribute('title') || child.getAttribute('aria-label') || child.textContent.trim() || '扩展快捷按钮';
            const faClass = extractFaClass(child);
            dockItems.push({
                name: title,
                title,
                faClass,
                onOpen: () => clickSt(child),
            });
        }
    }

    renderRailExtensions(dockItems);
    getSettings()?.setExtraDrawerPages?.(drawerPages);
}

function scheduleScan() {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(discoverTopbarExtensions, 120);
}

export function mount() {
    unmount();
    const holder = document.getElementById('top-settings-holder');
    if (holder) {
        holderMo = new MutationObserver(scheduleScan);
        holderMo.observe(holder, { childList: true });
        discoverTopbarExtensions();
    }

    // Co-existable floating panels in #movingDivs: click-to-front + header sync
    const mov = document.getElementById('movingDivs');
    if (mov) {
        movingMo = new MutationObserver(() => syncFloating());
        movingMo.observe(mov, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
        movingClick = e => {
            const panel = e.target.closest?.('#movingDivs > .drawer-content');
            if (panel) panel.style.zIndex = String(++topZ);
        };
        mov.addEventListener('pointerdown', movingClick, true);
    }
}

export function unmount() {
    clearTimeout(scanTimer);
    holderMo?.disconnect();
    movingMo?.disconnect();
    if (movingClick) document.getElementById('movingDivs')?.removeEventListener('pointerdown', movingClick, true);
    holderMo = movingMo = movingClick = null;
}
