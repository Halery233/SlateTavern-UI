// SlateTavern UI · Mobile Touch Swipe Gestures.
// - Swipe right  → open left sidebar (or go back from mobile Settings detail to menu, or close right inspector)
// - Swipe left   → close left sidebar (or open right inspector when in chat)
// Passive listeners only (zero scroll jank); ignores horizontal scrollers, inputs, popups, and QR bar.

import { isMenuOpen } from './menu.js';
import { ctx, flag, isCompact, setInspector, getSettings, getPalette } from './util.js';

let onStart = null;
let onEnd = null;
let onCancel = null;
let tracking = null;

const IGNORE_SELECTOR = 'input, textarea, select, [contenteditable="true"], #qr--bar, #qr-bar, pre, table, .select2-container, iframe';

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
    return !!document.querySelector('dialog.popup[open], .TH-popup, #completion_prompt_manager_popup[style*="display: block"], #character_popup[style*="display: block"]');
}

export function mount(api) {
    unmount();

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
            vw: window.innerWidth,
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
        if (absX < 58 || absX < absY * 1.45) return;

        // 1. Mobile Settings Level 2 (detail) → swipe right returns to Level 1 menu
        const settings = getSettings();
        if (settings?.isOpen?.()) {
            if (dx > 64 && settings.isMobileDetail?.() && start.x <= Math.max(140, start.vw * 0.5)) {
                settings.showMobileMenu();
            }
            return;
        }

        const sideOpen = !flag.has('stx-side-collapsed');
        const inspOpen = flag.has('stx-insp-open');

        // 2. Close an already-open drawer
        if (sideOpen) {
            if (dx < -55) api.setCollapsed(true);
            return;
        }
        if (inspOpen) {
            if (dx > 55) setInspector(false);
            return;
        }

        // 3. Open left sidebar (swipe right) or right inspector (swipe left)
        // Respect ST's optional swipe-to-regenerate gesture on #chat when enabled
        const stGesturesOn = !!ctx().powerUserSettings?.gestures;
        const onHeaderOrWelcome = !!start.target.closest('#stx-header, #stx-welcome');
        const zone = Math.max(115, start.vw * 0.42);

        if (dx > 0) {
            if (onHeaderOrWelcome || !stGesturesOn || start.x <= zone) {
                api.setCollapsed(false);
            }
        } else {
            const onWelcome = !!start.target.closest('#stx-welcome');
            if (!onWelcome && (onHeaderOrWelcome || !stGesturesOn || start.x >= start.vw - zone)) {
                setInspector(true);
            }
        }
    };

    onCancel = () => { tracking = null; };

    document.addEventListener('touchstart', onStart, { passive: true, capture: true });
    document.addEventListener('touchend', onEnd, { passive: true, capture: true });
    document.addEventListener('touchcancel', onCancel, { passive: true, capture: true });
}

export function unmount() {
    if (onStart) document.removeEventListener('touchstart', onStart, true);
    if (onEnd) document.removeEventListener('touchend', onEnd, true);
    if (onCancel) document.removeEventListener('touchcancel', onCancel, true);
    onStart = onEnd = onCancel = tracking = null;
}
