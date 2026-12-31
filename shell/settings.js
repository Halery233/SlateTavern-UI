// SlateTavern UI · Unified 2-Pane Settings Modal.
// Wraps all 8 built-in ST top-bar drawers + Shell Appearance + TauriTavern native settings
// + dynamically discovered Third-Party Topbar Drawers (so external plugins never disappear).

import { icon } from './icons.js';
import {
    local, appearance, applyAppearance, setAppearance, setCustomAccent, setEnabled, getNavWidth, setNavWidth, setUiScale, normalizeHexColor,
    PALETTES, ACCENTS, SCHEMES, CHAT_STYLES, AVATAR_SIZES, META_MODES, UI_FONTS, READ_FONTS,
    UI_SCALE, UI_SIZE, READ_SIZE, READ_WEIGHTS, READ_LH, READ_PGAP, READ_WIDTH, MOBILE_MARGIN, NAV_WIDTH,
} from './store.js';
import { setIsolateThemeCss } from './core-fixes.js';
import { getLoaded, loadMod } from './lazy.js';
import {
    h, guard, flag, toggleDrawer, closeSelect2s, setComplexPagesCss, SET_PANELS, INSP_ID, isTauri, hasInAppAssistant, isCompact, isPhone, toast, registerSettings, getShellApi,
} from './util.js';

function getCustomFontMetaLocal(slot) {
    const m = local.get(`fontFile.${slot}`, null);
    return m && typeof m.name === 'string' && m.name ? m : null;
}

function subscribeUpdaterIfLoaded(upd) {
    if (!upd || unsubUpdate) return;
    unsubUpdate = upd.onUpdateState(() => syncUpdateIndicators());
}

const SHELL_VERSION = '0.6.0';

const BASE_PAGES = [
    { id: 'api',     group: '模型与提示', name: '连接 (API)',     icon: 'plug',        panel: SET_PANELS.api,     lead: 'API 来源、地址、密钥与模型。' },
    { id: 'ai',      group: '模型与提示', name: '预设',           icon: 'sliders',     panel: SET_PANELS.ai,      lead: '预设、提示词顺序、上下文长度与采样参数。' },
    { id: 'fmt',     group: '模型与提示', name: '提示词与格式',   icon: 'text-quote',  panel: SET_PANELS.fmt,     lead: '上下文模板、指令模式与高级格式化。' },
    { id: 'wi',      group: '世界与角色', name: '世界书',         icon: 'book-marked', panel: SET_PANELS.wi,      lead: '全局、角色与对话绑定的世界书条目。' },
    { id: 'persona', group: '世界与角色', name: '人设',           icon: 'contact',     panel: SET_PANELS.persona, lead: '对话中的身份、头像与描述。' },
    { id: 'bg',      group: '世界与角色', name: '背景',           icon: 'image',       panel: SET_PANELS.bg,      lead: '聊天背景图管理。' },
    { id: 'look',    group: '系统与扩展', name: '外观与布局',     icon: 'palette',     panel: null,               lead: '主题、字体、缩放与聊天排版。' },
    { id: 'user',    group: '系统与扩展', name: '通用设置',       icon: 'settings',    panel: SET_PANELS.user,    lead: 'SillyTavern 原生界面与聊天行为选项。' },
    { id: 'ext',     group: '系统与扩展', name: '扩展管理',       icon: 'puzzle',      panel: SET_PANELS.ext,     lead: '管理已安装的内置与第三方扩展。' },
    { id: 'about',   group: '系统与扩展', name: '关于',           icon: 'info',        panel: null,               lead: '版本信息与快捷键。' },
];

let dim = null;
let modal = null;
let openNow = false;
let currentPageId = 'look';
let mobileView = 'detail';
let drawerTask = null;
let switchFrame = 0;
let openSeq = 0;
let closeTimer = 0;
let switchTimer = 0;
let unsubUpdate = null;
let extraDrawerPages = []; // Discovered third-party drawers inside #top-settings-holder
let lastAssistantDetected = null;
let navGroups = [];
let navQuery = '';
let navScrollFrame = 0;

function allPages(hasAssistant = hasInAppAssistant()) {
    const pages = BASE_PAGES.map(p => (p.id === 'fmt' && hasAssistant
        ? { ...p, name: '应用助手', icon: 'sparkles', lead: '应用内 AI 助手 · 可切换提示词与高级格式。' }
        : p));
    if (isTauri()) {
        pages.splice(pages.length - 1, 0, {
            id: 'tauri',
            group: '系统与扩展',
            name: 'TauriTavern',
            icon: 'monitor',
            panel: null,
            lead: '客户端原生设置。',
        });
    }
    for (const ext of extraDrawerPages) {
        pages.splice(pages.length - 1, 0, {
            id: `extdrawer:${ext.panelId}`,
            group: '顶栏第三方扩展',
            name: ext.name,
            icon: 'blocks',
            panel: ext.panelId,
            lead: '第三方扩展顶栏面板。',
        });
    }
    return pages;
}

export const isOpen = () => openNow;
export const isNavigating = () => !!drawerTask;
export const isMobileDetail = () => openNow && isPhone() && mobileView === 'detail' && !dockMode;
export const canGoBackToMenu = () => isMobileDetail() && openedFromMenu;
export const isDockMode = () => dockMode;
let dockMode = false;
let openedFromMenu = false;

function setMobileView(view) {
    mobileView = view === 'menu' ? 'menu' : 'detail';
    if (modal) modal.dataset.mobileView = mobileView;
    document.body.dataset.stxSetMobileView = mobileView;
}

function closePromptManagerPopup() {
    const popup = document.getElementById('completion_prompt_manager_popup');
    if (!popup) return false;
    const cs = getComputedStyle(popup);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const cancelBtn = popup.querySelector('#completion_prompt_manager_popup_entry_form_close, #completion_prompt_manager_popup_close_button, .completion_prompt_manager_popup_entry_form_close, [data-i18n="Cancel"]');
    if (cancelBtn && getComputedStyle(cancelBtn).display !== 'none') {
        cancelBtn.click();
    }
    if (getComputedStyle(popup).display !== 'none') {
        popup.style.display = 'none';
    }
    return true;
}

function releaseSwitch() {
    cancelAnimationFrame(switchFrame);
    clearTimeout(switchTimer);
    switchFrame = switchTimer = 0;
    flag.set('stx-set-switching', false);
}

// ST's native action toggles rather than sets a drawer. Wait for an in-flight
// action before reading openDrawer again, and skip superseded destinations.
function switchDrawers(panel = null, seq = openSeq) {
    const previous = drawerTask;
    const run = async () => {
        if (previous) await previous.catch(() => {});
        if (seq !== openSeq) return;
        for (const p of allPages()) {
            if (!p.panel || p.panel === panel) continue;
            if (document.getElementById(p.panel)?.classList.contains('openDrawer')) {
                await toggleDrawer(p.panel, false);
                if (seq !== openSeq) return;
            }
        }
        if (panel) await toggleDrawer(panel, true);
    };
    const task = run().finally(() => {
        if (drawerTask === task) drawerTask = null;
    });
    drawerTask = task;
    return task;
}

