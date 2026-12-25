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

export function setNavWidth(px) {
    const w = clamp(px, NAV_WIDTH);
    local.set('navWidth', w);
    document.body.style.setProperty('--stx-nav-w', `${w}px`);
    return w;
}

export function getUiScale() {
    const saved = local.get('uiScale', null);
    if (saved !== null) return clamp(saved, UI_SCALE);
    // One-time migration from earlier synced setting on desktop only (avoid blowing up phones)
    const legacy = ctx().extensionSettings?.slateTavern?.uiScale;
    if (legacy != null && window.innerWidth > 640) return clamp(legacy, UI_SCALE);
    return UI_SCALE.def;
}

export function setUiScale(pct) {
    const v = clamp(pct, UI_SCALE);
    local.set('uiScale', v);
    applyUiScale(v);
    return v;
}

function applyUiScale(pct) {
    const rootEl = document.documentElement;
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

export function appearance() {
    const s = ctx().extensionSettings?.slateTavern || {};
    const uiFontRaw = getLocalAppearance('uiFont', s.uiFont);
    const uiFontCustomRaw = getLocalAppearance('uiFontCustom', s.uiFontCustom);
    const readFontRaw = getLocalAppearance('readFont', s.readFont);
    const readFontCustomRaw = getLocalAppearance('readFontCustom', s.readFontCustom);
    return {
        palette: PALETTES.some(x => x.id === s.palette) ? s.palette : 'linear',
        scheme: SCHEMES.some(x => x.id === s.scheme) ? s.scheme : 'dark',
        accent: ACCENTS.some(x => x.id === s.accent) ? s.accent : 'auto',
        chatStyle: CHAT_STYLES.some(x => x.id === s.chatStyle) ? s.chatStyle : 'reading',
        avatarSize: AVATAR_SIZES.some(x => x.id === s.avatarSize) ? s.avatarSize : 'default',
        meta: META_MODES.some(x => x.id === s.meta) ? s.meta : 'hover',
        wallpaper: s.wallpaper === 'show' ? 'show' : 'hide',
        indent: !!s.indent,
        isolateThemeCss: s.isolateThemeCss !== false,
        uiScale: getUiScale(),
        uiSize: clamp(s.uiSize, UI_SIZE),
        readSize: clamp(s.readSize, READ_SIZE),
        readLh: clamp(s.readLh, READ_LH),
        readPgap: clamp(s.readPgap, READ_PGAP),
        readWidth: clamp(s.readWidth, READ_WIDTH),
        mobileMargin: clamp(getLocalAppearance('mobileMargin', s.mobileMargin), MOBILE_MARGIN),
        uiFont: UI_FONTS.some(x => x.id === uiFontRaw) ? uiFontRaw : 'sarasa',
        uiFontCustom: typeof uiFontCustomRaw === 'string' ? uiFontCustomRaw : '',
        readFont: READ_FONTS.some(x => x.id === readFontRaw) ? readFontRaw : 'anthropic',
        readFontCustom: typeof readFontCustomRaw === 'string' ? readFontCustomRaw : '',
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
function isSystemLight() {
    if (!lightMq) {
        lightMq = window.matchMedia('(prefers-color-scheme: light)');
        lightMq.addEventListener?.('change', () => {
            if (document.body.classList.contains('stx-shell')) applyAppearance();
        });
    }
    return lightMq.matches;
}

const THEME_COLOR = {
    'linear-dark': '#09090b',
    'linear-light': '#eceef2',
    'claude-dark': '#141312',
    'claude-light': '#eae6dd',
};
const PHONE_THEME_COLOR = {
    'linear-dark': '#111215',
    'linear-light': '#ffffff',
    'claude-dark': '#1c1b19',
    'claude-light': '#faf9f5',
};

let origViewportContent = null;
let createdThemeMeta = null;

function syncViewportCover(enable) {
    const vp = document.querySelector('meta[name="viewport"]');
    if (!vp) return;
    if (enable) {
        const cur = vp.getAttribute('content') || '';
        if (!/viewport-fit\s*=\s*cover/i.test(cur)) {
            if (origViewportContent === null) origViewportContent = cur;
            vp.setAttribute('content', cur ? `${cur}, viewport-fit=cover` : 'width=device-width, initial-scale=1, viewport-fit=cover');
        }
    } else if (origViewportContent !== null) {
        vp.setAttribute('content', origViewportContent);
        origViewportContent = null;
    }
}

export function applyAppearance() {
    const a = appearance();
    const b = document.body;
    const resolvedScheme = a.scheme === 'light' || (a.scheme === 'auto' && isSystemLight()) ? 'light' : 'dark';
    b.dataset.stxPalette = a.palette;
    b.dataset.stxScheme = resolvedScheme;
    b.dataset.stxAccent = a.accent;
    b.dataset.stxChatStyle = a.chatStyle;
    b.dataset.stxAvatar = a.avatarSize;
    b.dataset.stxMeta = a.meta;
    b.dataset.stxWallpaper = a.wallpaper;
    b.dataset.stxIndent = a.indent ? '1' : '0';

    const uiStack = resolveFontStack(UI_FONTS, 'ui', a.uiFont, a.uiFontCustom, UI_FONTS[0].stack);
    const readStack = a.readFont === 'follow'
        ? uiStack
        : resolveFontStack(READ_FONTS, 'read', a.readFont, a.readFontCustom, uiStack);

    b.style.setProperty('--stx-font', uiStack);
    b.style.setProperty('--stx-read-font', readStack);
    b.style.setProperty('--stx-ui-size', `${a.uiSize}px`);
    b.style.setProperty('--stx-read-size', `${a.readSize}px`);
    b.style.setProperty('--stx-read-lh', String(a.readLh));
    b.style.setProperty('--stx-read-pgap', `${a.readPgap}em`);
    b.style.setProperty('--stx-read-width', `${a.readWidth}px`);
    b.style.setProperty('--stx-mobile-pad', `${a.mobileMargin}px`);
    b.style.setProperty('--stx-nav-w', `${getNavWidth()}px`);
    applyUiScale(a.uiScale);

    let meta = document.querySelector('meta[name="theme-color"]');
    const isNarrow = window.matchMedia?.('(max-width: 640px)').matches;
    const tc = (isNarrow ? PHONE_THEME_COLOR : THEME_COLOR)[`${a.palette}-${resolvedScheme}`];
    if (tc) {
        if (!meta) {
            meta = document.createElement('meta');
            meta.name = 'theme-color';
            document.head.append(meta);
            createdThemeMeta = meta;
        }
        if (meta.content !== tc) meta.content = tc;
        document.documentElement.style.backgroundColor = tc;
        document.documentElement.style.colorScheme = resolvedScheme;
        try { localStorage.setItem('stx_boot_bg', tc); } catch { /* ignore */ }
    }
    syncViewportCover(true);
    return { ...a, resolvedScheme };
}

export function clearAppearance() {
    const b = document.body;
    for (const k of ['stxPalette', 'stxScheme', 'stxAccent', 'stxChatStyle', 'stxAvatar', 'stxMeta', 'stxWallpaper', 'stxIndent', 'stxZoomed']) delete b.dataset[k];
    for (const p of ['--stx-font', '--stx-read-font', '--stx-ui-size', '--stx-read-size', '--stx-read-lh', '--stx-read-pgap', '--stx-read-width', '--stx-mobile-pad', '--stx-nav-w']) {
        b.style.removeProperty(p);
    }
    document.documentElement.style.removeProperty('zoom');
    document.documentElement.style.removeProperty('--stx-ui-scale');
    document.documentElement.style.removeProperty('--stx-ui-scale-inv');
    document.documentElement.style.removeProperty('background-color');
    document.documentElement.style.removeProperty('color-scheme');
    createdThemeMeta?.remove();
    createdThemeMeta = null;
    syncViewportCover(false);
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
