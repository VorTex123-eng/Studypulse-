'use client';
import { SegmentedControl, ConstraintControls, SCALE_LABELS } from '../controls.js';
import MaterialField from '../MaterialField.js';

// Diagnostic page. Route file: app/diagnostic/page.js
export default function DiagnosticPage({ s, up, topic, diagQuestions, diagAnsweredCount, diagSubmitted, submitDiagnostic, changeDiagnosticAnswers, generateDiagnostic, aiBusy, aiDiagMsg, joinCode, setJoinCode, joinCircle, createCircle, circleMsg, actionBusy, matStats, materialMsg, setMaterialMsg, handleMaterialFile, removeMaterial, saveDiagnostic, diagnosticSaveMsg, diagnosticClean, startSession }) {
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
            <input id="diagnostic-course" maxLength="80" placeholder="Type your course" value={s.course} onChange={e => up({ course: e.target.value })} /></div>
            <div className="diagnostic-field"><label htmlFor="diagnostic-topic">Topic focus</label>
            <input id="diagnostic-topic" maxLength="100" placeholder="Type your topic" value={s.topic} onChange={e => up({ topic: e.target.value, customTopic: '' })} /></div>
            <div className="diagnostic-field"><label htmlFor="diagnostic-style">Explanation style</label>
            <select id="diagnostic-style" value={s.style} onChange={e => up({ style: e.target.value })}>
              <option value="worked-example">Worked example</option>
              <option value="analogy">Analogy first</option>
              <option value="step-by-step">Step by step</option>
              <option value="visual">Visual picture</option>
            </select></div>
            <div className="diagnostic-field diagnostic-field-wide"><label htmlFor="diagnostic-calendar">Calendar constraint (optional)</label>
            <input id="diagnostic-calendar" maxLength="180" placeholder="Lectures till 4pm" value={s.calendar} onChange={e => up({ calendar: e.target.value })} /></div>
            </div>
          </div>
        <div className="card material-card diagnostic-step"><div className="step-label">Step 2 of 4</div><h3>Upload your school materials</h3>
          <p className="muted">Paste your notes or past questions, or upload a PDF, DOCX or TXT file. This is the material StudyPulse will adapt from, so add the real thing if you have it.</p>
          <MaterialField s={s} up={up} matStats={matStats} materialMsg={materialMsg} setMaterialMsg={setMaterialMsg} handleMaterialFile={handleMaterialFile} removeMaterial={removeMaterial} />
        </div>
          <div className="card diagnostic-step diagnostic-step-three"><div className="step-label">Step 3 of 4</div><h3>Knowledge check</h3>
            <p className="muted">10 questions from your material. Answer all 10, then submit. Nothing is marked until you submit.</p>
            {!diagQuestions.length && (
              <div className="empty-mini"><b>No questions yet.</b><span>Add your material in Step 2, turn on AI consent, then tap Make 10 questions from my material.</span></div>
            )}
            {diagQuestions.map((q, i) => {
              const picked = s.diagAnswers[i];
              return (
              <div key={i} className="diag-question">
                <p className="diag-question-text"><b>{i + 1}.</b> {q.q}</p>
                <div className="diag-options">{q.options.map((o, j) => {
                  const state = diagSubmitted
                    ? (j === q.answer ? ' right' : picked === j ? ' wrong' : '')
                    : (picked === j ? ' picked' : '');
                  return (
                  <button type="button" key={j} disabled={diagSubmitted} aria-pressed={picked === j} className={`diag-option${state}`}
                    onClick={() => up({ diagAnswers: { ...s.diagAnswers, [i]: j } })}>{o}</button>
                  );
                })}</div>
                {diagSubmitted && <p className="diag-why" role="status">{picked === q.answer ? 'Correct. ' : 'Not quite. '}{q.why}</p>}
              </div>
              );
            })}
            {diagQuestions.length > 0 && !diagSubmitted && (
              <div className="diag-submit-row">
                <p className="muted small" role="status">{diagAnsweredCount} of {diagQuestions.length} answered.</p>
                <button type="button" className="btn lime diag-submit-btn" disabled={diagAnsweredCount < diagQuestions.length} onClick={submitDiagnostic}>
                  Submit answers
                </button>
                {diagAnsweredCount < diagQuestions.length && <span className="muted small">Answer every question to submit.</span>}
              </div>
            )}
            {diagSubmitted && s.diagReport && (
              <div className="diag-report" role="status" aria-label="Diagnostic report">
                <div className="diag-report-score">{s.diagReport.score}%</div>
                <div>
                  <h4>Your report</h4>
                  <p>{s.diagReport.correct} of {s.diagReport.total} correct. {s.diagReport.advice}</p>
                  {s.diagReport.weakTopics.length > 0
                    ? <p><b>Weak parts:</b> {s.diagReport.weakTopics.join(', ')}.</p>
                    : <p><b>Weak parts:</b> none in this check.</p>}
                  {s.diagReport.strongTopics.length > 0 && <p><b>Strong parts:</b> {s.diagReport.strongTopics.join(', ')}.</p>}
                  <p>Recommended intensity: <b>{s.diagReport.recommendation}</b>. You have the final say inside today&apos;s safety limits.</p>
                  <div className="diag-intensity" role="group" aria-label="Choose session intensity">
                    <button type="button" aria-pressed={!s.intensityChoice} className={`btn ${!s.intensityChoice ? 'lime' : 'ghost'}`}
                      onClick={() => up({ intensityChoice: '' })}>Use recommendation</button>
                    {['gentle', 'standard', 'deep'].map(choice => {
                      const deepBlocked = choice === 'deep' && s.diagReport.score < 50;
                      return (
                      <button type="button" key={choice} disabled={deepBlocked}
                        title={deepBlocked ? `Deep is not available at ${s.diagReport.score}% yet` : undefined}
                        aria-pressed={s.intensityChoice === choice}
                        className={`btn ${s.intensityChoice === choice ? 'lime' : 'ghost'}`}
                        onClick={() => up({ intensityChoice: choice })}>{choice[0].toUpperCase() + choice.slice(1)}{deepBlocked ? ' (locked)' : ''}</button>
                      );
                    })}
                    {s.diagReport.score < 50 && <span className="muted small">Deep unlocks at 50% or more. Standard is the highest safe intensity at {s.diagReport.score}%.</span>}
                  </div>
                  <button type="button" className="btn ghost" onClick={changeDiagnosticAnswers}>Change answers</button>
                </div>
              </div>
            )}
            <div className="ai-actions">
              <button type="button" className="btn lime" disabled={aiBusy === 'diagnostic'} onClick={generateDiagnostic}>
                {aiBusy === 'diagnostic' ? 'Making 10 questions…' : diagQuestions.length ? 'Make 10 new questions' : 'Make 10 questions from my material'}
              </button>
              {s.aiDiagnosticMode && <span className="pill lime">{s.aiDiagnosticMode}</span>}
              {!s.aiConsent && <span className="muted small">Turn on AI consent in Step 2 first. Material stays on this device until then.</span>}
            </div>
            {aiDiagMsg && <p className="material-msg" role="status">{aiDiagMsg}</p>}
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
          <div className="diagnostic-save-actions">
            <button className="btn lime diagnostic-save-btn" disabled={actionBusy === 'save-diagnostic'} onClick={saveDiagnostic}>{actionBusy === 'save-diagnostic' ? 'Saving…' : 'Save diagnostic'}</button>
            {diagnosticClean && s.plan && (
              <button className="btn diagnostic-start-btn" onClick={() => startSession()}>Start {s.plan.minutes} min session</button>
            )}
          </div>
        </div>
        {s.plan && (
          <div className="card dark" style={{ marginTop: 16 }}>
            <div className="kicker" style={{ color: '#bdbdc4' }}>Your first plan · {s.course}</div>
            <div className="big">{s.plan.minutes} min · {s.plan.intensity}</div>
            <p>{topic} · {s.plan.gapFocus} focus · {s.style} explanations{s.plan.recovery ? ` · then ${s.plan.recovery.minutes} min recovery` : ''}</p>
            <ul className="why">{s.plan.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
            {s.plan.burnoutRisk !== 'steady' && <p><span className="pill lime">Burnout watch: {s.plan.burnoutRisk}</span> Intensity dialled down. Recovery is part of the plan.</p>}
            <button className="btn lime plan-start" onClick={() => startSession()}>Start {s.plan.minutes} min session</button>
          </div>
        )}
      </section>
      <section id="onboard-circle">
        <h2 className="mega">Create your first circle</h2>
        <p className="sub">Get a room code and share it with your classmates.</p>
        <div className="grid diagnostic-circle-grid">
          <div className="card lime">
            <h3>New circle</h3>
            <p>Start one for {s.course || 'your course'}, {topic || 'your topic'}. Invite classmates. The circle holds up to 12 people by default.</p>
            <p className="muted small">{s.plan ? 'Ready when you are.' : 'Save your diagnostic with a course and topic first.'}</p>
            <button className="btn" disabled={!s.plan || actionBusy === 'create-circle'} onClick={createCircle}>{actionBusy === 'create-circle' ? 'Creating…' : 'Create my circle'}</button>
          </div>
          <div className="card">
            <h3>Join with a code</h3>
            <label htmlFor="diagnostic-room-code">Room code from a classmate</label>
            <input id="diagnostic-room-code" autoComplete="off" maxLength="6" placeholder="e.g. K7QX2M" value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} />
            <button className="btn lime" disabled={!s.plan || !joinCode.trim() || actionBusy === 'join-circle'} onClick={() => joinCircle()}>{actionBusy === 'join-circle' ? 'Joining…' : 'Join circle'}</button>
          </div>
        </div>
        {circleMsg && <p className="circle-msg" role="alert">{circleMsg}</p>}
      </section>
      <footer>StudyPulse</footer>
    </div>
  );
}
