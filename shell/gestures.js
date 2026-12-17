// SlateTavern UI · Mobile Touch Swipe Gestures, ST Swipe Takeover & Android Back Hook.
// - Takes over horizontal touch swipes on mobile and cleanly blocks SillyTavern's native
//   swipe-to-reroll / switch-greeting gesture (without disabling `<` `>` swipe arrows).
// - Swipe right  → open left sidebar (or go back from mobile Settings detail to menu, or close right inspector)
// - Swipe left   → close left sidebar (or open right inspector when in chat)
// - Integrates with TauriTavern's `window.__TAURITAVERN_HANDLE_BACK__()` contract so Android system back
//   closes Shell overlays cleanly and guards against accidental single-swipe app exit on root screen.

import { isMenuOpen, closeMenu } from './menu.js';
import { ctx, flag, isCompact, setInspector, getSettings, getPalette, toast } from './util.js';

let onStart = null;
let onEnd = null;
let onCancel = null;
let onStSwipe = null;
let tracking = null;
let mounted = false;
let origHandleBack = null;
let wrappedHandleBack = null;
let lastRootBackAt = 0;
let savedStGestures = null;

const IGNORE_SELECTOR = 'input, textarea, select, [contenteditable="true"], #qr--bar, #qr-bar, pre, table, .select2-container, iframe';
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
    if (isMenuOpen() || getPalette()?.isOpen?.()) return true;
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

        // 1. Topmost Shell menus & Command Palette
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

        // 3. Shell Settings (Level 2 detail → Level 1 menu → close)
        const settings = getSettings();
        if (settings?.isOpen?.()) {
            if (settings.isMobileDetail?.()) settings.showMobileMenu();
            else settings.close();
            return true;
        }

        // 4. Right Inspector & Left Sidebar drawers
        if (flag.has('stx-insp-open')) {
            setInspector(false);
            return true;
        }
        if (isCompact() && !flag.has('stx-side-collapsed')) {
            api.setCollapsed(true);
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
        if (!target || hasHorizontalScroll(target)) return;

        const t = e.touches[0];
        tracking = {
            x: t.clientX,
            y: t.clientY,
            at: Date.now(),
            target,
        };
    };

    onEnd = e => {
        if (!tracking || e.changedTouches.length !== 1) { tracking = null; return; }
        const start = tracking;
        tracking = null;

        const dt = Date.now() - start.at;
        if (dt > 650) return;

        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (absX < 56 || absX < absY * 1.4) return;

        // 1. Mobile Settings Level 2 (detail) → swipe right from anywhere returns to Level 1 menu
        const settings = getSettings();
        if (settings?.isOpen?.()) {
            if (dx > 58 && settings.isMobileDetail?.()) {
                e.stopPropagation();
                settings.showMobileMenu();
            }
            return;
        }

        const sideOpen = !flag.has('stx-side-collapsed');
        const inspOpen = flag.has('stx-insp-open');

        // 2. Close an already-open drawer
        if (sideOpen) {
            if (dx < -52) {
                e.stopPropagation();
                api.setCollapsed(true);
            }
            return;
        }
        if (inspOpen) {
            if (dx > 52) {
                e.stopPropagation();
                setInspector(false);
            }
            return;
        }

        // 3. Full-screen horizontal swipe: right opens left sidebar, left opens right inspector (in chat)
        if (dx > 0) {
            e.stopPropagation();
            api.setCollapsed(false);
        } else if (!start.target.closest('#stx-welcome')) {
            e.stopPropagation();
            setInspector(true);
        }
    };

    onCancel = () => { tracking = null; };

    window.addEventListener('touchstart', onStart, { passive: true, capture: true });
    window.addEventListener('touchend', onEnd, { passive: true, capture: true });
    window.addEventListener('touchcancel', onCancel, { passive: true, capture: true });
}

export function unmount() {
    mounted = false;
    uninstallBackHook();
    restoreStGestures();
    if (onStSwipe) {
        for (const evt of ST_SWIPE_EVENTS) window.removeEventListener(evt, onStSwipe, true);
    }
    if (onStart) window.removeEventListener('touchstart', onStart, true);
    if (onEnd) window.removeEventListener('touchend', onEnd, true);
    if (onCancel) window.removeEventListener('touchcancel', onCancel, true);
    onStart = onEnd = onCancel = onStSwipe = tracking = null;
}
