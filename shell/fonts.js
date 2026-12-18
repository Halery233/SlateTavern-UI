// SlateTavern UI · Per-Device Local Font File Loader (Mobile & PC).
// Stores uploaded .ttf / .otf / .woff2 / .woff fonts in TauriTavern's persistent
// `api.extension.store` Blob API when available, with IndexedDB fallback for standard SillyTavern.

import { local } from './store.js';

export const CUSTOM_FONT_FAMILIES = {
    ui: 'STX Custom UI',
    read: 'STX Custom Read',
};

const STORE_NS = 'slate-tavern-ui';
const STORE_TABLE = 'fonts';
const IDB_NAME = 'stx-custom-fonts';
const IDB_STORE = 'fonts';

const loadedFaces = new Map();

function blobKey(slot) {
    return `${slot === 'ui' ? 'ui' : 'read'}.font`;
}

export function getCustomFontMeta(slot) {
    const m = local.get(`fontFile.${slot}`, null);
    return m && typeof m.name === 'string' && m.name ? m : null;
}

function setCustomFontMeta(slot, meta) {
    local.set(`fontFile.${slot}`, meta);
}

async function getTauriStore() {
    try {
        if (window.__TAURITAVERN__?.ready) await window.__TAURITAVERN__.ready;
        else if (window.__TAURITAVERN_MAIN_READY__) await window.__TAURITAVERN_MAIN_READY__;
        const s = window.__TAURITAVERN__?.api?.extension?.store;
        if (s && typeof s.setBlob === 'function' && typeof s.getBlob === 'function') return s;
    } catch { /* fallback to IndexedDB */ }
    return null;
}

function openIdb() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB unavailable')); return; }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('IDB open failed'));
    });
}

async function idbPut(key, buffer) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(buffer, key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

async function idbGet(key) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => { db.close(); resolve(req.result || null); };
        req.onerror = () => { db.close(); reject(req.error); };
    });
}

async function idbDelete(key) {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(key);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
    });
}

async function registerFace(slot, arrayBuffer) {
    const family = CUSTOM_FONT_FAMILIES[slot];
    if (!family) return;
    const prev = loadedFaces.get(slot);
    if (prev) {
        try { document.fonts.delete(prev); } catch { /* ignore */ }
        loadedFaces.delete(slot);
    }
    const face = new FontFace(family, arrayBuffer, { style: 'normal', weight: '100 900', display: 'swap' });
    await face.load();
    document.fonts.add(face);
    loadedFaces.set(slot, face);
}

/** Validate, register, and persist a user-selected font File for 'ui' or 'read' */
export async function importCustomFont(slot, file) {
    if (!file) throw new Error('未选择文件');
    const buf = await file.arrayBuffer();
    if (!buf || !buf.byteLength) throw new Error('字体文件为空');

    // Parse & verify via FontFace BEFORE saving so corrupted / non-font files are rejected cleanly
    await registerFace(slot, buf.slice(0));

    const key = blobKey(slot);
    const store = await getTauriStore();
    let saved = false;
    if (store) {
        try {
            await store.setBlob({ namespace: STORE_NS, table: STORE_TABLE, key, data: new Uint8Array(buf) });
            saved = true;
        } catch (e) {
            console.warn('[SlateTavern] Tauri store setBlob failed, falling back to IndexedDB', e);
        }
    }
    if (!saved) {
        await idbPut(key, buf);
    }

    const meta = { name: file.name || 'custom-font', size: buf.byteLength };
    setCustomFontMeta(slot, meta);
    return meta;
}

/** Remove a saved custom font file for 'ui' or 'read' */
export async function clearCustomFont(slot) {
    const prev = loadedFaces.get(slot);
    if (prev) {
        try { document.fonts.delete(prev); } catch { /* ignore */ }
        loadedFaces.delete(slot);
    }
    setCustomFontMeta(slot, null);
    const key = blobKey(slot);
    const store = await getTauriStore();
    if (store) {
        try { await store.deleteBlob({ namespace: STORE_NS, table: STORE_TABLE, key }); } catch { /* ignore */ }
    }
    try { await idbDelete(key); } catch { /* ignore */ }
}

/** Load any previously imported per-device custom fonts on shell startup */
export async function loadCustomFonts() {
    for (const slot of ['ui', 'read']) {
        const meta = getCustomFontMeta(slot);
        if (!meta) continue;
        const key = blobKey(slot);
        let buf = null;
        const store = await getTauriStore();
        if (store) {
            try {
                const raw = await store.getBlob({ namespace: STORE_NS, table: STORE_TABLE, key });
                const blob = raw?.data ?? raw;
                if (blob instanceof ArrayBuffer) buf = blob;
                else if (ArrayBuffer.isView(blob)) buf = blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength);
                else if (typeof blob?.arrayBuffer === 'function') buf = await blob.arrayBuffer();
            } catch { /* try IDB */ }
        }
        if (!buf) {
            try { buf = await idbGet(key); } catch { /* ignore */ }
        }
        if (buf && buf.byteLength) {
            try { await registerFace(slot, buf); } catch (e) { console.warn('[SlateTavern] failed to restore custom font', slot, e); }
        }
    }
}

export function unloadCustomFonts() {
    for (const face of loadedFaces.values()) {
        try { document.fonts.delete(face); } catch { /* ignore */ }
    }
    loadedFaces.clear();
}
