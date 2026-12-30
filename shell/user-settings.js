// SlateTavern UI · Modern User Settings Organizer (#user-settings-block).
// Non-destructive wrapper: keeps 100% of ST's native inputs, IDs, jQuery listeners &
// third-party injected blocks in-place. Adds:
// - Sticky search bar (instant keyword filter across all checkboxes, selects, sliders & drawers)
// - Clean category tabs: 聊天与消息 / 角色与杂项 / 原版主题 / 全部
// - Subtle notice banner in 原版主题 with one-click jump to SlateTavern 外观与布局
// - Clean 100% reversible unmount().

import { icon } from './icons.js';
import { h, guard, openSettings } from './util.js';

let mounted = false;
let rootEl = null;
let toolbarEl = null;
let themeBannerEl = null;
let emptyStateEl = null;
let langRowOrig = null;
let activeTab = 'chat'; // 'chat' | 'misc' | 'theme' | 'all'
let searchQuery = '';
let cleanups = [];

const TABS = [
    { id: 'chat',  label: '聊天与消息' },
    { id: 'misc',  label: '角色与杂项' },
    { id: 'theme', label: '原版主题' },
    { id: 'all',   label: '全部' },
];

const COL_MAP = {
    chat:  '#power-user-options-block',
    misc:  '#UI-Customization',
    theme: '#UI-Theme-Block',
};

function getColumns(root) {
    const content = root.querySelector('#user-settings-block-content');
    if (!content) return { content: null, chat: null, misc: null, theme: null, extras: [] };
    const chat = content.querySelector('#power-user-options-block');
    const misc = content.querySelector('#UI-Customization');
    const theme = content.querySelector('#UI-Theme-Block');
    const known = new Set([chat, misc, theme].filter(Boolean));
    const extras = [...content.children].filter(el => !known.has(el) && !el.classList.contains('stx-us-x'));
    return { content, chat, misc, theme, extras };
}

function applyTabVisibility() {
    if (!rootEl) return;
    const { chat, misc, theme, extras } = getColumns(rootEl);
    const searching = searchQuery.length > 0;
    const showAll = searching || activeTab === 'all';

    if (chat)  chat.dataset.stxUsHidden  = (showAll || activeTab === 'chat')  ? '0' : '1';
    if (misc)  misc.dataset.stxUsHidden  = (showAll || activeTab === 'misc')  ? '0' : '1';
    if (theme) theme.dataset.stxUsHidden = (showAll || activeTab === 'theme') ? '0' : '1';
    // Keep any third-party injected columns visible in 'misc' & 'all' (and during search)
    for (const ex of extras) {
        ex.dataset.stxUsHidden = (showAll || activeTab === 'misc') ? '0' : '1';
    }

    rootEl.dataset.stxUsTab = searching ? 'search' : activeTab;

    if (toolbarEl) {
        for (const btn of toolbarEl.querySelectorAll('[data-us-tab]')) {
            const on = !searching && btn.dataset.usTab === activeTab;
            btn.classList.toggle('is-active', on);
            btn.setAttribute('aria-selected', String(on));
        }
    }
}

function clearFilterMarks(root) {
    root.querySelectorAll('[data-stx-us-match]').forEach(el => {
        delete el.dataset.stxUsMatch;
    });
    root.querySelectorAll('[data-stx-us-drawer-match]').forEach(el => {
        delete el.dataset.stxUsDrawerMatch;
    });
    if (emptyStateEl) emptyStateEl.hidden = true;
}

function getFilterableItems(col) {
    const items = [];
    const walk = container => {
        for (const ch of container.children) {
            if (ch.classList.contains('stx-us-x') || ch.tagName === 'HR' || ch.tagName === 'SCRIPT' || ch.tagName === 'STYLE') {
                continue;
            }
            if (ch.classList.contains('inline-drawer')) {
                items.push(ch);
                continue;
            }
            if (ch.id === 'power-user-option-checkboxes'
                || ch.getAttribute('name') === 'ChatMessageHandlingToggles'
                || ch.getAttribute('name') === 'STscriptToggles'
                || ch.getAttribute('name') === 'themeElements'
                || ch.getAttribute('name') === 'AvatarAndChatDisplay'
                || ch.getAttribute('name') === 'FontBlurChatWidthBlock') {
                walk(ch);
                continue;
            }
            if (ch.tagName === 'H4' || ch.tagName === 'H3') continue;
            items.push(ch);
        }
    };
    walk(col);
    return items;
}

