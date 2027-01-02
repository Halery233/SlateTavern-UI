// SlateTavern UI · Bottom Composer Dock.
// Keeps ST's #send_form, #extensionsMenuButton (Wand), and any third-party buttons intact.
// Adds:
//   - #stx-plus   : Quick action menu (+ Attach, Continue, Regenerate, Impersonate, Author's Note, Chat Files, Model Switch)
//   - Smooth auto-height sync for #send_textarea, dock height sync (--stx-dock-h), & QR bar visibility sync.

import { icon } from './icons.js';
import { openMenu, closeMenu } from './menu.js';
import { ctx, h, guard, clickSt, openSettings } from './util.js';

let plusBtn = null;
let ro = null;
let followRaf = 0;
let fitRaf = 0;
let qrMo = null;
let qrBarMo = null;
let qrRaf = 0;
let lastHasText = null;
let appliedHeight = null;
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
    lastFitVal = null;
    if (!SUPPORTS_FIELD_SIZING) {
        const original = [ta.style.height, ta.style.getPropertyPriority('height')];
        cleanups.push(() => {
            if (ta.style.height === appliedHeight && !ta.style.getPropertyPriority('height')) {
                ta.style.setProperty('height', ...original);
            }
            appliedHeight = null;
        });
    }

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
    let sendTimer;
    on(sendBut, 'click', () => {
        clearTimeout(sendTimer);
        sendTimer = setTimeout(sync, 30);
    });
    cleanups.push(() => clearTimeout(sendTimer));

    const fs = document.getElementById('form_sheld');
    const chat = document.getElementById('chat');
    if (fs && chat && 'ResizeObserver' in window) {
        watchLayout(fs, chat, ta);
    }

    watchQr(form);
    syncText();
    return true;
}

function watchLayout(fs, chat, ta) {
    let dockHeight = 0;
    let viewportHeight = 0;
    let viewportWidth = 0;
    let inputWidth = 0;
    ro = new ResizeObserver(entries => {
        let nextHeight = dockHeight;
        let height = viewportHeight;
        let width = viewportWidth;
        for (const entry of entries) {
            const box = entry.borderBoxSize?.[0];
            if (entry.target === ta) {
                // The fallback must re-wrap even if only the available width changed.
                const available = entry.contentRect.width;
                if (available !== inputWidth && ta.value) scheduleFit(ta);
                inputWidth = available;
            } else if (entry.target === fs) {
                nextHeight = Math.round(box?.blockSize || fs.offsetHeight);
            } else {
                height = Math.round(box?.blockSize || chat.clientHeight);
                width = Math.round(box?.inlineSize || chat.clientWidth);
            }
        }
        if (!height || !nextHeight) return;
        const dockChanged = Math.abs(nextHeight - dockHeight) >= 2;
        const prevHeight = viewportHeight;
        const resized = height !== prevHeight && width === viewportWidth && prevHeight > 0;
        const grew = resized && height > prevHeight + 40;
        // When the viewport grows, the browser may already have clamped scrollTop.
        const referenceHeight = resized ? Math.max(prevHeight, height) : height;
        viewportHeight = height;
        viewportWidth = width;
        if (!dockChanged && !resized) return;

        // On keyboard open the viewport is already shorter. Use its previous height
        // to decide whether the reader was following the last message.
        const top = chat.scrollTop;
        const follow = chat.scrollHeight - top - referenceHeight < 28;
        if (dockChanged) {
            dockHeight = nextHeight;
            chat.style.setProperty('--stx-dock-h', dockHeight + 'px');
        }
        if (followRaf) return;
        if (follow) {
            followRaf = requestAnimationFrame(() => {
                followRaf = 0;
                // Do not undo a scroll back into history between layout and this frame.
                if (chat.isConnected && chat.scrollTop >= top - 1) chat.scrollTop = chat.scrollHeight;
            });
            return;
        }
        // When the mobile keyboard closes while editing a message, keep the active
        // edit box in view so WebView scroll clamping/anchoring does not jump upward.
        if (grew) {
            const editTa = chat.querySelector('.edit_textarea');
            if (!editTa) return;
            followRaf = requestAnimationFrame(() => {
                followRaf = 0;
                if (!chat.isConnected || !editTa.isConnected) return;
                const chatRect = chat.getBoundingClientRect();
                const editRect = editTa.getBoundingClientRect();
                const mes = editTa.closest('.mes');
                const btnBar = mes?.querySelector('.mes_edit_buttons');
                const topEdge = btnBar ? Math.min(btnBar.getBoundingClientRect().top, editRect.top) : editRect.top;
                const bottomEdge = editRect.bottom;
                if (bottomEdge > chatRect.bottom - 16) {
                    const maxShift = Math.max(0, topEdge - (chatRect.top + 12));
                    const wantShift = bottomEdge - (chatRect.bottom - 24);
                    const delta = Math.min(wantShift, maxShift);
                    if (delta > 8) chat.scrollTop += delta;
                } else if (bottomEdge < chatRect.top + 40) {
                    const delta = topEdge - (chatRect.top + 16);
                    if (delta < -8) chat.scrollTop += delta;
                }
            });
        }
    });
    ro.observe(fs, { box: 'border-box' });
    ro.observe(chat, { box: 'border-box' });
    if (!SUPPORTS_FIELD_SIZING) ro.observe(ta);
}

