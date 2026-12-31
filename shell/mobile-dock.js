// SlateTavern UI · Mobile Bottom Floating Capsule Dock Hub (≤ 640px).
// Provides native 4-tab mobile navigation (对话 | 角色 | 世界书 | 设置) with:
// - Keep-alive drawer caching (never tears down #WorldInfo on tab switches → < 2ms instant switch!)
// - Zero forced synchronous reflows (pure compositor-thread Web Animations API)
// - Immediate tactile Dock pill response before first-time drawer hydration.

import { icon } from './icons.js';
import { h, guard, flag, isPhone, getSettings, ensureSettingsMounted, openSettings, closeSelect2s } from './util.js';
import { setSegment } from './sidebar.js';
import { getLoaded } from './lazy.js';

const TABS = [
    { id: 'chats',    label: '对话',   icon: 'message-square' },
    { id: 'chars',    label: '角色',   icon: 'users' },
    { id: 'wi',       label: '世界书', icon: 'book-open' },
    { id: 'settings', label: '设置',   icon: 'settings' },
];

let dock = null;
let navigation = 0;
let currentTab = 'chats';
let onSegChange = null;
let onSetClosed = null;
let onSetMenu = null;
let onFocusIn = null;
let onFocusOut = null;
let onViewportResize = null;
let kbBlurTimer = 0;
let baseViewportH = 0;
let purgeTimer = 0;

function isTextEditable(el) {
    if (!(el instanceof HTMLElement)) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === 'TEXTAREA') return !el.readOnly && !el.disabled;
    if (el.tagName === 'INPUT') {
        if (el.readOnly || el.disabled) return false;
        const t = (el.type || 'text').toLowerCase();
        return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color', 'hidden'].includes(t);
    }
    return false;
}

export const getTab = () => currentTab;

function updateButtons() {
    if (!dock) return;
    document.body.dataset.stxMobileTab = currentTab;
    for (const b of dock.querySelectorAll('.stx-dock-tab')) {
        const active = b.dataset.dock === currentTab;
        b.tabIndex = active ? 0 : -1;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
    }
}

