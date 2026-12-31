// SlateTavern UI · Android Back Hook (TauriTavern).
// Chat / screen horizontal swipe gestures have been removed so SillyTavern's native swipe
// gestures and third-party touch / long-press drag-reorder controls work 100% untouched.

import { closeTagPicker } from './tags.js';
import { isMenuOpen, closeMenu } from './menu.js';
import { isDialogOpen, closeDialog } from './dialog.js';
import { flag, isCompact, isPhone, setInspector, getSettings, toast, closeSelect2s, hasVisibleNativePopup } from './util.js';
import { setTab as setMobileDockTab, getTab as getMobileDockTab } from './mobile-dock.js';
import { getLoaded } from './lazy.js';

let mounted = false;
let origHandleBack = null;
let wrappedHandleBack = null;
let lastRootBackAt = 0;
let swipeGuard = null;

// SillyTavern's RossAscends-mods.js checks `$(e.target).closest('.last_mes') !== null`
// (which is always truthy in jQuery), so horizontal swipes anywhere inside #sheld—including
// scrolling the Quick Reply bar (#qr--bar) or composer—mistakenly trigger swipe-reply/greeting!
const SWIPE_GUARD_SELECTOR = '#form_sheld, #qr--bar, #qr-bar, #send_form, #stx-header, #stx-welcome, .stx-menu, .stx-dock, pre, table';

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
        // Back on an overlay must interrupt the double-Back exit sequence.
        const previousRootBack = lastRootBackAt;
        lastRootBackAt = 0;

        // 1. Topmost Shell dialogs and menus
        if (isDialogOpen()) {
            closeDialog();
            return true;
        }
        if (closeTagPicker()) return true;
        if (document.getElementById('stx-color-picker-dim')) {
            getLoaded('color-picker')?.closeColorPicker();
            return true;
        }
        const wb = getLoaded('worldbook');
        if (wb?.isWorldPickerOpen?.()) {
            wb.closeWorldPicker();
            return true;
        }
        const apiMod = getLoaded('api');
        if (apiMod?.isSelectOpen?.()) {
            apiMod.closeSelect();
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

        // 2. Native modal popups sit above Settings/Sidebar → let TauriTavern close them first
        if (hasVisibleNativePopup()) {
            // Some hosts dismiss asynchronously and return no value.
            callOrig();
            return true;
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
        if (callOrig()) return true;

        // 6. Guard against accidental single edge-swipe killing the Android app
        if (isCompact()) {
            const now = Date.now();
            if (now - previousRootBack > 2000) {
                lastRootBackAt = now;
                toast('info', '再返回一次退出应用');
                return true;
            }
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
