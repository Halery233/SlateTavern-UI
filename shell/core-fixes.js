// SlateTavern UI · Core Isolation & Performance Engine.
// 1. Cleanly isolates (disables) SillyTavern's active theme `#custom-style` while
//    SlateTavern UI is mounted so third-party ST themes never clash
//    with our dark/light color system or form controls. Restored 100% on unmount().
// 2. Eliminates ST's global `body:has(...) #top-settings-holder:has(...)` streaming
//    bottleneck (~6x faster token streaming after opening drawers).
// Third-party :has() rules must keep matching nested and class-only changes.

const SUBJECT = '#top-settings-holder:has(.drawer-content.openDrawer:not(.fillLeft):not(.fillRight))';
const LIFTED = '.drawer-content.maximized, .drawer-content.open, #character_popup.open';
const CENTRED = '.drawer-content.openDrawer:not(.fillLeft):not(.fillRight)';

let mounted = false;
let isolateTheme = true;
let disabledCustomStyles = new Map(); // HTMLStyleElement -> prevDisabled
let removed = [];
let zIndex = null;
let watchClass = null;
let watchList = null;
let watchHead = null;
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
}

function adopt(sheet) {
    if (!sheet || isOwn(sheet)) return;
    if (isStCustomStyle(sheet.ownerNode)) {
        syncCustomStyleIsolation();
        return;
    }
    scanRulesSinglePass(sheet);
    ensureWatchers();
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
    if (bootScanRaf) { cancelAnimationFrame(bootScanRaf); bootScanRaf = 0; }
    if (bootScanTimer) { clearTimeout(bootScanTimer); bootScanTimer = 0; }
    watchClass?.disconnect();
    watchList?.disconnect();
    watchHead?.disconnect();
    watchClass = watchList = watchHead = null;
    for (const [link, onLoad] of pending) link.removeEventListener('load', onLoad);
    pending = [];
    restoreCustomStyles();
    if (zIndex) document.getElementById('top-settings-holder')?.style.removeProperty('z-index');
    for (const { owner, index, text } of removed.reverse()) {
        try { owner.insertRule(text, Math.min(index, owner.cssRules.length)); } catch { /* ignore */ }
    }
    removed = [];
    zIndex = null;
}
