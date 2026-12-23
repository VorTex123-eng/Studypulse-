// Study material the user provides (notes / past questions).
// Today: stored locally on the device only, design-stage.
// Tomorrow: sent to the backend LLM, which processes it under the
// StudyPulse DNA prompt. We never hardcode the world's courses.

export function materialStats(text = '') {
  const clean = String(text || '').trim();
  return {
    chars: clean.length,
    words: clean ? clean.split(/\s+/).length : 0,
    lines: clean ? clean.split(/\n/).filter(l => l.trim()).length : 0,
  };
}

// Pull readable strings out of PDF content streams: (text) Tj and
// [(a) 10 (b)] TJ operators. Works for text-based PDFs; scanned/image
// PDFs yield nothing and the UI says so honestly (no OCR in V1).
export function extractPdfStrings(content) {
  const out = [];
  const unescape = (str) => str
    .replace(/\\n/g, '\n').replace(/\\r/g, '').replace(/\\t/g, ' ')
    .replace(/\\([()\\])/g, '$1')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
  const re = /\((?:\\.|[^()\\])*\)\s*(?:Tj|'|")|\[(?:[^\]]*)\]\s*TJ/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    const chunk = m[0];
    const parts = [...chunk.matchAll(/\((?:\\.|[^()\\])*\)/g)]
      .map(p => unescape(p[0].slice(1, -1)));
    const line = parts.join('').trim();
    if (line) out.push(line);
  }
  return out.join('\n');
}

async function inflate(bytes) {
  // PDF FlateDecode is zlib; browsers expose it as DecompressionStream.
  for (const format of ['deflate', 'deflate-raw']) {
    try {
      const stream = new Blob([bytes]).stream()
        .pipeThrough(new DecompressionStream(format));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch { /* try next format */ }
  }
  return null;
}

export async function extractPdfText(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const latin = new TextDecoder('latin1').decode(bytes);
  let text = extractPdfStrings(latin);
  if (materialStats(text).words >= 8) return text;
  // Compressed streams: find stream...endstream blocks and inflate each.
  const pieces = [];
  let idx = 0;
  while (true) {
    const start = latin.indexOf('stream', idx);
    if (start === -1) break;
    let dataStart = start + 6;
    if (latin[dataStart] === '\r') dataStart++;
    if (latin[dataStart] === '\n') dataStart++;
    const end = latin.indexOf('endstream', dataStart);
    if (end === -1) break;
    const raw = bytes.slice(dataStart, end);
    const inflated = await inflate(raw);
    if (inflated) {
      const decoded = new TextDecoder('latin1').decode(inflated);
      const got = extractPdfStrings(decoded);
      if (got) pieces.push(got);
    }
    idx = end + 9;
  }
  text = pieces.join('\n');
  return materialStats(text).words >= 3 ? text : '';
}