// Retain the phone destination only until the user chooses a different page.
let resumeDockView = null;
function syncLayout() {
    if (!openNow) return;
    if (isPhone()) {
        if (!resumeDockView) return;
        const view = resumeDockView;
        resumeDockView = null;
        if (view === 'menu') return showMobileMenu();
        dockMode = true;
        flag.set('stx-set-dock', true);
        return;
    }
    const view = dockMode ? mobileView : null;
    dockMode = false;
    flag.set('stx-set-dock', false);
    // Fill the wider detail pane without exposing a previous kept-alive drawer.
    const task = mobileView === 'menu' ? selectPage(currentPageId === 'about' ? 'about' : 'look') : null;
    resumeDockView = view;
    return task;
}

export async function showMobileMenu({ keepDrawers = false } = {}) {
    if (!modal || !openNow) return;
    openSeq++;
    releaseSwitch();
    flag.set('stx-set-open', true);
    closeSelect2s();
    getLoaded('worldbook')?.closeWorldPicker?.();
    if (isPhone() && flag.has('stx-welcome')) {
        dockMode = true;
        flag.set('stx-set-dock', true);
        document.dispatchEvent(new CustomEvent('stx-settings-menu'));
    }
    setMobileView('menu');
    if (!keepDrawers) await switchDrawers();
}

/** Closes any hidden kept-alive mobile Dock drawers cleanly when leaving the Mobile Hub */
export async function purgeKeepAlive() {
    if (openNow) return;
    await switchDrawers();
    if (!openNow) setComplexPagesCss(false);
}

export function setExtraDrawerPages(list) {
    const pages = Array.isArray(list) ? list : [];
    if (hasInAppAssistant() === lastAssistantDetected && pages.length === extraDrawerPages.length && pages.every((p, i) =>
        p.panelId === extraDrawerPages[i].panelId && p.name === extraDrawerPages[i].name)) return;
    extraDrawerPages = pages.map(({ panelId, name }) => ({ panelId, name }));
    if (modal) renderNav(modal.querySelector('.stx-set-search input')?.value || '');
}

export function mount() {
    dim = guard(h('div'));
    dim.id = 'stx-set-dim';
    dim.addEventListener('click', () => close());

    modal = guard(h('section'));
    modal.id = 'stx-settings';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', '设置');
    modal.innerHTML = `
        <nav class="stx-set-nav">
            <div class="stx-set-nav-mobile-head">
                <h2 class="stx-set-nav-mobile-title">设置</h2>
                <div class="stx-set-nav-mobile-acts">
                    <button type="button" class="stx-ib" data-act="toggle-scheme" title="切换深色 / 浅色">${icon('sun', 17)}</button>
                    <button type="button" class="stx-ib" data-act="close" title="关闭">${icon('x', 18)}</button>
                </div>
            </div>
            <div class="stx-set-search">
                ${icon('search', 14)}
                <input type="text" placeholder="筛选设置页…" autocomplete="off">
            </div>
            <div class="stx-set-nav-list"></div>
            <div class="stx-set-nav-foot">
                <button type="button" class="stx-set-about-btn" data-page="about">
                    <span class="stx-set-about-left">${icon('info', 14)}<span>关于</span></span>
                    <span class="stx-upd-badge" data-about-badge hidden>有更新</span>
                    <span class="stx-set-about-ver" data-about-ver>v${SHELL_VERSION}</span>
                </button>
            </div>
        </nav>
        <div class="stx-set-main">
            <div class="stx-set-head">
                <button type="button" class="stx-set-back" data-act="back" aria-label="返回设置列表">
                    ${icon('chevron-left', 17)}<span>返回</span>
                </button>
                <div class="stx-set-head-text">
                    <h2 class="stx-set-title"></h2>
                    <p class="stx-set-lead"></p>
                </div>
                <button type="button" class="stx-ib" data-act="close" title="关闭 (Esc)">${icon('x', 17)}</button>
            </div>
            <div class="stx-set-body"></div>
        </div>
    `;

    modal.querySelectorAll('[data-act="close"]').forEach(b => b.addEventListener('click', () => {
        if (isMobileDetail() && (openedFromMenu || flag.has('stx-welcome'))) {
            showMobileMenu();
        } else {
            close();
        }
    }));
    modal.querySelector('[data-act="toggle-scheme"]')?.addEventListener('click', () => {
        const next = document.body.dataset.stxScheme === 'light' ? 'dark' : 'light';
        setAppearance('scheme', next);
        getShellApi()?.refreshFooter?.();
        syncSchemeToggle();
    });
    modal.querySelector('[data-act="back"]').addEventListener('click', () => {
        if (closePromptManagerPopup()) return;
        showMobileMenu();
    });
    const filter = modal.querySelector('.stx-set-search input');
    filter.setAttribute('aria-label', '筛选设置页');
    filter.addEventListener('input', e => { if (!e.isComposing) filterNav(filter.value); });
    filter.addEventListener('compositionend', () => filterNav(filter.value));
    modal.querySelector('.stx-set-nav-list').addEventListener('click', e => {
        const item = e.target.closest('[data-page]');
        if (item) selectPage(item.dataset.page);
    });
    modal.querySelector('.stx-set-nav-foot')?.addEventListener('click', e => {
        const item = e.target.closest('[data-page]');
        if (item) selectPage(item.dataset.page);
    });

    document.body.append(dim, modal);
    renderNav('');
    syncSchemeToggle();
    subscribeUpdaterIfLoaded(getLoaded('updater'));
    registerSettings({ open, close, isOpen, isNavigating, syncDrawerState, setExtraDrawerPages, showMobileMenu, isMobileDetail, canGoBackToMenu, isDockMode, purgeKeepAlive, syncLayout });
}

export async function checkUpdatesSilent() {
    const upd = await loadMod('updater');
    subscribeUpdaterIfLoaded(upd);
    return upd.checkForUpdate(SHELL_VERSION, { silent: true });
}

function syncUpdateIndicators(refreshAbout = true) {
    if (!modal) return;
    const u = getLoaded('updater')?.getUpdateState?.() || { status: 'idle', hasUpdate: false };
    const footBadge = modal.querySelector('[data-about-badge]');
    const footVer = modal.querySelector('[data-about-ver]');
    if (footBadge) footBadge.hidden = !u.hasUpdate;
    if (footVer) footVer.hidden = !!u.hasUpdate;

    const navItem = modal.querySelector('.stx-set-nav-list [data-page="about"]');
    if (navItem) {
        let badge = navItem.querySelector('.stx-upd-badge');
        if (u.hasUpdate) {
            if (!badge) {
                badge = h('span', 'stx-upd-badge', '有更新');
                navItem.insertBefore(badge, navItem.querySelector('.stx-set-item-chev'));
            }
            const sub = navItem.querySelector('.stx-set-item-sub');
            if (sub) sub.textContent = u.remoteVersion ? `发现新版本 v${u.remoteVersion}，点击更新` : '发现新版本，点击更新';
        } else {
            badge?.remove();
            const sub = navItem.querySelector('.stx-set-item-sub');
            if (sub) sub.textContent = '版本信息与快捷键。';
        }
    }

    if (refreshAbout && openNow && currentPageId === 'about') {
        const body = modal.querySelector('.stx-set-body');
        if (body) renderAboutPage(body, false);
    }
}

function syncSchemeToggle() {
    const btn = modal?.querySelector('[data-act="toggle-scheme"]');
    if (!btn) return;
    const isLight = document.body.dataset.stxScheme === 'light';
    btn.innerHTML = icon(isLight ? 'moon' : 'sun', 17);
}

