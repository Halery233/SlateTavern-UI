// SlateTavern UI v2.0 · State Storage & 4-Palette Appearance Manager.

const LS_PREFIX = 'stx.';

export const local = {
    get(key, fallback = null) {
        try {
            const v = localStorage.getItem(LS_PREFIX + key);
            return v === null ? fallback : JSON.parse(v);
        } catch {
            return fallback;
        }
    },
    set(key, value) {
        try { localStorage.setItem(LS_PREFIX + key, JSON.stringify(value)); } catch { /* ignore */ }
    },
};

export const ctx = () => SillyTavern.getContext();

export function account() {
    const es = ctx().extensionSettings;
    if (!es.slateTavern || typeof es.slateTavern !== 'object') es.slateTavern = {};
    const s = es.slateTavern;
    if (!s.pins || typeof s.pins !== 'object' || Array.isArray(s.pins)) s.pins = {};
    return s;
}

export function saveAccount() {
    ctx().saveSettingsDebounced?.();
}

export const PALETTES = [
    { id: 'linear', name: 'Linear 冷调', desc: '中性冷灰与高对比度层次' },
    { id: 'claude', name: 'Claude 暖调', desc: '暖炭与纸质低眩光层次' },
];

export const SCHEMES = [
    { id: 'dark',  name: '深色' },
    { id: 'light', name: '浅色' },
    { id: 'auto',  name: '跟随系统' },
];

export const ACCENTS = [
    { id: 'auto',       name: '跟随主题', color: 'conic-gradient(from 135deg, #5e6ad2, #d97757, #5e6ad2)' },
    { id: 'indigo',     name: 'Linear 靛蓝', color: '#5e6ad2' },
    { id: 'terracotta', name: 'Claude 陶红', color: '#d97757' },
    { id: 'blue',       name: '晴蓝', color: '#3b82f6' },
    { id: 'emerald',    name: '森绿', color: '#10b981' },
    { id: 'amber',      name: '琥珀', color: '#e5a00d' },
    { id: 'rose',       name: '玫红', color: '#e5484d' },
    { id: 'violet',     name: '紫罗兰', color: '#8b5cf6' },
    { id: 'slate',      name: '极简灰', color: '#8a8f98' },
];

export const CHAT_STYLES = [
    { id: 'reading',   name: '阅读', desc: 'AI 通栏清晰排版，用户消息柔和底色卡片' },
    { id: 'bubble',    name: '气泡', desc: '左右分栏对话气泡' },
    { id: 'document',  name: '文档', desc: '通栏分隔线，适合长篇叙事' },
    { id: 'editorial', name: '杂志', desc: 'AI 卡片式长文 + 用户强调边线' },
];

export const META_MODES = [
    { id: 'hover',  name: '悬停显示' },
    { id: 'always', name: '常驻显示' },
    { id: 'hide',   name: '隐藏' },
];

export const AVATAR_SIZES = [
    { id: 'default', name: '标准' },
    { id: 'large',   name: '大头像' },
    { id: 'hero',    name: '背景淡出' },
];

const EMOJI_FALLBACK = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';

export const UI_FONTS = [
    { id: 'sarasa',    name: 'Inter + 更纱黑体', stack: `"STX Inter", "STX Sarasa UI SC", -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", sans-serif, ${EMOJI_FALLBACK}` },
    { id: 'anthropic', name: 'Anthropic 衬线 + 更纱黑体', stack: `"STX Anthropic Serif", "STX Sarasa UI SC", Georgia, serif, ${EMOJI_FALLBACK}` },
    { id: 'system',    name: '系统默认无衬线', stack: `-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif, ${EMOJI_FALLBACK}` },
    { id: 'custom',    name: '自定义字体', stack: '' },
];

export const READ_FONTS = [
    { id: 'anthropic', name: 'Anthropic 衬线 + 更纱黑体', stack: `"STX Anthropic Serif", "STX Sarasa UI SC", Georgia, serif, ${EMOJI_FALLBACK}` },
    { id: 'follow',    name: '跟随界面字体', stack: '' },
    { id: 'sarasa',    name: 'Inter + 更纱黑体', stack: `"STX Inter", "STX Sarasa UI SC", -apple-system, "PingFang SC", "Microsoft YaHei UI", sans-serif, ${EMOJI_FALLBACK}` },
    { id: 'serif',     name: '系统衬线', stack: `Georgia, "Source Han Serif SC", "Noto Serif SC", "Songti SC", "SimSun", serif, ${EMOJI_FALLBACK}` },
    { id: 'custom',    name: '自定义字体', stack: '' },
];

