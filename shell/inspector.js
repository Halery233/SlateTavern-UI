// SlateTavern UI · Modern Floating Right Inspector (wraps #right-nav-panel without moving ST fields).
// - Hero portrait card + Character Name + Tags + 4 Quick Actions (收藏 / 新对话 / 世界书 / 更多)
// - Collapsible 角色描述 card & default-collapsed 开场白 card (never floods panel with first message!)
// - Grouped info rows (绑定人设 / 角色世界书 / 创作者注释 / 高级定义) + Token & Date footer
// - Clean 本次对话 tab (overview + floating tool toggles)
// All injected presentation nodes carry `.stx-insp-x` and are cleanly removed on unmount().

import { icon } from './icons.js';
import { openMenu, closeMenu } from './menu.js';
import { confirmDialog } from './dialog.js';
import { loadMod } from './lazy.js';
import { getCharTags, openTagPicker, onTagsChanged } from './tags.js';
import { local } from './store.js';
import {
    ctx, h, guard, flag, toast, clickSt, INSP_ID, setInspector, restoreInspectorPin, openSettings,
    registerInspector, fmtNum, toDate, getCurrentChatId, isFloatingOpen, getStGroups, getStWorldInfo,
    inspectCharacterWorld, deleteCharacterEntry, removeUnusedWorld,
} from './util.js';

let panel = null;
let nodes = [];
let observers = [];
let tab = 'main'; // 'main' | 'chat'
let ui = {};
let resyncKey = '';
let raf = 0;
let countFrame = 0;
let resyncTimer = 0;
let charKey = '';
let notesTimer = 0;
let advCleanup = null;
let ovCleanup = null;
let updateEvents = null;
const updateTimers = new Set();
let unsubTags = null;
let pendingOverrideTs = 0;

const ADV_SECTIONS = [
    { id: 'personality_div',   title: '角色设定摘要', field: 'personality_textarea', kind: 'text',   hasMax: true },
    { id: 'scenario_div',      title: '情景',         field: 'scenario_pole',        kind: 'text',   hasMax: true, fallbackField: 'scenario_textarea' },
    { id: 'depth_prompt_div',  title: '角色备注',     field: 'depth_prompt_prompt',  kind: 'depth',  hasMax: true },
    { id: 'talkativeness_div', title: '发言频率',     field: 'talkativeness_slider', kind: 'slider', hasMax: false },
    { id: 'mes_example_div',   title: '对话示例',     field: 'mes_example_textarea', kind: 'text',   hasMax: true },
];

const $id = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');

function addNode(tag, cls, id) {
    const el = guard(h(tag, `stx-insp-x ${cls}`.trim()));
    if (id) el.id = id;
    if (tag === 'button') el.type = 'button';
    nodes.push(el);
    return el;
}

function cleanCardText(text) {
    return String(text ?? '')
        .replace(/<!--[\s\S]*?(-->|$)/g, '')
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
        .replace(/<br\s*\/?>|<\/(p|div|li|tr|h[1-6])>/gi, '\n')
        .replace(/<[^>]*>/g, '')
        .replace(/^[ \t]*```.*$/gm, '')
        .replace(/^[ \t]*(#{1,6}|>)[ \t]?/gm, '')
        .replace(/[*~`]+/g, '')
        .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
        .trim();
}

export function mount() {
    panel = $id(INSP_ID);
    const form = $id('form_create');
    if (!panel || !form) return;
    tab = local.get('inspTab', 'main') === 'chat' ? 'chat' : 'main';

    // 1. Header capsule tabs + close button
    const head = addNode('div', '', 'stx-insp-head');
    head.innerHTML = `
        <div class="stx-insp-seg" role="tablist" aria-label="右侧面板切换">
            <button type="button" role="tab" data-insp-act="tab" data-tab="main"><span>角色</span></button>
            <button type="button" role="tab" data-insp-act="tab" data-tab="chat"><span>本次对话</span></button>
        </div>
        <button type="button" class="stx-ib" data-insp-act="close" title="关闭右侧栏">${icon('x', 16)}</button>
    `;
    panel.prepend(head);

    // 2. Empty & Pending placeholders + This-Chat tab
    const empty = addNode('div', '', 'stx-insp-empty');
    empty.innerHTML = `
        ${icon('panel-right', 28)}
        <div class="stx-insp-empty-t stx-when-empty">未打开角色或群组</div>
        <div class="stx-insp-empty-s stx-when-empty">选择对话或角色卡后，这里会显示完整资料与快捷操作。</div>
        <div class="stx-insp-empty-t stx-when-pending">正在载入角色资料…</div>
    `;
    const chat = addNode('div', '', 'stx-insp-chat');
    panel.append(empty, chat);

    // 3. Hero Portrait + Overlay Title + Quick 4-Button Action Bar (inside #form_create)
    const hero = addNode('div', 'stx-insp-hero', 'stx-insp-hero');
    hero.innerHTML = `
        <img class="stx-insp-hero-img" alt="" draggable="false">
        <div class="stx-insp-hero-scrim"></div>
        <div class="stx-insp-hero-meta">
            <div class="stx-insp-hero-name"></div>
            <div class="stx-insp-hero-tags"></div>
        </div>
    `;
    const qacts = addNode('div', 'stx-insp-qacts', 'stx-insp-qacts');
    qacts.innerHTML = `
        <button type="button" class="stx-insp-qbtn" data-insp-act="fav" title="收藏角色">${icon('star', 16)}<span>收藏</span></button>
        <button type="button" class="stx-insp-qbtn" data-insp-act="newchat" title="开始新对话">${icon('message-square', 16)}<span>新对话</span></button>
        <button type="button" class="stx-insp-qbtn" data-insp-act="world" title="打开世界书">${icon('book-open', 16)}<span>世界书</span></button>
        <button type="button" class="stx-insp-qbtn" data-insp-act="more" aria-haspopup="menu" title="更多操作">${icon('ellipsis', 16)}<span>更多</span></button>
    `;
    form.prepend(hero, qacts);

    // 4. Collapsible Cards for Character Description & First Message (default collapsed!)
    const makeCard = (wrapId, field, title, extraHtml, defaultCollapsed = false) => {
        const wrap = $id(wrapId);
        if (!wrap) return null;
        const top = addNode('div', 'stx-insp-card-hd');
        top.innerHTML = `
            <button type="button" class="stx-insp-card-toggle" data-insp-act="toggle-card" data-field="${field}" aria-expanded="${!defaultCollapsed}">
                ${icon('chevron-right', 13, 'stx-insp-card-chev')}
                <span class="stx-insp-card-title-txt">${title}</span>
            </button>
            <div class="stx-insp-card-tools">${extraHtml}</div>
        `;
        const sum = addNode('div', 'stx-insp-card-sum');
        sum.dataset.inspAct = 'toggle-card';
        sum.dataset.field = field;
        wrap.prepend(top, sum);
        wrap.dataset.stxCollapsed = defaultCollapsed ? '1' : '0';
        return { wrap, top, sum, defaultCollapsed };
    };

    const desc = makeCard(
        'descriptionWrapper',
        'desc',
        '角色描述',
        `<button type="button" class="stx-insp-link" data-insp-act="edit" data-field="desc">编辑</button>`,
        true, // Collapsed by default
    );
    const first = makeCard(
        'firstMessageWrapper',
        'first',
        '开场白',
        `<button type="button" class="stx-insp-link" data-insp-act="edit" data-field="first">编辑</button>`
        + `<button type="button" class="stx-insp-link stx-insp-alt-btn" data-insp-act="alt"></button>`,
        true, // Collapsed by default!
    );

    // 5. Grouped Info & Secondary Action Rows + Token/Date Footer
    const links = addNode('div', 'stx-insp-rows', 'stx-insp-rows');
    links.innerHTML = [
        ['persona',   'contact',      '绑定人设'],
        ['charworld', 'book-marked',  '角色世界书'],
        ['notes',     'notebook-pen', '创作者注释'],
        ['adv',       'sliders',      '高级定义'],
        ['ext',       'puzzle',       '扩展管理'],
    ].map(([act, ic, label]) => `
        <button type="button" class="stx-insp-row" data-insp-act="${act}">
            ${icon(ic, 15)}
            <span class="stx-insp-row-k">${label}</span>
            <span class="stx-insp-row-v"></span>
            ${icon('chevron-right', 13, 'stx-insp-row-chev')}
        </button>
    `).join('');

    const foot = addNode('div', 'stx-insp-foot', 'stx-insp-foot');
    foot.innerHTML = '<span class="stx-insp-tok"></span><span class="stx-insp-date"></span>';

    const hiddenDivs = $id('hidden-divs');
    if (hiddenDivs && hiddenDivs.parentElement === form) form.insertBefore(links, hiddenDivs);
    else form.append(links);
    links.after(foot);

    ui = { head, empty, chat, hero, qacts, desc, first, links, foot };

    panel.addEventListener('click', onPanelClick);
    hero.addEventListener('wheel', e => {
        const scroller = e.target.closest?.('.stx-insp-hero-tag-scroll');
        if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            scroller.scrollLeft += e.deltaY;
        }
    }, { passive: false });
    unsubTags = onTagsChanged(() => scheduleRender());
    mountAdvPopup();
    mountOverridePopupObserver();

    const mo = new MutationObserver(records => {
        if (records.some(r => r.target === panel) || panel.dataset.stxInsp === 'pending') {
            scheduleRender();
        } else if (panel.dataset.stxInsp === 'char' && flag.has('stx-insp-open')) {
            updateTokens();
            const c = ctx();
            updatePreviews(c.characters?.[c.characterId]);
        }
    });
    mo.observe(panel, { attributes: true, attributeFilter: ['data-menu-type'] });
    for (const id of ['result_info_total_tokens', 'result_info_permanent_tokens']) {
        const el = $id(id);
        if (el) mo.observe(el, { childList: true, characterData: true, subtree: true });
    }
    observers.push(mo);

    registerInspector({ sync, setTab });
    setTab(tab, true);
}

