'use client';
import { gapClosure } from '../../lib/plan.js';
// Progress page. Route file: app/progress/page.js
export default function ProgressPage({ s, topic, summary, scoreAfter, chartData, chartPts }) {
  return (
    <>
    <div className="page-head">
      <div className="kicker">{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</div>
      <p className="page-head-note">Proof that small sessions add up.</p>
    </div>
      <section>
        <div className="section-no">05. PROGRESS</div><h2 className="mega">Progress that respects the human</h2>
        <p className="sub">Your finished sessions show here.</p>
        {summary.sessions === 0 ? (
          <div className="result-hero" style={{ marginBottom: 16 }}>
            <div className="kicker">No sessions yet</div>
            <div className="big">Your first<br />finish starts here.</div>
            <p style={{ fontSize: 18, maxWidth: 560 }}>Finish one session and your progress will show here.</p>
          </div>
        ) : (
          <div className="result-hero" style={{ marginBottom: 16 }}>
            <div className="kicker">Your result so far</div>
            <div className="big">{summary.sessions} session{summary.sessions === 1 ? '' : 's'}.<br />{summary.streak}-day streak.</div>
            <p style={{ fontSize: 18, maxWidth: 560 }}>Small sessions. Real people. Steady progress.</p>
          </div>
        )}
        <div className="grid">
          <div className="card lime"><div className="big">{summary.sessions}</div><p>Sessions completed</p></div>
          <div className="card"><div className="big">{summary.streak}</div><p>Day streak with your circle</p></div>
          <div className="card">
            <div className="big">{scoreAfter != null && s.scoreBefore != null ? `${gapClosure(s.scoreBefore, scoreAfter)}%` : 'Not yet'}</div>
            <p>Gap closure{scoreAfter != null && s.scoreBefore != null ? ` (${s.scoreBefore}% at first, ${scoreAfter}% latest)` : '. Finish a session to measure it.'}</p>
          </div>
          <div className="card">
            <h3>Energy vs stress</h3>
            {chartData.length === 0 ? (
              <p className="muted">Finish a session and your chart will show here.</p>
            ) : <>
              <svg viewBox="0 0 320 130" width="100%" role="img" aria-label="Energy and stress trend chart">
                {chartData.length > 1 && <polyline points={chartPts('energy')} fill="none" stroke="#171719" strokeWidth="3" />}
                {chartData.length > 1 && <polyline points={chartPts('stress')} fill="none" stroke="#77777f" strokeWidth="3" strokeDasharray="6 5" />}
                {chartData.map((d, i) => <g key={i}>
                  <circle cx={20 + i * 46} cy={110 - d.energy * 18} r="4" fill="#171719" />
                  <circle cx={20 + i * 46} cy={110 - d.stress * 18} r="4" fill="#77777f" />
                  <text x={14 + i * 46} y="128" fontSize="11" fill="#77777f">{d.day}</text>
                </g>)}
              </svg>
              <span className="pill dark">Energy</span><span className="pill">Stress</span>
            </>}
            {s.fuzzy && <p className="small" style={{ marginTop: 12 }}>Next focus from your reflection: <b>{s.fuzzy}</b></p>}
          </div>
        </div>
        {summary.sessions > 0 && (
          <div className="card" style={{ marginTop: 16 }}>
            <h3>Session history</h3>
            {[...s.sessionsList].reverse().map(x => (
              <div className="msg" key={x.id}>
                <b>{x.topic}</b> <span className="muted small">{new Date(x.at).toLocaleString()} · {x.minutes} min · {x.correct}/{x.answered} correct{x.score != null ? ` · ${x.score}%` : ''}</span>
                {x.fuzzy && <div className="small">Fuzzy: {x.fuzzy}</div>}
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