export function unmount() {
    getLoaded('color-picker')?.closeColorPicker?.();
    clearTimeout(closeTimer);
    releaseSwitch();
    closeTimer = 0;
    unsubUpdate?.();
    unsubUpdate = null;
    openSeq++;
    resumeDockView = null;
    openNow = dockMode = openedFromMenu = false;
    flag.set('stx-set-open', false);
    // A kept-alive mobile drawer can still be open after the modal has closed.
    switchDrawers().catch(() => {});
    setComplexPagesCss(false);
    delete document.body.dataset.stxSetMobileView;
    registerSettings(null);
    dim?.remove();
    modal?.remove();
    dim = modal = null;
    cancelAnimationFrame(navScrollFrame);
    navScrollFrame = 0;
    navGroups = [];
    navQuery = '';
}

function renderNav(filterText) {
    if (!modal) return;
    lastAssistantDetected = hasInAppAssistant();
    const listEl = modal.querySelector('.stx-set-nav-list');
    const frag = document.createDocumentFragment();
    const groups = new Map();
    for (const p of allPages(lastAssistantDetected)) {
        if (!groups.has(p.group)) {
            groups.set(p.group, { heading: h('div', 'stx-set-nav-group', p.group), items: [] });
        }
        const btn = h('button', 'stx-set-item');
        btn.type = 'button';
        btn.dataset.page = p.id;
        if (p.id === currentPageId) btn.classList.add('is-active');
        btn.innerHTML = `<span class="stx-set-item-ic">${icon(p.icon, 15)}</span>`
            + `<span class="stx-set-item-text"><span class="stx-set-item-name"></span><span class="stx-set-item-sub"></span></span>`
            + `<span class="stx-set-item-chev">${icon('chevron-right', 15)}</span>`;
        btn.querySelector('.stx-set-item-name').textContent = p.name;
        btn.querySelector('.stx-set-item-sub').textContent = p.lead;
        groups.get(p.group).items.push({ btn, key: [p.name, p.lead].join('\n').toLowerCase() });
    }
    navGroups = [...groups.values()];
    for (const { heading, items } of navGroups) {
        frag.append(heading);
        for (const { btn } of items) frag.append(btn);
    }
    frag.append(h('div', 'stx-empty-note', '没有匹配的设置页'));
    listEl.replaceChildren(frag);
    filterNav(filterText, true);
    syncUpdateIndicators(false);
}

function filterNav(raw, rebuilt = false) {
    const q = raw.trim().toLowerCase();
    if (!rebuilt && q === navQuery) return;
    navQuery = q;
    let any = false;
    for (const { heading, items } of navGroups) {
        let matches = 0;
        let about = false;
        for (const { btn, key } of items) {
            const show = !q || key.includes(q);
            if (btn.hidden !== !show) btn.hidden = !show;
            if (!show) continue;
            matches++;
            if (btn.dataset.page === 'about') about = true;
        }
        if (heading.hidden !== !matches) heading.hidden = !matches;
        // Desktop keeps About pinned in the footer, outside the scrolling list.
        heading.classList.toggle('stx-set-about-only', matches === 1 && about);
        if (matches) any = true;
    }
    const list = modal.querySelector('.stx-set-nav-list');
    const empty = list.querySelector('.stx-empty-note');
    if (empty.hidden !== any) empty.hidden = any;
    if (!rebuilt && !navScrollFrame) {
        navScrollFrame = requestAnimationFrame(() => {
            navScrollFrame = 0;
            list.scrollTop = 0;
        });
    }
}

export async function open(pageId = null, { dockTab = false, worldBook = null } = {}) {
    if (!modal) return;
    setComplexPagesCss(true);
    clearTimeout(closeTimer);
    closeTimer = 0;
    const seq = ++openSeq;
    releaseSwitch();
    resumeDockView = null;
    const wasOpen = openNow;
    openNow = true;
    dockMode = !!(dockTab && isPhone());
    flag.set('stx-set-dock', dockMode);
    if (hasInAppAssistant() !== lastAssistantDetected) {
        renderNav(modal.querySelector('.stx-set-search input')?.value || '');
    }
    syncSchemeToggle();

    if (isPhone() && !pageId) {
        openedFromMenu = true;
        setMobileView('menu');
        flag.set('stx-set-open', true);
        // Prewarm all sub-page enhancers while user reads the Settings menu so tapping any item is 0ms instant
        for (const name of ['worldbook', 'api', 'user-settings', 'prompt']) {
            if (!getLoaded(name)) loadMod(name).catch(() => {});
        }
        // Keep #WorldInfo hydrated on Dock tab switches so hopping 设置 ↔ 世界书 is instant (<2ms)
        if (!dockMode) await switchDrawers();
        return;
    }

    openedFromMenu = false;

    const target = pageId || currentPageId || 'look';
    if (dockMode) {
        // Fast-path warm Dock switch (e.g. 对话/角色/设置 → 已预热的 世界书):
        // zero async awaits, zero drawer teardown, instant single-frame reveal.
        const targetPage = allPages().find(p => p.id === target);
        const targetPanel = targetPage?.panel ? document.getElementById(targetPage.panel) : null;
        if (!drawerTask && targetPage && targetPanel?.classList.contains('openDrawer') && !worldBook) {
            currentPageId = targetPage.id;
            setMobileView('detail');
            modal.querySelector('.stx-set-title').textContent = targetPage.name;
            modal.querySelector('.stx-set-lead').textContent = targetPage.lead;
            flag.set('stx-set-open', true);
            if (targetPage.id === 'wi') {
                const wb = getLoaded('worldbook');
                if (wb) wb.ensureMounted();
                else loadMod('worldbook').then(m => { if (seq === openSeq && openNow) m.ensureMounted(); });
            }
            return;
        }
        // Reveal modal shell immediately so WorldInfo appears with zero frame delay
        flag.set('stx-set-open', true);
    }
    await showPage(target, worldBook, seq);
    if (seq !== openSeq || !openNow) return;
    if (!wasOpen && !dockMode) {
        // Double-rAF commits pre-reveal state without triggering a forced synchronous reflow
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if (seq === openSeq && openNow) flag.set('stx-set-open', true);
            });
        });
    } else {
        flag.set('stx-set-open', true);
    }
}

export async function close({ instant = false, keepDrawers = false } = {}) {
    getLoaded('color-picker')?.closeColorPicker?.();
    getLoaded('api')?.closeSelect?.();
    closePromptManagerPopup();
    closeSelect2s();
    getLoaded('worldbook')?.closeWorldPicker?.();
    if (!openNow) return;
    const seq = ++openSeq;
    releaseSwitch();
    openNow = false;
    resumeDockView = null;
    dockMode = false;
    openedFromMenu = false;
    flag.set('stx-set-dock', false);
    flag.set('stx-set-open', false);
    clearTimeout(closeTimer);
    if (instant || isPhone()) {
        delete document.body.dataset.stxSetMobileView;
        modal?.removeAttribute('data-mobile-view');
        if (!keepDrawers) {
            await switchDrawers();
            if (!openNow) setComplexPagesCss(false);
        }
        if (seq === openSeq && !openNow) document.dispatchEvent(new CustomEvent('stx-settings-closed'));
        return;
    }
    closeTimer = setTimeout(async () => {
        closeTimer = 0;
        if (seq !== openSeq || openNow) return;
        delete document.body.dataset.stxSetMobileView;
        modal?.removeAttribute('data-mobile-view');
        if (!keepDrawers) {
            await switchDrawers();
            if (!openNow) setComplexPagesCss(false);
        }
        if (seq === openSeq && !openNow) document.dispatchEvent(new CustomEvent('stx-settings-closed'));
    }, 160);
}

