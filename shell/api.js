// SlateTavern UI · Modern API Connection Hub (#rm_api_block)
// Non-destructive refactor: builds a modern Hero Status Card, Profiles Quick-Switch Strip,
// and Collapsible Advanced/Secrets drawer that live-proxy SillyTavern's native #rm_api_block
// controls without moving core form inputs or breaking any provider / Connection Manager hook.

import { h, guard, isPhone } from './util.js';
import { icon } from './icons.js';

let root = null;
let hub = null;
let advCard = null;
let menuEl = null;
let menuOpen = false;
const profileItems = new WeakMap();
let openSelectPop = null;
let sheetDim = null;
const enhancedSelects = new Map(); // select -> { wrap, btn, pop, sync }
const autocompleteBefore = new WeakMap();
let mode = 'modern'; // 'modern' | 'native'
let advOpen = false;
let syncing = false;
let clickTimer = 0;
const syncTimers = new Set();
let rafId = 0;
let mo = null;
let onDocClick = null;
let onRootChange = null;
let onRootInput = null;
let onRootClick = null;

const TAG_CLASSES = [
    'stx-api-native-profiles',
    'stx-api-clutter',
    'stx-api-native-actions',
    'stx-api-adv-item',
    'stx-api-main-card',
];

function isVisible(el) {
    if (!el || !el.isConnected) return false;
    let cur = el;
    while (cur && cur !== root && cur !== document.body) {
        if (cur.hidden) return false;
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        cur = cur.parentElement;
    }
    return true;
}

/** Visible check ignoring our own modern-mode hiding AND inherited visibility:hidden during drawer switch */
function isNativelyActive(el) {
    if (!el || !el.isConnected) return false;
    let cur = el;
    while (cur && cur !== root && cur !== document.body) {
        if (cur.hidden) return false;
        const isOurHidden = cur.classList.contains('stx-api-native-actions')
            || cur.classList.contains('stx-api-native-profiles')
            || cur.classList.contains('stx-api-adv-item');
        if (!isOurHidden) {
            if (cur.style?.display === 'none' || cur.classList.contains('displayNone')) return false;
            const cs = getComputedStyle(cur);
            if (cs.display === 'none') return false;
        }
        cur = cur.parentElement;
    }
    return true;
}

function triggerChange(el) {
    if (!el) return;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    // The bubbling native change also reaches jQuery handlers.
    el.dispatchEvent(new Event('change', { bubbles: true }));
}

function findProfileSelect() {
    if (!root) return null;
    return root.querySelector('select#connection_profiles, select[id*="connection_profile"]');
}

function findProfileRow(sel) {
    if (!sel) return null;
    // Climb up to the container inside #rm_api_block that holds the heading + select + action buttons
    let cur = sel.parentElement;
    let best = cur;
    while (cur && cur !== root && cur.parentElement !== root) {
        if (cur.id === 'connection_profiles' || cur.id === 'connection_profiles_block' || cur.classList.contains('connection_profiles')) {
            best = cur;
            break;
        }
        // Stop before climbing into the main API wrapper
        if (cur.querySelector('#main_api, #chat_completion_source, #openai_api')) break;
        best = cur;
        cur = cur.parentElement;
    }
    // If direct child of root holds no #main_api, use it so heading ("API连接配置") is included
    if (cur && cur.parentElement === root && !cur.querySelector('#main_api, #chat_completion_source, #openai_api')) {
        best = cur;
    }
    return best;
}

function describeProfileBtn(btn) {
    const sig = `${btn.id || ''} ${btn.className || ''} ${btn.getAttribute('data-i18n') || ''} ${btn.title || ''} ${btn.textContent || ''}`.toLowerCase();
    if (/delete|trash|remove/.test(sig)) return { label: '删除当前配置', ic: 'trash', danger: true };
    if (/create|add|new|file-circle-plus/.test(sig)) return { label: '新建配置', ic: 'plus', danger: false };
    if (/update|save|floppy/.test(sig)) return { label: '更新保存当前', ic: 'check', danger: false };
    if (/rename|pen|edit/.test(sig)) return { label: '重命名配置', ic: 'pencil', danger: false };
    if (/restore|sync|recycle|refresh|rotate/.test(sig)) return { label: '同步 / 恢复配置', ic: 'refresh', danger: false };
    if (/info|circle-info/.test(sig)) return { label: '查看配置详情', ic: 'info', danger: false };
    const fallback = (btn.title || btn.getAttribute('aria-label') || btn.textContent || '操作').trim();
    return { label: fallback.slice(0, 18) || '操作', ic: 'sliders', danger: false };
}

function findActiveConnectBtn() {
    if (!root) return null;
    const candidates = [
        '#api_button_openai',
        '#api_button_textgenerationwebui',
        '#api_button',
        '#api_button_novel',
        '#api_button_koboldhorde',
        '#api_button_ooba',
        '[id^="api_button"]',
    ];
    for (const q of candidates) {
        for (const el of root.querySelectorAll(q)) {
            if (isNativelyActive(el)) return el;
        }
    }
    return null;
}

