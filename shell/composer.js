// SlateTavern UI · Bottom Composer Dock.
// Keeps ST's #send_form, #extensionsMenuButton (Wand), and any third-party buttons intact.
// Adds:
//   - #stx-plus   : Quick action menu (+ Attach, Continue, Regenerate, Impersonate, Author's Note, Chat Files, Model Switch)
//   - Smooth auto-height sync for #send_textarea, dock height sync (--stx-dock-h), & QR bar visibility sync.

import { icon } from './icons.js';
import { openMenu, closeMenu } from './menu.js';
import { ctx, h, guard, clickSt, openSettings, isPhone } from './util.js';

let plusBtn = null;
let ro = null;
let roRaf = 0;
let fitRaf = 0;
let qrMo = null;
let qrBarMo = null;
let qrRaf = 0;
let lastHasText = null;
let lastDockH = 0;
let lastFitVal = null;
let cleanups = [];

const SUPPORTS_FIELD_SIZING = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('field-sizing', 'content');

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

    lastHasText = null;
    lastDockH = 0;
    lastFitVal = null;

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

    const sendBut = document.getElementById('send_but');
    const sync = () => syncText();
    // Only listen to input & change (never keyup/focus/blur which caused 4x forced layouts per keypress)
    for (const evt of ['input', 'change']) on(ta, evt, sync);
    on(sendBut, 'click', () => setTimeout(sync, 30));

    const fs = document.getElementById('form_sheld');
    const chat = document.getElementById('chat');
    if (fs && chat && 'ResizeObserver' in window) {
        const nearBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < 28;
        ro = new ResizeObserver(entries => {
            const rawH = Math.round(entries[0]?.borderBoxSize?.[0]?.blockSize || 0);
            if (rawH > 0 && rawH === lastDockH) return;
            if (roRaf) return;
            roRaf = requestAnimationFrame(() => {
                roRaf = 0;
                const px = Math.round(rawH || fs.getBoundingClientRect().height);
                if (!px || px === lastDockH) return;
                lastDockH = px;
                const atBottom = nearBottom();
                chat.style.setProperty('--stx-dock-h', `${px}px`);
                if (atBottom) chat.scrollTop = chat.scrollHeight;
            });
        });
        ro.observe(fs);
    }

    watchQr(form);
    syncText();
    return true;
}

export function unmount() {
    if (roRaf) { cancelAnimationFrame(roRaf); roRaf = 0; }
    if (fitRaf) { cancelAnimationFrame(fitRaf); fitRaf = 0; }
    if (qrRaf) { cancelAnimationFrame(qrRaf); qrRaf = 0; }
    ro?.disconnect();
    ro = null;
    qrMo?.disconnect();
    qrMo = null;
    qrBarMo?.disconnect();
    qrBarMo = null;
    for (const fn of cleanups) fn();
    cleanups = [];
    lastHasText = null;
    lastDockH = 0;
    lastFitVal = null;
    plusBtn?.remove();
    plusBtn = null;
    document.getElementById('send_form')?.classList.remove('stx-has-text');
    document.getElementById('send_textarea')?.style.removeProperty('height');
    document.getElementById('chat')?.style.removeProperty('--stx-dock-h');
}

function fitTextarea(ta) {
    if (!ta) return;
    if (SUPPORTS_FIELD_SIZING) {
        // Browser handles auto-growth natively in layout with ZERO forced JS reflows!
        if (ta.style.height) ta.style.removeProperty('height');
        return;
    }
    const phone = isPhone();
    const minH = phone ? 28 : 30;
    const maxH = phone ? 128 : 200;
    const val = ta.value;
    if (!val || (val.length < 18 && !val.includes('\n'))) {
        if (ta.style.height !== `${minH}px`) ta.style.height = `${minH}px`;
        return;
    }
    ta.style.height = `${minH}px`;
    const next = Math.min(maxH, Math.max(minH, ta.scrollHeight));
    ta.style.height = `${next}px`;
}

export function syncText() {
    const form = document.getElementById('send_form');
    const ta = document.getElementById('send_textarea');
    if (!form || !ta) return;
    const has = ta.value.trim().length > 0;
    if (has !== lastHasText) {
        lastHasText = has;
        form.classList.toggle('stx-has-text', has);
    }
    if (SUPPORTS_FIELD_SIZING) {
        if (ta.style.height) ta.style.removeProperty('height');
        return;
    }
    if (ta.value === lastFitVal) return;
    lastFitVal = ta.value;
    if (!fitRaf) {
        fitRaf = requestAnimationFrame(() => {
            fitRaf = 0;
            fitTextarea(ta);
        });
    }
}

