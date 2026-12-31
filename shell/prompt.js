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
    const selector = 'select#completion_prompt_manager_popup_entry_form_injection_trigger';
    const select = popup?.querySelector(selector);
    if (!select) {
        const host = popup || document.getElementById('left-nav-panel') || document.body;
        const wait = new MutationObserver(() => {
            if (popup ? popup.querySelector(selector) : document.getElementById('completion_prompt_manager_popup')) mount();
        });
        wait.observe(host, { childList: true, subtree: !!popup });
        if (!popup && host !== document.body) wait.observe(document.body, { childList: true });
        cleanup = () => wait.disconnect();
        return;
    }
    mountedPopup = popup;

    const group = document.createElement('div');
    group.className = 'stx-prompt-triggers';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', '触发条件');
    const items = new Map();
    const hidden = option => option.hidden || option.parentElement?.hidden;
    const disabled = option => select.matches(':disabled') || option.matches(':disabled');

    function sync() {
        group.hidden = select.hidden;
        const focus = document.activeElement;
        for (const [option, item] of items) {
            if (select.contains(option)) continue;
            item.label.remove();
            items.delete(option);
        }
        let cursor = group.firstElementChild;
        for (const option of select.options) {
            if (!items.has(option)) {
                const label = document.createElement('label');
                const input = document.createElement('input');
                input.type = 'checkbox';
                const text = document.createElement('span');
                label.append(input, text);
                items.set(option, { label, input, text });
                input.addEventListener('change', () => {
                    if (!popup.isConnected || !popup.contains(select) || !popup.contains(label)
                        || !select.contains(option) || select.hidden || hidden(option) || disabled(option)
                        || input.value !== option.value || text.textContent !== option.label) {
                        sync();
                        return;
                    }
                    option.selected = input.checked;
                    select.dispatchEvent(new Event('change', { bubbles: true }));
                });
            }
            const { label, input, text } = items.get(option);
            label.hidden = hidden(option);
            input.value = option.value;
            input.checked = option.selected;
            input.disabled = disabled(option);
            if (text.textContent !== option.label) text.textContent = option.label;
            if (label !== cursor) group.insertBefore(label, cursor);
            cursor = label.nextElementSibling;
        }
        if (group.contains(focus) && focus !== document.activeElement) focus.focus({ preventScroll: true });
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

    select.addEventListener('change', sync);
    select.addEventListener('input', sync);
    const jq = window.jQuery?.(select);
    const onJquery = e => { if (!e.originalEvent) sync(); };
    jq?.on('change.stxPrompt', onJquery);
    const mo = new MutationObserver(sync);
    mo.observe(popup, { attributeFilter: ['style', 'class', 'hidden', 'open'] });
    mo.observe(select, { childList: true, subtree: true, characterData: true,
        attributeFilter: ['disabled', 'hidden', 'label', 'selected', 'value'] });
    const host = new MutationObserver(() => {
        if (!popup.contains(select) || !popup.contains(group)) mount();
    });
    host.observe(popup, { childList: true, subtree: true });
    sync();

    cleanup = () => {
        mountedPopup = null;
        host.disconnect();
        mo.disconnect();
        jq?.off('change.stxPrompt', onJquery);
        select.removeEventListener('input', sync);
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