export async function selectPage(pageId, { worldBook = null } = {}) {
    if (!modal || !openNow) return;
    releaseSwitch();
    resumeDockView = null;
    return showPage(pageId, worldBook, ++openSeq);
}

async function showPage(pageId, worldBook, seq) {
    getLoaded('color-picker')?.closeColorPicker?.();
    getLoaded('api')?.closeSelect?.();
    closePromptManagerPopup();
    closeSelect2s();
    getLoaded('worldbook')?.closeWorldPicker?.();
    if (pageId === 'tauri') {
        try {
            await (window.__TAURITAVERN__?.ready ?? window.__TAURITAVERN_MAIN_READY__);
            if (!modal || seq !== openSeq || !openNow) return;
            const btn = document.getElementById('tauritavern_settings_button');
            if (!btn) {
                toast('warning', '未检测到 TauriTavern 原生设置入口');
                return;
            }
            // Keep #stx-settings open underneath: TauriTavern's settings dialog uses <dialog>.showModal()
            // (browser Top Layer), so closing it returns cleanly to Settings instead of jumping to Chat!
            btn.click();
            const tagTtDialog = () => {
                if (!modal || seq !== openSeq || !openNow) return;
                const openDialogs = [...document.querySelectorAll('dialog.popup[open]')];
                const dlg = openDialogs[openDialogs.length - 1];
                if (dlg) dlg.classList.add('stx-tt-settings-popup');
            };
            tagTtDialog();
            requestAnimationFrame(tagTtDialog);
            setTimeout(tagTtDialog, 80);
        } catch (err) {
            toast('error', err?.message || '无法打开 TauriTavern 设置');
        }
        return;
    }
    const pages = allPages();
    const page = pages.find(p => p.id === pageId) || pages.find(p => p.id === 'look');
    if (!page || !modal) return;

    currentPageId = page.id;
    // Entering any sub-page from Mobile Settings Dock tab exits dockMode so Back button appears & Dock hides
    if (isPhone() && dockMode && document.body.dataset.stxMobileTab === 'settings') {
        dockMode = false;
        flag.set('stx-set-dock', false);
    }
    setMobileView('detail');
    modal.querySelector('.stx-set-title').textContent = page.name;
    modal.querySelector('.stx-set-lead').textContent = page.lead;
    for (const b of modal.querySelectorAll('.stx-set-item, .stx-set-about-btn')) {
        b.classList.toggle('is-active', b.dataset.page === page.id);
    }

    const stillCurrent = () => modal && seq === openSeq && currentPageId === page.id;
    const body = modal.querySelector('.stx-set-body');
    const keepInsp = !isCompact() && flag.has('stx-insp-open');
    const inspEl = keepInsp ? document.getElementById(INSP_ID) : null;
    if (inspEl) inspEl.classList.add('pinnedOpen');
    const isSwitchingDrawer = !!page.panel && !dockMode;
    if (isSwitchingDrawer) flag.set('stx-set-switching', true);
    try {
        if (page.panel) body.replaceChildren();
        await switchDrawers(page.panel, seq);
        if (!stillCurrent()) return;
        if (page.panel) {
            const name = { wi: 'worldbook', ai: 'prompt', api: 'api', user: 'user-settings' }[page.id];
            if (name) {
                const mod = getLoaded(name) || await loadMod(name);
                if (!stillCurrent()) return;
                mod.ensureMounted();
                if (page.id === 'wi') {
                    const targetBook = worldBook || (!dockMode && !flag.has('stx-welcome') ? mod.getCurrentContextWorldBook() : '');
                    if (targetBook) mod.selectEditorWorldBook(targetBook);
                }
            }
        } else if (page.id === 'look') {
            renderLookPage(body);
        } else if (page.id === 'about') {
            renderAboutPage(body);
        }
    } finally {
        if (stillCurrent() && keepInsp && inspEl && !inspEl.classList.contains('openDrawer')) {
            inspEl.classList.add('openDrawer', 'pinnedOpen');
            inspEl.classList.remove('closedDrawer');
            flag.set('stx-insp-open', true);
        }
        if (isSwitchingDrawer && stillCurrent()) {
            switchFrame = requestAnimationFrame(releaseSwitch);
            switchTimer = setTimeout(releaseSwitch, 220);
        }
    }
}

/** Called when ST or an extension opens a drawer programmatically */
export function syncDrawerState(panelId, isNowOpen) {
    if (drawerTask || !modal) return;
    const match = allPages().find(p => p.panel === panelId);
    if (!match) return;
    if (isNowOpen) {
        resumeDockView = null;
        openSeq++;
        releaseSwitch();
    }
    if (isNowOpen && !openNow) {
        setComplexPagesCss(true);
        openNow = true;
        flag.set('stx-set-open', true);
        currentPageId = match.id;
        setMobileView('detail');
        modal.querySelector('.stx-set-title').textContent = match.name;
        modal.querySelector('.stx-set-lead').textContent = match.lead;
        renderNav(modal.querySelector('.stx-set-search input')?.value || '');
    } else if (isNowOpen && openNow) {
        currentPageId = match.id;
        setMobileView('detail');
        modal.querySelector('.stx-set-title').textContent = match.name;
        modal.querySelector('.stx-set-lead').textContent = match.lead;
        for (const b of modal.querySelectorAll('.stx-set-item, .stx-set-about-btn')) {
            b.classList.toggle('is-active', b.dataset.page === match.id);
        }
    } else if (!isNowOpen && openNow && currentPageId === match.id && (!isPhone() || mobileView === 'detail')) {
        // ST's global click-outside listener can close the active drawer when the user touches or drags
        // a third-party floating orb mounted on document.body. Immediately restore it so Settings never
        // turns into a blank white screen.
        const panelEl = document.getElementById(panelId);
        if (panelEl) {
            panelEl.classList.add('openDrawer');
            panelEl.classList.remove('closedDrawer');
            panelEl.style.removeProperty('display');
        }
        const seq = openSeq;
        requestAnimationFrame(() => {
            if (seq === openSeq && openNow && !drawerTask && currentPageId === match.id && (!isPhone() || mobileView === 'detail')) {
                const el = document.getElementById(panelId);
                if (el && !el.classList.contains('openDrawer')) switchDrawers(panelId, seq);
            }
        });
    }
}

// ---------------------------------------------------------------- Shell Pages
const THEME_CARDS = [
    { palette: 'linear', scheme: 'dark',  name: 'Linear 曜石深空', desc: '深邃中性黑 · 靛蓝', outer: '#09090b', pane: '#111215', line: '#ededf0', accent: '#5e6ad2' },
    { palette: 'linear', scheme: 'light', name: 'Linear 石膏明亮', desc: '冷灰画布 · 纯白纸面', outer: '#eceef2', pane: '#ffffff', line: '#14161c', accent: '#4f5bd5' },
    { palette: 'claude', scheme: 'dark',  name: 'Claude 暖炭深色', desc: '温润暖炭 · 陶土红', outer: '#141312', pane: '#1f1e1b', line: '#efeae2', accent: '#d97757' },
    { palette: 'claude', scheme: 'light', name: 'Claude 暖纸书卷', desc: '温润米白 · 陶土红', outer: '#eae6dd', pane: '#faf8f4', line: '#1f1c18', accent: '#c45b38' },
];

