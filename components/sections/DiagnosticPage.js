'use client';
import { TOPICS, DIAGNOSTIC } from '../../lib/content.js';
import { SegmentedControl, ConstraintControls, SCALE_LABELS } from '../controls.js';
import MaterialField from '../MaterialField.js';

// Diagnostic page. Route file: app/diagnostic/page.js
export default function DiagnosticPage({ s, up, topic, diagScore, joinCode, setJoinCode, joinCircle, matStats, materialMsg, setMaterialMsg, handleMaterialFile }) {
  return (
    <div className="wrap app-wrap">
      <div className="hero" style={{ paddingBottom: 28 }}>
        <div className="kicker">Welcome, {s.profile.name.split(' ')[0]}</div>
        <h1>First, your <span className="hl">reality.</span></h1>
        <p className="lede">Tell us what you are studying and how today feels. Then create your circle.</p>
      </div>
      <section id="onboard-diagnose">
        <div className="section-no">STEP 1. DIAGNOSE</div><h2 className="mega">Fast diagnostic</h2>
        <div className="grid">
          <div className="card">
            <label>Course</label>
            <input placeholder="e.g. MTH 101" value={s.course} onChange={e => up({ course: e.target.value })} />
            <label>Topic focus</label>
            <select value={s.topic} onChange={e => up({ topic: e.target.value })}>
              <option value="">Choose a topic…</option>
              {TOPICS.map(t => <option key={t}>{t}</option>)}
            </select>
            <label>Or your own topic</label>
            <input placeholder="Any topic you are revising" value={s.customTopic} onChange={e => up({ customTopic: e.target.value })} />
            <label>Explanation style</label>
            <select value={s.style} onChange={e => up({ style: e.target.value })}>
              <option value="worked-example">Worked example</option>
              <option value="analogy">Analogy first</option>
              <option value="step-by-step">Step by step</option>
              <option value="visual">Visual picture</option>
            </select>
            <label>Calendar constraint (optional)</label>
            <input placeholder="Lectures till 4pm" value={s.calendar} onChange={e => up({ calendar: e.target.value })} />
          </div>
          <div className="card">
            <h3>Quick knowledge check</h3>
            {DIAGNOSTIC.map((q, i) => (
              <div key={i}>
                <p className="small"><b>{i + 1}.</b> {q.q}</p>
                <div className="row">{q.options.map((o, j) => (
                  <button key={j} className={`btn ${s.diagAnswers[i] === j ? 'lime' : 'ghost'}`}
                    onClick={() => up({ diagAnswers: { ...s.diagAnswers, [i]: j } })}>{o}</button>
                ))}</div>
              </div>
            ))}
            <p className="muted small">Diagnostic score: {diagScore}/{DIAGNOSTIC.length}</p>
            <SegmentedControl label={`Confidence on ${topic || 'your topic'}`} value={s.confidence} labels={SCALE_LABELS.confidence} onChange={v => up({ confidence: v })} />
          </div>
          <div className="card">
            <h3>How today feels</h3>
            <ConstraintControls s={s} up={up} />
          </div>
        </div>
        <div className="card material-card" style={{ marginTop: 16 }}>
          <h3>Bring your material</h3>
          <MaterialField s={s} up={up} matStats={matStats} materialMsg={materialMsg} setMaterialMsg={setMaterialMsg} handleMaterialFile={handleMaterialFile} />
        </div>
        {s.plan && (
          <div className="card dark" style={{ marginTop: 16 }}>
            <div className="kicker" style={{ color: '#bdbdc4' }}>Your first plan · {s.course}</div>
            <div className="big">{s.plan.minutes} min · {s.plan.intensity}</div>
            <p>{topic} · {s.plan.gapFocus} focus · {s.style} explanations{s.plan.recovery ? ` · then ${s.plan.recovery.minutes} min recovery` : ''}</p>
            <ul className="why">{s.plan.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
            {s.plan.burnoutRisk !== 'steady' && <p><span className="pill lime">Burnout watch: {s.plan.burnoutRisk}</span> Intensity dialled down. Recovery is part of the plan.</p>}
          </div>
        )}
      </section>
      <section id="onboard-circle">
        <div className="section-no">STEP 2. CIRCLE</div><h2 className="mega">Create your first circle</h2>
        <p className="sub">Get a room code and share it with your classmates.</p>
        <div className="grid">
          <div className="card lime">
            <h3>New circle</h3>
            <p>Start one for {s.course || 'your course'}, {topic || 'your topic'}. Invite 2 to 4 people.</p>
            <p className="muted small">{s.plan ? 'Ready when you are.' : 'Build your plan first.'}</p>
          </div>
          <div className="card">
            <h3>Join with a code</h3>
            <label>Room code from a classmate</label>
            <input placeholder="e.g. K7QX2M" value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} />
            <button className="btn lime" disabled={!s.plan || !joinCode.trim()} onClick={() => joinCircle()}>Join circle</button>
          </div>
        </div>
      </section>
      <footer>StudyPulse</footer>
    </div>
  );
}
