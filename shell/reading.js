// SlateTavern UI · Reading Area Enhancements.
// - Promotes copy & branch buttons into the main message action row (restored on teardown).
// - Decorates messages with day headers and consecutive-speaker grouping.
// - Provides a clean Jump-to-Latest pill when scrolled up.
// - Gracefully trims 100vh empty space inside TavernHelper option-card iframes without
//   touching custom character dashboards or status bars.

import { icon } from './icons.js';
import { ctx, h, toDate } from './util.js';

const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

let moved = [];
let jumpBtn = null;
let scrollHandler = null;
let loadHandler = null;
let delClickHandler = null;
let fittedFrames = new WeakMap();
let jumpRaf = 0;
let jumpTimer = 0;
let lastJumpRun = 0;
let lastJumpVis = null;
let firstMessage = null;
let firstId = null;

export function patchTemplate() {
    // Keep SillyTavern's native #message_template .mes_buttons structure intact (no DOM moves).
    return false;
}

export function restoreTemplate() {
    for (const m of moved.reverse()) {
        const next = m.next && m.next.parentNode === m.parent ? m.next : null;
        m.parent.insertBefore(m.node, next);
    }
    const changed = moved.length > 0;
    moved = [];
    return changed;
}

function dayLabel(d, now = new Date()) {
    const md = `${d.getMonth() + 1}月${d.getDate()}日 ${WEEK[d.getDay()]}`;
    return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}年${md}`;
}

function dayKey(d) {
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function speakerKey(m) {
    if (!m) return null;
    return `${m.is_user ? 'u' : 'c'}:${m.is_system ? 's' : ''}:${m.name ?? ''}:${m.force_avatar ?? ''}`;
}

function isInlineVisible(el) {
    if (!el) return false;
    const st = el.style;
    if (st.display === 'none' || st.opacity === '0') return false;
    return true;
}

function syncSwipeState(el, m) {
    const swBlock = el.querySelector(':scope > .swipeRightBlock');
    const swRight = swBlock?.querySelector(':scope > .swipe_right');
    const swLeft = el.querySelector(':scope > .swipe_left');
    const counterText = (swBlock?.querySelector(':scope > .swipes-counter')?.textContent || '').trim();
    const hasMultiSwipe = (Array.isArray(m?.swipes) && m.swipes.length > 1)
        || /\/\s*([2-9]|\d{2,})\b/.test(counterText);
    el.classList.toggle('stx-has-swipes', hasMultiSwipe);

    const rightVis = isInlineVisible(swBlock) && isInlineVisible(swRight);
    const leftVis = isInlineVisible(swLeft);
    swBlock?.classList.toggle('stx-swipe-r', rightVis);
    el.classList.toggle('stx-swipe-pad', rightVis || leftVis);
}

export function decorateLast() {
    const chatEl = document.getElementById('chat');
    if (!chatEl) return;
    const chat = ctx().chat || [];
    const now = new Date();
    const tail = [];
    for (let el = chatEl.lastElementChild; el && tail.length < 3; el = el.previousElementSibling) {
        if (el.classList.contains('mes')) tail.push(el);
    }
    tail.reverse();
    let prevKey = null;
    let prevSpeaker = null;
    let prevEl = null;
    for (let i = 0; i < tail.length; i++) {
        const el = tail[i];
        const m = chat[Number(el.getAttribute('mesid'))];
        const d = toDate(m?.send_date);
        // A missing timestamp at the start of the tail inherits the previous day.
        if (i > 0 && d && !prevKey) {
            for (let p = tail[0].previousElementSibling; p; p = p.previousElementSibling) {
                if (!p.classList.contains('mes')) continue;
                const prev = toDate(chat[Number(p.getAttribute('mesid'))]?.send_date);
                if (prev) { prevKey = dayKey(prev); break; }
            }
        }
        const key = d ? dayKey(d) : prevKey;
        const who = speakerKey(m);
        if (i > 0 || !el.previousElementSibling) {
            const newDay = !!d && key !== prevKey;
            el.classList.toggle('stx-day', newDay);
            if (newDay) {
                const lbl = dayLabel(d, now);
                if (el.getAttribute('data-stx-day') !== lbl) el.setAttribute('data-stx-day', lbl);
            } else if (el.hasAttribute('data-stx-day')) {
                el.removeAttribute('data-stx-day');
            }
            const cont = !newDay && who !== null && who === prevSpeaker && !m?.is_system;
            el.classList.toggle('stx-cont', cont);
            if (prevEl) prevEl.classList.toggle('stx-before-cont', cont);
        }
        syncSwipeState(el, m);
        el.querySelectorAll('iframe').forEach(fitFrame);
        prevKey = key;
        prevSpeaker = who;
        prevEl = el;
    }
    if (prevEl) prevEl.classList.remove('stx-before-cont');
    scheduleJumpUpdate();
}

// For prepended history, only the old first row can change its predecessor.
// If its timestamp is missing, carry the new date up to the next dated row.
export function decorate(historyOnly = false) {
    const chatEl = document.getElementById('chat');
    if (!chatEl) return;
    const chat = ctx().chat || [];
    const now = new Date();
    let prevKey = null;
    let prevSpeaker = null;
    let prevEl = null;

    const boundary = historyOnly && firstMessage?.parentElement === chatEl
        && firstMessage.getAttribute('mesid') === firstId ? firstMessage : null;
    let reachedBoundary = false;
    firstMessage = null;
    firstId = null;
    for (const el of chatEl.children) {
        if (!el.classList.contains('mes')) continue;
        const id = el.getAttribute('mesid');
        if (!firstMessage) {
            firstMessage = el;
            firstId = id;
        }
        if (el === boundary) reachedBoundary = true;
        const m = chat[Number(id)];
        const d = toDate(m?.send_date);
        const key = d ? dayKey(d) : prevKey;
        const newDay = !!d && key !== prevKey;

        el.classList.toggle('stx-day', newDay);
        if (newDay) {
            const lbl = dayLabel(d, now);
            if (el.getAttribute('data-stx-day') !== lbl) el.setAttribute('data-stx-day', lbl);
        } else if (el.hasAttribute('data-stx-day')) {
            el.removeAttribute('data-stx-day');
        }

        const who = speakerKey(m);
        const cont = !newDay && who !== null && who === prevSpeaker && !m?.is_system;
        el.classList.toggle('stx-cont', cont);
        if (prevEl) prevEl.classList.toggle('stx-before-cont', cont);

        syncSwipeState(el, m);
        if (boundary) el.querySelectorAll('iframe').forEach(fitFrame);
        // Keep the boundary's relationship to the untouched suffix.
        if (reachedBoundary && d) break;

        prevKey = key;
        prevSpeaker = who;
        prevEl = el;
    }
    if (prevEl && !reachedBoundary) prevEl.classList.remove('stx-before-cont');

    if (reachedBoundary) return decorateLast();
    if (!boundary) fitCardFrames();
    scheduleJumpUpdate();
}

export function undecorate() {
    document.querySelectorAll('#chat > .mes').forEach(el => {
        el.classList.remove('stx-day', 'stx-cont', 'stx-before-cont', 'stx-has-swipes', 'stx-swipe-pad');
        el.removeAttribute('data-stx-day');
        el.querySelector(':scope > .swipeRightBlock')?.classList.remove('stx-swipe-r');
    });
}

// ---------------------------------------------------------------- Option-card iframe fit
const FIT_ID = 'stx-fit-card';
const FIT_CSS = 'html,body{min-height:0!important;height:auto!important}body{display:block!important;padding:2px 0!important}';

function fitFrame(frame, force = false) {
    const prev = fittedFrames.get(frame);
    if (force !== true && prev) return;
    let doc;
    try { doc = frame.contentDocument; } catch { return; }
    if (!doc?.body || prev?.doc === doc) return;
    if (prev) restoreFrame(frame);
    const state = { doc };
    fittedFrames.set(frame, state);
    if (doc.getElementById(FIT_ID) || !doc.querySelector('.glass-card .options-list')) return;
    const style = doc.createElement('style');
    style.id = FIT_ID;
    style.textContent = FIT_CSS;
    state.style = style;
    (doc.head || doc.documentElement).appendChild(style);
    requestAnimationFrame(() => {
        if (!frame.isConnected || fittedFrames.get(frame) !== state || frame.contentDocument !== doc) return;
        const hgt = doc.body.scrollHeight;
        if (hgt <= 0) return;
        state.height = frame.style.height;
        state.priority = frame.style.getPropertyPriority('height');
        state.applied = hgt + 'px';
        frame.style.height = state.applied;
    });
}

function restoreFrame(frame) {
    const state = fittedFrames.get(frame);
    if (!state) return;
    state.style?.remove();
    if (state.applied && frame.style.height === state.applied) {
        frame.style.setProperty('height', state.height, state.priority);
    }
    fittedFrames.delete(frame);
}

export function fitCardFrames() {
    document.querySelectorAll('#chat iframe').forEach(fitFrame);
}

// ---------------------------------------------------------------- Jump-to-latest pill
function ensureJumpBtn() {
    if (jumpBtn && document.body.contains(jumpBtn)) return jumpBtn;
    const host = document.getElementById('form_sheld');
    if (!host) return null;
    jumpBtn = h('button');
    jumpBtn.id = 'stx-jump-latest';
    jumpBtn.type = 'button';
    jumpBtn.title = '回到最新消息';
    jumpBtn.setAttribute('aria-label', '回到最新消息');
    jumpBtn.innerHTML = icon('arrow-down', 16);
    jumpBtn.addEventListener('click', () => {
        const chat = document.getElementById('chat');
        if (!chat) return;
        chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
    });
    host.prepend(jumpBtn);
    return jumpBtn;
}

function updateJumpBtn() {
    jumpRaf = 0;
    lastJumpRun = performance.now();
    const chat = document.getElementById('chat');
    const btn = ensureJumpBtn();
    if (!chat || !btn) return;
    const dist = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
    const vis = dist > Math.max(480, chat.clientHeight * 0.75);
    if (vis !== lastJumpVis) {
        lastJumpVis = vis;
        btn.classList.toggle('is-visible', vis);
    }
}

export function scheduleJumpUpdate() {
    if (jumpRaf) return;
    const elapsed = performance.now() - lastJumpRun;
    if (elapsed >= 120) {
        clearTimeout(jumpTimer);
        jumpTimer = 0;
        jumpRaf = requestAnimationFrame(updateJumpBtn);
    } else if (!jumpTimer) {
        jumpTimer = setTimeout(() => {
            jumpTimer = 0;
            if (!jumpRaf) jumpRaf = requestAnimationFrame(updateJumpBtn);
        }, 120 - elapsed);
    }
}

// ---------------------------------------------------------------- Delete-mode uncheck support
// Vanilla SillyTavern's `.mes` click handler in delete mode always re-checks the clicked
// message and all messages below it (`this_del_mes` is private in script.js), making it
// impossible to uncheck the first selected message without cancelling delete mode.
// Here, clicking the first `.mes.selected` (or its `.del_checkbox`) clears selection cleanly
// and guards `#dialogue_del_mes_ok` so stale `this_del_mes` can never delete unchecked messages.
function isDeleteModeActive() {
    const bar = document.getElementById('dialogue_del_mes');
    // O(1) fast-path: ST keeps #dialogue_del_mes hidden via CSS (empty inline display) or display:none,
    // and sets inline display:'flex'/'block' only while delete mode is active (zero getComputedStyle!).
    if (!bar || !bar.style.display || bar.style.display === 'none') return false;
    return true;
}