export const UI_SCALE = { min: 80, max: 150, step: 5, def: 100 };
export const UI_SIZE = { min: 12, max: 18, step: 0.5, def: 13.5 };
export const READ_SIZE = { min: 13, max: 24, step: 0.5, def: 16 };
export const READ_WEIGHTS = [
    { id: '300', name: '细体' },
    { id: '400', name: '常规' },
    { id: '600', name: '半粗' },
];
export const READ_LH = { min: 1.3, max: 2.4, step: 0.05, def: 1.85 };
export const READ_PGAP = { min: 0, max: 2, step: 0.1, def: 0.8 };
export const READ_WIDTH = { min: 580, max: 1200, step: 20, def: 780 };
export const MOBILE_MARGIN = { min: 4, max: 36, step: 2, def: 12 };
export const NAV_WIDTH = { min: 200, max: 420, step: 4, def: 248 };

const clamp = (v, r) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return r.def;
    const stepped = Number((Math.round(n / r.step) * r.step).toFixed(4));
    return Math.min(r.max, Math.max(r.min, stepped));
};

export function isEnabled() {
    const s = ctx().extensionSettings?.slateTavern;
    return s?.enabled !== false;
}

export function setEnabled(val) {
    account().enabled = !!val;
    saveAccount();
}

export function getNavWidth() {
    return clamp(local.get('navWidth', NAV_WIDTH.def), NAV_WIDTH);
}

export function setNavWidth(px, persist = true) {
    const w = clamp(px, NAV_WIDTH);
    if (persist) local.set('navWidth', w);
    const val = `${w}px`;
    if (lastApplied?.vars?.['--stx-nav-w'] !== val) {
        document.body.style.setProperty('--stx-nav-w', val);
        if (lastApplied?.vars) lastApplied.vars['--stx-nav-w'] = val;
    }
    if (persist) window.dispatchEvent(new Event('stx-nav-width'));
    return w;
}

export function getUiScale() {
    // Phone always stays at native 100% (avoids CSS `zoom` perf hit & layout quirks on mobile WebView)
    if (window.innerWidth <= 640) return UI_SCALE.def;
    const saved = local.get('uiScale', null);
    if (saved !== null) return clamp(saved, UI_SCALE);
    // One-time migration from earlier synced setting on desktop only (avoid blowing up phones)
    const legacy = ctx().extensionSettings?.slateTavern?.uiScale;
    if (legacy != null) return clamp(legacy, UI_SCALE);
    return UI_SCALE.def;
}

export function setUiScale(pct) {
    const v = clamp(pct, UI_SCALE);
    local.set('uiScale', v);
    const actual = window.innerWidth <= 640 ? UI_SCALE.def : v;
    if (lastApplied) lastApplied.uiScale = actual;
    applyUiScale(actual);
    return v;
}

function applyUiScale(pct) {
    const rootEl = document.documentElement;
    initialZoom ??= [rootEl.style.zoom, rootEl.style.getPropertyPriority('zoom')];
    const prev = rootEl.style.zoom || '';
    if (pct !== 100) {
        const z = String(pct / 100);
        const inv = String(Number((100 / pct).toFixed(6)));
        rootEl.style.zoom = z;
        rootEl.style.setProperty('--stx-ui-scale', z);
        rootEl.style.setProperty('--stx-ui-scale-inv', inv);
        document.body.dataset.stxZoomed = '1';
        if (prev !== z) window.dispatchEvent(new Event('resize'));
    } else {
        rootEl.style.removeProperty('zoom');
        rootEl.style.removeProperty('--stx-ui-scale');
        rootEl.style.removeProperty('--stx-ui-scale-inv');
        delete document.body.dataset.stxZoomed;
        if (prev !== '') window.dispatchEvent(new Event('resize'));
    }
}

const LOCAL_APPEARANCE_KEYS = new Set(['uiFont', 'uiFontCustom', 'readFont', 'readFontCustom', 'mobileMargin']);

function getLocalAppearance(key, legacyVal) {
    const saved = local.get(`app.${key}`, null);
    return saved !== null ? saved : legacyVal;
}

export function normalizeHexColor(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const m6 = /^#?([0-9a-f]{6})$/i.exec(s);
    if (m6) return `#${m6[1].toLowerCase()}`;
    const m3 = /^#?([0-9a-f]{3})$/i.exec(s);
    if (m3) {
        const [r, g, b] = m3[1].toLowerCase();
        return `#${r}${r}${g}${g}${b}${b}`;
    }
    return '';
}

