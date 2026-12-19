// SlateTavern UI · Extension Update Checker & One-Click Updater.
// Uses SillyTavern / TauriTavern's native `/api/extensions/version` & `/api/extensions/update`
// endpoints, enriched with remote `manifest.json` version lookup from GitHub.

import { ctx } from './util.js';

const REPO_MANIFEST_URL = 'https://raw.githubusercontent.com/Halery233/SlateTavern-UI/main/manifest.json';

function detectExtDir() {
    try {
        const m = decodeURIComponent(import.meta.url).match(/\/extensions\/third-party\/([^/?#]+)\//i);
        if (m?.[1]) return m[1];
    } catch { /* fallback */ }
    return 'SlateTavern-UI';
}

const EXT_DIR = detectExtDir();

let resolvedTarget = null; // { extensionName, global }
let inflightCheck = null;
let state = {
    status: 'idle', // 'idle' | 'checking' | 'up-to-date' | 'available' | 'updating' | 'updated' | 'error'
    hasUpdate: false,
    currentVersion: '',
    remoteVersion: '',
    commitHash: '',
    canAutoUpdate: true,
    error: '',
    checkedAt: 0,
};

const listeners = new Set();

export const getUpdateState = () => ({ ...state });

export function onUpdateState(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}

function patchState(next) {
    state = { ...state, ...next };
    for (const fn of listeners) {
        try { fn(getUpdateState()); } catch { /* ignore */ }
    }
}

function compareSemver(a, b) {
    const pa = String(a || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const pb = String(b || '').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length, 3);
    for (let i = 0; i < len; i++) {
        const da = pa[i] || 0;
        const db = pb[i] || 0;
        if (da !== db) return da > db ? 1 : -1;
    }
    return 0;
}

async function discoverTarget() {
    if (resolvedTarget) return resolvedTarget;
    try {
        const res = await fetch('/api/extensions/discover', {
            method: 'GET',
            headers: ctx().getRequestHeaders(),
        });
        if (!res.ok) return null;
        const list = await res.json();
        if (!Array.isArray(list)) return null;
        const lower = EXT_DIR.toLowerCase();
        const hit = list.find(item => {
            const n = String(item?.name || '').toLowerCase();
            return n === lower || n === `third-party/${lower}` || n.endsWith(`/${lower}`);
        });
        if (hit) {
            const cleanName = String(hit.name || EXT_DIR).replace(/^third-party\//i, '');
            resolvedTarget = {
                extensionName: cleanName || EXT_DIR,
                global: hit.type === 'global',
            };
            return resolvedTarget;
        }
    } catch { /* ignore */ }
    return null;
}

function candidateTargets() {
    if (resolvedTarget) return [resolvedTarget];
    return [
        { extensionName: EXT_DIR, global: false },
        { extensionName: EXT_DIR, global: true },
    ];
}

async function postSt(url, body) {
    const res = await fetch(url, {
        method: 'POST',
        headers: ctx().getRequestHeaders(),
        body: JSON.stringify(body),
    });
    if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
            const text = await res.text();
            if (text && text.length < 160) msg = text;
        } catch { /* ignore */ }
        const err = new Error(msg);
        err.status = res.status;
        throw err;
    }
    try { return await res.json(); } catch { return {}; }
}

async function fetchRemoteVersion(timeoutMs = 4500) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : 0;
    try {
        const res = await fetch(`${REPO_MANIFEST_URL}?t=${Date.now()}`, {
            cache: 'no-store',
            signal: ctrl?.signal,
        });
        if (!res.ok) return '';
        const data = await res.json();
        return String(data?.version || '').trim();
    } catch {
        return '';
    } finally {
        clearTimeout(timer);
    }
}

async function queryBackendVersion() {
    await discoverTarget();
    let lastErr = null;
    for (const target of candidateTargets()) {
        try {
            const data = await postSt('/api/extensions/version', target);
            resolvedTarget = target;
            return data;
        } catch (err) {
            lastErr = err;
            // Only keep trying alternate targets if not found / bad request
            if (err?.status && err.status !== 404 && err.status !== 400 && err.status !== 500) break;
        }
    }
    throw lastErr || new Error('无法连接酒馆后端检查版本');
}

export async function checkForUpdate(currentVersion, { force = false, silent = false } = {}) {
    if (currentVersion) state.currentVersion = currentVersion;
    if (!force && state.checkedAt && Date.now() - state.checkedAt < 60_000 && state.status !== 'error') {
        return getUpdateState();
    }
    if (inflightCheck) return inflightCheck;

    if (!silent) patchState({ status: 'checking', error: '' });

    inflightCheck = (async () => {
        const [backendRes, remoteVer] = await Promise.all([
            queryBackendVersion().then(data => ({ ok: true, data })).catch(err => ({ ok: false, err })),
            fetchRemoteVersion(),
        ]);

        const curVer = state.currentVersion || currentVersion || '';
        const verCmp = (remoteVer && curVer) ? compareSemver(remoteVer, curVer) : null;
        const semverNewer = verCmp !== null && verCmp > 0;

        if (backendRes.ok) {
            const d = backendRes.data || {};
            // Trust backend's git `isUpToDate === false` unless local semver is strictly AHEAD of remote
            // (e.g. local dev working tree v0.4.10 while remote is v0.4.9).
            // NOTE: raw.githubusercontent.com CDN caches manifest.json for ~5 minutes after a push,
            // so `verCmp === 0` with `d.isUpToDate === false` means git already sees a newer commit!
            const gitBehind = (verCmp === null || verCmp >= 0) && d.isUpToDate === false;
            const hasUpdate = semverNewer || gitBehind;
            patchState({
                status: hasUpdate ? 'available' : 'up-to-date',
                hasUpdate,
                remoteVersion: semverNewer ? remoteVer : '',
                commitHash: String(d.currentCommitHash || '').slice(0, 7),
                canAutoUpdate: true,
                error: '',
                checkedAt: Date.now(),
            });
            return getUpdateState();
        }

        if (remoteVer) {
            patchState({
                status: semverNewer ? 'available' : 'up-to-date',
                hasUpdate: semverNewer,
                remoteVersion: semverNewer ? remoteVer : '',
                canAutoUpdate: false,
                error: '',
                checkedAt: Date.now(),
            });
            return getUpdateState();
        }

        patchState({
            status: silent ? 'idle' : 'error',
            hasUpdate: false,
            error: silent ? '' : '检查更新失败，请检查网络连接',
            checkedAt: silent ? 0 : Date.now(),
        });
        return getUpdateState();
    })().finally(() => {
        inflightCheck = null;
    });

    return inflightCheck;
}

export async function performUpdate() {
    if (state.status === 'updating') return { ok: false, error: '正在更新中' };
    patchState({ status: 'updating', error: '' });

    await discoverTarget();
    let lastErr = null;
    for (const target of candidateTargets()) {
        try {
            const data = await postSt('/api/extensions/update', target);
            resolvedTarget = target;
            patchState({
                status: 'updated',
                hasUpdate: false,
                error: '',
                checkedAt: Date.now(),
            });
            return { ok: true, data };
        } catch (err) {
            lastErr = err;
            if (err?.status && err.status !== 404 && err.status !== 400 && err.status !== 500) break;
        }
    }

    const msg = lastErr?.message || '自动更新失败，请前往「扩展管理」手动更新';
    patchState({
        status: state.hasUpdate ? 'available' : 'error',
        error: msg,
    });
    return { ok: false, error: msg };
}
