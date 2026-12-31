// SlateTavern UI · Extension Entrypoint.
// Standalone SillyTavern / TauriTavern extension:
// - Automatically injects modular CSS stylesheets (no JSON theme import required).
// - Respects `?classic` / `#classic` escape hatch.
// - Mounts a clean toggle inside ST's native Extensions panel so you can re-enable
//   the shell anytime after disabling it.

const VERSION = '0.5.8';
const BASE_URL = new URL('./', import.meta.url);
const CRITICAL_STYLESHEETS = [
    { rel: 'styles/00-tokens.css' },
    { rel: 'styles/01-layout.css' },
    { rel: 'styles/02-chat.css' },
    { rel: 'styles/03-composer.css' },
    { rel: 'styles/08-mobile.css', media: '(max-width: 640px)' },
];
// Loaded immediately after first paint (non-blocking) so boot curtain lifts ASAP
const DEFERRED_STYLESHEETS = [
    { rel: 'styles/04-settings.css' },
    { rel: 'styles/06-inspector.css' },
    { rel: 'styles/07-overlays-and-extensions.css' },
];
// Note: styles/05-complex-pages.css (127 KB) is injected on-demand by shell/util.js
// when Settings opens (or silently during post-boot idle time) — zero boot bandwidth!

let shellMod = null;
let appReady = false;
let bootCurtain = null;
let bootTimer = 0;

function isClassicOverride() {
    return /(?:^|[?&#])classic(?:=1|=true|&|$)/i.test(location.search + location.hash);
}

function isShellEnabledInSettings() {
    try {
        const s = SillyTavern.getContext()?.extensionSettings?.slateTavern;
        return s?.enabled !== false;
    } catch {
        return true;
    }
}

function getBootBg() {
    try {
        const saved = localStorage.getItem('stx_boot_bg');
        if (saved && /^#[0-9a-f]{3,8}$/i.test(saved)) return saved;
    } catch { /* ignore */ }
    return window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? '#f7f5f0' : '#141312';
}

function mountBootCurtain() {
    if (bootCurtain || document.body?.classList.contains('stx-shell-ready')) return;
    if (isClassicOverride() || !isShellEnabledInSettings()) return;
    const bg = getBootBg();
    const st = document.createElement('style');
    st.id = 'stx-boot-curtain';
    st.textContent = `html,body{background:${bg}!important}body:not(.stx-shell-ready)>*{opacity:0!important;pointer-events:none!important}`;
    (document.head || document.documentElement).appendChild(st);
    bootCurtain = st;
    clearTimeout(bootTimer);
    // Hard failsafe: never allow the curtain to block the screen longer than 650ms
    bootTimer = setTimeout(clearBootCurtain, 650);
}

function clearBootCurtain() {
    clearTimeout(bootTimer);
    bootTimer = 0;
    document.body?.classList.toggle('stx-shell-ready', !!shellMod?.isOn());
    if (bootCurtain) {
        bootCurtain.remove();
        bootCurtain = null;
    } else {
        document.getElementById('stx-boot-curtain')?.remove();
    }
}

const pendingCss = new WeakMap();
let syncId = 0;

function injectStylesheet({ rel, media }, wait = false, beforeEl = null) {
    const id = 'stx-css-' + rel.replace(/[^a-z0-9]/gi, '-');
    const existing = document.getElementById(id);
    if (existing) return pendingCss.get(existing) || null;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.dataset.stxStyle = '1';
    if (media) link.media = media;
    let p = null;
    if (wait) {
        p = new Promise(resolve => {
            let done = false;
            const finish = () => { if (!done) { done = true; resolve(); } };
            link.addEventListener('load', finish, { once: true });
            link.addEventListener('error', finish, { once: true });
            setTimeout(finish, 420);
        });
        pendingCss.set(link, p);
    }
    link.href = new URL(`${rel}?v=${VERSION}`, BASE_URL).href;
    if (beforeEl?.parentNode) beforeEl.before(link);
    else document.head.append(link);
    return p;
}

function ensureCriticalStylesLoaded() {
    const waits = [];
    const phoneNow = window.matchMedia?.('(max-width: 640px)')?.matches;
    for (const item of CRITICAL_STYLESHEETS) {
        const shouldWait = !item.media || phoneNow;
        const p = injectStylesheet(item, shouldWait);
        if (p) waits.push(p);
    }
    return waits.length ? Promise.all(waits) : Promise.resolve();
}

function loadDeferredStyles() {
    // Always insert 04/06/07 BEFORE 08-mobile.css so mobile overrides stay last in cascade order!
    const mobileAnchor = document.getElementById('stx-css-styles-08-mobile-css');
    for (const item of DEFERRED_STYLESHEETS) {
        const before = item.rel.startsWith('styles/04-')
            ? document.getElementById('stx-css-styles-05-complex-pages-css') || mobileAnchor
            : mobileAnchor;
        injectStylesheet(item, false, before);
    }
}

// Cover the async CSS/module load window immediately before ST paints raw vanilla chrome
mountBootCurtain();

async function syncShell() {
    const id = ++syncId;
    const want = !isClassicOverride() && isShellEnabledInSettings();
    if (want) {
        const cssReady = ensureCriticalStylesLoaded();
        try {
            shellMod ??= await import(`./shell/index.js?v=${VERSION}`);
            await cssReady;
            if (id === syncId && !isClassicOverride() && isShellEnabledInSettings()) {
                await shellMod.enable({ appReady });
            }
        } catch (err) {
            console.error('[SlateTavern] failed to load shell:', err);
        } finally {
            requestAnimationFrame(() => {
                if (id !== syncId) return;
                clearBootCurtain();
                if (shellMod?.isOn()) loadDeferredStyles();
            });
        }
    } else {
        clearBootCurtain();
        shellMod?.disable?.({ reload: false });
        document.querySelectorAll('link[data-stx-style="1"]').forEach(link => link.remove());
    }
}

function mountNativeExtensionCard() {
    if (document.getElementById('stx-native-ext-card')) return;
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;

    const card = document.createElement('div');
    card.id = 'stx-native-ext-card';
    card.className = 'inline-drawer';
    card.innerHTML = `
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>SlateTavern UI</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <label class="checkbox_label" for="stx_enable_shell">
                <input id="stx_enable_shell" type="checkbox" ${isShellEnabledInSettings() ? 'checked' : ''} />
                <span>启用 SlateTavern UI</span>
            </label>
            <small style="display:block;margin-top:6px;opacity:.75;">
                地址栏附加 <code>?classic</code> 可临时以原生界面启动；<code>Ctrl+K</code> 打开命令面板。
            </small>
        </div>
    `;
    host.prepend(card);

    const cb = card.querySelector('#stx_enable_shell');
    cb.addEventListener('change', async () => {
        const ctx = SillyTavern.getContext();
        ctx.extensionSettings.slateTavern ??= {};
        ctx.extensionSettings.slateTavern.enabled = cb.checked;
        ctx.saveSettingsDebounced?.();
        await syncShell();
    });
}

try {
    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource?.on?.(eventTypes.APP_READY, () => {
        appReady = true;
        mountNativeExtensionCard();
    });
    eventSource?.on?.(eventTypes.SETTINGS_LOADED, () => {
        mountNativeExtensionCard();
        syncShell();
    });
} catch { /* context initializes shortly */ }

// Start immediately so the shell frames the page before classic layout flashes
syncShell();

jQuery(() => {
    mountNativeExtensionCard();
    syncShell();
});