export function updateModel() {}

function openPlusMenu() {
    const c = ctx();
    const inChat = c.characterId !== undefined || !!c.groupId;
    const agentToggle = document.getElementById('ttas_agent_send_toggle')
        || document.querySelector('#agent_system_settings .ttas-entry > button:first-child');
    const agentPanelBtn = [...document.querySelectorAll('#agent_system_settings .ttas-entry > button')]
        .find(b => !b.querySelector('.fa-toggle-on, .fa-toggle-off, .fa-eye, .fa-eye-slash'));
    const agentItems = [];
    if (agentToggle) {
        const on = agentToggle.classList.contains('active') || agentToggle.getAttribute('aria-pressed') === 'true';
        agentItems.push({
            label: on ? 'Agent 模式（已开启）' : 'Agent 模式（已关闭）',
            icon: 'sparkles',
            onSelect: () => agentToggle.click(),
        });
    }
    if (agentPanelBtn) {
        agentItems.push({
            label: '打开 Agent 面板…',
            icon: 'blocks',
            onSelect: () => agentPanelBtn.click(),
        });
    }
    openMenu(plusBtn, [
        { label: '附加图片 / 文件', icon: 'paperclip', onSelect: () => clickSt('#attachFile') },
        ...(agentItems.length ? [{ separator: true }, ...agentItems] : []),
        { separator: true },
        { label: '作者注释', icon: 'notebook-pen', disabled: !inChat, onSelect: () => clickSt('#option_toggle_AN') },
        { label: '切换聊天文件…', icon: 'history', disabled: !inChat, onSelect: () => clickSt('#option_select_chat') },
        { label: '管理快速回复', icon: 'sliders', onSelect: () => openSettings('ext') },
        { separator: true },
        { label: '删除消息', icon: 'trash', danger: true, disabled: !inChat, onSelect: () => clickSt('#option_delete_mes') },
        { separator: true },
        { label: '继续生成 (Continue)', icon: 'play', disabled: !inChat, onSelect: () => clickSt('#option_continue') },
        { label: '重新生成 (Regenerate)', icon: 'refresh', disabled: !inChat, onSelect: () => clickSt('#option_regenerate') },
        { label: '扮演用户 (Impersonate)', icon: 'sparkles', disabled: !inChat, onSelect: () => clickSt('#option_impersonate') },
    ], { align: 'start' });
}

function watchQr(form) {
    const syncQr = () => {
        for (const bar of form.querySelectorAll(':scope > #qr--bar, :scope > #qr-bar')) {
            const buttons = bar.querySelectorAll('button, .qr--button, .menu_button');
            let visible = false;
            for (const b of buttons) {
                if (b.hidden || b.style.display === 'none' || b.style.visibility === 'hidden' || b.classList.contains('displayNone')) continue;
                if (b.offsetParent !== null || b.getClientRects().length > 0) {
                    visible = true;
                    break;
                }
            }
            bar.toggleAttribute('data-stx-qr-empty', !visible);
        }
    };
    const scheduleQr = () => {
        if (qrRaf) return;
        qrRaf = requestAnimationFrame(() => {
            qrRaf = 0;
            syncQr();
        });
    };
    const observeBars = () => {
        qrBarMo?.disconnect();
        qrBarMo = new MutationObserver(scheduleQr);
        for (const bar of form.querySelectorAll(':scope > #qr--bar, :scope > #qr-bar')) {
            qrBarMo.observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
        }
        scheduleQr();
    };
    // Only watch direct children of #send_form (never fires on #send_textarea typing/height changes!)
    qrMo = new MutationObserver(observeBars);
    qrMo.observe(form, { childList: true });
    observeBars();

    // Translate vertical mouse wheel to horizontal scroll when hovering an overflowing QR bar on desktop
    on(form, 'wheel', e => {
        if (e.ctrlKey || e.shiftKey || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        const bar = e.target?.closest?.('#qr--bar, #qr-bar');
        if (!bar || bar.scrollWidth <= bar.clientWidth + 1) return;
        bar.scrollLeft += e.deltaY;
        e.preventDefault();
    }, { passive: false });
}
