// Pending sync queue. When a diagnostic save, session completion or
// board mark cannot reach Convex, the exact mutation args are kept on
// this device and retried on load, when the browser comes back online,
// and on a backoff timer. Items carry an attempt count; after
// MAX_ATTEMPTS failures an item moves to a dead-letter list and the
// student is told, instead of retrying a poison item forever or
// dropping it silently. "Sync will retry" is only said when an item
// is actually in this queue.
export const PENDING_SYNC_KEY = 'studypulse-pending-sync-v1';
export const DEAD_LETTER_KEY = 'studypulse-pending-sync-dead-v1';
export const PENDING_JOIN_KEY = 'studypulse-pending-join-v1';
export const MAX_PENDING_SYNC = 50;
export const MAX_DEAD_LETTER = 20;
export const MAX_SYNC_ATTEMPTS = 8;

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

function readList(key, storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(key) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => item && typeof item.id === 'string'
      && typeof item.path === 'string' && item.args && typeof item.args === 'object');
  } catch { return []; }
}

function writeList(key, items, cap, storage) {
  const kept = items.slice(-cap);
  try { storage?.setItem(key, JSON.stringify(kept)); } catch {}
  return kept;
}

export function readPendingSync(storage = globalThis.localStorage) {
  return readList(PENDING_SYNC_KEY, storage);
}

export function writePendingSync(items, storage = globalThis.localStorage) {
  return writeList(PENDING_SYNC_KEY, items, MAX_PENDING_SYNC, storage);
}

export function readDeadLetterSync(storage = globalThis.localStorage) {
  return readList(DEAD_LETTER_KEY, storage);
}

export function writeDeadLetterSync(items, storage = globalThis.localStorage) {
  return writeList(DEAD_LETTER_KEY, items, MAX_DEAD_LETTER, storage);
}

// 30s, 1m, 2m, 4m ... capped at 30 minutes.
export function syncBackoffMs(attempts) {
  const n = Math.max(1, Math.floor(Number(attempts) || 1));
  return Math.min(30 * 60 * 1000, 30 * 1000 * 2 ** (n - 1));
}

export function pendingSyncDue(item, now = Date.now()) {
  return !item?.nextAttemptAt || Number(item.nextAttemptAt) <= now;
}

export function nextPendingSyncAt(items = [], now = Date.now()) {
  const future = items
    .map(item => Number(item?.nextAttemptAt) || 0)
    .filter(at => at > now);
  return future.length ? Math.min(...future) : null;
}

// One queue slot per logical record: a newer diagnostic replaces the
// older queued one, a session is keyed by its client session id, a
// board mark by resource + kind. Retrying is idempotent server side
// (completeSession dedupes, saveDiagnostic upserts).
export function enqueuePendingSync(item, storage = globalThis.localStorage, now = Date.now()) {
  const items = readPendingSync(storage).filter(existing => existing.id !== item.id);
  items.push({ ...item, queuedAt: now, attempts: 0, nextAttemptAt: now, lastError: '' });
  return writePendingSync(items, storage);
}

export function removePendingSync(id, storage = globalThis.localStorage) {
  return writePendingSync(readPendingSync(storage).filter(item => item.id !== id), storage);
}

// Record one failed attempt. Returns { items, deadLettered } where
// deadLettered is the item once it exhausts its attempts.
export function failPendingSync(id, error, storage = globalThis.localStorage, now = Date.now()) {
  const items = readPendingSync(storage);
  const index = items.findIndex(item => item.id === id);
  if (index < 0) return { items, deadLettered: null };
  const item = {
    ...items[index],
    attempts: (Number(items[index].attempts) || 0) + 1,
    lastAttemptAt: now,
    lastError: String(error?.message || error || 'Sync failed').slice(0, 200),
  };
  if (item.attempts >= MAX_SYNC_ATTEMPTS) {
    const remaining = items.filter(existing => existing.id !== id);
    writePendingSync(remaining, storage);
    const dead = readDeadLetterSync(storage).filter(existing => existing.id !== id);
    dead.push({ ...item, deadLetteredAt: now });
    writeDeadLetterSync(dead, storage);
    return { items: remaining, deadLettered: item };
  }
  item.nextAttemptAt = now + syncBackoffMs(item.attempts);
  items[index] = item;
  return { items: writePendingSync(items, storage), deadLettered: null };
}

// Manual retry from the sync notice: make everything due now and give
// dead-lettered items a fresh set of attempts.
export function requeuePendingSync(storage = globalThis.localStorage, now = Date.now()) {
  const dead = readDeadLetterSync(storage);
  const items = readPendingSync(storage).filter(
    item => !dead.some(entry => entry.id === item.id),
  );
  for (const entry of dead) {
    items.push({ ...entry, attempts: 0, nextAttemptAt: now, deadLetteredAt: undefined });
  }
  writeDeadLetterSync([], storage);
  try { storage?.removeItem(DEAD_LETTER_KEY); } catch {}
  return writePendingSync(
    items.map(item => ({ ...item, nextAttemptAt: Math.min(Number(item.nextAttemptAt) || now, now) })),
    storage,
  );
}

export function clearPendingSync(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(PENDING_SYNC_KEY);
    storage?.removeItem(DEAD_LETTER_KEY);
  } catch {}
}
