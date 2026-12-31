// SlateTavern UI · Character Tags Bridge, Modern Tag Picker & Global Tag Manager.
// 100% compatible with SillyTavern native `tags` & `tag_map` (`tags.js` / `ctx()`).
// - Reliably adds / removes character tags regardless of ST version differences.
// - Includes a built-in Global Tag Manager mode to create, rename, or permanently
//   delete tags across all characters.

import { icon } from './icons.js';
import { confirmDialog, promptDialog } from './dialog.js';
import { ctx, h, guard, toast, getStTags } from './util.js';

const listeners = new Set();
let pickerDim = null;
let unsubscribePicker = null;
const byTagName = new Intl.Collator('zh-CN');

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

function emitTagsChanged(avatar = '') {
    for (const fn of listeners) {
        try { fn(avatar); } catch { /* ignore */ }
    }
}

/** Build a reusable id -> tag lookup map for batch rendering (avoids O(N*M) maps). */
export function buildTagIndex(tags = rawTags()) {
    const byId = new Map();
    for (const t of tags) {
        if (t && t.id != null) byId.set(String(t.id), t);
    }
    return byId;
}

/** Return resolved tag objects for a character avatar (or group id). */
export function getCharTags(avatar, tagIndex = null, map = rawTagMap()) {
    if (!avatar) return [];
    const ids = map[avatar];
    if (!Array.isArray(ids) || !ids.length) return [];
    const byId = tagIndex || buildTagIndex();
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

// Resolve native tag IDs only once per character. Keep the snapshot local to a
// single render so imported cards and native in-place edits are visible immediately.
function collectTags(chars, byCharacter) {
    const tags = rawTags();
    const index = buildTagIndex(tags);
    const map = rawTagMap();
    const counts = new Map();
    chars.forEach((ch, idx) => {
        if (!ch) return;
        const assigned = getCharTags(ch.avatar, index, map);
        if (byCharacter) byCharacter[idx] = assigned;
        for (const tag of assigned) counts.set(tag, (counts.get(tag) || 0) + 1);
    });
    return tags
        .filter(t => t && t.id != null && String(t.name || '').trim())
        .map(tag => ({ tag, count: counts.get(tag) || 0 }))
        .sort((a, b) => (b.count - a.count) || byTagName.compare(a.tag.name, b.tag.name));
}

export function getAllTagsWithCounts() {
    return collectTags(ctx().characters || []);
}

export function getSidebarTags(chars) {
    const byCharacter = [];
    const used = collectTags(chars, byCharacter).filter(item => item.count > 0);
    return { used, byCharacter };
}

function syncNativeTags(avatar = '') {
    const mod = getStTags();
    try { if (avatar) mod.printTagsList?.(avatar); } catch { /* ignore */ }
    try { mod.printTagList?.(); } catch { /* ignore */ }
    try { ctx().saveSettingsDebounced?.(); } catch { /* ignore */ }
    emitTagsChanged(avatar);
}

export function bindTagToChar(avatar, tagObj) {
    if (!avatar || !tagObj) return false;
    const map = rawTagMap();
    const cur = Array.isArray(map[avatar]) ? map[avatar] : (map[avatar] = []);
    const targetId = String(tagObj.id);
    if (cur.some(id => String(id) === targetId)) return false;
    cur.push(tagObj.id);
    syncNativeTags(avatar);
    return true;
}

export function unbindTagFromChar(avatar, tagObj) {
    if (!avatar || !tagObj) return false;
    const map = rawTagMap();
    const cur = Array.isArray(map[avatar]) ? map[avatar] : [];
    const targetId = String(tagObj.id);
    let removed = false;
    for (let i = cur.length - 1; i >= 0; i--) {
        if (String(cur[i]) === targetId) {
            cur.splice(i, 1);
            removed = true;
        }
    }
    if (!removed) return false;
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

export function createTag(rawName) {
    const name = String(rawName || '').trim();
    if (!name) return null;
    const lower = name.toLowerCase();
    const existing = rawTags().find(t => String(t?.name || '').trim().toLowerCase() === lower);
    if (existing) return existing;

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
    syncNativeTags();
    return created;
}

export function createAndBindTag(avatar, rawName) {
    const tag = createTag(rawName);
    if (!tag) return null;
    if (avatar) bindTagToChar(avatar, tag);
    return tag;
}

export function renameTag(tagObj, rawName) {
    const next = String(rawName || '').trim();
    if (!tagObj || !next) return false;
    const lower = next.toLowerCase();
    const conflict = rawTags().find(t => t && String(t.id) !== String(tagObj.id) && String(t.name || '').trim().toLowerCase() === lower);
    if (conflict) {
        toast('warning', `标签「${conflict.name}」已存在`);
        return false;
    }
    tagObj.name = next;
    syncNativeTags();
    return true;
}

export function deleteTagGlobally(tagObj) {
    if (!tagObj) return false;
    const targetId = String(tagObj.id);
    const list = rawTags();
    let removed = false;
    for (let i = list.length - 1; i >= 0; i--) {
        if (list[i] && String(list[i].id) === targetId) {
            list.splice(i, 1);
            removed = true;
        }
    }
    const map = rawTagMap();
    for (const key of Object.keys(map)) {
        const arr = map[key];
        if (!Array.isArray(arr)) continue;
        for (let i = arr.length - 1; i >= 0; i--) {
            if (String(arr[i]) === targetId) arr.splice(i, 1);
        }
    }
    if (!removed) return false;
    const c = ctx();
    const activeAvatar = !c.groupId ? c.characters?.[c.characterId]?.avatar : '';
    syncNativeTags(activeAvatar || '');
    return true;
}

export function closeTagPicker() {
    if (!pickerDim) return false;
    unsubscribePicker?.();
    unsubscribePicker = null;
    pickerDim.remove();
    pickerDim = null;
    return true;
}

/** Open global tag manager directly (no specific character required). */
export function openTagManager({ onChange } = {}) {
    openTagPicker({ avatar: '', charName: '', manageOnly: true, onChange });
}

/** Modern mobile bottom-sheet / PC centered modal for character tagging & global tag management. */
export function openTagPicker({ avatar = '', charName = '', manageOnly = false, onChange } = {}) {
    closeTagPicker();
    if (!avatar && !manageOnly) return;

    let manageMode = !!manageOnly || !avatar;
    let query = '';
    let stale = false;

    const dim = guard(h('div', 'stx-tag-picker-dim'));
    dim.id = 'stx-tag-picker-dim';
    const sheet = h('div', 'stx-tag-picker');
    sheet.id = 'stx-tag-picker';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', '管理标签');

    const head = h('div', 'stx-tp-head');
    const titleBox = h('div', 'stx-tp-title-box');
    const titleEl = h('span', 'stx-tp-title', manageMode ? '管理全部标签' : '管理标签');
    const subEl = h('span', 'stx-tp-sub', manageMode ? '重命名或彻底删除已有标签' : (charName || ''));
    titleBox.append(titleEl, subEl);

    const headActs = h('div', 'stx-tp-head-acts');
    const modeBtn = h('button', 'stx-tp-ghost', manageMode ? '返回' : '管理全部');
    modeBtn.type = 'button';
    modeBtn.hidden = !!manageOnly || !avatar;

    const doneBtn = h('button', 'stx-tp-done', '完成');
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', closeTagPicker);
    headActs.append(modeBtn, doneBtn);
    head.append(titleBox, headActs);

    const searchWrap = h('div', 'stx-tp-search-wrap');
    searchWrap.innerHTML = icon('search', 14);
    const search = h('input', 'stx-tp-search');
    search.type = 'text';
    search.placeholder = manageMode ? '筛选或新建标签…' : '筛选或输入新标签名…';
    search.autocomplete = 'off';
    search.spellcheck = false;
    searchWrap.append(search);

    const createRow = h('button', 'stx-tp-create');
    createRow.type = 'button';
    createRow.hidden = true;

    const body = h('div', 'stx-tp-body');
    let scrolled = false;
    body.addEventListener('scroll', () => { scrolled = body.scrollTop > 0; }, { passive: true });

    const notify = () => {
        try { onChange?.(); } catch { /* ignore */ }
    };

    const syncHeader = () => {
        titleEl.textContent = manageMode ? '管理全部标签' : '管理标签';
        subEl.textContent = manageMode ? '重命名或彻底删除已有标签' : (charName || '');
        subEl.hidden = !subEl.textContent;
        modeBtn.textContent = manageMode ? '返回选择' : '管理全部';
        search.placeholder = manageMode ? '筛选或新建标签…' : '筛选或输入新标签名…';
    };

    // Filtering changes only the visible subset. Rebuild the counts and buttons
    // on open, mode changes and tag edits, never for each keystroke.
    let filterRows;
    const renderBody = () => {
        stale = false;
        syncHeader();
        const all = getAllTagsWithCounts();
        const frag = document.createDocumentFragment();
        const resultLabel = h('div', 'stx-tp-sec-label');
        const results = h('div', manageMode ? 'stx-tp-mgr-list' : 'stx-tp-chips');
        const empty = h('div', 'stx-tp-empty');
        const items = [];
        createRow.innerHTML = icon('plus', 14) + '<span>' +
            (manageMode ? '新建标签' : '新建并添加') + '「<b></b>」</span>';
        filterRows = () => {
            const q = query.trim();
            const key = q.toLowerCase();
            let matched = 0;
            let exact = false;
            for (const { name, node } of items) {
                if (key === name) exact = true;
                const hidden = !name.includes(key);
                if (!hidden) matched++;
                if (node.hidden !== hidden) node.hidden = hidden;
            }
            const hideCreate = !key || exact;
            if (createRow.hidden !== hideCreate) createRow.hidden = hideCreate;
            if (!createRow.hidden) createRow.querySelector('b').textContent = q;
            resultLabel.textContent = (key ? '匹配标签' : '全部标签') + ' (' + matched + ')';
            if (matched) empty.remove();
            else {
                empty.textContent = manageMode
                    ? (key ? '没有匹配的标签' : '还没有任何标签')
                    : (key ? '没有匹配的已有标签，点击上方即可新建' : '还没有创建过任何标签，在上方输入名称即可新建');
                if (!empty.parentNode) results.append(empty);
            }
        };

        if (manageMode) {
            for (const { tag: t, count } of all) {
                const row = h('div', 'stx-tp-mgr-row');
                const info = h('div', 'stx-tp-mgr-info');
                info.append(
                    h('span', 'stx-tp-mgr-name', t.name),
                    h('span', 'stx-tp-mgr-cnt', count > 0 ? `${count} 个角色` : '未使用'),
                );

                const acts = h('div', 'stx-tp-mgr-acts');
                const renBtn = h('button', 'stx-ib stx-tp-mgr-btn');
                renBtn.type = 'button';
                renBtn.title = '重命名标签';
                renBtn.innerHTML = icon('pencil', 14);
                renBtn.addEventListener('click', async () => {
                    const next = await promptDialog({
                        title: '重命名标签',
                        defaultValue: t.name,
                        placeholder: '输入新的标签名称',
                        confirmText: '保存',
                    });
                    if (!next || next.trim() === t.name) return;
                    if (renameTag(t, next)) {
                        toast('success', `已重命名为「${t.name}」`);
                        renderBody();
                        notify();
                    }
                });

                const delBtn = h('button', 'stx-ib stx-tp-mgr-btn is-danger');
                delBtn.type = 'button';
                delBtn.title = '彻底删除标签';
                delBtn.innerHTML = icon('trash', 14);
                delBtn.addEventListener('click', async () => {
                    const ok = await confirmDialog({
                        title: '删除标签',
                        message: count > 0
                            ? `确定要彻底删除标签「${t.name}」吗？它将同时从 ${count} 个角色上移除。`
                            : `确定要彻底删除标签「${t.name}」吗？`,
                        confirmText: '删除',
                        danger: true,
                    });
                    if (!ok) return;
                    if (deleteTagGlobally(t)) {
                        toast('info', `已删除标签「${t.name}」`);
                        renderBody();
                        notify();
                    }
                });

                acts.append(renBtn, delBtn);
                row.append(info, acts);
                items.push({ name: String(t.name).trim().toLowerCase(), node: row });
            }
        } else {
            // Character Tag Picker mode
            const assigned = getCharTags(avatar);
            const assignedIds = new Set(assigned.map(t => String(t.id)));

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

            for (const { tag: t, count } of all) {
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
                items.push({ name: String(t.name).trim().toLowerCase(), node: chip });
            }
        }
        const allSec = h('div', 'stx-tp-sec');
        for (const { node } of items) results.append(node);
        allSec.append(resultLabel, results);
        frag.append(allSec);
        filterRows();
        body.replaceChildren(frag);
    };

    modeBtn.addEventListener('click', () => {
        manageMode = !manageMode;
        renderBody();
    });

    const handleCreate = () => {
        const name = query.trim();
        if (!name) return;
        const created = manageMode ? createTag(name) : createAndBindTag(avatar, name);
        if (created) {
            toast('success', manageMode ? `已新建标签「${created.name}」` : `已添加标签「${created.name}」`);
            query = '';
            search.value = '';
            renderBody();
            notify();
        }
    };

    createRow.addEventListener('click', handleCreate);
    const updateFilter = () => {
        if (query === search.value) return;
        query = search.value;
        if (scrolled) {
            body.scrollTop = 0;
            scrolled = false;
        }
        if (stale) renderBody();
        else filterRows();
    };
    search.addEventListener('input', e => { if (!e.isComposing) updateFilter(); });
    search.addEventListener('compositionend', updateFilter);
    search.addEventListener('keydown', e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
            e.preventDefault();
            handleCreate();
        }
    });

    sheet.append(head, searchWrap, createRow, body);
    dim.append(sheet);
    document.body.append(dim);
    pickerDim = dim;
    unsubscribePicker = onTagsChanged(() => { stale = true; });

    dim.addEventListener('click', e => {
        if (e.target === dim) closeTagPicker();
    });

    // Intentionally do NOT auto-focus search input so mobile soft keyboard stays closed
    renderBody();
}
