// SlateTavern UI · Character Tags Bridge & Modern Tag Picker Sheet.
// 100% compatible with SillyTavern native `tags` & `tag_map` (`tags.js` / `ctx()`).
// Replaces ST's legacy jQuery UI autocomplete dropdown with a clean bottom-sheet / modal
// that never pops the mobile keyboard unexpectedly and never drifts on scroll.

import { icon } from './icons.js';
import { ctx, h, guard, toast, getStTags } from './util.js';

const listeners = new Set();
let pickerDim = null;
let pickerCleanup = null;

function rawTags() {
    const mod = getStTags();
    if (Array.isArray(mod.tags)) return mod.tags;
    const c = ctx();
    return Array.isArray(c.tags) ? c.tags : [];
}

function rawTagMap() {
    const mod = getStTags();
    if (mod.tag_map && typeof mod.tag_map === 'object') return mod.tag_map;
    const c = ctx();
    return c.tagMap && typeof c.tagMap === 'object' ? c.tagMap : {};
}

export function onTagsChanged(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
}

function emitTagsChanged(avatar) {
    for (const fn of listeners) {
        try { fn(avatar); } catch { /* ignore */ }
    }
}

/** Return resolved tag objects for a character avatar (or group id). */
export function getCharTags(avatar) {
    if (!avatar) return [];
    const ids = rawTagMap()[avatar];
    if (!Array.isArray(ids) || !ids.length) return [];
    const byId = new Map();
    for (const t of rawTags()) {
        if (t && t.id != null) byId.set(String(t.id), t);
    }
    const out = [];
    const seen = new Set();
    for (const id of ids) {
        const key = String(id);
        if (seen.has(key)) continue;
        const t = byId.get(key);
        if (t && String(t.name || '').trim()) {
            seen.add(key);
            out.push(t);
        }
    }
    return out;
}

/** Return all tags sorted by usage frequency across current characters (desc), then name. */
export function getAllTagsWithCounts() {
    const tags = rawTags();
    const map = rawTagMap();
    const chars = ctx().characters || [];
    const counts = new Map();

    for (const ch of chars) {
        if (!ch?.avatar) continue;
        const ids = map[ch.avatar];
        if (!Array.isArray(ids)) continue;
        const uniq = new Set(ids.map(String));
        for (const id of uniq) counts.set(id, (counts.get(id) || 0) + 1);
    }

    return tags
        .filter(t => t && t.id != null && String(t.name || '').trim())
        .map(t => ({ tag: t, count: counts.get(String(t.id)) || 0 }))
        .sort((a, b) => (b.count - a.count) || String(a.tag.name).localeCompare(String(b.tag.name), 'zh-CN'));
}

function syncNativeTags(avatar) {
    const mod = getStTags();
    try { mod.printTagsList?.(avatar); } catch { /* ignore */ }
    try { ctx().saveSettingsDebounced?.(); } catch { /* ignore */ }
    emitTagsChanged(avatar);
}

export function bindTagToChar(avatar, tagObj) {
    if (!avatar || !tagObj) return false;
    const mod = getStTags();
    const map = rawTagMap();
    const cur = Array.isArray(map[avatar]) ? map[avatar] : (map[avatar] = []);
    if (cur.some(id => String(id) === String(tagObj.id))) return false;
    if (typeof mod.addTagToMap === 'function') {
        try {
            mod.addTagToMap(avatar, tagObj);
        } catch {
            cur.push(tagObj.id);
        }
    } else {
        cur.push(tagObj.id);
    }
    syncNativeTags(avatar);
    return true;
}

export function unbindTagFromChar(avatar, tagObj) {
    if (!avatar || !tagObj) return false;
    const mod = getStTags();
    const map = rawTagMap();
    const cur = Array.isArray(map[avatar]) ? map[avatar] : [];
    const idx = cur.findIndex(id => String(id) === String(tagObj.id));
    if (idx < 0) return false;
    if (typeof mod.removeTagFromMap === 'function') {
        try {
            mod.removeTagFromMap(avatar, tagObj);
        } catch {
            cur.splice(idx, 1);
        }
    } else {
        cur.splice(idx, 1);
    }
    syncNativeTags(avatar);
    return true;
}

export function toggleTagOnChar(avatar, tagObj) {
    if (!avatar || !tagObj) return false;
    const map = rawTagMap();
    const cur = Array.isArray(map[avatar]) ? map[avatar] : [];
    const has = cur.some(id => String(id) === String(tagObj.id));
    return has ? !unbindTagFromChar(avatar, tagObj) : bindTagToChar(avatar, tagObj);
}

export function createAndBindTag(avatar, rawName) {
    const name = String(rawName || '').trim();
    if (!avatar || !name) return null;
    const lower = name.toLowerCase();
    const existing = rawTags().find(t => String(t?.name || '').trim().toLowerCase() === lower);
    if (existing) {
        bindTagToChar(avatar, existing);
        return existing;
    }

    const mod = getStTags();
    let created = null;
    if (typeof mod.createNewTag === 'function') {
        try { created = mod.createNewTag(name); } catch { created = null; }
    }
    if (!created) {
        const list = rawTags();
        created = {
            id: `${Date.now()}${Math.floor(Math.random() * 1000)}`,
            name,
            folder_type: 0,
            filter_state: 'UNDEFINED',
            color: '',
            color2: '',
        };
        list.push(created);
    }
    bindTagToChar(avatar, created);
    return created;
}

export function closeTagPicker() {
    pickerCleanup?.();
    pickerCleanup = null;
    pickerDim?.remove();
    pickerDim = null;
}

