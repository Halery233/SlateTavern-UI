// SlateTavern UI · Shell Coordinator (enable / disable / event routing / safe fallback).

import { local, appearance, applyAppearance, clearAppearance, importStPinsOnce } from './store.js';
import {
    ctx, h, flag, loadStCore, setShellApi, clearDeleteGuards, setComplexPagesCss, prewarmComplexPagesCss,
    ensureSettingsMounted, INSP_ID, isCompact, isPhone, uiZoom, setInspector, getSettings, toast,
} from './util.js';
import { getLoaded, loadMod } from './lazy.js';
import { closeMenu } from './menu.js';
import { closeDialog } from './dialog.js';
import * as coreFixes from './core-fixes.js';
import * as sidebar from './sidebar.js';
import * as header from './header.js';
import * as reading from './reading.js';
import * as composer from './composer.js';
import * as inspector from './inspector.js';
import * as keys from './keys.js';
import * as gestures from './gestures.js';
import * as compat from './compat.js';
import * as mobileDock from './mobile-dock.js';

const BODY_FLAGS = ['stx-welcome', 'stx-side-collapsed', 'stx-set-open', 'stx-set-dock', 'stx-insp-open', 'stx-generating', 'stx-kb-open'];

let on = false;
let shell = null;
let listeners = [];
let observers = [];
let timers = [];
let decorateRaf = 0;
let decorateTimer = 0;
let decorateFull = false;
let decorateHistory = false;
let compactMq = null;
let onCompactChange = null;
let phoneMq = null;

export const isOn = () => on;

function listen(type, fn) {
    if (!type) return;
    const { eventSource } = ctx();
    eventSource?.on?.(type, fn);
    listeners.push([type, fn]);
}

function later(fn, ms) {
    const t = setTimeout(() => {
        timers = timers.filter(x => x !== t);
        if (on) safe(fn)();
    }, ms);
    timers.push(t);
}

const debounced = (fn, ms) => {
    let t;
    observers.push({ disconnect: () => clearTimeout(t) });
    return () => {
        clearTimeout(t);
        t = setTimeout(() => { if (on) safe(fn)(); }, ms);
    };
};

function safe(fn) {
    return (...args) => {
        if (!on) return;
        try {
            const r = fn(...args);
            if (r && typeof r.catch === 'function') r.catch(handleError);
        } catch (e) {
            handleError(e);
        }
    };
}

function handleError(e) {
    console.error('[SlateTavern] runtime error:', e);
}

// Reserve 220 CSS pixels for the composer after the rail, frame and inspector.
// A temporary collapse must not overwrite the user's preferred desktop state.
let autoCollapsed = false;
function panelsCrowded() {
    const nav = parseFloat(document.body.style.getPropertyValue('--stx-nav-w')) || 248;
    return window.innerWidth / uiZoom() < 66 + nav + 356 + 220;
}

function fitDesktopPanels() {
    if (!on || isCompact()) return;
    if (flag.has('stx-insp-open') && panelsCrowded()) {
        if (!flag.has('stx-side-collapsed')) {
            autoCollapsed = true;
            flag.set('stx-side-collapsed', true);
        }
    } else if (autoCollapsed) {
        autoCollapsed = false;
        flag.set('stx-side-collapsed', false);
        sidebar.flushIfDirty();
    }
}

const api = {
    setCollapsed(v) {
        const next = !!v;
        autoCollapsed = false;
        if (!next && !isCompact() && flag.has('stx-insp-open') && panelsCrowded()) {
            setInspector(false, { persist: false }).catch(handleError);
        }
        flag.set('stx-side-collapsed', next);
        if (!isCompact()) local.set('sidebar', next ? 'collapsed' : 'open');
        if (!next) sidebar.flushIfDirty();
    },
    syncHeaderInspector(open) {
        header.syncInspectorButton(open);
    },
    refreshFooter() {
        sidebar.updateFooter();
    },
    disable() {
        disable({ reload: true });
    },
};

