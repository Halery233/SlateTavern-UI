// SlateTavern UI · Mobile 120fps Finger-Tracking Drawer Gestures, ST Swipe Takeover & Android Back Hook.
// - Live GPU translate3d finger-tracking for opening/closing the combined mobile drawer (zero stutter).
// - Defers horizontal-scroll DOM inspection until horizontal intent is detected (zero vertical-scroll overhead).
// - Blocks SillyTavern's native horizontal swipe-to-reroll / switch-greeting without disabling `<` `>` arrows.
// - Integrates with TauriTavern's `window.__TAURITAVERN_HANDLE_BACK__()` contract.

import { isMenuOpen, closeMenu } from './menu.js';
import { isDialogOpen, closeDialog } from './dialog.js';
import { ctx, flag, isCompact, isPhone, setInspector, getSettings, getPalette, toast, closeSelect2s } from './util.js';
import { setTab as setMobileDockTab, getTab as getMobileDockTab } from './mobile-dock.js';
import { isWorldPickerOpen, closeWorldPicker } from './worldbook.js';

let onStart = null;
let onMove = null;
let onEnd = null;
let onCancel = null;
let onStSwipe = null;
let tracking = null;
let dragRaf = 0;
let mounted = false;
let origHandleBack = null;
let wrappedHandleBack = null;
let lastRootBackAt = 0;
let savedStGestures = null;

const IGNORE_SELECTOR = 'input, textarea, select, [contenteditable="true"], #qr--bar, #qr-bar, pre, table, .select2-container, iframe';
const OWN_FIXED_CONTAINERS = new Set([
    'stx-shell', 'stx-settings', 'stx-sidebar', 'stx-rail', 'stx-header', 'stx-welcome',
    'stx-mobile-dock', 'sheld', 'top-settings-holder', 'right-nav-panel', 'form_sheld',
]);

function isThirdPartyFloating(el) {
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
        if (OWN_FIXED_CONTAINERS.has(cur.id) || cur.classList?.contains('drawer-content')) return false;
        const pos = getComputedStyle(cur).position;
        if (pos === 'fixed' || (pos === 'absolute' && cur.parentElement === document.body)) return true;
        cur = cur.parentElement;
    }
    return false;
}
const NATIVE_POPUP_SELECTOR = 'dialog.popup[open], .TH-popup, #dialogue_popup[style*="display: block"], #completion_prompt_manager_popup[style*="display: block"], #character_popup[style*="display: block"], #select_chat_popup[style*="display: block"]';
const ST_SWIPE_EVENTS = ['swiped-left', 'swiped-right', 'swiped', 'swipeleft', 'swiperight'];

function hasHorizontalScroll(el) {
    let cur = el;
    while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.matches?.(IGNORE_SELECTOR)) return true;
        if (cur.scrollWidth > cur.clientWidth + 6) {
            const ov = getComputedStyle(cur).overflowX;
            if (ov === 'auto' || ov === 'scroll') return true;
        }
        cur = cur.parentElement;
    }
    return false;
}

function hasBlockingOverlay() {
    if (isDialogOpen() || isMenuOpen() || getPalette()?.isOpen?.()) return true;
    return !!document.querySelector(NATIVE_POPUP_SELECTOR);
}

/** Suppress ST's native mobile horizontal swipe-to-reroll/greeting gesture in memory while Shell runs on compact screens */
export function suppressStGestures() {
    if (!mounted || !isCompact()) return;
    const pu = ctx().powerUserSettings;
    if (pu && pu.gestures) {
        if (savedStGestures === null) savedStGestures = true;
        pu.gestures = false;
    }
    const cb = document.getElementById('gestures-checkbox');
    if (cb && cb.checked) cb.checked = false;
}

function restoreStGestures() {
    if (savedStGestures === null) return;
    const pu = ctx().powerUserSettings;
    if (pu) pu.gestures = savedStGestures;
    const cb = document.getElementById('gestures-checkbox');
    if (cb) cb.checked = !!savedStGestures;
    savedStGestures = null;
}

function clearDrawerDrag() {
    if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; }
    document.body.removeAttribute('data-stx-drawer-dragging');
    const rail = document.getElementById('stx-rail');
    const side = document.getElementById('stx-sidebar');
    const dim = document.getElementById('stx-mobile-dim');
    if (rail) rail.style.removeProperty('transform');
    if (side) side.style.removeProperty('transform');
    if (dim) {
        dim.style.removeProperty('opacity');
        dim.style.removeProperty('display');
    }
}

function applyDrawerDrag(progress, totalW, phone) {
    const p = Math.max(0, Math.min(1, progress));
    const offset = Math.round((p - 1) * totalW);
    const rail = document.getElementById('stx-rail');
    const side = document.getElementById('stx-sidebar');
    const dim = document.getElementById('stx-mobile-dim');
    if (phone && rail) rail.style.transform = `translate3d(${offset}px, 0, 0)`;
    if (side) side.style.transform = `translate3d(${offset}px, 0, 0)`;
    if (dim) {
        dim.style.display = 'block';
        dim.style.opacity = String(Number(p.toFixed(3)));
    }
}

