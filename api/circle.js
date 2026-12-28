// Standalone Vercel Function for the static HTML export.
//
// Disabled in production. This used to be an unauthenticated in-memory
// circle store: anyone who guessed a code could read and post to it, and
// state reset whenever the function instance restarted. Real circles
// live in Convex with guest/account membership checks, so the deployed
// route now answers 410 Gone and stores nothing.
//
// Local proof only: scripts/serve-static.mjs mounts this same handler,
// so the in-memory store can still be exercised on a developer machine
// by starting it with STUDYPULSE_ENABLE_LOCAL_CIRCLE=1. The flag is
// ignored whenever Vercel environment markers are present or
// NODE_ENV=production, so setting it on Vercel cannot re-enable the
// unauthenticated store.
const store = globalThis.__studypulseCircles || (globalThis.__studypulseCircles = new Map());
const now = () => Date.now();
const MAX_CIRCLES = 200;
const MAX_MEMBERS = 50;
const MAX_ROWS = 100;
const STATUSES = ['studying', 'ready', 'focusing', 'finished', 'idle'];
const KINDS = ['chat', 'encouragement', 'encourage', 'system', 'note', 'pitfall', 'stuck', 'past-question'];

export function circleEnabled(env = process.env) {
  if (env.STUDYPULSE_ENABLE_LOCAL_CIRCLE !== '1') return false;
  if (env.VERCEL || env.VERCEL_ENV || env.NODE_ENV === 'production') return false;
  return true;
}

function circle(code) {
  if (!store.has(code)) {
    while (store.size >= MAX_CIRCLES) store.delete(store.keys().next().value);
    store.set(code, { code, members: {}, messages: [], resources: [], createdAt: now() });
  }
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
    try { return JSON.parse(req.body); } catch { return null; }
  }
  return req.body;
}

const cleanCode = value => {
  const code = String(value || '').toUpperCase().trim();
  return /^[A-Z0-9-]{3,12}$/.test(code) ? code : '';
};

export default async function handler(req, res) {
  res.setHeader?.('cache-control', 'no-store');
  if (!circleEnabled()) {
    return res.status(410).json({
      error: 'disabled',
      code: 'circle-disabled',
      message: 'Temporary circle sync is disabled. Circles run on the live backend.',
    });
  }

  if (req.method === 'GET') {
    const code = cleanCode(req.query?.code || new URL(req.url, 'http://localhost').searchParams.get('code'));
    if (!code) return res.status(400).json({ error: 'code required' });
    return res.status(200).json(view(circle(code)));
  }

  if (req.method !== 'POST') {
    res.setHeader?.('Allow', 'GET, POST');
    return res.status(405).json({ error: 'method not allowed' });
  }

  const b = bodyOf(req);
  if (!b || typeof b !== 'object') return res.status(400).json({ error: 'invalid body' });
  const code = cleanCode(b.code);
  if (!code || !b.action) return res.status(400).json({ error: 'code and action required' });
  const c = circle(code);
  const id = String(b.memberId || 'anon').slice(0, 80);

  if (b.action === 'join' || b.action === 'heartbeat') {
    if (!c.members[id] && Object.keys(c.members).length >= MAX_MEMBERS) {
      return res.status(409).json({ error: 'circle is full' });
    }
    const prev = c.members[id] || {};
    const status = STATUSES.includes(b.status) ? b.status : (prev.status || 'studying');
    c.members[id] = {
      id, name: String(b.name || prev.name || 'Student').slice(0, 40),
      topic: String(b.topic || prev.topic || '').slice(0, 80),
      progress: Math.min(100, Math.max(0, Number(b.progress ?? prev.progress ?? 0) || 0)),
      status,
      checkin: String(b.checkin ?? prev.checkin ?? '').slice(0, 160),
      lastSeen: now(),
    };
    if (b.action === 'join') {
      c.messages.push({ id: `${now()}-${id}`, from: c.members[id].name, text: 'joined the circle', at: now(), kind: 'system' });
      c.messages = c.messages.slice(-MAX_ROWS);
    }
  } else if (b.action === 'message') {
    const text = String(b.text || '').trim().slice(0, 300);
    if (!text) return res.status(400).json({ error: 'message text required' });
    c.messages.push({
      id: `${now()}-${id}`, from: String(b.name || 'Student').slice(0, 40),
      text, at: now(), kind: KINDS.includes(b.kind) ? b.kind : 'chat',
    });
    c.messages = c.messages.slice(-MAX_ROWS);
  } else if (b.action === 'resource') {
    const title = String(b.title || '').trim().slice(0, 200);
    if (!title) return res.status(400).json({ error: 'resource title required' });
    c.resources.push({
      id: `${now()}-${id}`, kind: KINDS.includes(b.kind) ? b.kind : 'note',
      title, topic: String(b.topic || '').slice(0, 80),
      by: String(b.name || 'Student').slice(0, 40),
    });
    c.resources = c.resources.slice(-MAX_ROWS);
  } else {
    return res.status(400).json({ error: 'unknown action' });
  }
  return res.status(200).json(view(c));
}