function updateWelcome() {
    if (!on) return;
    const c = ctx();
    const isWel = c.characterId === undefined && !c.groupId
        && (!!document.querySelector('#chat .welcomePanel') || !document.querySelector('#chat > .mes'));
    const was = flag.has('stx-welcome');
    flag.set('stx-welcome', isWel);
    if (isWel && !was) {
        sidebar.flushIfDirty();
        header.renderWelcome();
    }
    if (isWel !== was) mobileDock.syncWelcomeState(isWel);
}

function flushDecorations() {
    if (decorateFull || decorateHistory) {
        const historyOnly = !decorateFull;
        decorateFull = decorateHistory = false;
        reading.decorate(historyOnly);
    } else reading.decorateLast();
}

function scheduleDecorate(full = true) {
    if (!on) return;
    if (full) decorateFull = true;
    // Finish pending history/group updates immediately once streaming stops.
    if (decorateTimer && !flag.has('stx-generating')) {
        clearTimeout(decorateTimer);
        decorateTimer = 0;
    }
    if (decorateRaf || decorateTimer) return;
    if (flag.has('stx-generating')) {
        decorateTimer = setTimeout(safe(() => {
            decorateTimer = 0;
            if (flag.has('stx-generating')) reading.decorateLast();
            else flushDecorations();
        }), 220);
        return;
    }
    decorateRaf = requestAnimationFrame(safe(() => {
        decorateRaf = 0;
        flushDecorations();
    }));
}

function onPhoneChange() {
    if (!on) return;
    applyAppearance();
    getSettings()?.syncLayout()?.catch(handleError);
    if (isPhone() && flag.has('stx-welcome')) mobileDock.syncWelcomeState(true);
    sidebar.render();
}

function enhanceDrawer(el) {
    const name = { WorldInfo: 'worldbook', 'left-nav-panel': 'prompt',
        rm_api_block: 'api', 'user-settings-block': 'user-settings' }[el.id];
    const owner = shell;
    const active = () => on && owner === shell && el.classList.contains('openDrawer');
    if (name) loadMod(name).then(m => { if (active()) m.ensureMounted(); }).catch(handleError);
    if (getSettings()) getSettings().syncDrawerState(el.id, true);
    else ensureSettingsMounted().then(s => {
        if (active()) s?.syncDrawerState?.(el.id, true);
    }).catch(handleError);
}

function watchDrawers() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder) return;

    const mo = new MutationObserver(safe(recs => {
        for (const r of recs) {
            const el = r.target;
            if (!el.classList?.contains('drawer-content')) continue;
            const nowOpen = el.classList.contains('openDrawer');
            const wasOpen = /\bopenDrawer\b/.test(r.oldValue || '');
            if (nowOpen === wasOpen) continue;

            if (el.id === INSP_ID) {
                if (!nowOpen && !isCompact() && getSettings()?.isNavigating?.()) continue;
                flag.set('stx-insp-open', nowOpen);
                fitDesktopPanels();
                header.syncInspectorButton(nowOpen);
                inspector.sync();
            } else if (el.id) {
                if (nowOpen) {
                    setComplexPagesCss(true);
                    enhanceDrawer(el);
                } else {
                    getSettings()?.syncDrawerState?.(el.id, false);
                }
            }
        }
    }));

    const observeAll = () => {
        mo.disconnect();
        for (const el of holder.querySelectorAll('.drawer-content')) {
            mo.observe(el, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
        }
    };
    observeAll();

    const listMo = new MutationObserver(observeAll);
    listMo.observe(holder, { childList: true });
    observers.push(mo, listMo);
}

