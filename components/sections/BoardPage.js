'use client';
// Board page. Route file: app/board/page.js
export default function BoardPage({ s, topic, stuck, setStuck, resKind, setResKind, resTitle, setResTitle, resources }) {
  return (
    <>
    <div className="page-head">
      <div className="kicker">{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</div>
      <p className="page-head-note">What your circle has shared.</p>
    </div>
      <section>
        <div className="section-no">04. BOARD</div><h2 className="mega">Circle resource board</h2>
        <p className="sub">Share past questions, notes and common mistakes.</p>
        <div className="grid" id="board-add">
          <div className="card">
            <label>I am stuck on</label>
            <input placeholder="The exact point where I got stuck" value={stuck} onChange={e => setStuck(e.target.value)} />
            <label>Add resource</label>
            <select value={resKind} onChange={e => setResKind(e.target.value)}>
              <option value="past-question">Past question</option>
              <option value="note">Concise note</option>
              <option value="pitfall">Common pitfall</option>
            </select>
            <input id="resource-title" style={{ marginTop: 10 }} placeholder="Title / question text" value={resTitle} onChange={e => setResTitle(e.target.value)} />
          </div>
          <div className="card" style={{ gridColumn: 'span 2' }}>
            {resources.length === 0 && (
              <div className="empty-card">
                <h3>Board is empty</h3>
                <p className="muted">Add the first one for {topic || 'your topic'}.</p>
              </div>
            )}
            {resources.map(r => (
              <div className="msg" key={r.id}>
                <span className={`pill ${r.kind === 'stuck' ? 'lime' : ''}`}>{r.kind}</span>
                <span className="pill">{r.topic}</span>
                <div><b>{r.title}</b></div>
                <div className="muted small">by {r.by}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