function onDeleteModeClick(e) {
    const t = e.target;
    if (!(t instanceof Element)) return;

    if (!t.closest('#chat, #dialogue_del_mes')) return;
    if (t.closest('#dialogue_del_mes_ok')) {
        // Revalidate the live selection even after unrelated clicks or a chat switch.
        const first = document.querySelector('#chat > .mes.selected');
        if (!first?.querySelector('.del_checkbox:checked')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            document.getElementById('dialogue_del_mes_cancel')?.click();
        }
        return;
    }
    if (!isDeleteModeActive()) return;

    const mes = t.closest('#chat > .mes');
    if (!mes) return;
    const cb = mes.querySelector(':scope > .del_checkbox') || mes.querySelector('.del_checkbox');
    if (!cb || getComputedStyle(cb).display === 'none') return;

    const firstSelected = document.querySelector('#chat > .mes.selected');
    if (firstSelected && firstSelected === mes) {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        document.querySelectorAll('#chat > .mes.selected').forEach(el => el.classList.remove('selected'));
        document.querySelectorAll('#chat > .mes .del_checkbox').forEach(el => {
            if (el instanceof HTMLInputElement) el.checked = false;
        });
    }
}

export function mount() {
    ensureJumpBtn();
    const chat = document.getElementById('chat');
    if (chat) {
        scrollHandler = () => scheduleJumpUpdate();
        chat.addEventListener('scroll', scrollHandler, { passive: true });
    }
    loadHandler = e => {
        if (e.target instanceof HTMLIFrameElement && e.target.closest('#chat')) fitFrame(e.target, true);
    };
    document.addEventListener('load', loadHandler, true);
    delClickHandler = onDeleteModeClick;
    document.addEventListener('click', delClickHandler, true);
}

export function unmount() {
    firstMessage = firstId = null;
    if (jumpRaf) cancelAnimationFrame(jumpRaf);
    jumpRaf = 0;
    clearTimeout(jumpTimer);
    jumpTimer = 0;
    lastJumpRun = 0;
    lastJumpVis = null;
    if (scrollHandler) document.getElementById('chat')?.removeEventListener('scroll', scrollHandler);
    if (loadHandler) document.removeEventListener('load', loadHandler, true);
    if (delClickHandler) document.removeEventListener('click', delClickHandler, true);
    scrollHandler = loadHandler = delClickHandler = null;
    jumpBtn?.remove();
    jumpBtn = null;
    document.querySelectorAll('#chat iframe').forEach(restoreFrame);
    fittedFrames = new WeakMap();
    undecorate();
}