function installBackHook(api) {
    if (!mounted || wrappedHandleBack) return;
    const prev = window.__TAURITAVERN_HANDLE_BACK__;
    if (typeof prev !== 'function') return;

    origHandleBack = prev;
    const callOrig = () => {
        try { return !!origHandleBack?.(); } catch { return false; }
    };
    wrappedHandleBack = () => {
        if (!mounted) return callOrig();

        // 1. Topmost Shell dialogs, menus & Command Palette
        if (isDialogOpen()) {
            closeDialog();
            return true;
        }
        if (isWorldPickerOpen()) {
            closeWorldPicker();
            return true;
        }
        if (document.querySelector('.select2-container--open')) {
            closeSelect2s();
            return true;
        }
        if (isMenuOpen()) {
            closeMenu();
            return true;
        }
        const pal = getPalette();
        if (pal?.isOpen?.()) {
            pal.close();
            return true;
        }

        // 2. Native modal popups sit above Settings/Sidebar → let TauriTavern close them first
        if (document.querySelector(NATIVE_POPUP_SELECTOR)) {
            if (callOrig()) return true;
        }

        // 3. Shell Settings (Level 2 detail from menu → Level 1 menu; Dock tab wi/settings → 对话 tab; otherwise close)
        const settings = getSettings();
        if (settings?.isOpen?.()) {
            if (isPhone() && flag.has('stx-welcome') && settings.isDockMode?.()) {
                setMobileDockTab('chats');
                return true;
            }
            if (settings.canGoBackToMenu?.()) {
                settings.showMobileMenu();
            } else if (isPhone() && flag.has('stx-welcome')) {
                setMobileDockTab('chats');
            } else {
                settings.close();
            }
            return true;
        }

        // 4. Right Inspector & Tablet Left Sidebar drawers
        if (flag.has('stx-insp-open')) {
            setInspector(false);
            return true;
        }
        if (isCompact() && !isPhone() && !flag.has('stx-side-collapsed')) {
            api.setCollapsed(true);
            return true;
        }

        // 4b. On Phone Hub non-default tab (角色), Back returns to 对话 tab before exit prompt
        if (isPhone() && flag.has('stx-welcome') && getMobileDockTab() !== 'chats') {
            setMobileDockTab('chats');
            return true;
        }

        // 5. Fallback to TauriTavern native handler
        if (callOrig()) {
            lastRootBackAt = 0;
            return true;
        }

        // 6. Guard against accidental single edge-swipe killing the Android app
        if (isCompact()) {
            const now = Date.now();
            if (now - lastRootBackAt > 2000) {
                lastRootBackAt = now;
                toast('info', '再返回一次退出应用');
                return true;
            }
            lastRootBackAt = 0;
        }
        return false;
    };
    window.__TAURITAVERN_HANDLE_BACK__ = wrappedHandleBack;
}

function uninstallBackHook() {
    if (wrappedHandleBack && window.__TAURITAVERN_HANDLE_BACK__ === wrappedHandleBack) {
        window.__TAURITAVERN_HANDLE_BACK__ = origHandleBack;
    }
    origHandleBack = null;
    wrappedHandleBack = null;
    lastRootBackAt = 0;
}

