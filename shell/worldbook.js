// SlateTavern UI · World Info (#WorldInfo) Layout & UX Enhancements.
// - Adds an organized overflow menu (`操作`) for secondary World Info toolbar actions.
// - Replaces cryptic emoji labels on each entry's strategy dropdown (触发策略)
//   with crisp Chinese labels (常驻 / 关键词 / 向量) & semantic icon tinting.
// - Adds mobile-friendly collapsible Active Books disclosure & single-row collapsed
//   entry summaries + entry overflow menu (`…`) without moving native ST form fields.
// - Strictly non-destructive: all injected nodes and labels are restored on unmount.

import { icon } from './icons.js';
import { openMenu, closeMenu } from './menu.js';
import { promptDialog } from './dialog.js';
import { ctx, h, guard, isPhone, closeSelect2s } from './util.js';

let cleanup = null;
let mountedWi = null;
let mountedList = null;
let flushEntriesFn = null;
let pickerDim = null;
let disposePicker = null;
let editorRetry = 0;

function cancelEditorRetry() {
    if (!editorRetry) return;
    clearTimeout(editorRetry);
    editorRetry = 0;
}

export function isWorldPickerOpen() {
    return !!pickerDim;
}

export function closeWorldPicker() {
    cancelEditorRetry();
    disposePicker?.();
    disposePicker = null;
    pickerDim?.remove();
    pickerDim = null;
}

export function getCurrentContextWorldBook() {
    const c = ctx();
    if (!c) return '';
    if (c.characterId !== undefined && !c.groupId) {
        const ch = c.characters?.[c.characterId];
        const primary = String(ch?.data?.extensions?.world || '').trim();
        if (primary) return primary;
    }
    const chatBook = String(c.chatMetadata?.world_info || '').trim();
    if (chatBook) return chatBook;
    if (c.characterId !== undefined && !c.groupId) {
        const ch = c.characters?.[c.characterId];
        const avatar = ch?.avatar;
        const extra = c.worldInfoSettings?.charLore?.find?.(x => x?.name === avatar)?.extraBooks;
        if (Array.isArray(extra) && extra.length) {
            const first = String(extra[0] || '').trim();
            if (first) return first;
        }
    }
    return '';
}

export function selectEditorWorldBook(bookName, { retry = true } = {}) {
    cancelEditorRetry();
    const target = String(bookName || '').trim();
    if (!target) return false;
    const apply = () => {
        const sel = document.getElementById('world_editor_select');
        if (!sel) return false;
        const hit = Array.prototype.find.call(sel.options, o => o.value !== '' && o.textContent.trim() === target);
        if (!hit) return false;
        const list = document.getElementById('world_popup_entries_list');
        if (sel.value !== hit.value || !list?.children.length) {
            sel.value = hit.value;
            triggerSelectChange(sel);
        }
        return true;
    };
    if (apply()) return true;
    if (retry) {
        const previous = document.getElementById('world_editor_select')?.value;
        editorRetry = setTimeout(() => {
            editorRetry = 0;
            const value = document.getElementById('world_editor_select')?.value;
            if (!value || value === previous) apply();
        }, 140);
    }
    return false;
}

export function openChatWorldPicker({ current = '', onSelect, onEdit } = {}) {
    showPicker(document.getElementById('world_editor_select'), {
        chat: true, title: '聊天世界书', current, onSelect, onEdit,
    });
}

function openWorldPicker(editorSelect, syncBtnLabel) {
    if (editorSelect) showPicker(editorSelect, { title: '选择要编辑的世界书', onChange: syncBtnLabel });
}

function triggerSelectChange(sel) {
    if (!sel) return;
    if (window.jQuery) window.jQuery(sel).trigger('change');
    else sel.dispatchEvent(new Event('change', { bubbles: true }));
}

function openMultiPicker(selectEl, options) {
    if (selectEl) showPicker(selectEl, { ...options, multi: true });
}

