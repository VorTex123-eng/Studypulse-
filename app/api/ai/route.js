// Gemini explanation route. Key stays server-side. Without a key the client
// uses deterministic local content and labels it honestly.
export async function POST(req) {
  const { topic, style } = await req.json().catch(() => ({}));
  const key = process.env.GEMINI_API_KEY;
  if (!key) return Response.json({ mode: 'local-fallback', reason: 'GEMINI_API_KEY not configured' });
  try {
    const prompt = `Explain "${topic}" to a first-year university student in a ${style || 'worked-example'} style. Under 140 words, one concrete example, end with the common exam trap. Plain text only.`;
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    });
    if (!r.ok) return Response.json({ mode: 'local-fallback', reason: `Gemini ${r.status}` });
    const data = await r.json();
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
    if (!text) return Response.json({ mode: 'local-fallback', reason: 'empty Gemini response' });
    return Response.json({ mode: 'gemini', text });
  } catch (e) {
    return Response.json({ mode: 'local-fallback', reason: String(e.message || e) });
  }
}
