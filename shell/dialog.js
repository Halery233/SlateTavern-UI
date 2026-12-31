// SlateTavern UI · Modern Linear Confirm & Prompt Modal Dialogs.
// Replaces ugly native browser window.confirm() / window.prompt() popups.

import { h, guard } from './util.js';

let activeClose = null;

export function isDialogOpen() {
    return typeof activeClose === 'function';
}

export function closeDialog() {
    activeClose?.();
}

function openBase({ title, message, confirmText = '确定', cancelText = '取消', danger = false, input = null, checkbox = null, checkboxes = null }) {
    closeDialog();
    return new Promise(resolve => {
        const opener = document.activeElement;
        const dim = guard(h('div'));
        dim.id = 'stx-dialog-dim';

        const box = h('div');
        box.id = 'stx-dialog';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');

        const head = h('div', 'stx-dlg-title', title || '确认操作');
        head.id = 'stx-dialog-title';
        box.setAttribute('aria-labelledby', head.id);
        box.append(head);

        if (message) {
            box.append(h('p', 'stx-dlg-msg', message));
        }

        let inputEl = null;
        if (input) {
            inputEl = h('input', 'stx-dlg-input');
            inputEl.type = 'text';
            inputEl.value = input.defaultValue ?? '';
            inputEl.placeholder = input.placeholder ?? '';
            inputEl.autocomplete = 'off';
            box.append(inputEl);
        }

        let checkEl = null;
        const checkMap = new Map();
        const listChecks = Array.isArray(checkboxes) && checkboxes.length ? checkboxes : null;
        if (listChecks) {
            const wrap = h('div', 'stx-dlg-checks');
            for (const item of listChecks) {
                if (!item) continue;
                const lab = h('label', 'stx-dlg-check');
                const cb = h('input');
                cb.type = 'checkbox';
                cb.checked = !!item.checked;
                lab.append(cb, h('span', '', item.label));
                wrap.append(lab);
                checkMap.set(item.id, cb);
            }
            box.append(wrap);
        } else if (checkbox) {
            const lab = h('label', 'stx-dlg-check');
            checkEl = h('input');
            checkEl.type = 'checkbox';
            checkEl.checked = !!checkbox.checked;
            lab.append(checkEl, h('span', '', checkbox.label));
            box.append(lab);
        }

        const actions = h('div', 'stx-dlg-actions');
        const cancelBtn = h('button', 'stx-btn', cancelText);
        cancelBtn.type = 'button';
        const okBtn = h('button', `stx-btn ${danger ? 'stx-btn-danger' : 'stx-btn-primary'}`, confirmText);
        okBtn.type = 'button';
        actions.append(cancelBtn, okBtn);
        box.append(actions);

        dim.append(box);
        document.body.append(dim);

        let settled = false;
        const finish = value => {
            if (settled) return;
            settled = true;
            if (activeClose === cancel) activeClose = null;
            const restore = dim.contains(document.activeElement) || document.activeElement === document.body;
            dim.remove();
            if (restore && opener?.isConnected && opener !== document.body) opener.focus?.({ preventScroll: true });
            resolve(value);
        };
        const cancel = () => finish(null);
        const submit = () => {
            if (inputEl) finish(inputEl.value);
            else if (listChecks) {
                const checks = {};
                for (const [id, cb] of checkMap) checks[id] = cb.checked;
                finish({ confirmed: true, checks });
            }
            else if (checkEl) finish({ confirmed: true, checked: checkEl.checked });
            else finish(true);
        };

        activeClose = cancel;
        cancelBtn.addEventListener('click', cancel);
        okBtn.addEventListener('click', submit);
        dim.addEventListener('pointerdown', e => {
            if (e.target !== dim) return;
            e.preventDefault();
            cancel();
        });
        box.addEventListener('keydown', e => {
            if (e.key !== 'Tab') return;
            const first = box.querySelector('input, button');
            if (e.shiftKey && e.target === first) {
                e.preventDefault();
                okBtn.focus();
            } else if (!e.shiftKey && e.target === okBtn) {
                e.preventDefault();
                first.focus();
            }
        });

        if (inputEl) {
            inputEl.addEventListener('keydown', e => {
                if (e.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') { e.preventDefault(); submit(); }
                else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
            });
            inputEl.focus();
            inputEl.select();
        } else {
            (danger ? cancelBtn : okBtn).focus({ preventScroll: true });
        }
    });
}

export async function confirmDialog({ title, message, confirmText = '确定', cancelText = '取消', danger = false, checkbox = null, checkboxes = null }) {
    const res = await openBase({ title, message, confirmText, cancelText, danger, checkbox, checkboxes });
    if (Array.isArray(checkboxes) && checkboxes.length) return res || { confirmed: false, checks: {} };
    if (checkbox) return res || { confirmed: false, checked: false };
    return res === true;
}

export async function promptDialog({ title, message = '', defaultValue = '', placeholder = '', confirmText = '保存', cancelText = '取消' }) {
    const res = await openBase({
        title,
        message,
        confirmText,
        cancelText,
        input: { defaultValue, placeholder },
    });
    return typeof res === 'string' ? res : null;
}
