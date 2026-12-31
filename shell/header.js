// SlateTavern UI v2.0 · Linear Breadcrumb Workspace Header + Welcome View.

import { icon } from './icons.js';
import { openMenu } from './menu.js';
import {
    ctx, h, guard, flag, fmtTime, fmtNum, clickSt, openEntry, openSettings,
    setInspector, getInspector, modCombo, isPhone, getStBookmarks,
    getCurrentChatId, chatDisplayTitle,
} from './util.js';
import { getRecent, isLoaded, byLastMes, avatarEl } from './sidebar.js';

let header = null;
let welcome = null;
let generating = false;
let titleAvatar = null;

export function mount(shell, api) {
    header = guard(h('header'));
    header.id = 'stx-header';
    header.innerHTML = `
        <div class="stx-head-left">
            <button type="button" class="stx-title-btn" data-act="title" aria-haspopup="menu" aria-label="对话菜单">
                <span class="stx-mobile-menu-ic">${icon('menu', 18)}</span>
                <span class="stx-title-av"></span>
                <span class="stx-title-text">
                    <span class="stx-title-name"></span>
                    <span class="stx-title-sub"></span>
                </span>
                ${icon('chevron-down', 13, 'stx-title-chev')}
            </button>
        </div>
        <div class="stx-head-right">
            <button type="button" class="stx-tool" data-act="wi" title="世界书">
                ${icon('book-open', 14)}<span>世界书</span>
            </button>
            <span class="stx-head-sep"></span>
            <button type="button" class="stx-ib" data-act="insp" aria-label="右侧检视器" aria-pressed="false" title="角色 / 本次对话 (${modCombo('.')})">${icon('panel-right', 16)}</button>
            <button type="button" class="stx-ib stx-mobile-char-info" data-act="char-info" aria-label="角色资料" title="角色资料">${icon('contact', 17)}</button>
            <button type="button" class="stx-ib stx-mobile-close-chat" data-act="close-chat" aria-label="关闭对话" title="关闭对话并返回主页">${icon('x', 18)}</button>
        </div>
    `;

    header.addEventListener('click', async e => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'title') openChatMenu(b);
        else if (act === 'wi') openSettings('wi');
        else if (act === 'insp') setInspector();
        else if (act === 'char-info') {
            getInspector()?.setTab?.('main');
            await setInspector(true);
        }
        else if (act === 'close-chat') clickSt('#option_close_chat');
    });

    welcome = guard(h('section'));
    welcome.id = 'stx-welcome';
    welcome.setAttribute('aria-label', '欢迎');
    welcome.innerHTML = `
        <div class="stx-wel-inner">
            <h1 class="stx-wel-title"></h1>
            <p class="stx-wel-sub">从最近对话继续，或开启一个新的故事。</p>
            <div class="stx-wel-grid"></div>
            <div class="stx-wel-actions">
                <button type="button" class="stx-btn stx-btn-primary" data-act="import">${icon('file-input', 15)}<span>导入角色卡</span></button>
                <button type="button" class="stx-btn" data-act="settings">${icon('palette', 15)}<span>外观与主题</span></button>
            </div>
        </div>
    `;

    welcome.addEventListener('click', async e => {
        const card = e.target.closest('[data-idx]');
        if (card) {
            const entry = getRecent()[Number(card.dataset.idx)];
            if (entry) await openEntry(entry);
            return;
        }
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const act = b.dataset.act;
        if (act === 'import') clickSt('#character_import_button');
        else if (act === 'settings') openSettings('look');
    });

    shell.append(header, welcome);
}

export function unmount() {
    header?.remove();
    welcome?.remove();
    header = welcome = null;
    titleAvatar = null;
    generating = false;
}

export function setGenerating(on) {
    generating = !!on;
    flag.set('stx-generating', generating);
    updateTitle();
}

export function syncInspectorButton(open) {
    const btn = header?.querySelector('[data-act="insp"]');
    if (!btn) return;
    btn.classList.toggle('is-active', !!open);
    btn.setAttribute('aria-pressed', String(!!open));
}

export function syncFloating() {}

const stShown = id => {
    const el = document.getElementById(id);
    return !!el && el.style.display !== 'none' && !el.classList.contains('displayNone');
};

