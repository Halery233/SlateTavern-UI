// SlateTavern UI · Core Isolation & Performance Engine.
// 1. Cleanly isolates (disables) SillyTavern's active theme `#custom-style` while
//    SlateTavern UI is mounted so third-party ST themes never clash
//    with our dark/light color system or form controls. Restored 100% on unmount().
// 2. Eliminates ST's global `body:has(...) #top-settings-holder:has(...)` streaming
//    bottleneck (~6x faster token streaming after opening drawers).
// 3. Rewrites extension `body:has(.CLASS)` rules (e.g., TavernHelper's `.TH-popup`)
//    into zero-cost `body[data-stx-has-*]` attributes.

const SUBJECT = '#top-settings-holder:has(.drawer-content.openDrawer:not(.fillLeft):not(.fillRight))';
const LIFTED = '.drawer-content.maximized, .drawer-content.open, #character_popup.open';
const CENTRED = '.drawer-content.openDrawer:not(.fillLeft):not(.fillRight)';
const BODY_HAS = /^body:has\(\.(-?[_a-zA-Z][\w-]*)\)((?:::?[a-z-]+)?)$/;

let mounted = false;
let isolateTheme = true;
let disabledCustomStyles = new Map(); // HTMLStyleElement -> prevDisabled
let removed = [];
let zIndex = null;
let watchClass = null;
let watchList = null;
let rewritten = [];
let present = new Map();
let watchHas = null;
let watchHead = null;
let hasRaf = 0;
let bootScanRaf = 0;
let bootScanTimer = 0;
let pending = [];

const isOwn = sheet => sheet?.ownerNode?.dataset?.stxStyle === '1';
const isStCustomStyle = node => node instanceof HTMLStyleElement && (node.id === 'custom-style' || node.id === 'custom-theme-style');

export function setIsolateThemeCss(enabled) {
    isolateTheme = !!enabled;
    syncCustomStyleIsolation();
}

function syncCustomStyleIsolation() {
    if (!mounted) return;
    const nodes = document.querySelectorAll('style#custom-style, style#custom-theme-style');
    if (isolateTheme) {
        for (const el of nodes) {
            if (!disabledCustomStyles.has(el)) {
                disabledCustomStyles.set(el, !!el.disabled);
            }
            el.disabled = true;
            if (el.sheet) el.sheet.disabled = true;
        }
    } else {
        restoreCustomStyles();
    }
}

function restoreCustomStyles() {
    for (const [el, prev] of disabledCustomStyles) {
        if (el.isConnected) {
            el.disabled = prev;
            if (el.sheet) el.sheet.disabled = prev;
        }
    }
    disabledCustomStyles.clear();
}

function scanRulesSinglePass(owner) {
    let rules;
    try { rules = owner.cssRules; } catch { return; }
    for (let i = rules.length - 1; i >= 0; i--) {
        const r = rules[i];
        const sel = r.selectorText;
        if (!sel) {
            if (r.cssRules?.length) scanRulesSinglePass(r);
            continue;
        }
        if (sel.startsWith('body:has(') && sel.includes(SUBJECT) && r.style?.length === 1 && r.style.getPropertyValue('z-index')) {
            zIndex ??= [r.style.getPropertyValue('z-index'), r.style.getPropertyPriority('z-index')];
            removed.push({ owner, index: i, text: r.cssText });
            owner.deleteRule(i);
            continue;
        }
        const m = !r.cssRules?.length && BODY_HAS.exec(sel);
        if (m) {
            const attr = 'data-stx-has-' + m[1].toLowerCase().replace(/[^a-z0-9-]/g, '-');
            const text = r.cssText;
            const body = r.style.cssText;
            owner.deleteRule(i);
            owner.insertRule(`body[${attr}]${m[2]} { ${body} }`, i);
            rewritten.push({ owner, rule: owner.cssRules[i], text });
            if (!present.has(m[1])) {
                present.set(m[1], { attr, list: document.getElementsByClassName(m[1]), on: null });
            }
        }
    }
}

function applyZ() {
    const holder = document.getElementById('top-settings-holder');
    if (!holder || !zIndex) return;
    const lift = !!document.querySelector(LIFTED) && !!holder.querySelector(CENTRED);
    if (lift) holder.style.setProperty('z-index', zIndex[0], zIndex[1]);
    else holder.style.removeProperty('z-index');
}

function observeDrawers() {
    watchClass?.disconnect();
    for (const el of document.querySelectorAll('.drawer-content, #character_popup')) {
        watchClass?.observe(el, { attributes: true, attributeFilter: ['class'] });
    }
}

function addsClass(records, cls) {
    for (const r of records) {
        for (const n of r.addedNodes) {
            if (n.nodeType === 1 && (n.classList.contains(cls) || n.getElementsByClassName(cls).length)) return true;
        }
    }
    return false;
}

