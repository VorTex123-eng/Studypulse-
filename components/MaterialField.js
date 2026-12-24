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
      </div>
  );
}
