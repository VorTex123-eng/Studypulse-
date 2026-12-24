'use client';
import { TOPICS } from '../../lib/content.js';
import { SegmentedControl, ConstraintControls, SCALE_LABELS } from '../controls.js';
import MaterialField from '../MaterialField.js';

// Diagnostic page. Route file: app/diagnostic/page.js
export default function DiagnosticPage({ s, up, topic, diagScore, diagQuestions, generateDiagnostic, aiBusy, aiDiagMsg, joinCode, setJoinCode, joinCircle, createCircle, matStats, materialMsg, setMaterialMsg, handleMaterialFile, saveDiagnostic, diagnosticSaveMsg }) {
  const savedTime = s.diagnosticSavedAt ? new Date(s.diagnosticSavedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  return (
    <div className="wrap app-wrap">
      <div className="hero" style={{ paddingBottom: 28 }}>
        <div className="kicker">Welcome, {s.profile.name.split(' ')[0]}</div>
        <h1>Bring your <span className="hl">school work.</span></h1>
        <p className="lede">Upload your notes or past questions. Add your course, topic, energy and time. StudyPulse builds your plan from that.</p>
        <p className="muted">Four short steps. Save at the end. You can leave and come back from the side menu.</p>
      </div>
      <section id="onboard-diagnose">
        <h2 className="mega">Diagnostic / Upload materials</h2><ol className="diagnostic-steps" aria-label="Diagnostic steps"><li><b>1</b>Course and topic</li><li><b>2</b>Your material</li><li><b>3</b>Quick check</li><li><b>4</b>Today and save</li></ol>
        <div className="grid diagnostic-grid">
          <div className="card diagnostic-step diagnostic-step-one"><div className="step-label">Step 1 of 4</div><h3>What are you studying?</h3>
            <div className="diagnostic-fields">
            <div className="diagnostic-field"><label htmlFor="diagnostic-course">Course</label>
            <input id="diagnostic-course" placeholder="e.g. MTH 101" value={s.course} onChange={e => up({ course: e.target.value })} /></div>
            <div className="diagnostic-field"><label htmlFor="diagnostic-topic">Topic focus</label>
            <select id="diagnostic-topic" value={s.topic} onChange={e => up({ topic: e.target.value })}>
              <option value="">Choose a topic…</option>
              {TOPICS.map(t => <option key={t}>{t}</option>)}
            </select></div>
            <div className="diagnostic-field"><label htmlFor="diagnostic-custom-topic">Or your own topic</label>
            <input id="diagnostic-custom-topic" placeholder="Any topic you are revising" value={s.customTopic} onChange={e => up({ customTopic: e.target.value })} /></div>
            <div className="diagnostic-field"><label htmlFor="diagnostic-style">Explanation style</label>
            <select id="diagnostic-style" value={s.style} onChange={e => up({ style: e.target.value })}>
              <option value="worked-example">Worked example</option>
              <option value="analogy">Analogy first</option>
              <option value="step-by-step">Step by step</option>
              <option value="visual">Visual picture</option>
            </select></div>
            <div className="diagnostic-field diagnostic-field-wide"><label htmlFor="diagnostic-calendar">Calendar constraint (optional)</label>
            <input id="diagnostic-calendar" placeholder="Lectures till 4pm" value={s.calendar} onChange={e => up({ calendar: e.target.value })} /></div>
            </div>
          </div>
        <div className="card material-card diagnostic-step"><div className="step-label">Step 2 of 4</div><h3>Upload your school materials</h3>
          <p className="muted">Paste your notes or past questions, or upload a text or PDF file. This is the material StudyPulse will adapt from, so add the real thing if you have it.</p>
          <MaterialField s={s} up={up} matStats={matStats} materialMsg={materialMsg} setMaterialMsg={setMaterialMsg} handleMaterialFile={handleMaterialFile} />
        </div>
          <div className="card diagnostic-step diagnostic-step-three"><div className="step-label">Step 3 of 4</div><h3>Quick knowledge check</h3>
            {diagQuestions.map((q, i) => (
              <div key={i}>
                <p className="small"><b>{i + 1}.</b> {q.q}</p>
                <div className="row">{q.options.map((o, j) => (
                  <button type="button" key={j} aria-pressed={s.diagAnswers[i] === j} className={`btn ${s.diagAnswers[i] === j ? 'lime' : 'ghost'}`}
                    onClick={() => up({ diagAnswers: { ...s.diagAnswers, [i]: j } })}>{o}</button>
                ))}</div>
              </div>
            ))}
            <div className="ai-actions">
              <button type="button" className="btn lime" disabled={aiBusy === 'diagnostic'} onClick={generateDiagnostic}>
                {aiBusy === 'diagnostic' ? 'Making questions…' : 'Make questions from my material'}
              </button>
              {s.aiDiagnosticMode && <span className="pill lime">{s.aiDiagnosticMode}</span>}
              {!s.aiConsent && <span className="muted small">Turn on AI consent in Step 2 first. Material stays on this device until then.</span>}
            </div>
            {aiDiagMsg && <p className="material-msg" role="status">{aiDiagMsg}</p>}
            <p className="muted small">Diagnostic score: {diagScore}/{diagQuestions.length}</p>
            <SegmentedControl label={`Confidence on ${topic || 'your topic'}`} value={s.confidence} labels={SCALE_LABELS.confidence} onChange={v => up({ confidence: v })} />
          </div>
          <div className="card diagnostic-step diagnostic-step-four"><div className="step-label">Step 4 of 4</div><h3>How today feels</h3>
            <ConstraintControls s={s} up={up} />
          </div>
        </div>
        <div className="card diagnostic-save-card" id="diagnostic-save" style={{ marginTop: 16 }}>
          <div>
            <div className="step-label">Summary</div><h3>Save your diagnostic</h3>
            <p className="muted">Tap save when you are done. StudyPulse will keep your course, topic, material and answers on this device, then build your plan if your course and topic are ready.</p>
            <p className="save-indicator" role="status">{savedTime ? `Saved on this device at ${savedTime}. Changes also autosave here.` : 'Autosaves on this device as you type.'}</p>
            {diagnosticSaveMsg && <p className="diagnostic-save-msg" role="status">{diagnosticSaveMsg}</p>}
          </div>
          <button className="btn lime diagnostic-save-btn" onClick={saveDiagnostic}>Save diagnostic</button>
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
        <h2 className="mega">Create your first circle</h2>
        <p className="sub">Get a room code and share it with your classmates.</p>
        <div className="grid diagnostic-circle-grid">
          <div className="card lime">
            <h3>New circle</h3>
            <p>Start one for {s.course || 'your course'}, {topic || 'your topic'}. Invite 2 to 4 people.</p>
            <p className="muted small">{s.plan ? 'Ready when you are.' : 'Save your diagnostic with a course and topic first.'}</p>
            <button className="btn" disabled={!s.plan} onClick={createCircle}>Create my circle</button>
          </div>
          <div className="card">
            <h3>Join with a code</h3>
            <label htmlFor="diagnostic-room-code">Room code from a classmate</label>
            <input id="diagnostic-room-code" autoComplete="off" placeholder="e.g. K7QX2M" value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} />
            <button className="btn lime" disabled={!s.plan || !joinCode.trim()} onClick={() => joinCircle()}>Join circle</button>
          </div>
        </div>
      </section>
      <footer>StudyPulse</footer>
    </div>
  );
}