function showPicker(select, {
    title, placeholder = '搜索世界书…', emptyText = '没有匹配的世界书',
    chat = false, multi = false, current, onSelect, onEdit, onChange,
}) {
    closeSelect2s();
    closeWorldPicker();
    const dim = guard(h('div'));
    dim.id = 'stx-wb-picker-dim';
    dim.innerHTML = `
        <div id="stx-wb-picker" role="dialog" aria-modal="true">
            <div class="stx-wb-picker-head">
                <span class="stx-wb-picker-title"></span>
                <div class="stx-wb-picker-head-actions">
                    ${multi ? `<button type="button" class="stx-wb-picker-clear" data-picker-clear>清空</button>
                        <button type="button" class="stx-wb-picker-done" data-picker-close>完成</button>`
                        : `<button type="button" class="stx-wb-picker-clear" data-picker-edit hidden>去编辑</button>
                        <button type="button" class="stx-ib" data-picker-close aria-label="关闭">${icon('x', 17)}</button>`}
                </div>
            </div>
            <div class="stx-wb-picker-search-wrap">
                ${icon('search', 14)}
                <input type="text" class="stx-wb-picker-search" autocomplete="off" spellcheck="false">
            </div>
            <div class="stx-wb-picker-list"></div>
        </div>
    `;
    const dialog = dim.querySelector('#stx-wb-picker');
    dialog.classList.toggle('stx-wb-picker-multi', multi);
    dialog.setAttribute('aria-label', title);
    dim.querySelector('.stx-wb-picker-title').textContent = title;
    const list = dim.querySelector('.stx-wb-picker-list');
    const search = dim.querySelector('.stx-wb-picker-search');
    search.placeholder = placeholder;
    search.setAttribute('aria-label', placeholder);
    const clear = dim.querySelector('[data-picker-clear]');
    const empty = h('div', 'stx-empty-note', emptyText);
    const active = multi ? null : document.getElementById('world_info');
    const rows = new Map();
    const groups = [];
    const buttons = new Map();
    const selected = new Set();
    let needle = '';
    let scrollFrame = 0;

    // Only the native option list can invalidate this index. Typing keeps the
    // buttons, their checkmarks and the user's selection intact.
    function filter() {
        let count = 0;
        for (const group of groups) group.visible = false;
        for (const [btn, row] of rows) {
            const match = !needle || row.key.includes(needle);
            if (btn.hidden === match) btn.hidden = !match;
            if (!match) continue;
            if (row.group) row.group.visible = true;
            count++;
        }
        for (const group of groups) group.heading.hidden = !group.visible;
        empty.hidden = count > 0;
    }
    function updateFilter() {
        const next = search.value.trim().toLowerCase();
        if (needle === next) return;
        needle = next;
        filter();
        // Delay scrolling until the next paint to avoid a forced layout per input.
        cancelAnimationFrame(scrollFrame);
        scrollFrame = requestAnimationFrame(() => { list.scrollTop = 0; });
    }
    function mark(btn, selected) {
        btn.classList.toggle('is-selected', selected);
        btn.setAttribute('aria-pressed', String(selected));
        if (multi) {
            btn.firstElementChild.innerHTML = selected ? icon('check', 13) : '';
        } else if (selected) {
            const check = h('span', 'stx-wb-picker-check');
            check.innerHTML = icon('check', 16);
            btn.append(check);
        } else {
            btn.querySelector('.stx-wb-picker-check')?.remove();
        }
    }
    function syncSelection() {
        // Most multi-select changes touch only one row, even in a large library.
        for (const opt of selected) {
            if (opt.selected && select.contains(opt)) continue;
            selected.delete(opt);
            mark(buttons.get(opt), false);
        }
        for (const opt of select.selectedOptions) {
            if (selected.has(opt) || !buttons.has(opt)) continue;
            selected.add(opt);
            mark(buttons.get(opt), true);
        }
        if (clear) clear.hidden = !select.selectedOptions.length;
    }
    function build() {
        rows.clear();
        buttons.clear();
        selected.clear();
        groups.length = 0;
        const frag = document.createDocumentFragment();
        const seen = chat ? new Set() : null;
        const enabled = new Set(Array.from(active?.selectedOptions || [], o => o.value && o.textContent.trim()));
        function add(opt, group = null) {
            const label = opt?.textContent.trim() || '';
            if (multi && !label) return;
            if (chat && opt) {
                if (!opt.value || !label || seen.has(label)) return;
                seen.add(label);
            }
            const btn = h('button', 'stx-wb-picker-item');
            btn.type = 'button';
            let name = label;
            if (!multi && !opt?.value) {
                btn.classList.add('is-placeholder');
                name = chat ? (current ? '取消绑定（不使用聊天世界书）' : '未绑定（不使用聊天世界书）') : '不选择（清空）';
            }
            if (opt && opt.matches(':disabled')) btn.disabled = true;
            if (multi) btn.append(h('span', 'stx-wb-picker-box'));
            btn.append(h('span', 'stx-wb-picker-name', name));
            if (opt?.value && enabled.has(label)) btn.append(h('span', 'stx-wb-picker-tag', chat ? '全局已启用' : '已启用'));
            if (!chat) {
                buttons.set(opt, btn);
                if (opt.selected) selected.add(opt);
            }
            mark(btn, chat ? label === current : opt.selected);
            rows.set(btn, { opt, label, group, key: label.toLowerCase() });
            frag.append(btn);
        }
        if (chat) add(null);
        if (multi) {
            for (const el of select.children) {
                if (el.tagName !== 'OPTGROUP') continue;
                const group = el.label ? { heading: h('div', 'stx-wb-picker-group', el.label) } : null;
                if (group) {
                    groups.push(group);
                    frag.append(group.heading);
                }
                for (const opt of el.children) if (opt.tagName === 'OPTION') add(opt, group);
            }
            for (const el of select.children) if (el.tagName === 'OPTION') add(el);
        } else if (select) {
            for (const opt of select.options) add(opt);
        }
        frag.append(empty);
        if (clear) clear.hidden = !select.selectedOptions.length;
        filter();
        list.replaceChildren(frag);
    }

    list.addEventListener('click', e => {
        const btn = e.target.closest('.stx-wb-picker-item');
        const row = rows.get(btn);
        if (!row || btn.hidden || pickerDim !== dim) return;
        const { opt, label } = row;
        if (opt && (!select.isConnected || !select.contains(opt) || opt.matches(':disabled'))) return;
        if (chat) {
            closeWorldPicker();
            onSelect?.(label);
        } else if (multi) {
            opt.selected = !opt.selected;
            triggerSelectChange(select);
            syncSelection();
            onChange?.();
        } else {
            closeWorldPicker();
            if (select.value !== opt.value) {
                select.value = opt.value;
                triggerSelectChange(select);
            }
            onChange?.();
        }
    });
    clear?.addEventListener('click', () => {
        if (!select.isConnected || pickerDim !== dim) return;
        select.selectedIndex = -1;
        triggerSelectChange(select);
        syncSelection();
        onChange?.();
    });
    if (chat && current && typeof onEdit === 'function') {
        const edit = dim.querySelector('[data-picker-edit]');
        edit.hidden = false;
        edit.addEventListener('click', () => {
            closeWorldPicker();
            onEdit(current);
        });
    }
    dim.addEventListener('pointerdown', e => {
        if (e.target === dim) closeWorldPicker();
    });
    dim.querySelector('[data-picker-close]').addEventListener('click', closeWorldPicker);
    search.addEventListener('input', e => { if (!e.isComposing) updateFilter(); });
    search.addEventListener('compositionend', updateFilter);

    build();
    document.body.append(dim);
    pickerDim = dim;
    // Never focus the input automatically on mobile.
    if (!multi) scrollFrame = requestAnimationFrame(() => {
        list.querySelector('.is-selected')?.scrollIntoView({ block: 'center' });
    });
    const observer = new MutationObserver(build);
    const config = { childList: true, subtree: true, characterData: true, attributeFilter: ['value', 'label', 'selected', 'disabled'] };
    if (select) observer.observe(select, config);
    if (active) observer.observe(active, config);
    const $ = window.jQuery;
    const watch = (el, fn) => {
        if (!el) return;
        if ($) {
            $(el).on('change.stxPicker', fn);
            return () => $(el).off('change.stxPicker', fn);
        }
        el.addEventListener('change', fn);
        return () => el.removeEventListener('change', fn);
    };
    const stopSelection = !chat && watch(select, syncSelection);
    const stopActive = watch(active, build);
    disposePicker = () => {
        cancelAnimationFrame(scrollFrame);
        observer.disconnect();
        if (stopSelection) stopSelection();
        stopActive?.();
    };
}