/** Pure compositor-thread transition with ZERO synchronous layout reflow */
function glideIn(targets) {
    if (document.body.classList.contains('reduced-motion')
        || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const list = (Array.isArray(targets) ? targets : [targets]).filter(Boolean);
    for (const el of list) {
        if (typeof el.animate !== 'function') continue;
        try {
            el.getAnimations?.().forEach(a => a.cancel());
            el.animate(
                [
                    { opacity: 0.45, transform: 'translate3d(0, 5px, 0)' },
                    { opacity: 1,    transform: 'translate3d(0, 0, 0)' },
                ],
                { duration: 145, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            );
        } catch { /* ignore */ }
    }
}

export async function setTab(next, { silent = false } = {}) {
    closeSelect2s();
    getLoaded('worldbook')?.closeWorldPicker?.();
    if (!TABS.some(t => t.id === next)) next = 'chats';
    const request = ++navigation;
    const prev = currentTab;
    currentTab = next;
    updateButtons();

    if (!isPhone()) return;
    const settings = getSettings();
    // A cold module load can resolve after the user has already left this tab.
    if (!settings && (next === 'wi' || next === 'settings')) {
        await ensureSettingsMounted();
        if (request !== navigation || next !== currentTab || !dock || !isPhone()) return;
    }

    if (next === 'chats' || next === 'chars') {
        const wasSidebar = prev === 'chats' || prev === 'chars';
        setSegment(next, true);
        if (settings?.isOpen?.()) {
            // Keep #WorldInfo hydrated in place (hidden by CSS) so switching back is instant
            await settings.close({ instant: true, keepDrawers: true });
        }
        if (request !== navigation || currentTab !== next) return;
        if (!silent && prev !== next) {
            glideIn(wasSidebar
                ? document.querySelector('#stx-sidebar .stx-side-list')
                : [
                    document.querySelector('#stx-sidebar .stx-side-head'),
                    document.querySelector('#stx-sidebar .stx-tag-bar'),
                    document.querySelector('#stx-sidebar .stx-side-list'),
                ]);
        }
        return;
    }

    if (next === 'wi') {
        const wi = document.getElementById('WorldInfo');
        const alreadyWarm = !!wi?.classList.contains('openDrawer');
        if (!alreadyWarm) {
            // Let the active Dock pill paint cleanly on this frame before ST hydrates WorldInfo
            await new Promise(r => requestAnimationFrame(r));
            if (request !== navigation || currentTab !== 'wi' || !isPhone()) return;
        }
        await openSettings('wi', { dockTab: true });
        if (request !== navigation || currentTab !== 'wi') return;
        if (!silent && prev !== next) {
            // Animate only the lightweight viewport-clipped #WorldInfo frame (never giant #world_popup!)
            glideIn([
                document.querySelector('#stx-settings .stx-set-head'),
                document.getElementById('WorldInfo'),
            ]);
        }
        return;
    }

    if (next === 'settings') {
        await openSettings(null, { dockTab: true });
        if (request !== navigation || currentTab !== 'settings') return;
        if (!silent && prev !== next) {
            glideIn(document.querySelector('#stx-settings .stx-set-nav'));
        }
    }
}

/** Called when entering or leaving a chat so the Hub always resumes cleanly on 对话/角色 */
export function syncWelcomeState(isWelcome) {
    if (!dock) return;
    if (!isPhone()) return;
    clearTimeout(purgeTimer);
    purgeTimer = 0;
    if (!isWelcome) {
        if (currentTab === 'wi' || currentTab === 'settings') {
            currentTab = 'chats';
            updateButtons();
        }
        // Defer cleaning up kept-alive Hub drawers so entering a chat stays responsive
        purgeTimer = setTimeout(() => {
            purgeTimer = 0;
            if (!flag.has('stx-welcome')) getSettings()?.purgeKeepAlive?.();
        }, 450);
        return;
    }
    if (!getSettings()?.isOpen() && (currentTab === 'settings' || currentTab === 'wi')) {
        onSetClosed();
    }
    if (currentTab === 'chats' || currentTab === 'chars') {
        setSegment(currentTab, true);
    }
    updateButtons();
}

export function mount(shell) {
    unmount();
    dock = guard(h('nav'));
    dock.id = 'stx-mobile-dock';
    dock.setAttribute('role', 'tablist');
    dock.setAttribute('aria-label', '主导航');
    dock.innerHTML = TABS.map(t => `
        <button type="button" role="tab" class="stx-dock-tab" data-dock="${t.id}">
            ${icon(t.icon, 20)}
            <span>${t.label}</span>
        </button>
    `).join('');

    dock.addEventListener('keydown', e => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
        const index = TABS.findIndex(t => t.id === e.target.dataset.dock);
        if (index < 0) return;
        let next;
        switch (e.key) {
            case 'ArrowLeft': next = (index + TABS.length - 1) % TABS.length; break;
            case 'ArrowRight': next = (index + 1) % TABS.length; break;
            case 'Home': next = 0; break;
            case 'End': next = TABS.length - 1; break;
            default: return;
        }
        e.preventDefault();
        const target = dock.children[next];
        target.focus({ preventScroll: true });
        if (target.dataset.dock !== currentTab) setTab(target.dataset.dock);
    });

    dock.addEventListener('click', e => {
        const b = e.target.closest('.stx-dock-tab');
        if (!b || b.dataset.dock === currentTab) return;
        setTab(b.dataset.dock);
    });

    onSegChange = e => {
        if (!isPhone() || !flag.has('stx-welcome')) return;
        const seg = e.detail;
        const mapped = seg === 'chats' ? 'chats' : 'chars';
        if (currentTab !== mapped) {
            currentTab = mapped;
            updateButtons();
        }
    };
    shell.addEventListener('stx-seg-change', onSegChange);

    onSetClosed = () => {
        // Settings may have closed after rotating out of the phone layout.
        if (!flag.has('stx-welcome')) return;
        if (currentTab === 'wi' || currentTab === 'settings') {
            const sideSeg = document.getElementById('stx-sidebar')?.dataset?.segment;
            currentTab = sideSeg === 'chats' ? 'chats' : 'chars';
            updateButtons();
        }
    };
    document.addEventListener('stx-settings-closed', onSetClosed);

    onSetMenu = () => {
        if (!isPhone() || !flag.has('stx-welcome')) return;
        if (currentTab !== 'settings') {
            currentTab = 'settings';
            updateButtons();
        }
    };
    document.addEventListener('stx-settings-menu', onSetMenu);

    // Hide the Dock only when the viewport shrinks, so hardware keyboards keep navigation.
    // Strictly scoped to the Welcome/Hub screen (`data-stx-welcome`) so focusing #send_textarea
    // inside a chat NEVER mutates document.body attributes or triggers a full-page style recalc!
    const curVpH = () => Math.round(window.visualViewport?.height || window.innerHeight || 0);
    baseViewportH = curVpH();

    onFocusIn = e => {
        // Moving from a text input to a button must not cancel the pending dock restore.
        if (!isPhone() || !flag.has('stx-welcome') || !isTextEditable(e.target)) return;
        clearTimeout(kbBlurTimer);
        kbBlurTimer = 0;
        onViewportResize();
    };
    onFocusOut = () => {
        if (!isPhone() || !flag.has('stx-kb-open')) return;
        clearTimeout(kbBlurTimer);
        kbBlurTimer = setTimeout(() => {
            kbBlurTimer = 0;
            if (!isTextEditable(document.activeElement) || !flag.has('stx-welcome')) {
                flag.set('stx-kb-open', false);
            }
        }, 80);
    };
    onViewportResize = () => {
        if (!isPhone() || !flag.has('stx-welcome') || !isTextEditable(document.activeElement)) {
            baseViewportH = curVpH();
            if (flag.has('stx-kb-open')) flag.set('stx-kb-open', false);
            return;
        }
        const hNow = curVpH();
        if (hNow > baseViewportH) baseViewportH = hNow;
        const shrunk = baseViewportH > 0 && baseViewportH - hNow > 120;
        if (shrunk) {
            if (!flag.has('stx-kb-open')) flag.set('stx-kb-open', true);
        } else if (flag.has('stx-kb-open') && baseViewportH - hNow < 80) {
            // Keyboard dismissed via Android's down-arrow button while input still focused
            flag.set('stx-kb-open', false);
        }
    };

    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.visualViewport?.addEventListener('resize', onViewportResize);
    window.addEventListener('resize', onViewportResize, { passive: true });

    document.body.append(dock);
    currentTab = 'chats';
    updateButtons();
}

export function unmount() {
    navigation++;
    clearTimeout(purgeTimer);
    purgeTimer = 0;
    clearTimeout(kbBlurTimer);
    kbBlurTimer = 0;
    if (onSegChange) {
        document.getElementById('stx-shell')?.removeEventListener('stx-seg-change', onSegChange);
        onSegChange = null;
    }
    if (onSetClosed) {
        document.removeEventListener('stx-settings-closed', onSetClosed);
        onSetClosed = null;
    }
    if (onSetMenu) {
        document.removeEventListener('stx-settings-menu', onSetMenu);
        onSetMenu = null;
    }
    if (onFocusIn) {
        document.removeEventListener('focusin', onFocusIn, true);
        onFocusIn = null;
    }
    if (onFocusOut) {
        document.removeEventListener('focusout', onFocusOut, true);
        onFocusOut = null;
    }
    if (onViewportResize) {
        window.visualViewport?.removeEventListener('resize', onViewportResize);
        window.removeEventListener('resize', onViewportResize);
        onViewportResize = null;
    }
    flag.set('stx-kb-open', false);
    dock?.remove();
    dock = null;
    delete document.body.dataset.stxMobileTab;
}
