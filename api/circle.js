// Standalone Vercel Function for the static HTML export.
// In-memory circle store for the hackathon MVP. Honest limitation: state
// resets when the function instance restarts and does not scale across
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

function bodyOf(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const code = req.query?.code || new URL(req.url, 'http://localhost').searchParams.get('code');
    if (!code) return res.status(400).json({ error: 'code required' });
    return res.status(200).json(view(circle(String(code).toUpperCase())));
  }

  if (req.method !== 'POST') {
    res.setHeader?.('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method not allowed' });
  }

  const b = bodyOf(req);
  const code = String(b.code || '').toUpperCase().trim();
  if (!code || !b.action) return res.status(400).json({ error: 'code and action required' });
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
    return res.status(400).json({ error: 'unknown action' });
  }
  return res.status(200).json(view(c));
}