export async function enable({ appReady = false } = {}) {
    if (on) return;
    on = true;
    try {
        // Kick off ST core module imports in parallel — never block first-screen shell framing!
        loadStCore().catch(() => {});
        document.documentElement.classList.add('stx-html');
        document.body.classList.add('stx-shell');
        const app = appearance();
        coreFixes.mount({ isolateThemeCss: app.isolateThemeCss });
        applyAppearance({ deferFonts: true });
        if (local.get('fontFile.ui', null) || local.get('fontFile.read', null)) {
            loadMod('fonts').then(f => f.loadCustomFonts()).then(() => { if (on) applyAppearance(); }).catch(() => {});
        }

        if (isCompact() || local.get('sidebar') === 'collapsed') {
            flag.set('stx-side-collapsed', true);
        }
        compactMq = window.matchMedia('(max-width: 960px)');
        onCompactChange = e => {
            if (!on) return;
            autoCollapsed = false;
            const collapse = e.matches || local.get('sidebar') === 'collapsed';
            flag.set('stx-side-collapsed', collapse);
            fitDesktopPanels();
            if (!flag.has('stx-side-collapsed')) sidebar.flushIfDirty();
        };
        compactMq.addEventListener?.('change', onCompactChange);
        phoneMq = window.matchMedia('(max-width: 640px)');
        phoneMq.addEventListener?.('change', onPhoneChange);

        shell = h('div');
        shell.id = 'stx-shell';
        document.body.append(shell);
        setShellApi(api);

        sidebar.mount(shell, api);
        header.mount(shell, api);
        mobileDock.mount(shell);
        composer.mount();
        inspector.mount();
        keys.mount(api);
        gestures.mount(api);
        reading.mount();
        compat.mount();
        // Observe before the first interaction. Adopt pre-opened host drawers without
        // closing panels the user opens while recent chats are still loading.
        watchDrawers();
        const initial = document.querySelector('#top-settings-holder .drawer-content.openDrawer:not(#right-nav-panel)');
        setComplexPagesCss(!!initial);
        if (initial) enhanceDrawer(initial);
        if (document.getElementById(INSP_ID)?.classList.contains('openDrawer')) {
            flag.set('stx-insp-open', true);
            header.syncInspectorButton(true);
            inspector.sync();
        }

        window.addEventListener('resize', fitDesktopPanels);
        window.addEventListener('stx-nav-width', fitDesktopPanels);
        fitDesktopPanels();

        if (reading.patchTemplate() && document.querySelector('#chat > .mes')) {
            const c = ctx();
            if (c.characterId !== undefined || c.groupId) c.reloadCurrentChat?.()?.catch?.(() => {});
        }
        reading.decorate();
        updateWelcome();

        const { eventTypes: E } = ctx();
        const settleTail = debounced(() => reading.decorateLast(), 120);

        listen(E.APP_READY, safe(onReady));
        listen(E.CHAT_CHANGED, safe(() => {
            header.setGenerating(false);
            updateWelcome();
            sidebar.render();
            inspector.sync();
            sidebar.scheduleRefresh(isPhone() ? 950 : 260);
            scheduleDecorate();
            settleTail();
            composer.syncText();
        }));

        listen(E.MESSAGE_DELETED, () => scheduleDecorate(true));
        for (const t of [
            E.MESSAGE_SENT, E.MESSAGE_RECEIVED, E.MESSAGE_DELETED, E.MESSAGE_SWIPED,
            E.CHARACTER_MESSAGE_RENDERED, E.USER_MESSAGE_RENDERED, E.GENERATION_ENDED, E.GENERATION_STOPPED,
        ]) listen(t, inspector.scheduleChatCount);
        listen(E.MORE_MESSAGES_LOADED, safe(() => {
            decorateHistory = true;
            scheduleDecorate(false);
        }));
        for (const t of [
            E.MESSAGE_SWIPED, E.MESSAGE_UPDATED, E.MESSAGE_EDITED,
            E.CHARACTER_MESSAGE_RENDERED, E.USER_MESSAGE_RENDERED,
        ]) listen(t, () => scheduleDecorate(false));

        for (const t of [
            E.ONLINE_STATUS_CHANGED, E.CHATCOMPLETION_MODEL_CHANGED, E.CHATCOMPLETION_SOURCE_CHANGED,
            E.MAIN_API_CHANGED, E.CONNECTION_PROFILE_LOADED,
        ]) listen(t, safe(() => { composer.updateModel(); sidebar.updateFooter(); getLoaded('api')?.scheduleSync?.(); }));

        for (const t of [E.SETTINGS_LOADED, E.SETTINGS_UPDATED]) {
            listen(t, safe(() => { applyAppearance(); composer.updateModel(); sidebar.updateFooter(); }));
        }

        for (const t of [E.MESSAGE_SENT, E.GENERATION_ENDED, E.GENERATION_STOPPED, E.IMPERSONATE_READY]) {
            listen(t, safe(() => later(composer.syncText, 0)));
        }

        for (const t of [
            E.CHAT_CREATED, E.CHAT_DELETED, E.CHAT_RENAMED, E.GROUP_CHAT_CREATED, E.GROUP_CHAT_DELETED,
            E.CHARACTER_DELETED, E.CHARACTER_EDITED, E.CHARACTER_RENAMED, E.CHARACTER_DUPLICATED,
            E.CHARACTER_PAGE_LOADED, E.GROUP_UPDATED,
        ]) listen(t, safe(() => {
            if (t === E.CHARACTER_EDITED || t === E.CHARACTER_RENAMED || t === E.GROUP_UPDATED) {
                header.updateTitle(true);
            }
            sidebar.render();
            sidebar.scheduleRefresh(260);
            inspector.sync();
        }));

        listen(E.CHARACTER_EDITOR_OPENED, safe(() => inspector.sync()));
        listen(E.WORLDINFO_SETTINGS_UPDATED, safe(() => { header.updateTitle(); inspector.sync(); }));

        for (const t of [E.MESSAGE_SENT, E.MESSAGE_DELETED, E.MESSAGE_SWIPED]) {
            listen(t, safe(() => { header.updateTitle(); sidebar.scheduleRefresh(1200); }));
        }

        listen(E.PERSONA_CHANGED, safe(() => { sidebar.updateFooter(); header.renderWelcome(); inspector.sync(); }));
        listen(E.GENERATION_STARTED, safe((type, _opts, dryRun) => {
            if (!dryRun && type !== 'quiet') header.setGenerating(true);
        }));
        for (const t of [E.GENERATION_ENDED, E.GENERATION_STOPPED, E.MESSAGE_RECEIVED]) {
            listen(t, safe(() => {
                header.setGenerating(false);
                if (t === E.MESSAGE_RECEIVED) sidebar.scheduleRefresh(1200);
                scheduleDecorate(false);
                settleTail();
            }));
        }

        const chat = document.getElementById('chat');
        if (chat) {
            const welDeb = debounced(updateWelcome, 40);
            const mo = new MutationObserver(recs => {
                welDeb();
                // SillyTavern may replace the “load more” button alongside a prepend.
                const hasRemove = recs.some(r => Array.from(r.removedNodes).some(n => n.classList?.contains('mes')));
                scheduleDecorate(hasRemove);
            });
            mo.observe(chat, { childList: true });
            observers.push(mo);
        }

        // Auto-refresh Sidebar character/group list whenever ST imports, creates, duplicates, or deletes cards
        const charListEl = document.getElementById('rm_print_characters_block');
        if (charListEl) {
            const onCharsMutated = debounced(() => {
                sidebar.render();
                header.renderWelcome();
            }, 80);
            const charMo = new MutationObserver(onCharsMutated);
            charMo.observe(charListEl, { childList: true });
            observers.push(charMo);
        }

        // Fallback watcher on #character_import_file in case ST defers printCharacters() while panel is closed
        const importInput = document.getElementById('character_import_file');
        if (importInput) {
            const onImportChange = () => {
                const prevLen = (ctx().characters || []).length;
                let tries = 0;
                const poll = () => {
                    if (!on) return;
                    const curLen = (ctx().characters || []).length;
                    if (curLen !== prevLen) {
                        sidebar.render();
                        header.renderWelcome();
                        return;
                    }
                    if (++tries < 20) later(poll, 350);
                };
                later(poll, 350);
            };
            importInput.addEventListener('change', onImportChange);
            observers.push({ disconnect: () => importInput.removeEventListener('change', onImportChange) });
        }

        shell.addEventListener('stx-recent', safe(() => header.renderWelcome()));

        if (appReady || !document.getElementById('preloader')) onReady();
    } catch (e) {
        console.error('[SlateTavern] shell failed to start, falling back to classic UI', e);
        disable({ reload: false });
        toast('error', 'SlateTavern UI 启动失败，已自动退回原生界面。');
    }
}

