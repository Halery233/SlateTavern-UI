// SlateTavern UI · Bottom Composer Dock.
// Keeps ST's #send_form, #extensionsMenuButton (Wand), and any third-party buttons intact.
// Adds:
//   - #stx-plus   : Quick action menu (+ Attach, Continue, Regenerate, Impersonate, Author's Note, Chat Files)
//   - #stx-model  : Live model switcher pill reading the active provider's <select>
//   - Dock height sync (--stx-dock-h) & QR bar visibility sync.

import { icon } from './icons.js';
import { openMenu, closeMenu } from './menu.js';
import { ctx, h, guard, clickSt, openSettings, onlineStatus, isPhone } from './util.js';

let plusBtn = null;
let modelBtn = null;
let ro = null;
let qrMo = null;
let cleanups = [];

const on = (el, type, fn, opt) => {
    if (!el) return;
    el.addEventListener(type, fn, opt);
    cleanups.push(() => el.removeEventListener(type, fn, opt));
};

export function mount() {
    const left = document.getElementById('leftSendForm');
    const right = document.getElementById('rightSendForm');
    const form = document.getElementById('send_form');
    const ta = document.getElementById('send_textarea');
    if (!left || !right || !form || !ta) return false;

    plusBtn = guard(h('button'));
    plusBtn.id = 'stx-plus';
    plusBtn.type = 'button';
    plusBtn.title = '聊天操作';
    plusBtn.setAttribute('aria-label', '聊天操作');
    plusBtn.innerHTML = icon('plus', 18);
    plusBtn.addEventListener('click', () => {
        if (plusBtn.classList.contains('is-open')) closeMenu();
        else openPlusMenu();
    });
    left.prepend(plusBtn);

    modelBtn = guard(h('button'));
    modelBtn.id = 'stx-model';
    modelBtn.type = 'button';
    modelBtn.title = '切换当前模型';
    modelBtn.innerHTML = `<i class="stx-model-dot"></i><span class="stx-model-name">未连接</span>${icon('chevron-down', 12)}`;
    modelBtn.addEventListener('click', () => {
        if (modelBtn.classList.contains('is-open')) closeMenu();
        else openModelMenu();
    });
    const sendBut = document.getElementById('send_but');
    if (sendBut && sendBut.parentElement === right) right.insertBefore(modelBtn, sendBut);
    else right.prepend(modelBtn);

    const sync = () => syncText();
    for (const evt of ['input', 'keyup', 'change', 'focus', 'blur']) on(ta, evt, sync);
    on(sendBut, 'click', () => setTimeout(sync, 30));

    const fs = document.getElementById('form_sheld');
    const chat = document.getElementById('chat');
    if (fs && chat && 'ResizeObserver' in window) {
        const nearBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < 28;
        ro = new ResizeObserver(() => {
            const hgt = Math.round(fs.getBoundingClientRect().height) + 'px';
            if (chat.style.getPropertyValue('--stx-dock-h') !== hgt) {
                const atBottom = nearBottom();
                chat.style.setProperty('--stx-dock-h', hgt);
                if (atBottom) chat.scrollTop = chat.scrollHeight;
            }
        });
        ro.observe(fs);
    }

    watchQr(form);
    syncText();
    updateModel();
    return true;
}

export function unmount() {
    ro?.disconnect();
    ro = null;
    qrMo?.disconnect();
    qrMo = null;
    for (const fn of cleanups) fn();
    cleanups = [];
    plusBtn?.remove();
    modelBtn?.remove();
    plusBtn = modelBtn = null;
    document.getElementById('send_form')?.classList.remove('stx-has-text');
    document.getElementById('send_textarea')?.style.removeProperty('height');
    document.getElementById('chat')?.style.removeProperty('--stx-dock-h');
}

function fitMobileTextarea(ta) {
    if (!ta) return;
    if (!isPhone()) {
        if (!ta.value && ta.style.height === '32px') ta.style.removeProperty('height');
        return;
    }
    if (!ta.value) {
        ta.style.height = '32px';
        return;
    }
    ta.style.height = '32px';
    const next = Math.min(112, Math.max(32, ta.scrollHeight));
    ta.style.height = `${next}px`;
}

export function syncText() {
    const form = document.getElementById('send_form');
    const ta = document.getElementById('send_textarea');
    if (!form || !ta) return;
    form.classList.toggle('stx-has-text', ta.value.trim().length > 0);
    fitMobileTextarea(ta);
    if (isPhone()) requestAnimationFrame(() => fitMobileTextarea(ta));
}

function openPlusMenu() {
    const c = ctx();
    const inChat = c.characterId !== undefined || !!c.groupId;
    const items = [
        { label: '附加图片 / 文件', icon: 'paperclip', onSelect: () => clickSt('#attachFile') },
        { separator: true },
        { label: '继续生成 (Continue)', icon: 'play', disabled: !inChat, onSelect: () => clickSt('#option_continue') },
        { label: '重新生成 (Regenerate)', icon: 'refresh', disabled: !inChat, onSelect: () => clickSt('#option_regenerate') },
        { label: '扮演用户 (Impersonate)', icon: 'sparkles', disabled: !inChat, onSelect: () => clickSt('#option_impersonate') },
        { separator: true },
        { label: '作者注释', icon: 'notebook-pen', disabled: !inChat, onSelect: () => clickSt('#option_toggle_AN') },
        { label: '切换聊天文件…', icon: 'history', disabled: !inChat, onSelect: () => clickSt('#option_select_chat') },
        { label: '管理快速回复', icon: 'sliders', onSelect: () => openSettings('ext') },
    ];
    if (isPhone()) {
        items.push({ separator: true }, { label: '切换当前模型…', icon: 'plug', onSelect: () => openModelMenu(plusBtn) });
    }
    openMenu(plusBtn, items, { align: 'start' });
}

