// SlateTavern UI · Safe SillyTavern Bridge & Shared Helpers.
// Uses resilient dynamic/context-based access so version differences between
// SillyTavern & TauriTavern never crash the UI shell.

import { local } from './store.js';
import { loadMod } from './lazy.js';

export const ctx = () => SillyTavern.getContext();

// Lazy-loaded core ST modules (with graceful fallback if an export is renamed)
let stScript = null;
let stGroups = null;
let stBookmarks = null;
let stWorldInfo = null;
let stTags = null;

export async function loadStCore() {
    const tasks = [];
    if (!stScript) {
        tasks.push(import('../../../../../script.js').then(m => { stScript = m; }).catch(e => { console.warn('[SlateTavern] script.js import fallback', e); stScript = {}; }));
    }
    if (!stGroups) {
        tasks.push(import('../../../../group-chats.js').then(m => { stGroups = m; }).catch(() => { stGroups = {}; }));
    }
    if (!stBookmarks) {
        tasks.push(import('../../../../bookmarks.js').then(m => { stBookmarks = m; }).catch(() => { stBookmarks = {}; }));
    }
    if (!stWorldInfo) {
        tasks.push(import('../../../../world-info.js').then(m => { stWorldInfo = m; }).catch(() => { stWorldInfo = {}; }));
    }
    if (!stTags) {
        tasks.push(import('../../../../tags.js').then(m => { stTags = m; }).catch(() => { stTags = {}; }));
    }
    if (tasks.length) await Promise.all(tasks);
    return { stScript, stGroups, stBookmarks, stWorldInfo, stTags };
}

export const getStScript = () => stScript || {};
export const getStGroups = () => stGroups || {};
export const getStBookmarks = () => stBookmarks || {};
export const getStWorldInfo = () => stWorldInfo || {};
export const getStTags = () => stTags || {};

export const INSP_ID = 'right-nav-panel';

// Built-in ST top-bar settings drawers
export const SET_PANELS = {
    api: 'rm_api_block',
    ai: 'left-nav-panel',
    fmt: 'AdvancedFormatting',
    wi: 'WorldInfo',
    persona: 'PersonaManagement',
    bg: 'Backgrounds',
    user: 'user-settings-block',
    ext: 'rm_extensions_block',
};

export const BUILTIN_DRAWER_IDS = new Set([...Object.values(SET_PANELS), INSP_ID]);

export const flag = {
    set(name, on = true) { document.body.toggleAttribute('data-' + name, !!on); },
    has: name => document.body.hasAttribute('data-' + name),
};