let readyDone = false;
async function onReady() {
    if (!on || readyDone) return;
    readyDone = true;
    const owner = shell;
    await loadStCore();
    if (!on || owner !== shell) return;
    await importStPinsOnce();
    if (!on || owner !== shell) return;
    sidebar.updateFooter();
    header.updateTitle();
    composer.updateModel();
    reading.decorate();
    updateWelcome();
    sidebar.refresh().catch(handleError);
    // Quietly prewarm Settings, sub-page modules & complex-pages CSS right after first paint
    // so cold boot stays fast while clicking ANY Settings sub-page is 100% instant (zero white flash).
    later(() => {
        const warm = () => {
            if (!on || owner !== shell) return;
            prewarmComplexPagesCss();
            ensureSettingsMounted().catch(() => {});
            for (const name of ['worldbook', 'api', 'user-settings', 'prompt']) {
                loadMod(name).catch(() => {});
            }
        };
        if (typeof requestIdleCallback === 'function') requestIdleCallback(warm, { timeout: 1200 });
        else warm();
    }, 500);
    later(() => {
        ensureSettingsMounted().then(() => getLoaded('settings')?.checkUpdatesSilent?.()).catch(() => {});
    }, 3500);
}

export function disable({ reload = true } = {}) {
    if (!on) return;
    on = false;
    readyDone = false;
    autoCollapsed = false;
    window.removeEventListener('resize', fitDesktopPanels);
    window.removeEventListener('stx-nav-width', fitDesktopPanels);

    const { eventSource } = ctx();
    for (const [t, fn] of listeners) {
        try { eventSource?.removeListener?.(t, fn); } catch { /* ignore */ }
    }
    listeners = [];
    observers.forEach(o => o.disconnect());
    observers = [];
    timers.forEach(clearTimeout);
    timers = [];
    if (decorateRaf) cancelAnimationFrame(decorateRaf);
    decorateRaf = 0;
    if (decorateTimer) clearTimeout(decorateTimer);
    decorateTimer = 0;
    if (compactMq && onCompactChange) compactMq.removeEventListener?.('change', onCompactChange);
    phoneMq?.removeEventListener?.('change', onPhoneChange);
    phoneMq = compactMq = onCompactChange = null;
    decorateFull = decorateHistory = false;
    clearDeleteGuards();

    try { getLoaded('color-picker')?.closeColorPicker(); } catch { /* ignore */ }
    try { closeDialog(); } catch { /* ignore */ }
    try { closeMenu(); } catch { /* ignore */ }
    try { keys.unmount(); } catch { /* ignore */ }
    try { gestures.unmount(); } catch { /* ignore */ }
    try { compat.unmount(); } catch { /* ignore */ }
    try { getLoaded('worldbook')?.unmount?.(); } catch { /* ignore */ }
    try { getLoaded('prompt')?.unmount?.(); } catch { /* ignore */ }
    try { getLoaded('api')?.unmount?.(); } catch { /* ignore */ }
    try { getLoaded('user-settings')?.unmount?.(); } catch { /* ignore */ }
    try { getLoaded('settings')?.unmount?.(); } catch { /* ignore */ }
    try { inspector.unmount(); } catch { /* ignore */ }
    try { composer.unmount(); } catch { /* ignore */ }
    try { reading.restoreTemplate(); reading.unmount(); } catch { /* ignore */ }
    try { header.unmount(); } catch { /* ignore */ }
    try { mobileDock.unmount(); } catch { /* ignore */ }
    try { sidebar.unmount(); } catch { /* ignore */ }
    try { coreFixes.unmount(); } catch { /* ignore */ }
    try { getLoaded('fonts')?.unloadCustomFonts?.(); } catch { /* ignore */ }
    try { clearAppearance(); } catch { /* ignore */ }

    setShellApi(null);
    shell?.remove();
    shell = null;
    document.querySelectorAll('[id^="stx-"]').forEach(n => {
        if (n.id !== 'stx-native-ext-card') n.remove();
    });
    document.documentElement.classList.remove('stx-html');
    document.body.classList.remove('stx-shell', 'stx-shell-ready');
    for (const f of BODY_FLAGS) flag.set(f, false);

    // Sync checkbox inside ST's native Extensions settings card if present
    const cb = document.getElementById('stx_enable_shell');
    if (cb) cb.checked = false;

    if (reload) {
        const c = ctx();
        if (c.characterId !== undefined || c.groupId) c.reloadCurrentChat?.()?.catch?.(() => {});
    }
}