/** Modern mobile bottom-sheet / PC centered modal for managing a character's tags. */
export function openTagPicker({ avatar, charName = '', onChange } = {}) {
    closeTagPicker();
    if (!avatar) return;

    const dim = guard(h('div', 'stx-tag-picker-dim'));
    dim.id = 'stx-tag-picker-dim';
    const sheet = h('div', 'stx-tag-picker');
    sheet.id = 'stx-tag-picker';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', '管理标签');

    const head = h('div', 'stx-tp-head');
    const titleBox = h('div', 'stx-tp-title-box');
    titleBox.append(h('span', 'stx-tp-title', '管理标签'));
    if (charName) titleBox.append(h('span', 'stx-tp-sub', charName));
    const doneBtn = h('button', 'stx-tp-done', '完成');
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', closeTagPicker);
    head.append(titleBox, doneBtn);

    const searchWrap = h('div', 'stx-tp-search-wrap');
    searchWrap.innerHTML = icon('search', 14);
    const search = h('input', 'stx-tp-search');
    search.type = 'text';
    search.placeholder = '筛选或输入新标签名…';
    search.autocomplete = 'off';
    search.spellcheck = false;
    searchWrap.append(search);

    const createRow = h('button', 'stx-tp-create');
    createRow.type = 'button';
    createRow.hidden = true;

    const body = h('div', 'stx-tp-body');

    let query = '';

    const notify = () => {
        try { onChange?.(); } catch { /* ignore */ }
    };

    const renderBody = () => {
        const q = query.trim();
        const ql = q.toLowerCase();
        const assigned = getCharTags(avatar);
        const assignedIds = new Set(assigned.map(t => String(t.id)));
        const all = getAllTagsWithCounts();

        const exactExists = q && all.some(x => String(x.tag.name).trim().toLowerCase() === ql);
        if (q && !exactExists) {
            createRow.hidden = false;
            createRow.innerHTML = `${icon('plus', 14)}<span>新建并添加「<b></b>」</span>`;
            createRow.querySelector('b').textContent = q;
        } else {
            createRow.hidden = true;
        }

        const frag = document.createDocumentFragment();

        // 1. Assigned tags section
        const assignedSec = h('div', 'stx-tp-sec');
        assignedSec.append(h('div', 'stx-tp-sec-label', `已添加 (${assigned.length})`));
        if (assigned.length) {
            const chips = h('div', 'stx-tp-chips');
            for (const t of assigned) {
                const chip = h('button', 'stx-tp-chip is-selected');
                chip.type = 'button';
                chip.innerHTML = `<span class="stx-tp-chip-txt"></span>${icon('x', 12, 'stx-tp-chip-ic')}`;
                chip.querySelector('.stx-tp-chip-txt').textContent = t.name;
                chip.title = `移除标签「${t.name}」`;
                chip.addEventListener('click', () => {
                    unbindTagFromChar(avatar, t);
                    renderBody();
                    notify();
                });
                chips.append(chip);
            }
            assignedSec.append(chips);
        } else {
            assignedSec.append(h('div', 'stx-tp-empty', '暂未添加标签，点下方标签即可添加'));
        }
        frag.append(assignedSec);

        // 2. All existing tags section
        const filtered = ql
            ? all.filter(x => String(x.tag.name).toLowerCase().includes(ql))
            : all;

        const allSec = h('div', 'stx-tp-sec');
        allSec.append(h('div', 'stx-tp-sec-label', ql ? `匹配标签 (${filtered.length})` : `全部标签 (${all.length})`));
        if (filtered.length) {
            const chips = h('div', 'stx-tp-chips');
            for (const { tag: t, count } of filtered) {
                const isOn = assignedIds.has(String(t.id));
                const chip = h('button', `stx-tp-chip${isOn ? ' is-selected' : ''}`);
                chip.type = 'button';
                chip.setAttribute('aria-pressed', String(isOn));
                chip.innerHTML = `${isOn ? icon('check', 12, 'stx-tp-chip-ic') : ''}<span class="stx-tp-chip-txt"></span>${count > 0 ? `<span class="stx-tp-chip-cnt">${count}</span>` : ''}`;
                chip.querySelector('.stx-tp-chip-txt').textContent = t.name;
                chip.addEventListener('click', () => {
                    toggleTagOnChar(avatar, t);
                    renderBody();
                    notify();
                });
                chips.append(chip);
            }
            allSec.append(chips);
        } else if (!q) {
            allSec.append(h('div', 'stx-tp-empty', '还没有创建过任何标签，在上方输入名称即可新建'));
        } else {
            allSec.append(h('div', 'stx-tp-empty', '没有匹配的已有标签，点击上方即可新建'));
        }
        frag.append(allSec);

        body.replaceChildren(frag);
    };

    createRow.addEventListener('click', () => {
        const name = query.trim();
        if (!name) return;
        const created = createAndBindTag(avatar, name);
        if (created) {
            toast('success', `已添加标签「${created.name}」`);
            query = '';
            search.value = '';
            renderBody();
            notify();
        }
    });

    search.addEventListener('input', () => {
        query = search.value;
        renderBody();
    });
    search.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            const q = query.trim();
            if (!q) return;
            const created = createAndBindTag(avatar, q);
            if (created) {
                query = '';
                search.value = '';
                renderBody();
                notify();
            }
        }
    });

    sheet.append(head, searchWrap, createRow, body);
    dim.append(sheet);
    document.body.append(dim);
    pickerDim = dim;

    const onKey = e => {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeTagPicker();
        }
    };
    const onDimClick = e => {
        if (e.target === dim) closeTagPicker();
    };
    dim.addEventListener('click', onDimClick);
    document.addEventListener('keydown', onKey, true);
    pickerCleanup = () => {
        dim.removeEventListener('click', onDimClick);
        document.removeEventListener('keydown', onKey, true);
    };

    // Intentionally do NOT auto-focus search input so mobile soft keyboard stays closed
    renderBody();
}
