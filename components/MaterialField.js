'use client';
import { useState } from 'react';
// Shared material box. Used by DiagnosticPage and TodayPage.
// Paste text or upload PDF/DOCX/TXT, same mechanism as Studypath:
// extraction in the browser, original file never uploaded.
// One compact summary only. No duplicate preview of the same text.
export default function MaterialField({ s, up, matStats, materialMsg, setMaterialMsg, handleMaterialFile, removeMaterial }) {
  const hasMaterial = Boolean(String(s.materialText || '').trim());
  const uploaded = hasMaterial && s.materialSource === 'upload';
  const [showText, setShowText] = useState(false);
  const showEditor = !uploaded || showText;
  return (
      <div className="material-field">
        {uploaded && (
          <div className="material-summary">
            <div>
              <b>{s.materialName || 'Uploaded material'}</b>
              <span>{matStats.words} words ready</span>
            </div>
            <button type="button" className="btn ghost material-toggle" aria-expanded={showText}
              onClick={() => setShowText(v => !v)}>{showText ? 'Hide text' : 'View or edit text'}</button>
          </div>
        )}
        {showEditor && (
          <>
            <label htmlFor="material-text">Notes or past questions</label>
            <textarea id="material-text" rows="5" maxLength="60000" placeholder="Paste your notes or past questions here."
              value={s.materialText} onChange={e => { up({ materialText: e.target.value.slice(0, 60000), materialName: '', materialSource: 'paste' }); setMaterialMsg(e.target.value.length >= 60000 ? 'Material limit reached: first 60,000 characters kept.' : ''); }} />
            <p className="muted small">{String(s.materialText || '').length.toLocaleString()}/60,000 characters</p>
          </>
        )}
        <div className="material-row">
          <label className="file-btn">{hasMaterial ? 'Replace with PDF / DOCX / TXT' : 'Upload PDF / DOCX / TXT'}
            <input type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" hidden
              onChange={e => { handleMaterialFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {hasMaterial && removeMaterial && (
            <button type="button" className="btn ghost material-remove" onClick={() => { setShowText(false); removeMaterial(); }}>Remove material</button>
          )}
          {!uploaded && hasMaterial && <span className="muted small">{matStats.words} words ready</span>}
        </div>
        <p className="muted small material-help">PDF, DOCX or TXT, up to 15MB. Text is extracted on this device. Scanned PDFs have no readable text.</p>
        {materialMsg && <p className="material-msg" role="status">{materialMsg}</p>}
        <label className="ai-consent">
          <input type="checkbox" checked={Boolean(s.aiConsent)}
            onChange={e => up({ aiConsent: e.target.checked })} />
          <span><b>Use AI with my material.</b> When this is on, StudyPulse sends an excerpt of the material above to Gemini through our server to make questions and explanations from it. When it is off, your material stays on this device and no questions are made from it.</span>
        </label>
      </div>
  );
}
