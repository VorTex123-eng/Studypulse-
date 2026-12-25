'use client';
// Session page. Route file: app/session/page.js
// Visual identity: one quiet focus room, timer first, then three steps.
export default function SessionPage({ s, up, topic, timer, setTimer, rem, mmss, myProgress, allMembers, explain, explainMode, explainLoading, difficulty, question, picked, answer, nextQuestion, answered, correctCount, sessionActive, summary, startSession, questionMode, analyseReflection, aiBusy, diagnosticSaved, focus }) {
  const finished = allMembers.filter(m => m.progress >= 100).length;
  const plannedSeconds = s.plan ? s.plan.minutes * 60 : 0;
  const plannedMmss = `${String(Math.floor(plannedSeconds / 60)).padStart(2, '0')}:${String(plannedSeconds % 60).padStart(2, '0')}`;
  const phase = !sessionActive ? 0 : (s.fuzzy || s.reflection) ? 3 : answered.length ? 2 : 1;
  const latest = summary?.latest;
  return (
    <div className="section-page session-page">
      <header className="page-hero session-hero">
        <div className="page-breadcrumb"><span>StudyPulse</span><i>/</i><b>Session</b><em>{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</em></div>
        <div className="session-hero-grid">
          <div className="session-hero-copy">
            <div className="page-eyebrow">Focus room</div>
            <h1>Session</h1>
            <p className="page-purpose">Micro-session. Nothing else on this page asks for attention. Learn, practise, reflect, finish.</p>
            <ol className="session-steps" aria-label="Session steps">
              <li className={phase===1?'on':phase>1?'done':''}><b>1</b><span>Explain</span></li>
              <li className={phase===2?'on':phase>2?'done':''}><b>2</b><span>Practice</span></li>
              <li className={phase===3?'on':''}><b>3</b><span>Reflect</span></li>
            </ol>
            <div className="session-meta">
              <span>{topic || 'Your topic'}</span>
              <span>{s.plan?.intensity || 'short'} intensity</span>
              <span>{sessionActive ? 'In session' : 'Ready when you are'}</span>
            </div>
          </div>
          <div className="session-timer-panel">
            <div className="kicker light-kicker">{timer?.pausedLeft != null ? 'Paused' : sessionActive ? 'Time left' : 'Timer ready'}</div>
            <div className="timer-ring session-timer-ring">
              <svg viewBox="0 0 200 200" width="100%" height="100%" aria-hidden="true">
                <circle cx="100" cy="100" r="88" fill="none" stroke="#333338" strokeWidth="10" />
                <circle cx="100" cy="100" r="88" fill="none" stroke="#d7fb6e" strokeWidth="10" strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 88} strokeDashoffset={2 * Math.PI * 88 * (1 - myProgress / 100)} />
              </svg>
              <div className="timer" aria-label={timer ? `Time left ${mmss}` : `Planned session ${plannedMmss}`}>{timer ? mmss : plannedMmss}</div>
            </div>
            <div className="session-progress-line"><i style={{ width: `${myProgress}%` }} /></div>
            <p>{allMembers.length ? `Circle: ${finished}/${allMembers.length} finished · you ${myProgress}%` : 'Solo for now.'}</p>
            <div className="session-timer-actions">
              {timer && timer.pausedLeft == null && <button className="btn lime" onClick={() => setTimer({ ...timer, pausedLeft: rem })}>Pause</button>}
              {timer && timer.pausedLeft != null && <button className="btn lime" onClick={() => setTimer({ ...timer, endsAt: Date.now() + timer.pausedLeft * 1000, pausedLeft: null })}>Resume</button>}
              {!timer && s.plan && <button className="btn lime" onClick={() => startSession(false)}>{`Start ${s.plan.minutes} min session`}</button>}{!timer && <span className="session-ready-note">{s.plan ? `${s.plan.minutes} min planned. Use the lime button below to begin.` : 'No plan yet. Add your course, topic and material in Diagnostic first.'}</span>}
            </div>
            {s.plan?.recovery && <p className="small session-recovery">After: {s.plan.recovery.minutes} min recovery. {s.plan.recovery.suggestion}</p>}
          </div>
        </div>
      </header>

      {(focus?.weakTopics?.length > 0 || focus?.fuzzyPoint) && (
        <section className="focus-banner" aria-label="Session focus">
          <span className="pill lime">Session focus</span>
          <p>
            {focus.weakTopics.length > 0 && <>Focusing on your weak parts: <b>{focus.weakTopics.join(', ')}</b>. </>}
            {focus.fuzzyPoint && <>Last fuzzy point: <b>{focus.fuzzyPoint}</b>.</>}
          </p>
          <small>Explanation and practice start here, from your material.</small>
        </section>
      )}

      {!sessionActive && latest && (
        <section className="card completion-card" aria-label="Last session summary">
          <div><div className="kicker">Last session complete</div><h2>{latest.topic || topic || 'Session'} done.</h2><p className="muted">{latest.minutes} min studied · {latest.answered} question{latest.answered === 1 ? '' : 's'} · {latest.correct} correct{latest.score != null ? ` · ${latest.score}%` : ''}</p>
          <p>{latest.fuzzy ? <>Still to fix: <b>{latest.fuzzy}</b>. </> : 'No fuzzy point saved. '}{s.plan ? `Next: ${s.plan.minutes} min, ${s.plan.intensity}.` : 'Build your next plan in Diagnostic.'}</p></div>
          <div className="completion-score">{latest.score != null ? `${latest.score}%` : `${latest.minutes}m`}</div>
        </section>
      )}
      <section className="page-section session-content">
        <div className="session-layout">
          <article className="card session-step-card explain-card">
            <div className="step-badge">1</div>
            <div className="kicker">Explain · {s.style}</div>
            <h2>Understand it first</h2>
            <p className="session-explain">{explain || (explainLoading ? 'Loading your explanation…' : diagnosticSaved
              ? (s.aiConsent ? 'Your explanation is being made from your saved material.' : 'Diagnostic saved. Turn on AI consent in Diagnostic to make an explanation from your material.')
              : 'No explanation yet. Save your diagnostic with material and AI consent first.')}</p>
            {explainMode && <span className="pill">{explainMode}</span>}
          </article>

          <article className="card session-step-card practice-card">
            <div className="step-badge">2</div>
            <div className="kicker">Practice · difficulty {difficulty}/3</div>
            <h2>Prove it to yourself</h2>
            {question ? <>
              <p className="practice-question"><b>{question.q}</b></p>
              {question.options.map((o, i) => (
                <button key={i} disabled={!sessionActive} className={`opt ${picked != null && i === question.answer ? 'right' : picked === i ? 'wrong' : ''}`} onClick={() => answer(i)}>{o}</button>
              ))}
              {picked != null && <>
                <p role="status">{picked === question.answer ? 'Correct. ' : 'Not quite. '}{question.why}</p>
                <button className="btn" onClick={() => nextQuestion(difficulty, answered)}>Next question (difficulty {difficulty})</button>
              </>}
              <p className="muted small">Answered {answered.length} · correct {correctCount}</p>
            {questionMode && <span className="pill">{aiBusy === 'practice' ? 'Making next question…' : questionMode}</span>}
            </> : <p className="muted">{diagnosticSaved && s.aiConsent ? 'Your first practice question is being made from your saved material.' : 'No practice question yet. Questions are made only from your material.'}</p>}
            {question && !sessionActive && <p className="muted small">Question ready. Start the session to answer it.</p>}
          </article>

          <article className="card session-step-card reflect-card">
            <div className="step-badge">3</div>
            <div className="kicker">Reflect</div>
            <h2>Leave a trail</h2>
            <label htmlFor="session-fuzzy">What still feels fuzzy?</label>
            <textarea id="session-fuzzy" rows="3" placeholder="The part I still cannot explain without notes…" value={s.fuzzy} onChange={e => up({ fuzzy: e.target.value })} />
            <label htmlFor="session-reflection">One line you will remember</label>
            <textarea id="session-reflection" rows="2" placeholder="The rule in my own words…" value={s.reflection} onChange={e => up({ reflection: e.target.value })} />
            <p className="muted small">We will use this in your next session.</p>
            <button type="button" className="btn ghost" disabled={aiBusy === 'reflection' || (!s.reflection.trim() && !s.fuzzy.trim())} onClick={analyseReflection}>
              {aiBusy === 'reflection' ? 'Reading your reflection…' : 'Analyse my reflection'}
            </button>
            {s.reflectionAnalysis && (
              <div className="ai-result" role="status">
                <span className="pill lime">{s.reflectionAnalysis.mode}</span>
                <p>{s.reflectionAnalysis.analysis}</p>
                {s.reflectionAnalysis.nextFocus && <p>Next focus: <b>{s.reflectionAnalysis.nextFocus}</b></p>}
                {s.reflectionAnalysis.encouragement && <p className="muted small">{s.reflectionAnalysis.encouragement}</p>}
              </div>
            )}
            <p className="muted small">{sessionActive ? 'Finish when you are ready.' : 'Start a session first.'}</p>
          </article>
        </div>
      </section>
    </div>
  );
}
