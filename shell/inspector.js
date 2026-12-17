// SlateTavern UI · Modern Floating Right Inspector (wraps #right-nav-panel without moving ST fields).
// - Hero portrait card + Character Name + Tags + 4 Quick Actions (收藏 / 新对话 / 世界书 / 更多)
// - Collapsible 角色描述 card & default-collapsed 开场白 card (never floods panel with first message!)
// - Grouped info rows (绑定人设 / 角色世界书 / 创作者注释 / 高级定义) + Token & Date footer
// - Clean 本次对话 tab (overview + floating tool toggles)
// All injected presentation nodes carry `.stx-insp-x` and are cleanly removed on unmount().

import { icon } from './icons.js';
import { openMenu, closeMenu } from './menu.js';
import { local } from './store.js';
import {
    ctx, h, guard, clickSt, INSP_ID, setInspector, restoreInspectorPin, openSettings,
    registerInspector, fmtNum, toDate, getCurrentChatId, isFloatingOpen, getStGroups,
} from './util.js';

let panel = null;
let nodes = [];
let observers = [];
let tab = 'main'; // 'main' | 'chat'
let ui = {};
let resyncKey = '';
let raf = 0;
let charKey = '';
let tagTimer = 0;
let notesTimer = 0;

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
            <button type="button" class="stx-insp-addtag" data-insp-act="addtag">+ 标签</button>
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
        ['persona',   'contact',     '绑定人设'],
        ['charworld', 'book-marked', '角色世界书'],
        ['notes',     'notebook-pen', '创作者注释'],
        ['adv',       'sliders',     '高级定义'],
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
    $id('tags_div')?.addEventListener('focusout', onTagFocusOut);

    const mo = new MutationObserver(() => scheduleRender());
    mo.observe(panel, { attributes: true, attributeFilter: ['data-menu-type'] });
    for (const id of ['result_info_total_tokens', 'result_info_permanent_tokens']) {
        const el = $id(id);
        if (el) mo.observe(el, { childList: true, characterData: true, subtree: true });
    }
    observers.push(mo);

    registerInspector({ sync, setTab });
    setTab(tab, true);
    sync();
}