export function mount(api) {
    unmount();
    mounted = true;

    suppressStGestures();
    installBackHook(api);
    if (!wrappedHandleBack && window.__TAURITAVERN_MAIN_READY__?.then) {
        window.__TAURITAVERN_MAIN_READY__.then(() => installBackHook(api)).catch(() => {});
    }

    // Block ST's swiped-left / swiped-right custom events on mobile before #chat/document listeners run
    onStSwipe = e => {
        if (!isCompact()) return;
        const t = e.target;
        if (t === document || t === document.body || (t instanceof Element && t.closest('#chat, #sheld, #stx-shell, #stx-header, #stx-welcome'))) {
            e.stopImmediatePropagation();
            e.preventDefault();
        }
    };
    for (const evt of ST_SWIPE_EVENTS) window.addEventListener(evt, onStSwipe, true);

    onStart = e => {
        tracking = null;
        if (!isCompact() || e.touches.length !== 1) return;
        if (hasBlockingOverlay()) return;

        const target = e.target instanceof Element ? e.target : null;
        if (!target || target.closest(IGNORE_SELECTOR) || isThirdPartyFloating(target)) return;

        const t = e.touches[0];
        const sideOpen = !flag.has('stx-side-collapsed');
        const inspOpen = flag.has('stx-insp-open');
        const setOpen = !!getSettings()?.isOpen?.();
        tracking = {
            x: t.clientX,
            y: t.clientY,
            lastX: t.clientX,
            at: Date.now(),
            target,
            sideOpen,
            inspOpen,
            setOpen,
            axis: null,        // null | 'h' | 'v'
            draggingSide: false,
            totalW: 0,
            phone: isPhone(),
        };
    };

    onMove = e => {
        if (!tracking || e.touches.length !== 1) return;
        const t = e.touches[0];
        const dx = t.clientX - tracking.x;
        const dy = t.clientY - tracking.y;
        tracking.lastX = t.clientX;

        if (!tracking.axis) {
            const absX = Math.abs(dx);
            const absY = Math.abs(dy);
            if (absX < 10 && absY < 10) return;
            if (absY >= absX * 0.9 || hasHorizontalScroll(tracking.target)) {
                tracking.axis = 'v';
                return;
            }
            tracking.axis = 'h';

            // Begin live GPU finger-tracking ONLY on Tablet (641-960px); Phone uses bottom Capsule Dock
            if (!tracking.phone && !tracking.setOpen && !tracking.inspOpen) {
                const openingSide = !tracking.sideOpen && dx > 0;
                const closingSide = tracking.sideOpen && dx < 0;
                if (openingSide || closingSide) {
                    const sideEl = document.getElementById('stx-sidebar');
                    const sideW = sideEl?.offsetWidth || 280;
                    tracking.totalW = sideW;
                    tracking.draggingSide = true;
                    document.body.setAttribute('data-stx-drawer-dragging', '');
                }
            }
        }

        if (tracking.axis !== 'h' || !tracking.draggingSide) return;

        tracking.progress = tracking.sideOpen
            ? 1 + dx / tracking.totalW
            : dx / tracking.totalW;

        if (!dragRaf) {
            dragRaf = requestAnimationFrame(() => {
                dragRaf = 0;
                if (tracking?.draggingSide) applyDrawerDrag(tracking.progress, tracking.totalW, tracking.phone);
            });
        }
    };

    onEnd = e => {
        if (!tracking || e.changedTouches.length !== 1) {
            clearDrawerDrag();
            tracking = null;
            return;
        }
        const start = tracking;
        tracking = null;

        const dt = Math.max(1, Date.now() - start.at);
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        // Live-dragged sidebar snap decision (distance > 28% OR quick flick > 0.35 px/ms)
        if (start.draggingSide) {
            e.stopPropagation();
            clearDrawerDrag();
            const velocity = absX / dt;
            const threshold = start.totalW * 0.28;
            if (start.sideOpen) {
                const shouldClose = dx < -threshold || (dx < -34 && velocity > 0.32);
                api.setCollapsed(shouldClose);
            } else {
                const shouldOpen = dx > threshold || (dx > 34 && velocity > 0.32);
                api.setCollapsed(!shouldOpen);
            }
            return;
        }

        if (start.axis === 'v' || dt > 650 || absX < 54 || absX < absY * 1.4) return;
        if (hasHorizontalScroll(start.target)) return;

        // 1. Mobile Settings Level 2 (detail) → swipe right returns to Level 1 menu (or closes direct page)
        const settings = getSettings();
        if (settings?.isOpen?.()) {
            if (dx > 56 && settings.isMobileDetail?.()) {
                e.stopPropagation();
                if (settings.canGoBackToMenu?.()) settings.showMobileMenu();
                else settings.close();
            }
            return;
        }

        // 2. Close right inspector or open right inspector (swipe left in chat)
        if (start.inspOpen) {
            if (dx > 50) {
                e.stopPropagation();
                setInspector(false);
            }
            return;
        }

        if ((start.phone || !start.sideOpen) && dx < 0 && !flag.has('stx-welcome')) {
            e.stopPropagation();
            setInspector(true);
        }
    };

    onCancel = () => {
        clearDrawerDrag();
        tracking = null;
    };

    window.addEventListener('touchstart', onStart, { passive: true, capture: true });
    window.addEventListener('touchmove', onMove, { passive: true, capture: true });
    window.addEventListener('touchend', onEnd, { passive: true, capture: true });
    window.addEventListener('touchcancel', onCancel, { passive: true, capture: true });
}

export function unmount() {
    mounted = false;
    clearDrawerDrag();
    uninstallBackHook();
    restoreStGestures();
    if (onStSwipe) {
        for (const evt of ST_SWIPE_EVENTS) window.removeEventListener(evt, onStSwipe, true);
    }
    if (onStart) window.removeEventListener('touchstart', onStart, true);
    if (onMove) window.removeEventListener('touchmove', onMove, true);
    if (onEnd) window.removeEventListener('touchend', onEnd, true);
    if (onCancel) window.removeEventListener('touchcancel', onCancel, true);
    onStart = onMove = onEnd = onCancel = onStSwipe = tracking = null;
}