function renderCustomFontControls(slot, textKey, currentId, customName) {
    const mobile = isPhone();
    const meta = getCustomFontMetaLocal(slot);
    const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
    const acceptAttr = mobile ? '' : ' accept=".ttf,.otf,.woff2,.woff,.ttc,font/*"';
    const fileLabel = meta ? esc(meta.name) : '';
    return `
        <div class="stx-font-custom-box" data-font-box="${slot}" style="display:${currentId === 'custom' ? 'flex' : 'none'}">
            ${!mobile ? `<input type="text" class="stx-input stx-font-custom" data-text="${textKey}" placeholder="${slot === 'ui' ? '输入系统字体名，如 MiSans, PingFang SC' : '输入系统字体名，如 Source Han Serif SC'}" value="${esc(customName)}">` : ''}
            <div class="stx-font-file-row">
                <input type="file" class="stx-font-file-input" data-font-file="${slot}"${acceptAttr} style="display:none">
                ${meta
                    ? `<span class="stx-font-file-chip" title="${fileLabel}">${fileLabel}</span>
                       <button type="button" class="stx-btn stx-font-pick-btn" data-font-pick="${slot}">更换字体</button>
                       <button type="button" class="stx-btn stx-font-clear-btn" data-font-clear="${slot}" title="移除已导入字体">清除</button>`
                    : `<button type="button" class="stx-btn stx-font-pick-btn" data-font-pick="${slot}">${icon('upload', 14)}<span>${mobile ? '从手机选择字体文件 (.ttf / .otf / .woff2)' : '导入本地字体文件…'}</span></button>`
                }
            </div>
        </div>
    `;
}