function findActiveLoadingBtn() {
    if (!root) return null;
    for (const el of root.querySelectorAll('.api_loading')) {
        if (hub?.contains(el) || advCard?.contains(el)) continue;
        if (isNativelyActive(el)) return el;
    }
    return null;
}

function findActiveTestBtn() {
    if (!root) return null;
    const candidates = [
        '#test_api_button',
        '#openai_test_button',
        '#api_test_message',
        '[id*="test_button"]',
        '[id*="test_message"]',
    ];
    for (const q of candidates) {
        for (const el of root.querySelectorAll(q)) {
            if (hub?.contains(el) || advCard?.contains(el)) continue;
            if (isNativelyActive(el)) return el;
        }
    }
    return null;
}

function findAdditionalParamsBtn() {
    if (!root) return null;
    for (const el of root.querySelectorAll('#customize_additional_parameters, #openai_custom_params, [id*="additional_param"]')) {
        if (hub?.contains(el) || advCard?.contains(el)) continue;
        if (isNativelyActive(el)) return el;
    }
    return null;
}

function findViewSecretsEl() {
    if (!root) return null;
    const direct = root.querySelector('#viewSecrets, #view_secrets, #show_secrets, [id*="view_secrets"]');
    if (direct && !hub?.contains(direct) && !advCard?.contains(direct)) return direct;
    return null;
}

function findAutoConnectCheckbox() {
    if (!root) return null;
    return root.querySelector('#auto-connect-checkbox, #auto_connect_checkbox, input[type="checkbox"][id*="auto_connect"], input[type="checkbox"][id*="autoconnect"]');
}

