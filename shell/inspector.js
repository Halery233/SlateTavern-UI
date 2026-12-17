// SlateTavern UI · Right Inspector Rail (wraps #right-nav-panel without moving ST fields).
// Supports: Character Edit, Character Create, Group Chat Edit, and "本次对话" Summary tab.

import { icon } from './icons.js';
import { local } from './store.js';
import {
    ctx, h, guard, clickSt, INSP_ID, setInspector, openSettings,
    registerInspector, fmtNum,
} from './util.js';

let panel = null;
let head = null;
let emptyEl = null;
let chatTab = null;
let tab = 'main'; // 'main' | 'chat'

export function mount() {
    panel = document.getElementById(INSP_ID);
    if (!panel) return;
    tab = local.get('inspTab', 'main') === 'chat' ? 'chat' : 'main';

    head = guard(h('div'));
    head.id = 'stx-insp-head';
    head.innerHTML = `
        <div class="stx-insp-seg" role="tablist">
            <button type="button" role="tab" data-tab="main">角色 / 群组</button>
            <button type="button" role="tab" data-tab="chat">本次对话</button>
        </div>
        <button type="button" class="stx-ib" data-act="close" title="关闭检视器">${icon('x', 16)}</button>
    `;

    head.addEventListener('click', e => {
        const t = e.target.closest('[data-tab]');
        if (t) { setTab(t.dataset.tab); return; }
        if (e.target.closest('[data-act="close"]')) setInspector(false);
    });

    emptyEl = h('div');
    emptyEl.id = 'stx-insp-empty';
    emptyEl.innerHTML = `
        ${icon('panel-right', 28)}
        <div style="font-size:14px;font-weight:600;color:var(--stx-text-1)">未打开角色或群组</div>
        <div style="font-size:12.5px">在左侧选择一个对话或角色卡后，这里会显示完整资料与编辑项。</div>
    `;

    chatTab = guard(h('div'));
    chatTab.id = 'stx-insp-chat';

    panel.prepend(head);
    panel.append(emptyEl, chatTab);

    registerInspector({ sync, setTab });
    setTab(tab, true);
    sync();
}

export function unmount() {
    registerInspector(null);
    head?.remove();
    emptyEl?.remove();
    chatTab?.remove();
    if (panel) {
        delete panel.dataset.stxTab;
        delete panel.dataset.stxEmpty;
    }
    panel = head = emptyEl = chatTab = null;
}

export function setTab(next, silent = false) {
    if (!panel) return;
    tab = next === 'chat' ? 'chat' : 'main';
    panel.dataset.stxTab = tab;
    if (!silent) local.set('inspTab', tab);
    for (const b of head.querySelectorAll('[data-tab]')) {
        b.classList.toggle('is-active', b.dataset.tab === tab);
    }
    if (tab === 'chat') renderChatTab();
}

export function sync() {
    if (!panel) return;
    const c = ctx();
    const createBlock = document.getElementById('rm_ch_create_block');
    const groupBlock = document.getElementById('rm_group_chats_block');
    const isCreateVisible = createBlock && getComputedStyle(createBlock).display !== 'none';
    const isGroupVisible = groupBlock && getComputedStyle(groupBlock).display !== 'none';
    const hasEntity = c.characterId !== undefined || !!c.groupId || isCreateVisible || isGroupVisible;

    panel.dataset.stxEmpty = hasEntity ? '0' : '1';
    if (tab === 'chat') renderChatTab();
}

function renderChatTab() {
    if (!chatTab) return;
    const c = ctx();
    const inChat = c.characterId !== undefined || !!c.groupId;
    const count = Array.isArray(c.chat) ? c.chat.length : 0;
    const world = c.chatMetadata?.world_info || (!c.groupId && c.characters?.[c.characterId]?.data?.extensions?.world) || '未绑定';
    const hasAN = !!String(c.chatMetadata?.note_prompt ?? '').trim();

    chatTab.innerHTML = `
        <div class="stx-insp-card">
            <div class="stx-insp-card-title">对话概览</div>
            <div class="stx-insp-stat-grid">
                <div class="stx-insp-stat"><b>${fmtNum(count)}</b><span>消息总数</span></div>
                <div class="stx-insp-stat"><b>${hasAN ? '已填写' : '空'}</b><span>作者注释</span></div>
            </div>
            <div style="margin-top:10px;font-size:12px;color:var(--stx-text-2)">
                当前世界书：<strong style="color:var(--stx-text-1)"></strong>
            </div>
        </div>
        <div class="stx-insp-card">
            <div class="stx-insp-card-title">快捷操作</div>
            <div class="stx-insp-action-list">
                <button type="button" class="stx-insp-action" data-act="an" ${!inChat ? 'disabled' : ''}>${icon('notebook-pen', 15)}<span>编辑作者注释</span></button>
                <button type="button" class="stx-insp-action" data-act="wi">${icon('book-marked', 15)}<span>打开世界书管理</span></button>
                <button type="button" class="stx-insp-action" data-act="adv" ${!inChat || c.groupId ? 'disabled' : ''}>${icon('sliders', 15)}<span>角色高级定义</span></button>
                <button type="button" class="stx-insp-action" data-act="history" ${!inChat ? 'disabled' : ''}>${icon('history', 15)}<span>切换聊天文件…</span></button>
                <button type="button" class="stx-insp-action" data-act="cfg">${icon('sliders', 15)}<span>CFG 引导缩放</span></button>
                <button type="button" class="stx-insp-action" data-act="ext">${icon('puzzle', 15)}<span>扩展管理与设置</span></button>
            </div>
        </div>
    `;
    chatTab.querySelector('strong').textContent = world;

    chatTab.onclick = e => {
        const b = e.target.closest('[data-act]');
        if (!b || b.disabled) return;
        const act = b.dataset.act;
        if (act === 'an') clickSt('#option_toggle_AN');
        else if (act === 'wi') openSettings('wi');
        else if (act === 'adv') clickSt('#advanced_div');
        else if (act === 'history') clickSt('#option_select_chat');
        else if (act === 'cfg') clickSt('#option_toggle_CFG');
        else if (act === 'ext') openSettings('ext');
    };
}
