// Study material ingestion, adapted from Studypath js/material.js.
// Paste text, or upload PDF/DOCX/TXT. Extraction happens in the browser:
// pdf.js for PDF, Mammoth for DOCX, FileReader/text for TXT. The original
// file is never uploaded. Same library versions Studypath loads from CDN, bundled in
// public/vendor and loaded lazily only when a PDF/DOCX is chosen, so no
// package install and no download cost for paste/TXT users.

export const MAX_FILE_SIZE = 15 * 1024 * 1024;
export const MIN_CONTENT_CHARS = 120;
export const MAX_MATERIAL_CHARS = 60000;

const PDFJS_URL = '/vendor/pdf.min.js'; // pdfjs-dist 3.11.174, same as Studypath
const PDFJS_WORKER_URL = '/vendor/pdf.worker.min.js';
const MAMMOTH_URL = '/vendor/mammoth.browser.min.js'; // mammoth 1.6.0, same as Studypath

const ALLOWED = {
  '.pdf': { mime: ['application/pdf'], type: 'pdf' },
  '.docx': {
    mime: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    type: 'docx',
  },
  '.txt': { mime: ['text/plain'], type: 'txt' },
};

export function materialStats(text = '') {
  const clean = String(text || '').trim();
  return {
    chars: clean.length,
    words: clean ? clean.split(/\s+/).length : 0,
    lines: clean ? clean.split(/\n/).filter(l => l.trim()).length : 0,
  };
}

function extOf(name) {
  const m = /\.[a-z0-9]+$/i.exec(name || '');
  return m ? m[0].toLowerCase() : '';
}

export function validateMaterialFile(file) {
  if (!file) return { ok: false, error: 'No file was selected.' };
  if (file.size === 0) return { ok: false, error: 'That file is empty (0 bytes). Choose a different file.' };
  if (file.size > MAX_FILE_SIZE) {
    return { ok: false, error: 'That file is larger than 15MB. Please upload a smaller document.' };
  }
  const ext = extOf(file.name);
  const rule = ALLOWED[ext];
  if (!rule) return { ok: false, error: 'Unsupported file type. Please upload a PDF, DOCX, or TXT file.' };
  if (file.type && !rule.mime.includes(file.type)) {
    const knownOther = Object.entries(ALLOWED).some(([k, v]) => k !== ext && v.mime.includes(file.type));
    if (knownOther) {
      return { ok: false, error: `This file's contents don't match its extension (${ext}). Please re-export or choose another file.` };
    }
  }
  return { ok: true, type: rule.type };
}

// Same normalization as Studypath: line endings, control chars, PDF hard
// wraps inside sentences, blank-line and space collapse.
export function normalizeMaterialText(raw) {
  if (!raw) return '';
  let text = String(raw);
  text = text.replace(/\r\n?/g, '\n');
  text = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  text = text.replace(/([a-z,;:])\n(?=[a-z])/g, '$1 ');
  text = text.replace(/\n{3,}/g, '\n\n');
  text = text.replace(/[ \t]{2,}/g, ' ');
  text = text.split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n');
  return text.trim();
}

const scriptPromises = new Map();
function loadScript(src) {
  if (typeof document === 'undefined') return Promise.reject(new Error('Browser only.'));
  if (!scriptPromises.has(src)) {
    scriptPromises.set(src, new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing) { resolve(); return; }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => { scriptPromises.delete(src); reject(new Error('load failed')); };
      document.head.appendChild(script);
    }));
  }
  return scriptPromises.get(src);
}

async function loadPdfJs() {
  if (!globalThis.pdfjsLib) {
    try { await loadScript(PDFJS_URL); }
    catch { throw new Error('PDF support did not load. Check your connection and try again.'); }
  }
  if (!globalThis.pdfjsLib) throw new Error('PDF support did not load. Check your connection and try again.');
  if (globalThis.pdfjsLib.GlobalWorkerOptions) {
    globalThis.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  }
  return globalThis.pdfjsLib;
}

async function loadMammoth() {
  if (!globalThis.mammoth) {
    try { await loadScript(MAMMOTH_URL); }
    catch { throw new Error('DOCX support did not load. Check your connection and try again.'); }
  }
  if (!globalThis.mammoth) throw new Error('DOCX support did not load. Check your connection and try again.');
  return globalThis.mammoth;
}

function extractTxt(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read that text file.'));
    reader.readAsText(file);
  });
}

async function extractPdf(file, pdfjsLib) {
  const lib = pdfjsLib || await loadPdfJs();
  try {
    const buf = await file.arrayBuffer();
    const pdf = await lib.getDocument({ data: buf, isEvalSupported: false }).promise;
    if (!pdf.numPages) throw new Error('This PDF has no pages.');
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      // Keep pdf.js line breaks so the preview reads like the document,
      // not one garbage line. Studypath joins items with spaces; hasEOL
      // is the same item stream with its real line ends preserved.
      let pageText = '';
      for (const item of content.items) {
        if (!('str' in item)) continue;
        pageText += item.str + (item.hasEOL ? '\n' : ' ');
      }
      pages.push(pageText.trim());
    }
    return pages.join('\n\n');
  } catch (err) {
    if (err?.message === 'This PDF has no pages.') throw err;
    throw new Error(err?.name === 'PasswordException'
      ? "This PDF is password-protected and can't be read."
      : 'This PDF appears to be corrupted or unreadable.');
  }
}

async function extractDocx(file, mammoth) {
  const lib = mammoth || await loadMammoth();
  try {
    const buf = await file.arrayBuffer();
    const result = await lib.extractRawText({ arrayBuffer: buf });
    return result.value || '';
  } catch {
    throw new Error('This DOCX file appears to be malformed or corrupted.');
  }
}

// Returns { text, name, type, words, chars, truncated } or throws Error
// with a user-readable message. Loaders injectable for tests.
export async function extractMaterialFile(file, loaders = {}) {
  const check = validateMaterialFile(file);
  if (!check.ok) throw new Error(check.error);
  const raw = check.type === 'pdf'
    ? await extractPdf(file, loaders.pdfjsLib)
    : check.type === 'docx'
      ? await extractDocx(file, loaders.mammoth)
      : await extractTxt(file);
  const normalized = normalizeMaterialText(raw);
  if (normalized.length < MIN_CONTENT_CHARS) {
    throw new Error(check.type === 'pdf'
      ? "No readable text could be found in this PDF. If it's a scanned or image-only document, StudyPulse can't extract text from images yet: try a text-based PDF, or paste the content directly."
      : `This file didn't contain enough readable text (found ${normalized.length} characters). Try a different file or paste text directly.`);
  }
  const truncated = normalized.length > MAX_MATERIAL_CHARS;
  const text = truncated ? normalized.slice(0, MAX_MATERIAL_CHARS) : normalized;
  return { text, name: file.name, type: check.type, truncated, ...materialStats(text) };
}