/** Find the currently active model <select> or custom model <input> in ST's API panel */
function findActiveModelControl() {
    const mainApi = document.getElementById('main_api')?.value;
    if (mainApi === 'openai') {
        const src = document.getElementById('chat_completion_source')?.value;
        if (src === 'custom') {
            const customInput = document.getElementById('custom_model_id');
            if (customInput?.value?.trim()) return { kind: 'input', el: customInput };
        }
        if (src) {
            const byId = document.getElementById(`model_${src}_select`);
            if (byId && byId.tagName === 'SELECT' && byId.options.length) return { kind: 'select', el: byId };
        }
        const vis = [...document.querySelectorAll('#rm_api_block select[id^="model_"][id$="_select"]')]
            .find(el => el.options.length > 0 && el.value && (el.offsetParent !== null || getComputedStyle(el).display !== 'none'));
        if (vis) return { kind: 'select', el: vis };
    }
    const customInput = document.getElementById('custom_model_id');
    if (customInput?.value?.trim()) return { kind: 'input', el: customInput };
    const candidates = [
        'model_custom_select', 'model_openai_select', 'model_claude_select',
        'model_makersuite_select', 'model_vertexai_select', 'model_openrouter_select',
        'model_deepseek_select', 'model_xai_select', 'model_mistralai_select',
    ];
    for (const id of candidates) {
        const el = document.getElementById(id);
        if (el && el.options.length > 0 && el.value) return { kind: 'select', el };
    }
    return null;
}

export function updateModel() {
    if (!modelBtn) return;
    const status = onlineStatus();
    const online = status && status !== 'no_connection';
    modelBtn.classList.toggle('is-offline', !online);

    const c = ctx();
    let fullLabel = '';
    try {
        if (typeof c.getChatCompletionModel === 'function') {
            fullLabel = String(c.getChatCompletionModel() || '').trim();
        }
    } catch { /* fallback below */ }

    if (!fullLabel) {
        const ctl = findActiveModelControl();
        if (ctl?.kind === 'select') {
            const opt = ctl.el.selectedOptions?.[0];
            fullLabel = opt?.textContent?.trim() || ctl.el.value || '';
        } else if (ctl?.kind === 'input') {
            fullLabel = ctl.el.value.trim();
        }
    }

    if (!fullLabel) {
        const cc = c.chatCompletionSettings;
        if (cc) {
            const src = cc.chat_completion_source;
            const bySrc = {
                openai: cc.openai_model,
                claude: cc.claude_model,
                makersuite: cc.google_model,
                vertexai: cc.vertexai_model,
                openrouter: cc.openrouter_model,
                custom: cc.custom_model_id,
                deepseek: cc.deepseek_model,
                xai: cc.xai_model,
                mistralai: cc.mistralai_model,
                groq: cc.groq_model,
            };
            fullLabel = String(bySrc[src] || cc.custom_model_id || cc.openai_model || '').trim();
        }
    }

    if (!fullLabel) fullLabel = online ? String(status) : '未连接 API';
    const shortLabel = fullLabel.length > 26 ? fullLabel.slice(0, 25) + '…' : fullLabel;
    modelBtn.querySelector('.stx-model-name').textContent = shortLabel;
    modelBtn.title = `当前模型：${fullLabel}`;
}

function openModelMenu(anchor = modelBtn) {
    const ctl = findActiveModelControl();
    if (!ctl || ctl.kind !== 'select' || !ctl.el.options.length) {
        openSettings('api');
        return;
    }
    const sel = ctl.el;
    const current = sel.value;
    const items = [];
    for (const opt of Array.from(sel.options).slice(0, 35)) {
        if (!opt.value) continue;
        items.push({
            label: opt.textContent.trim() || opt.value,
            icon: opt.value === current ? 'check' : undefined,
            checked: opt.value === current,
            onSelect: () => {
                sel.value = opt.value;
                if (window.jQuery) window.jQuery(sel).trigger('change');
                else sel.dispatchEvent(new Event('change', { bubbles: true }));
                updateModel();
            },
        });
    }
    items.push({ separator: true }, { label: '打开 API 连接设置…', icon: 'plug', onSelect: () => openSettings('api') });
    openMenu(anchor, items, { align: anchor === plusBtn ? 'start' : 'end' });
}

function watchQr(form) {
    const syncQr = () => {
        for (const bar of form.querySelectorAll(':scope > #qr--bar, :scope > #qr-bar')) {
            const buttons = [...bar.querySelectorAll('button, .qr--button, .menu_button')];
            const visible = buttons.some(b => {
                const cs = getComputedStyle(b);
                return cs.display !== 'none' && cs.visibility !== 'hidden' && !b.hidden;
            });
            bar.toggleAttribute('data-stx-qr-empty', !visible);
        }
    };
    qrMo = new MutationObserver(syncQr);
    qrMo.observe(form, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    syncQr();
}
