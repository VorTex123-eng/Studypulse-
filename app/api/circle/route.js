// In-memory circle store for the hackathon MVP. Honest limitation: state
// resets when the server instance restarts and does not scale across
// instances. Production path: Convex or Supabase realtime (see README).
const store = globalThis.__studypulseCircles || (globalThis.__studypulseCircles = new Map());
const now = () => Date.now();
function circle(code) {
  if (!store.has(code)) store.set(code, { code, members: {}, messages: [], resources: [], createdAt: now() });
  return store.get(code);
}
function view(c) {
  const members = Object.values(c.members).map(m => ({
    ...m, online: now() - m.lastSeen < 15000,
  }));
  return { code: c.code, members, messages: c.messages.slice(-30), resources: c.resources.slice(-30) };
}
export async function GET(req) {
  const code = new URL(req.url).searchParams.get('code');
  if (!code) return Response.json({ error: 'code required' }, { status: 400 });
  return Response.json(view(circle(code.toUpperCase())));
}
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  const code = String(b.code || '').toUpperCase().trim();
  if (!code || !b.action) return Response.json({ error: 'code and action required' }, { status: 400 });
  const c = circle(code);
  const id = String(b.memberId || 'anon');
  if (b.action === 'join' || b.action === 'heartbeat') {
    const prev = c.members[id] || {};
    c.members[id] = {
      id, name: String(b.name || prev.name || 'Student').slice(0, 40),
      topic: String(b.topic || prev.topic || '').slice(0, 80),
      progress: Math.min(100, Math.max(0, Number(b.progress ?? prev.progress ?? 0))),
      status: String(b.status || prev.status || 'studying'),
      checkin: String(b.checkin ?? prev.checkin ?? '').slice(0, 160),
      lastSeen: now(),
    };
    if (b.action === 'join') c.messages.push({ id: `${now()}-${id}`, from: c.members[id].name, text: 'joined the circle', at: now(), kind: 'system' });
  } else if (b.action === 'message') {
    c.messages.push({ id: `${now()}-${id}`, from: String(b.name || 'Student').slice(0, 40), text: String(b.text || '').slice(0, 300), at: now(), kind: b.kind || 'chat' });
  } else if (b.action === 'resource') {
    c.resources.push({ id: `${now()}-${id}`, kind: b.kind || 'note', title: String(b.title || '').slice(0, 200), topic: String(b.topic || '').slice(0, 80), by: String(b.name || 'Student').slice(0, 40) });
  } else {
    return Response.json({ error: 'unknown action' }, { status: 400 });
  }
  return Response.json(view(c));
}