function syncHas() {
    for (const [, s] of present) {
        const on = s.list.length > 0;
        if (on !== s.on) {
            s.on = on;
            document.body.toggleAttribute(s.attr, on);
        }
    }
}

function scheduleSyncHas() {
    if (hasRaf) return;
    hasRaf = requestAnimationFrame(() => {
        hasRaf = 0;
        try { syncHas(); } catch { /* ignore */ }
    });
}

function ensureWatchers() {
    if (removed.length && !watchClass) {
        const run = () => { try { applyZ(); } catch { /* ignore */ } };
        watchClass = new MutationObserver(run);
        watchList = new MutationObserver(() => { observeDrawers(); run(); });
        for (const id of ['top-settings-holder', 'movingDivs']) {
            const el = document.getElementById(id);
            if (el) watchList.observe(el, { childList: true });
        }
        observeDrawers();
        run();
    }
    if (present.size && !watchHas) {
        // Observe direct children of body, #movingDivs & #chat (where popups/overlays/messages mount) —
        // NEVER subtree:true across all 10k nodes in #WorldInfo / #rm_extensions_block!
        watchHas = new MutationObserver(() => scheduleSyncHas());
        watchHas.observe(document.body, { childList: true });
        const mov = document.getElementById('movingDivs');
        if (mov) watchHas.observe(mov, { childList: true });
        const chat = document.getElementById('chat');
        if (chat) watchHas.observe(chat, { childList: true });
    }
}

function adopt(sheet) {
    if (!sheet || isOwn(sheet)) return;
    if (isStCustomStyle(sheet.ownerNode)) {
        syncCustomStyleIsolation();
        return;
    }
    scanRulesSinglePass(sheet);
    ensureWatchers();
    if (present.size) syncHas();
}

function adoptNode(node) {
    if (isStCustomStyle(node)) {
        syncCustomStyleIsolation();
        return;
    }
    if (node instanceof HTMLStyleElement) { adopt(node.sheet); return; }
    if (!(node instanceof HTMLLinkElement) || !/\bstylesheet\b/i.test(node.rel)) return;
    if (node.sheet) { adopt(node.sheet); return; }
    const onLoad = () => {
        pending = pending.filter(([l]) => l !== node);
        if (mounted) adopt(node.sheet);
    };
    pending.push([node, onLoad]);
    node.addEventListener('load', onLoad, { once: true });
}

export function mount({ isolateThemeCss = true } = {}) {
    if (mounted) return;
    mounted = true;
    isolateTheme = !!isolateThemeCss;
    // Isolate #custom-style synchronously on frame 0 so raw vanilla theme never flashes
    syncCustomStyleIsolation();

    watchHead = new MutationObserver(records => {
        for (const r of records) {
            for (const n of r.addedNodes) adoptNode(n);
        }
    });
    watchHead.observe(document.head, { childList: true });

    // Defer the full stylesheet rule scan (single-pass) until right after first paint so
    // cold boot curtain lifts without waiting on thousands of third-party CSS rules.
    const runInitialScan = () => {
        bootScanTimer = 0;
        if (!mounted) return;
        for (const sheet of document.styleSheets) adopt(sheet);
        for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
            if (!link.sheet) adoptNode(link);
        }
    };
    bootScanRaf = requestAnimationFrame(() => {
        bootScanRaf = 0;
        if (mounted) bootScanTimer = setTimeout(runInitialScan, 0);
    });
}

export function unmount() {
    if (!mounted) return;
    mounted = false;
    if (hasRaf) { cancelAnimationFrame(hasRaf); hasRaf = 0; }
    if (bootScanRaf) { cancelAnimationFrame(bootScanRaf); bootScanRaf = 0; }
    if (bootScanTimer) { clearTimeout(bootScanTimer); bootScanTimer = 0; }
    watchClass?.disconnect();
    watchList?.disconnect();
    watchHas?.disconnect();
    watchHead?.disconnect();
    watchClass = watchList = watchHas = watchHead = null;
    for (const [link, onLoad] of pending) link.removeEventListener('load', onLoad);
    pending = [];
    restoreCustomStyles();
    document.getElementById('top-settings-holder')?.style.removeProperty('z-index');
    for (const { owner, index, text } of removed.reverse()) {
        try { owner.insertRule(text, Math.min(index, owner.cssRules.length)); } catch { /* ignore */ }
    }
    removed = [];
    zIndex = null;
    for (const { owner, rule, text } of rewritten.reverse()) {
        try {
            const i = Array.prototype.indexOf.call(owner.cssRules, rule);
            if (i < 0) continue;
            owner.deleteRule(i);
            owner.insertRule(text, i);
        } catch { /* ignore */ }
    }
    rewritten = [];
    for (const { attr } of present.values()) document.body.removeAttribute(attr);
    present = new Map();
}
