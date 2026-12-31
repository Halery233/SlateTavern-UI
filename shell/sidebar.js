// SlateTavern UI v2.0 · Linear 2026 Dual-Rail Navigation:
// [48px Activity Icon Rail] + [Resizable Nav Panel with Inline Filter & Per-Section Sort]

import { icon } from './icons.js';
import { openMenu } from './menu.js';
import { confirmDialog, promptDialog } from './dialog.js';
import { local, isPinned, setPinned, pinList, setAppearance, setNavWidth, NAV_WIDTH } from './store.js';
import { buildTagIndex, getCharTags, getAllTagsWithCounts, openTagPicker, openTagManager, onTagsChanged, closeTagPicker } from './tags.js';
import {
    ctx, h, guard, toast, fmtTime, ageDays, summary, stem, chatDisplayTitle, thumb, charIndex, clickSt, toDate, fmtNum,
    openSettings, openEntry, openCharacter, openGroup, renameEntry, deleteEntry, deleteCharacterEntry,
    deleteGroupEntry, inspectCharacterWorld, removeUnusedWorld, getCurrentChatId, personaAvatar, onlineStatus, setInspector, openPalette,
    modCombo, isTauri, isCompact, isPhone, uiZoom, avatarColor, initials, flag,
} from './util.js';

const SECTIONS = {
    chats:  { title: '对话' },
    chars:  { title: '角色' },
    groups: { title: '群组' },
};

const SORTS_BY_SEG = {
    chats: [
        ['recent', '最近活跃（置顶优先）'],
        ['messages', '消息数量（最多在前）'],
        ['name', '名称排序 (A-Z)'],
    ],
    chars: [
        ['name', '名称（收藏优先）'],
        ['newest', '导入时间（最新在前）'],
        ['oldest', '导入时间（最早在前）'],
    ],
    groups: [
        ['name', '名称排序 (A-Z)'],
        ['members', '成员数量（最多在前）'],
    ],
};

let rail = null;
let root = null;
let mobileDim = null;
let recent = [];
let loadSeq = 0;
let loaded = false;
let loadFailed = false;
let mouseIn = false;
let pending = null;
let dirty = false;
let recentDirty = false;
let openingChat = false;
let selectedTagIds = new Set();
let filterFavOnly = false;
let filterUntaggedOnly = false;
let unsubTags = null;
let tagFitRo = null;
let tagFitRaf = 0;
let endResize = null;
let charRows = new Map();
const byName = new Intl.Collator('zh-CN');
let batchKind = ''; // '' | 'chats' | 'chars'
let batchSelected = new Set();
let batchDeleting = false;

const chatBatchKey = e => `${e.group ? `g:${e.group}` : `c:${e.avatar || ''}`}::${e.file_name || ''}`;

export const getRecent = () => recent;
export const isLoaded = () => loaded;
export const loadError = () => loadFailed;
export const byLastMes = (a, b) => (toDate(b.last_mes)?.getTime() || 0) - (toDate(a.last_mes)?.getTime() || 0);

export function avatarEl(item, size = 32) {
    const img = h('img', `stx-av stx-av-${size}`);
    img.alt = '';
    img.draggable = false;
    img.loading = 'lazy';
    img.decoding = 'async';
    const src = item.group
        ? (item.groupAvatar || (item.members?.[0] ? thumb('avatar', item.members[0]) : 'img/five.png'))
        : thumb('avatar', item.avatar);
    img.src = src;
    img.onerror = () => {
        const fb = h('span', `stx-av stx-av-${size} stx-av-fallback`, initials(item.name));
        fb.style.background = avatarColor(item.name);
        img.replaceWith(fb);
    };
    return img;
}