export function appearance() {
    const s = ctx().extensionSettings?.slateTavern || {};
    const uiFontRaw = getLocalAppearance('uiFont', s.uiFont);
    const uiFontCustomRaw = getLocalAppearance('uiFontCustom', s.uiFontCustom);
    const readFontRaw = getLocalAppearance('readFont', s.readFont);
    const readFontCustomRaw = getLocalAppearance('readFontCustom', s.readFontCustom);
    const accentCustom = normalizeHexColor(s.accentCustom);
    const accent = s.accent === 'custom' && accentCustom
        ? 'custom'
        : (ACCENTS.some(x => x.id === s.accent) ? s.accent : 'auto');
    return {
        palette: PALETTES.some(x => x.id === s.palette) ? s.palette : 'linear',
        scheme: SCHEMES.some(x => x.id === s.scheme) ? s.scheme : 'dark',
        accent,
        accentCustom,
        chatStyle: CHAT_STYLES.some(x => x.id === s.chatStyle) ? s.chatStyle : 'reading',
        avatarSize: AVATAR_SIZES.some(x => x.id === s.avatarSize) ? s.avatarSize : 'default',
        meta: META_MODES.some(x => x.id === s.meta) ? s.meta : 'hover',
        wallpaper: s.wallpaper === 'show' ? 'show' : 'hide',
        indent: !!s.indent,
        isolateThemeCss: s.isolateThemeCss !== false,
        uiScale: getUiScale(),
        uiSize: clamp(s.uiSize, UI_SIZE),
        readSize: clamp(s.readSize, READ_SIZE),
        readWeight: READ_WEIGHTS.find(w => w.id === String(s.readWeight))?.id ?? '400',
        readLh: clamp(s.readLh, READ_LH),
        readPgap: clamp(s.readPgap, READ_PGAP),
        readWidth: clamp(s.readWidth, READ_WIDTH),
        mobileMargin: clamp(getLocalAppearance('mobileMargin', s.mobileMargin), MOBILE_MARGIN),
        uiFont: UI_FONTS.some(x => x.id === uiFontRaw) ? uiFontRaw : 'sarasa',
        uiFontCustom: typeof uiFontCustomRaw === 'string' ? uiFontCustomRaw : '',
        readFont: READ_FONTS.some(x => x.id === readFontRaw) ? readFontRaw : 'anthropic',
        readFontCustom: typeof readFontCustomRaw === 'string' ? readFontCustomRaw : '',
        readTextColor: normalizeHexColor(s.readTextColor),
        quoteColor: normalizeHexColor(s.quoteColor),
        emColor: normalizeHexColor(s.emColor),
    };
}

function resolveFontStack(presets, slot, id, customName, fallback) {
    if (id === 'custom') {
        const parts = [];
        const fileMeta = local.get(`fontFile.${slot}`, null);
        if (fileMeta?.name) parts.push(slot === 'ui' ? '"STX Custom UI"' : '"STX Custom Read"');
        const clean = String(customName || '').trim().replace(/[;{}]/g, '');
        if (clean) parts.push(clean);
        if (parts.length) return `${parts.join(', ')}, "STX Inter", "STX Sarasa UI SC", sans-serif, ${EMOJI_FALLBACK}`;
    }
    const found = presets.find(x => x.id === id);
    return found?.stack || fallback;
}

let lightMq = null;
let themeMeta = null;
let initialZoom = null;
function onSystemSchemeChange() {
    if (document.body.classList.contains('stx-shell')) applyAppearance();
}
function isSystemLight() {
    if (!lightMq) {
        lightMq = window.matchMedia('(prefers-color-scheme: light)');
        lightMq.addEventListener?.('change', onSystemSchemeChange);
    }
    return lightMq.matches;
}

const THEME_COLOR = {
    'linear-dark': '#09090b',
    'linear-light': '#eceef2',
    'claude-dark': '#141312',
    'claude-light': '#eae6dd',
};

