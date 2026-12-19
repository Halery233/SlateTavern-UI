// SlateTavern UI · Extension Entrypoint.
// Standalone SillyTavern / TauriTavern extension:
// - Automatically injects modular CSS stylesheets (no JSON theme import required).
// - Respects `?classic` / `#classic` escape hatch.
// - Mounts a clean toggle inside ST's native Extensions panel so you can re-enable
//   the shell anytime after disabling it.

const VERSION = '0.4.18';
const BASE_URL = new URL('./', import.meta.url);
const STYLESHEETS = [
    'styles/00-tokens.css',
    'styles/01-layout.css',
    'styles/02-chat.css',
    'styles/03-composer.css',
    'styles/04-settings.css',
    'styles/05-complex-pages.css',
    'styles/06-inspector.css',
    'styles/07-overlays-and-extensions.css',
];

let shellMod = null;
let appReady = false;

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

function ensureStylesLoaded() {
    for (const rel of STYLESHEETS) {
        const id = 'stx-css-' + rel.replace(/[^a-z0-9]/gi, '-');
        if (document.getElementById(id)) continue;
        const link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        link.dataset.stxStyle = '1';
        link.href = new URL(`${rel}?v=${VERSION}`, BASE_URL).href;
        document.head.append(link);
    }
}

async function syncShell() {
    const want = !isClassicOverride() && isShellEnabledInSettings();
    if (want) {
        ensureStylesLoaded();
        try {
            shellMod ??= await import(`./shell/index.js?v=${VERSION}`);
            if (!isClassicOverride() && isShellEnabledInSettings()) {
                await shellMod.enable({ appReady });
            }
        } catch (err) {
            console.error('[SlateTavern] failed to load shell:', err);
        }
    } else {
        shellMod?.disable?.({ reload: false });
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
