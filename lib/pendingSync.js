// Pending sync queue. When a diagnostic save, session completion or
// board mark cannot reach Convex, the exact mutation args are kept on
// this device and retried on load and when the browser comes back
// online. "Backend sync will retry later" is only said when an item is
// actually in this queue.
export const PENDING_SYNC_KEY = 'studypulse-pending-sync-v1';
export const PENDING_JOIN_KEY = 'studypulse-pending-join-v1';

export function cleanJoinCode(value) {
  return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function readPendingJoin(storage = globalThis.sessionStorage) {
  try {
    const code = cleanJoinCode(storage?.getItem(PENDING_JOIN_KEY));
    return code.length === 6 ? code : '';
  } catch { return ''; }
}

export function rememberPendingJoin(code, storage = globalThis.sessionStorage) {
  const clean = cleanJoinCode(code);
  try {
    if (clean.length === 6) storage?.setItem(PENDING_JOIN_KEY, clean);
  } catch {}
  return clean.length === 6 ? clean : '';
}

export function clearPendingJoin(storage = globalThis.sessionStorage) {
  try { storage?.removeItem(PENDING_JOIN_KEY); } catch {}
}

export function readPendingSync(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(PENDING_SYNC_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => item && typeof item.id === 'string'
      && typeof item.path === 'string' && item.args && typeof item.args === 'object');
  } catch { return []; }
}

export function writePendingSync(items, storage = globalThis.localStorage) {
  try { storage?.setItem(PENDING_SYNC_KEY, JSON.stringify(items.slice(0, 50))); } catch {}
  return items;
}

// One queue slot per logical record: a newer diagnostic replaces the
// older queued one, a session is keyed by its client session id, a
// board mark by resource + kind. Retrying is idempotent server side
// (completeSession dedupes, saveDiagnostic upserts).
export function enqueuePendingSync(item, storage = globalThis.localStorage) {
  const items = readPendingSync(storage).filter(existing => existing.id !== item.id);
  items.push({ ...item, queuedAt: Date.now(), attempts: 0 });
  return writePendingSync(items, storage);
}

export function removePendingSync(id, storage = globalThis.localStorage) {
  return writePendingSync(readPendingSync(storage).filter(item => item.id !== id), storage);
}

export function clearPendingSync(storage = globalThis.localStorage) {
  try { storage?.removeItem(PENDING_SYNC_KEY); } catch {}
}