export function mount(shell, api) {
    mobileDim = h('div');
    mobileDim.id = 'stx-mobile-dim';
    mobileDim.addEventListener('click', () => api.setCollapsed(true));

    // 1. Far-Left 48px Activity Icon Rail (PC; hidden on Phone in favor of Bottom Capsule Dock)
    rail = guard(h('nav'));
    rail.id = 'stx-rail';
    rail.setAttribute('aria-label', '主功能导轨');
    rail.innerHTML = `
        <div class="stx-rail-group">
            <button type="button" class="stx-rail-logo" data-rail="toggle-nav" aria-label="展开 / 收起导航栏" title="展开 / 收起导航栏 (${modCombo('\\')})">${icon('panel-left', 17)}</button>
            <button type="button" class="stx-rail-btn" data-rail="wi" title="世界书">${icon('book-marked', 17)}</button>
            <button type="button" class="stx-rail-btn" data-rail="search" title="命令面板 (${modCombo('K')})">${icon('search', 17)}</button>
        </div>
        <div class="stx-rail-group">
            <div id="stx-rail-ext" aria-label="第三方扩展入口"></div>
            <span class="stx-rail-sep"></span>
            <button type="button" class="stx-rail-btn" data-rail="scheme" title="切换深色 / 浅色">${icon('sun', 17)}</button>
            ${isTauri() ? `<button type="button" class="stx-rail-btn" data-rail="tauri" title="TauriTavern 客户端设置">${icon('monitor', 17)}</button>` : ''}
            <button type="button" class="stx-rail-btn" data-rail="settings" title="设置与外观">${icon('settings', 17)}</button>
        </div>
    `;

    rail.addEventListener('click', e => {
        const act = e.target.closest('[data-rail]')?.dataset.rail;
        if (!act) return;
        if (act === 'toggle-nav') { api.setCollapsed(!flag.has('stx-side-collapsed')); return; }
        if (isCompact() && act !== 'scheme') api.setCollapsed(true);
        if (act === 'wi') openSettings('wi');
        else if (act === 'search') openPalette();
        else if (act === 'scheme') toggleScheme();
        else if (act === 'tauri') openSettings('tauri');
        else if (act === 'settings') openSettings(null);
    });

    // 2. Resizable Floating Navigation Panel (with Horizontal Capsule Segment Tabs)
    root = guard(h('aside'));
    root.id = 'stx-sidebar';
    root.setAttribute('aria-label', '导航列表');
    root.innerHTML = `
        <div class="stx-side-head">
            <span class="stx-side-heading">对话</span>
            <div class="stx-side-head-acts">
                <button type="button" class="stx-ib" data-act="sort" aria-label="排序" title="排序方式">${icon('arrow-down-up', 14)}</button>
                <button type="button" class="stx-ib" data-act="new" aria-label="新建" title="新建对话 / 角色 / 群组" aria-haspopup="menu">${icon('square-pen', 15)}</button>
            </div>
        </div>
        <div class="stx-seg-capsule" role="tablist" aria-label="导航分类">
            <button type="button" role="tab" data-seg="chats">对话</button>
            <button type="button" role="tab" data-seg="chars">角色</button>
            <button type="button" role="tab" data-seg="groups">群组</button>
        </div>
        <div class="stx-tag-bar" role="toolbar" aria-label="标签筛选"></div>
        <div class="stx-batch-bar" hidden>
            <div class="stx-batch-left">
                <button type="button" class="stx-batch-link" data-batch-act="all">全选</button>
                <span class="stx-batch-count">已选 0 项</span>
            </div>
            <div class="stx-batch-right">
                <button type="button" class="stx-batch-link" data-batch-act="cancel">取消</button>
                <button type="button" class="stx-batch-del" data-batch-act="delete" disabled>删除</button>
            </div>
        </div>
        <div class="stx-side-list"></div>
        <div class="stx-side-foot">
            <button type="button" class="stx-conn" data-act="conn" title="API 连接设置">
                <span class="stx-dot"></span>
                <span class="stx-conn-text">未连接 API</span>
            </button>
            <button type="button" class="stx-persona-btn" data-act="persona" title="切换人设">
                <img class="stx-av stx-av-28" alt="" draggable="false">
                <span class="stx-persona-meta">
                    <span class="stx-persona-name"></span>
                    <span class="stx-persona-sub">当前人设</span>
                </span>
            </button>
        </div>
        <div id="stx-side-resizer" title="左右拖拽调整导航栏宽度（双击复位）"></div>
    `;

    shell.append(mobileDim, rail, root);

    // PC Drag-to-Resize Handle (144fps smooth)
    const resizer = root.querySelector('#stx-side-resizer');
    resizer.addEventListener('dblclick', () => setNavWidth(NAV_WIDTH.def));
    resizer.addEventListener('pointerdown', e => {
        if (isCompact() || e.button !== 0) return;
        e.preventDefault();
        endResize?.();
        document.body.setAttribute('data-stx-resizing', '');
        const z = uiZoom();
        const railW = rail.offsetWidth || 48;
        let frame = 0;
        let width = null;
        const onMove = ev => {
            if (ev.pointerId !== e.pointerId) return;
            width = ev.clientX / z - railW;
            if (!frame) frame = requestAnimationFrame(() => {
                frame = 0;
                setNavWidth(width, false);
            });
        };
        const onUp = ev => {
            if (ev && ev.pointerId !== e.pointerId) return;
            cancelAnimationFrame(frame);
            if (width !== null) setNavWidth(width);
            endResize = null;
            document.body.removeAttribute('data-stx-resizing');
            scheduleFitRowTags();
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        endResize = onUp;
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    });

    root.addEventListener('click', e => {
        const segBtn = e.target.closest('.stx-seg-capsule button[data-seg]');
        if (segBtn) {
            setSegment(segBtn.dataset.seg);
            root.dispatchEvent(new CustomEvent('stx-seg-change', { bubbles: true, detail: segBtn.dataset.seg }));
            return;
        }
        const batchBtn = e.target.closest('button[data-batch-act]');
        if (batchBtn) {
            const ba = batchBtn.dataset.batchAct;
            if (ba === 'cancel') exitBatchMode();
            else if (ba === 'all') toggleBatchSelectAll();
            else if (ba === 'delete') runBatchDelete();
            return;
        }
        const actBtn = e.target.closest('[data-act]');
        if (!actBtn) return;
        const act = actBtn.dataset.act;
        if (act === 'new') openNewMenu(actBtn);
        else if (act === 'sort') openSortMenu(actBtn);
        else if (act === 'conn') { if (isCompact()) api.setCollapsed(true); openSettings('api'); }
        else if (act === 'persona') { if (isCompact()) api.setCollapsed(true); openSettings('persona'); }
        else if (act === 'retry') refresh({ hold: false });
    });

    const list = root.querySelector('.stx-side-list');
    list.addEventListener('click', onListClick);
    list.addEventListener('contextmenu', onListContext);
    list.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') mouseIn = true; });
    list.addEventListener('pointerleave', e => {
        if (e.pointerType !== 'mouse') return;
        mouseIn = false;
        if (pending) { const p = pending; pending = null; applyData(p); }
    });

    const tagBar = root.querySelector('.stx-tag-bar');
    tagBar.addEventListener('click', e => {
        const chip = e.target.closest('button[data-tag-filter]');
        if (!chip) return;
        const kind = chip.dataset.tagFilter;
        if (kind === 'all') {
            selectedTagIds.clear();
            filterFavOnly = false;
            filterUntaggedOnly = false;
        } else if (kind === 'fav') {
            filterFavOnly = !filterFavOnly;
        } else if (kind === 'untagged') {
            filterUntaggedOnly = !filterUntaggedOnly;
            if (filterUntaggedOnly) selectedTagIds.clear();
        } else if (kind === 'tag') {
            const id = chip.dataset.tagId;
            if (!id) return;
            filterUntaggedOnly = false;
            if (selectedTagIds.has(id)) selectedTagIds.delete(id);
            else selectedTagIds.add(id);
        }
        render(true);
    });
    tagBar.addEventListener('wheel', e => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && tagBar.scrollWidth > tagBar.clientWidth) {
            e.preventDefault();
            tagBar.scrollLeft += e.deltaY;
        }
    }, { passive: false });

    unsubTags = onTagsChanged(() => { if (root?.dataset.segment === 'chars') render(); });
    if ('ResizeObserver' in window) {
        tagFitRo = new ResizeObserver(() => scheduleFitRowTags());
        tagFitRo.observe(list);
    }

    setSegment(local.get('seg', 'chats'), true);
    updateFooter();
}

