// SlateTavern UI · Global Keyboard Shortcuts (Ctrl/⌘+\, Ctrl/⌘+., Esc layers).

import { closeTagPicker } from './tags.js';
import { isMenuOpen, closeMenu } from './menu.js';
import { isDialogOpen, closeDialog } from './dialog.js';
import { getSettings, setInspector, flag, closeSelect2s, hasVisibleNativePopup } from './util.js';
import { getLoaded } from './lazy.js';

let handler = null;

export function mount(api) {
    unmount();
    handler = e => {
        if (e.isComposing || e.keyCode === 229) return;
        const mod = e.ctrlKey || e.metaKey;
        if (mod && !e.altKey && !e.shiftKey) {
            const key = e.key.toLowerCase();
            if (key === '\\') {
                e.preventDefault();
                e.stopPropagation();
                api.setCollapsed(!flag.has('stx-side-collapsed'));
                return;
            }
            if (key === '.') {
                e.preventDefault();
                e.stopPropagation();
                setInspector();
                return;
            }
        }

        if (e.key === 'Escape' && !e.defaultPrevented) {
            if (isDialogOpen()) { closeDialog(); e.stopPropagation(); return; }
            if (closeTagPicker()) { e.preventDefault(); e.stopPropagation(); return; }
            if (document.getElementById('stx-color-picker-dim')) {
                getLoaded('color-picker')?.closeColorPicker();
                e.stopPropagation();
                return;
            }
            const apiPage = getLoaded('api');
            if (apiPage?.isSelectOpen()) { apiPage.closeSelect(); e.stopPropagation(); return; }
            const wb = getLoaded('worldbook');
            if (wb?.isWorldPickerOpen?.()) { wb.closeWorldPicker(); e.stopPropagation(); return; }
            if (document.querySelector('.select2-container--open')) { closeSelect2s(); e.stopPropagation(); return; }
            if (isMenuOpen()) { closeMenu(); e.stopPropagation(); return; }
            // Do not close Settings modal if a native popup or TavernHelper modal is on top
            if (hasVisibleNativePopup()) return;
            if (getSettings()?.canGoBackToMenu?.()) { getSettings().showMobileMenu(); e.stopPropagation(); return; }
            if (getSettings()?.isOpen?.()) { getSettings().close(); e.stopPropagation(); return; }
        }
    };
    document.addEventListener('keydown', handler, true);
}

export function unmount() {
    if (handler) document.removeEventListener('keydown', handler, true);
    handler = null;
}
