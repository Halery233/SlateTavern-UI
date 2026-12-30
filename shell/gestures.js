// SlateTavern UI · Android Back Hook (TauriTavern).
// Chat / screen horizontal swipe gestures have been removed so SillyTavern's native swipe
// gestures and third-party touch / long-press drag-reorder controls work 100% untouched.

import { isMenuOpen, closeMenu } from './menu.js';
import { isDialogOpen, closeDialog } from './dialog.js';
import { ctx, flag, isCompact, isPhone, setInspector, getSettings, getPalette, toast, closeSelect2s } from './util.js';
import { local } from './store.js';
import { setTab as setMobileDockTab, getTab as getMobileDockTab } from './mobile-dock.js';
import { isWorldPickerOpen, closeWorldPicker } from './worldbook.js';
import { isSelectOpen as isApiSelectOpen, closeSelect as closeApiSelect } from './api.js';

let mounted = false;
let origHandleBack = null;
let wrappedHandleBack = null;
let lastRootBackAt = 0;
let swipeGuard = null;

const NATIVE_POPUP_SELECTOR = 'dialog.popup[open], .TH-popup, #dialogue_popup[style*="display: block"], #completion_prompt_manager_popup[style*="display: block"], #character_popup[style*="display: block"], #select_chat_popup[style*="display: block"]';
// SillyTavern's RossAscends-mods.js checks `$(e.target).closest('.last_mes') !== null`
// (which is always truthy in jQuery), so horizontal swipes anywhere inside #sheld—including
// scrolling the Quick Reply bar (#qr--bar) or composer—mistakenly trigger swipe-reply/greeting!
const SWIPE_GUARD_SELECTOR = '#form_sheld, #qr--bar, #qr-bar, #send_form, #stx-header, #stx-welcome, .stx-menu, .stx-dock, pre, table';

// One-time migration: older SlateTavern versions (<= 0.4.22) disabled `power_user.gestures`
// in memory, which ST could persist to settings.json on the next save. Restore it once so
// native SillyTavern horizontal swipe-to-switch-greeting / swipe-to-reroll works again,
// while still respecting if the user intentionally turns it off later.
function restoreNativeStGesturesOnce() {
    if (local.get('gesturesRestoredV1') === '1') return;
    const pu = ctx().powerUserSettings;
    if (!pu) return;
    if (pu.gestures === false) {
        pu.gestures = true;
        const cb = document.getElementById('gestures-checkbox');
        if (cb instanceof HTMLInputElement) cb.checked = true;
        try { ctx().saveSettingsDebounced?.(); } catch { /* ignore */ }
    }
    local.set('gesturesRestoredV1', '1');
}

// Kept as a compatibility export for callers; triggers the one-time restore once ST settings load.
export function suppressStGestures() {
    if (!mounted) return;
    restoreNativeStGesturesOnce();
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
        if (isApiSelectOpen()) {
            closeApiSelect();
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

function installSwipeGuard() {
    if (swipeGuard) return;
    swipeGuard = e => {
        if (!mounted) return;
        const el = e.target instanceof Element ? e.target : e.target?.parentElement;
        if (el?.closest?.(SWIPE_GUARD_SELECTOR)) {
            e.stopPropagation();
            e.stopImmediatePropagation();
        }
    };
    document.addEventListener('swiped-left', swipeGuard, true);
    document.addEventListener('swiped-right', swipeGuard, true);
}

function uninstallSwipeGuard() {
    if (!swipeGuard) return;
    document.removeEventListener('swiped-left', swipeGuard, true);
    document.removeEventListener('swiped-right', swipeGuard, true);
    swipeGuard = null;
}

export function mount(api) {
    unmount();
    mounted = true;
    restoreNativeStGesturesOnce();
    installSwipeGuard();
    installBackHook(api);
    if (!wrappedHandleBack && window.__TAURITAVERN_MAIN_READY__?.then) {
        window.__TAURITAVERN_MAIN_READY__.then(() => installBackHook(api)).catch(() => {});
    }
}

export function unmount() {
    mounted = false;
    uninstallSwipeGuard();
    uninstallBackHook();
}
