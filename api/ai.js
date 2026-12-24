// Standalone Vercel Function for the static HTML export.
// Gemini explanation endpoint. Key stays server-side. Without a key the
// client uses deterministic local content and labels it honestly.
function bodyOf(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return req.body;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader?.('Allow', 'POST');
    return res.status(405).json({ error: 'method not allowed' });
  }
  const { topic, style } = bodyOf(req);
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(200).json({ mode: 'local-fallback', reason: 'GEMINI_API_KEY not configured' });
  try {
    const prompt = `Explain "${topic}" to a first-year university student in a ${style || 'worked-example'} style. Under 140 words, one concrete example, end with the common exam trap. Plain text only.`;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    });
    if (!r.ok) return res.status(200).json({ mode: 'local-fallback', reason: `Gemini ${r.status}` });
    const data = await r.json();
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
    if (!text) return res.status(200).json({ mode: 'local-fallback', reason: 'empty Gemini response' });
    return res.status(200).json({ mode: 'gemini', text });
  } catch (e) {
    return res.status(200).json({ mode: 'local-fallback', reason: String(e.message || e) });
  }
}