function readLiveStatus() {
    if (!root) return { online: false, text: '未连接' };
    // Check all online status indicators inside #rm_api_block, prefer natively active one
    const inds = Array.from(root.querySelectorAll('.online_status_indicator, [id^="online_status_indicator"]'))
        .filter(el => !hub?.contains(el));
    const activeInd = inds.find(isNativelyActive) || inds[0];
    const texts = Array.from(root.querySelectorAll('.online_status_text, [id^="online_status_text"]'))
        .filter(el => !hub?.contains(el));
    const activeTxt = texts.find(isNativelyActive) || texts[0];

    const rawText = (activeTxt?.textContent || '').trim();
    let online = false;
    if (activeInd) {
        const bg = getComputedStyle(activeInd).backgroundColor || '';
        const cls = `${activeInd.className || ''} ${activeInd.style?.backgroundColor || ''}`.toLowerCase();
        // Green dot detection (rgb(0..120, 140..255, 0..140) or 'green')
        const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
        if (m) {
            const [r, g, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
            if (g > 110 && g > r * 1.25 && g > b * 1.15) online = true;
        }
        if (/(?:^|\s)(?:green|online|valid|is-online)(?:\s|$)/.test(cls)) online = true;
    }
    if (rawText) {
        // Some providers report just the model name after connecting.
        online = !/(未连接|断开|失败|无连接|无效|错误|Not connected|No connection|Disconnected|Offline|Error|Invalid)/i.test(rawText);
    }
    return { online, text: rawText || (online ? '已连接' : '未连接') };
}

function readActiveMeta() {
    const mainSel = root?.querySelector('#main_api');
    const srcSel = root?.querySelector('#chat_completion_source');
    const profSel = findProfileSelect();

    const apiType = mainSel?.selectedOptions?.[0]?.textContent?.trim() || 'API';
    const isChatComp = !mainSel || mainSel.value === 'openai';
    const provider = (isChatComp && srcSel?.selectedOptions?.[0]?.textContent?.trim()) || apiType;
    const profile = profSel?.selectedOptions?.[0]?.textContent?.trim() || '';
    const profileVal = profSel?.value || '';

    // Discover active model name
    let model = '';
    const customModel = root?.querySelector('#custom_model_id');
    if (customModel && isNativelyActive(customModel) && customModel.value.trim()) {
        model = customModel.value.trim();
    }
    if (!model && root) {
        const modelSelects = root.querySelectorAll('select[id^="model_"], select[id$="_model"], select[id*="model_select"]');
        for (const s of modelSelects) {
            // Modern mode hides the native select itself, so check its visible proxy.
            const proxy = mode === 'modern' && enhancedSelects.get(s)?.wrap;
            if (!isNativelyActive(proxy || s)) continue;
            const val = s.value?.trim();
            const txt = s.selectedOptions?.[0]?.label?.trim();
            if (val && txt && !/^(none|未选择|请选择|--)$/i.test(txt)) {
                model = txt;
                break;
            }
        }
    }
    if (!model && root) {
        const modelInputs = root.querySelectorAll('input[id*="model"]:not([type="checkbox"]):not([type="hidden"])');
        for (const inp of modelInputs) {
            if (!isNativelyActive(inp)) continue;
            if (inp.value?.trim()) {
                model = inp.value.trim();
                break;
            }
        }
    }

    return {
        apiType,
        provider,
        profile: profileVal && !/^(none|<none>|无|未选择)$/i.test(profile) ? profile : '',
        model: model || '未选择模型',
    };
}

function clearNativeTags() {
    if (!root) return;
    root.querySelectorAll('span.stx-api-wrapped-text').forEach(sp => {
        sp.replaceWith(document.createTextNode(sp.textContent || ''));
    });
    for (const cls of TAG_CLASSES) {
        root.querySelectorAll(`.${cls}`).forEach(el => el.classList.remove(cls));
    }
}

function tagNativeDom() {
    if (!root) return;
    clearNativeTags();

    // 1. Tag native Connection Profiles block (replaced by our modern Profiles Strip)
    const profSel = findProfileSelect();
    const profRow = findProfileRow(profSel);
    if (profRow && profRow !== root && !profRow.querySelector('#main_api')) {
        profRow.classList.add('stx-api-native-profiles');
        // Also tag immediately preceding heading if it's a standalone "API连接配置" header
        const prev = profRow.previousElementSibling;
        if (prev && prev !== hub && !prev.querySelector('input, select, textarea') && /连接配置|Connection Profile/i.test(prev.textContent || '')) {
            prev.classList.add('stx-api-native-profiles');
        }
    }

    // 2. Keep URL preview intact (with clean <code> styling) so zero stray ":" ever appears;
    //    only hide the loose #title_api heading and enclose #main-API-selector-block in a card
    const titleApi = root.querySelector('#title_api');
    if (titleApi) titleApi.classList.add('stx-api-clutter');
    const mainApiWrap = root.querySelector('#main-API-selector-block') || root.querySelector('#main_api')?.parentElement;
    if (mainApiWrap && mainApiWrap !== root && !mainApiWrap.querySelector('#openai_api')) {
        mainApiWrap.classList.add('stx-api-main-card');
    }

    // 3. Keep Prompt Post-Processing (#custom_prompt_post_processing) always visible inside the main card
    //    (only the low-frequency Auto-Connect / Additional Params / Secrets live in #stx-api-adv-card)

    // 4. Tag redundant native bottom Connect/Test/Status & Auto-connect/Secrets rows
    //    (use exact ST containers: connect/test flex row, .online_status, and auto-connect/viewSecrets row)
    const connectBtn = findActiveConnectBtn() || findActiveLoadingBtn();
    if (connectBtn) {
        const row = connectBtn.parentElement;
        if (row && row !== root && !row.querySelector('input[type="text"], input[type="password"], select, textarea')) {
            row.classList.add('stx-api-native-actions');
        }
    }
    for (const stRow of root.querySelectorAll('.online_status')) {
        if (!hub?.contains(stRow) && !advCard?.contains(stRow)) {
            stRow.classList.add('stx-api-native-actions');
        }
    }
    const autoCb = findAutoConnectCheckbox();
    if (autoCb) {
        const row = autoCb.closest('.flex-container') || autoCb.closest('label')?.parentElement || autoCb.parentElement;
        if (row && row !== root && !row.contains(advCard) && !row.querySelector('input[type="text"], input[type="password"], select, textarea')) {
            row.classList.add('stx-api-native-actions');
        }
    }
    const secEl = findViewSecretsEl();
    if (secEl) {
        const row = secEl.closest('.flex-container');
        if (row && row !== root && !row.contains(advCard) && !row.querySelector('input[type="text"], input[type="password"], select, textarea')) {
            row.classList.add('stx-api-native-actions');
        } else {
            secEl.classList.add('stx-api-native-actions');
        }
    }
}

function closeMenu() {
    menuOpen = false;
    if (!menuEl || menuEl.hidden) return;
    const manage = hub?.querySelector('[data-act="manage-profiles"]');
    manage?.setAttribute('aria-expanded', 'false');
    if (menuEl.contains(document.activeElement)) manage?.focus({ preventScroll: true });
    menuEl.hidden = true;
}

function openAsMobileSheet(pop, list) {
    sheetDim?.remove();
    const dim = guard(h('div'));
    dim.id = 'stx-api-sel-dim';
    dim.addEventListener('click', e => {
        if (e.target === dim) closeSelectPop();
    });
    pop.classList.remove('is-up');
    pop.classList.add('is-sheet');
    if (list) list.style.maxHeight = '';
    dim.append(pop);
    document.body.append(dim);
    sheetDim = dim;
}

export const isSelectOpen = () => !!openSelectPop || menuOpen;
export function closeSelect() {
    closeMenu();
    closeSelectPop();
}

function closeSelectPop() {
    if (!openSelectPop) return;
    const { wrap, pop, list, sheet, dispose } = openSelectPop;
    openSelectPop = null;
    dispose();
    pop.hidden = true;
    pop.classList.remove('is-sheet', 'is-up');
    if (list) list.style.maxHeight = '';
    if (sheet && wrap?.isConnected && pop.parentElement !== wrap) {
        wrap.append(pop);
    }
    sheetDim?.remove();
    sheetDim = null;
    wrap.classList.remove('is-open');
}

// Models and profiles share the same selection lifecycle. Only the open popup
// retains rows or observes the native options.
function bindPicker(wrap, getSelect, profile = false) {
    const btn = wrap.querySelector('.stx-api-sel-btn');
    const pop = wrap.querySelector('.stx-api-sel-pop');
    const searchWrap = pop.querySelector('.stx-api-sel-search');
    const input = searchWrap.querySelector('input');
    const list = pop.querySelector('.stx-api-sel-list');
    btn.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-label', profile ? '筛选配置' : '筛选选项');

    btn.addEventListener('click', e => {
        e.stopPropagation();
        const wasOpen = openSelectPop?.wrap === wrap;
        closeMenu();
        closeSelectPop();
        const sel = getSelect();
        if (wasOpen || !sel || !root?.contains(sel) || sel.matches(':disabled')) return;

        const rows = new Map();
        const byButton = new WeakMap();
        const groups = [];
        const empty = h('div', 'stx-api-sel-empty', profile ? '无匹配配置' : '无匹配项');
        const check = h('span');
        check.innerHTML = icon('check', 13);
        let selected = null;
        let needle = '';
        let scrollFrame = 0;
        let focusTimer = 0;
        const sheet = isPhone();
        const current = () => root?.isConnected && root.classList.contains('openDrawer')
            && root.contains(sel) && root.contains(wrap) && getSelect() === sel
            && !sel.multiple && !sel.matches(':disabled') && !sel.hidden && !wrap.hidden
            && (profile || (sel.style.display !== 'none' && !sel.classList.contains('displayNone')))
            && !wrap.closest('[hidden], .displayNone');
        const labelOf = opt => {
            const text = opt.label.trim();
            return profile && (!opt.value || /^(<none>|none)$/i.test(text)) ? '未选择配置（无）' : text;
        };
        function syncSelection() {
            if (!current()) return closeSelectPop();
            const next = rows.get(sel.selectedOptions[0])?.item;
            if (selected === next) return;
            selected?.classList.remove('is-active');
            check.remove();
            selected = next;
            if (selected) {
                selected.classList.add('is-active');
                selected.append(check);
            }
        }
        function filter() {
            let count = 0;
            for (const group of groups) group.shown = false;
            for (const { item, key, group } of rows.values()) {
                const show = !needle || key.includes(needle);
                if (item.hidden === show) item.hidden = !show;
                if (!show) continue;
                if (group && !group.shown) {
                    group.shown = true;
                    group.heading.hidden = !group.label && !count;
                }
                count++;
            }
            for (const group of groups) if (!group.shown) group.heading.hidden = true;
            empty.hidden = count > 0;
            searchWrap.hidden = rows.size <= 8 && !input.value;
        }
        function build() {
            if (!current()) return closeSelectPop();
            const frag = document.createDocumentFragment();
            groups.length = 0;
            rows.clear();
            function add(opt, group = null) {
                if (opt.tagName !== 'OPTION' || opt.hidden) return;
                const label = labelOf(opt);
                if (!label) return;
                const item = h('button', 'stx-api-sel-opt');
                item.type = 'button';
                item.disabled = opt.matches(':disabled');
                item.append(h('span', 'stx-api-sel-opt-txt', label));
                const value = opt.value;
                const key = (profile ? label : label + '\n' + value).toLowerCase();
                rows.set(opt, { item, key, group, label, value });
                byButton.set(item, opt);
                frag.append(item);
            }
            for (const child of sel.children) {
                if (child.hidden) continue;
                if (child.tagName === 'OPTGROUP') {
                    const label = child.label.trim();
                    const heading = h('div', label ? 'stx-api-sel-group' : 'stx-api-sel-sep', label);
                    const group = { heading, label };
                    groups.push(group);
                    frag.append(heading);
                    for (const opt of child.children) add(opt, group);
                } else add(child);
            }
            frag.append(empty);
            filter();
            syncSelection();
            list.replaceChildren(frag);
        }
        function choose(event) {
            event.stopPropagation();
            const item = event.target.closest('.stx-api-sel-opt');
            const opt = byButton.get(item);
            const row = rows.get(opt);
            if (!row || row.item !== item || item.hidden) return;
            if (!current() || !isNativelyActive(wrap) || (!profile && sel.classList.contains('select2-hidden-accessible'))) return closeSelectPop();
            // Guard against native changes before the observer callback runs.
            if (!sel.contains(opt) || opt.matches(':disabled') || opt.hidden || opt.parentElement.hidden
                || opt.value !== row.value || labelOf(opt) !== row.label) return;
            closeSelectPop();
            if (!opt.selected) {
                sel.selectedIndex = opt.index;
                triggerChange(sel);
            }
            scheduleSync();
        }
        function onInput(event) {
            if (event.isComposing) return;
            const next = input.value.trim().toLowerCase();
            if (needle === next) return;
            needle = next;
            filter();
            if (!scrollFrame) scrollFrame = requestAnimationFrame(() => {
                scrollFrame = 0;
                list.scrollTop = 0;
            });
        }
        const observer = new MutationObserver(() => {
            build();
            scheduleSync();
        });
        function dispose() {
            observer.disconnect();
            clearTimeout(focusTimer);
            cancelAnimationFrame(scrollFrame);
            list.removeEventListener('click', choose);
            input.removeEventListener('input', onInput);
            input.removeEventListener('compositionend', onInput);
            btn.setAttribute('aria-expanded', 'false');
            rows.clear();
            list.replaceChildren();
        }

        openSelectPop = { wrap, pop, list, sheet, dispose, syncSelection };
        input.value = '';
        build();
        if (!openSelectPop) return;
        observer.observe(sel, {
            childList: true, characterData: true, subtree: true,
            attributeFilter: ['selected', 'value', 'hidden', 'disabled', 'label'],
        });
        list.addEventListener('click', choose);
        input.addEventListener('input', onInput);
        input.addEventListener('compositionend', onInput);
        btn.setAttribute('aria-expanded', 'true');
        pop.hidden = false;
        wrap.classList.add('is-open');
        if (sheet) {
            openAsMobileSheet(pop, list);
        } else {
            const rect = btn.getBoundingClientRect();
            const host = root.getBoundingClientRect();
            const below = Math.min(window.innerHeight, host.bottom) - rect.bottom - 12;
            const above = rect.top - Math.max(0, host.top) - 12;
            const up = below < 260 && above > below;
            pop.classList.toggle('is-up', up);
            const available = (up ? above : below) - (searchWrap.hidden ? 0 : 44) - 12;
            list.style.maxHeight = Math.max(120, Math.min(280, Math.floor(available))) + 'px';
            if (!searchWrap.hidden) focusTimer = setTimeout(() => {
                if (current() && !searchWrap.hidden) input.focus();
            }, 0);
        }
        list.scrollTop = 0;
        selected?.scrollIntoView({ block: sheet ? 'center' : 'nearest' });
    });
    input.addEventListener('click', e => e.stopPropagation());
}

function enhanceSelect(sel) {
    if (!sel || !sel.isConnected || enhancedSelects.has(sel)) return;
    if (sel.multiple || sel.classList.contains('select2-hidden-accessible')) return;

    const wrap = h('div', 'stx-api-sel');
    const btn = h('button', 'stx-api-sel-btn');
    btn.type = 'button';
    const lab = h('span', 'stx-api-sel-label', '');
    const chev = h('span', 'stx-api-sel-chev');
    chev.innerHTML = icon('chevron-down', 14);
    btn.append(lab, chev);

    const pop = h('div', 'stx-api-sel-pop');
    pop.hidden = true;
    const searchWrap = h('div', 'stx-api-sel-search');
    const searchInput = h('input', 'stx-api-sel-search-inp');
    searchInput.type = 'text';
    searchInput.placeholder = '搜索...';
    searchInput.autocomplete = 'off';
    searchWrap.append(searchInput);
    const list = h('div', 'stx-api-sel-list');
    pop.append(searchWrap, list);

    wrap.append(btn, pop);
    sel.after(wrap);
    sel.classList.add('stx-api-sel-native');

    bindPicker(wrap, () => sel);
    const syncLabel = () => {
        const cur = sel.selectedOptions?.[0];
        const label = (cur?.label || sel.value || '请选择').trim();
        if (lab.textContent !== label) lab.textContent = label;
        btn.disabled = sel.matches(':disabled');
        wrap.hidden = sel.hidden || sel.style.display === 'none' || sel.classList.contains('displayNone');
    };
    enhancedSelects.set(sel, { wrap, btn, pop, sync: syncLabel });
}

function syncEnhancedSelects() {
    if (!root) return;
    // Suppress Chromium/WebView2 form-history autofill bubbles (Chromium ignores autocomplete="off",
    // but respects autocomplete="new-password" on text/url/password inputs)
    for (const inp of root.querySelectorAll('input[type="text"], input[type="password"], input[type="url"]')) {
        if (hub?.contains(inp) || advCard?.contains(inp)) continue;
        if (inp.getAttribute('autocomplete') !== 'new-password') {
            autocompleteBefore.set(inp, inp.getAttribute('autocomplete'));
            inp.setAttribute('autocomplete', 'new-password');
        }
    }
    for (const [sel, entry] of enhancedSelects) {
        if (root.contains(sel) && root.contains(entry.wrap) && sel.parentElement === entry.wrap.parentElement
            && !sel.multiple && !sel.classList.contains('select2-hidden-accessible')) continue;
        if (openSelectPop?.wrap === entry.wrap) closeSelectPop();
        sel.classList.remove('stx-api-sel-native');
        entry.wrap.remove();
        enhancedSelects.delete(sel);
    }
    const targets = root.querySelectorAll(
        '#main_api, #chat_completion_source, select[id^="model_"], select[id$="_model"], select[id*="model_select"], #custom_prompt_post_processing, #openai_prompt_post_processing'
    );
    for (const sel of targets) {
        if (hub?.contains(sel) || advCard?.contains(sel)) continue;
        if (!enhancedSelects.has(sel)) enhanceSelect(sel);
        enhancedSelects.get(sel)?.sync();
    }
}

function renderProfiles() {
    if (!hub) return;
    const sec = hub.querySelector('.stx-api-profiles');
    const selSlot = hub.querySelector('.stx-api-profile-select');
    const manageBtn = hub.querySelector('[data-act="manage-profiles"]');
    if (!sec || !selSlot) return;

    const profSel = findProfileSelect();
    if (!profSel) {
        closeMenu();
        if (menuEl?.childElementCount) menuEl.replaceChildren();
        sec.hidden = true;
        return;
    }
    sec.hidden = false;
    selSlot.querySelector('.stx-api-profile-btn').disabled = profSel.matches(':disabled');

    const curOpt = profSel.selectedOptions?.[0];
    const curLabel = (curOpt && curOpt.value !== '' && !/^(<none>|none)$/i.test(curOpt.label.trim()))
        ? curOpt.label.trim()
        : '未选择配置';
    const labelEl = selSlot.querySelector('.stx-api-sel-label');
    if (labelEl && labelEl.textContent !== curLabel) labelEl.textContent = curLabel;

    // Preserve focus while the host refreshes connection status or button labels.
    const profRow = findProfileRow(profSel);
    const nativeBtns = profRow && profRow !== root
        ? Array.from(profRow.querySelectorAll('.menu_button, button')).filter(b => !b.hidden && !b.classList.contains('displayNone') && b.style.display !== 'none')
        : [];
    if (!nativeBtns.length) closeMenu();
    if (manageBtn) manageBtn.hidden = !nativeBtns.length;
    if (!menuEl) return;
    const focused = document.activeElement;
    const hadFocus = menuEl.contains(focused);
    const keep = new Set();
    for (const nb of nativeBtns) {
        const info = describeProfileBtn(nb);
        let item = profileItems.get(nb);
        if (!item) {
            item = h('button', 'stx-api-menu-item');
            item.type = 'button';
            item.addEventListener('click', e => {
                e.stopPropagation();
                if (!menuOpen || !menuEl?.contains(item) || !root?.contains(nb) || nb.matches(':disabled, [aria-disabled="true"], [hidden], .displayNone') || nb.style.display === 'none') return;
                closeMenu();
                nb.click();
                syncLater(120);
            });
            profileItems.set(nb, item);
        }
        if (item.dataset.icon !== info.ic) {
            item.dataset.icon = info.ic;
            item.innerHTML = icon(info.ic, 14) + '<span></span>';
        }
        const text = item.querySelector('span');
        if (text.textContent !== info.label) text.textContent = info.label;
        item.classList.toggle('is-danger', info.danger);
        const disabled = nb.matches(':disabled, [aria-disabled="true"]');
        if (item.disabled !== disabled) item.disabled = disabled;
        keep.add(item);
    }
    for (const item of [...menuEl.children]) if (!keep.has(item)) item.remove();
    let next = menuEl.firstElementChild;
    for (const item of keep) {
        if (item !== next) menuEl.insertBefore(item, next);
        next = item.nextElementSibling;
    }
    if (hadFocus && (focused.disabled || focused !== document.activeElement)) {
        const target = keep.has(focused) && !focused.disabled ? focused : manageBtn;
        target?.focus({ preventScroll: true });
    }
}

function renderHero() {
    if (!hub) return;
    const st = readLiveStatus();
    const meta = readActiveMeta();

    const dot = hub.querySelector('.stx-api-dot');
    if (dot) dot.classList.toggle('is-online', st.online);

    const modelEl = hub.querySelector('.stx-api-hero-model');
    if (modelEl) {
        modelEl.textContent = meta.model;
        modelEl.title = meta.model;
    }

    const stWord = hub.querySelector('.stx-api-state-word');
    if (stWord) {
        stWord.textContent = st.text;
        stWord.classList.toggle('is-online', st.online);
    }

    const connectBtn = hub.querySelector('[data-act="connect"]');
    const testBtn = hub.querySelector('[data-act="test"]');
    const modeBtn = hub.querySelector('[data-act="toggle-mode"]');
    const nativeConn = findActiveConnectBtn();
    const nativeLoad = findActiveLoadingBtn();
    if (connectBtn) {
        connectBtn.hidden = !nativeConn && !nativeLoad;
        const span = connectBtn.querySelector('span');
        if (span) span.textContent = nativeLoad && !nativeConn ? '连接中...' : '连接';
    }
    if (testBtn) testBtn.hidden = !findActiveTestBtn();
    if (modeBtn) {
        modeBtn.classList.toggle('is-active', mode === 'native');
        modeBtn.title = mode === 'native' ? '切回现代精简视图' : '切换酒馆原生表单';
        modeBtn.setAttribute('aria-label', modeBtn.title);
    }
}

function renderAdvCard() {
    if (!advCard) return;
    advCard.classList.toggle('is-open', advOpen);
    if (root) root.dataset.stxApiAdv = advOpen ? '1' : '0';

    const autoCb = findAutoConnectCheckbox();
    const autoRow = advCard.querySelector('[data-row="auto-connect"]');
    const autoToggle = advCard.querySelector('[data-bind="auto-connect"]');
    if (autoRow && autoToggle) {
        autoRow.hidden = !autoCb;
        if (autoCb) autoToggle.checked = !!autoCb.checked;
    }

    const paramsBtn = advCard.querySelector('[data-act="params"]');
    const secretsBtn = advCard.querySelector('[data-act="secrets"]');
    if (paramsBtn) paramsBtn.hidden = !findAdditionalParamsBtn();
    if (secretsBtn) secretsBtn.hidden = !findViewSecretsEl();

    const summary = advCard.querySelector('.stx-api-adv-summary');
    if (summary) {
        const parts = [];
        if (autoCb) parts.push(autoCb.checked ? '自动连接: 开' : '自动连接: 关');
        if (findAdditionalParamsBtn()) parts.push('附加参数');
        if (findViewSecretsEl()) parts.push('密钥管理');
        summary.textContent = parts.join(' · ') || '后处理与连接选项';
    }
}

export function sync() {
    if (!root?.classList.contains('openDrawer') || !hub || syncing) return;
    syncing = true;
    try {
        root.dataset.stxApiMode = mode;
        root.dataset.stxApiAdv = advOpen ? '1' : '0';
        tagNativeDom();
        syncEnhancedSelects();
        renderHero();
        renderProfiles();
        renderAdvCard();
        openSelectPop?.syncSelection();
    } finally {
        mo?.takeRecords?.();
        syncing = false;
    }
}

function syncLater(delay) {
    const timer = setTimeout(() => {
        syncTimers.delete(timer);
        scheduleSync();
    }, delay);
    syncTimers.add(timer);
}

export function scheduleSync() {
    if (rafId || !root?.classList.contains('openDrawer')) return;
    rafId = requestAnimationFrame(() => {
        rafId = 0;
        sync();
    });
}

function buildHub() {
    const el = h('div', 'stx-api-hub');
    el.id = 'stx-api-hub';
    el.innerHTML = `
        <div class="stx-api-card">
            <div class="stx-api-hero">
                <div class="stx-api-hero-main">
                    <div class="stx-api-hero-title">
                        <span class="stx-api-dot"></span>
                        <span class="stx-api-hero-model">未选择模型</span>
                        <span class="stx-api-state-word"></span>
                    </div>
                </div>
                <div class="stx-api-hero-actions">
                    <button type="button" class="stx-api-btn" data-act="test">
                        ${icon('play', 12)}<span>测试</span>
                    </button>
                    <button type="button" class="stx-api-btn is-primary" data-act="connect">
                        ${icon('plug', 13)}<span>连接</span>
                    </button>
                </div>
                <button type="button" class="stx-api-btn is-icon stx-api-mode-btn" data-act="toggle-mode" title="切换酒馆原生表单" aria-label="切换酒馆原生表单">
                    ${icon('ellipsis', 15)}
                </button>
            </div>
            <div class="stx-api-profiles">
                <span class="stx-api-profiles-title">配置</span>
                <div class="stx-api-sel stx-api-profile-select">
                    <button type="button" class="stx-api-sel-btn stx-api-profile-btn">
                        <span class="stx-api-sel-label">未选择配置</span>
                        <span class="stx-api-sel-chev">${icon('chevron-down', 13)}</span>
                    </button>
                    <div class="stx-api-sel-pop" hidden>
                        <div class="stx-api-sel-search" hidden><input type="text" class="stx-api-sel-search-inp" placeholder="搜索配置..." autocomplete="off"></div>
                        <div class="stx-api-sel-list"></div>
                    </div>
                </div>
                <div class="stx-api-manage-wrap">
                    <button type="button" class="stx-api-manage-btn" data-act="manage-profiles" aria-expanded="false">
                        <span>管理</span>${icon('chevron-down', 12)}
                    </button>
                    <div class="stx-api-menu" hidden></div>
                </div>
            </div>
        </div>
    `;

    menuEl = el.querySelector('.stx-api-menu');

    // Wire modern searchable profile selector dropdown
    bindPicker(el.querySelector('.stx-api-profile-select'), findProfileSelect, true);

    el.querySelector('[data-act="connect"]').addEventListener('click', () => {
        const nb = findActiveConnectBtn() || findActiveLoadingBtn();
        if (nb) {
            nb.click();
            syncLater(150);
            syncLater(900);
        }
    });
    el.querySelector('[data-act="test"]').addEventListener('click', () => {
        const nb = findActiveTestBtn();
        if (nb) nb.click();
    });
    el.querySelector('[data-act="toggle-mode"]').addEventListener('click', () => {
        mode = mode === 'modern' ? 'native' : 'modern';
        closeMenu();
        closeSelectPop();
        sync();
    });
    el.querySelector('[data-act="manage-profiles"]').addEventListener('click', e => {
        e.stopPropagation();
        closeSelectPop();
        if (menuOpen) return closeMenu();
        if (!menuEl.childElementCount || e.currentTarget.hidden) return;
        menuOpen = true;
        e.currentTarget.setAttribute('aria-expanded', 'true');
        menuEl.hidden = false;
    });

    return el;
}

function buildAdvCard() {
    const el = h('div', 'stx-api-adv-card');
    el.id = 'stx-api-adv-card';
    el.innerHTML = `
        <button type="button" class="stx-api-adv-head" data-act="toggle-adv">
            <span class="stx-api-adv-title">${icon('sliders', 14)}<span>高级与密钥</span></span>
            <span class="stx-api-adv-summary">后处理与连接选项</span>
            <span class="stx-api-adv-chev">${icon('chevron-down', 14)}</span>
        </button>
        <div class="stx-api-adv-body">
            <label class="stx-api-adv-row" data-row="auto-connect">
                <span>自动连接到上次的服务器</span>
                <input type="checkbox" data-bind="auto-connect">
            </label>
            <div class="stx-api-adv-actions">
                <button type="button" class="stx-api-btn" data-act="params">${icon('sliders', 13)}<span>附加参数</span></button>
                <button type="button" class="stx-api-btn" data-act="secrets">${icon('info', 13)}<span>查看隐藏的 API 密钥</span></button>
            </div>
        </div>
    `;

    el.querySelector('[data-act="toggle-adv"]').addEventListener('click', () => {
        advOpen = !advOpen;
        renderAdvCard();
    });
    el.querySelector('[data-bind="auto-connect"]').addEventListener('change', e => {
        const autoCb = findAutoConnectCheckbox();
        if (autoCb && autoCb.checked !== e.target.checked) {
            autoCb.checked = e.target.checked;
            triggerChange(autoCb);
            scheduleSync();
        }
    });
    el.querySelector('[data-act="params"]').addEventListener('click', () => {
        findAdditionalParamsBtn()?.click();
    });
    el.querySelector('[data-act="secrets"]').addEventListener('click', () => {
        findViewSecretsEl()?.click();
    });

    return el;
}

export function ensureMounted() {
    if (root?.isConnected && hub?.isConnected) {
        scheduleSync();
        return;
    }
    mount();
}

export function mount() {
    unmount();
    root = document.getElementById('rm_api_block');
    if (!root) return;

    hub = buildHub();
    advCard = buildAdvCard();
    root.prepend(hub);
    root.append(advCard);

    onRootChange = () => scheduleSync();
    onRootInput = e => {
        if (e.target?.id === 'custom_model_id' || e.target?.id?.includes('model')) scheduleSync();
    };
    onRootClick = e => {
        if (hub?.contains(e.target) || advCard?.contains(e.target) || e.target.closest?.('.stx-api-sel')) return;
        clearTimeout(clickTimer);
        clickTimer = setTimeout(scheduleSync, 80);
    };
    onDocClick = e => {
        if (menuOpen && menuEl && !hub?.contains(e.target)) closeMenu();
        if (openSelectPop && !openSelectPop.wrap.contains(e.target) && !openSelectPop.pop.contains(e.target)) closeSelectPop();
    };

    root.addEventListener('change', onRootChange, true);
    root.addEventListener('input', onRootInput, true);
    root.addEventListener('click', onRootClick, true);
    document.addEventListener('click', onDocClick);

    // Watch profile options & online status updates only while API panel is open (cheap, loop-free)
    mo = new MutationObserver(records => {
        if (syncing) return;
        if (!root?.classList.contains('openDrawer')) {
            if (menuOpen) closeMenu();
            closeSelectPop();
            return;
        }
        const external = records.some(r => {
            const t = r.target;
            if (!t || hub?.contains(t) || advCard?.contains(t)) return false;
            const el = t.nodeType === Node.ELEMENT_NODE ? t : t.parentElement;
            return !el?.closest('.stx-api-sel');
        });
        if (external) scheduleSync();
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class', 'disabled', 'aria-disabled', 'hidden', 'selected', 'label', 'multiple', 'title', 'aria-label'] });

    scheduleSync();
}

export function unmount() {
    clearTimeout(clickTimer);
    for (const timer of syncTimers) clearTimeout(timer);
    syncTimers.clear();
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    mo?.disconnect();
    mo = null;
    if (root) {
        if (onRootChange) root.removeEventListener('change', onRootChange, true);
        if (onRootInput) root.removeEventListener('input', onRootInput, true);
        if (onRootClick) root.removeEventListener('click', onRootClick, true);
        for (const inp of root.querySelectorAll('input')) {
            if (!autocompleteBefore.has(inp)) continue;
            const old = autocompleteBefore.get(inp);
            if (inp.getAttribute('autocomplete') === 'new-password') {
                if (old === null) inp.removeAttribute('autocomplete');
                else inp.setAttribute('autocomplete', old);
            }
            autocompleteBefore.delete(inp);
        }
        clearNativeTags();
        delete root.dataset.stxApiMode;
        delete root.dataset.stxApiAdv;
    }
    if (onDocClick) document.removeEventListener('click', onDocClick);
    onDocClick = onRootChange = onRootInput = onRootClick = null;
    closeSelectPop();
    for (const [sel, entry] of enhancedSelects) {
        sel.classList.remove('stx-api-sel-native');
        entry.wrap.remove();
    }
    enhancedSelects.clear();
    hub?.remove();
    advCard?.remove();
    hub = advCard = menuEl = root = null;
    menuOpen = false;
}
