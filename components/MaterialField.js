'use client';
// Shared material box. Used by DiagnosticPage and TodayPage.
export default function MaterialField({ s, up, matStats, materialMsg, setMaterialMsg, handleMaterialFile }) {
  return (
      <div className="material-field">
        <label htmlFor="material-text">Notes or past questions</label>
        <textarea id="material-text" rows="5" placeholder="Paste your notes or past questions here."
          value={s.materialText} onChange={e => { up({ materialText: e.target.value, materialSource: 'paste' }); setMaterialMsg(''); }} />
        <div className="material-row">
          <label className="file-btn">Upload text / PDF
            <input type="file" accept=".txt,.md,.pdf,text/plain,application/pdf" hidden
              onChange={e => handleMaterialFile(e.target.files?.[0])} />
          </label>
          <span className="muted small">
            {matStats.words ? `${matStats.words} words${s.materialName ? ` · ${s.materialName}` : ''}` : 'No material yet'}
          </span>
        </div>
        {materialMsg && <p className="material-msg" role="status">{materialMsg}</p>}
        <label className="ai-consent">
          <input type="checkbox" checked={Boolean(s.aiConsent)}
            onChange={e => up({ aiConsent: e.target.checked })} />
          <span><b>Use AI with my material.</b> When this is on, StudyPulse sends an excerpt of the material above to Gemini through our server to make questions and explanations from it. When it is off, your material stays on this device and local content is used instead.</span>
        </label>
      </div>
  );
}