export function unmount() {
    clearTimeout(tagTimer);
    clearTimeout(notesTimer);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    observers.forEach(o => o.disconnect());
    observers = [];
    panel?.removeEventListener('click', onPanelClick);
    $id('tags_div')?.removeEventListener('focusout', onTagFocusOut);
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

function scheduleRender() {
    if (!panel || raf) return;
    raf = requestAnimationFrame(() => {
        raf = 0;
        render();
    });
}

export function setTab(next, silent = false) {
    if (!panel) return;
    tab = next === 'chat' ? 'chat' : 'main';
    panel.dataset.stxTab = tab;
    if (!silent) local.set('inspTab', tab);
    render();
}

export function sync() {
    if (!panel) return;
    resyncKey = '';
    render();
}

function computeView() {
    const c = ctx();
    const mt = panel?.dataset?.menuType || 'characters';
    if (mt === 'create' || mt === 'group_create') return mt;
    const inChat = c.characterId !== undefined || !!c.groupId;
    if (!inChat) return 'empty';
    if (tab === 'chat') return 'chat';
    const ch = c.characterId !== undefined ? c.characters?.[c.characterId] : null;
    if (mt === 'character_edit' && ch && $id('avatar_url_pole')?.value === ch.avatar) return 'char';
    const openGid = getStGroups().openGroupId;
    if (c.groupId && c.characterId === undefined && mt === 'group_edit' && (!openGid || String(openGid) === String(c.groupId))) return 'group';

    // Ask ST once per state to sync its active editor to the open chat's character/group
    const key = `${c.characterId}|${c.groupId}|${mt}`;
    if (resyncKey !== key) {
        resyncKey = key;
        setTimeout(() => { clickSt('#rm_button_selected_ch'); scheduleRender(); }, 0);
    }
    return 'pending';
}

function render() {
    if (!panel || !ui.head) return;
    const c = ctx();
    const view = computeView();
    panel.dataset.stxInsp = view;

    const inChat = c.characterId !== undefined || !!c.groupId;
    const btns = ui.head.querySelectorAll('[data-tab]');
    if (btns[0]) btns[0].querySelector('span').textContent = (c.groupId && c.characterId === undefined) ? '群组' : '角色';
    for (const b of btns) {
        const active = b.dataset.tab === tab && inChat;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
        b.disabled = !inChat;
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
        delete panel.dataset.stxEdit;
        delete panel.dataset.stxNotes;
        if (ui.desc) setCardCollapsed(ui.desc, true);
        if (ui.first) setCardCollapsed(ui.first, true);
    }

    // Hero portrait & title
    const img = ui.hero.querySelector('img');
    const src = ch.avatar && ch.avatar !== 'none' ? `/characters/${encodeURIComponent(ch.avatar)}` : 'img/ai4.png';
    if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    const nameEl = ui.hero.querySelector('.stx-insp-hero-name');
    nameEl.textContent = ch.name || '未命名角色';
    nameEl.title = ch.name || '';

    // Favorite state
    const isFav = !!$id('favorite_button')?.classList.contains('fav_on') || ch.fav === true || ch.fav === 'true';
    ui.qacts.querySelector('[data-insp-act="fav"]')?.classList.toggle('is-fav', isFav);

    // Description & First Message cards
    const editing = panel.dataset.stxEdit || '';
    const descRaw = $id('description_textarea')?.value ?? ch.description ?? '';
    const firstRaw = $id('firstmessage_textarea')?.value ?? ch.first_mes ?? '';

    if (ui.desc) {
        const descClean = cleanCardText(descRaw);
        ui.desc.sum.textContent = descClean || '（没有描述）';
        ui.desc.sum.classList.toggle('is-empty', !descClean);
        ui.desc.top.querySelector('[data-insp-act="edit"]').textContent = editing === 'desc' ? '完成' : '编辑';
    }
    if (ui.first) {
        const firstClean = cleanCardText(firstRaw);
        ui.first.sum.textContent = firstClean || '（没有开场白）';
        ui.first.sum.classList.toggle('is-empty', !firstClean);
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

    // Footer: tokens + creation date
    const tot = ($id('result_info_total_tokens')?.textContent || '').trim();
    const perm = ($id('result_info_permanent_tokens')?.textContent || '').trim();
    ui.foot.querySelector('.stx-insp-tok').textContent = /\d/.test(tot)
        ? `永久 ${perm ? fmtNum(perm) : '—'} · 总计 ${fmtNum(tot)} tokens`
        : '';
    const d = toDate($id('create_date_pole')?.value) || toDate(ch.create_date);
    ui.foot.querySelector('.stx-insp-date').textContent = d && !isNaN(d)
        ? `创建于 ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
        : '';
}

function setCardCollapsed(card, collapsed) {
    if (!card?.wrap) return;
    card.wrap.dataset.stxCollapsed = collapsed ? '1' : '0';
    card.top.querySelector('.stx-insp-card-toggle')?.setAttribute('aria-expanded', String(!collapsed));
}

function renderChatTab(c) {
    if (!ui.chat) return;
    const inChat = c.characterId !== undefined || !!c.groupId;
    const md = c.chatMetadata || {};
    const count = Array.isArray(c.chat) ? c.chat.length : 0;
    const file = getCurrentChatId() || '—';
    const world = md.world_info || (!c.groupId && c.characters?.[c.characterId]?.data?.extensions?.world) || '未绑定';
    const branch = md.main_chat ? `检查点 · ${md.main_chat}` : '主线';
    const hasAN = !!String(md.note_prompt ?? '').trim();

    const frag = document.createDocumentFragment();

    const infoCard = h('div', 'stx-insp-card');
    const infoRows = [
        ['聊天文件', file, null],
        ['消息数量', `${fmtNum(count)} 条`, null],
        ['聊天世界书', world, 'chatworld'],
        ['当前分支', branch, null],
    ];
    for (const [k, v, act] of infoRows) {
        const row = h(act ? 'button' : 'div', 'stx-insp-kv');
        if (act) { row.type = 'button'; row.dataset.inspAct = act; row.title = '绑定或更换当前聊天的世界书'; }
        row.append(h('span', 'stx-insp-kv-k', k), h('span', 'stx-insp-kv-v', v));
        infoCard.append(row);
    }

    const actCard = h('div', 'stx-insp-rows');
    const tools = [
        ['an',      'notebook-pen', '作者注释',     isFloatingOpen('floatingPrompt') ? '已打开' : (hasAN ? '已填写' : '空'), !inChat],
        ['wi',      'book-marked',  '世界书管理',   '', false],
        ['history', 'history',      '切换聊天文件…', '', !inChat],
        ['cfg',     'sliders',      'CFG 引导缩放', isFloatingOpen('cfgConfig') ? '已打开' : '', false],
        ['ext',     'puzzle',       '扩展管理',     '', false],
    ];
    for (const [act, ic, label, val, disabled] of tools) {
        const btn = h('button', 'stx-insp-row');
        btn.type = 'button';
        btn.dataset.inspAct = act;
        btn.disabled = disabled;
        btn.innerHTML = `${icon(ic, 15)}<span class="stx-insp-row-k"></span><span class="stx-insp-row-v"></span>${icon('chevron-right', 13, 'stx-insp-row-chev')}`;
        btn.querySelector('.stx-insp-row-k').textContent = label;
        btn.querySelector('.stx-insp-row-v').textContent = val;
        actCard.append(btn);
    }

    frag.append(infoCard, actCard);
    ui.chat.replaceChildren(frag);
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
        { label: '角色设置覆盖…', icon: 'sliders', disabled: inGroup, onSelect: () => pickManagement('set_chat_character_settings') },
        { label: '转为人设', icon: 'contact', onSelect: () => pickManagement('convert_to_persona') },
        { label: '导入卡内世界书', icon: 'file-input', onSelect: () => pickManagement('import_character_info') },
        { label: '打开来源链接', icon: 'globe', disabled: !srcOpt || srcOpt.disabled, onSelect: () => pickManagement('character_source') },
        { separator: true },
        { label: '删除角色…', icon: 'trash', danger: true, onSelect: () => clickSt('#delete_button') },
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
            $id('spoiler_free_desc')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }, 40);
    }
    render();
}

function onTagFocusOut() {
    clearTimeout(tagTimer);
    tagTimer = setTimeout(() => {
        if (!panel) return;
        if ($id('tags_div')?.contains(document.activeElement)) return;
        if (document.querySelector('.ui-autocomplete:not([style*="display: none"])')?.offsetParent) return;
        delete panel.dataset.stxTagging;
    }, 240);
}

function onPanelClick(e) {
    const btn = e.target.closest('[data-insp-act]');
    if (!btn || btn.disabled) return;
    if (!btn.closest('.stx-insp-x')) return;

    const act = btn.dataset.inspAct;
    if (act === 'close') { setInspector(false); return; }
    if (act === 'tab') { setTab(btn.dataset.tab); return; }
    if (act === 'fav') { clickSt('#favorite_button'); setTimeout(scheduleRender, 30); return; }
    if (act === 'newchat') { clickSt('#option_start_new_chat'); return; }
    if (act === 'world') { openSettings('wi'); return; }
    if (act === 'more') { openMoreMenu(btn); return; }
    if (act === 'addtag') {
        panel.dataset.stxTagging = '1';
        requestAnimationFrame(() => $id('tagInput')?.focus());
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
    if (act === 'adv') { clickSt('#advanced_div'); return; }
    if (act === 'chatworld') { clickSt('.chat_lorebook_button'); return; }
    if (act === 'an') { clickSt('#option_toggle_AN'); setTimeout(scheduleRender, 50); return; }
    if (act === 'wi') { openSettings('wi'); return; }
    if (act === 'history') { clickSt('#option_select_chat'); return; }
    if (act === 'cfg') { clickSt('#option_toggle_CFG'); setTimeout(scheduleRender, 50); return; }
    if (act === 'ext') { openSettings('ext'); return; }
}
