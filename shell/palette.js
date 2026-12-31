// SlateTavern UI · Command Palette (Ctrl/⌘ + K).
// Instant keyboard navigation across chats, characters, groups, settings, and actions.

import { icon } from './icons.js';
import {
    ctx, h, guard, openEntry, openCharacter, openGroup, openSettings,
    setInspector, clickSt, registerPalette, hasInAppAssistant,
} from './util.js';
import { getRecent } from './sidebar.js';

let dim = null;
let selectedIdx = 0;
let currentItems = [];

const QUICK_COMMANDS = [
    { group: '设置页面', label: '外观与布局设置', icon: 'palette', run: () => openSettings('look') },
    { group: '设置页面', label: 'API 连接设置', icon: 'plug', run: () => openSettings('api') },
    { group: '设置页面', label: '预设', icon: 'sliders', run: () => openSettings('ai') },
    { group: '设置页面', label: '提示词与格式', icon: 'text-quote', run: () => openSettings('fmt') },
    { group: '设置页面', label: '世界书 (World Info)', icon: 'book-marked', run: () => openSettings('wi') },
    { group: '设置页面', label: '人设管理', icon: 'contact', run: () => openSettings('persona') },
    { group: '设置页面', label: '扩展管理', icon: 'puzzle', run: () => openSettings('ext') },
    { group: '设置页面', label: '通用设置', icon: 'settings', run: () => openSettings('user') },
    { group: '快捷操作', label: '切换右侧检视器', icon: 'panel-right', run: () => setInspector() },
    { group: '快捷操作', label: '打开 / 关闭作者注释', icon: 'notebook-pen', run: () => clickSt('#option_toggle_AN') },
    { group: '快捷操作', label: '新建对话', icon: 'message-square', run: () => clickSt('#option_start_new_chat') },
    { group: '快捷操作', label: '导入角色卡', icon: 'file-input', run: () => clickSt('#character_import_button') },
];

export function isOpen() {
    return !!dim;
}

export function close() {
    dim?.remove();
    dim = null;
    currentItems = [];
    selectedIdx = 0;
}

export function open() {
    if (dim) { close(); return; }
    dim = guard(h('div'));
    dim.id = 'stx-palette-dim';
    dim.innerHTML = `
        <div id="stx-palette" role="dialog" aria-label="命令面板">
            <div class="stx-pal-input-row">
                ${icon('search', 18)}
                <input class="stx-pal-input" type="text" placeholder="搜索对话、角色、群组、设置或命令…" autocomplete="off" spellcheck="false">
                <span class="stx-kbd">Esc</span>
            </div>
            <div class="stx-pal-list"></div>
            <div class="stx-pal-foot">
                <span><span class="stx-kbd">↑↓</span> 选择</span>
                <span><span class="stx-kbd">Enter</span> 打开</span>
                <span><span class="stx-kbd">Esc</span> 关闭</span>
            </div>
        </div>
    `;

    dim.addEventListener('pointerdown', e => {
        if (e.target === dim) close();
    });

    const input = dim.querySelector('input');
    input.addEventListener('input', () => renderResults(input.value));
    input.addEventListener('keydown', e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); move(1); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); return; }
        if (e.key === 'Enter') {
            e.preventDefault();
            const item = currentItems[selectedIdx];
            if (item) { close(); item.run(); }
        }
    });

    document.body.append(dim);
    renderResults('');
    input.focus();
}

function buildItems(query) {
    const q = String(query || '').trim().toLowerCase();
    const match = s => !q || String(s || '').toLowerCase().includes(q);
    const out = [];

    for (const e of getRecent().slice(0, 15)) {
        if (match(e.name) || match(e.text)) {
            out.push({
                group: '最近对话',
                label: e.name,
                sub: e.text?.slice(0, 28) || '对话',
                icon: 'message-square',
                run: () => openEntry(e),
            });
        }
    }

    const c = ctx();
    for (let i = 0; i < (c.characters || []).length; i++) {
        const ch = c.characters[i];
        if (!ch || !match(ch.name)) continue;
        out.push({
            group: '角色',
            label: ch.name,
            sub: '角色卡',
            icon: 'contact',
            run: () => openCharacter(i),
        });
        if (out.length > 40) break;
    }

    for (const g of (c.groups || [])) {
        if (!g || !match(g.name)) continue;
        out.push({
            group: '群组',
            label: g.name,
            sub: `${(g.members || []).length} 人`,
            icon: 'users',
            run: () => openGroup(g.id),
        });
    }

    for (const cmd of QUICK_COMMANDS) {
        const label = cmd.label === '提示词与格式' && hasInAppAssistant()
            ? '应用助手 / 提示词与格式'
            : cmd.label;
        const ic = cmd.label === '提示词与格式' && hasInAppAssistant() ? 'sparkles' : cmd.icon;
        if (match(label) || match(cmd.group)) out.push({ ...cmd, label, icon: ic });
    }

    return out.slice(0, 30);
}

function renderResults(query) {
    if (!dim) return;
    const listEl = dim.querySelector('.stx-pal-list');
    currentItems = buildItems(query);
    selectedIdx = 0;

    if (!currentItems.length) {
        listEl.replaceChildren(h('div', 'stx-empty-note', '没有找到匹配项'));
        return;
    }

    const frag = document.createDocumentFragment();
    let lastGroup = null;
    currentItems.forEach((item, idx) => {
        if (item.group !== lastGroup) {
            lastGroup = item.group;
            frag.append(h('div', 'stx-pal-group', item.group));
        }
        const btn = h('button', 'stx-pal-item');
        btn.type = 'button';
        btn.dataset.idx = String(idx);
        if (idx === 0) btn.classList.add('is-selected');
        btn.innerHTML = `${icon(item.icon || 'chevron-right', 15)}<span class="stx-pal-item-label"></span>${item.sub ? '<span class="stx-pal-item-sub"></span>' : ''}`;
        btn.querySelector('.stx-pal-item-label').textContent = item.label;
        if (item.sub) btn.querySelector('.stx-pal-item-sub').textContent = item.sub;
        btn.addEventListener('click', () => { close(); item.run(); });
        btn.addEventListener('pointerenter', () => setSelected(idx));
        frag.append(btn);
    });
    listEl.replaceChildren(frag);
}

function move(delta) {
    if (!currentItems.length) return;
    setSelected((selectedIdx + delta + currentItems.length) % currentItems.length);
    dim?.querySelector(`.stx-pal-item[data-idx="${selectedIdx}"]`)?.scrollIntoView({ block: 'nearest' });
}

function setSelected(idx) {
    selectedIdx = idx;
    if (!dim) return;
    for (const el of dim.querySelectorAll('.stx-pal-item')) {
        el.classList.toggle('is-selected', Number(el.dataset.idx) === idx);
    }
}

export function mount() {
    registerPalette({ open, close, isOpen });
}

export function unmount() {
    close();
    registerPalette(null);
}