function applySearchFilter(raw) {
    if (!rootEl) return;
    searchQuery = String(raw || '').trim().toLowerCase();
    clearFilterMarks(rootEl);
    applyTabVisibility();

    if (!searchQuery) return;

    const { chat, misc, theme, extras } = getColumns(rootEl);
    const cols = [chat, misc, theme, ...extras].filter(Boolean);
    let totalMatches = 0;

    for (const col of cols) {
        const items = getFilterableItems(col);
        let colMatches = 0;
        for (const item of items) {
            const text = [
                item.textContent || '',
                item.getAttribute('title') || '',
                ...[...item.querySelectorAll('[title], [placeholder]')].map(n => `${n.getAttribute('title') || ''} ${n.getAttribute('placeholder') || ''}`),
            ].join(' ').toLowerCase();

            const hit = text.includes(searchQuery);
            item.dataset.stxUsMatch = hit ? '1' : '0';
            if (hit) {
                colMatches++;
                totalMatches++;
                if (item.classList.contains('inline-drawer')) {
                    item.dataset.stxUsDrawerMatch = '1';
                }
            }
        }
        col.dataset.stxUsHidden = colMatches > 0 ? '0' : '1';
    }

    if (emptyStateEl) {
        emptyStateEl.hidden = totalMatches > 0;
    }
}

export function mount() {
    if (mounted) return true;
    const root = document.getElementById('user-settings-block');
    const content = root?.querySelector('#user-settings-block-content');
    if (!root || !content) return false;

    mounted = true;
    rootEl = root;
    root.dataset.stxUsMounted = '1';

    // 1. Compact single-row toolbar (tabs left + search right)
    const tb = guard(h('div', 'stx-us-x stx-us-toolbar'));
    tb.innerHTML = `
        <div class="stx-us-tabs" role="tablist" aria-label="通用设置分类">
            ${TABS.map(t => `<button type="button" role="tab" class="stx-us-tab" data-us-tab="${t.id}" aria-selected="false">${t.label}</button>`).join('')}
        </div>
        <div class="stx-us-search-wrap">
            ${icon('search', 14, 'stx-us-search-ic')}
            <input type="search" class="stx-us-search" placeholder="搜索设置…" autocomplete="off" spellcheck="false">
            <button type="button" class="stx-us-search-clear" title="清空搜索" hidden>${icon('x', 13)}</button>
        </div>
    `;
    toolbarEl = tb;

    const searchInput = tb.querySelector('.stx-us-search');
    const clearBtn = tb.querySelector('.stx-us-search-clear');

    const onSearch = () => {
        const val = searchInput.value;
        clearBtn.hidden = !val;
        applySearchFilter(val);
    };
    const onClear = () => {
        searchInput.value = '';
        clearBtn.hidden = true;
        applySearchFilter('');
        searchInput.focus();
    };
    const onTabClick = e => {
        const btn = e.target.closest('[data-us-tab]');
        if (!btn) return;
        activeTab = btn.dataset.usTab;
        if (searchInput.value) {
            searchInput.value = '';
            clearBtn.hidden = true;
            searchQuery = '';
            clearFilterMarks(root);
        }
        applyTabVisibility();
        root.scrollTo({ top: 0, behavior: 'auto' });
    };

    searchInput.addEventListener('input', onSearch);
    clearBtn.addEventListener('click', onClear);
    tb.querySelector('.stx-us-tabs').addEventListener('click', onTabClick);
    cleanups.push(
        () => searchInput.removeEventListener('input', onSearch),
        () => clearBtn.removeEventListener('click', onClear),
    );

    // Insert toolbar at the very top of #user-settings-block's main column so it is ALWAYS row 1
    const mainCol = content.parentElement;
    mainCol.prepend(tb);

    // Move low-frequency Language/Version row cleanly below #user-settings-block-content (restored on unmount)
    const langRow = root.querySelector('[name="userSettingsRowOne"]');
    if (langRow && langRow.parentElement) {
        langRowOrig = { el: langRow, parent: langRow.parentElement, next: langRow.nextSibling };
        content.after(langRow);
    }

    // 2. Subtle banner inside #UI-Theme-Block pointing to SlateTavern's Appearance page
    const themeCol = content.querySelector('#UI-Theme-Block');
    if (themeCol) {
        const banner = guard(h('div', 'stx-us-x stx-us-theme-banner'));
        banner.innerHTML = `
            <div class="stx-us-banner-text">
                <strong>SlateTavern UI 已接管大部分外观样式</strong>
                <span>配色、字体、缩放与聊天文字颜色建议在「外观与布局」中调节；下方仍保留酒馆原版主题与界面开关。</span>
            </div>
            <button type="button" class="stx-btn stx-us-banner-btn" data-us-goto-look>前往外观与布局</button>
        `;
        const goBtn = banner.querySelector('[data-us-goto-look]');
        const onGoLook = () => openSettings('look');
        goBtn.addEventListener('click', onGoLook);
        cleanups.push(() => goBtn.removeEventListener('click', onGoLook));
        themeCol.prepend(banner);
        themeBannerEl = banner;
    }

    // 3. Empty search state
    const empty = guard(h('div', 'stx-us-x stx-us-empty'));
    empty.hidden = true;
    empty.innerHTML = `${icon('search', 20)}<span>没有找到匹配的通用设置项</span>`;
    content.after(empty);
    emptyStateEl = empty;

    // 4. Tag layout containers with static classes once (replaces expensive :has() selectors!)
    tagStaticLayoutClasses(root, content);

    applyTabVisibility();
    return true;
}