const STATE_LABELS = {
    constant: '常驻',
    normal: '关键词',
    vectorized: '向量',
};

function classifyOption(opt) {
    const v = String(opt.value || '').toLowerCase();
    const t = String(opt.textContent || '');
    if (v.includes('constant') || t.includes('🔵')) return 'constant';
    if (v.includes('vector') || t.includes('🔗')) return 'vectorized';
    if (v.includes('normal') || t.includes('🟢')) return 'normal';
    return null;
}

function entryKeywords(entry) {
    const picked = [...entry.querySelectorAll('select[name="key"] option:checked')]
        .map(o => o.textContent.trim());
    const typed = entry.querySelector('textarea[name="key"]')?.value || '';
    return (picked.length ? picked : typed.split(','))
        .map(s => s.trim())
        .filter(Boolean)
        .join(', ');
}

export function ensureMounted() {
    if (mountedWi?.isConnected && mountedList?.isConnected && mountedWi.classList.contains('stx-wb-enhanced')) {
        // The observer tracks changes even while hidden. No DOM scan on clean tab switches.
        flushEntriesFn?.();
        return;
    }
    mount();
}

export function mount() {
    unmount();
    const wi = document.getElementById('WorldInfo');
    const list = document.getElementById('world_popup_entries_list');
    if (!wi || !list) {
        // SillyTavern may render #world_popup / #world_popup_entries_list asynchronously after extension boot;
        // watch until it appears so World Info enhancement always mounts reliably.
        const waitRoot = wi || document.getElementById('top-settings-holder') || document.body;
        if (!waitRoot) return;
        const waitMo = new MutationObserver(() => {
            if (document.getElementById('WorldInfo') && document.getElementById('world_popup_entries_list')) {
                waitMo.disconnect();
                mount();
            }
        });
        waitMo.observe(waitRoot, { childList: true, subtree: true });
        cleanup = () => waitMo.disconnect();
        return;
    }

    mountedWi = wi;
    mountedList = list;
    wi.classList.add('stx-wb-enhanced');

    // Clean caption for Global Activation Settings collapsible drawer
    const relabels = [
        [document.querySelector('#wiTopBlock .inline-drawer-header [data-i18n="Click to expand"]'), '全局激活设置'],
    ].filter(([n]) => n).map(([node, text]) => {
        const orig = node.textContent;
        node.textContent = text;
        return { node, orig, text };
    });

    // 1. Toolbar Overflow Menu (`操作`) + Mobile Themed Picker Button next to #world_editor_select
    const editorSelect = document.getElementById('world_editor_select');
    const toolbar = editorSelect?.parentElement;
    let moreBtn = null;
    let selectCtl = null;
    if (toolbar && editorSelect) {
        const pickBtn = guard(h('button', 'stx-wb-select-btn'));
        pickBtn.type = 'button';
        pickBtn.setAttribute('aria-haspopup', 'dialog');
        pickBtn.innerHTML = `<span class="stx-wb-select-text"></span>${icon('chevron-down', 15, 'stx-wb-select-chev')}`;
        const pickText = pickBtn.querySelector('.stx-wb-select-text');
        const syncPickLabel = () => {
            const opt = editorSelect.selectedOptions?.[0] || editorSelect.options?.[editorSelect.selectedIndex];
            const isEmpty = !editorSelect.value;
            const txt = opt ? opt.textContent.trim() : '选择以编辑';
            pickText.textContent = isEmpty ? '选择以编辑…' : txt;
            pickBtn.classList.toggle('is-placeholder', isEmpty);
        };
        const onPickClick = () => openWorldPicker(editorSelect, syncPickLabel);
        pickBtn.addEventListener('click', onPickClick);
        editorSelect.after(pickBtn);

        let selRaf = 0;
        const scheduleSelLabel = () => {
            if (selRaf) return;
            selRaf = requestAnimationFrame(() => { selRaf = 0; syncPickLabel(); });
        };
        const onEditorChange = () => {
            cancelEditorRetry();
            scheduleSelLabel();
        };
        const $ = window.jQuery;
        if ($) $(editorSelect).on('change.stxwb', onEditorChange);
        else editorSelect.addEventListener('change', onEditorChange);
        const selMo = new MutationObserver(scheduleSelLabel);
        selMo.observe(editorSelect, { childList: true, subtree: true, attributes: true, attributeFilter: ['selected'] });
        syncPickLabel();
        selectCtl = () => {
            cancelAnimationFrame(selRaf);
            selMo.disconnect();
            if ($) $(editorSelect).off('.stxwb');
            else editorSelect.removeEventListener('change', onEditorChange);
            pickBtn.removeEventListener('click', onPickClick);
            pickBtn.remove();
        };

        moreBtn = guard(h('button', 'stx-wb-more', '操作'));
        moreBtn.type = 'button';
        moreBtn.setAttribute('aria-haspopup', 'menu');
        moreBtn.innerHTML = `<span>操作</span>${icon('chevron-down', 13)}`;
        moreBtn.addEventListener('click', () => {
            const selected = !!document.getElementById('world_editor_select')?.value;
            const actions = [
                ['world_create_button', '新建世界书', 'plus', false],
                ['world_import_button', '导入世界书', 'download', false],
                ['world_popup_export', '导出世界书', 'upload', true],
                ['world_popup_name_button', '重命名', 'pencil', true],
                ['world_duplicate', '复制世界书', 'copy', true],
                { sep: true },
                ['OpenAllWIEntries', '展开全部条目', 'chevron-down', true],
                ['CloseAllWIEntries', '收起全部条目', 'chevron-up', true],
                ['world_backfill_memos', '用关键词补全标题', 'pencil', true],
                ['world_apply_current_sorting', '应用当前排序为顺序', 'arrow-down-up', true],
                ['world_refresh', '刷新条目列表', 'refresh', true],
                { sep: true },
                ['world_popup_delete', '删除世界书', 'trash', true],
            ];
            openMenu(moreBtn, actions.map(a => {
                if (a.sep) return { separator: true };
                const [id, label, glyph, needSel] = a;
                const el = document.getElementById(id);
                return {
                    label,
                    icon: glyph,
                    danger: id === 'world_popup_delete',
                    disabled: !el || (needSel && !selected),
                    onSelect: () => el?.click(),
                };
            }), { align: 'end', id: 'stx-wb-menu' });
        });
        toolbar.append(moreBtn);
    }

    // 2. Mobile Disclosure Row for Active Books (#WIMultiSelector) + Deferred Keyboard Search
    const selector = document.getElementById('WIMultiSelector');
    const books = document.getElementById('world_info');
    let activeCtl = null;
    if (selector && books) {
        const btn = guard(h('button', 'stx-wi-active'));
        btn.type = 'button';
        btn.setAttribute('aria-expanded', 'false');
        btn.setAttribute('aria-controls', 'world_info');
        btn.innerHTML = `<span class="stx-wi-active-label">启用的世界书</span>`
            + `<span class="stx-wi-active-val"><span class="stx-wi-active-name"></span><span class="stx-wi-active-count"></span>${icon('chevron-right', 14, 'stx-wi-active-chev')}</span>`;
        const nameEl = btn.querySelector('.stx-wi-active-name');
        const countEl = btn.querySelector('.stx-wi-active-count');
        const chipsEl = guard(h('div', 'stx-wi-active-chips'));
        chipsEl.hidden = true;
        let lastChipsSig = '';

        let dropdownOpen = false;
        let dropdownOpenAt = 0;
        let searchUnlocked = false;

        const getSearchField = () => selector.querySelector('.select2-search__field');
        let lockedField = null;
        let original = null;
        let blurFrame = 0;
        let blurTimer = 0;
        const cancelBlur = () => {
            cancelAnimationFrame(blurFrame);
            clearTimeout(blurTimer);
        };
        const restoreField = () => {
            if (!lockedField) return;
            for (const [key, value] of original) {
                if (value === null) lockedField.removeAttribute(key);
                else lockedField.setAttribute(key, value);
            }
            lockedField = null;
        };
        const syncSearchLock = () => {
            const field = getSearchField();
            if (field !== lockedField) {
                restoreField();
                lockedField = field;
                if (field) original = ['readonly', 'inputmode', 'placeholder'].map(key => [key, field.getAttribute(key)]);
            }
            if (!field) return;
            if (isPhone() && !searchUnlocked) {
                field.readOnly = true;
                field.setAttribute('inputmode', 'none');
                field.setAttribute('placeholder', dropdownOpen ? '再次点击此处搜索…' : '点击选择世界书…');
            } else {
                field.readOnly = false;
                field.removeAttribute('inputmode');
                field.setAttribute('placeholder', searchUnlocked ? '输入关键词搜索…' : '搜索或添加世界书…');
            }
        };
        const unlockSearch = () => {
            cancelBlur();
            searchUnlocked = true;
            syncSearchLock();
            getSearchField()?.focus();
        };

        const onSelectorPointerDown = e => {
            if (!isPhone()) return;
            const field = e.target.closest?.('.select2-search__field');
            if (!field) return;
            if (dropdownOpen && !searchUnlocked && Date.now() - dropdownOpenAt > 260) {
                // Second tap while dropdown is open: unlock keyboard for searching without closing dropdown
                e.stopPropagation();
                unlockSearch();
            } else if (!dropdownOpen) {
                // First tap: keep readOnly/inputmode=none so Select2 opens cleanly without popping up keyboard
                searchUnlocked = false;
                syncSearchLock();
            }
        };
        selector.addEventListener('pointerdown', onSelectorPointerDown, true);

        const onS2Open = () => {
            cancelBlur();
            dropdownOpen = true;
            dropdownOpenAt = Date.now();
            searchUnlocked = false;
            syncSearchLock();
            if (isPhone()) {
                // Prevent Select2's async auto-focus from summoning the Android soft keyboard
                const blurField = () => {
                    if (!searchUnlocked) getSearchField()?.blur();
                };
                blurField();
                blurFrame = requestAnimationFrame(blurField);
                blurTimer = setTimeout(blurField, 40);
            }
        };
        const onS2Close = () => {
            cancelBlur();
            dropdownOpen = false;
            searchUnlocked = false;
            syncSearchLock();
            getSearchField()?.blur();
        };

        const updateActive = () => {
            const chosenOpts = [...(books.selectedOptions || [])].filter(o => o.value !== '');
            const chosen = chosenOpts.map(o => o.textContent.trim());
            const name = chosen.length ? '' : (Array.prototype.some.call(books.options, o => o.value !== '') ? '未启用' : '暂无世界书');
            const count = chosen.length ? `${chosen.length} 本` : '';
            if (nameEl.textContent !== name) nameEl.textContent = name;
            nameEl.hidden = chosen.length > 0;
            if (countEl.textContent !== count) countEl.textContent = count;
            countEl.hidden = !count;
            btn.classList.toggle('is-empty', !chosen.length);

            const sig = chosenOpts.map(o => `${o.value}\0${o.textContent.trim()}`).join('\x1f');
            if (sig !== lastChipsSig) {
                lastChipsSig = sig;
                chipsEl.hidden = !chosenOpts.length;
                if (!chosenOpts.length) {
                    chipsEl.replaceChildren();
                } else {
                    const frag = document.createDocumentFragment();
                    for (const opt of chosenOpts) {
                        const label = opt.textContent.trim();
                        const chip = h('span', 'stx-wi-chip');
                        chip.append(h('span', 'stx-wi-chip-text', label));
                        const rm = h('button', 'stx-wi-chip-rm');
                        rm.type = 'button';
                        rm.setAttribute('aria-label', `取消启用 ${label}`);
                        rm.innerHTML = icon('x', 12);
                        rm.addEventListener('click', e => {
                            e.stopPropagation();
                            if (!books.isConnected || !books.contains(opt)) return;
                            opt.selected = false;
                            triggerSelectChange(books);
                            updateActive();
                        });
                        chip.append(rm);
                        frag.append(chip);
                    }
                    chipsEl.replaceChildren(frag);
                }
            }
            syncSearchLock();
        };
        const toggleActive = () => {
            if (isPhone()) {
                selector.classList.remove('stx-wi-active-open');
                btn.setAttribute('aria-expanded', 'false');
                openMultiPicker(books, {
                    title: '启用的世界书',
                    placeholder: '搜索世界书…',
                    emptyText: '没有匹配的世界书',
                    onChange: updateActive,
                });
                return;
            }
            const open = !selector.classList.contains('stx-wi-active-open');
            selector.classList.toggle('stx-wi-active-open', open);
            btn.setAttribute('aria-expanded', String(open));
            if (!open) closeSelect2s();
            else syncSearchLock();
        };
        btn.addEventListener('click', toggleActive);
        selector.prepend(btn, chipsEl);
        const lockFrame = requestAnimationFrame(syncSearchLock);
        let activeRaf = 0;
        const scheduleActive = () => {
            if (activeRaf) return;
            activeRaf = requestAnimationFrame(() => { activeRaf = 0; updateActive(); });
        };
        const $ = window.jQuery;
        if ($) {
            $(books).on('change.stxwb input.stxwb select2:select.stxwb select2:unselect.stxwb select2:clear.stxwb', scheduleActive);
            $(books).on('select2:open.stxwb', onS2Open);
            $(books).on('select2:close.stxwb', onS2Close);
        } else {
            books.addEventListener('change', scheduleActive);
            books.addEventListener('input', scheduleActive);
        }
        const activeMo = new MutationObserver(scheduleActive);
        activeMo.observe(books, { childList: true, subtree: true, attributes: true, attributeFilter: ['selected'] });
        updateActive();
        activeCtl = () => {
            cancelAnimationFrame(lockFrame);
            cancelAnimationFrame(activeRaf);
            cancelBlur();
            restoreField();
            selector.removeEventListener('pointerdown', onSelectorPointerDown, true);
            activeMo.disconnect();
            if ($) $(books).off('.stxwb');
            else {
                books.removeEventListener('change', scheduleActive);
                books.removeEventListener('input', scheduleActive);
            }
            btn.removeEventListener('click', toggleActive);
            btn.remove();
            chipsEl.remove();
            selector.classList.remove('stx-wi-active-open');
        };
    }

    // 3. Per-entry Strategy Labels + Mobile Collapsed Summary Rows + Entry Overflow Menu + Collapsible Filters
    const originalLabels = new Map();
    const summaries = new Map();
    const captions = new Map();
    const filterCtls = new Map();
    const entryActions = [
        ['.move_entry_button', '移动或复制到…', 'chevron-right'],
        ['.duplicate_entry_button', '复制条目', 'copy'],
        ['.delete_entry_button', '删除条目', 'trash'],
    ];

    const removeSummary = s => {
        s.btn.removeEventListener('click', s.onOpen);
        s.openTitle?.removeEventListener('click', s.onCollapse);
        s.more.removeEventListener('click', s.onMore);
        s.btn.remove();
        s.openTitle?.remove();
        s.more.remove();
        for (const lb of s.labels || []) lb.remove();
    };
    let stopPin = null;
    const syncEntries = (only = null) => {
        const scope = only || list;
        if (!only) {
            for (const [opt] of originalLabels) if (!list.contains(opt)) originalLabels.delete(opt);
            for (const [entry, sum] of summaries) {
                if (list.contains(entry)) continue;
                removeSummary(sum);
                summaries.delete(entry);
            }
            for (const [cap] of captions) if (!list.contains(cap)) captions.delete(cap);
            for (const [entry] of filterCtls) if (!list.contains(entry)) filterCtls.delete(entry);
        }

        for (const cap of scope.querySelectorAll('.WIEntryHeaderTitleMobile')) {
            if (captions.has(cap) || cap.childElementCount) continue;
            const clean = cap.textContent.replace(/\s*[:：]\s*$/, '');
            if (clean !== cap.textContent) {
                captions.set(cap, { orig: cap.textContent, clean });
                cap.textContent = clean;
            }
        }

        for (const sel of scope.querySelectorAll('select[name="entryStateSelector"]')) {
            for (const opt of sel.options) {
                const kind = classifyOption(opt);
                if (!kind) continue;
                if (!originalLabels.has(opt)) originalLabels.set(opt, opt.textContent);
                if (opt.textContent !== STATE_LABELS[kind]) opt.textContent = STATE_LABELS[kind];
            }
            const activeOpt = sel.selectedOptions?.[0];
            const state = activeOpt ? (classifyOption(activeOpt) || 'normal') : 'normal';
            if (sel.dataset.stxState !== state) sel.dataset.stxState = state;
        }

        for (const entry of only ? [only] : list.querySelectorAll('.world_entry')) {
            const header = entry.querySelector('.wi-card-entry > .inline-drawer > .inline-drawer-header, .inline-drawer > .inline-drawer-header');
            const toggle = header?.querySelector('.inline-drawer-toggle');
            const controls = header?.querySelector('.world_entry_thin_controls');
            if (!toggle || !controls) continue;

            const isOpen = toggle.classList.contains('up');
            header.classList.toggle('stx-wi-open', isOpen);
            header.classList.toggle('stx-wi-closed', !isOpen);
            header.classList.add('stx-wi-has-sum');
            entry.classList.toggle('stx-wi-entry-open', isOpen);

            let sum = summaries.get(entry);
            if (sum && (sum.toggle !== toggle || !header.contains(sum.btn) || !controls.contains(sum.more))) {
                removeSummary(sum);
                summaries.delete(entry);
                sum = null;
            }
            if (!sum) {
                const btn = guard(h('button', 'stx-wi-summary'));
                btn.type = 'button';
                const title = h('span', 'stx-wi-summary-title');
                const badge = h('span', 'stx-wi-summary-status');
                const chev = h('span', 'stx-wi-summary-chev');
                chev.innerHTML = icon('chevron-right', 14);
                btn.append(title, badge, chev);
                const onOpen = e => {
                    e.stopPropagation();
                    const scroller = entry.closest('#WorldInfo, .drawer-content') || document.getElementById('WorldInfo');
                    const beforeTop = scroller ? entry.getBoundingClientRect().top : null;
                    toggle.click();
                    schedule(entry);
                    if (!scroller || beforeTop === null) return;

                    stopPin?.();
                    let frame = 0;
                    const stop = () => {
                        cancelAnimationFrame(frame);
                        scroller.removeEventListener('touchstart', stop);
                        scroller.removeEventListener('wheel', stop);
                        stopPin = null;
                    };
                    stopPin = stop;
                    scroller.addEventListener('touchstart', stop, { passive: true, once: true });
                    scroller.addEventListener('wheel', stop, { passive: true, once: true });
                    const startAt = performance.now();
                    const pinTop = () => {
                        if (!entry.isConnected || !wi.classList.contains('openDrawer')) return stop();
                        const delta = entry.getBoundingClientRect().top - beforeTop;
                        if (Math.abs(delta) > 1) scroller.scrollTop += delta;
                        if (performance.now() - startAt < 320) frame = requestAnimationFrame(pinTop);
                        else stop();
                    };
                    frame = requestAnimationFrame(pinTop);
                };
                btn.addEventListener('click', onOpen);

                const openTitle = guard(h('button', 'stx-wi-open-title'));
                openTitle.type = 'button';
                openTitle.setAttribute('aria-label', '收起条目');
                const openTitleText = h('span', 'stx-wi-open-title-text');
                openTitle.append(openTitleText);
                const onCollapse = e => {
                    e.stopPropagation();
                    toggle.click();
                    schedule(entry);
                };
                openTitle.addEventListener('click', onCollapse);

                const more = guard(h('button', 'stx-wi-entry-more'));
                more.type = 'button';
                more.setAttribute('aria-label', '条目操作');
                more.setAttribute('aria-haspopup', 'menu');
                more.innerHTML = icon('ellipsis', 16);
                const onMore = e => {
                    e.stopPropagation();
                    const commentEl = entry.querySelector('textarea[name="comment"]');
                    openMenu(more, [
                        {
                            label: '重命名条目',
                            icon: 'pencil',
                            disabled: !commentEl,
                            onSelect: async () => {
                                if (!commentEl) return;
                                const next = await promptDialog({
                                    title: '重命名条目',
                                    defaultValue: commentEl.value || '',
                                    placeholder: '输入条目标题或备注…',
                                });
                                if (next === null) return;
                                commentEl.value = next;
                                if (window.jQuery) window.jQuery(commentEl).trigger('input').trigger('change');
                                else {
                                    commentEl.dispatchEvent(new Event('input', { bubbles: true }));
                                    commentEl.dispatchEvent(new Event('change', { bubbles: true }));
                                }
                                schedule(entry);
                            },
                        },
                        { separator: true },
                        ...entryActions.map(([sel, label, glyph]) => ({
                            label,
                            icon: glyph,
                            danger: sel === '.delete_entry_button',
                            onSelect: () => header.querySelector(sel)?.click(),
                        })),
                    ], { align: 'end', id: 'stx-wi-entry-menu' });
                };
                more.addEventListener('click', onMore);

                const labels = [
                    guard(h('span', 'stx-wi-label stx-wi-label-on', '启用')),
                    guard(h('span', 'stx-wi-label stx-wi-label-type', '类型')),
                ];
                controls.append(openTitle, more, ...labels);
                header.append(btn);
                sum = { toggle, btn, title, badge, onOpen, openTitle, openTitleText, onCollapse, more, onMore, labels };
                summaries.set(entry, sum);
            }

            const memo = entry.querySelector('textarea[name="comment"]')?.value.trim() || '';
            const keys = memo ? '' : entryKeywords(entry);
            const name = memo || keys || (entry.getAttribute('uid') ? `条目 #${entry.getAttribute('uid')}` : '未命名条目');
            sum.title.classList.toggle('is-keys', !memo);
            sum.openTitleText.classList.toggle('is-keys', !memo);

            const disabled = !!entry.querySelector('[name="entryKillSwitch"].fa-toggle-off');
            const stateSel = entry.querySelector('select[name="entryStateSelector"]');
            const stateKind = disabled ? 'off' : (stateSel?.dataset.stxState || 'normal');
            const stateText = disabled ? '已停用' : (STATE_LABELS[stateKind] || '');

            if (sum.title.textContent !== name) sum.title.textContent = name;
            if (sum.openTitleText.textContent !== name) sum.openTitleText.textContent = name;
            if (sum.badge.textContent !== stateText) sum.badge.textContent = stateText;
            sum.badge.dataset.stxState = stateKind;
            sum.btn.classList.toggle('is-off', disabled);

            // Only hydrate Character Filter + Generation Triggers UI when the entry is actually expanded
            // (avoids scanning thousands of <option> nodes across 100+ collapsed entries on mobile!)
            if (!isOpen) continue;

            // Collapsible & modernized Character Filter + Generation Triggers section
            const charSel = entry.querySelector('select[name="characterFilter"]');
            const trigSel = entry.querySelector('select[name="triggers"]');
            const filterRow = charSel?.closest('.flexGap10') || trigSel?.closest('.flexGap10');
            if (filterRow) {
                let fc = filterCtls.get(entry);
                const stale = fc && (
                    fc.filterRow !== filterRow
                    || !fc.toggleBtn.isConnected
                    || (charSel && (fc.charSel !== charSel || !fc.charBox?.isConnected || !charSel.parentElement?.classList.contains('stx-wi-custom-picker')))
                    || (trigSel && (fc.trigSel !== trigSel || !fc.trigBox?.isConnected || !trigSel.parentElement?.classList.contains('stx-wi-custom-picker')))
                );
                let preserveOpen = false;
                if (stale) {
                    preserveOpen = fc.filterRow?.dataset?.stxWiFold === '0';
                    fc.toggleBtn.removeEventListener('click', fc.onToggle);
                    fc.toggleBtn.remove();
                    fc.charBox?.remove();
                    fc.trigBox?.remove();
                    fc = null;
                    filterCtls.delete(entry);
                }
                if (!fc) {
                    const toggleBtn = guard(h('button', 'stx-wi-filter-toggle'));
                    toggleBtn.type = 'button';
                    toggleBtn.setAttribute('aria-expanded', String(preserveOpen));
                    if (preserveOpen) toggleBtn.classList.add('is-open');
                    toggleBtn.innerHTML =
                        `<span class="stx-wi-filter-title">角色绑定与生成触发器</span>` +
                        `<span class="stx-wi-filter-meta"></span>` +
                        `<span class="stx-wi-filter-chev">${icon('chevron-down', 14)}</span>`;
                    const metaEl = toggleBtn.querySelector('.stx-wi-filter-meta');

                    filterRow.classList.add('stx-wi-filter-body');
                    filterRow.dataset.stxWiFold = preserveOpen ? '0' : '1';
                    filterRow.before(toggleBtn);

                    let charBox = null;
                    let charRange = null;
                    if (charSel && charSel.parentElement) {
                        charRange = charSel.parentElement;
                        charRange.classList.add('stx-wi-custom-picker');
                        charBox = guard(h('div', 'stx-wi-char-box'));
                        charRange.append(charBox);
                    }

                    let trigBox = null;
                    let trigRange = null;
                    if (trigSel && trigSel.parentElement) {
                        trigRange = trigSel.parentElement;
                        trigRange.classList.add('stx-wi-custom-picker');
                        trigBox = guard(h('div', 'stx-wi-trigger-chips'));
                        trigRange.append(trigBox);
                    }

                    const syncFilterUI = () => {
                        const excl = !!entry.querySelector('input[name="character_exclusion"]')?.checked;
                        const selChars = charSel ? [...charSel.selectedOptions] : [];
                        const selTrigs = trigSel ? [...trigSel.selectedOptions] : [];

                        const parts = [];
                        if (selChars.length) parts.push(`${excl ? '排除' : '绑定'} ${selChars.length} 项`);
                        if (selTrigs.length) parts.push(`触发器 ${selTrigs.length} 项`);
                        const metaText = parts.length ? parts.join(' · ') : '未设置';
                        if (metaEl.textContent !== metaText) metaEl.textContent = metaText;
                        metaEl.classList.toggle('is-active', parts.length > 0);

                        if (charBox && charSel) {
                            const sig = selChars.map(o => `${o.value}\u001f${o.textContent}`).join('\u001e') + `\u001d${excl ? 1 : 0}`;
                            if (charBox.dataset.stxSig !== sig) {
                                charBox.dataset.stxSig = sig;
                                const frag = document.createDocumentFragment();
                                if (selChars.length) {
                                    const strip = h('div', 'stx-wi-char-pills');
                                    for (const opt of selChars) {
                                        const pill = h('span', 'stx-wi-char-pill');
                                        if (excl) pill.classList.add('is-exclude');
                                        pill.append(h('span', 'stx-wi-char-pill-text', opt.textContent.trim()));
                                        const rm = h('button', 'stx-wi-char-pill-rm');
                                        rm.type = 'button';
                                        rm.setAttribute('aria-label', `移除 ${opt.textContent.trim()}`);
                                        rm.innerHTML = icon('x', 11);
                                        rm.addEventListener('click', ev => {
                                            ev.stopPropagation();
                                            opt.selected = false;
                                            triggerSelectChange(charSel);
                                            syncFilterUI();
                                        });
                                        pill.append(rm);
                                        strip.append(pill);
                                    }
                                    frag.append(strip);
                                } else {
                                    frag.append(h('div', 'stx-wi-char-empty', '未绑定，对所有角色生效'));
                                }
                                const addBtn = h('button', 'stx-wi-char-pick-btn');
                                addBtn.type = 'button';
                                addBtn.innerHTML = `${icon('plus', 13)}<span>${selChars.length ? '编辑角色或标签' : '选择角色或标签…'}</span>`;
                                addBtn.addEventListener('click', ev => {
                                    ev.stopPropagation();
                                    openMultiPicker(charSel, {
                                        title: '绑定到角色或标签',
                                        placeholder: '搜索角色或标签…',
                                        emptyText: '没有匹配的角色或标签',
                                        onChange: syncFilterUI,
                                    });
                                });
                                frag.append(addBtn);
                                charBox.replaceChildren(frag);
                            }
                        }

                        if (trigBox && trigSel) {
                            const opts = [...trigSel.options];
                            const sig = opts.map(o => `${o.value}:${o.selected ? 1 : 0}:${o.textContent}`).join('\u001e');
                            if (trigBox.dataset.stxSig !== sig) {
                                trigBox.dataset.stxSig = sig;
                                const frag = document.createDocumentFragment();
                                for (const opt of opts) {
                                    const label = opt.textContent.trim();
                                    if (!label) continue;
                                    const chip = h('button', 'stx-wi-chip');
                                    chip.type = 'button';
                                    chip.classList.toggle('is-selected', opt.selected);
                                    chip.setAttribute('aria-pressed', String(opt.selected));
                                    if (opt.selected) {
                                        const ck = h('span', 'stx-wi-chip-ck');
                                        ck.innerHTML = icon('check', 12);
                                        chip.append(ck);
                                    }
                                    chip.append(h('span', '', label));
                                    chip.addEventListener('click', ev => {
                                        ev.stopPropagation();
                                        opt.selected = !opt.selected;
                                        triggerSelectChange(trigSel);
                                        syncFilterUI();
                                    });
                                    frag.append(chip);
                                }
                                trigBox.replaceChildren(frag);
                            }
                        }
                    };

                    const onToggle = ev => {
                        ev.stopPropagation();
                        const folded = filterRow.dataset.stxWiFold !== '0';
                        filterRow.dataset.stxWiFold = folded ? '0' : '1';
                        toggleBtn.setAttribute('aria-expanded', String(folded));
                        toggleBtn.classList.toggle('is-open', folded);
                        if (folded) syncFilterUI();
                    };
                    toggleBtn.addEventListener('click', onToggle);

                    fc = { filterRow, toggleBtn, onToggle, charSel, charRange, charBox, trigSel, trigRange, trigBox, syncFilterUI };
                    filterCtls.set(entry, fc);
                }
                fc.syncFilterUI();
            }
        }
    };

    let raf = 0;
    const dirtyEntries = new Set();
    let listChanged = false;
    const flushEntries = () => {
        if (!wi.classList.contains('openDrawer')) return;
        if (listChanged) {
            listChanged = false;
            syncEntries();
        } else {
            for (const item of dirtyEntries) if (list.contains(item)) syncEntries(item);
        }
        dirtyEntries.clear();
    };
    const schedule = entry => {
        if (listChanged || !entry || !list.contains(entry) || mountedList !== list) return;
        dirtyEntries.add(entry);
        if (raf || !wi.classList.contains('openDrawer')) return;
        raf = requestAnimationFrame(() => {
            raf = 0;
            flushEntries();
        });
    };
    const own = '.stx-wi-summary, .stx-wi-open-title, .stx-wi-entry-more, .stx-wi-label, .stx-wi-filter-toggle, .stx-wi-char-box, .stx-wi-trigger-chips';
    const trackChanges = recs => {
        if (listChanged) return;
        for (const r of recs) {
            const target = r.target;
            if (r.type === 'attributes') {
                // Includes asynchronous native expand/collapse and bulk toggles.
                if (target.matches('.inline-drawer-toggle, [name="entryKillSwitch"]')) schedule(target.closest('.world_entry'));
                continue;
            }
            if (target.closest(own)) continue;
            if ([...r.addedNodes, ...r.removedNodes].every(n => n.matches?.(own))) continue;
            const entry = target.closest('.world_entry');
            if (entry) schedule(entry);
            else {
                // Page replacement or list reorder. Decorate before the next paint.
                dirtyEntries.clear();
                listChanged = true;
                break;
            }
        }
    };
    const mo = new MutationObserver(recs => {
        trackChanges(recs);
        if (listChanged) flushEntries();
    });
    mo.observe(list, { childList: true, subtree: true, attributeFilter: ['class'] });

    const onInput = e => {
        if (e.target.matches('textarea[name="comment"], textarea[name="key"]')) schedule(e.target.closest('.world_entry'));
    };
    const onChange = e => schedule(e.target.closest('.world_entry'));
    const onClick = e => {
        if (e.target.closest('.inline-drawer-toggle, .inline-drawer-header, .disable_entry')) onChange(e);
    };
    list.addEventListener('input', onInput, true);
    list.addEventListener('change', onChange, true);
    list.addEventListener('click', onClick, true);
    flushEntriesFn = () => {
        // A native drawer may be opened in the same task that populated its entries.
        trackChanges(mo.takeRecords());
        flushEntries();
    };
    syncEntries();

    cleanup = () => {
        mountedWi = null;
        mountedList = null;
        flushEntriesFn = null;
        if (document.getElementById('stx-wb-menu') || document.getElementById('stx-wi-entry-menu')) closeMenu();
        if (raf) cancelAnimationFrame(raf);
        stopPin?.();
        dirtyEntries.clear();
        raf = 0;
        mo.disconnect();
        list.removeEventListener('input', onInput, true);
        list.removeEventListener('change', onChange, true);
        list.removeEventListener('click', onClick, true);

        selectCtl?.();
        activeCtl?.();
        for (const sum of summaries.values()) removeSummary(sum);
        summaries.clear();
        for (const entry of list.querySelectorAll('.world_entry')) {
            entry.classList.remove('stx-wi-entry-open');
            const hEl = entry.querySelector('.inline-drawer-header');
            hEl?.classList.remove('stx-wi-open', 'stx-wi-closed', 'stx-wi-has-sum');
        }
        for (const fc of filterCtls.values()) {
            fc.toggleBtn.removeEventListener('click', fc.onToggle);
            fc.toggleBtn.remove();
            fc.filterRow.classList.remove('stx-wi-filter-body');
            delete fc.filterRow.dataset.stxWiFold;
            fc.charRange?.classList.remove('stx-wi-custom-picker');
            fc.charBox?.remove();
            fc.trigRange?.classList.remove('stx-wi-custom-picker');
            fc.trigBox?.remove();
        }
        filterCtls.clear();
        moreBtn?.remove();
        for (const { node, orig, text } of relabels) {
            if (node.textContent === text) node.textContent = orig;
        }
        for (const [cap, { orig, clean }] of captions) {
            if (cap.isConnected && cap.textContent === clean) cap.textContent = orig;
        }
        captions.clear();
        for (const [opt, orig] of originalLabels) {
            if (opt.isConnected) opt.textContent = orig;
        }
        originalLabels.clear();
        list.querySelectorAll('select[name="entryStateSelector"]').forEach(s => delete s.dataset.stxState);
        wi.classList.remove('stx-wb-enhanced');
    };
}

export function unmount() {
    closeWorldPicker();
    cleanup?.();
    cleanup = null;
}
