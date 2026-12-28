'use client';
import { gapClosure } from '../../lib/plan.js';
// Progress page. Route file: app/progress/page.js
// Visual identity: evidence first. Big numbers, bars, then history.
export default function ProgressPage({ s, topic, summary, scoreAfter, dailyProgress = [], chartData, chartPts, chartX }) {
  const recent = dailyProgress;
  const maxMinutes = Math.max(1, ...recent.map(x => x.minutes || 0));
  const recentCorrect = recent.reduce((a, d) => a + (d.correct || 0), 0);
  const recentAnswered = recent.reduce((a, d) => a + (d.answered || 0), 0);
  const closure = scoreAfter != null && s.scoreBefore != null ? gapClosure(s.scoreBefore, scoreAfter) : null;
  return (
    <div className="section-page progress-page">
      <header className="page-hero progress-hero">
        <div className="page-breadcrumb"><span>StudyPulse</span><i>/</i><b>Progress</b><em>{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</em></div>
        <div className="progress-hero-grid">
          <div>
            <div className="page-eyebrow">Evidence</div>
            <h1>Progress</h1>
            <p className="page-purpose">Progress that respects the human. Only finished sessions count here, and recovery is not treated as failure.</p>
            <div className="progress-headline">
              {summary.sessions === 0 ? <>Your first<br />finish starts here.</> : <>{summary.sessions} session{summary.sessions === 1 ? '' : 's'}.<br />{summary.streak}-day forgiving streak.</>}
            </div>
            <p className="progress-hero-note">{summary.sessions === 0 ? 'No sessions yet. Finish one session and your progress will show here.' : 'Small sessions. Real people. Steady progress.'}</p>
          </div>
          <div className="progress-chart-panel" aria-label="Recent study minutes">
            <div className="progress-chart-head"><span>Last 7 days</span><b>{recent.reduce((a, d) => a + (d.minutes || 0), 0)}m</b></div>
            {summary.sessions === 0 ? (
              <div className="progress-empty-state"><b>No chart yet.</b><span>Finish one session and your real minutes will appear here.</span></div>
            ) : (
              <div className="progress-bars">
                {recent.map(x => (
                  <div key={x.key} className="progress-bar-wrap" title={`${x.day} ${x.dateLabel}: ${x.minutes} minutes from ${x.sessions} session${x.sessions === 1 ? '' : 's'}`}>
                    <span>{x.minutes}m</span>
                    <i style={{ height: `${x.minutes ? Math.max(12, Math.round(((x.minutes || 0) / maxMinutes) * 100)) : 3}%` }} />
                    <small>{x.dayNarrow}<em>{new Date(x.at).getDate()}</em></small>
                  </div>
                ))}
              </div>
            )}
            <div className="progress-chart-foot">
              <span>{recentCorrect}/{recentAnswered} practice correct · last 7 days</span>
              <span>{closure != null ? `${closure}% gap closure` : 'Gap not measured yet'}</span>
            </div>
          </div>
        </div>
      </header>

      <section className="page-section progress-content">
        <div className="progress-categories">
          <article className="card"><div className="kicker">Consistency</div><h2>{summary.minutes}m total</h2><p className="muted">{summary.sessions} finished session{summary.sessions===1?'':'s'} · {summary.streak}-day forgiving streak. One missed day does not break it.</p></article>
          <article className="card"><div className="kicker">Academic</div><h2>{summary.answered ? `${Math.round((summary.correct/summary.answered)*100)}% accuracy` : 'Not measured yet'}</h2><p className="muted">{summary.correct}/{summary.answered} practice correct{closure!=null?` · ${closure}% gap closure`:''}</p></article>
          <article className="card"><div className="kicker">Wellbeing</div><h2>{chartData.length ? `${(chartData.reduce((a,d)=>a+d.energy,0)/chartData.length).toFixed(1)}/5 energy` : 'Not measured yet'}</h2><p className="muted">{chartData.length ? `${(chartData.reduce((a,d)=>a+d.stress,0)/chartData.length).toFixed(1)}/5 average stress across active days` : 'Energy and stress appear after a finished session.'}</p></article>
        </div>
        <div className="progress-stat-grid">
          <div className="card progress-stat featured"><div className="big">{summary.sessions}</div><p>Sessions completed</p></div>
          <div className="card progress-stat"><div className="big">{summary.streak}</div><p>Day forgiving streak</p></div>
          <div className="card progress-stat">
            <div className="big">{closure != null ? `${closure}%` : 'Not yet'}</div>
            <p>Gap closure{closure != null ? ` (${s.scoreBefore}% at first, ${scoreAfter}% latest)` : '. Finish a session to measure it.'}</p>
          </div>
          <div className="card progress-stat"><div className="big">{summary.minutes}m</div><p>Total focused minutes</p></div>
        </div>

        <div className="progress-lower-grid">
          <div className="card progress-trend-card">
            <div className="kicker">Human trend</div>
            <h2>Energy vs stress</h2>
            {chartData.length === 0 ? (
              <p className="muted">Finish a session and your chart will show here.</p>
            ) : <>
              <svg viewBox="0 0 320 130" width="100%" role="img" aria-label="Energy and stress trend chart">
                {chartData.length > 1 && <polyline points={chartPts('energy')} fill="none" stroke="#171719" strokeWidth="3" />}
                {chartData.length > 1 && <polyline points={chartPts('stress')} fill="none" stroke="#77777f" strokeWidth="3" strokeDasharray="6 5" />}
                {chartData.map((d, i) => <g key={d.key}>
                  <circle cx={chartX(i)} cy={110 - d.energy * 18} r="4" fill="#171719" />
                  <circle cx={chartX(i)} cy={110 - d.stress * 18} r="4" fill="#77777f" />
                  <text x={chartX(i)} y="128" textAnchor="middle" fontSize="11" fill="#77777f">{d.day}</text>
                </g>)}
              </svg>
              <span className="pill dark">Energy</span><span className="pill">Stress</span>
            </>}
            {s.fuzzy && <p className="small" style={{ marginTop: 12 }}>Next focus from your reflection: <b>{s.fuzzy}</b></p>}
          </div>

          <div className="card progress-history-card">
            <div className="kicker">History</div>
            <h2>Session history</h2>
            {summary.sessions === 0 ? (
              <div className="empty-mini"><b>Nothing finished yet.</b><span>Your completed sessions will line up here.</span></div>
            ) : (
              <div className="progress-timeline">
                {[...s.sessionsList].sort((a, b) => (b.at || 0) - (a.at || 0)).map(x => (
                  <article className="history-item" key={x.id}>
                    <span className="history-dot" aria-hidden="true" />
                    <div>
                      <b>{x.topic}</b>
                      <div className="muted small">{new Date(x.at).toLocaleString()} · {x.minutes} min · {x.correct}/{x.answered} correct{x.score != null ? ` · ${x.score}%` : ''}</div>
                      {x.fuzzy && <div className="small">Fuzzy: {x.fuzzy}</div>}
                      {x.reflection && <div className="small">Remember: {x.reflection}</div>}
                    </div>
                    <strong>{x.score != null ? `${x.score}%` : `${x.minutes}m`}</strong>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