const FONT_BASE = new URL('../fonts/', import.meta.url);
const BUNDLED_FONT_RULES = {
    inter: `@font-face{font-family:"STX Inter";src:url("${new URL('inter-var.woff2', FONT_BASE).href}") format("woff2");font-weight:100 900;font-style:normal;font-display:swap;}`,
    serif: `@font-face{font-family:"STX Anthropic Serif";src:url("${new URL('AnthropicSerif-Regular.woff2', FONT_BASE).href}") format("woff2");font-weight:400 500;font-style:normal;font-display:swap;}@font-face{font-family:"STX Anthropic Serif";src:url("${new URL('AnthropicSerif-Bold.woff2', FONT_BASE).href}") format("woff2");font-weight:600 800;font-style:normal;font-display:swap;}`,
    mono: `@font-face{font-family:"STX Anthropic Mono";src:url("${new URL('AnthropicMono-Regular.woff2', FONT_BASE).href}") format("woff2");font-weight:400 700;font-style:normal;font-display:swap;}`,
    sarasaLight: `@font-face{font-family:"STX Sarasa UI SC";src:url("${new URL('SarasaUiSC-Light.woff2', FONT_BASE).href}") format("woff2");font-weight:300;font-style:normal;font-display:swap;}`,
    sarasa: `@font-face{font-family:"STX Sarasa UI SC";src:url("${new URL('SarasaUiSC-Regular.woff2?rev=2', FONT_BASE).href}") format("woff2");font-weight:400;font-style:normal;font-display:swap;}@font-face{font-family:"STX Sarasa UI SC";src:url("${new URL('SarasaUiSC-SemiBold.woff2?rev=2', FONT_BASE).href}") format("woff2");font-weight:500 800;font-style:normal;font-display:swap;}`,
};

let lastFontSig = '';
let fontDeferTimer = 0;
let lastApplied = null;

function applyBundledFontRules(keys, sig) {
    lastFontSig = sig;
    let st = document.getElementById('stx-bundled-fonts');
    if (!st) {
        st = document.createElement('style');
        st.id = 'stx-bundled-fonts';
        st.dataset.stxStyle = '1';
        (document.head || document.documentElement).append(st);
    }
    st.textContent = keys.map(k => BUNDLED_FONT_RULES[k]).join('\n');
}

function syncBundledFonts(uiStack, readStack, readWeight, defer = false) {
    const combined = `${uiStack} ${readStack}`;
    const keys = ['mono'];
    if (combined.includes('STX Inter')) keys.push('inter');
    if (combined.includes('STX Anthropic Serif')) keys.push('serif');
    if (combined.includes('STX Sarasa UI SC')) keys.push('sarasa');
    if (readWeight === '300' && readStack.includes('STX Sarasa UI SC')) keys.push('sarasaLight');
    const sig = keys.join(',');
    if (sig === lastFontSig && document.getElementById('stx-bundled-fonts')) return;
    clearTimeout(fontDeferTimer);
    fontDeferTimer = 0;
    // During cold boot, defer registering bundled fonts until right after first paint
    // so they never compete with critical boot CSS/JS over HTTP/1.1 sockets (font-display:swap keeps text visible).
    if (defer && !document.getElementById('stx-bundled-fonts')) {
        fontDeferTimer = setTimeout(() => {
            fontDeferTimer = 0;
            if (document.body?.classList.contains('stx-shell')) {
                applyBundledFontRules(keys, sig);
            }
        }, 80);
        return;
    }
    applyBundledFontRules(keys, sig);
}

export function applyAppearance({ deferFonts = false } = {}) {
    const a = appearance();
    const b = document.body;
    const resolvedScheme = a.scheme === 'light' || (a.scheme === 'auto' && isSystemLight()) ? 'light' : 'dark';
    const uiStack = resolveFontStack(UI_FONTS, 'ui', a.uiFont, a.uiFontCustom, UI_FONTS[0].stack);
    const readStack = a.readFont === 'follow'
        ? uiStack
        : resolveFontStack(READ_FONTS, 'read', a.readFont, a.readFontCustom, uiStack);

    syncBundledFonts(uiStack, readStack, a.readWeight, deferFonts);

    const nextData = {
        stxPalette: a.palette,
        stxScheme: resolvedScheme,
        stxAccent: a.accent,
        stxChatStyle: a.chatStyle,
        stxAvatar: a.avatarSize,
        stxMeta: a.meta,
        stxWallpaper: a.wallpaper,
        stxIndent: a.indent ? '1' : '0',
    };
    const nextVars = {
        '--stx-font': uiStack,
        '--stx-read-font': readStack,
        '--stx-ui-size': `${a.uiSize}px`,
        '--stx-read-size': `${a.readSize}px`,
        '--stx-read-weight': a.readWeight,
        '--stx-read-lh': String(a.readLh),
        '--stx-read-pgap': `${a.readPgap}em`,
        '--stx-read-width': `${a.readWidth}px`,
        '--stx-mobile-pad': `${a.mobileMargin}px`,
        '--stx-nav-w': `${getNavWidth()}px`,
        '--stx-accent': a.accent === 'custom' ? a.accentCustom : '',
        '--stx-read-color': a.readTextColor,
        '--stx-quote': a.quoteColor,
        '--stx-italic': a.emColor,
    };

    const prev = lastApplied;
    for (const [k, v] of Object.entries(nextData)) {
        if (!prev || prev.data[k] !== v || b.dataset[k] !== v) {
            b.dataset[k] = v;
        }
    }
    for (const [prop, val] of Object.entries(nextVars)) {
        if (!prev || prev.vars[prop] !== val) {
            if (val) b.style.setProperty(prop, val);
            else b.style.removeProperty(prop);
        }
    }
    if (!prev || prev.uiScale !== a.uiScale) {
        applyUiScale(a.uiScale);
    }

    const tc = THEME_COLOR[`${a.palette}-${resolvedScheme}`];
    if (!prev || prev.tc !== tc) {
        const meta = document.querySelector('meta[name="theme-color"]');
        if (meta && tc && meta.content !== tc) {
            themeMeta ??= { node: meta, content: meta.getAttribute('content') };
            meta.content = tc;
        }
        if (tc) {
            try { localStorage.setItem('stx_boot_bg', tc); } catch { /* ignore */ }
        }
    }

    lastApplied = { data: nextData, vars: nextVars, uiScale: a.uiScale, tc };
    return { ...a, resolvedScheme };
}

