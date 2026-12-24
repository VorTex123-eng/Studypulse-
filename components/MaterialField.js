'use client';
// Shared material box. Used by DiagnosticPage and TodayPage.
// Paste text or upload PDF/DOCX/TXT, same mechanism as Studypath:
// extraction in the browser, original file never uploaded.
export default function MaterialField({ s, up, matStats, materialMsg, setMaterialMsg, handleMaterialFile, removeMaterial }) {
  const preview = String(s.materialText || '').trim();
  const previewText = preview.length > 500 ? `${preview.slice(0, 500)}…` : preview;
  return (
      <div className="material-field">
        <label htmlFor="material-text">Notes or past questions</label>
        <textarea id="material-text" rows="5" placeholder="Paste your notes or past questions here."
          value={s.materialText} onChange={e => { up({ materialText: e.target.value, materialName: '', materialSource: 'paste' }); setMaterialMsg(''); }} />
        <div className="material-row">
          <label className="file-btn">{preview ? 'Replace with PDF / DOCX / TXT' : 'Upload PDF / DOCX / TXT'}
            <input type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" hidden
              onChange={e => { handleMaterialFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {preview && removeMaterial && (
            <button type="button" className="btn ghost material-remove" onClick={removeMaterial}>Remove material</button>
          )}
          <span className="muted small">
            {matStats.words ? `${matStats.words} words · ${matStats.chars} characters${s.materialName ? ` · ${s.materialName}` : ''}` : 'No material yet'}
          </span>
        </div>
        <p className="muted small material-help">PDF, DOCX or TXT, up to 15MB. Text is extracted on this device, the file itself is not uploaded. Scanned or image-only PDFs have no readable text to extract.</p>
        {preview && (
          <div className="material-preview" aria-label="Material preview">
            <b>{s.materialName || 'Pasted material'}</b>
            <span>{matStats.words} words ready</span>
            <p>{previewText}</p>
          </div>
        )}
        {materialMsg && <p className="material-msg" role="status">{materialMsg}</p>}
        <label className="ai-consent">
          <input type="checkbox" checked={Boolean(s.aiConsent)}
            onChange={e => up({ aiConsent: e.target.checked })} />
          <span><b>Use AI with my material.</b> When this is on, StudyPulse sends an excerpt of the material above to Gemini through our server to make questions and explanations from it. When it is off, your material stays on this device and no questions are made from it.</span>
        </label>
      </div>
  );
}