export function unmount() {
    endResize?.();
    ++loadSeq;
    charRows.clear();
    if (tagFitRaf) cancelAnimationFrame(tagFitRaf);
    tagFitRaf = 0;
    tagFitRo?.disconnect();
    tagFitRo = null;
    unsubTags?.();
    unsubTags = null;
    closeTagPicker();
    mobileDim?.remove();
    rail?.remove();
    root?.remove();
    mobileDim = rail = root = null;
    recent = [];
    loaded = loadFailed = mouseIn = false;
    pending = null;
    selectedTagIds.clear();
    filterFavOnly = false;
    filterUntaggedOnly = false;
    dirty = false;
    recentDirty = false;
    openingChat = false;
    batchKind = '';
    batchSelected.clear();
    batchDeleting = false;
}

/** Populate discovered third-party topbar extension buttons onto the far-left Icon Rail */
export function renderRailExtensions(items) {
    const host = rail?.querySelector('#stx-rail-ext');
    if (!host) return;
    const frag = document.createDocumentFragment();
    for (const item of items) {
        const btn = h('button', 'stx-rail-btn');
        btn.type = 'button';
        btn.title = item.title || item.name;
        btn.setAttribute('aria-label', item.title || item.name);
        if (item.faClass) btn.innerHTML = `<i class="${item.faClass}"></i>`;
        else btn.innerHTML = icon('blocks', 16);
        btn.addEventListener('click', () => {
            if (isCompact()) flag.set('stx-side-collapsed', true);
            item.onOpen();
        });
        frag.append(btn);
    }
    host.replaceChildren(frag);
}

function toggleScheme() {
    const next = document.body.dataset.stxScheme === 'light' ? 'dark' : 'light';
    setAppearance('scheme', next);
    updateFooter();
}