export function unmount() {
    if (followRaf) { cancelAnimationFrame(followRaf); followRaf = 0; }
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
    lastFitVal = null;
    plusBtn?.remove();
    plusBtn = null;
    document.getElementById('send_form')?.classList.remove('stx-has-text');
    document.querySelectorAll('#qr--bar, #qr-bar').forEach(b => b.removeAttribute('data-stx-qr-empty'));
    document.getElementById('chat')?.style.removeProperty('--stx-dock-h');
}

function scheduleFit(ta) {
    if (fitRaf) return;
    fitRaf = requestAnimationFrame(() => {
        fitRaf = 0;
        // CSS supplies the min/max heights for each breakpoint. Text length alone
        // cannot predict wrapping with wide glyphs or a narrow composer.
        ta.style.height = '0px';
        if (ta.value) ta.style.height = ta.scrollHeight + 'px';
        appliedHeight = ta.style.height;
    });
}

export function syncText() {
    const form = document.getElementById('send_form');
    const ta = document.getElementById('send_textarea');
    if (!plusBtn || !form || !ta) return;
    const value = ta.value;
    const has = /\S/.test(value);
    if (has !== lastHasText) {
        lastHasText = has;
        form.classList.toggle('stx-has-text', has);
    }
    // Native field-sizing already uses height:auto !important in the stylesheet.
    if (SUPPORTS_FIELD_SIZING || value === lastFitVal) return;
    lastFitVal = value;
    scheduleFit(ta);
}

export function updateModel() {}

function openPlusMenu() {
    const c = ctx();
    const inChat = c.characterId !== undefined || !!c.groupId;
    openMenu(plusBtn, [
        { label: '附加图片 / 文件', icon: 'paperclip', onSelect: () => clickSt('#attachFile') },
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
    const isHiddenWithinBar = (el, bar) => {
        for (let cur = el; cur && cur !== bar; cur = cur.parentElement) {
            if (cur.hidden || cur.style.display === 'none' || cur.style.visibility === 'hidden' || cur.classList.contains('displayNone')) {
                return true;
            }
            // Use getComputedStyle (NOT offsetParent!) because offsetParent is always null
            // for every descendant while #qr--bar itself has [data-stx-qr-empty] display:none,
            // which deadlocked the bar into staying permanently hidden once empty.
            const cs = getComputedStyle(cur);
            if (cs.display === 'none' || cs.visibility === 'hidden') return true;
        }
        return false;
    };
    const syncQr = () => {
        for (const bar of form.querySelectorAll(':scope > #qr--bar, :scope > #qr-bar')) {
            const buttons = bar.querySelectorAll('button, .qr--button, .menu_button');
            let visible = false;
            for (const b of buttons) {
                if (!isHiddenWithinBar(b, bar)) {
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