export function unmount() {
    clearTimeout(notesTimer);
    clearTimeout(resyncTimer);
    cancelAnimationFrame(countFrame);
    countFrame = resyncTimer = 0;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    observers.forEach(o => o.disconnect());
    observers = [];
    unsubTags?.();
    unsubTags = null;
    advCleanup?.();
    advCleanup = null;
    updateEvents?.abort();
    updateEvents = null;
    for (const timer of updateTimers) clearTimeout(timer);
    updateTimers.clear();
    ovCleanup?.();
    ovCleanup = null;
    pendingOverrideTs = 0;
    panel?.removeEventListener('click', onPanelClick);
    closeMenu();
    registerInspector(null);
    nodes.forEach(n => n.remove());
    nodes = [];
    for (const id of ['descriptionWrapper', 'firstMessageWrapper']) {
        const w = $id(id);
        if (w) delete w.dataset.stxCollapsed;
    }
    if (panel) {
        for (const k of ['stxTab', 'stxInsp', 'stxEdit', 'stxTagging', 'stxNotes']) delete panel.dataset[k];
        restoreInspectorPin();
    }
    panel = null;
    ui = {};
    charKey = '';
    resyncKey = '';
}

function later(fn, delay) {
    const timer = setTimeout(() => {
        updateTimers.delete(timer);
        fn();
    }, delay);
    updateTimers.add(timer);
}

function scheduleRender() {
    if (!panel || raf || !flag.has('stx-insp-open')) return;
    raf = requestAnimationFrame(() => {
        raf = 0;
        if (flag.has('stx-insp-open')) render();
    });
}

export function setTab(next, silent = false) {
    if (!panel) return;
    tab = next === 'chat' ? 'chat' : 'main';
    panel.dataset.stxTab = tab;
    if (!silent) local.set('inspTab', tab);
    if (flag.has('stx-insp-open')) render();
}

export function sync() {
    if (!panel) return;
    resyncKey = '';
    clearTimeout(resyncTimer);
    if (!flag.has('stx-insp-open')) return;
    render();
}

function computeView(c) {
    const mt = panel?.dataset?.menuType || 'characters';
    if (mt === 'create' || mt === 'group_create') return mt;
    const inChat = c.characterId !== undefined || !!c.groupId;
    if (!inChat) return 'empty';
    if (tab === 'chat') return 'chat';
    const ch = c.characterId !== undefined ? c.characters?.[c.characterId] : null;
    if (mt === 'character_edit' && ch && $id('avatar_url_pole')?.value === ch.avatar) return 'char';
    const openGid = getStGroups().openGroupId;
    if (c.groupId && c.characterId === undefined && mt === 'group_edit' && (!openGid || String(openGid) === String(c.groupId))) return 'group';

    return 'pending';
}

function requestEditorSync(c) {
    const mt = panel.dataset.menuType || 'characters';
    // Ask ST once per state to sync its active editor to the open chat's character/group
    const { characterId, groupId } = c;
    const key = [characterId, groupId, mt].join('|');
    if (resyncKey !== key) {
        resyncKey = key;
        clearTimeout(resyncTimer);
        resyncTimer = setTimeout(() => {
            resyncTimer = 0;
            if (key !== resyncKey || !flag.has('stx-insp-open') || panel?.dataset.stxInsp !== 'pending') return;
            const latest = ctx();
            if (latest.characterId === characterId && latest.groupId === groupId
                && (panel.dataset.menuType || 'characters') === mt && computeView(latest) === 'pending') {
                clickSt('#rm_button_selected_ch');
            }
            scheduleRender();
        }, 0);
    }
}

function render() {
    if (!panel || !ui.head) return;
    const c = ctx();
    const view = computeView(c);
    if (view === 'pending') requestEditorSync(c);
    else {
        clearTimeout(resyncTimer);
        resyncKey = '';
    }
    if (panel.dataset.stxInsp !== view) panel.dataset.stxInsp = view;

    const inChat = c.characterId !== undefined || !!c.groupId;
    const btns = ui.head.querySelectorAll('[data-tab]');
    const title = btns[0]?.querySelector('span');
    const label = c.groupId && c.characterId === undefined ? '群组' : '角色';
    if (title && title.textContent !== label) title.textContent = label;
    for (const b of btns) {
        const active = b.dataset.tab === tab && inChat;
        b.classList.toggle('is-active', active);
        if (b.getAttribute('aria-selected') !== String(active)) b.setAttribute('aria-selected', String(active));
        if (b.disabled === inChat) b.disabled = !inChat;
    }

    if (view === 'char') renderChar(c);
    else if (view === 'chat') renderChatTab(c);
}

function personaForChar(c, avatar) {
    const pu = c.powerUserSettings || {};
    const names = [];
    for (const [id, d] of Object.entries(pu.persona_descriptions || {})) {
        if ((d?.connections || []).some(x => x?.type === 'character' && x?.id === avatar)) {
            names.push(pu.personas?.[id] || id);
        }
    }
    return names.length ? names.join('、') : '未绑定';
}

