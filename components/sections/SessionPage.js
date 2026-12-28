'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
// Session page. Route file: app/session/page.js
// Visual identity: one quiet focus room, timer first, then three steps.
// Defined outside the page component: an inner definition remounts on
// every timer tick and keyboard focus on the header is lost each second.
function StepHeader({ step, kicker, title, expanded, done, status, onChoose }) {
  return (
    <button type="button" className="session-step-head" aria-expanded={expanded} aria-controls={`session-step-body-${step}`} onClick={() => onChoose(step)}>
      <span className={`step-badge${done ? ' done' : ''}`} aria-hidden="true">{done ? '✓' : step}</span>
      <span className="session-step-head-copy">
        <span className="kicker">{kicker}</span>
        <span className="session-step-title">{title}</span>
        <span className="session-step-status">{status}</span>
      </span>
      <span className="session-step-chevron" aria-hidden="true">⌄</span>
    </button>
  );
}

export default function SessionPage({ s, up, topic, timer, setTimer, rem, mmss, myProgress, allMembers, explain, explainMode, explainLoading, retryExplain, explainStuck, completeSession, completingSession, stuckBusy, difficulty, question, picked, answer, nextQuestion, retryPractice, answered, correctCount, sessionActive, summary, startSession, questionMode, analyseReflection, aiBusy, diagnosticSaved, focus }) {
  const finished = allMembers.filter(m => m.progress >= 100).length;
  const plannedSeconds = s.plan ? s.plan.minutes * 60 : 0;
  const plannedMmss = `${String(Math.floor(plannedSeconds / 60)).padStart(2, '0')}:${String(plannedSeconds % 60).padStart(2, '0')}`;
  const phase = !sessionActive ? 0 : (s.fuzzy || s.reflection) ? 3 : answered.length ? 2 : 1;
  const latest = summary?.latest;
  // Desktop experiment: start as three side by side divs. Clicking one,
  // or one growing much longer than the others, expands it across the
  // top and slides the other two below it side by side. Clicking the
  // expanded step returns to three columns. Mobile keeps one open.
  const [expandedStep, setExpandedStep] = useState(null);
  const [mobileStep, setMobileStep] = useState(() => phase || 1);
  const autoSuppressedRef = useRef(0);
  const rectsRef = useRef(null);
  const captureRects = () => {
    rectsRef.current = [1,2,3].map(step => {
      const el = document.getElementById(`session-step-${step}`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
  };
  const chooseStep = (step) => {
    captureRects();
    setMobileStep(step);
    setExpandedStep(current => {
      if (current === step) { autoSuppressedRef.current = Date.now(); return null; }
      return step;
    });
  };
  const openAndScroll = (step) => {
    chooseStep(step);
    requestAnimationFrame(() => document.getElementById(`session-step-${step}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  useLayoutEffect(() => {
    const before = rectsRef.current;
    rectsRef.current = null;
    if (!before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    [1,2,3].forEach((step, i) => {
      const el = document.getElementById(`session-step-${step}`);
      const old = before[i];
      if (!el || !old) return;
      const r = el.getBoundingClientRect();
      const dx = old.x - r.x, dy = old.y - r.y;
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2) return;
      el.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${Math.max(.72, Math.min(1.18, old.w / r.width))})`, opacity: .88 },
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      ], { duration: 560, easing: 'cubic-bezier(.22,1,.36,1)' });
    });
  }, [expandedStep]);
  useEffect(() => {
    let timer = null;
    const measure = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (window.innerWidth <= 900 || expandedStep) return;
        if (Date.now() - autoSuppressedRef.current < 4000) { timer = setTimeout(measure, 4100); return; }
        const heights = [1,2,3].map(step => document.getElementById(`session-step-${step}`)?.getBoundingClientRect().height || 0);
        const tallest = Math.max(...heights);
        const others = heights.filter(h => h !== tallest);
        const second = Math.max(...others, 1);
        if (tallest > 640 && tallest > second * 1.38) {
          captureRects();
          setExpandedStep(heights.indexOf(tallest) + 1);
        }
      }, 350);
    };
    measure();
    const observer = new ResizeObserver(measure);
    [1,2,3].forEach(step => { const el = document.getElementById(`session-step-${step}`); if (el) observer.observe(el); });
    window.addEventListener('resize', measure);
    return () => { clearTimeout(timer); observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [expandedStep, explain, s.stuckAnswer, question, answered.length, s.reflectionAnalysis]);
  const openStep = expandedStep || mobileStep;
  const stepStatus = {
    1: answered.length ? 'Read and practised' : sessionActive ? 'Reading now' : 'Start here',
    2: answered.length ? `${answered.length} answered · ${correctCount} correct` : question ? 'Question ready' : 'After reading',
    3: (s.fuzzy || s.reflection) ? 'Trail saved' : 'Before you finish',
  };
  const stepDone = { 1: answered.length > 0, 2: answered.length > 0, 3: Boolean(s.fuzzy || s.reflection) };
  return (
    <div className="section-page session-page">
      <header className="page-hero session-hero">
        <div className="page-breadcrumb"><span>StudyPulse</span><i>/</i><b>Session</b><em>{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</em></div>
        <div className="session-hero-grid">
          <div className="session-hero-copy">
            <div className="page-eyebrow">Focus room</div>
            <h1>Session</h1>
            <p className="page-purpose">Read your own material. Ask when stuck. Then practise, reflect, finish.</p>
            <ol className="session-steps" aria-label="Session steps">
              {[['Read',1],['Practice',2],['Reflect',3]].map(([label, step]) => (
                <li key={step} className={expandedStep===step?'on':stepDone[step]?'done':''}>
                  <button type="button" onClick={() => openAndScroll(step)} aria-expanded={expandedStep===step}><b>{stepDone[step] ? '✓' : step}</b><span>{label}</span></button>
                </li>
              ))}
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
        <div className="session-sticky-bar" aria-label="Session timer and step">
          <span className="session-sticky-time">{timer ? mmss : plannedMmss}</span>
          <span>{timer?.pausedLeft != null ? 'Paused' : sessionActive ? 'In session' : 'Timer ready'} · {expandedStep ? `Step ${expandedStep} expanded` : 'Three steps'}</span>
          <span className="session-sticky-progress"><i style={{ width: `${myProgress}%` }} /></span>
        </div>
        <div className={`session-layout session-accordion session-expanding${expandedStep ? ` has-expanded expanded-${expandedStep}` : ' is-three'}`}>
          <article id="session-step-1" className={`card session-step-card explain-card${expandedStep===1?' is-open is-expanded':expandedStep?' is-secondary':' is-column'}${mobileStep===1?' mobile-open':' mobile-closed'}`}>
            <StepHeader step={1} kicker={`Read · ${s.style}`} title="Read your material now" expanded={expandedStep===1} done={stepDone[1]} status={stepStatus[1]} onChoose={chooseStep} />
            <div id="session-step-body-1" className="session-step-body" data-mobile-hidden={mobileStep!==1}><div className="session-step-body-inner">
            <div className="session-read-grid"><div>
            <p className="session-read-note">Open your book, notes or PDF and read for this session. StudyPulse does not replace your material. It helps when you get stuck, then checks you with practice.</p>
            <div className="stuck-box">
              <label htmlFor="session-stuck">Stuck? Type or paste the exact part</label>
              <textarea
                id="session-stuck"
                rows="4"
                maxLength="1200"
                placeholder="Paste the line, formula or question you do not understand…"
                value={s.stuckInput || ''}
                onChange={e => up({ stuckInput: e.target.value, stuckMsg: '' })}
              />
              <p className="muted small">Explain this answers only from your saved material, with your weak parts as context. It will say so if your material does not cover it.</p>
              {!s.aiConsent && <p className="stuck-state" role="status">AI consent is off. Turn it on in Diagnostic to use Explain this. Your stuck part stays saved here.</p>}
              {s.aiConsent && !(s.materialText || '').trim() && <p className="stuck-state" role="status">No saved material yet. Add your material in Diagnostic first, then come back here.</p>}
              <button type="button" className="btn lime stuck-button" disabled={stuckBusy || !(s.stuckInput || '').trim()} onClick={explainStuck}>
                {stuckBusy ? 'Explaining from your material…' : 'Explain this'}
              </button>
              {s.stuckMsg && <p className="stuck-msg" role="status">{s.stuckMsg}</p>}
              {s.stuckAnswer?.text && (
                <div className="ai-result stuck-answer" role="status">
                  <span className="pill lime">{s.stuckAnswer.mode}</span>
                  {s.stuckAnswer.forText && <p className="stuck-for">For: {s.stuckAnswer.forText}</p>}
                  <p>{s.stuckAnswer.text}</p>
                  {s.stuckAnswer.trap && <p>Watch out: {s.stuckAnswer.trap}</p>}
                </div>
              )}
            </div>
            </div>
            <div className="weak-starter">
              <div className="kicker">Weak parts starter</div>
              <p className="session-explain">{explain || (explainLoading ? 'Loading your weak parts starter…' : diagnosticSaved
                ? (s.aiConsent ? 'Your weak parts starter is being made from your saved material.' : 'Diagnostic saved. Turn on AI consent in Diagnostic to make a starter from your material.')
                : 'No starter yet. Save your diagnostic with material and AI consent first.')}</p>
              {explainMode && <span className="pill">{explainMode}</span>}
              {!explain && explainMode && !explainLoading && (
                <button type="button" className="btn ghost" onClick={retryExplain}>Try again</button>
              )}
            </div></div>
            </div></div>
          </article>

          <article id="session-step-2" className={`card session-step-card practice-card${expandedStep===2?' is-open is-expanded':expandedStep?' is-secondary':' is-column'}${mobileStep===2?' mobile-open':' mobile-closed'}`}>
            <StepHeader step={2} kicker={`Practice · difficulty ${difficulty}/3`} title="Prove it to yourself" expanded={expandedStep===2} done={stepDone[2]} status={stepStatus[2]} onChoose={chooseStep} />
            <div id="session-step-body-2" className="session-step-body" data-mobile-hidden={mobileStep!==2}><div className="session-step-body-inner"><div className="session-practice-inner">
            {question ? <>
              <p className="practice-question"><b>{question.q}</b></p>
              <div className="practice-options">{question.options.map((o, i) => (
                <button key={i} disabled={!sessionActive} className={`opt ${picked != null && i === question.answer ? 'right' : picked === i ? 'wrong' : ''}`} onClick={() => answer(i)}>{o}</button>
              ))}</div>
              {picked != null && <>
                <p role="status">{picked === question.answer ? 'Correct. ' : 'Not quite. '}{question.why}</p>
                <button className="btn" disabled={aiBusy === 'practice'} onClick={() => nextQuestion(difficulty, answered)}>{aiBusy === 'practice' ? 'Making next question…' : `Next question (difficulty ${difficulty})`}</button>
              </>}
              <p className="muted small">Answered {answered.length} · correct {correctCount}</p>
            {questionMode && <span className="pill">{aiBusy === 'practice' ? 'Making next question…' : questionMode}</span>}
            </> : aiBusy === 'practice'
              ? <p className="muted">Your first practice question is being made from your saved material.</p>
              : questionMode
                ? <><p className="muted" role="status">{questionMode}</p><button type="button" className="btn lime" onClick={retryPractice}>Try again</button></>
                : <p className="muted">{diagnosticSaved && s.aiConsent ? 'Your first practice question is being made from your saved material.' : 'No practice question yet. Questions are made only from your material.'}</p>}
            {question && !sessionActive && <p className="muted small">Question ready. Start the session to answer it.</p>}
            </div></div></div>
          </article>

          <article id="session-step-3" className={`card session-step-card reflect-card${expandedStep===3?' is-open is-expanded':expandedStep?' is-secondary':' is-column'}${mobileStep===3?' mobile-open':' mobile-closed'}`}>
            <StepHeader step={3} kicker="Reflect" title="Leave a trail" expanded={expandedStep===3} done={stepDone[3]} status={stepStatus[3]} onChoose={chooseStep} />
            <div id="session-step-body-3" className="session-step-body" data-mobile-hidden={mobileStep!==3}><div className="session-step-body-inner">
            <div className="session-reflect-grid">
              <div><label htmlFor="session-fuzzy">What still feels fuzzy?</label>
              <textarea id="session-fuzzy" rows="3" maxLength="500" placeholder="The part I still cannot explain without notes…" value={s.fuzzy} onChange={e => up({ fuzzy: e.target.value.slice(0, 500) })} />
              <p className="muted small">{(s.fuzzy || '').length}/500</p></div>
              <div><label htmlFor="session-reflection">One line you will remember</label>
              <textarea id="session-reflection" rows="3" maxLength="1000" placeholder="The rule in my own words…" value={s.reflection} onChange={e => up({ reflection: e.target.value.slice(0, 1000) })} />
              <p className="muted small">{(s.reflection || '').length}/1000</p></div>
            </div>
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
            {sessionActive && (
              <button type="button" className="btn lime" disabled={completingSession} onClick={() => completeSession()}>
                {completingSession ? 'Saving session…' : 'Finish session'}
              </button>
            )}
            </div></div>
          </article>
        </div>
      </section>
    </div>
  );
}
