// SlateTavern UI · Prompt Manager Editor (#completion_prompt_manager_popup) Enhancements.
// Converts the multi-select injection trigger box into clickable pill checkboxes while
// keeping SillyTavern's native <select> authoritative.

let cleanup = null;
let mountedPopup = null;

export function ensureMounted() {
    if (mountedPopup?.isConnected) return;
    mount();
}

export function mount() {
    unmount();
    const popup = document.getElementById('completion_prompt_manager_popup');
    const select = document.getElementById('completion_prompt_manager_popup_entry_form_injection_trigger');
    if (!popup || !select) {
        // Scope fallback wait strictly to #left-nav-panel direct children (NEVER document.body subtree!)
        const host = document.getElementById('left-nav-panel');
        if (!host) return;
        const waitMo = new MutationObserver(() => {
            if (document.getElementById('completion_prompt_manager_popup')
                && document.getElementById('completion_prompt_manager_popup_entry_form_injection_trigger')) {
                waitMo.disconnect();
                mount();
            }
        });
        waitMo.observe(host, { childList: true });
        cleanup = () => waitMo.disconnect();
        return;
    }
    mountedPopup = popup;

    const group = document.createElement('div');
    group.className = 'stx-prompt-triggers';
    group.setAttribute('role', 'group');

    const items = [];
    for (const option of select.options) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = option.value;
        const text = document.createElement('span');
        text.textContent = option.textContent;
        label.append(input, text);
        group.append(label);
        items.push({ input, option, text });
    }

    select.after(group);
    select.classList.add('stx-prompt-native');

    // Add a clean top-right close (×) button on #completion_prompt_manager_popup_edit header
    let closeBtn = null;
    const editTitle = popup.querySelector('#completion_prompt_manager_popup_edit > h3');
    if (editTitle && !popup.querySelector('.stx-prompt-top-close')) {
        closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'stx-prompt-top-close';
        closeBtn.setAttribute('aria-label', '关闭');
        closeBtn.title = '关闭';
        closeBtn.innerHTML = '&#10005;';
        closeBtn.addEventListener('click', () => {
            const nativeClose = popup.querySelector('#completion_prompt_manager_popup_entry_form_close, #completion_prompt_manager_popup_close_button, .completion_prompt_manager_popup_entry_form_close');
            if (nativeClose && getComputedStyle(nativeClose).display !== 'none') nativeClose.click();
            if (getComputedStyle(popup).display !== 'none') popup.style.display = 'none';
        });
        editTitle.after(closeBtn);
    }

    const sync = () => {
        for (const { input, option, text } of items) {
            input.checked = option.selected;
            input.disabled = select.disabled || option.disabled;
            text.textContent = option.textContent;
        }
    };

    const onChange = e => {
        const hit = items.find(x => x.input === e.target);
        if (!hit) return;
        hit.option.selected = hit.input.checked;
        select.dispatchEvent(new Event('change', { bubbles: true }));
    };

    group.addEventListener('change', onChange);
    select.addEventListener('change', sync);
    const mo = new MutationObserver(sync);
    mo.observe(popup, { attributes: true, attributeFilter: ['style'] });
    mo.observe(select, { attributes: true, childList: true, subtree: true, characterData: true });
    sync();

    cleanup = () => {
        mountedPopup = null;
        mo.disconnect();
        group.removeEventListener('change', onChange);
        select.removeEventListener('change', sync);
        select.classList.remove('stx-prompt-native');
        group.remove();
        closeBtn?.remove();
    };
}

export function unmount() {
    cleanup?.();
    cleanup = null;
}