function renderChar(c) {
    const ch = c.characters?.[c.characterId];
    if (!ch) return;

    // Reset collapsed/edit states when switching to a different character
    if (charKey !== ch.avatar) {
        charKey = ch.avatar;
        ui.tagNames = null;
        clearTimeout(notesTimer);
        delete panel.dataset.stxEdit;
        delete panel.dataset.stxNotes;
        if (ui.desc) setCardCollapsed(ui.desc, true);
        if (ui.first) setCardCollapsed(ui.first, true);
        resetAdvFolds();
    }
    syncAdvPopup();

    // Hero portrait & title
    const img = ui.hero.querySelector('img');
    const src = ch.avatar && ch.avatar !== 'none' ? `/characters/${encodeURIComponent(ch.avatar)}` : 'img/ai4.png';
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    const nameEl = ui.hero.querySelector('.stx-insp-hero-name');
    nameEl.textContent = ch.name || '未命名角色';
    nameEl.title = ch.name || '';

    // Hero overlay tags (single-line horizontal scroll + compact '+' button)
    const cTags = getCharTags(ch.avatar);
    if (ui.tagNames?.length !== cTags.length || cTags.some((t, i) => ui.tagNames[i] !== t.name)) {
        ui.tagNames = cTags.map(t => t.name);
        const heroTagsEl = ui.hero.querySelector('.stx-insp-hero-tags');
        const tFrag = document.createDocumentFragment();
        if (cTags.length) {
            const scroller = h('div', 'stx-insp-hero-tag-scroll');
            for (const t of cTags) {
                const chip = h('button', 'stx-insp-hero-tag', t.name);
                chip.type = 'button';
                chip.dataset.inspAct = 'addtag';
                chip.title = '点击管理标签';
                scroller.append(chip);
            }
            const addBtn = h('button', 'stx-insp-addtag is-compact');
            addBtn.type = 'button';
            addBtn.dataset.inspAct = 'addtag';
            addBtn.title = '管理标签';
            addBtn.setAttribute('aria-label', '管理标签');
            addBtn.innerHTML = icon('plus', 12);
            tFrag.append(scroller, addBtn);
        } else {
            const addBtn = h('button', 'stx-insp-addtag', '+ 标签');
            addBtn.type = 'button';
            addBtn.dataset.inspAct = 'addtag';
            tFrag.append(addBtn);
        }
        heroTagsEl.replaceChildren(tFrag);
    }

    // Favorite state
    const favBtn = $id('favorite_button');
    const isFav = favBtn ? favBtn.classList.contains('fav_on') : (ch.fav === true || ch.fav === 'true');
    ui.qacts.querySelector('[data-insp-act="fav"]')?.classList.toggle('is-fav', isFav);

    // Description & First Message cards
    const editing = panel.dataset.stxEdit || '';
    updatePreviews(ch);
    if (ui.desc) ui.desc.top.querySelector('[data-insp-act="edit"]').textContent = editing === 'desc' ? '完成' : '编辑';
    if (ui.first) {
        ui.first.top.querySelector('[data-insp-act="edit"]').textContent = editing === 'first' ? '完成' : '编辑';
        const alts = Array.isArray(ch.data?.alternate_greetings) ? ch.data.alternate_greetings.length : 0;
        const altBtn = ui.first.top.querySelector('[data-insp-act="alt"]');
        if (altBtn) altBtn.textContent = alts ? `${alts} 个备选` : '添加备选';
    }

    // Secondary rows
    const setRowVal = (act, text) => {
        const el = ui.links.querySelector(`[data-insp-act="${act}"] .stx-insp-row-v`);
        if (el) { el.textContent = text; el.title = text; }
    };
    setRowVal('persona', personaForChar(c, ch.avatar));
    setRowVal('charworld', ch.data?.extensions?.world || '未绑定');
    const notes = String(ch.data?.creator_notes || ch.creatorcomment || '').trim();
    const notesBtn = ui.links.querySelector('[data-insp-act="notes"]');
    if (notesBtn) notesBtn.disabled = !notes;
    if (!notes) delete panel.dataset.stxNotes;
    setRowVal('notes', notes ? (panel.dataset.stxNotes ? '收起' : '查看') : '无');
    setRowVal('adv', '');
    setRowVal('ext', '');

    // Footer: tokens + creation date
    updateTokens();
    const d = toDate($id('create_date_pole')?.value) || toDate(ch.create_date);
    ui.foot.querySelector('.stx-insp-date').textContent = d && !isNaN(d)
        ? `创建于 ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
        : '';
}

function updatePreviews(ch) {
    const update = (card, raw, fallback) => {
        if (!card || card.raw === raw) return;
        card.raw = raw;
        const clean = cleanCardText(raw);
        card.sum.textContent = clean || fallback;
        card.sum.classList.toggle('is-empty', !clean);
    };
    update(ui.desc, $id('description_textarea')?.value ?? ch?.description ?? '', '（没有描述）');
    update(ui.first, $id('firstmessage_textarea')?.value ?? ch?.first_mes ?? '', '（没有开场白）');
}

function updateTokens() {
    const tot = ($id('result_info_total_tokens')?.textContent || '').trim();
    const perm = ($id('result_info_permanent_tokens')?.textContent || '').trim();
    const el = ui.foot.querySelector('.stx-insp-tok');
    const text = /\d/.test(tot)
        ? `永久 ${perm ? fmtNum(perm) : '—'} · 总计 ${fmtNum(tot)} tokens`
        : '';
    if (el.textContent !== text) el.textContent = text;
}

function setCardCollapsed(card, collapsed) {
    if (!card?.wrap) return;
    card.wrap.dataset.stxCollapsed = collapsed ? '1' : '0';
    card.top.querySelector('.stx-insp-card-toggle')?.setAttribute('aria-expanded', String(!collapsed));
}

function buildChatTab() {
    const info = h('div', 'stx-insp-card');
    const actions = h('div', 'stx-insp-rows');
    const values = {};
    for (const [key, label] of [['file', '聊天文件'], ['count', '消息数量'], ['world', '聊天世界书'], ['branch', '当前分支']]) {
        const row = h(key === 'world' ? 'button' : 'div', 'stx-insp-kv');
        const value = h('span', 'stx-insp-kv-v');
        values[key] = value;
        row.append(h('span', 'stx-insp-kv-k', label), value);
        if (key === 'world') {
            row.type = 'button';
            row.dataset.inspAct = 'chatworld';
            row.title = '绑定、更换或取消当前聊天的世界书';
            const chev = h('span', 'stx-insp-kv-chev');
            chev.innerHTML = icon('chevron-right', 13);
            row.append(chev);
        }
        info.append(row);
    }
    for (const [act, ic, label] of [
        ['an', 'notebook-pen', '作者注释'],
        ['wi', 'book-marked', '世界书管理'],
        ['history', 'history', '切换聊天文件…'],
        ['cfg', 'sliders', 'CFG 引导缩放'],
    ]) {
        const btn = h('button', 'stx-insp-row');
        btn.type = 'button';
        btn.dataset.inspAct = act;
        btn.innerHTML = `${icon(ic, 15)}<span class="stx-insp-row-k"></span><span class="stx-insp-row-v"></span>${icon('chevron-right', 13, 'stx-insp-row-chev')}`;
        btn.querySelector('.stx-insp-row-k').textContent = label;
        values[act] = btn.querySelector('.stx-insp-row-v');
        actions.append(btn);
    }
    ui.chat.append(info, actions);
    return values;
}

function updateCount(c) {
    const count = Array.isArray(c.chat) ? c.chat.length : 0;
    const el = ui.chatValues.count;
    const text = `${fmtNum(count)} 条`;
    if (el.textContent !== text) el.textContent = text;
}

export function scheduleChatCount() {
    if (countFrame || tab !== 'chat' || panel?.dataset.stxInsp !== 'chat' || !flag.has('stx-insp-open')) return;
    countFrame = requestAnimationFrame(() => {
        countFrame = 0;
        if (panel?.dataset.stxInsp === 'chat' && flag.has('stx-insp-open')) updateCount(ctx());
    });
}

function renderChatTab(c) {
    const values = ui.chatValues ??= buildChatTab();
    const md = c.chatMetadata || {};
    const world = String(md.world_info || '').trim();
    const note = String(md.note_prompt ?? '').trim();
    const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
    set(values.file, getCurrentChatId() || '—');
    updateCount(c);
    set(values.world, world || '未绑定');
    values.world.classList.toggle('is-muted', !world);
    set(values.branch, md.main_chat ? `检查点 · ${md.main_chat}` : '主线');
    set(values.an, isFloatingOpen('floatingPrompt') ? '已打开' : (note ? '已填写' : '空'));
    set(values.cfg, isFloatingOpen('cfgConfig') ? '已打开' : '');
}

function pickManagement(optId) {
    const sel = $id('char-management-dropdown');
    const opt = $id(optId);
    if (!sel || !opt || opt.disabled) return false;
    opt.selected = true;
    if (window.jQuery) window.jQuery(sel).trigger('change');
    else sel.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
}

function openMoreMenu(anchor) {
    const inGroup = !!ctx().groupId;
    const srcOpt = $id('character_source');
    openMenu(anchor, [
        { label: '导出为 PNG', icon: 'download', onSelect: () => clickSt('#export_format_popup .export_format[data-format="png"]') },
        { label: '导出为 JSON', icon: 'file-text', onSelect: () => clickSt('#export_format_popup .export_format[data-format="json"]') },
        { label: '复制角色', icon: 'copy', onSelect: () => clickSt('#dupe_button') },
        { label: '重命名…', icon: 'pencil', onSelect: () => pickManagement('renameCharButton') },
        { label: '更换头像…', icon: 'image', onSelect: () => clickSt('#add_avatar_button') },
        { label: '替换 / 更新角色卡…', icon: 'refresh', disabled: inGroup, onSelect: () => pickManagement('replace_update') },
        { separator: true },
        { label: '转为群聊', icon: 'users', disabled: inGroup, onSelect: () => clickSt('#option_convert_to_group') },
        {
            label: '角色设置覆盖…',
            icon: 'sliders',
            disabled: inGroup,
            onSelect: () => {
                pendingOverrideTs = Date.now();
                pickManagement('set_chat_character_settings');
                later(scanOverridePopups, 50);
                later(scanOverridePopups, 180);
                later(scanOverridePopups, 400);
            },
        },
        { label: '转为人设', icon: 'contact', onSelect: () => pickManagement('convert_to_persona') },
        { label: '导入卡内世界书', icon: 'file-input', onSelect: () => pickManagement('import_character_info') },
        { label: '打开来源链接', icon: 'globe', disabled: !srcOpt || srcOpt.disabled, onSelect: () => pickManagement('character_source') },
        { separator: true },
        {
            label: '删除角色…',
            icon: 'trash',
            danger: true,
            onSelect: async () => {
                const c = ctx();
                const ch = !c.groupId ? c.characters?.[c.characterId] : null;
                if (!ch?.avatar) { clickSt('#delete_button'); return; }
                const { world, shared } = inspectCharacterWorld(ch);
                const checkboxes = [
                    { id: 'chats', label: '同时删除该角色的所有聊天记录', checked: true },
                ];
                if (world && !shared) {
                    checkboxes.push({
                        id: 'world',
                        label: `同时删除绑定世界书「${world}」（无法核对未打开的聊天）`,
                        checked: false,
                    });
                }
                const res = await confirmDialog({
                    title: '删除角色卡',
                    message: `确定要删除角色「${ch.name || '未命名角色'}」吗？此操作无法撤销。`,
                    confirmText: '删除',
                    danger: true,
                    checkboxes,
                });
                if (!res.confirmed) return;
                const deleteWorld = world && res.checks?.world ? world : '';
                let result;
                try {
                    result = await deleteCharacterEntry(ch.avatar, {
                        deleteChats: !!res.checks?.chats,
                        deleteWorld,
                    });
                } catch (err) {
                    toast('error', `删除失败：${err?.message || err}`);
                    return;
                }
                if (deleteWorld && !result.worldDeleted) toast('warning', '世界书未删除，请检查引用或稍后重试');
                toast('info', result.worldDeleted
                    ? `已删除角色「${ch.name || '未命名角色'}」及绑定的世界书`
                    : `已删除角色「${ch.name || '未命名角色'}」`);
                setInspector(false).catch(() => {});
            },
        },
    ], { align: 'end' });
}

function toggleEdit(field) {
    const ta = $id(field === 'desc' ? 'description_textarea' : 'firstmessage_textarea');
    const card = field === 'desc' ? ui.desc : ui.first;
    if (panel.dataset.stxEdit === field) {
        delete panel.dataset.stxEdit;
        render();
        return;
    }
    if (card) setCardCollapsed(card, false);
    panel.dataset.stxEdit = field;
    render();
    ta?.focus({ preventScroll: true });
    ta?.scrollIntoView({ block: 'nearest' });
}

function toggleNotes() {
    clearTimeout(notesTimer);
    if (panel.dataset.stxNotes) {
        delete panel.dataset.stxNotes;
    } else {
        panel.dataset.stxNotes = '1';
        const content = document.querySelector('#spoiler_free_desc > .inline-drawer-content');
        if (content && getComputedStyle(content).display === 'none') {
            clickSt('#spoiler_free_desc > .inline-drawer-toggle');
        }
        notesTimer = setTimeout(() => {
            if (!flag.has('stx-insp-open') || panel?.dataset.stxInsp !== 'char' || !panel.dataset.stxNotes) return;
            $id('spoiler_free_desc')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }, 40);
    }
    render();
}

async function onPanelClick(e) {
    const btn = e.target.closest('[data-insp-act]');
    if (!btn || btn.disabled) return;
    if (!btn.closest('.stx-insp-x')) return;

    const act = btn.dataset.inspAct;
    if (act === 'close') { setInspector(false); return; }
    if (act === 'tab') { setTab(btn.dataset.tab); return; }
    if (act === 'fav') { clickSt('#favorite_button'); later(scheduleRender, 30); return; }
    if (act === 'newchat') { clickSt('#option_start_new_chat'); return; }
    if (act === 'world') { openSettings('wi'); return; }
    if (act === 'more') { openMoreMenu(btn); return; }
    if (act === 'addtag') {
        const c = ctx();
        const ch = !c.groupId ? c.characters?.[c.characterId] : null;
        if (ch?.avatar) {
            openTagPicker({
                avatar: ch.avatar,
                charName: ch.name || '未命名角色',
                onChange: () => scheduleRender(),
            });
        }
        return;
    }
    if (act === 'toggle-card') {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && btn.classList.contains('stx-insp-card-sum')) return;
        const card = btn.dataset.field === 'first' ? ui.first : ui.desc;
        if (!card) return;
        const isCollapsed = card.wrap.dataset.stxCollapsed === '1';
        setCardCollapsed(card, !isCollapsed);
        return;
    }
    if (act === 'edit') { toggleEdit(btn.dataset.field); return; }
    if (act === 'alt') { clickSt('#firstMessageWrapper .open_alternate_greetings'); return; }
    if (act === 'persona') { openSettings('persona'); return; }
    if (act === 'charworld') { pickManagement('set_character_world'); return; }
    if (act === 'notes') { toggleNotes(); return; }
    if (act === 'adv') {
        resetAdvFolds();
        clickSt('#advanced_div');
        const owner = panel;
        requestAnimationFrame(() => { if (panel === owner) syncAdvPopup(); });
        return;
    }
    if (act === 'chatworld') {
        const c = ctx();
        const cur = String(c.chatMetadata?.world_info || '').trim();
        const chatId = getCurrentChatId();
        const { characterId, groupId } = c;
        const owner = panel;
        const sameChat = () => {
            const current = ctx();
            return owner === panel && getCurrentChatId() === chatId
                && current.characterId === characterId && current.groupId === groupId;
        };
        const { openChatWorldPicker } = await loadMod('worldbook');
        if (!sameChat() || tab !== 'chat' || !flag.has('stx-insp-open')) return;
        openChatWorldPicker({
            current: cur,
            onSelect: async (nextName) => {
                const context = ctx();
                if (!sameChat() || !context.chatMetadata) return;
                if (nextName) {
                    context.chatMetadata.world_info = nextName;
                    document.querySelectorAll('.chat_lorebook_button').forEach(el => el.classList.add('world_set'));
                } else {
                    delete context.chatMetadata.world_info;
                    document.querySelectorAll('.chat_lorebook_button').forEach(el => el.classList.remove('world_set'));
                }
                try { await context.saveMetadata?.(); } catch { /* ignore */ }
                if (!sameChat()) return;
                context.eventSource?.emit?.(context.eventTypes?.WORLDINFO_SETTINGS_UPDATED);
                render();
                toast('info', nextName ? `已绑定聊天世界书「${nextName}」` : '已取消聊天世界书绑定');
            },
            onEdit: (bookName) => {
                openSettings('wi', { worldBook: bookName });
            },
        });
        return;
    }
    if (act === 'an') { clickSt('#option_toggle_AN'); later(scheduleRender, 50); return; }
    if (act === 'wi') { openSettings('wi'); return; }
    if (act === 'history') { clickSt('#option_select_chat'); return; }
    if (act === 'cfg') { clickSt('#option_toggle_CFG'); later(scheduleRender, 50); return; }
    if (act === 'ext') { openSettings('ext'); return; }
}

// ---------------------------------------------------------------- Advanced Definitions (#character_popup)
function mountAdvPopup() {
    const popup = $id('character_popup');
    if (!popup) return;
    const headers = [];

    const firstDrawer = popup.querySelector(':scope > .inline-drawer');
    if (firstDrawer) firstDrawer.classList.add('stx-adv-first');

    for (const sec of ADV_SECTIONS) {
        const box = $id(sec.id);
        if (!box) continue;
        const hd = addNode('div', 'stx-adv-hd');
        hd.setAttribute('role', 'button');
        hd.tabIndex = 0;
        hd.innerHTML = `<span class="stx-adv-title">${sec.title}</span>`
            + `<span class="stx-adv-meta"></span>`
            + (sec.hasMax ? `<button type="button" class="stx-adv-max" title="全屏编辑" aria-label="全屏编辑">${icon('maximize-2', 14)}</button>` : '')
            + `${icon('chevron-down', 15, 'stx-adv-chev')}`;
        hd.setAttribute('aria-expanded', 'false');
        const toggleFold = () => {
            const folded = box.dataset.stxAdvFold !== '0';
            box.dataset.stxAdvFold = folded ? '0' : '1';
            hd.setAttribute('aria-expanded', String(folded));
        };
        const onToggle = e => {
            if (e.target instanceof Element && e.target.closest('.stx-adv-max')) {
                e.preventDefault();
                e.stopPropagation();
                box.querySelector('i.editor_maximize')?.click();
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            toggleFold();
        };
        const onKey = e => {
            if (e.target !== hd) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleFold();
            }
        };
        hd.addEventListener('click', onToggle);
        hd.addEventListener('keydown', onKey);
        box.prepend(hd);
        box.dataset.stxAdvFold = '1';
        headers.push({ sec, box, hd, onToggle, onKey });
    }

    const onInput = () => syncAdvPopup();
    popup.addEventListener('input', onInput, true);
    popup.addEventListener('change', onInput, true);

    // Sync whenever ST reveals #character_popup (via style/class change)
    const popMo = new MutationObserver(() => syncAdvPopup());
    popMo.observe(popup, { attributes: true, attributeFilter: ['style', 'class'] });

    ui.advHeaders = headers;
    syncAdvPopup();

    advCleanup = () => {
        popMo.disconnect();
        popup.removeEventListener('input', onInput, true);
        popup.removeEventListener('change', onInput, true);
        if (firstDrawer) firstDrawer.classList.remove('stx-adv-first');
        for (const { box, hd, onToggle, onKey } of headers) {
            hd.removeEventListener('click', onToggle);
            hd.removeEventListener('keydown', onKey);
            delete box.dataset.stxAdvFold;
        }
        ui.advHeaders = null;
    };
}

function resetAdvFolds() {
    for (const { box, hd } of ui.advHeaders || []) {
        box.dataset.stxAdvFold = '1';
        hd.setAttribute('aria-expanded', 'false');
    }
}

function syncAdvPopup() {
    for (const { sec, hd } of ui.advHeaders || []) {
        const meta = hd.querySelector('.stx-adv-meta');
        if (!meta) continue;
        const field = $id(sec.field) || (sec.fallbackField ? $id(sec.fallbackField) : null);
        if (sec.kind === 'slider') {
            const v = parseFloat(field?.value ?? '0.5');
            const pct = Number.isFinite(v) ? Math.round(v * 100) : 50;
            meta.textContent = `${pct}%`;
            meta.classList.toggle('is-filled', pct !== 50);
            continue;
        }
        const raw = String(field?.value || '').trim();
        if (!raw) {
            meta.textContent = '未填写';
            meta.classList.remove('is-filled');
            continue;
        }
        const clean = cleanCardText(raw).replace(/\s+/g, ' ');
        const snippet = clean.length > 26 ? clean.slice(0, 26) + '…' : clean;
        if (sec.kind === 'depth') {
            const depth = $id('depth_prompt_depth')?.value ?? '4';
            meta.textContent = `@${depth} · ${snippet}`;
        } else {
            meta.textContent = snippet;
        }
        meta.classList.add('is-filled');
    }
}

// ---------------------------------------------------------------- Chat Character Settings Override Popup
const OV_TITLE_RE = /角色设置覆盖|角色覆盖设置|character settings override|chat character settings/i;
const OV_FIELD_RE = /override|scenario|mes_example|system_prompt|post_history|character_settings/i;
const OV_REMOVE_RE = /移除|清除|重置|删除|remove|clear|reset/i;

function isOverridePopup(dlg) {
    if (!(dlg instanceof HTMLElement) || !dlg.matches('dialog.popup') || dlg.dataset.stxOvMounted) return false;
    const content = dlg.querySelector('.popup-content');
    if (!content) return false;
    const textareas = [...content.querySelectorAll('textarea:not(.select2-search__field)')];
    if (textareas.length < 2) return false;
    if (Date.now() - pendingOverrideTs < 2000) return true;
    const head = content.querySelector('h1, h2, h3, h4, .popup-header, strong, b');
    if (head && OV_TITLE_RE.test(head.textContent || '')) return true;
    if (OV_TITLE_RE.test((content.textContent || '').slice(0, 120))) return true;
    return textareas.some(ta => OV_FIELD_RE.test(`${ta.id} ${ta.name} ${ta.className}`));
}

function findSingleTextareaCard(ta, content) {
    let best = null;
    let cur = ta.parentElement;
    while (cur && cur !== content && cur !== document.body) {
        if (cur.querySelectorAll('textarea:not(.select2-search__field)').length === 1 && !cur.querySelector('.stx-ov-top')) {
            best = cur;
        } else {
            break;
        }
        cur = cur.parentElement;
    }
    return best;
}

function isStopSibling(el) {
    return !el || el.tagName === 'TEXTAREA' || el.tagName === 'HR'
        || el.classList.contains('stx-ov-card')
        || el.classList.contains('stx-ov-top')
        || el.classList.contains('stx-ov-sub');
}

function collectPrecedingLabelNodes(anchor) {
    const out = [];
    let cur = anchor.previousElementSibling;
    while (cur && !isStopSibling(cur) && !cur.querySelector('textarea')) {
        out.unshift(cur);
        const isTrailingTool = cur.tagName === 'I' || cur.tagName === 'SVG' || cur.tagName === 'A'
            || cur.classList.contains('editor_maximize') || cur.classList.contains('notes-link');
        if (!isTrailingTool) break;
        cur = cur.previousElementSibling;
    }
    return out;
}
function extractFieldTitle(labelEls, ta) {
    const list = Array.isArray(labelEls) ? labelEls : (labelEls ? [labelEls] : []);
    const parts = [];
    for (const el of list) {
        const clone = el.cloneNode(true);
        clone.querySelectorAll('i, svg, button, .editor_maximize, .notes-link, small').forEach(n => n.remove());
        const t = String(clone.textContent || '').replace(/\s+/g, ' ').trim();
        if (t) parts.push(t);
    }
    const raw = parts.join(' ').trim();
    if (raw) {
        const clean = raw.split(/\s*[—–]\s*/)[0].trim();
        if (clean) return clean;
    }
    const ph = String(ta.getAttribute('placeholder') || '').replace(/^在此输入|^输入|^enter\s+/i, '').replace(/[.…]+$/, '').trim();
    return ph || '覆写项';
}

function enhanceOverridePopup(dlg) {
    if (!isOverridePopup(dlg)) return;
    dlg.dataset.stxOvMounted = '1';
    dlg.classList.add('stx-ov-popup');

    const content = dlg.querySelector('.popup-content');
    if (!content) return;

    // 1. Tag top header bar + remove button + subtitle caption
    const removeBtn = [...content.querySelectorAll('button, .menu_button')].find(el =>
        !el.closest('.popup-controls')
        && (el.querySelector('.fa-trash, .fa-trash-can, .fa-eraser') || OV_REMOVE_RE.test(el.textContent || '')),
    );
    let topEl = null;
    if (removeBtn) {
        removeBtn.classList.add('stx-ov-remove');
        let p = removeBtn.parentElement;
        while (p && p !== content && !p.querySelector('textarea')) {
            topEl = p;
            if (p.querySelector('h1, h2, h3, h4, strong, b, span')) break;
            p = p.parentElement;
        }
    }
    if (!topEl) {
        const hEl = content.querySelector('h1, h2, h3, h4');
        if (hEl && !hEl.querySelector('textarea')) topEl = hEl.parentElement && hEl.parentElement !== content && !hEl.parentElement.querySelector('textarea') ? hEl.parentElement : hEl;
    }
    if (topEl && topEl !== content) topEl.classList.add('stx-ov-top');

    // Subtitle paragraph right after top header
    const subCandidate = topEl?.nextElementSibling;
    if (subCandidate && !subCandidate.querySelector('textarea, button, .editor_maximize') && subCandidate.tagName !== 'TEXTAREA') {
        subCandidate.classList.add('stx-ov-sub');
    }

    // 2. Turn each textarea field block into a sleek 42px default-collapsed accordion card
    const textareas = [...content.querySelectorAll('textarea:not(.select2-search__field)')];
    const items = [];

    for (const ta of textareas) {
        let card = findSingleTextareaCard(ta, content);
        let labelNodes = [];

        if (card) {
            card.classList.add('stx-ov-card');
            for (const ch of card.children) {
                if (ch === ta || ch.contains(ta)) break;
                if (!ch.classList.contains('stx-adv-hd')) labelNodes.push(ch);
            }
            // If ST wrapped only the textarea without its label row, pull the preceding label row inside the card
            if (!labelNodes.length) {
                const pulled = collectPrecedingLabelNodes(card);
                for (const el of pulled) {
                    el.dataset.stxOvPulled = '1';
                    card.insertBefore(el, card.firstChild);
                    labelNodes.push(el);
                }
            }
        } else {
            // Flat siblings: wrap [labelSiblings, ta] together in-place inside the same parent
            labelNodes = collectPrecedingLabelNodes(ta);
            card = guard(h('div', 'stx-ov-card stx-ov-wrap'));
            const anchor = labelNodes[0] || ta;
            anchor.parentNode.insertBefore(card, anchor);
            for (const el of labelNodes) card.append(el);
            card.append(ta);
        }

        if (labelNodes.length === 1) {
            labelNodes[0].classList.add('stx-ov-label');
        } else if (labelNodes.length > 1) {
            const lblWrap = guard(h('div', 'stx-ov-label stx-ov-lblwrap'));
            card.insertBefore(lblWrap, labelNodes[0]);
            for (const el of labelNodes) lblWrap.append(el);
        }

        const title = extractFieldTitle(labelNodes, ta);
        const hd = guard(h('button', 'stx-adv-hd stx-ov-hd'));
        hd.type = 'button';
        hd.innerHTML = `${icon('chevron-right', 14, 'stx-adv-chev')}`
            + `<span class="stx-adv-title"></span>`
            + `<span class="stx-adv-meta"></span>`;
        hd.querySelector('.stx-adv-title').textContent = title;
        hd.setAttribute('aria-expanded', 'false');

        hd.addEventListener('click', e => {
            e.preventDefault();
            e.stopPropagation();
            const folded = card.dataset.stxOvFold !== '0';
            card.dataset.stxOvFold = folded ? '0' : '1';
            hd.setAttribute('aria-expanded', String(folded));
        });

        card.prepend(hd);
        card.dataset.stxOvFold = '1';
        items.push({ card, hd, ta });
    }

    const { signal } = updateEvents;
    const syncAll = () => {
        if (signal.aborted || !dlg.isConnected) return;
        for (const { hd, ta } of items) {
            const meta = hd.querySelector('.stx-adv-meta');
            if (!meta) continue;
            const raw = String(ta.value || '').trim();
            if (!raw) {
                meta.textContent = '未覆盖';
                meta.classList.remove('is-filled');
            } else {
                const clean = cleanCardText(raw).replace(/\s+/g, ' ');
                meta.textContent = clean.length > 24 ? `${clean.slice(0, 24)}…` : clean;
                meta.classList.add('is-filled');
            }
        }
    };

    dlg.addEventListener('input', syncAll, { capture: true, signal });
    dlg.addEventListener('change', syncAll, { capture: true, signal });
    if (removeBtn) {
        removeBtn.addEventListener('click', () => {
            later(syncAll, 60);
            later(syncAll, 260);
        }, { signal });
    }

    syncAll();
    requestAnimationFrame(syncAll);
    later(syncAll, 120);
}

// ---------------------------------------------------------------- Character Worldbook Popup Beautifier
// Replaces ST's verbose 5-paragraph essays & clunky raw <select multiple> box inside the
// Character Worldbook dialog (`.character_world`) with a clean Primary picker + searchable
// Additional Lorebooks chip/checklist UI (100% inside the <dialog> Top Layer).
function isCharWorldPopup(dlg) {
    if (!(dlg instanceof HTMLElement) || dlg.dataset.stxCwMounted) return false;
    return !!dlg.querySelector('.character_world .character_world_info_selector');
}

const charWorldCleanups = new Map();

function enhanceCharWorldPopup(dlg) {
    if (!isCharWorldPopup(dlg)) return;
    const root = dlg.querySelector('.character_world');
    const primarySel = root?.querySelector('select.character_world_info_selector');
    const extraSel = root?.querySelector('select.character_extra_world_info_selector');
    if (!root || !primarySel) return;

    charWorldCleanups.get(dlg)?.();
    dlg.dataset.stxCwMounted = '1';
    dlg.classList.add('stx-cw-popup');

    const charName = (root.querySelector('.character_name')?.textContent || '').trim();
    const uiBox = guard(h('div', 'stx-cw-ui'));
    uiBox.innerHTML = `
        <div class="stx-cw-head">
            <h3 class="stx-cw-title">角色世界书</h3>
            ${charName ? '<span class="stx-cw-char"></span>' : ''}
        </div>
        <div class="stx-cw-sec">
            <div class="stx-cw-sec-hd">
                <span class="stx-cw-sec-title">主要世界书</span>
                <button type="button" class="stx-cw-clear" data-cw-clear-primary hidden>解绑</button>
            </div>
            <button type="button" class="stx-cw-primary-btn" aria-expanded="false">
                <span class="stx-cw-primary-val"></span>
                <span class="stx-cw-chev">${icon('chevron-down', 15)}</span>
            </button>
            <div class="stx-cw-drop" hidden>
                <div class="stx-cw-search">
                    ${icon('search', 14)}
                    <input type="text" placeholder="搜索主要世界书…" autocomplete="off" spellcheck="false" data-cw-q="primary">
                </div>
                <div class="stx-cw-list" data-cw-list="primary"></div>
            </div>
        </div>
        ${extraSel ? `
        <div class="stx-cw-sec stx-cw-sec-extra">
            <div class="stx-cw-sec-hd">
                <span class="stx-cw-sec-title">附加世界书</span>
                <span class="stx-cw-count" data-cw-extra-count></span>
                <button type="button" class="stx-cw-clear" data-cw-clear-extra hidden>清空</button>
            </div>
            <div class="stx-cw-chips" data-cw-chips hidden></div>
            <div class="stx-cw-search">
                ${icon('search', 14)}
                <input type="text" placeholder="筛选附加世界书…" autocomplete="off" spellcheck="false" data-cw-q="extra">
            </div>
            <div class="stx-cw-list stx-cw-list-extra" data-cw-list="extra"></div>
        </div>` : ''}
    `;
    if (charName) {
        const cn = uiBox.querySelector('.stx-cw-char');
        if (cn) cn.textContent = charName;
    }

    root.prepend(uiBox);
    const primaryBtn = uiBox.querySelector('.stx-cw-primary-btn');
    const primaryVal = uiBox.querySelector('.stx-cw-primary-val');
    const drop = uiBox.querySelector('.stx-cw-drop');
    const chips = uiBox.querySelector('[data-cw-chips]');
    const count = uiBox.querySelector('[data-cw-extra-count]');
    const cleanups = [];
    const labelOf = opt => opt.label.trim() || opt.value;
    const available = opt => !opt.hidden && !opt.parentElement?.hidden && !opt.matches(':disabled');

    function bindList(sel, multi) {
        const key = multi ? 'extra' : 'primary';
        const input = uiBox.querySelector(`[data-cw-q="${key}"]`);
        const list = uiBox.querySelector(`[data-cw-list="${key}"]`);
        const clear = uiBox.querySelector(`[data-cw-clear-${key}]`);
        const empty = h('div', 'stx-cw-empty');
        const rows = new Map();
        const buttons = new WeakMap();
        const selected = new Set();
        const pills = new Map();
        let query = '';
        let frame = 0;
        let built = false;
        const live = () => dlg.open && dlg.isConnected && dlg.contains(sel) && dlg.contains(uiBox)
            && !sel.matches(':disabled') && !sel.hidden;
        const valid = row => live() && sel.contains(row.opt) && available(row.opt)
            && row.value === row.opt.value && row.label === labelOf(row.opt);

        function filter() {
            let shown = 0;
            for (const { btn, text } of rows.values()) {
                const match = !query || text.includes(query);
                if (btn.hidden === match) btn.hidden = !match;
                if (match) shown++;
            }
            empty.hidden = shown > 0;
            if (!shown) empty.textContent = query ? '未找到匹配的世界书' : '暂无可用世界书';
        }
        function onInput(e) {
            if (e.isComposing) return;
            const next = input.value.trim().toLowerCase();
            if (next === query) return;
            query = next;
            filter();
            if (!frame) frame = requestAnimationFrame(() => {
                frame = 0;
                list.scrollTop = 0;
            });
        }
        function mark(opt, on) {
            const row = rows.get(opt);
            if (!row) return;
            row.btn.classList.toggle('is-selected', on);
            row.btn.setAttribute('aria-pressed', String(on));
            row.box.innerHTML = on ? icon('check', multi ? 12 : 14) : '';
        }
        function sync() {
            const disabled = sel.matches(':disabled') || sel.hidden;
            const chosen = Array.from(sel.selectedOptions).filter(opt => opt.value.trim());
            if (!multi && !chosen.length) chosen.push(null);
            const next = new Set(chosen);
            for (const opt of selected) {
                if (next.has(opt)) continue;
                mark(opt, false);
                pills.get(opt)?.remove();
                pills.delete(opt);
                selected.delete(opt);
            }
            for (const opt of chosen) {
                if (selected.has(opt)) continue;
                selected.add(opt);
                mark(opt, true);
            }
            clear.disabled = disabled;
            if (!multi) {
                const opt = chosen[0];
                const label = opt ? labelOf(opt) : '未绑定（不使用主世界书）';
                if (primaryVal.textContent !== label) primaryVal.textContent = label;
                primaryVal.classList.toggle('is-muted', !opt);
                primaryBtn.disabled = disabled;
                clear.hidden = !opt;
                return;
            }
            const summary = chosen.length ? `已选 ${chosen.length} 个` : '未选择';
            if (count.textContent !== summary) count.textContent = summary;
            clear.hidden = chips.hidden = !chosen.length;
            clear.disabled = disabled || !chosen.some(available);
            let cursor = chips.firstElementChild;
            for (const opt of chosen) {
                let chip = pills.get(opt);
                if (!chip) {
                    chip = h('span', 'stx-cw-chip');
                    const remove = h('button', 'stx-cw-chip-x');
                    remove.type = 'button';
                    remove.innerHTML = icon('x', 11);
                    remove.addEventListener('click', () => {
                        const row = rows.get(opt);
                        if (!row || !opt.selected || !valid(row)) return;
                        opt.selected = false;
                        commit();
                    });
                    chip.append(h('span', 'stx-cw-chip-t'), remove);
                    pills.set(opt, chip);
                }
                const label = labelOf(opt);
                if (chip.firstChild.textContent !== label) {
                    chip.firstChild.textContent = label;
                    chip.lastChild.setAttribute('aria-label', '移除 ' + label);
                }
                chip.lastChild.disabled = disabled || !available(opt);
                if (chip !== cursor) chips.insertBefore(chip, cursor);
                cursor = chip.nextElementSibling;
            }
        }
        function build() {
            if (!multi && drop.hidden) {
                if (built) {
                    rows.clear();
                    list.replaceChildren();
                }
                built = false;
                sync();
                return;
            }
            const frag = document.createDocumentFragment();
            const disabled = sel.matches(':disabled') || sel.hidden;
            rows.clear();
            selected.clear();
            for (const pill of pills.values()) pill.remove();
            pills.clear();
            function add(opt) {
                const value = opt?.value || '';
                const label = opt ? labelOf(opt) : '未绑定（不使用主世界书）';
                const btn = h('button', 'stx-cw-opt');
                btn.type = 'button';
                btn.disabled = disabled || !!(opt && !available(opt));
                btn.setAttribute('aria-pressed', 'false');
                const name = h('span', 'stx-cw-opt-name', label);
                const box = h('span', multi ? 'stx-cw-box' : 'stx-cw-opt-ck');
                if (multi) {
                    btn.classList.add('stx-cw-opt-multi');
                    btn.append(box, name);
                } else {
                    if (!opt) btn.classList.add('is-none');
                    btn.append(name, box);
                }
                const row = { btn, box, opt, value, label, text: opt ? label.toLowerCase() : '' };
                rows.set(opt, row);
                buttons.set(btn, row);
                frag.append(btn);
            }
            if (!multi) add(null);
            for (const opt of sel.options) {
                if (opt.value.trim() && !opt.hidden && !opt.parentElement.hidden) add(opt);
            }
            frag.append(empty);
            filter();
            sync();
            list.replaceChildren(frag);
            built = true;
        }
        function commit() {
            sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        function setOpen(open) {
            drop.hidden = !open;
            primaryBtn.classList.toggle('is-open', open);
            primaryBtn.setAttribute('aria-expanded', String(open));
            if (open) {
                if (built) sync();
                else build();
            }
        }
        list.addEventListener('click', e => {
            const row = buttons.get(e.target.closest('.stx-cw-opt'));
            if (!row || row.btn.hidden || (!multi && drop.hidden)) return;
            if (row.opt ? !valid(row) : !live()) return;
            if (multi) {
                row.opt.selected = !row.opt.selected;
                commit();
            } else {
                if (row.opt ? !row.opt.selected : sel.value) {
                    if (row.opt) sel.selectedIndex = row.opt.index;
                    else sel.value = '';
                    commit();
                }
                setOpen(false);
            }
        });
        clear.addEventListener('click', () => {
            if (!live()) return;
            if (multi) {
                for (const opt of [...sel.selectedOptions]) if (available(opt)) opt.selected = false;
            } else sel.value = '';
            commit();
        });
        if (!multi) primaryBtn.addEventListener('click', () => setOpen(drop.hidden));
        input.addEventListener('input', onInput);
        input.addEventListener('compositionend', onInput);
        const mo = new MutationObserver(build);
        mo.observe(sel, { childList: true, subtree: true, characterData: true,
            attributeFilter: ['disabled', 'hidden', 'label', 'selected', 'value'] });
        sel.addEventListener('change', sync);
        sel.addEventListener('input', sync);
        const jq = window.jQuery?.(sel);
        const onJquery = e => { if (!e.originalEvent) sync(); };
        jq?.on('change.stxCw', onJquery);
        cleanups.push(() => {
            cancelAnimationFrame(frame);
            mo.disconnect();
            sel.removeEventListener('change', sync);
            sel.removeEventListener('input', sync);
            jq?.off('change.stxCw', onJquery);
        });
        build();
        return sync;
    }

    const syncPrimary = bindList(primarySel, false);
    const syncExtra = extraSel && bindList(extraSel, true);
    const host = new MutationObserver(records => {
        if (!dlg.contains(primarySel) || !dlg.contains(uiBox) ||
            (extraSel ? !dlg.contains(extraSel) : root.querySelector('select.character_extra_world_info_selector'))) {
            dispose();
            if (!dlg.isConnected) return;
            enhanceCharWorldPopup(dlg);
            // The host can remove the old form and insert its replacement in separate tasks.
            if (!dlg.dataset.stxCwMounted) {
                const wait = new MutationObserver(() => {
                    if (!dlg.querySelector('.character_world select.character_world_info_selector')) return;
                    wait.disconnect();
                    enhanceCharWorldPopup(dlg);
                });
                wait.observe(dlg, { childList: true, subtree: true });
                charWorldCleanups.set(dlg, () => {
                    wait.disconnect();
                    charWorldCleanups.delete(dlg);
                });
            }
        } else if (records.some(r => r.target === dlg && r.attributeName === 'open') && dlg.open) {
            syncPrimary();
            syncExtra?.();
        }
    });
    host.observe(dlg, { childList: true, subtree: true, attributeFilter: ['open'] });
    function dispose() {
        host.disconnect();
        for (const cleanup of cleanups) cleanup();
        uiBox.remove();
        delete dlg.dataset.stxCwMounted;
        dlg.classList.remove('stx-cw-popup');
        charWorldCleanups.delete(dlg);
    }
    charWorldCleanups.set(dlg, dispose);
}

function enhanceWorldUpdatePopup(dlg) {
    if (!updateEvents || !dlg || dlg.dataset.stxWiUpdMounted === '1') return;
    const content = dlg.querySelector('.popup-content');
    const controls = dlg.querySelector('.popup-controls');
    if (!content || !controls) return;

    const codes = [...content.querySelectorAll('code')].map(el => el.textContent.trim()).filter(Boolean);
    if (codes.length < 2) return;
    const [oldBook, newBook] = codes;
    if (!oldBook || !newBook || oldBook === newBook) return;

    const headText = (content.querySelector('h3, h4, .popup-header')?.textContent || '').trim();
    const worldNames = getStWorldInfo().world_names;
    const isKnownBook = Array.isArray(worldNames) && worldNames.includes(oldBook);
    if (!isKnownBook && !/更新世界书|update\s*(?:world|lorebook)|world\s*info/i.test(headText)) return;

    const btns = [...controls.querySelectorAll('.menu_button, button')];
    const useNewBtn = btns.find(b => /改用新版|use\s*new|新版|switch/i.test(b.textContent || ''))
        || btns.find(b => b.classList.contains('popup-button-ok') && !/保留|keep|cancel|取消/i.test(b.textContent || ''));
    if (!useNewBtn) return;

    dlg.dataset.stxWiUpdMounted = '1';

    const c = ctx();
    const curAvatar = !c.groupId ? c.characters?.[c.characterId]?.avatar : '';
    const shared = (c.characters || []).some(other =>
        other && other.avatar !== curAvatar && String(other.data?.extensions?.world || '').trim() === oldBook,
    );

    const row = h('label', 'stx-wi-upd-del');
    const cb = h('input');
    cb.type = 'checkbox';
    cb.checked = false;
    cb.disabled = shared || !curAvatar;
    const txt = h('span', '', shared
        ? `改用新版时同时删除旧世界书「${oldBook}」（其他角色也在使用）`
        : `改用新版时同时删除旧世界书「${oldBook}」（无法核对未打开的聊天）`);
    row.append(cb, txt);
    content.append(row);

    useNewBtn.addEventListener('click', () => {
        if (cb.disabled || !cb.checked) return;
        const avatarAtClick = curAvatar;
        const timer = setTimeout(async () => {
            updateTimers.delete(timer);
            try {
                const nowCtx = ctx();
                const ch = avatarAtClick
                    ? (nowCtx.characters || []).find(x => x?.avatar === avatarAtClick)
                    : nowCtx.characters?.[nowCtx.characterId];
                const boundNow = String(ch?.data?.extensions?.world || '').trim();
                // Safety check: only delete oldBook if the card actually switched away from it
                if (boundNow !== newBook || !await removeUnusedWorld(oldBook)) {
                    toast('warning', '旧世界书未删除，请检查引用或稍后重试');
                    return;
                }
                toast('info', `已同时删除旧世界书「${oldBook}」`);
            } catch (err) {
                console.warn('[SlateTavern] failed to delete old worldbook after card update:', err);
                toast('warning', `新版已应用，但旧世界书「${oldBook}」删除失败`);
            }
        }, 650);
        updateTimers.add(timer);
    }, { once: true, signal: updateEvents.signal });
}

function enhancePopupTags(dlg) {
    if (!dlg) return;
    if (dlg.querySelector('#extension_branch_name')) {
        dlg.classList.add('stx-ext-install-popup');
        const urlInput = dlg.querySelector('.popup-input');
        if (urlInput && !urlInput.getAttribute('placeholder')) {
            urlInput.setAttribute('placeholder', 'https://github.com/author/extension-name');
            urlInput.dataset.stxPh = '1';
        }
    }
    if (dlg.querySelector('.extensions_info')) {
        dlg.classList.add('stx-ext-manage-popup');
    }
    if (dlg.querySelector('#qr--modalEditor')) {
        dlg.classList.add('stx-qr-popup');
    }
    if (dlg.querySelector('.popup-button-close') && dlg.querySelector('textarea')) {
        dlg.classList.add('stx-ta-popup');
    }
    enhanceWorldUpdatePopup(dlg);
}

function scanOverridePopups() {
    if (!updateEvents) return;
    for (const dlg of document.querySelectorAll('dialog.popup')) {
        if (isOverridePopup(dlg)) enhanceOverridePopup(dlg);
        if (isCharWorldPopup(dlg)) enhanceCharWorldPopup(dlg);
        enhancePopupTags(dlg);
    }
}

function scheduleEnhancePopup(dlg) {
    const owner = updateEvents;
    enhanceOverridePopup(dlg);
    enhanceCharWorldPopup(dlg);
    enhancePopupTags(dlg);
    if (!dlg.dataset.stxOvMounted && !dlg.dataset.stxCwMounted
        && !dlg.classList.contains('stx-ext-install-popup')
        && !dlg.classList.contains('stx-ext-manage-popup')
        && !dlg.classList.contains('stx-qr-popup')) {
        requestAnimationFrame(() => {
            if (!owner || owner !== updateEvents || !dlg.isConnected) return;
            enhanceOverridePopup(dlg);
            enhanceCharWorldPopup(dlg);
            enhancePopupTags(dlg);
        });
        later(() => {
            if (!owner || owner !== updateEvents || !dlg.isConnected) return;
            enhanceOverridePopup(dlg);
            enhanceCharWorldPopup(dlg);
            enhancePopupTags(dlg);
        }, 90);
    }
}

function mountOverridePopupObserver() {
    updateEvents = new AbortController();
    const mo = new MutationObserver(recs => {
        for (const r of recs) {
            for (const n of r.addedNodes) {
                if (!(n instanceof HTMLElement)) continue;
                if (n.id?.startsWith('stx-')) continue;
                if (n.tagName === 'DIALOG' && n.classList.contains('popup')) {
                    scheduleEnhancePopup(n);
                } else if (n.childElementCount > 0) {
                    for (const dlg of n.querySelectorAll('dialog.popup')) scheduleEnhancePopup(dlg);
                }
            }
        }
        for (const [dlg, dispose] of charWorldCleanups) {
            if (!dlg.isConnected) dispose();
        }
    });
    mo.observe(document.body, { childList: true });
    scanOverridePopups();

    ovCleanup = () => {
        mo.disconnect();
        for (const dlg of document.querySelectorAll('dialog.popup[data-stx-wi-upd-mounted]')) {
            delete dlg.dataset.stxWiUpdMounted;
            dlg.querySelector('.stx-wi-upd-del')?.remove();
        }
        for (const el of document.querySelectorAll('dialog.popup .popup-input[data-stx-ph]')) {
            el.removeAttribute('placeholder');
            delete el.dataset.stxPh;
        }
        for (const dlg of document.querySelectorAll('dialog.popup.stx-ext-install-popup, dialog.popup.stx-ext-manage-popup, dialog.popup.stx-qr-popup, dialog.popup.stx-ta-popup')) {
            dlg.classList.remove('stx-ext-install-popup', 'stx-ext-manage-popup', 'stx-qr-popup', 'stx-ta-popup');
        }
        for (const dispose of charWorldCleanups.values()) dispose();
        for (const dlg of document.querySelectorAll('dialog.popup.stx-ov-popup')) {
            dlg.classList.remove('stx-ov-popup');
            delete dlg.dataset.stxOvMounted;
            dlg.querySelectorAll('.stx-ov-hd').forEach(el => el.remove());
            dlg.querySelectorAll('.stx-ov-lblwrap').forEach(w => {
                while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w);
                w.remove();
            });
            dlg.querySelectorAll('[data-stx-ov-pulled]').forEach(el => {
                delete el.dataset.stxOvPulled;
                const card = el.closest('.stx-ov-card');
                if (card?.parentNode) card.parentNode.insertBefore(el, card);
            });
            dlg.querySelectorAll('.stx-ov-wrap').forEach(w => {
                while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w);
                w.remove();
            });
            dlg.querySelectorAll('.stx-ov-card').forEach(c => {
                c.classList.remove('stx-ov-card');
                delete c.dataset.stxOvFold;
            });
            dlg.querySelectorAll('.stx-ov-top, .stx-ov-sub, .stx-ov-remove, .stx-ov-label').forEach(el => {
                el.classList.remove('stx-ov-top', 'stx-ov-sub', 'stx-ov-remove', 'stx-ov-label');
            });
        }
    };
}