export function setSegment(seg, silent = false) {
    if (!root) return;
    if (!SECTIONS[seg]) seg = 'chats';
    const changed = root.dataset.segment !== seg;
    if (!changed && silent && !dirty) return;
    if (changed && batchKind) exitBatchMode(false);
    root.dataset.segment = seg;
    root.querySelector('.stx-side-heading').textContent = SECTIONS[seg].title;
    for (const b of root.querySelectorAll('.stx-seg-capsule button[data-seg]')) {
        const active = b.dataset.seg === seg;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
    }
    if (!silent) local.set('seg', seg);
    render();
    if (changed && !silent) {
        const listEl = root.querySelector('.stx-side-list');
        if (listEl && typeof listEl.animate === 'function' && !document.body.classList.contains('reduced-motion')) {
            try {
                listEl.getAnimations?.().forEach(a => a.cancel());
                listEl.animate(
                    [
                        { opacity: 0.45, transform: 'translate3d(0, 4px, 0)' },
                        { opacity: 1,    transform: 'translate3d(0, 0, 0)' },
                    ],
                    { duration: 135, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
                );
            } catch { /* ignore */ }
        }
    }
}

function getSegSort(seg) {
    const opts = SORTS_BY_SEG[seg] || SORTS_BY_SEG.chats;
    const saved = local.get(`sort.${seg}`);
    return opts.some(([id]) => id === saved) ? saved : opts[0][0];
}

function openSortMenu(anchor) {
    const seg = root?.dataset.segment || 'chats';
    const opts = SORTS_BY_SEG[seg] || SORTS_BY_SEG.chats;
    const cur = getSegSort(seg);
    openMenu(anchor, opts.map(([id, label]) => ({
        label,
        icon: id === cur ? 'check' : undefined,
        checked: id === cur,
        onSelect: () => { local.set(`sort.${seg}`, id); render(); },
    })), { align: 'start' });
}

function openNewMenu(anchor) {
    const seg = root?.dataset.segment || 'chats';
    const items = [
        { label: '管理标签', icon: 'tag', onSelect: () => openTagManager() },
    ];
    if (seg === 'chats' || seg === 'chars') {
        if (batchKind === seg) {
            items.push({ label: '退出批量删除', icon: 'x', onSelect: () => exitBatchMode() });
        } else {
            items.push({
                label: seg === 'chats' ? '批量删除对话…' : '批量删除角色…',
                icon: 'trash',
                danger: true,
                onSelect: () => enterBatchMode(seg),
            });
        }
    }
    items.push(
        { separator: true },
        { label: '新建角色', icon: 'user-plus', onSelect: async () => { if (isCompact()) flag.set('stx-side-collapsed', true); await setInspector(true); clickSt('#rm_button_create'); } },
        { label: '导入角色卡', icon: 'file-input', onSelect: () => { if (isCompact()) flag.set('stx-side-collapsed', true); clickSt('#character_import_button'); } },
        { label: '新建群组', icon: 'users', onSelect: async () => { if (isCompact()) flag.set('stx-side-collapsed', true); await setInspector(true); clickSt('#rm_button_group_chats'); } },
    );
    openMenu(anchor, items, { align: 'start' });
}

function enterBatchMode(kind) {
    if (!root || (kind !== 'chats' && kind !== 'chars')) return;
    batchKind = kind;
    batchSelected.clear();
    root.dataset.batch = kind;
    render(true);
}

function exitBatchMode(shouldRender = true) {
    batchKind = '';
    batchSelected.clear();
    if (root) delete root.dataset.batch;
    syncBatchBar();
    if (shouldRender && root) render(true);
}

function getVisibleBatchKeys() {
    if (!root || !batchKind) return [];
    return [...root.querySelectorAll(`.stx-side-list .stx-row[data-batch-key]`)]
        .map(el => el.dataset.batchKey)
        .filter(Boolean);
}

function syncBatchBar() {
    const bar = root?.querySelector('.stx-batch-bar');
    if (!bar) return;
    const on = !!batchKind;
    bar.hidden = !on;
    if (!on) return;
    const visKeys = getVisibleBatchKeys();
    const count = batchSelected.size;
    const allSel = visKeys.length > 0 && visKeys.every(k => batchSelected.has(k));
    const allBtn = bar.querySelector('[data-batch-act="all"]');
    const cntEl = bar.querySelector('.stx-batch-count');
    const delBtn = bar.querySelector('[data-batch-act="delete"]');
    if (allBtn) allBtn.textContent = allSel ? '取消全选' : '全选';
    if (cntEl) cntEl.textContent = `已选 ${count} 项`;
    if (delBtn) {
        delBtn.disabled = batchDeleting || count === 0;
        delBtn.textContent = batchDeleting ? '删除中…' : (count > 0 ? `删除 (${count})` : '删除');
    }
}

function toggleBatchSelectAll() {
    const visKeys = getVisibleBatchKeys();
    if (!visKeys.length) return;
    const allSel = visKeys.every(k => batchSelected.has(k));
    if (allSel) {
        for (const k of visKeys) batchSelected.delete(k);
    } else {
        for (const k of visKeys) batchSelected.add(k);
    }
    render(true);
}

async function runBatchDelete() {
    if (batchDeleting || !batchKind || !batchSelected.size) return;
    const owner = root;
    const kind = batchKind;
    const keys = [...batchSelected];

    if (kind === 'chats') {
        const targets = recent.filter(e => batchSelected.has(chatBatchKey(e)));
        if (!targets.length) { exitBatchMode(); return; }
        const ok = await confirmDialog({
            title: '批量删除对话',
            message: `确定要删除选中的 ${targets.length} 条对话记录吗？删除后无法恢复。`,
            confirmText: `删除 (${targets.length})`,
            danger: true,
        });
        if (!ok) return;
        batchDeleting = true;
        syncBatchBar();
        let done = 0;
        let fail = 0;
        try {
            for (const entry of targets) {
                if (root !== owner) break;
                try {
                    await deleteEntry(entry);
                    done++;
                } catch (err) {
                    console.warn('[SlateTavern] batch delete chat failed:', entry.file_name, err);
                    fail++;
                }
            }
        } finally {
            if (root !== owner) return;
            batchDeleting = false;
            exitBatchMode(false);
            toast(fail ? 'warning' : 'info', fail
                ? `已删除 ${done} 条对话，${fail} 条失败`
                : `已删除 ${done} 条对话`);
            await refresh({ hold: false, force: true });
        }
        return;
    }

    if (kind === 'chars') {
        const c = ctx();
        const allChars = (c.characters || []).filter(Boolean);
        const delSet = new Set(keys);
        const targets = allChars.filter(ch => delSet.has(ch.avatar)).map(ch => ch.avatar);
        if (!targets.length) { exitBatchMode(); return; }

        // Only offer deleting worldbooks that are NOT used by any remaining (non-deleted) character
        const keptWorlds = new Set(
            allChars
                .filter(ch => !delSet.has(ch.avatar))
                .map(ch => String(ch.data?.extensions?.world || '').trim())
                .filter(Boolean),
        );
        const exclusiveWorlds = new Set();
        for (const ch of allChars) {
            const world = String(ch.data?.extensions?.world || '').trim();
            if (world && !keptWorlds.has(world)) exclusiveWorlds.add(world);
        }

        const checkboxes = [
            { id: 'chats', label: '同时删除这些角色的所有聊天记录', checked: true },
        ];
        if (exclusiveWorlds.size > 0) {
            checkboxes.push({
                id: 'world',
                label: '同时删除绑定世界书（最多 ' + exclusiveWorlds.size + ' 本，无法核对未打开的聊天）',
                checked: false,
            });
        }

        const res = await confirmDialog({
            title: '批量删除角色卡',
            message: `确定要删除选中的 ${targets.length} 张角色卡吗？此操作无法撤销。`,
            confirmText: `删除 (${targets.length})`,
            danger: true,
            checkboxes,
        });
        if (!res.confirmed) return;

        const deleteChats = !!res.checks?.chats;
        const deleteWorlds = !!res.checks?.world;
        let booksRemoved = 0;
        let canRemoveBooks = deleteWorlds;
        batchDeleting = true;
        syncBatchBar();
        let done = 0;
        let fail = 0;
        try {
            for (const avatar of targets) {
                if (root !== owner) break;
                try {
                    const result = await deleteCharacterEntry(avatar, { deleteChats });
                    if (!result.deleted || !result.refreshed) canRemoveBooks = false;
                    done++;
                } catch (err) {
                    console.warn('[SlateTavern] batch delete char failed:', avatar, err);
                    fail++;
                }
            }
            // Recheck references only after the entire batch has succeeded.
            if (!fail && canRemoveBooks) {
                for (const book of exclusiveWorlds) {
                    if (root !== owner) break;
                    if (await removeUnusedWorld(book)) booksRemoved++;
                }
            }
        } finally {
            if (root !== owner) return;
            batchDeleting = false;
            exitBatchMode(false);
            const kept = deleteWorlds ? exclusiveWorlds.size - booksRemoved : 0;
            const summary = ['已删除 ' + done + ' 张角色卡'];
            if (fail) summary.push(fail + ' 张失败');
            if (booksRemoved) summary.push('已删除 ' + booksRemoved + ' 本世界书');
            if (kept) summary.push(kept + ' 本世界书未删除，请检查引用或稍后重试');
            toast(fail || kept ? 'warning' : 'info', summary.join('，'));
            try { render(true); } catch { /* non-fatal */ }
            refresh({ hold: false, force: true }).catch(() => {});
        }
    }
}

export async function refresh({ hold = true, force = false } = {}) {
    if (!root) return;
    // Skip background /api/chats/recent network fetches while sidebar is collapsed in chat (PC, tablet & phone);
    // flushed automatically on sidebar open or return to Welcome/Hub.
    if (!force && loaded && !flag.has('stx-welcome') && flag.has('stx-side-collapsed')) {
        recentDirty = true;
        return;
    }
    recentDirty = false;
    const seq = ++loadSeq;
    let next;
    try {
        const res = await fetch('/api/chats/recent', {
            method: 'POST',
            headers: ctx().getRequestHeaders(),
            body: JSON.stringify({ max: 60, pinned: pinList() }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        next = { list: enrich(Array.isArray(data) ? data : []), failed: false };
    } catch (e) {
        console.warn('[SlateTavern] recent chats fetch failed', e);
        next = { list: recent, failed: true };
    }
    if (seq !== loadSeq || !root) return;
    if (hold && loaded && mouseIn && root.dataset.segment === 'chats') {
        pending = next;
        return;
    }
    pending = null;
    applyData(next);
}

function applyData({ list, failed }) {
    if (!root) return;
    recent = list;
    loadFailed = failed;
    loaded = true;
    if (root.dataset.segment === 'chats') render();
    root.dispatchEvent(new CustomEvent('stx-recent', { bubbles: true }));
}

const ST_EMPTY = new Set(['[The chat is empty]', '[The message is empty]']);

function enrich(list) {
    const c = ctx();
    const out = [];
    for (const r of list) {
        const e = { ...r };
        if (e.group) {
            const g = (c.groups || []).find(x => String(x.id) === String(e.group));
            if (!g) continue;
            e.name = g.name;
            e.members = (g.members || []).slice(0, 3);
            e.groupAvatar = g.avatar_url || '';
        } else {
            const ch = (c.characters || [])[charIndex(e.avatar)];
            if (!ch) continue;
            e.name = ch.name;
        }
        e.chatTitle = chatDisplayTitle(e.file_name, e.name);
        e.displayName = e.chatTitle || e.name;
        e.text = ST_EMPTY.has(String(e.mes ?? '').trim()) ? '' : summary(e.mes);
        e.pinned = isPinned(e);
        out.push(e);
    }
    return out;
}

function isChatActive(e) {
    const c = ctx();
    const cur = getCurrentChatId();
    if (!cur || stem(e.file_name) !== cur) return false;
    if (e.group) return String(c.groupId) === String(e.group);
    return !c.groupId && c.characters?.[c.characterId]?.avatar === e.avatar;
}

export function flushIfDirty() {
    if (!root) return;
    if (dirty) render(true);
    if (recentDirty) refresh({ hold: false, force: true }).catch(() => {});
}

function renderTagFilterBar() {
    const bar = root?.querySelector('.stx-tag-bar');
    if (!bar) return;
    const isChars = (root.dataset.segment || 'chats') === 'chars';
    bar.hidden = !isChars;
    if (!isChars) return;

    const used = getAllTagsWithCounts().filter(x => x.count > 0);
    // Drop stale tag IDs that no longer exist
    const validIds = new Set(used.map(x => String(x.tag.id)));
    for (const id of [...selectedTagIds]) {
        if (!validIds.has(id)) selectedTagIds.delete(id);
    }

    const hasFilter = filterFavOnly || filterUntaggedOnly || selectedTagIds.size > 0;
    const frag = document.createDocumentFragment();

    const makeChip = (label, filterKind, active, extra = {}) => {
        const b = h('button', `stx-tag-chip${active ? ' is-active' : ''}`);
        b.type = 'button';
        b.dataset.tagFilter = filterKind;
        if (extra.tagId) b.dataset.tagId = extra.tagId;
        b.setAttribute('aria-pressed', String(!!active));
        if (extra.html) b.innerHTML = extra.html;
        else b.textContent = label;
        return b;
    };

    frag.append(makeChip('全部', 'all', !hasFilter));
    frag.append(makeChip('', 'fav', filterFavOnly, {
        html: `${icon('star-fill', 11, 'stx-tag-chip-star')}<span>收藏</span>`,
    }));

    for (const { tag: t } of used) {
        const id = String(t.id);
        frag.append(makeChip(t.name, 'tag', selectedTagIds.has(id), { tagId: id }));
    }

    if (used.length > 0) {
        frag.append(makeChip('无标签', 'untagged', filterUntaggedOnly));
    }

    bar.replaceChildren(frag);
}

export function render(force = false) {
    if (!root) return;
    // Skip rebuilding hidden sidebar list while collapsed inside a chat (PC, tablet & phone); flush lazily on open
    if (!force && !flag.has('stx-welcome') && flag.has('stx-side-collapsed')) {
        dirty = true;
        return;
    }
    dirty = false;
    renderTagFilterBar();
    const listEl = root.querySelector('.stx-side-list');
    const seg = root.dataset.segment || 'chats';
    const frag = document.createDocumentFragment();

    if (seg === 'chats') renderChats(frag);
    else if (seg === 'chars') return renderChars(listEl, frag);
    else renderGroups(frag);

    charRows.clear();
    listEl.replaceChildren(frag);
    syncBatchBar();
}

function scheduleFitRowTags() {
    if (tagFitRaf || !root || endResize) return;
    tagFitRaf = requestAnimationFrame(() => {
        tagFitRaf = 0;
        fitRowTags();
    });
}

function fitRowTags() {
    if (!root || (root.dataset.segment || 'chats') !== 'chars') return;
    if (!flag.has('stx-welcome') && flag.has('stx-side-collapsed')) return;
    const rows = [...root.querySelectorAll('.stx-row-tags')];
    if (!rows.length) return;
    const gap = 4;
    const moreReserve = 30;

    // Pass 1 (Write-only): reset previous "+N" badges & unhide all chips
    const rowData = [];
    for (const row of rows) {
        row.querySelector('.stx-row-tag.is-more')?.remove();
        const chips = [...row.children];
        for (const ch of chips) ch.hidden = false;
        rowData.push({ row, chips });
    }

    // Pass 2 (Read-only): single batched layout read across all rows (zero thrashing!)
    const plans = [];
    for (const { row, chips } of rowData) {
        const avail = row.clientWidth;
        if (!avail || row.scrollWidth <= avail + 1) continue;
        const widths = chips.map(ch => ch.offsetWidth);
        const total = chips.length;
        let used = 0;
        let shown = 0;
        for (let i = 0; i < total; i++) {
            const w = widths[i];
            const remaining = total - (i + 1);
            const need = used + (shown > 0 ? gap : 0) + w + (remaining > 0 ? gap + moreReserve : 0);
            if (need <= avail || shown === 0) {
                used += (shown > 0 ? gap : 0) + w;
                shown++;
            } else {
                break;
            }
        }
        const hiddenCount = total - shown;
        if (hiddenCount > 0) plans.push({ row, chips, shown, hiddenCount });
    }

    // Pass 3 (Write-only): hide overflowing chips & append "+N" pills
    for (const { row, chips, shown, hiddenCount } of plans) {
        for (let i = shown; i < chips.length; i++) chips[i].hidden = true;
        row.append(h('span', 'stx-row-tag is-more', `+${hiddenCount}`));
    }
}

function renderChats(frag) {
    if (!loaded) { frag.append(h('div', 'stx-empty-note', '正在加载最近对话…')); return; }
    if (loadFailed && !recent.length) {
        const box = h('div', 'stx-empty-note');
        box.innerHTML = `<p>无法加载最近对话</p><button type="button" class="stx-btn" data-act="retry">重试</button>`;
        frag.append(box);
        return;
    }

    if (!recent.length) {
        frag.append(h('div', 'stx-empty-note', '还没有对话记录'));
        return;
    }

    const sortMode = getSegSort('chats');
    const sorted = recent.slice().sort((a, b) => {
        if (Number(b.pinned) !== Number(a.pinned)) return Number(b.pinned) - Number(a.pinned);
        if (sortMode === 'messages') return (Number(b.chat_items || 0) - Number(a.chat_items || 0)) || byLastMes(a, b);
        if (sortMode === 'name') return String(a.displayName || a.name || '').localeCompare(String(b.displayName || b.name || ''), 'zh-CN');
        return byLastMes(a, b);
    });

    const groups = sortMode === 'recent'
        ? [
            ['置顶', sorted.filter(x => x.pinned)],
            ['今天', sorted.filter(x => !x.pinned && ageDays(x.last_mes) <= 0)],
            ['近 7 天', sorted.filter(x => !x.pinned && ageDays(x.last_mes) > 0 && ageDays(x.last_mes) < 7)],
            ['更早', sorted.filter(x => !x.pinned && ageDays(x.last_mes) >= 7)],
        ]
        : [
            ['置顶', sorted.filter(x => x.pinned)],
            [sortMode === 'messages' ? '按消息数量' : '按名称排序', sorted.filter(x => !x.pinned)],
        ];

    for (const [label, items] of groups) {
        if (!items.length) continue;
        frag.append(h('div', 'stx-list-group', label));
        for (const e of items) {
            const idx = recent.indexOf(e);
            const row = h('div', 'stx-row');
            const bKey = chatBatchKey(e);
            const inBatch = batchKind === 'chats';
            const checked = inBatch && batchSelected.has(bKey);
            if (!inBatch && isChatActive(e)) row.classList.add('is-active');
            if (checked) row.classList.add('is-batch-selected');
            row.dataset.kind = 'chat';
            row.dataset.idx = String(idx);
            if (inBatch) row.dataset.batchKey = bKey;
            row.tabIndex = 0;

            const body = h('div', 'stx-row-body');
            const top = h('div', 'stx-row-top');
            top.append(h('span', 'stx-row-name', e.displayName || e.name));
            if (e.pinned) {
                const p = h('span', 'stx-row-pin');
                p.innerHTML = icon('pin', 11);
                top.append(p);
            }
            top.append(h('span', 'stx-row-time', fmtTime(e.last_mes)));

            const preview = e.text || (e.chat_items ? `${fmtNum(e.chat_items)} 条消息` : '空对话');
            const sub = h('div', 'stx-row-sub', e.chatTitle ? `${e.name} · ${preview}` : preview);
            body.append(top, sub);

            const more = h('button', 'stx-ib stx-row-more');
            more.type = 'button';
            more.dataset.rowMore = '1';
            more.title = '对话操作';
            more.innerHTML = icon('ellipsis', 14);

            if (inBatch) {
                const ck = h('span', `stx-row-check${checked ? ' is-checked' : ''}`);
                if (checked) ck.innerHTML = icon('check', 12);
                row.append(ck);
            }
            row.append(avatarEl(e, 32), body, more);
            frag.append(row);
        }
    }
}

function renderChars(listEl, frag) {
    const c = ctx();
    const tagIndex = buildTagIndex();
    const hasTagFilter = filterFavOnly || filterUntaggedOnly || selectedTagIds.size > 0;
    const chars = (c.characters || [])
        .map((ch, idx) => {
            if (!ch) return null;
            const tags = getCharTags(ch.avatar, tagIndex);
            const isFav = ch.fav === true || ch.fav === 'true';
            return { ch, idx, tags, isFav };
        })
        .filter(x => {
            if (!x) return false;
            if (filterFavOnly && !x.isFav) return false;
            if (filterUntaggedOnly && x.tags.length > 0) return false;
            if (selectedTagIds.size > 0) {
                const idSet = new Set(x.tags.map(t => String(t.id)));
                for (const reqId of selectedTagIds) {
                    if (!idSet.has(reqId)) return false;
                }
            }
            return true;
        });
    const phoneGroups = (isPhone() && !hasTagFilter) ? (c.groups || []).filter(Boolean) : [];

    if (!chars.length && !phoneGroups.length) {
        frag.append(h('div', 'stx-empty-note', hasTagFilter ? '没有匹配的角色' : '还没有角色卡'));
        charRows.clear();
        listEl.replaceChildren(frag);
        syncBatchBar();
        return;
    }

    if (phoneGroups.length) {
        frag.append(h('div', 'stx-list-group', '群组'));
        renderGroups(frag, true);
        if (chars.length) frag.append(h('div', 'stx-list-group', '角色'));
    }

    const sortMode = getSegSort('chars');
    chars.sort((a, b) => {
        if (sortMode === 'newest') return (Number(b.ch.date_added || 0) - Number(a.ch.date_added || 0));
        if (sortMode === 'oldest') return (Number(a.ch.date_added || 0) - Number(b.ch.date_added || 0));
        const fa = a.isFav ? 1 : 0;
        const fb = b.isFav ? 1 : 0;
        if (fa !== fb) return fb - fa;
        return byName.compare(a.ch.name || '', b.ch.name || '');
    });

    // Keep unchanged rows attached, preserving focus, decoded images and fitted tags.
    const nextRows = new Map();
    const rows = [...frag.children];
    const inBatch = batchKind === 'chars';
    let needsFit = false;
    for (const { ch, idx, tags, isFav } of chars) {
        const checked = inBatch && batchSelected.has(ch.avatar);
        const active = !inBatch && !c.groupId && c.characterId != null && String(c.characterId) === String(idx);
        const old = charRows.get(ch.avatar);
        const signature = JSON.stringify([idx, ch.name, isFav, ...tags.map(t => t.name)]);
        if (!inBatch && old?.signature === signature && old.row.parentNode === listEl) {
            old.row.classList.toggle('is-active', active);
            nextRows.set(ch.avatar, old);
            rows.push(old.row);
            continue;
        }
        const row = h('div', 'stx-row');
        if (!inBatch && ch.avatar) nextRows.set(ch.avatar, { row, signature });
        if (active) row.classList.add('is-active');
        if (checked) row.classList.add('is-batch-selected');
        row.dataset.kind = 'char';
        row.dataset.idx = String(idx);
        if (inBatch) row.dataset.batchKey = ch.avatar;
        row.tabIndex = 0;

        const avWrap = h('div', 'stx-av-wrap');
        avWrap.append(avatarEl({ avatar: ch.avatar, name: ch.name }, 32));
        if (isFav) {
            const fav = h('span', 'stx-av-fav');
            fav.title = '已收藏';
            fav.innerHTML = icon('star-fill', 9);
            avWrap.append(fav);
        }

        const body = h('div', 'stx-row-body');
        const top = h('div', 'stx-row-top');
        top.append(h('span', 'stx-row-name', ch.name || '未命名角色'));
        body.append(top);

        if (tags.length) {
            needsFit = true;
            const tagRow = h('div', 'stx-row-tags');
            tagRow.title = tags.map(t => t.name).join(' · ');
            for (const t of tags) {
                tagRow.append(h('span', 'stx-row-tag', t.name));
            }
            body.append(tagRow);
        }

        const more = h('button', 'stx-ib stx-row-more');
        more.type = 'button';
        more.dataset.rowMore = '1';
        more.title = '角色操作';
        more.innerHTML = icon('ellipsis', 14);

        if (inBatch) {
            const ck = h('span', `stx-row-check${checked ? ' is-checked' : ''}`);
            if (checked) ck.innerHTML = icon('check', 12);
            row.append(ck);
        }
        row.append(avWrap, body, more);
        rows.push(row);
    }

    if (!charRows.size || !nextRows.size) {
        for (const row of rows) frag.append(row);
        listEl.replaceChildren(frag);
    } else {
        const keep = new Set(rows);
        for (let item = listEl.firstElementChild, next; item; item = next) {
            next = item.nextElementSibling;
            if (!keep.has(item)) item.remove();
        }
        let cursor = listEl.firstElementChild;
        for (const row of rows) {
            if (row !== cursor) listEl.insertBefore(row, cursor);
            else cursor = cursor.nextElementSibling;
        }
    }
    charRows = nextRows;
    syncBatchBar();
    if (needsFit) scheduleFitRowTags();
}

function renderGroups(frag, inline = false) {
    const c = ctx();
    const groups = (c.groups || []).filter(Boolean);
    if (!groups.length) {
        if (!inline) frag.append(h('div', 'stx-empty-note', '还没有群组'));
        return;
    }
    const sortMode = getSegSort('groups');
    groups.sort((a, b) => {
        if (sortMode === 'members') return (b.members?.length || 0) - (a.members?.length || 0);
        return String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN');
    });
    for (const g of groups) {
        const row = h('div', 'stx-row');
        if (String(c.groupId) === String(g.id)) row.classList.add('is-active');
        row.dataset.kind = 'group';
        row.dataset.gid = String(g.id);
        row.tabIndex = 0;

        const body = h('div', 'stx-row-body');
        body.append(
            h('div', 'stx-row-name', g.name || '未命名群组'),
            h('div', 'stx-row-sub', `${(g.members || []).length} 位成员`),
        );

        const more = h('button', 'stx-ib stx-row-more');
        more.type = 'button';
        more.dataset.rowMore = '1';
        more.title = '群组操作';
        more.innerHTML = icon('ellipsis', 14);

        row.append(avatarEl({ group: g.id, groupAvatar: g.avatar_url, members: g.members, name: g.name }, 32), body, more);
        frag.append(row);
    }
}

async function onListClick(e) {
    const more = e.target.closest('[data-row-more]');
    const row = e.target.closest('.stx-row');
    if (!row) return;
    if (batchKind && row.dataset.batchKey) {
        const key = row.dataset.batchKey;
        const next = !batchSelected.has(key);
        if (next) batchSelected.add(key);
        else batchSelected.delete(key);
        row.classList.toggle('is-batch-selected', next);
        const ck = row.querySelector('.stx-row-check');
        if (ck) {
            ck.classList.toggle('is-checked', next);
            ck.innerHTML = next ? icon('check', 12) : '';
        }
        syncBatchBar();
        return;
    }
    if (more) {
        e.stopPropagation();
        if (row.dataset.kind === 'chat') {
            const entry = recent[Number(row.dataset.idx)];
            if (entry) openChatContextMenu(more, entry);
        } else if (row.dataset.kind === 'char') {
            openCharContextMenu(more, Number(row.dataset.idx));
        } else if (row.dataset.kind === 'group') {
            openGroupContextMenu(more, row.dataset.gid);
        }
        return;
    }
    if (openingChat) return;
    const runOpen = async fn => {
        openingChat = true;
        row.classList.add('is-opening');
        try {
            if (isCompact()) flag.set('stx-side-collapsed', true);
            if (isPhone()) {
                // Paint immediate touch feedback on this frame before ST hydrates the chat
                await new Promise(r => requestAnimationFrame(r));
            }
            await fn();
        } finally {
            row.classList.remove('is-opening');
            openingChat = false;
        }
    };
    if (row.dataset.kind === 'chat') {
        const entry = recent[Number(row.dataset.idx)];
        if (entry) await runOpen(() => openEntry(entry));
    } else if (row.dataset.kind === 'char') {
        await runOpen(() => openCharacter(Number(row.dataset.idx)));
    } else if (row.dataset.kind === 'group') {
        await runOpen(() => openGroup(row.dataset.gid));
    }
}

function onListContext(e) {
    const row = e.target.closest('.stx-row');
    if (!row) return;
    e.preventDefault();
    const pt = { x: e.clientX, y: e.clientY };
    if (row.dataset.kind === 'chat') {
        const entry = recent[Number(row.dataset.idx)];
        if (entry) openChatContextMenu(pt, entry);
    } else if (row.dataset.kind === 'char') {
        openCharContextMenu(pt, Number(row.dataset.idx));
    } else if (row.dataset.kind === 'group') {
        openGroupContextMenu(pt, row.dataset.gid);
    }
}

function openCharContextMenu(anchor, idx) {
    const ch = (ctx().characters || [])[idx];
    if (!ch) return;
    const align = anchor instanceof Element ? 'end' : 'start';
    openMenu(anchor, [
        {
            label: '管理标签…',
            icon: 'tag',
            onSelect: () => openTagPicker({ avatar: ch.avatar, charName: ch.name || '未命名角色' }),
        },
        {
            label: '打开并编辑角色',
            icon: 'pencil',
            onSelect: async () => {
                if (isCompact()) flag.set('stx-side-collapsed', true);
                await openCharacter(idx);
                await setInspector(true);
            },
        },
        { separator: true },
        {
            label: '删除角色卡…',
            icon: 'trash',
            danger: true,
            onSelect: async () => {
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
                try { render(true); } catch { /* non-fatal */ }
                refresh({ hold: false }).catch(() => {});
            },
        },
    ], { align });
}

function openGroupContextMenu(anchor, gid) {
    const g = (ctx().groups || []).find(x => String(x.id) === String(gid));
    if (!g) return;
    const align = anchor instanceof Element ? 'end' : 'start';
    openMenu(anchor, [
        {
            label: '打开并编辑群组',
            icon: 'pencil',
            onSelect: async () => {
                if (isCompact()) flag.set('stx-side-collapsed', true);
                await openGroup(gid);
                await setInspector(true);
            },
        },
        { separator: true },
        {
            label: '删除群组…',
            icon: 'trash',
            danger: true,
            onSelect: async () => {
                const ok = await confirmDialog({
                    title: '删除群组',
                    message: `确定要删除群组「${g.name || '未命名群组'}」吗？`,
                    confirmText: '删除',
                    danger: true,
                });
                if (!ok) return;
                try {
                    await deleteGroupEntry(gid);
                    toast('info', `已删除群组「${g.name || '未命名群组'}」`);
                    render();
                    await refresh({ hold: false });
                } catch (err) {
                    toast('error', `删除失败：${err?.message || err}`);
                }
            },
        },
    ], { align });
}

function openChatContextMenu(anchor, entry) {
    const pinned = isPinned(entry);
    const align = anchor instanceof Element ? 'end' : 'start';
    openMenu(anchor, [
        {
            label: pinned ? '取消置顶' : '置顶对话',
            icon: 'pin',
            onSelect: () => { setPinned(entry, !pinned); entry.pinned = !pinned; render(); },
        },
        {
            label: '重命名…',
            icon: 'pencil',
            onSelect: async () => {
                const next = await promptDialog({
                    title: '重命名对话',
                    defaultValue: stem(entry.file_name),
                    placeholder: '输入新的聊天文件名',
                    confirmText: '保存',
                });
                if (!next || next.trim() === stem(entry.file_name)) return;
                const clean = next.trim();
                const wasPinned = isPinned(entry);
                try {
                    await renameEntry(entry, clean);
                    if (wasPinned) {
                        setPinned(entry, false);
                        setPinned({ ...entry, file_name: `${clean}.jsonl` }, true);
                    }
                    toast('success', '已重命名对话');
                    await refresh({ hold: false });
                } catch (err) {
                    toast('error', `重命名失败：${err?.message || err}`);
                }
            },
        },
        { separator: true },
        {
            label: '删除对话',
            icon: 'trash',
            danger: true,
            onSelect: async () => {
                const ok = await confirmDialog({
                    title: '删除对话',
                    message: `确定要删除「${entry.displayName || entry.name}」的该聊天记录吗？删除后无法恢复。`,
                    confirmText: '删除',
                    danger: true,
                });
                if (!ok) return;
                try {
                    await deleteEntry(entry);
                    toast('info', '已删除对话');
                    await refresh({ hold: false });
                } catch (err) {
                    toast('error', `删除失败：${err?.message || err}`);
                }
            },
        },
    ], { align });
}

export function updateFooter() {
    if (!root || !rail) return;
    const c = ctx();
    const status = onlineStatus();
    const online = status && status !== 'no_connection';
    let model = '';
    try { model = String(c.getChatCompletionModel?.() || '').trim(); } catch { /* ignore */ }
    const connBtn = root.querySelector('.stx-conn');
    connBtn.classList.toggle('is-online', !!online);
    connBtn.querySelector('.stx-conn-text').textContent = model || (online ? String(status) : '未连接 API（点此配置）');

    const pImg = root.querySelector('.stx-persona-btn img');
    const pSrc = personaAvatar();
    if (pImg.getAttribute('src') !== pSrc) pImg.src = pSrc;
    root.querySelector('.stx-persona-name').textContent = c.name1 || '用户';

    const schemeBtn = rail.querySelector('[data-rail="scheme"]');
    if (schemeBtn) {
        const isLight = document.body.dataset.stxScheme === 'light';
        schemeBtn.innerHTML = icon(isLight ? 'moon' : 'sun', 17);
        schemeBtn.title = isLight ? '切换到深色模式' : '切换到浅色模式';
    }
}
