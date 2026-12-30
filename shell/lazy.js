// SlateTavern UI · Dynamic Lazy Module Loader.
// Keeps non-first-paint modules (settings, worldbook, api, user-settings, prompt,
// color-picker, updater, palette, fonts) out of the cold-boot HTTP waterfall.

const cache = new Map();
const inflight = new Map();

function modUrl(name) {
    const q = new URL(import.meta.url).search || '';
    return `./${name}.js${q}`;
}

/** Synchronously returns a lazy module if already loaded, otherwise null (zero network). */
export function getLoaded(name) {
    return cache.get(name) || null;
}

/** Loads and caches a sibling shell module on demand. */
export function loadMod(name) {
    if (cache.has(name)) return Promise.resolve(cache.get(name));
    if (inflight.has(name)) return inflight.get(name);
    const p = import(modUrl(name)).then(mod => {
        cache.set(name, mod);
        inflight.delete(name);
        return mod;
    }, err => {
        inflight.delete(name);
        throw err;
    });
    inflight.set(name, p);
    return p;
}