export function clearAppearance() {
    clearTimeout(fontDeferTimer);
    fontDeferTimer = 0;
    if (themeMeta && themeMeta.node.content === lastApplied?.tc) {
        if (themeMeta.content === null) themeMeta.node.removeAttribute('content');
        else themeMeta.node.content = themeMeta.content;
    }
    themeMeta = null;
    lightMq?.removeEventListener?.('change', onSystemSchemeChange);
    lightMq = null;
    lastApplied = null;
    lastFontSig = '';
    document.getElementById('stx-bundled-fonts')?.remove();
    const b = document.body;
    for (const k of ['stxPalette', 'stxScheme', 'stxAccent', 'stxChatStyle', 'stxAvatar', 'stxMeta', 'stxWallpaper', 'stxIndent', 'stxZoomed']) delete b.dataset[k];
    for (const p of ['--stx-font', '--stx-read-font', '--stx-ui-size', '--stx-read-size', '--stx-read-weight', '--stx-read-lh', '--stx-read-pgap', '--stx-read-width', '--stx-mobile-pad', '--stx-nav-w', '--stx-accent', '--stx-read-color', '--stx-quote', '--stx-italic']) {
        b.style.removeProperty(p);
    }
    if (initialZoom) document.documentElement.style.setProperty('zoom', ...initialZoom);
    initialZoom = null;
    document.documentElement.style.removeProperty('--stx-ui-scale');
    document.documentElement.style.removeProperty('--stx-ui-scale-inv');
}

export function setCustomAccent(hex) {
    const cfg = account();
    if (cfg.accent === 'custom' && cfg.accentCustom === hex) return;
    cfg.accentCustom = hex;
    cfg.accent = 'custom';
    saveAccount();
    applyAppearance();
}

export function setAppearance(key, value) {
    if (LOCAL_APPEARANCE_KEYS.has(key)) {
        local.set(`app.${key}`, value);
    } else {
        account()[key] = value;
        saveAccount();
    }
    return applyAppearance();
}

// ---------------------------------------------------------------- Pins
export function pinKey(chat) {
    return `${chat.group ? 'group_' + chat.group : ''}${chat.avatar ? 'char_' + chat.avatar : ''}_${chat.file_name}`;
}

export function isPinned(chat) {
    return !!account().pins[pinKey(chat)];
}

export function setPinned(chat, pinned) {
    const pins = account().pins;
    const key = pinKey(chat);
    if (pinned) pins[key] = { file_name: chat.file_name, ...(chat.group ? { group: chat.group } : { avatar: chat.avatar }), at: Date.now() };
    else delete pins[key];
    saveAccount();
}

export function pinList() {
    return Object.values(account().pins).map(p => ({ file_name: p.file_name, ...(p.group ? { group: p.group } : { avatar: p.avatar }) }));
}

export async function importStPinsOnce() {
    const s = account();
    if (s.pinsImported) return;
    try {
        const mod = await import('../../../../util/AccountStorage.js');
        const raw = mod.accountStorage?.getItem?.('pinnedChats');
        const state = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (state && typeof state === 'object') {
            for (const [key, p] of Object.entries(state)) {
                if (!p || !p.file_name || s.pins[key]) continue;
                s.pins[key] = { file_name: p.file_name, ...(p.group ? { group: p.group } : { avatar: p.avatar }), at: Number(p.pinnedAt || p.at || Date.now()) };
            }
        }
    } catch { /* optional */ }
    s.pinsImported = true;
    saveAccount();
}