const US_STATIC_CLASSES = ['stx-us-hide', 'stx-us-toggle-grid', 'stx-us-toggle-unwrap', 'stx-us-select-row', 'stx-us-range-row', 'stx-us-action-row'];

function tagStaticLayoutClasses(root, content) {
    // Hide redundant TauriTavern button row & adjacent legacy search inputs
    const ttBtn = root.querySelector('#tauritavern_settings_button');
    if (ttBtn?.parentElement) {
        const p = ttBtn.parentElement;
        for (const ch of p.children) {
            if (ch.matches('textarea, input[type="search"], input[type="text"], .text_pole')) {
                ch.classList.add('stx-us-hide');
            }
        }
        if (p !== content && p.getAttribute('name') !== 'userSettingsRowOne') {
            const hasOther = [...p.children].some(ch => ch !== ttBtn && !ch.matches('textarea, input, .text_pole'));
            if (!hasOther) p.classList.add('stx-us-hide');
        }
    }
    const row2 = root.querySelector('[name="UserSettingsRowTwo"]');
    if (row2) {
        const acct = row2.querySelector('#account_controls');
        const hasOtherAcct = acct && [...acct.children].some(ch => ch.id !== 'tauritavern_settings_button');
        if (!hasOtherAcct) row2.classList.add('stx-us-hide');
    }

    // Tag 2-column toggle grids & inline pair unwrappers
    const knownGrids = new Set(content.querySelectorAll('[name="ChatMessageHandlingToggles"], [name="STscriptToggles"], #UI-Customization, [name="themeElements"]'));
    for (const el of content.querySelectorAll('div, section')) {
        if (el === content || el.classList.contains('inline-drawer-content')) continue;
        const kids = [...el.children];
        let hasAdjCheckbox = false;
        for (let i = 0; i < kids.length - 1; i++) {
            if (kids[i].classList.contains('checkbox_label') && kids[i + 1].classList.contains('checkbox_label')) {
                hasAdjCheckbox = true;
                break;
            }
        }
        if (hasAdjCheckbox) {
            if (el.classList.contains('flex-container') && knownGrids.has(el.parentElement)
                && kids.every(ch => ch.classList.contains('checkbox_label'))) {
                el.classList.add('stx-us-toggle-unwrap');
            } else {
                el.classList.add('stx-us-toggle-grid');
            }
        }
        if (el.classList.contains('flex-container')) {
            if (kids.some(ch => ch.tagName === 'SELECT')) el.classList.add('stx-us-select-row');
            if (kids.some(ch => ch.tagName === 'INPUT' && ch.type === 'range')) el.classList.add('stx-us-range-row');
        }
    }
    const reloadBtn = content.querySelector('#reload_chat');
    if (reloadBtn?.parentElement?.classList.contains('flex-container')) {
        reloadBtn.parentElement.classList.add('stx-us-action-row');
    }
}

export function ensureMounted() {
    return mounted || mount();
}

export function unmount() {
    if (!mounted) return;
    mounted = false;
    for (const fn of cleanups) {
        try { fn(); } catch { /* ignore */ }
    }
    cleanups = [];
    if (rootEl) {
        clearFilterMarks(rootEl);
        for (const cls of US_STATIC_CLASSES) {
            rootEl.querySelectorAll(`.${cls}`).forEach(el => el.classList.remove(cls));
        }
        const { chat, misc, theme, extras } = getColumns(rootEl);
        for (const el of [chat, misc, theme, ...extras].filter(Boolean)) {
            delete el.dataset.stxUsHidden;
        }
        delete rootEl.dataset.stxUsMounted;
        delete rootEl.dataset.stxUsTab;
    }
    if (langRowOrig) {
        const { el, parent, next } = langRowOrig;
        if (parent?.isConnected) {
            if (next && next.parentNode === parent) parent.insertBefore(el, next);
            else parent.prepend(el);
        }
        langRowOrig = null;
    }
    toolbarEl?.remove();
    themeBannerEl?.remove();
    emptyStateEl?.remove();
    toolbarEl = null;
    themeBannerEl = null;
    emptyStateEl = null;
    rootEl = null;
    searchQuery = '';
}