function openChatMenu(anchor) {
    const c = ctx();
    const inChat = c.characterId !== undefined || !!c.groupId;
    try { getStBookmarks().showBookmarksButtons?.(); } catch { /* ignore */ }
    const bm = inChat && stShown('option_new_bookmark');
    const back = inChat && stShown('option_back_to_main');
    const conv = inChat && !c.groupId && stShown('option_convert_to_group');

    if (isPhone()) {
        openMenu(anchor, [
            { label: '连接 (API)', icon: 'plug', onSelect: () => openSettings('api') },
            { label: '扩展管理', icon: 'puzzle', onSelect: () => openSettings('ext') },
            { separator: true },
            { label: '切换聊天文件…', icon: 'history', disabled: !inChat, onSelect: () => clickSt('#option_select_chat') },
            { label: '新对话', icon: 'message-square', disabled: !inChat, onSelect: () => clickSt('#option_start_new_chat') },
            bm && { label: '创建检查点', icon: 'flag', onSelect: () => clickSt('#option_new_bookmark') },
            back && { label: '回到主线', icon: 'git-branch', onSelect: () => clickSt('#option_back_to_main') },
            conv && { label: '转为群聊', icon: 'users', onSelect: () => clickSt('#option_convert_to_group') },
            { separator: true },
            { label: '外观', icon: 'palette', onSelect: () => openSettings('look') },
            { label: '设置', icon: 'settings', onSelect: () => openSettings(null) },
            { label: '关闭对话', icon: 'x', onSelect: () => clickSt('#option_close_chat') },
        ], { align: 'start' });
        return;
    }

    openMenu(anchor, [
        { label: '切换聊天文件…', icon: 'history', disabled: !inChat, onSelect: () => clickSt('#option_select_chat') },
        { label: '新对话', icon: 'message-square', disabled: !inChat, onSelect: () => clickSt('#option_start_new_chat') },
        bm && { label: '创建检查点', icon: 'flag', onSelect: () => clickSt('#option_new_bookmark') },
        back && { label: '回到主线', icon: 'git-branch', onSelect: () => clickSt('#option_back_to_main') },
        conv && { label: '转为群聊', icon: 'users', onSelect: () => clickSt('#option_convert_to_group') },
        { separator: true },
        { label: '关闭当前对话', icon: 'x', onSelect: () => clickSt('#option_close_chat') },
    ]);
}

function charWorld(c) {
    if (c.groupId || c.characterId === undefined) return '';
    return c.characters?.[c.characterId]?.data?.extensions?.world || '';
}

export function updateTitle(refreshAvatar = false) {
    if (!header) return;
    const c = ctx();
    const avBox = header.querySelector('.stx-title-av');
    let name = c.name2 || '';
    let avItem = { name, avatar: '' };

    if (c.groupId) {
        const g = (c.groups || []).find(x => String(x.id) === String(c.groupId));
        name = g?.name || name;
        avItem = { group: c.groupId, groupAvatar: g?.avatar_url, members: g?.members, name };
    } else {
        const ch = c.characters?.[c.characterId];
        name = ch?.name || name;
        avItem = { avatar: ch?.avatar, name };
    }
    // Keep the decoded avatar across message and generation events.
    const source = avItem.group ? avItem.groupAvatar || avItem.members?.[0] : avItem.avatar;
    if (refreshAvatar || !titleAvatar || titleAvatar.source !== source || titleAvatar.name !== name
        || titleAvatar.group !== avItem.group || !avBox.firstChild) {
        titleAvatar = { source, name, group: avItem.group };
        avBox.replaceChildren(avatarEl(avItem, 24));
    }
    const chatTitle = chatDisplayTitle(getCurrentChatId(), name);
    const title = header.querySelector('.stx-title-name');
    const nextTitle = chatTitle || name || '未选择对话';
    if (title.textContent !== nextTitle) title.textContent = nextTitle;

    const world = c.chatMetadata?.world_info || charWorld(c);
    const count = Array.isArray(c.chat) ? c.chat.length : 0;
    const subEl = header.querySelector('.stx-title-sub');
    const subParts = [];
    if (chatTitle && name) subParts.push(name);
    subParts.push(`${fmtNum(count)} 条消息`);
    if (world) subParts.push(world);
    const nextSub = generating ? '正在生成回复…' : subParts.join(' · ');
    if (subEl.textContent !== nextSub) subEl.textContent = nextSub;
    subEl.classList.toggle('is-gen', generating);

    header.querySelector('[data-act="wi"]')?.classList.toggle('has-data', !!world);
}

function greeting() {
    const hr = new Date().getHours();
    const part = hr < 5 ? '夜深了' : hr < 11 ? '早上好' : hr < 13 ? '中午好' : hr < 18 ? '下午好' : '晚上好';
    const n = ctx().name1;
    return n ? `${part}，${n}` : part;
}

export function renderWelcome() {
    if (!welcome || !flag.has('stx-welcome')) return;
    welcome.querySelector('.stx-wel-title').textContent = greeting();
    const grid = welcome.querySelector('.stx-wel-grid');
    const all = getRecent();
    const list = all.slice().sort((a, b) => (Number(b.pinned) - Number(a.pinned)) || byLastMes(a, b)).slice(0, 6);

    const frag = document.createDocumentFragment();
    if (!isLoaded()) {
        frag.append(h('div', 'stx-empty-note', '正在加载最近对话…'));
    } else if (!list.length) {
        frag.append(h('div', 'stx-empty-note', '在左侧选择角色卡，或点击下方按钮开始。'));
    } else {
        for (const e of list) {
            const card = h('button', 'stx-wel-card');
            card.type = 'button';
            card.dataset.idx = String(all.indexOf(e));
            const head = h('div', 'stx-wel-card-head');
            head.append(avatarEl(e, 32), h('span', 'stx-row-name', e.displayName || e.name), h('span', 'stx-row-time', fmtTime(e.last_mes)));
            const preview = e.text || `${fmtNum(e.chat_items || 0)} 条消息`;
            card.append(head, h('div', 'stx-wel-card-text', e.chatTitle ? `${e.name} · ${preview}` : preview));
            frag.append(card);
        }
    }
    grid.replaceChildren(frag);
}
