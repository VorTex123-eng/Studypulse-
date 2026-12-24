import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMaterialFile, normalizeMaterialText, extractMaterialFile } from '../lib/material.js';

const LONG = 'Integration by parts is a method for integrating products of functions. Choose u so it simplifies when differentiated, and dv so it is easy to integrate. The formula is the integral of u dv equals u v minus the integral of v du.';

test('validate accepts pdf docx txt, rejects others empty oversize mismatch', () => {
  assert.equal(validateMaterialFile({ name: 'a.pdf', size: 10, type: 'application/pdf' }).type, 'pdf');
  assert.equal(validateMaterialFile({ name: 'a.docx', size: 10, type: '' }).type, 'docx');
  assert.equal(validateMaterialFile({ name: 'a.txt', size: 10, type: 'text/plain' }).type, 'txt');
  assert.match(validateMaterialFile({ name: 'a.png', size: 10, type: 'image/png' }).error, /PDF, DOCX, or TXT/);
  assert.match(validateMaterialFile({ name: 'a.pdf', size: 0, type: 'application/pdf' }).error, /empty/);
  assert.match(validateMaterialFile({ name: 'a.pdf', size: 16 * 1024 * 1024, type: 'application/pdf' }).error, /15MB/);
  assert.match(validateMaterialFile({ name: 'a.pdf', size: 10, type: 'text/plain' }).error, /don't match/);
});

test('normalize fixes pdf wraps control chars and blank lines', () => {
  const got = normalizeMaterialText('The integral of\r\nx sin x is solved by\r\nparts.\u0001\n\n\n\nNext   line.  ');
  assert.match(got, /integral of x sin x is solved by parts\./);
  assert.doesNotMatch(got, /\u0001|   /);
});

test('pdf extraction via pdf.js items keeps readable lines', async () => {
  const file = { name: 'notes.pdf', size: 100, type: 'application/pdf', arrayBuffer: async () => new ArrayBuffer(8) };
  const pdfjsLib = { getDocument: () => ({ promise: Promise.resolve({
    numPages: 1,
    getPage: async () => ({ getTextContent: async () => ({ items: [
      { str: 'Integration by parts', hasEOL: true },
      { str: LONG, hasEOL: true },
    ] }) }),
  }) }) };
  const got = await extractMaterialFile(file, { pdfjsLib });
  assert.match(got.text, /Integration by parts\nIntegration by parts is a method/);
  assert.ok(got.words > 30);
});

test('scanned pdf with no text gives honest error', async () => {
  const file = { name: 'scan.pdf', size: 100, type: 'application/pdf', arrayBuffer: async () => new ArrayBuffer(8) };
  const pdfjsLib = { getDocument: () => ({ promise: Promise.resolve({
    numPages: 1,
    getPage: async () => ({ getTextContent: async () => ({ items: [] }) }),
  }) }) };
  await assert.rejects(() => extractMaterialFile(file, { pdfjsLib }), /scanned or image-only/);
});

test('docx extraction via mammoth raw text', async () => {
  const file = { name: 'notes.docx', size: 100, type: '', arrayBuffer: async () => new ArrayBuffer(8) };
  const mammoth = { extractRawText: async () => ({ value: LONG }) };
  const got = await extractMaterialFile(file, { mammoth });
  assert.equal(got.type, 'docx');
  assert.match(got.text, /Choose u/);
});
