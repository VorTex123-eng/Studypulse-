export const ISLAND_SEEN_KEY = 'studypulse-island-seen-v1';

export function notificationLabel(notification) {
  const from = notification?.from || 'A circle member';
  if (notification?.kind === 'nudge') return `${from} nudged you`;
  if (notification?.kind === 'encourage') return `${from} encouraged you`;
  if (notification?.kind === 'start-together') return `${from} is starting the circle session`;
  if (notification?.kind === 'start-cancelled') return `${from} cancelled the start`;
  if (notification?.kind === 'session-finished') return `${from} finished their session`;
  if (notification?.kind === 'session-ended') return 'Circle session ended';
  if (notification?.kind === 'member-joined') return `${from} joined the circle`;
  if (notification?.kind === 'member-left') return `${from} left the circle`;
  if (notification?.kind === 'member-removed') return 'Removed from circle';
  if (notification?.kind === 'circle-deleted') return 'Circle deleted';
  if (notification?.kind === 'material-shared') return `${from} shared material`;
  return `${from} sent an update`;
}

export function freshIslandNotifications(notifications, seenIds, { muted = false, limit = 5 } = {}) {
  if (muted) return [];
  const seen = seenIds instanceof Set ? seenIds : new Set(seenIds || []);
  return [...(notifications || [])]
    .filter(notification => notification?.id && !notification.readAt && !seen.has(notification.id))
    .sort((a, b) => (a.at || 0) - (b.at || 0))
    .slice(-limit);
}

export function readSeenNotificationIds(storage) {
  try {
    const parsed = JSON.parse(storage?.getItem(ISLAND_SEEN_KEY) || '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter(Boolean) : []);
  } catch {
    return new Set();
  }
}

export function rememberSeenNotificationIds(storage, seenIds) {
  try {
    storage?.setItem(ISLAND_SEEN_KEY, JSON.stringify([...seenIds].slice(-200)));
  } catch {}
}
