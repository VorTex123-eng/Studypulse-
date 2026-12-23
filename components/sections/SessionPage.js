'use client';
// Session page. Route file: app/session/page.js
export default function SessionPage({ s, up, topic, timer, setTimer, rem, mmss, myProgress, allMembers, explain, explainMode, difficulty, question, picked, answer, nextQuestion, answered, correctCount, sessionActive }) {
  return (
    <>
    <div className="page-head">
      <div className="kicker">{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</div>
      <p className="page-head-note">One session. Learn, practise, reflect.</p>
    </div>
      <section>
        <div className="section-no">03. SESSION</div><h2 className="mega">Micro-session</h2>
        <p className="sub">Learn. Practise. Reflect.</p>
        <div className="grid">
          <div className="card dark">
            <div className="kicker" style={{ color: '#bdbdc4' }}>{topic || 'Your topic'} · {s.plan?.intensity || 'short'} intensity</div>
            <div className="timer-ring">
              <svg viewBox="0 0 200 200" width="100%" height="100%" aria-hidden="true">
                <circle cx="100" cy="100" r="88" fill="none" stroke="#333338" strokeWidth="12" />
                <circle cx="100" cy="100" r="88" fill="none" stroke="#d7fb6e" strokeWidth="12" strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 88} strokeDashoffset={2 * Math.PI * 88 * (1 - myProgress / 100)} />
              </svg>
              <div className="timer">{timer ? mmss : '00:00'}</div>
            </div>
            <div className="bar limebar"><i style={{ width: `${myProgress}%` }} /></div>
            <p className="small">{allMembers.length ? `Circle: ${allMembers.filter(m => m.progress >= 100).length}/${allMembers.length} finished · you ${myProgress}%` : 'Solo for now.'}</p>
            {timer && timer.pausedLeft == null && <button className="btn lime" onClick={() => setTimer({ ...timer, pausedLeft: rem })}>Pause</button>}
            {timer && timer.pausedLeft != null && <button className="btn lime" onClick={() => setTimer({ ...timer, endsAt: Date.now() + timer.pausedLeft * 1000, pausedLeft: null })}>Resume</button>}
            {s.plan?.recovery && <p className="small">After: {s.plan.recovery.minutes} min recovery. {s.plan.recovery.suggestion}</p>}
          </div>
          <div className="card">
            <h3>1 · Explain ({s.style})</h3>
            <p>{explain || 'Start a session to load your explanation.'}</p>
            {explainMode && <span className="pill">{explainMode}</span>}
            <h3 style={{ marginTop: 22 }}>2 · Practice · difficulty {difficulty}/3</h3>
            {question ? <>
              <p><b>{question.q}</b></p>
              {question.options.map((o, i) => (
                <button key={i} className={`opt ${picked != null && i === question.answer ? 'right' : picked === i ? 'wrong' : ''}`} onClick={() => answer(i)}>{o}</button>
              ))}
              {picked != null && <>
                <p>{picked === question.answer ? 'Correct. ' : 'Not quite. '}{question.why}</p>
                <button className="btn" onClick={() => nextQuestion(difficulty, answered)}>Next question (difficulty {difficulty})</button>
              </>}
              <p className="muted small">Answered {answered.length} · correct {correctCount}</p>
            </> : <p className="muted">Practice loads with the session.</p>}
          </div>
          <div className="card">
            <h3>3 · Reflect</h3>
            <label>What still feels fuzzy?</label>
            <textarea rows="3" placeholder="The part I still cannot explain without notes…" value={s.fuzzy} onChange={e => up({ fuzzy: e.target.value })} />
            <label>One line you will remember</label>
            <textarea rows="2" placeholder="The rule in my own words…" value={s.reflection} onChange={e => up({ reflection: e.target.value })} />
            <p className="muted small">We will use this in your next session.</p>
            <p className="muted small">{sessionActive ? 'Finish when you are ready.' : 'Start a session first.'}</p>
          </div>
        </div>
      </section>
    </>
  );
}
