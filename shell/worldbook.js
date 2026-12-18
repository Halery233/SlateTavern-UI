// SlateTavern UI · World Info (#WorldInfo) Layout & UX Enhancements.
// - Adds an organized overflow menu (`操作`) for secondary World Info toolbar actions.
// - Replaces cryptic emoji labels on each entry's strategy dropdown (触发策略)
//   with crisp Chinese labels (常驻 / 关键词 / 向量) & semantic icon tinting.
// - Adds mobile-friendly collapsible Active Books disclosure & single-row collapsed
//   entry summaries + entry overflow menu (`…`) without moving native ST form fields.
// - Strictly non-destructive: all injected nodes and labels are restored on unmount.

import { icon } from './icons.js';
import { openMenu, closeMenu } from './menu.js';
import { h, guard } from './util.js';

let cleanup = null;
let mountedWi = null;
let mountedList = null;
let syncEntriesFn = null;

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
        syncEntriesFn?.();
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

    // 1. Toolbar Overflow Menu (`操作`) next to #world_editor_select
    const toolbar = document.getElementById('world_editor_select')?.parentElement;
    let moreBtn = null;
    if (toolbar) {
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

    // 2. Mobile Disclosure Row for Active Books (#WIMultiSelector)
    const selector = document.getElementById('WIMultiSelector');
    const books = document.getElementById('world_info');
    let activeCtl = null;
    if (selector && books) {
        const btn = guard(h('button', 'stx-wi-active'));
        btn.type = 'button';
        btn.setAttribute('aria-expanded', 'true');
        btn.setAttribute('aria-controls', 'world_info');
        btn.innerHTML = `<span class="stx-wi-active-label">启用的世界书</span>`
            + `<span class="stx-wi-active-val"><span class="stx-wi-active-name"></span><span class="stx-wi-active-count"></span>${icon('chevron-right', 14, 'stx-wi-active-chev')}</span>`;
        const nameEl = btn.querySelector('.stx-wi-active-name');
        const countEl = btn.querySelector('.stx-wi-active-count');
        const ensurePlaceholder = () => {
            const field = selector.querySelector('.select2-search__field');
            if (field && !field.getAttribute('placeholder')) {
                field.setAttribute('placeholder', '搜索或添加世界书…');
            }
        };
        const updateActive = () => {
            const chosen = [...(books.selectedOptions || [])]
                .filter(o => o.value !== '')
                .map(o => o.textContent.trim());
            const hasAny = [...(books.options || [])].some(o => o.value !== '');
            const name = chosen[0] || (hasAny ? '未启用' : '暂无世界书');
            const count = chosen.length ? `${chosen.length} 本` : '';
            if (nameEl.textContent !== name) nameEl.textContent = name;
            if (countEl.textContent !== count) countEl.textContent = count;
            countEl.hidden = !count;
            btn.classList.toggle('is-empty', !chosen.length);
            ensurePlaceholder();
        };
        const toggleActive = () => {
            const open = !selector.classList.contains('stx-wi-active-open');
            selector.classList.toggle('stx-wi-active-open', open);
            btn.setAttribute('aria-expanded', String(open));
            if (open) ensurePlaceholder();
        };
        btn.addEventListener('click', toggleActive);
        selector.classList.add('stx-wi-active-open');
        selector.prepend(btn);
        requestAnimationFrame(ensurePlaceholder);
        const $ = window.jQuery;
        if ($) $(books).on('change.stxwb input.stxwb select2:select.stxwb select2:unselect.stxwb select2:clear.stxwb', updateActive);
        else {
            books.addEventListener('change', updateActive);
            books.addEventListener('input', updateActive);
        }
        const activeMo = new MutationObserver(updateActive);
        activeMo.observe(books, { childList: true, subtree: true, attributes: true, attributeFilter: ['selected'] });
        updateActive();
        activeCtl = { btn, toggleActive, updateActive, activeMo, $ };
    }

    // 3. Per-entry Strategy Labels + Mobile Collapsed Summary Rows + Entry Overflow Menu
    const originalLabels = new Map();
    const summaries = new Map();
    const captions = new Map();
    const entryActions = [
        ['.move_entry_button', '移动或复制到…', 'chevron-right'],
        ['.duplicate_entry_button', '复制条目', 'copy'],
        ['.delete_entry_button', '删除条目', 'trash'],
    ];

    const syncEntries = () => {
        for (const [opt] of originalLabels) if (!list.contains(opt)) originalLabels.delete(opt);
        for (const [entry] of summaries) if (!list.contains(entry)) summaries.delete(entry);
        for (const [cap] of captions) if (!list.contains(cap)) captions.delete(cap);

        for (const cap of list.querySelectorAll('.WIEntryHeaderTitleMobile')) {
            if (captions.has(cap) || cap.childElementCount) continue;
            const clean = cap.textContent.replace(/\s*[:：]\s*$/, '');
            if (clean !== cap.textContent) {
                captions.set(cap, { orig: cap.textContent, clean });
                cap.textContent = clean;
            }
        }

        for (const sel of list.querySelectorAll('select[name="entryStateSelector"]')) {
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

        for (const entry of list.querySelectorAll('.world_entry')) {
            const header = entry.querySelector('.wi-card-entry > .inline-drawer > .inline-drawer-header, .inline-drawer > .inline-drawer-header');
            const toggle = header?.querySelector('.inline-drawer-toggle');
            const controls = header?.querySelector('.world_entry_thin_controls');
            if (!toggle || !controls) continue;

            let sum = summaries.get(entry);
            if (!sum) {
                const btn = guard(h('button', 'stx-wi-summary'));
                btn.type = 'button';
                const title = h('span', 'stx-wi-summary-title');
                const badge = h('span', 'stx-wi-summary-status');
                const chev = h('span', 'stx-wi-summary-chev');
                chev.innerHTML = icon('chevron-right', 14);
                btn.append(title, badge, chev);
                const onOpen = e => { e.stopPropagation(); toggle.click(); };
                btn.addEventListener('click', onOpen);

                const more = guard(h('button', 'stx-wi-entry-more'));
                more.type = 'button';
                more.setAttribute('aria-label', '条目操作');
                more.setAttribute('aria-haspopup', 'menu');
                more.innerHTML = icon('ellipsis', 16);
                const onMore = e => {
                    e.stopPropagation();
                    openMenu(more, entryActions.map(([sel, label, glyph]) => ({
                        label,
                        icon: glyph,
                        danger: sel === '.delete_entry_button',
                        onSelect: () => header.querySelector(sel)?.click(),
                    })), { align: 'end', id: 'stx-wi-entry-menu' });
                };
                more.addEventListener('click', onMore);

                const labels = [
                    guard(h('span', 'stx-wi-label stx-wi-label-on', '启用')),
                    guard(h('span', 'stx-wi-label stx-wi-label-type', '类型')),
                ];
                controls.append(more, ...labels);
                header.append(btn);
                sum = { btn, title, badge, onOpen, more, onMore, labels };
                summaries.set(entry, sum);
            }

            const memo = entry.querySelector('textarea[name="comment"]')?.value.trim() || '';
            const keys = memo ? '' : entryKeywords(entry);
            const name = memo || keys || (entry.getAttribute('uid') ? `条目 #${entry.getAttribute('uid')}` : '未命名条目');
            sum.title.classList.toggle('is-keys', !memo);

            const disabled = !!entry.querySelector('[name="entryKillSwitch"].fa-toggle-off');
            const stateSel = entry.querySelector('select[name="entryStateSelector"]');
            const stateKind = disabled ? 'off' : (stateSel?.dataset.stxState || 'normal');
            const stateText = disabled ? '已停用' : (STATE_LABELS[stateKind] || '');

            if (sum.title.textContent !== name) sum.title.textContent = name;
            if (sum.badge.textContent !== stateText) sum.badge.textContent = stateText;
            sum.badge.dataset.stxState = stateKind;
            sum.btn.classList.toggle('is-off', disabled);
        }
    };

    let raf = 0;
    const schedule = () => {
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; syncEntries(); });
    };
    const isOwnNode = n => n?.nodeType === 1 && typeof n.className === 'string' && n.className.includes('stx-wi-');
    const mo = new MutationObserver(recs => {
        const relevant = recs.some(r => {
            const changed = [...r.addedNodes, ...r.removedNodes];
            return !changed.length || changed.some(n => !isOwnNode(n));
        });
        if (relevant) schedule();
    });
    mo.observe(list, { childList: true, subtree: true });

    const onClick = () => queueMicrotask(schedule);
    list.addEventListener('input', schedule, true);
    list.addEventListener('change', schedule, true);
    list.addEventListener('click', onClick);
    syncEntriesFn = syncEntries;
    syncEntries();

    cleanup = () => {
        mountedWi = null;
        mountedList = null;
        syncEntriesFn = null;
        if (document.getElementById('stx-wb-menu') || document.getElementById('stx-wi-entry-menu')) closeMenu();
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        mo.disconnect();
        list.removeEventListener('input', schedule, true);
        list.removeEventListener('change', schedule, true);
        list.removeEventListener('click', onClick);

        if (activeCtl) {
            activeCtl.activeMo.disconnect();
            if (activeCtl.$) activeCtl.$(books).off('.stxwb');
            else {
                books.removeEventListener('change', activeCtl.updateActive);
                books.removeEventListener('input', activeCtl.updateActive);
            }
            activeCtl.btn.removeEventListener('click', activeCtl.toggleActive);
            activeCtl.btn.remove();
            selector.classList.remove('stx-wi-active-open');
        }
        for (const s of summaries.values()) {
            s.btn.removeEventListener('click', s.onOpen);
            s.more.removeEventListener('click', s.onMore);
            s.btn.remove();
            s.more.remove();
            for (const lb of s.labels || []) lb.remove();
        }
        summaries.clear();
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
    cleanup?.();
    cleanup = null;
}
