// SlateTavern UI · World Info (#WorldInfo) UX Enhancements.
// - Adds an organized overflow menu for World Info toolbar actions.
// - Replaces cryptic emoji labels on each entry's strategy dropdown (触发策略)
//   with crisp Chinese labels (常驻 / 关键词 / 向量) & semantic tinting — zero right-edge clipping.
// - Strictly non-destructive: original option labels and controls are restored on unmount.

import { openMenu, closeMenu } from './menu.js';
import { h } from './util.js';

let cleanup = null;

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

export function mount() {
    unmount();
    const list = document.getElementById('world_popup_entries_list');
    if (!list) return;

    const toolbar = document.getElementById('world_editor_select')?.parentElement;
    let moreBtn = null;
    if (toolbar) {
        moreBtn = h('button', 'stx-wb-more', '更多操作');
        moreBtn.type = 'button';
        moreBtn.setAttribute('aria-haspopup', 'menu');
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

    const originalLabels = new Map();

    const syncSelectors = () => {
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
    };

    const mo = new MutationObserver(syncSelectors);
    mo.observe(list, { childList: true, subtree: true });
    const onChange = e => {
        if (e.target?.name === 'entryStateSelector') syncSelectors();
    };
    list.addEventListener('change', onChange, true);
    syncSelectors();

    cleanup = () => {
        if (document.getElementById('stx-wb-menu')) closeMenu();
        mo.disconnect();
        list.removeEventListener('change', onChange, true);
        moreBtn?.remove();
        for (const [opt, orig] of originalLabels) {
            if (opt.isConnected) opt.textContent = orig;
        }
        originalLabels.clear();
        list.querySelectorAll('select[name="entryStateSelector"]').forEach(s => delete s.dataset.stxState);
    };
}

export function unmount() {
    cleanup?.();
    cleanup = null;
}
