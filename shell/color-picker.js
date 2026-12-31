// SlateTavern UI · Custom Solid-Surface HSV Color Picker Popover.
// Replaces ugly native <input type="color"> system dialogs on desktop & mobile.

import { normalizeHexColor } from './store.js';
import { h, guard, isPhone, uiZoom } from './util.js';

let activeCleanup = null;

function clamp01(v) {
    return Math.max(0, Math.min(1, v));
}

function hexToRgb(hex) {
    const clean = normalizeHexColor(hex) || '#5e6ad2';
    const n = parseInt(clean.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHex(r, g, b) {
    const to2 = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    return `#${to2(r)}${to2(g)}${to2(b)}`;
}

function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let hh = 0;
    if (d !== 0) {
        if (max === r) hh = ((g - b) / d) % 6;
        else if (max === g) hh = (b - r) / d + 2;
        else hh = (r - g) / d + 4;
        hh = Math.round(hh * 60);
        if (hh < 0) hh += 360;
    }
    const s = max === 0 ? 0 : d / max;
    return { h: hh, s, v: max };
}

function hsvToRgb(hh, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (hh < 60) { r = c; g = x; }
    else if (hh < 120) { r = x; g = c; }
    else if (hh < 180) { g = c; b = x; }
    else if (hh < 240) { g = x; b = c; }
    else if (hh < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

function hsvToHex(hh, s, v) {
    const { r, g, b } = hsvToRgb(hh, s, v);
    return rgbToHex(r, g, b);
}

const DEFAULT_PRESETS = [
    '#ededf0', '#efeae2', '#1f1c18', '#8ec8ff',
    '#eab685', '#b4b9c8', '#5e6ad2', '#d97757',
    '#10b981', '#e5a00d', '#e5484d', '#8b5cf6',
];

export function closeColorPicker() {
    if (activeCleanup) {
        const fn = activeCleanup;
        activeCleanup = null;
        fn();
    }
}

export function openColorPicker(anchor, {
    title = '选择颜色',
    value = '',
    fallback = '#5e6ad2',
    presets = DEFAULT_PRESETS,
    allowReset = true,
    onChange,
    onReset,
} = {}) {
    closeColorPicker();

    const initHex = normalizeHexColor(value) || normalizeHexColor(fallback) || '#5e6ad2';
    const initRgb = hexToRgb(initHex);
    const state = rgbToHsv(initRgb.r, initRgb.g, initRgb.b);
    const mobile = isPhone();

    const dim = guard(h('div', `stx-cp-dim${mobile ? ' is-mobile' : ''}`));
    dim.id = 'stx-color-picker-dim';

    const pop = guard(h('div', 'stx-cp-pop'));
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', title);
    pop.innerHTML = `
        <div class="stx-cp-head">
            <span class="stx-cp-title"></span>
            ${allowReset ? '<button type="button" class="stx-cp-reset">跟随主题</button>' : ''}
        </div>
        <div class="stx-cp-sv">
            <div class="stx-cp-sv-white"></div>
            <div class="stx-cp-sv-black"></div>
            <div class="stx-cp-sv-thumb"></div>
        </div>
        <div class="stx-cp-hue">
            <div class="stx-cp-hue-thumb"></div>
        </div>
        <div class="stx-cp-presets">
            ${presets.map(c => `<button type="button" class="stx-cp-dot" data-cp-hex="${c}" title="${c}" style="background:${c}"></button>`).join('')}
        </div>
        <div class="stx-cp-foot">
            <span class="stx-cp-preview"></span>
            <input type="text" class="stx-cp-hex" maxlength="7" autocomplete="off" spellcheck="false" aria-label="十六进制色值">
            <button type="button" class="stx-cp-done">完成</button>
        </div>
    `;
    pop.querySelector('.stx-cp-title').textContent = title;
    dim.append(pop);
    document.body.append(dim);

    const svEl = pop.querySelector('.stx-cp-sv');
    const svThumb = pop.querySelector('.stx-cp-sv-thumb');
    const hueEl = pop.querySelector('.stx-cp-hue');
    const hueThumb = pop.querySelector('.stx-cp-hue-thumb');
    const previewEl = pop.querySelector('.stx-cp-preview');
    const hexInput = pop.querySelector('.stx-cp-hex');
    const resetBtn = pop.querySelector('.stx-cp-reset');
    const doneBtn = pop.querySelector('.stx-cp-done');

    const render = (emit = false) => {
        const hex = hsvToHex(state.h, state.s, state.v);
        svEl.style.background = `hsl(${state.h} 100% 50%)`;
        svThumb.style.left = `${(state.s * 100).toFixed(2)}%`;
        svThumb.style.top = `${((1 - state.v) * 100).toFixed(2)}%`;
        svThumb.style.background = hex;
        hueThumb.style.left = `${((state.h / 360) * 100).toFixed(2)}%`;
        hueThumb.style.background = `hsl(${state.h} 100% 50%)`;
        previewEl.style.background = hex;
        if (document.activeElement !== hexInput) hexInput.value = hex;
        if (emit) onChange?.(hex);
    };

    let cancelDrag = null;
    const bindDrag = (el, onPoint) => {
        const move = e => {
            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height) return;
            const x = clamp01((e.clientX - rect.left) / rect.width);
            const y = clamp01((e.clientY - rect.top) / rect.height);
            onPoint(x, y);
        };
        const onDown = e => {
            e.preventDefault();
            cancelDrag?.();
            el.setPointerCapture?.(e.pointerId);
            move(e);
            let frame = 0;
            let point;
            const flush = () => {
                frame = 0;
                move(point);
            };
            const onMove = ev => {
                if (ev.pointerId !== e.pointerId) return;
                ev.preventDefault();
                point = ev;
                if (!frame) frame = requestAnimationFrame(flush);
            };
            const onUp = ev => {
                if (ev && ev.pointerId !== e.pointerId) return;
                cancelDrag = null;
                if (frame) {
                    cancelAnimationFrame(frame);
                    if (ev) flush();
                }
                window.removeEventListener('pointermove', onMove);
                window.removeEventListener('pointerup', onUp);
                window.removeEventListener('pointercancel', onUp);
            };
            cancelDrag = onUp;
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
            window.addEventListener('pointercancel', onUp);
        };
        el.addEventListener('pointerdown', onDown);
    };

    bindDrag(svEl, (x, y) => {
        state.s = x;
        state.v = 1 - y;
        render(true);
    });

    bindDrag(hueEl, x => {
        state.h = Math.min(359, Math.round(x * 360));
        render(true);
    });

    pop.querySelector('.stx-cp-presets').addEventListener('click', e => {
        const btn = e.target.closest('[data-cp-hex]');
        if (!btn) return;
        const hex = normalizeHexColor(btn.dataset.cpHex);
        if (!hex) return;
        const rgb = hexToRgb(hex);
        Object.assign(state, rgbToHsv(rgb.r, rgb.g, rgb.b));
        render(true);
    });

    hexInput.addEventListener('input', () => {
        const hex = normalizeHexColor(hexInput.value);
        if (!hex) return;
        const rgb = hexToRgb(hex);
        Object.assign(state, rgbToHsv(rgb.r, rgb.g, rgb.b));
        render(true);
    });

    hexInput.addEventListener('keydown', e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
            e.preventDefault();
            closeColorPicker();
        }
    });

    resetBtn?.addEventListener('click', () => {
        onReset?.();
        closeColorPicker();
    });

    doneBtn.addEventListener('click', () => closeColorPicker());

    const positionPopover = () => {
        if (mobile || !anchor?.getBoundingClientRect) return;
        const z = uiZoom();
        const rect = anchor.getBoundingClientRect();
        const pw = pop.offsetWidth || 256;
        const ph = pop.offsetHeight || 292;
        const vw = window.innerWidth / z;
        const vh = window.innerHeight / z;
        const ar = {
            left: rect.left / z,
            right: rect.right / z,
            top: rect.top / z,
            bottom: rect.bottom / z,
        };
        let left = ar.right - pw;
        if (left < 12) left = ar.left;
        left = Math.max(12, Math.min(vw - pw - 12, left));
        let top = ar.bottom + 8;
        if (top + ph > vh - 12) top = ar.top - ph - 8;
        top = Math.max(12, Math.min(vh - ph - 12, top));
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;
    };

    const onDimDown = e => {
        if (e.target === dim) closeColorPicker();
    };
    const onKey = e => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeColorPicker();
        }
    };
    dim.addEventListener('pointerdown', onDimDown);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', positionPopover, { passive: true });

    render(false);
    positionPopover();
    const positionFrame = requestAnimationFrame(positionPopover);

    activeCleanup = () => {
        cancelDrag?.();
        cancelAnimationFrame(positionFrame);
        dim.removeEventListener('pointerdown', onDimDown);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', positionPopover);
        dim.remove();
    };
}
