// SlateTavern UI · Mobile Bottom Floating Capsule Dock Hub (≤ 640px).
// Provides native 4-tab mobile navigation (对话 | 角色 | 世界书 | 设置) with smooth
// non-flashing tab transitions when on the Mobile Hub (no active chat).

import { icon } from './icons.js';
import { h, guard, flag, isPhone, getSettings } from './util.js';
import { setSegment } from './sidebar.js';

const TABS = [
    { id: 'chats',    label: '对话',   icon: 'message-square' },
    { id: 'chars',    label: '角色',   icon: 'users' },
    { id: 'wi',       label: '世界书', icon: 'book-open' },
    { id: 'settings', label: '设置',   icon: 'settings' },
];

let dock = null;
let currentTab = 'chats';
let onSegChange = null;
let onSetClosed = null;

export const getTab = () => currentTab;

function updateButtons() {
    if (!dock) return;
    document.body.dataset.stxMobileTab = currentTab;
    for (const b of dock.querySelectorAll('.stx-dock-tab')) {
        const active = b.dataset.dock === currentTab;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
    }
}

function replayAnim(el) {
    if (!el) return;
    el.classList.remove('stx-tab-anim');
    void el.offsetWidth;
    el.classList.add('stx-tab-anim');
    clearTimeout(el._stxAnimTimer);
    el._stxAnimTimer = setTimeout(() => el.classList.remove('stx-tab-anim'), 240);
}

export async function setTab(next, { silent = false } = {}) {
    if (!TABS.some(t => t.id === next)) next = 'chats';
    const prev = currentTab;
    currentTab = next;
    updateButtons();

    if (!isPhone()) return;
    const settings = getSettings();

    if (next === 'chats' || next === 'chars') {
        const wasSidebar = prev === 'chats' || prev === 'chars';
        setSegment(next, true);
        if (settings?.isOpen?.()) {
            await settings.close({ instant: true });
        }
        if (!silent && prev !== next) {
            replayAnim(wasSidebar
                ? document.querySelector('#stx-sidebar .stx-side-list')
                : document.getElementById('stx-sidebar'));
        }
        return;
    }

    if (next === 'wi') {
        await settings?.open?.('wi', { dockTab: true });
        if (!silent && prev !== next) {
            replayAnim(document.getElementById('WorldInfo'));
        }
        return;
    }

    if (next === 'settings') {
        await settings?.open?.(null, { dockTab: true });
        if (!silent && prev !== next) {
            replayAnim(document.querySelector('#stx-settings .stx-set-nav'));
        }
    }
}

/** Called when entering or leaving a chat so the Hub always resumes cleanly on 对话/角色 */
export function syncWelcomeState(isWelcome) {
    if (!dock) return;
    if (!isPhone()) return;
    if (!isWelcome) {
        // Entered a chat: reset Hub tab back to chats/chars cleanly
        if (currentTab === 'wi' || currentTab === 'settings') {
            currentTab = 'chats';
            updateButtons();
        }
        return;
    }
    // Returned to Mobile Hub: ensure active tab matches sidebar segment
    if (currentTab === 'chats' || currentTab === 'chars') {
        setSegment(currentTab, true);
    }
    updateButtons();
}

export function mount(shell) {
    unmount();
    dock = guard(h('nav'));
    dock.id = 'stx-mobile-dock';
    dock.setAttribute('role', 'tablist');
    dock.setAttribute('aria-label', '主导航');
    dock.innerHTML = TABS.map(t => `
        <button type="button" role="tab" class="stx-dock-tab" data-dock="${t.id}">
            ${icon(t.icon, 20)}
            <span>${t.label}</span>
        </button>
    `).join('');

    dock.addEventListener('click', e => {
        const b = e.target.closest('.stx-dock-tab');
        if (!b) return;
        setTab(b.dataset.dock);
    });

    onSegChange = e => {
        if (!isPhone() || !flag.has('stx-welcome')) return;
        const seg = e.detail;
        const mapped = seg === 'chats' ? 'chats' : 'chars';
        if (currentTab !== mapped) {
            currentTab = mapped;
            updateButtons();
        }
    };
    shell.addEventListener('stx-seg-change', onSegChange);

    onSetClosed = () => {
        if (!isPhone() || !flag.has('stx-welcome')) return;
        if (currentTab === 'wi' || currentTab === 'settings') {
            const sideSeg = document.getElementById('stx-sidebar')?.dataset?.segment;
            currentTab = sideSeg === 'chats' ? 'chats' : 'chars';
            updateButtons();
        }
    };
    document.addEventListener('stx-settings-closed', onSetClosed);

    document.body.append(dock);
    currentTab = 'chats';
    updateButtons();
}

export function unmount() {
    if (onSegChange) {
        document.getElementById('stx-shell')?.removeEventListener('stx-seg-change', onSegChange);
        onSegChange = null;
    }
    if (onSetClosed) {
        document.removeEventListener('stx-settings-closed', onSetClosed);
        onSetClosed = null;
    }
    dock?.remove();
    dock = null;
    delete document.body.dataset.stxMobileTab;
}