function renderLookPage(body) {
    const a = appearance();
    const readCssHex = (varName, fallback) => {
        const raw = getComputedStyle(document.body).getPropertyValue(varName).trim();
        const hex = normalizeHexColor(raw);
        if (hex) return hex;
        const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(raw);
        if (m) {
            const toHex = n => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
            return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
        }
        return fallback;
    };
    const isLightNow = document.body.dataset.stxScheme === 'light';
    const COLOR_FIELDS = [
        { key: 'readTextColor', label: '聊天正文',   desc: '聊天消息正文文字颜色',       varName: '--stx-read-color', fallback: isLightNow ? '#14161c' : '#ededf0' },
        { key: 'quoteColor',    label: '引号对话',   desc: '聊天中双引号 / 对白文字颜色', varName: '--stx-quote',      fallback: isLightNow ? '#1d4ed8' : '#8ec8ff' },
        { key: 'emColor',       label: '斜体与动作', desc: '聊天中斜体 / 动作心理描写颜色', varName: '--stx-italic',     fallback: isLightNow ? '#464c5c' : '#b4b9c8' },
    ];
    const hasCustomColors = COLOR_FIELDS.some(f => !!a[f.key]);
    const colorRowHtml = f => {
        const val = a[f.key] || '';
        const preview = val || readCssHex(f.varName, f.fallback);
        return `
            <div class="stx-set-row" data-color-row="${f.key}">
                <div class="stx-set-lab">${f.label}<small>${f.desc}</small></div>
                <div class="stx-color-ctl">
                    <button type="button" class="stx-color-pill${val ? ' is-custom' : ''}" data-color-open="${f.key}" title="点击选择颜色">
                        <span class="stx-color-dot" style="background:${preview}"></span>
                        <span class="stx-color-label">${val || '默认'}</span>
                    </button>
                    <button type="button" class="stx-color-reset" data-color-reset="${f.key}" title="恢复默认"${val ? '' : ' hidden'}>${icon('x', 13)}</button>
                </div>
            </div>
        `;
    };
    const isCustomAccent = a.accent === 'custom' && !!a.accentCustom;
    const accentFallback = readCssHex('--stx-accent', a.palette === 'claude' ? '#d97757' : '#5e6ad2');

    const navW = getNavWidth();
    const mobile = isPhone();
    body.innerHTML = `
        <div class="stx-set-section">
            <div class="stx-set-section-title">主题预设</div>
            <div class="stx-theme-grid">
                ${THEME_CARDS.map(t => {
                    const active = a.palette === t.palette && a.scheme === t.scheme;
                    return `
                        <button type="button" class="stx-theme-card ${active ? 'is-active' : ''}" data-preset-palette="${t.palette}" data-preset-scheme="${t.scheme}">
                            <div class="stx-theme-preview" style="background:${t.outer}">
                                <span class="stx-tp-rail" style="background:${t.pane}"></span>
                                <div class="stx-tp-pane" style="background:${t.pane}">
                                    <span class="stx-tp-line" style="background:${t.line};width:72%"></span>
                                    <span class="stx-tp-line" style="background:${t.line};width:48%;opacity:.38"></span>
                                    <span class="stx-tp-pill" style="background:${t.accent}"></span>
                                </div>
                            </div>
                            <div class="stx-theme-meta">
                                <span class="stx-theme-name">${t.name}</span>
                                <span class="stx-theme-desc">${t.desc}</span>
                            </div>
                        </button>
                    `;
                }).join('')}
            </div>

            <div class="stx-card-group">
                <div class="stx-set-row">
                    <div class="stx-set-lab">风格色系<small>选择整体色系</small></div>
                    <div class="stx-seg-inline" data-bind="palette">
                        ${PALETTES.map(p => `<button type="button" data-val="${p.id}" class="${a.palette === p.id ? 'is-active' : ''}">${p.name}</button>`).join('')}
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">明暗模式<small>深色、浅色或跟随系统</small></div>
                    <div class="stx-seg-inline" data-bind="scheme">
                        ${SCHEMES.map(s => `<button type="button" data-val="${s.id}" class="${a.scheme === s.id ? 'is-active' : ''}">${s.name}</button>`).join('')}
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">强调色<small>按钮与选中高亮色，末尾可自定义取色</small></div>
                    <div class="stx-swatches" data-bind="accent">
                        ${ACCENTS.map(c => `<button type="button" class="stx-swatch ${a.accent === c.id ? 'is-active' : ''}" data-val="${c.id}" title="${c.name}" style="background:${c.color}"></button>`).join('')}
                        <button type="button" class="stx-swatch stx-swatch-custom ${isCustomAccent ? 'is-active' : ''}" data-accent-custom title="${isCustomAccent ? `自定义强调色 (${a.accentCustom})` : '自定义强调色'}" style="${isCustomAccent ? `background:${a.accentCustom}` : ''}">${icon('palette', 12)}</button>
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">隔离原主题自定义样式<small>暂停当前 SillyTavern 主题的 custom_css，避免样式冲突</small></div>
                    <input type="checkbox" data-check="isolateThemeCss" ${a.isolateThemeCss ? 'checked' : ''}>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">背景壁纸<small>纯色画布或透显背景图</small></div>
                    <div class="stx-seg-inline" data-bind="wallpaper">
                        <button type="button" data-val="hide" class="${a.wallpaper === 'hide' ? 'is-active' : ''}">纯色画布</button>
                        <button type="button" data-val="show" class="${a.wallpaper === 'show' ? 'is-active' : ''}">透显壁纸</button>
                    </div>
                </div>
            </div>
        </div>

        <div class="stx-set-section">
            <div class="stx-set-section-title">${mobile ? '字体与字号' : '字体与缩放'}</div>
            <div class="stx-card-group">
                ${mobile ? '' : `
                <div class="stx-set-row">
                    <div class="stx-set-lab">界面缩放<small>按当前设备独立保存，等比例缩放界面、图标与弹窗（松手生效）</small></div>
                    <div class="stx-scale-ctl">
                        <div class="stx-seg-inline" data-scale-preset>
                            ${[90, 100, 115, 125, 140].map(p => `<button type="button" data-val="${p}" class="${a.uiScale === p ? 'is-active' : ''}">${p}%</button>`).join('')}
                        </div>
                        <div class="stx-range-wrap">
                            <input type="range" data-scale-range min="${UI_SCALE.min}" max="${UI_SCALE.max}" step="${UI_SCALE.step}" value="${a.uiScale}">
                            <span class="stx-range-val">${a.uiScale}%</span>
                        </div>
                    </div>
                </div>
                `}
                <div class="stx-set-row">
                    <div class="stx-set-lab">界面字体<small>${mobile ? '按本机独立保存，支持从手机选择本地字体文件' : '侧栏、顶栏与设置控件字体（按本机独立保存）'}</small></div>
                    <div class="stx-font-ctl">
                        <select class="stx-select" data-select="uiFont" data-font-slot="ui">
                            ${UI_FONTS.map(f => `<option value="${f.id}" ${a.uiFont === f.id ? 'selected' : ''}>${f.name}</option>`).join('')}
                        </select>
                        ${renderCustomFontControls('ui', 'uiFontCustom', a.uiFont, a.uiFontCustom)}
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">正文字体<small>${mobile ? '聊天阅读区独立字体，支持从手机选择 .ttf / .otf' : '聊天消息阅读区字体，可与界面字体独立设置'}</small></div>
                    <div class="stx-font-ctl">
                        <select class="stx-select" data-select="readFont" data-font-slot="read">
                            ${READ_FONTS.map(f => `<option value="${f.id}" ${a.readFont === f.id ? 'selected' : ''}>${f.name}</option>`).join('')}
                        </select>
                        ${renderCustomFontControls('read', 'readFontCustom', a.readFont, a.readFontCustom)}
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">界面字号<small>调节侧栏、顶栏与控件文字大小</small></div>
                    <div class="stx-range-wrap">
                        <input type="range" data-range="uiSize" min="${UI_SIZE.min}" max="${UI_SIZE.max}" step="${UI_SIZE.step}" value="${a.uiSize}">
                        <span class="stx-range-val">${a.uiSize}px</span>
                    </div>
                </div>
                ${mobile ? '' : `
                <div class="stx-set-row">
                    <div class="stx-set-lab">导航栏宽度<small>也可拖拽导航栏右边缘调整，双击边界复位</small></div>
                    <div class="stx-range-wrap">
                        <input type="range" data-nav-width min="${NAV_WIDTH.min}" max="${NAV_WIDTH.max}" step="${NAV_WIDTH.step}" value="${navW}">
                        <span class="stx-range-val">${navW}px</span>
                    </div>
                </div>
                `}
            </div>
        </div>

        <div class="stx-set-section">
            <div class="stx-set-section-head">
                <div class="stx-set-section-title">聊天文字颜色</div>
                <button type="button" class="stx-color-reset-all" data-color-reset-all${hasCustomColors ? '' : ' hidden'}>全部还原跟随主题</button>
            </div>
            <div class="stx-card-group">
                ${COLOR_FIELDS.map(colorRowHtml).join('')}
            </div>
        </div>

        <div class="stx-set-section">
            <div class="stx-set-section-title">聊天与阅读排版</div>
            <div class="stx-card-group">
                <div class="stx-set-row">
                    <div class="stx-set-lab">对话样式<small>选择消息的排布形式</small></div>
                    <div class="stx-seg-inline" data-bind="chatStyle">
                        ${CHAT_STYLES.map(s => `<button type="button" data-val="${s.id}" title="${s.desc}" class="${a.chatStyle === s.id ? 'is-active' : ''}">${s.name}</button>`).join('')}
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">正文字号<small>聊天消息区文字大小</small></div>
                    <div class="stx-range-wrap">
                        <input type="range" data-range="readSize" min="${READ_SIZE.min}" max="${READ_SIZE.max}" step="${READ_SIZE.step}" value="${a.readSize}">
                        <span class="stx-range-val">${a.readSize}px</span>
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">正文字重<small class="stx-weight-preview">微风吹过，树影轻轻摇曳。</small></div>
                    <div class="stx-seg-inline" data-bind="readWeight" role="group" aria-label="正文字重">
                        ${READ_WEIGHTS.map(w => `<button type="button" data-val="${w.id}" title="${w.name} ${w.id}" aria-pressed="${a.readWeight === w.id}" class="${a.readWeight === w.id ? 'is-active' : ''}">${w.name}</button>`).join('')}
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">行间距<small>正文行高倍数</small></div>
                    <div class="stx-range-wrap">
                        <input type="range" data-range="readLh" data-unit="" data-fixed="2" min="${READ_LH.min}" max="${READ_LH.max}" step="${READ_LH.step}" value="${a.readLh}">
                        <span class="stx-range-val">${a.readLh.toFixed(2)}</span>
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">段间距<small>正文段落之间的空隙大小</small></div>
                    <div class="stx-range-wrap">
                        <input type="range" data-range="readPgap" data-unit="em" data-fixed="1" min="${READ_PGAP.min}" max="${READ_PGAP.max}" step="${READ_PGAP.step}" value="${a.readPgap}">
                        <span class="stx-range-val">${a.readPgap.toFixed(1)}em</span>
                    </div>
                </div>
                ${mobile ? `
                <div class="stx-set-row">
                    <div class="stx-set-lab">页面边距<small>手机端聊天内容左右留白（按本机独立保存）</small></div>
                    <div class="stx-range-wrap">
                        <input type="range" data-range="mobileMargin" min="${MOBILE_MARGIN.min}" max="${MOBILE_MARGIN.max}" step="${MOBILE_MARGIN.step}" value="${a.mobileMargin}">
                        <span class="stx-range-val">${a.mobileMargin}px</span>
                    </div>
                </div>
                ` : `
                <div class="stx-set-row">
                    <div class="stx-set-lab">阅读栏宽<small>聊天内容区最大宽度</small></div>
                    <div class="stx-range-wrap">
                        <input type="range" data-range="readWidth" min="${READ_WIDTH.min}" max="${READ_WIDTH.max}" step="${READ_WIDTH.step}" value="${a.readWidth}">
                        <span class="stx-range-val">${a.readWidth}px</span>
                    </div>
                </div>
                `}
                <div class="stx-set-row">
                    <div class="stx-set-lab">段首缩进<small>正文段落首行自动空两格（不影响列表、代码块与状态栏）</small></div>
                    <input type="checkbox" data-check="indent" ${a.indent ? 'checked' : ''}>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">头像大小<small>标准小头像、原比例大头像，或顶部背景淡出</small></div>
                    <div class="stx-seg-inline" data-bind="avatarSize">
                        ${AVATAR_SIZES.map(m => `<button type="button" data-val="${m.id}" class="${a.avatarSize === m.id ? 'is-active' : ''}">${m.name}</button>`).join('')}
                    </div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">消息元信息与操作<small>${mobile ? '楼层号、生成耗时与 Token 统计的显示范围' : '楼层、Token 统计与操作按钮的显示方式'}</small></div>
                    <div class="stx-seg-inline" data-bind="meta">
                        ${META_MODES.map(m => {
                            const lbl = mobile ? (m.id === 'hover' ? '仅最新条' : m.id === 'always' ? '全部显示' : m.name) : m.name;
                            return `<button type="button" data-val="${m.id}" class="${a.meta === m.id ? 'is-active' : ''}">${lbl}</button>`;
                        }).join('')}
                    </div>
                </div>
            </div>
        </div>

        <div class="stx-set-section">
            <div class="stx-set-section-title">界面切换</div>
            <div class="stx-card-group">
                <div class="stx-set-row">
                    <div class="stx-set-lab">恢复原生界面<small>关闭后可在「扩展管理 → SlateTavern UI」重新启用</small></div>
                    <button type="button" class="stx-btn" data-act="disable-shell">切换回原生界面</button>
                </div>
            </div>
        </div>
    `;

    // Visual 4-Theme Preset Cards
    body.querySelectorAll('.stx-theme-card').forEach(card => {
        card.addEventListener('click', () => {
            setAppearance('palette', card.dataset.presetPalette);
            setAppearance('scheme', card.dataset.presetScheme);
            getShellApi()?.refreshFooter?.();
            renderLookPage(body);
        });
    });

    body.querySelectorAll('[data-bind]').forEach(group => {
        const key = group.dataset.bind;
        group.addEventListener('click', e => {
            const btn = e.target.closest('[data-val]');
            if (!btn) return;
            setAppearance(key, btn.dataset.val);
            getShellApi()?.refreshFooter?.();
            if (key === 'palette' || key === 'scheme') renderLookPage(body);
            else {
                for (const b of group.querySelectorAll('[data-val], [data-accent-custom]')) {
                    b.classList.toggle('is-active', b === btn);
                    if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', String(b === btn));
                }
                if (key === 'accent') {
                    const customBtn = group.querySelector('[data-accent-custom]');
                    if (customBtn) {
                        customBtn.style.background = '';
                        customBtn.title = '自定义强调色';
                    }
                }
            }
        });
    });

    const isoCb = body.querySelector('[data-check="isolateThemeCss"]');
    isoCb?.addEventListener('change', () => {
        setAppearance('isolateThemeCss', isoCb.checked);
        setIsolateThemeCss(isoCb.checked);
    });
    const indentCb = body.querySelector('[data-check="indent"]');
    indentCb?.addEventListener('change', () => setAppearance('indent', indentCb.checked));

    const customAccentBtn = body.querySelector('[data-accent-custom]');
    customAccentBtn?.addEventListener('click', async e => {
        e.stopPropagation();
        const cur = appearance();
        const swatchGroup = customAccentBtn.closest('.stx-swatches');
        const { openColorPicker } = await loadMod('color-picker');
        openColorPicker(customAccentBtn, {
            title: '自定义强调色',
            value: cur.accent === 'custom' ? cur.accentCustom : '',
            fallback: accentFallback,
            presets: ['#5e6ad2', '#d97757', '#3b82f6', '#10b981', '#e5a00d', '#e5484d', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#8a8f98'],
            allowReset: true,
            onChange: hex => {
                setCustomAccent(hex);
                customAccentBtn.style.background = hex;
                customAccentBtn.title = `自定义强调色 (${hex})`;
                for (const b of swatchGroup?.querySelectorAll('[data-val], [data-accent-custom]') || []) {
                    b.classList.toggle('is-active', b === customAccentBtn);
                }
            },
            onReset: () => {
                setAppearance('accent', 'auto');
                customAccentBtn.style.background = '';
                customAccentBtn.title = '自定义强调色';
                for (const b of swatchGroup?.querySelectorAll('[data-val], [data-accent-custom]') || []) {
                    b.classList.toggle('is-active', b.dataset.val === 'auto');
                }
            },
        });
    });

    const resetAllColorsBtn = body.querySelector('[data-color-reset-all]');
    const syncColorRows = () => {
        const cur = appearance();
        let anyCustom = false;
        for (const f of COLOR_FIELDS) {
            const val = cur[f.key] || '';
            if (val) anyCustom = true;
            const row = body.querySelector(`[data-color-row="${f.key}"]`);
            if (!row) continue;
            const preview = val || readCssHex(f.varName, f.fallback);
            const pill = row.querySelector('[data-color-open]');
            const dot = row.querySelector('.stx-color-dot');
            const lbl = row.querySelector('.stx-color-label');
            const rst = row.querySelector('[data-color-reset]');
            if (pill) pill.classList.toggle('is-custom', !!val);
            if (dot) dot.style.background = preview;
            if (lbl) lbl.textContent = val || '默认';
            if (rst) rst.hidden = !val;
        }
        if (resetAllColorsBtn) resetAllColorsBtn.hidden = !anyCustom;
    };
    body.querySelectorAll('[data-color-open]').forEach(btn => {
        const key = btn.dataset.colorOpen;
        const field = COLOR_FIELDS.find(f => f.key === key);
        if (!field) return;
        btn.addEventListener('click', async () => {
            const cur = appearance();
            const { openColorPicker } = await loadMod('color-picker');
            openColorPicker(btn, {
                title: field.label,
                value: cur[key] || '',
                fallback: readCssHex(field.varName, field.fallback),
                allowReset: true,
                onChange: hex => {
                    setAppearance(key, hex);
                    syncColorRows();
                },
                onReset: () => {
                    setAppearance(key, '');
                    syncColorRows();
                },
            });
        });
    });
    body.querySelectorAll('[data-color-reset]').forEach(btn => {
        btn.addEventListener('click', () => {
            setAppearance(btn.dataset.colorReset, '');
            syncColorRows();
        });
    });
    resetAllColorsBtn?.addEventListener('click', () => {
        for (const f of COLOR_FIELDS) setAppearance(f.key, '');
        syncColorRows();
    });

    body.querySelectorAll('[data-select]').forEach(sel => {
        const key = sel.dataset.select;
        const slot = sel.dataset.fontSlot;
        sel.addEventListener('change', () => {
            setAppearance(key, sel.value);
            const box = sel.parentElement.querySelector('.stx-font-custom-box');
            if (box) box.style.display = sel.value === 'custom' ? 'flex' : 'none';
            if (slot && sel.value === 'custom' && isPhone() && !getCustomFontMetaLocal(slot)) {
                box?.querySelector(`[data-font-file="${slot}"]`)?.click();
            }
        });
    });

    body.querySelectorAll('[data-font-pick]').forEach(btn => {
        const slot = btn.dataset.fontPick;
        btn.addEventListener('click', () => {
            body.querySelector(`[data-font-file="${slot}"]`)?.click();
        });
    });

    body.querySelectorAll('[data-font-file]').forEach(inp => {
        const slot = inp.dataset.fontFile;
        inp.addEventListener('change', async () => {
            const file = inp.files?.[0];
            inp.value = '';
            if (!file) return;
            const pickBtn = body.querySelector(`[data-font-pick="${slot}"]`);
            if (pickBtn) pickBtn.disabled = true;
            try {
                const { importCustomFont } = await loadMod('fonts');
                const meta = await importCustomFont(slot, file);
                applyAppearance();
                toast('success', `已应用字体：${meta.name}`);
                renderLookPage(body);
            } catch (err) {
                console.warn('[SlateTavern] custom font import failed', err);
                toast('error', '无法加载该字体，请选择有效的 .ttf / .otf / .woff2 文件');
                if (pickBtn) pickBtn.disabled = false;
            }
        });
    });

    body.querySelectorAll('[data-font-clear]').forEach(btn => {
        const slot = btn.dataset.fontClear;
        btn.addEventListener('click', async () => {
            const { clearCustomFont } = await loadMod('fonts');
            await clearCustomFont(slot);
            applyAppearance();
            toast('info', '已清除自定义字体文件');
            renderLookPage(body);
        });
    });

    body.querySelectorAll('[data-text]').forEach(inp => {
        const key = inp.dataset.text;
        inp.addEventListener('input', () => setAppearance(key, inp.value));
    });

    const scaleRange = body.querySelector('[data-scale-range]');
    const scalePresets = body.querySelector('[data-scale-preset]');
    const syncScaleUi = val => {
        if (scaleRange) {
            scaleRange.value = String(val);
            scaleRange.parentElement.querySelector('.stx-range-val').textContent = `${val}%`;
        }
        if (scalePresets) {
            for (const b of scalePresets.querySelectorAll('[data-val]')) {
                b.classList.toggle('is-active', Number(b.dataset.val) === val);
            }
        }
    };
    scalePresets?.addEventListener('click', e => {
        const btn = e.target.closest('[data-val]');
        if (!btn) return;
        const v = setUiScale(Number(btn.dataset.val));
        syncScaleUi(v);
    });
    if (scaleRange) {
        const valEl = scaleRange.parentElement.querySelector('.stx-range-val');
        scaleRange.addEventListener('input', () => {
            valEl.textContent = `${Number(scaleRange.value)}%`;
        });
        scaleRange.addEventListener('change', () => {
            const v = setUiScale(Number(scaleRange.value));
            syncScaleUi(v);
        });
    }

    body.querySelectorAll('[data-range]').forEach(input => {
        const key = input.dataset.range;
        const unit = input.dataset.unit ?? 'px';
        const fixed = input.dataset.fixed ? Number(input.dataset.fixed) : null;
        const valEl = input.parentElement.querySelector('.stx-range-val');
        input.addEventListener('input', () => {
            const v = Number(input.value);
            valEl.textContent = `${fixed !== null ? v.toFixed(fixed) : v}${unit}`;
            setAppearance(key, v);
        });
    });

    const navInput = body.querySelector('[data-nav-width]');
    if (navInput) {
        const valEl = navInput.parentElement.querySelector('.stx-range-val');
        navInput.addEventListener('input', () => {
            const w = setNavWidth(Number(navInput.value));
            valEl.textContent = `${w}px`;
        });
    }

    body.querySelector('[data-act="disable-shell"]')?.addEventListener('click', () => {
        setEnabled(false);
        getShellApi()?.disable?.();
    });
}

function renderAboutPage(body, autoCheck = true) {
    const u = getLoaded('updater')?.getUpdateState?.() || { status: 'idle', hasUpdate: false };
    let statusText = `当前版本 v${SHELL_VERSION}`;
    let statusCls = 'stx-about-status';
    if (u.status === 'checking') {
        statusText = `当前 v${SHELL_VERSION} · 正在检查更新…`;
    } else if (u.status === 'updating') {
        statusText = `正在拉取最新代码，请稍候…`;
    } else if (u.status === 'updated') {
        statusText = '更新完成，刷新页面即可生效';
        statusCls += ' is-update';
    } else if (u.hasUpdate) {
        statusText = u.remoteVersion
            ? `当前 v${SHELL_VERSION} → 发现新版本 v${u.remoteVersion}`
            : `当前 v${SHELL_VERSION} · 发现新版本，点击即可更新`;
        statusCls += ' is-update';
    } else if (u.status === 'up-to-date') {
        statusText = `当前 v${SHELL_VERSION}${u.commitHash ? ` (${u.commitHash})` : ''} · 已是最新版本`;
    } else if (u.status === 'error') {
        statusText = u.error || '检查更新失败，请检查网络连接';
        statusCls += ' is-error';
    }

    const actionsHtml = u.status === 'updated'
        ? `<button type="button" class="stx-btn stx-btn-primary" data-act="reload-now">立即刷新</button>`
        : u.hasUpdate
            ? `<button type="button" class="stx-btn stx-btn-primary" data-act="do-update" ${u.status === 'updating' ? 'disabled' : ''}>${u.status === 'updating' ? '更新中…' : '立即更新'}</button>`
              + `<button type="button" class="stx-btn" data-act="check-update" ${u.status === 'updating' ? 'disabled' : ''}>重新检查</button>`
            : `<button type="button" class="stx-btn" data-act="check-update" ${u.status === 'checking' ? 'disabled' : ''}>${u.status === 'checking' ? '检查中…' : '检查更新'}</button>`;

    body.innerHTML = `
        <div class="stx-set-section">
            <div class="stx-set-section-title">SlateTavern UI</div>
            <div class="stx-card-group">
                <div class="stx-set-row">
                    <div class="stx-set-lab">版本与更新<small class="${statusCls}" data-about-status></small></div>
                    <div class="stx-about-actions">${actionsHtml}</div>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">项目仓库<small>反馈问题或查看更新说明</small></div>
                    <a class="stx-btn" href="https://github.com/Halery233/SlateTavern-UI" target="_blank" rel="noopener noreferrer" style="text-decoration:none">GitHub</a>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">快捷键<small>常用键盘操作</small></div>
                    <span style="font-family:var(--stx-mono);font-size:12px;color:var(--stx-text-2)">Ctrl+\\ 侧栏 · Ctrl+. 检视器</span>
                </div>
                <div class="stx-set-row">
                    <div class="stx-set-lab">安全模式<small>在地址栏附加 ?classic 可临时以原生界面启动</small></div>
                    <code style="font-family:var(--stx-mono);font-size:12px;color:var(--stx-accent)">?classic</code>
                </div>
            </div>
        </div>
    `;

    const statusEl = body.querySelector('[data-about-status]');
    if (statusEl) statusEl.textContent = statusText;

    body.querySelector('[data-act="check-update"]')?.addEventListener('click', async () => {
        const upd = await loadMod('updater');
        subscribeUpdaterIfLoaded(upd);
        const res = await upd.checkForUpdate(SHELL_VERSION, { force: true, silent: false });
        if (res.hasUpdate) {
            toast('info', res.remoteVersion ? `发现新版本 v${res.remoteVersion}` : '发现新版本，点击「立即更新」即可升级');
        } else if (res.status === 'up-to-date') {
            toast('success', '当前已是最新版本');
        } else if (res.error) {
            toast('error', res.error);
        }
    });

    body.querySelector('[data-act="do-update"]')?.addEventListener('click', async () => {
        const upd = await loadMod('updater');
        subscribeUpdaterIfLoaded(upd);
        const res = await upd.performUpdate();
        if (res.ok) {
            toast('success', 'SlateTavern UI 已更新，正在刷新页面…');
            setTimeout(() => location.reload(), 900);
        } else {
            toast('error', res.error || '更新失败，请前往「扩展管理」手动更新');
        }
    });

    body.querySelector('[data-act="reload-now"]')?.addEventListener('click', () => {
        location.reload();
    });

    if (autoCheck && u.status === 'idle') {
        loadMod('updater').then(upd => {
            subscribeUpdaterIfLoaded(upd);
            upd.checkForUpdate(SHELL_VERSION, { silent: false });
        }).catch(() => {});
    }
}