// Only inspect layout when handling Back/Escape. The host may hide a popup
// through a parent, a class, or an inline style, and may open it with flex.
export function hasVisibleNativePopup() {
    const selector = 'dialog.popup[open], .TH-popup, #dialogue_popup, #completion_prompt_manager_popup, #character_popup, #select_chat_popup';
    for (const popup of document.querySelectorAll(selector)) {
        if (popup.checkVisibility) {
            if (popup.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return true;
        } else if (popup.getClientRects().length) {
            const style = getComputedStyle(popup);
            if (style.visibility === 'visible' && style.opacity !== '0') return true;
        }
    }
    return false;
}

export function h(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
}

export function toast(kind, msg) {
    try { window.toastr?.[kind]?.(msg, 'SlateTavern UI', { timeOut: 2600 }); } catch { /* ignore */ }
}

export function isTauri() {
    return !!(window.__TAURITAVERN__ || window.__TAURI_RUNNING__ || window.__TAURI__);
}

export function hasInAppAssistant() {
    const panel = document.getElementById(SET_PANELS.fmt);
    if (panel?.querySelector('[class*="ttia-"]')) return true;
    if (!isTauri()) return false;
    const disabled = ctx().extensionSettings?.disabledExtensions;
    if (Array.isArray(disabled) && disabled.some(id => /(?:^|\/)in-app-(?:agent|assistant)$/i.test(String(id || '')))) {
        return false;
    }
    const btn = document.getElementById('advanced-formatting-button');
    if (btn && (btn.querySelector('[class*="ttia-"]') || /助手|assistant/i.test(btn.getAttribute('title') || ''))) {
        return true;
    }
    return false;
}

export function isCompact() {
    return window.matchMedia('(max-width: 960px)').matches;
}

export function isPhone() {
    return window.matchMedia('(max-width: 640px)').matches;
}

export function uiZoom() {
    const z = parseFloat(document.documentElement.style.zoom);
    return Number.isFinite(z) && z > 0 ? z : 1;
}

export function modKeyLabel() {
    return /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl+';
}

export function modCombo(key) {
    const m = modKeyLabel();
    return m === '⌘' ? `⌘${key}` : `Ctrl+${key}`;
}

/** Toggle (and inject on first demand) complex settings-drawer CSS (`05-complex-pages.css`)
 *  so cold boot downloads 0 KB of it and Blink skips 3,200 lines & 37 :has() rules while closed. */
export function setComplexPagesCss(enabled) {
    const id = 'stx-css-styles-05-complex-pages-css';
    let link = document.getElementById(id);
    if (!link) {
        if (!enabled) return;
        link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        link.dataset.stxStyle = '1';
        const q = new URL(document.getElementById('stx-css-styles-00-tokens-css')?.href || import.meta.url).search || '';
        link.href = new URL(`../styles/05-complex-pages.css${q}`, import.meta.url).href;
        // Insert right after 04-settings.css (or before 06-inspector.css) to preserve exact cascade order!
        const anchor = document.getElementById('stx-css-styles-06-inspector-css')
            || document.getElementById('stx-css-styles-07-overlays-and-extensions-css')
            || document.getElementById('stx-css-styles-08-mobile-css');
        if (anchor) anchor.before(link);
        else document.head.append(link);
        return;
    }
    const wantDisabled = !enabled;
    if (link.disabled !== wantDisabled) link.disabled = wantDisabled;
}

/** Silently pre-downloads `05-complex-pages.css` during post-boot idle time, kept disabled until needed. */
export function prewarmComplexPagesCss() {
    const id = 'stx-css-styles-05-complex-pages-css';
    if (document.getElementById(id)) return;
    const link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.dataset.stxStyle = '1';
    const q = new URL(document.getElementById('stx-css-styles-00-tokens-css')?.href || import.meta.url).search || '';
    link.href = new URL(`../styles/05-complex-pages.css${q}`, import.meta.url).href;
    link.addEventListener('load', () => {
        if (!document.body?.hasAttribute('data-stx-set-open')
            && !document.querySelector('#top-settings-holder .drawer-content.openDrawer:not(#right-nav-panel)')) {
            link.disabled = true;
        }
    }, { once: true });
    const anchor = document.getElementById('stx-css-styles-06-inspector-css')
        || document.getElementById('stx-css-styles-07-overlays-and-extensions-css')
        || document.getElementById('stx-css-styles-08-mobile-css');
    if (anchor) anchor.before(link);
    else document.head.append(link);
}

/** Keep Select2 dropdowns clean when clicking guarded shell UI */
export function closeSelect2s(target = null) {
    // O(1) fast-path: skip full-document querySelectorAll + jQuery lookups on 99.9% of clicks
    if (!document.querySelector('.select2-container--open')) return;
    const jq = window.jQuery;
    if (!jq) return;
    for (const select of document.querySelectorAll('select.select2-hidden-accessible')) {
        const s2 = jq(select).data('select2');
        if (!s2?.isOpen?.()) continue;
        if (target && s2.$container?.[0]?.contains(target)) continue;
        try { jq(select).select2('close'); } catch { /* ignore */ }
    }
}

/** Prevent shell interactions from triggering ST's global "click outside" drawer closers */
export function guard(el) {
    el.addEventListener('mousedown', e => { closeSelect2s(e.target); e.stopPropagation(); });
    el.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    return el;
}

export function clickSt(selector) {
    const el = typeof selector === 'string' ? document.querySelector(selector) : selector;
    if (!el) return false;
    if (window.jQuery) window.jQuery(el).trigger('click');
    else el.click();
    return true;
}

/** Safely open or close any drawer inside #top-settings-holder via ST's native toggle.
 *  IMPORTANT: ST's doNavbarIconClick expects `this` to be `.drawer-toggle` so
 *  `$(this).siblings('.drawer-content')` resolves the drawer body! */
export async function toggleDrawer(panelId, wantOpen) {
    const panel = document.getElementById(panelId);
    if (!panel) return false;
    const isOpen = panel.classList.contains('openDrawer');
    if (wantOpen !== undefined && isOpen === !!wantOpen) return true;
    const toggle = panel.closest('.drawer')?.querySelector(':scope > .drawer-toggle');
    if (!toggle) return false;
    const { stScript: sc } = await loadStCore();
    if (typeof sc.doNavbarIconClick === 'function') {
        try {
            await sc.doNavbarIconClick.call(toggle);
            return true;
        } catch (err) {
            console.warn('[SlateTavern] doNavbarIconClick failed, falling back to click', err);
        }
    }
    clickSt(toggle);
    return true;
}

// ---------------------------------------------------------------- Time & Text
const pad = n => String(n).padStart(2, '0');
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function toDate(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return new Date(v);
    const d = new Date(v);
    if (!isNaN(d)) return d;
    const m = String(v).match(/(\d{4})-(\d{1,2})-(\d{1,2})\s*@(\d{1,2})h\s*(\d{1,2})m/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    const t = Date.parse(String(v).replace(/(\d)(am|pm)/i, '$1 $2'));
    return isNaN(t) ? null : new Date(t);
}

const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function fmtTime(v, now = new Date()) {
    const d = toDate(v);
    if (!d) return '';
    const days = Math.round((dayStart(now) - dayStart(d)) / 864e5);
    if (days <= 0) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (days === 1) return '昨天';
    if (days < 7) return WEEK[d.getDay()];
    if (d.getFullYear() === now.getFullYear()) return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
    return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export function ageDays(v, now = new Date()) {
    const d = toDate(v);
    return d ? Math.round((dayStart(now) - dayStart(d)) / 864e5) : Infinity;
}

export function fmtNum(n) {
    return Number(n || 0).toLocaleString('zh-CN');
}

export function stem(fileName) {
    return String(fileName || '').replace(/\.jsonl$/i, '');
}

const ST_DEFAULT_STAMP = /^\d{4}-\d{2}-\d{2}\s*@\d{1,2}h\s*\d{1,2}m(?:\s*\d{1,2}s)?(?:\s*\d{1,4}ms)?(?:\s*\(\d+\))?$/i;
const ST_DEFAULT_GROUP_ID = /^(?:\d{10,16}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Returns user-customized chat title if renamed, or '' when fileName is ST's auto-generated default. */
export function chatDisplayTitle(fileName, ownerName = '') {
    const s = stem(fileName).trim();
    const owner = String(ownerName || '').trim();
    if (!s || (owner && s === owner)) return '';
    if (ST_DEFAULT_STAMP.test(s) || ST_DEFAULT_GROUP_ID.test(s)) return '';
    if (owner) {
        const dashMatch = s.match(/^(.+?)\s*-\s*(\d{4}-\d{2}-\d{2}\s*@\d{1,2}h\s*\d{1,2}m.*)$/i);
        if (dashMatch && dashMatch[1].trim() === owner && ST_DEFAULT_STAMP.test(dashMatch[2].trim())) {
            return '';
        }
    }
    return s;
}

export function summary(text, max = 90) {
    const s = String(text ?? '')
        .replace(/<UpdateVariable[\s\S]*?(<\/UpdateVariable>|$)/gi, ' ')
        .replace(/<thinking[\s\S]*?(<\/thinking>|$)/gi, ' ')
        .replace(/<!--[\s\S]*?(-->|$)/g, ' ')
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]*>/g, ' ')
        .replace(/```[\s\S]*?(```|$)/g, ' ')
        .replace(/\[\s*\{\s*"op"\s*:[\s\S]*$/g, ' ')
        .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/[*_~`#>|]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    return s.length > max ? s.slice(0, max) + '…' : s;
}

/** Extract the last meaningful complete sentence from a message (or ST's truncated tail snippet). */
export function lastSentence(text, max = 90) {
    const cleaned = String(text ?? '')
        .replace(/<UpdateVariable[\s\S]*?(<\/UpdateVariable>|$)/gi, '\n')
        .replace(/<thinking[\s\S]*?(<\/thinking>|$)/gi, '\n')
        .replace(/<details[\s\S]*?(<\/details>|$)/gi, '\n')
        .replace(/<!--[\s\S]*?(-->|$)/g, ' ')
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '\n')
        .replace(/```[\s\S]*?(```|$)/g, '\n')
        .replace(/\[\s*\{\s*"op"\s*:[\s\S]*$/g, '\n')
        .replace(/<(?:br\s*\/?|\/p|\/div|\/li|\/h[1-6])>/gi, '\n')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
        .replace(/[*_~`#>|]+/g, '')
        .replace(/[ \t\r]+/g, ' ');

    const rawLines = cleaned.split('\n').map(l => l.trim()).filter(Boolean);
    if (!rawLines.length) return '';

    const parts = [];
    for (const line of rawLines) {
        const segs = line.match(/[^。！？!?]+[。！？!?]+[”’"'」』）】)）]*/g);
        if (segs) {
            let consumed = 0;
            for (const seg of segs) {
                const t = seg.trim();
                if (t) parts.push(t);
                consumed += seg.length;
            }
            const tail = line.slice(consumed).trim();
            if (tail) parts.push(tail);
        } else {
            parts.push(line);
        }
    }

    // Drop ST's leading truncated fragment ("...半截话") when a complete sentence follows
    while (parts.length > 1 && /^(?:\.{2,}|…)/.test(parts[0])) parts.shift();
    if (!parts.length) return '';

    let out = parts[parts.length - 1].replace(/^(?:\.{2,}|…)\s*/, '').trim();
    if (out.length < 12 && parts.length > 1) {
        const prev = parts[parts.length - 2].replace(/^(?:\.{2,}|…)\s*/, '').trim();
        if (prev) out = `${prev} ${out}`;
    }
    return out.length > max ? out.slice(0, max) + '…' : out;
}

export function thumb(type, file) {
    if (!file) return 'img/five.png';
    const sc = getStScript();
    if (typeof sc.getThumbnailUrl === 'function') {
        try { return sc.getThumbnailUrl(type, file); } catch { /* fallback */ }
    }
    return `/thumbnail?type=${encodeURIComponent(type)}&file=${encodeURIComponent(file)}`;
}

export function charIndex(avatar) {
    const chars = ctx().characters || [];
    return chars.findIndex(c => c?.avatar === avatar);
}

export function getCurrentChatId() {
    const sc = getStScript();
    if (typeof sc.getCurrentChatId === 'function') {
        try { return sc.getCurrentChatId(); } catch { /* fallback */ }
    }
    return ctx().chatId || '';
}

export function onlineStatus() {
    const sc = getStScript();
    if (typeof sc.online_status === 'string') return sc.online_status;
    return ctx().onlineStatus || 'no_connection';
}

export function personaAvatar() {
    const sc = getStScript();
    const av = sc.user_avatar || ctx().powerUserSettings?.default_persona || '';
    return av ? thumb('persona', av) : 'img/user-default.png';
}

// ---------------------------------------------------------------- Chat Navigation
export async function openCharacter(avatarOrIdx) {
    const { stScript: sc } = await loadStCore();
    const idx = typeof avatarOrIdx === 'number' ? avatarOrIdx : charIndex(avatarOrIdx);
    if (idx < 0) return;
    if (typeof sc.selectCharacterById === 'function') await sc.selectCharacterById(String(idx));
    else ctx().selectCharacterById?.(String(idx));
}

export async function openGroup(groupId) {
    const { stGroups: sg } = await loadStCore();
    if (typeof sg.openGroupById === 'function') await sg.openGroupById(groupId);
}

export async function openEntry(entry) {
    if (isCompact()) shellApi?.setCollapsed?.(true);
    const { stScript: sc, stGroups: sg } = await loadStCore();
    const targetFile = stem(entry.file_name);
    if (entry.group) {
        const c = ctx();
        if (String(c.groupId) === String(entry.group) && (!targetFile || getCurrentChatId() === targetFile)) return;
        if (String(c.groupId) !== String(entry.group)) {
            await openGroup(entry.group);
            if (String(ctx().groupId) !== String(entry.group)) {
                toast('info', '正在生成，请稍后再切换');
                return;
            }
        }
        if (targetFile && getCurrentChatId() !== targetFile && typeof sg.openGroupChat === 'function') {
            await sg.openGroupChat(entry.group, targetFile);
        }
    } else {
        const idx = charIndex(entry.avatar);
        if (idx < 0) {
            toast('warning', '未找到对应的角色卡');
            return;
        }
        const c = ctx();
        const sameChar = !c.groupId && c.characterId !== undefined && c.characterId !== null && String(c.characterId) === String(idx);
        if (!sameChar && typeof sc.selectCharacterById === 'function') {
            await sc.selectCharacterById(String(idx));
            if (ctx().groupId || String(ctx().characterId) !== String(idx)) {
                toast('info', '正在生成，请稍后再切换');
                return;
            }
        }
        // Skip redundant second chat load if selectCharacterById already opened this exact chat file
        if (targetFile && getCurrentChatId() !== targetFile && typeof sc.openCharacterChat === 'function') {
            await sc.openCharacterChat(targetFile);
        }
    }
}

export async function startTempChat() {
    const { stScript: sc } = await loadStCore();
    if (typeof sc.newAssistantChat === 'function') await sc.newAssistantChat({ temporary: true });
    else clickSt('#option_start_new_chat');
}

export async function renameEntry(entry, newName) {
    const { stScript: sc } = await loadStCore();
    if (typeof sc.renameGroupOrCharacterChat !== 'function') {
        throw new Error('当前酒馆版本不支持直接重命名');
    }
    const idx = entry.group ? undefined : charIndex(entry.avatar);
    if (!entry.group && idx < 0) throw new Error('未找到对应的角色卡');
    await sc.renameGroupOrCharacterChat({
        characterId: idx,
        groupId: entry.group || undefined,
        oldFileName: stem(entry.file_name),
        newFileName: newName,
    });
}

export async function deleteEntry(entry) {
    const { stScript: sc, stGroups: sg } = await loadStCore();
    if (entry.group) {
        if (typeof sg.deleteGroupChatByName !== 'function') throw new Error('当前酒馆版本不支持直接删除群组对话');
        await sg.deleteGroupChatByName(entry.group, stem(entry.file_name));
    } else {
        if (typeof sc.deleteCharacterChatByName !== 'function') throw new Error('当前酒馆版本不支持直接删除角色对话');
        const idx = charIndex(entry.avatar);
        if (idx < 0) throw new Error('未找到对应的角色卡');
        await sc.deleteCharacterChatByName(idx, stem(entry.file_name));
    }
}

export function inspectCharacterWorld(ch) {
    const world = String(ch?.data?.extensions?.world || '').trim();
    if (!world) return { world: '', exists: false, shared: false };
    const names = getStWorldInfo().world_names;
    const exists = Array.isArray(names) && names.length ? names.includes(world) : true;
    if (!exists) return { world: '', exists: false, shared: false };
    const chars = ctx().characters || [];
    const shared = chars.some(other => other && other.avatar !== ch.avatar && String(other.data?.extensions?.world || '').trim() === world);
    return { world, exists: true, shared };
}

export async function deleteWorldbookEntry(name) {
    const book = String(name || '').trim();
    if (!book) return false;
    const { stWorldInfo: sw } = await loadStCore();
    if (!shellApi || (Array.isArray(sw.world_names) && !sw.world_names.includes(book))) return false;
    if (typeof sw.deleteWorldInfo === 'function') {
        try {
            const ok = await sw.deleteWorldInfo(book);
            return ok !== false;
        } catch (err) {
            if (/404|not found/i.test(String(err?.message || err))) return false;
            throw err;
        }
    }
    const res = await fetch('/api/worldinfo/delete', {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify({ name: book }),
    });
    if (res.status === 404) return false;
    if (!res.ok) throw new Error(`世界书删除失败 (HTTP ${res.status})`);
    try {
        if (typeof sw.updateWorldInfoList === 'function') await sw.updateWorldInfoList();
    } catch { /* non-fatal */ }
    return true;
}

// Check live host references after character refresh. Unopened chats aren't indexed by ST.
export async function removeUnusedWorld(book) {
    if (!book || !shellApi) return false;
    try {
        const c = ctx();
        const wi = getStWorldInfo();
        const settings = [c.worldInfoSettings, wi.world_info].filter(Boolean);
        const selector = document.getElementById('world_info');
        const active = [wi.selected_world_info, ...settings.map(s => s.globalSelect)].filter(Array.isArray);
        const matches = value => String(value ?? '').trim() === book;
        if (!Array.isArray(c.characters) || !settings.length || (!selector && !active.length)) return false;
        if (c.characters.some(ch => matches(ch?.data?.extensions?.world))
            || matches(c.chatMetadata?.world_info)
            || matches(c.powerUserSettings?.persona_description_lorebook)
            || Object.values(c.powerUserSettings?.persona_descriptions || {}).some(p => matches(p?.lorebook))
            || settings.some(s => s.charLore?.some(row => row?.extraBooks?.includes(book)))
            || active.some(books => books.some(matches))
            || Array.from(selector?.selectedOptions || []).some(o => matches(o.textContent) || matches(o.value))) return false;
        return await deleteWorldbookEntry(book);
    } catch (err) {
        console.warn('[SlateTavern] worldbook not deleted:', err);
        return false;
    }
}

const deleteGuards = new Map();
let ajaxGuardInstalled = false;

export function clearDeleteGuards() {
    for (const release of deleteGuards.values()) release();
}

function editedAvatar(data) {
    if (data instanceof FormData || data instanceof URLSearchParams) return data.get('avatar_url');
    if (typeof data === 'string') {
        if (data.trimStart().startsWith('{')) {
            try { return JSON.parse(data).avatar_url; } catch { return null; }
        }
        return new URLSearchParams(data).get('avatar_url');
    }
    return data?.avatar_url;
}

function guardDeletedAvatar(avatar) {
    // jQuery has no unregister API. Keep one inert callback outside active guards.
    if (!ajaxGuardInstalled && window.jQuery?.ajaxPrefilter) {
        window.jQuery.ajaxPrefilter((options, _orig, xhr) => {
            if (!deleteGuards.size) return;
            let url;
            try { url = new URL(options.url, location.href); } catch { return; }
            if (url.origin !== location.origin || url.pathname !== '/api/characters/edit') return;
            if (deleteGuards.has(editedAvatar(options.data))) xhr.abort();
        });
        ajaxGuardInstalled = true;
    }
    deleteGuards.get(avatar)?.();
    const btn = document.getElementById('create_button');
    const form = document.getElementById('form_create');
    const block = e => {
        if (document.getElementById('avatar_url_pole')?.value !== avatar) return;
        e.preventDefault();
        e.stopImmediatePropagation();
    };
    const release = () => {
        clearTimeout(timer);
        btn?.removeEventListener('click', block, true);
        form?.removeEventListener('submit', block, true);
        if (deleteGuards.get(avatar) === release) deleteGuards.delete(avatar);
    };
    const timer = setTimeout(release, 6000);
    deleteGuards.set(avatar, release);
    btn?.addEventListener('click', block, true);
    form?.addEventListener('submit', block, true);
    return release;
}

export async function deleteCharacterEntry(avatar, { deleteChats = true, deleteWorld = '' } = {}) {
    if (!avatar) throw new Error('无效的角色头像标识');
    const { stScript: sc } = await loadStCore();
    const c = ctx();
    const targetChar = (c.characters || []).find(ch => ch?.avatar === avatar) || null;
    const prevAvatar = !c.groupId && c.characterId !== undefined && c.characterId !== null
        ? (c.characters?.[c.characterId]?.avatar || null)
        : null;
    const isActive = !!prevAvatar && prevAvatar === avatar;

    if (!targetChar || !shellApi) throw new Error('角色列表已变化，请刷新后重试');
    const releaseGhostGuard = guardDeletedAvatar(avatar);
    const pole = document.getElementById('avatar_url_pole');
    const panelEl = document.getElementById(INSP_ID);
    const hadPole = pole && pole.value === avatar;
    const wasEditing = panelEl?.dataset?.menuType === 'character_edit';
    if (hadPole) {
        try { sc.saveCharacterDebounced?.cancel?.(); } catch { /* optional */ }
        pole.value = '';
        if (panelEl?.dataset?.menuType === 'character_edit') panelEl.dataset.menuType = 'characters';
    }

    if (isActive) {
        try {
            if (typeof sc.closeCurrentChat === 'function') {
                await sc.closeCurrentChat();
            } else {
                clickSt('#option_close_chat');
                const deadline = Date.now() + 800;
                while (Date.now() < deadline && ctx().characterId !== undefined && ctx().characterId !== null) {
                    await new Promise(r => setTimeout(r, 40));
                }
            }
        } catch (err) {
            console.warn('[SlateTavern] closeCurrentChat before delete failed (continuing):', err);
        }
    }

    // Use `/api/characters/delete` directly instead of ST's `deleteCharacter()` so ST never
    // kicks the user out of the current chat / Hub into the fake "SillyTavern System 👻" chat.
    let deleted = false;
    try {
        if (!shellApi) throw new Error('已停用 SlateTavern UI');
        const res = await fetch('/api/characters/delete', {
            method: 'POST',
            headers: c.getRequestHeaders(),
            body: JSON.stringify({ avatar_url: avatar, delete_chats: !!deleteChats }),
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        deleted = res.ok;
    } catch (err) {
        releaseGhostGuard();
        if (hadPole && !pole.value && (!panelEl || panelEl.dataset.menuType === 'characters')) {
            pole.value = avatar;
            if (wasEditing) panelEl.dataset.menuType = 'character_edit';
        }
        throw err;
    }

    let refreshed = false;
    try {
        const provider = typeof sc.getCharacters === 'function' ? sc : c;
        if (typeof provider.getCharacters === 'function') {
            const result = await provider.getCharacters();
            refreshed = result !== false && Array.isArray(ctx().characters) && charIndex(avatar) < 0;
        }
    } catch (err) {
        console.warn('[SlateTavern] post-delete getCharacters failed (non-fatal):', err);
    }

    // Keep current characterId synced if deleting an earlier card shifted array indices
    if (prevAvatar && !isActive) {
        try {
            const nextIdx = charIndex(prevAvatar);
            if (nextIdx >= 0 && String(ctx().characterId) !== String(nextIdx)) {
                if (typeof sc.setCharacterId === 'function') sc.setCharacterId(String(nextIdx));
                else if (typeof c.setCharacterId === 'function') c.setCharacterId(String(nextIdx));
            }
        } catch { /* non-fatal */ }
    }

    try {
        if (c.eventTypes?.CHARACTER_DELETED) {
            await c.eventSource?.emit?.(c.eventTypes.CHARACTER_DELETED, { id: avatar, character: targetChar });
        }
    } catch { /* non-fatal */ }

    const worldDeleted = !!deleteWorld && deleted && refreshed && await removeUnusedWorld(deleteWorld);
    return { deleted, refreshed, worldDeleted };
}

export async function deleteGroupEntry(groupId) {
    if (!groupId) throw new Error('无效的群组标识');
    const c = ctx();
    const { stGroups: sg } = await loadStCore();
    if (String(c.groupId) === String(groupId)) {
        clickSt('#option_close_chat');
        await new Promise(r => setTimeout(r, 80));
    }
    const res = await fetch('/api/groups/delete', {
        method: 'POST',
        headers: c.getRequestHeaders(),
        body: JSON.stringify({ id: groupId }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (typeof sg.getGroups === 'function') await sg.getGroups();
    else if (typeof c.getGroups === 'function') await c.getGroups();
}

// ---------------------------------------------------------------- Shell Cross-Module Registry
let shellApi = null;
let settingsMod = null;
let settingsBooting = null;
let inspectorMod = null;
let extraDrawerPagesCache = [];

export function setShellApi(api) { shellApi = api; }
export function getShellApi() { return shellApi; }
export function registerSettings(m) { settingsMod = m; }
export function getSettings() { return settingsMod; }
export function registerInspector(m) { inspectorMod = m; }
export function getInspector() { return inspectorMod; }
export function setExtraDrawerPagesCache(list) {
    extraDrawerPagesCache = Array.isArray(list) ? list : [];
    settingsMod?.setExtraDrawerPages?.(extraDrawerPagesCache);
}
export function getExtraDrawerPagesCache() { return extraDrawerPagesCache; }

export async function ensureSettingsMounted() {
    if (settingsMod) return settingsMod;
    if (!settingsBooting) {
        settingsBooting = loadMod('settings').then(m => {
            if (!settingsMod && document.body.classList.contains('stx-shell')) {
                m.mount();
                if (extraDrawerPagesCache.length) m.setExtraDrawerPages(extraDrawerPagesCache);
            }
            settingsBooting = null;
            return settingsMod;
        }, err => {
            settingsBooting = null;
            throw err;
        });
    }
    return settingsBooting;
}

export async function openSettings(pageId = null, opts) {
    setComplexPagesCss(true);
    const s = settingsMod || await ensureSettingsMounted();
    if (!s) return;
    await s.open(pageId, opts);
}

/** Restores `#right-nav-panel`'s `pinnedOpen` class to match ST's own lock checkbox. */
export function restoreInspectorPin() {
    const p = document.getElementById(INSP_ID);
    if (!p) return;
    const locked = !!document.getElementById('rm_button_panel_pin')?.checked;
    p.classList.toggle('pinnedOpen', locked);
}

export async function setInspector(wantOpen, { persist = true } = {}) {
    const next = wantOpen === undefined ? !flag.has('stx-insp-open') : !!wantOpen;
    const p = document.getElementById(INSP_ID);
    flag.set('stx-insp-open', next);
    if (persist && !isCompact()) local.set('inspector', next ? 'open' : 'closed');
    if (next && p && !isCompact()) p.classList.add('pinnedOpen');
    await toggleDrawer(INSP_ID, next);
    if (!next) restoreInspectorPin();
    inspectorMod?.sync?.();
    shellApi?.syncHeaderInspector?.(next);
}

export function isFloatingOpen(id) {
    const el = document.getElementById(id);
    if (!el) return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && el.offsetParent !== null;
}

// ---------------------------------------------------------------- Avatar Fallback
const AV_COLORS = ['#4f46e5', '#2563eb', '#059669', '#d97706', '#e11d48', '#7c3aed', '#0891b2'];

export function avatarColor(name) {
    let h = 0;
    const s = String(name || '?');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return AV_COLORS[Math.abs(h) % AV_COLORS.length];
}

export function initials(name) {
    const s = String(name || '?').trim();
    return s ? Array.from(s)[0].toUpperCase() : '?';
}
