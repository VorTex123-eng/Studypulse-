// Circle presence merge rules.
//
// Two member lists can reach the client: the authoritative Convex
// subscription (real membership) and the temporary /api/circle fallback
// (an in-memory room that only knows whoever hit that instance).
// Letting a fallback snapshot replace the Convex list made joined
// members disappear and the count flicker whenever a heartbeat or an
// Encourage/Nudge travelled through temporary sync. These helpers keep
// membership stable: fallback data may only seed the list before the
// first Convex snapshot, and an authoritative snapshot keeps a stable
// member order so rows do not jump around between updates.

export function mergeMembers(prev, incoming, { authoritative = false, convexSeen = false } = {}) {
  const next = Array.isArray(incoming) ? incoming : [];
  if (!authoritative && convexSeen) {
    // Temporary sync must never remove or replace real members.
    return prev;
  }
  if (!authoritative) return next;
  const byId = new Map(next.map(m => [m.id, m]));
  const ordered = [];
  for (const old of prev || []) {
    if (byId.has(old.id)) {
      ordered.push(byId.get(old.id));
      byId.delete(old.id);
    }
  }
  const fresh = [...byId.values()].sort((a, b) =>
    (a.joinedAt || 0) - (b.joinedAt || 0) || String(a.id).localeCompare(String(b.id)));
  return [...ordered, ...fresh];
}

// A member who was seen moments ago is here, whatever stale status was
// stored. Idle and away are only for genuinely quiet members.
export function displayStatus(member, now = Date.now()) {
  const status = member?.status || 'ready';
  const lastSeenAt = member?.lastSeenAt || member?.lastSeen || 0;
  const age = lastSeenAt ? now - lastSeenAt : Infinity;
  if (status === 'focusing' || status === 'studying' || status === 'finished' || status === 'paused' || status === 'break') {
    return age > 300000 && status !== 'finished' ? 'away' : status;
  }
  if (age <= 60000) return 'ready';
  if (age <= 90000) return status === 'away' ? 'ready' : status;
  if (age <= 300000) return 'idle';
  return 'away';
}

export function withDisplayStatus(members, now = Date.now()) {
  return (members || []).map(m => ({ ...m, status: displayStatus(m, now), online: (m.lastSeenAt || m.lastSeen || 0) > now - 45000 }));
}
