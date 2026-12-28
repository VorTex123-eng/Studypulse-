'use client';
import { useEffect, useRef, useState } from 'react';
import { SegmentedControl, PillStepper, SCALE_LABELS } from '../controls.js';
// Circle page. Route file: app/circle/page.js
// Visual identity: a dark room. Members orbit the room code.
export default function CirclePage({ s, up, topic, summary, peerCount, allMembers, messages, msgText, setMsgText, circleCall, circleAction, switchCircle, endCircleSessionForEveryone, leaveCircle, deleteCircleForEveryone, actionBusy, circleData, circleSessionState, circleCountdown, createCircle, joinCode, setJoinCode, joinCircle, copied, setCopied, circleMsg, setCircleMsg, startCircleSession, sessionMode, circleFinished, circleCompletion, circleTimeUpPrompt, completingSession, stayInCircle, viewCircleProgress, leaveCircleFromSummary, circlePersonal, updateCirclePersonal, handleCircleMaterialFile, circleMaterialText, circleMaterialName, circleMaterial, sharedMaterialText, completeSession, timer, setTimer, rem, mmss, myProgress, explain, explainMode, explainLoading, retryExplain, explainStuck, stuckBusy, difficulty, question, picked, answer, nextQuestion, retryPractice, answered, correctCount, sessionActive, questionMode, analyseReflection, aiBusy }) {
  const circle = circleData?.circle || {};
  const isAdmin = Boolean(circleData?.me?.isAdmin);
  const displayName = circle.name || s.circleName || `${circle.course || s.course || 'Study'} Circle`;
  const sharedCourse = circle.course || s.course || 'Your course';
  const sharedTopic = circle.topic || topic || '';
  const inviteUrl = typeof window !== 'undefined' && s.circleCode ? `${window.location.origin}/circle.html?join=${s.circleCode}` : '';
  const inviteText = `Join my StudyPulse circle ${displayName} for ${sharedCourse} ${sharedTopic}. Room code: ${s.circleCode}. ${inviteUrl}`;
  const [settings, setSettings] = useState({ name:'', course:'', topic:'', sharedTargetMinutes:25, intensity:'steady', capacity:12, pinnedAnnouncement:'' });
  const [shareMaterial, setShareMaterial] = useState(false);
  const [updateSharedMaterial, setUpdateSharedMaterial] = useState(false);
  const shareDirtyRef = useRef(false);
  // Honest sends: success text only after the backend accepts, and a
  // failed chat keeps its text in the box.
  const sendToMember = async (m, kind) => {
    const text = kind === 'encourage' ? `${m.name}, keep going. You are close.` : `${m.name}, still with us? Start when ready.`;
    const sent = await circleCall('message', { text, kind, targetUserId: m.id });
    setCircleMsg(sent
      ? (kind === 'encourage' ? `Encouragement sent to ${m.name}.` : `Nudge sent to ${m.name}.`)
      : `${kind === 'encourage' ? 'Encouragement' : 'Nudge'} could not send just now. Try again.`);
  };
  const sendChat = async () => {
    const text = msgText.trim();
    if (!text) return;
    const sent = await circleCall('message', { text });
    if (sent) setMsgText('');
    else setCircleMsg('Message could not send just now. It is still in the box. Try again.');
  };
  const reportMember = async (m) => {
    if (!window.confirm(`Report ${m.name}? This saves a report for review. The circle admin is not notified inside StudyPulse yet, so tell them directly if it is urgent.`)) return;
    const result = await circleAction('circles:reportMember',
      { targetUserId: m.id, reason: 'Reported from circle member list' },
      'Report saved for review. The admin was not notified in the app.');
    if (!result) setCircleMsg('Report could not be saved just now. Try again when you are back online.');
  };
  const blockMember = async (m, blocked) => {
    if (!window.confirm(blocked
      ? `Block ${m.name}? You will not see their circle messages, activity or member row. You can unblock below.`
      : 'Unblock this member? Their messages and member row will show again.')) return;
    const result = await circleAction('circles:blockMember',
      { targetUserId: m.id, blocked },
      blocked ? `${m.name} blocked. Their messages are hidden for you.` : 'Member unblocked.');
    if (!result) setCircleMsg(blocked ? 'Block could not be saved just now. Try again.' : 'Unblock could not be saved just now. Try again.');
  };
  const settingsDirtyRef = useRef(false);
  const settingsServerKeyRef = useRef('');
  const editSettings = (patch) => { settingsDirtyRef.current = true; setSettings(prev => ({ ...prev, ...patch })); };
  const [now, setNow] = useState(Date.now());
  const [showAllActivity, setShowAllActivity] = useState(false);
  const [showAllCheckins, setShowAllCheckins] = useState(false);
  useEffect(()=>{
    if (!circleData?.circle) return;
    const serverKey = `${circle.code}|${circle.updatedAt || ''}|${circle.name || ''}|${circle.course || ''}|${circle.topic || ''}|${circle.sharedTargetMinutes || ''}|${circle.intensity || ''}|${circle.capacity || ''}|${circle.pinnedAnnouncement || ''}`;
    if (settingsServerKeyRef.current === serverKey) return;
    settingsServerKeyRef.current = serverKey;
    if (!shareDirtyRef.current) setShareMaterial(Boolean(circle.sharedMaterialText));
    if (settingsDirtyRef.current) return;
    setSettings({name:circle.name||'',course:circle.course||s.course||'',topic:circle.topic||topic||'',sharedTargetMinutes:circle.sharedTargetMinutes||25,intensity:circle.intensity||'steady',capacity:circle.capacity||12,pinnedAnnouncement:circle.pinnedAnnouncement||''});
  },[circleData?.circle?.code,circleData?.circle?.updatedAt,circleData?.circle?.name,circleData?.circle?.course,circleData?.circle?.topic,circleData?.circle?.sharedTargetMinutes,circleData?.circle?.intensity,circleData?.circle?.capacity,circleData?.circle?.pinnedAnnouncement]);
  useEffect(()=>{const iv=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(iv);},[]);
  const countdown = circleCountdown || 0;
  const confirmAction = (label, fn) => { if (window.confirm(label)) fn(); };
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const recentActivity = [...(circleData?.activity || [])].filter(a => (a.at || 0) >= weekAgo).sort((a,b)=>(b.at||0)-(a.at||0));
  const archivedActivityCount = (circleData?.activity || []).length - recentActivity.length;
  const visibleActivity = showAllActivity ? recentActivity : recentActivity.slice(0, 3);
  const recentMessages = [...messages].filter(m => (m.at || 0) >= weekAgo).sort((a,b)=>(b.at||0)-(a.at||0));
  const archivedMessageCount = messages.length - recentMessages.length;
  const visibleMessages = showAllCheckins ? recentMessages : recentMessages.slice(0, 3);
  const wordCount = (text) => String(text || '').trim() ? String(text).trim().split(/\s+/).length : 0;
  const inCircleTimer = sessionActive && sessionMode === 'circle';
  const inSessionView = Boolean(s.joined && (circleSessionState === 'active' || circleCompletion));
  const focusingMembers = allMembers.filter(m => ['focusing', 'studying'].includes(m.status));
  const sessionHeadingRef = useRef(null);
  const setupHeadingRef = useRef(null);
  const previousSessionStateRef = useRef(circleSessionState);
  useEffect(() => {
    const previous = previousSessionStateRef.current;
    previousSessionStateRef.current = circleSessionState;
    if (previous === circleSessionState) return;
    const target = circleSessionState === 'active' ? sessionHeadingRef.current : setupHeadingRef.current;
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    target.focus({ preventScroll: true });
  }, [circleSessionState]);
  const plannedMmss = `${String(Math.floor((circlePersonal.minutes || 25)) ).padStart(2, '0')}:00`;
  return (
    <div className="section-page circle-page" data-circle-view={inSessionView ? 'session' : 'setup'}>
      <header className={`page-hero circle-hero ${inSessionView ? 'circle-hero-session' : ''}`}>
        <div className="page-breadcrumb"><span>StudyPulse</span><i>/</i><b>Circle</b><em>{sharedCourse}{sharedTopic ? ` · ${sharedTopic}` : ''}</em></div>
        <div className="circle-hero-grid">
          <div>
            <div className="page-eyebrow light">Your people</div>
            <h1>Circle</h1>{s.joined && <p className="circle-display-name">{displayName}</p>}
            <p className="room-identity">{sharedCourse}{sharedTopic ? ` · ${sharedTopic}` : ''}</p><p className="muted small">Admin sets the shared course, topic and target. Your time, energy, intensity and material choice stay personal.</p><p className="page-purpose">Set up here. Start together here. Read, ask, practise and finish without leaving Circle.</p><p className="shared-target"><span>Shared target</span><b>{circle.sharedTargetMinutes ? `${circle.sharedTargetMinutes} min · ${circle.intensity || s.plan?.intensity || 'steady'}` : (topic || 'Choose a topic')}</b>{s.circleCode && <small>Code {s.circleCode} · {allMembers.length} member{allMembers.length===1?'':'s'}</small>}</p>
            <div className="circle-hero-stats" aria-label="Circle status">
              <div><b>{allMembers.length}</b><span>in the room</span></div>
              <div><b>{peerCount}</b><span>classmates</span></div>
              <div><b>{circle.streak || 0}</b><span>day streak</span></div>
            </div>
          </div>
          <div className="circle-room" aria-label="Circle room">
            <span className="circle-room-ring" aria-hidden="true" />
            <span className="circle-room-ring ring-two" aria-hidden="true" />
            <div className="circle-room-core">
              <span>{s.joined && s.circleCode ? 'Room code' : 'No room yet'}</span>
              <b>{s.joined && s.circleCode ? s.circleCode : '······'}</b>
              <small>{s.joined ? (peerCount ? `${peerCount} peer${peerCount === 1 ? '' : 's'} here` : 'Waiting for peers') : 'Create or join below'}</small>
            </div>
            {(allMembers.length ? allMembers.slice(0, 5) : [{ id: 'empty', name: 'You?', progress: 0 }]).map((m, i, arr) => {
              const a = (i / Math.max(1, arr.length)) * Math.PI * 2 - Math.PI / 2;
              return (
                <div key={m.id} className="circle-orbit-person" style={{ left: `${50 + 39 * Math.cos(a)}%`, top: `${50 + 39 * Math.sin(a)}%` }}>
                  <span>{m.name[0]}</span><b>{m.name.replace(' (you)', '')}</b><small>{m.status || 'ready'} · {m.progress}%</small>
                </div>
              );
            })}
          </div>
        </div>
      </header>

      <section className="page-section circle-content">
        {(s.circles || []).length > 1 && (
          <nav className="card circle-switcher" aria-label="Your circles">
            <div className="kicker">Your circles</div>
            <div className="circle-switcher-row">
              {s.circles.map(entry => (
                <button key={entry.code} type="button"
                  className={`btn ${entry.code === s.circleCode && s.joined ? 'lime' : 'ghost'}`}
                  aria-current={entry.code === s.circleCode && s.joined ? 'true' : undefined}
                  disabled={entry.code === s.circleCode && s.joined}
                  onClick={() => switchCircle(entry.code)}>
                  {entry.name || entry.course || 'Circle'} · {entry.code}{entry.isAdmin ? ' · admin' : ''}
                </button>
              ))}
            </div>
          </nav>
        )}
        {circleMsg && inSessionView && <p className="circle-msg circle-session-msg" role="status">{circleMsg}</p>}
        {circle.pinnedAnnouncement && <div className="card pinned-announcement"><span>Pinned by admin</span><b>{circle.pinnedAnnouncement}</b></div>}
        {circleSessionState === 'countdown' && <div className="card start-together"><b>Circle Session starts here in {countdown}s</b><span>At zero this page transitions into Circle Session with your own setup.</span>{isAdmin && <button className="btn ghost" onClick={() => circleAction('circles:cancelStartTogether', {}, 'Countdown cancelled. Your circle was notified.')}>Cancel countdown</button>}</div>}
        {false && circleSessionState === 'active' && <div className="card start-together"><b>Circle Session is active</b><span>Finished members stay here and can encourage people still focusing.</span>{!inCircleTimer && !circleFinished && <button className="btn lime" onClick={() => startCircleSession()}>Join circle session</button>}{isAdmin && <button className="btn ghost danger" onClick={() => endCircleSessionForEveryone()}>End circle session</button>}</div>}
        {s.joined && !inSessionView && (
          <section id="circle-personal-setup" className="card circle-personal-setup" aria-label="Your circle session setup">
            <div className="circle-setup-head">
              <div>
                <div className="kicker">Your setup</div>
                <h2 ref={setupHeadingRef} tabIndex="-1">Before the admin starts</h2>
                <p className="muted">Shared: {sharedCourse}{sharedTopic ? ` · ${sharedTopic}` : ''}{circle.sharedTargetMinutes ? ` · target ${circle.sharedTargetMinutes} min` : ''}. Personal choices below are yours only and save in realtime. Admin material arrives automatically inside StudyPulse after the admin ticks sharing and saves. Nobody sends it through WhatsApp.</p>
              </div>
              <span className="pill lime">{circlePersonal.minutes} min · {circlePersonal.intensity}</span>
            </div>
            <div className="circle-personal-grid">
              <div>
                <PillStepper label="Your time" value={circlePersonal.minutes} unit=" min" min={5} max={90} step={5} presets={[10, 15, 25, 40, 60]} onChange={v => updateCirclePersonal({ minutes: v })} />
                <SegmentedControl label="Your energy" value={circlePersonal.energy} labels={SCALE_LABELS.energy} onChange={v => updateCirclePersonal({ energy: v })} />
                <div className="control-block">
                  <div className="control-head"><span>Your intensity</span><b>{circlePersonal.intensity}</b></div>
                  <div className="circle-choice-row" role="group" aria-label="Your intensity">
                    {['gentle', 'steady', 'deep'].map(level => (
                      <button key={level} type="button" className={circlePersonal.intensity === level ? 'selected' : ''} aria-pressed={circlePersonal.intensity === level} onClick={() => updateCirclePersonal({ intensity: level })}>{level}</button>
                    ))}
                  </div>
                </div>
              </div>
              <div>
                <div className="control-head"><span>Material for this circle session</span><b>{circleMaterialName}</b></div>
                <div className="circle-material-choices" role="radiogroup" aria-label="Material choice">
                  <button type="button" role="radio" aria-checked={circlePersonal.materialChoice === 'mine'} className={circlePersonal.materialChoice === 'mine' ? 'selected' : ''} onClick={() => updateCirclePersonal({ materialChoice: 'mine' })}>
                    <b>Use my material</b><span>{wordCount(s.materialText) ? `${wordCount(s.materialText)} words from Diagnostic` : 'No material saved in Diagnostic yet'}</span>
                  </button>
                  <button type="button" role="radio" aria-checked={circlePersonal.materialChoice === 'admin'} className={circlePersonal.materialChoice === 'admin' ? 'selected' : ''} onClick={() => updateCirclePersonal({ materialChoice: 'admin' })}>
                    <b>Use admin material</b><span>{circleMaterial.adminLabel}</span>
                  </button>
                  <button type="button" role="radio" aria-checked={circlePersonal.materialChoice === 'change'} className={circlePersonal.materialChoice === 'change' ? 'selected' : ''} onClick={() => updateCirclePersonal({ materialChoice: 'change' })}>
                    <b>Change material</b><span>{wordCount(circlePersonal.materialText) ? `${circlePersonal.materialName || 'Changed material'} · ${wordCount(circlePersonal.materialText)} words on this device` : 'Paste or upload different material for this sitting'}</span>
                  </button>
                </div>
                {circleMaterial.message && <p className="circle-material-status" role="status">{circleMaterial.message}</p>}
                {circlePersonal.materialChoice === 'change' && (
                  <div className="circle-change-material">
                    <label htmlFor="circle-change-material">Changed material</label>
                    <textarea id="circle-change-material" rows="5" maxLength="60000" placeholder="Paste notes or past questions for this circle session." value={circlePersonal.materialText || ''} onChange={e => up({ circlePersonal: { ...circlePersonal, materialChoice: 'change', materialText: e.target.value.slice(0, 60000), materialName: '', materialSource: 'paste' } })} />
                    <label className="file-btn">Upload PDF / DOCX / TXT
                      <input type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" hidden onChange={e => { handleCircleMaterialFile(e.target.files?.[0]); e.target.value = ''; }} />
                    </label>
                    <p className="muted small">{String(circlePersonal.materialText || '').length.toLocaleString()}/60,000 characters. Changed material stays on this device. It is not shared with the circle.</p>
                  </div>
                )}
                <label className="ai-consent circle-ai-consent">
                  <input type="checkbox" checked={Boolean(s.aiConsent)} onChange={e => up({ aiConsent: e.target.checked })} />
                  <span><b>Use AI with the chosen material.</b> An excerpt goes to Gemini through our server for Stuck help and practice. Admin material is visible to circle members because the admin explicitly shared it. Your own and changed material stay on this device unless this AI consent is on.</span>
                </label>
              </div>
            </div>
          </section>
        )}

        {s.joined && inSessionView && (
          <section id="circle-session-workspace" className="circle-session-workspace" aria-label="Circle Session">
            <div className="circle-session-head">
              <div>
                <div className="kicker light-kicker">Circle Session · inside Circle</div>
                <h2 ref={sessionHeadingRef} tabIndex="-1">{circleFinished ? 'You finished. Stay with your people.' : inCircleTimer ? 'Read together. Finish together.' : 'Join when ready.'}</h2>
                <p>{sharedCourse}{sharedTopic ? ` · ${sharedTopic}` : ''} · {circleMaterialName} · your {circlePersonal.minutes} min, {circlePersonal.intensity} setup</p>
              </div>
              <div className="circle-session-timer" aria-label={inCircleTimer ? `Time left ${mmss}` : `Planned ${plannedMmss}`}>
                <b>{inCircleTimer ? mmss : circleFinished ? 'Done' : plannedMmss}</b>
                <span>{circleTimeUpPrompt ? 'time up' : timer?.pausedLeft != null && timer.pausedLeft > 0 ? 'Paused' : inCircleTimer ? 'time left' : circleFinished ? 'finished' : 'your time'}</span>
                <i><em style={{ width: `${circleFinished ? 100 : myProgress}%` }} /></i>
              </div>
            </div>
            <div className="circle-session-actions">
              {!inCircleTimer && !circleFinished && <button className="btn lime" onClick={() => startCircleSession()}>Start my circle session</button>}
              {inCircleTimer && timer?.pausedLeft == null && <button className="btn circle-dark-btn" onClick={() => setTimer({ ...timer, pausedLeft: rem })}>Pause</button>}
              {inCircleTimer && timer?.pausedLeft != null && timer.pausedLeft > 0 && <button className="btn lime" onClick={() => setTimer({ ...timer, endsAt: Date.now() + timer.pausedLeft * 1000, pausedLeft: null })}>Resume</button>}
              {inCircleTimer && !circleTimeUpPrompt && <button className="btn circle-finish-btn" disabled={completingSession} onClick={() => completeSession()}>{completingSession ? 'Saving session…' : circleTimeUpPrompt ? 'Finish now' : 'Finish circle session'}</button>}
              {isAdmin && <button className="btn circle-dark-btn danger" disabled={actionBusy === 'end-circle'} onClick={() => endCircleSessionForEveryone()}>{actionBusy === 'end-circle' ? 'Ending…' : 'End for everyone'}</button>}
              <button className="btn circle-dark-btn danger" onClick={() => leaveCircle()}>Leave circle</button>
            </div>

            {circleTimeUpPrompt && (
              <div id="circle-time-up" className="circle-time-up" role="alert">
                <div>
                  <span className="kicker">Time is up</span>
                  <h3>Reflect, then finish. Or finish now.</h3>
                  <p>Your timer stopped at 00:00. This session is not saved to Progress yet, and your circle has not been notified yet.</p>
                </div>
                <div className="circle-completion-actions">
                  <button type="button" className="btn lime" onClick={() => { document.getElementById('circle-fuzzy')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => document.getElementById('circle-fuzzy')?.focus(), 350); }}>Reflect now</button>
                  <button type="button" className="btn circle-finish-btn" disabled={completingSession} onClick={() => completeSession({ fromTimerZero: true })}>{completingSession ? 'Saving session…' : 'Finish now'}</button>
                </div>
              </div>
            )}
            {circleCompletion && (
              <div id="circle-completion-summary" className="circle-completion-summary" role="status" aria-label="Circle session completion summary">
                <div className="circle-completion-main">
                  <span className="kicker">Session saved to Progress</span>
                  <h3>{circleCompletion.allFinished ? 'Everyone finished.' : 'You finished. Your circle was notified.'}</h3>
                  <p>{circleCompletion.course}{circleCompletion.topic ? ` · ${circleCompletion.topic}` : ''}. {focusingMembers.length ? `${focusingMembers.length} ${focusingMembers.length === 1 ? 'person is' : 'people are'} still focusing. You can stay, encourage or message them.` : 'Nobody is focusing right now. Stay with the circle, view progress, or leave when ready.'}</p>
                  <p className="circle-completion-sync">{circleCompletion.backendSaved ? 'Progress and circle status synced.' : 'Saved on this device. Circle sync is pending until the updated backend is available.'}</p>
                  {(circleCompletion.fuzzy || circleCompletion.reflection) && <p className="circle-completion-note">{circleCompletion.reflection || `Still fuzzy: ${circleCompletion.fuzzy}`}</p>}
                </div>
                <div className="circle-completion-stats" aria-label="Completion stats">
                  <div><b>{circleCompletion.minutes}m</b><span>read</span></div>
                  <div><b>{circleCompletion.correct}/{circleCompletion.answered}</b><span>practice</span></div>
                  <div><b>{circleCompletion.score != null ? `${circleCompletion.score}%` : 'Done'}</b><span>score</span></div>
                </div>
                <div className="circle-completion-actions">
                  <button type="button" className="btn lime" onClick={viewCircleProgress}>View progress</button>
                  <button type="button" className="btn circle-dark-btn" onClick={stayInCircle}>Stay in circle</button>
                  <button type="button" className="btn circle-dark-btn danger" onClick={leaveCircleFromSummary}>Leave circle</button>
                </div>
              </div>
            )}

            <div className="circle-session-grid">
              <article className="card circle-study-card">
                <div className="kicker">1 · Read</div>
                <h3>Read the chosen material</h3>
                <p className="muted small">Open your book, notes or PDF. This room keeps your people, timer and help together. It does not replace the material.</p>
                <div className="stuck-box">
                  <label htmlFor="circle-stuck">Stuck? Type or paste the exact part</label>
                  <textarea id="circle-stuck" rows="4" maxLength="1200" placeholder="Paste the line, formula or question you do not understand." value={s.stuckInput || ''} onChange={e => up({ stuckInput: e.target.value, stuckMsg: '' })} />
                  <p className="muted small">Explain this answers only from {circleMaterialName}. It will say so if that material does not cover it.</p>
                  {circleMaterial.message && <p className="stuck-state" role="status">{circleMaterial.message}</p>}
                  <button type="button" className="btn lime stuck-button" disabled={stuckBusy || !circleMaterial.ready || !(s.stuckInput || '').trim()} onClick={explainStuck}>{stuckBusy ? 'Explaining from chosen material…' : 'Explain this'}</button>
                  {s.stuckMsg && <p className="stuck-msg" role="status">{s.stuckMsg}</p>}
                  {s.stuckAnswer?.text && <div className="ai-result stuck-answer" role="status"><span className="pill lime">{s.stuckAnswer.mode}</span>{s.stuckAnswer.forText && <p className="stuck-for">For: {s.stuckAnswer.forText}</p>}<p>{s.stuckAnswer.text}</p>{s.stuckAnswer.trap && <p>Watch out: {s.stuckAnswer.trap}</p>}</div>}
                </div>
                <div className="weak-starter">
                  <div className="kicker">Weak parts starter</div>
                  <p className="session-explain">{explain || (explainLoading ? 'Loading your weak parts starter…' : circleMaterial.ready ? 'Your starter is being made from the chosen material.' : circleMaterial.message)}</p>
                  {explainMode && <span className="pill">{explainMode}</span>}
                  {!explain && explainMode && !explainLoading && <button type="button" className="btn ghost" onClick={retryExplain}>Try again</button>}
                </div>
              </article>

              <article className="card circle-study-card">
                <div className="kicker">2 · Practice · difficulty {difficulty}/3</div>
                <h3>Prove it to yourself</h3>
                {question ? <>
                  <p className="practice-question"><b>{question.q}</b></p>
                  <div className="practice-options">{question.options.map((o, i) => (
                    <button key={i} disabled={!inCircleTimer} className={`opt ${picked != null && i === question.answer ? 'right' : picked === i ? 'wrong' : ''}`} onClick={() => answer(i)}>{o}</button>
                  ))}</div>
                  {picked != null && <><p role="status">{picked === question.answer ? 'Correct. ' : 'Not quite. '}{question.why}</p><button className="btn" disabled={aiBusy === 'practice'} onClick={() => nextQuestion(difficulty, answered)}>{aiBusy === 'practice' ? 'Making next question…' : 'Next question'}</button></>}
                  <p className="muted small">Answered {answered.length} · correct {correctCount}</p>
                  {questionMode && <span className="pill">{aiBusy === 'practice' ? 'Making next question…' : questionMode}</span>}
                </> : aiBusy === 'practice'
                  ? <p className="muted">Your first practice question is being made from the chosen material.</p>
                  : questionMode
                    ? <><p className="muted" role="status">{questionMode}</p><button type="button" className="btn lime" onClick={retryPractice}>Try again</button></>
                    : <p className="muted">{circleMaterial.ready ? 'Your first practice question is being made from the chosen material.' : circleMaterial.message}</p>}
                {question && !inCircleTimer && !circleFinished && <p className="muted small">Question ready. Start your circle session to answer it.</p>}
              </article>

              <article className="card circle-study-card">
                <div className="kicker">3 · Reflect</div>
                <h3>Leave a trail</h3>
                <label htmlFor="circle-fuzzy">What still feels fuzzy?</label>
                <textarea id="circle-fuzzy" rows="3" maxLength="500" placeholder="The part I still cannot explain without notes." value={s.fuzzy} onChange={e => up({ fuzzy: e.target.value.slice(0, 500) })} />
                <p className="muted small">{(s.fuzzy || '').length}/500</p>
                <label htmlFor="circle-reflection">One line you will remember</label>
                <textarea id="circle-reflection" rows="3" maxLength="1000" placeholder="The rule in my own words." value={s.reflection} onChange={e => up({ reflection: e.target.value.slice(0, 1000) })} />
                <p className="muted small">{(s.reflection || '').length}/1000</p>
                <button type="button" className="btn ghost" disabled={aiBusy === 'reflection' || (!s.reflection.trim() && !s.fuzzy.trim())} onClick={analyseReflection}>{aiBusy === 'reflection' ? 'Reading your reflection…' : 'Analyse my reflection'}</button>
                {s.reflectionAnalysis && <div className="ai-result" role="status"><span className="pill lime">{s.reflectionAnalysis.mode}</span><p>{s.reflectionAnalysis.analysis}</p>{s.reflectionAnalysis.nextFocus && <p>Next focus: <b>{s.reflectionAnalysis.nextFocus}</b></p>}</div>}
                <p className="muted small">{circleFinished ? 'Finished members remain here until they leave or admin ends the sitting.' : 'Finish when ready. Everyone gets a Dynamic Island update.'}</p>
              </article>

              <article id="circle-live-card" className="card circle-study-card circle-live-card">
                <div className="kicker">Live circle</div>
                <h3>Presence, nudges and check-ins</h3>
                <div className="circle-live-members">
                  {allMembers.map(m => (
                    <div className="circle-live-member" key={m.id}>
                      <span className="avatar">{m.name[0]}</span>
                      <div><b>{m.name}</b><small>{m.status} · {m.progress}%{m.setup?.minutes ? ` · ${m.setup.minutes} min` : ''}{m.setup?.materialChoice ? ` · ${m.setup.materialChoice} material` : ''}</small><i><em style={{ width: `${m.progress}%` }} /></i></div>
                      {s.joined && !m.isSelf && <div className="circle-live-actions">
                        <button className="btn ghost small-btn" onClick={() => sendToMember(m, 'encourage')}>Encourage</button>
                        <button className="btn ghost small-btn" onClick={() => sendToMember(m, 'nudge')}>Nudge</button>
                        <button className="btn ghost small-btn" onClick={() => reportMember(m)}>Report</button>
                        <button className="btn ghost small-btn" onClick={() => blockMember(m, true)}>Block</button>
                      </div>}
                    </div>
                  ))}
                </div>
                <label htmlFor="circle-session-message">Message everyone</label>
                <input id="circle-session-message" placeholder="Still with us? Two minutes to the break." maxLength="500" value={msgText} onChange={e => setMsgText(e.target.value.slice(0, 500))} onKeyDown={e => { if (e.key === 'Enter' && msgText.trim()) sendChat(); }} />
                <button className="btn" disabled={!msgText.trim()} onClick={sendChat}>Send to circle</button>
                <div className="circle-live-feed">
                  {recentMessages.slice(0, 3).map(m => <div className="msg" key={m.id}><b>{m.from}</b><br />{m.text}</div>)}
                  {recentActivity.slice(0, 2).map(a => <div className="msg" key={a.id}><b>{a.from}</b> <span className="muted small">{a.kind}</span><br />{a.text}</div>)}
                </div>
              </article>
            </div>
          </section>
        )}

        {!inSessionView && <div className="circle-layout" id="circle-setup">
          <div className="card circle-invite-card">{(circleMsg || s.circleNotice) && <p className="circle-msg" role="status">{circleMsg || s.circleNotice}</p>}
            <div className="kicker">Invite</div>
            {s.joined && s.circleCode ? <>
              <h2>Bring your people in</h2>
              <p className="muted">Send the code. When they join, they appear in this room.</p>
              <div className="room-code">{s.circleCode}</div>
              <button className="btn lime" onClick={async () => {
                try { await navigator.clipboard.writeText(inviteText); setCopied(true); setCircleMsg('Invite copied.'); } catch { setCopied(false); setCircleMsg(`Copy did not work here. Room code: ${s.circleCode}`); }
              }}>{copied ? 'Invite copied' : 'Copy invite'}</button>
              {typeof navigator !== 'undefined' && navigator.share && (
                <button className="btn ghost" onClick={() => navigator.share({ title: 'StudyPulse circle', text: inviteText, url: inviteUrl }).catch(() => setCircleMsg('Share was cancelled. Copy the invite instead.'))}>Share invite</button>
              )}
              <p><span className="dot" />You are in. {peerCount === 0 ? 'Waiting for peers.' : `${peerCount} peer${peerCount === 1 ? '' : 's'} here.`}</p>
            </> : <>
              <h2>No circle yet</h2>
              <p className="muted">Create one and invite classmates, or join with their code.</p>
              <label htmlFor="circle-name">Circle name optional</label><input id="circle-name" maxLength="80" placeholder="Type a circle name" value={s.circleName||''} onChange={e=>up({circleName:e.target.value.slice(0, 80)})} />
              <label htmlFor="circle-capacity">Capacity</label><input id="circle-capacity" type="number" min="2" max="50" value={s.circleCapacity||12} onChange={e=>up({circleCapacity:Number(e.target.value)})} />
              <button className="btn lime" disabled={actionBusy === 'create-circle'} onClick={createCircle}>{actionBusy === 'create-circle' ? 'Creating…' : 'Create a circle'}</button>
              <label htmlFor="circle-room-code">Join with room code</label>
              <input id="circle-room-code" autoComplete="off" maxLength="6" placeholder="e.g. K7QX2M" value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} />
              <button className="btn" disabled={!joinCode.trim() || actionBusy === 'join-circle'} onClick={() => joinCircle()}>{actionBusy === 'join-circle' ? 'Joining…' : 'Join circle'}</button>
            </>}
            <label htmlFor="circle-checkin">Check-in message</label>
            <input id="circle-checkin" maxLength="180" placeholder="In. Phone on silent, 25 minutes." value={s.checkin} onChange={e => up({ checkin: e.target.value.slice(0, 180) })} /><p className="muted small">{String(s.checkin || '').length}/180</p>
          </div>

          <div className="card circle-members-card">
            <div className="kicker">Presence</div>
            <h2>Who is here</h2>
            {allMembers.length === 0 && <div className="empty-card"><p className="muted">Nobody here yet. Create or join a circle.</p></div>}
            {allMembers.map(m => (
              <div className="member" key={m.id}>
                <div className="avatar">{m.name[0]}</div>
                <div className="grow">
                  <b>{m.name}</b> {m.isAdmin && <span className="pill admin-pill">👑 Admin</span>}
                  <div className="small muted"><span className={`dot ${m.online ? '' : 'off'}`} />{m.status} · {m.topic}{m.lastSeenAt ? ` · last active ${new Date(m.lastSeenAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}` : ''}</div>
                  {m.checkin && <div className="small">“{m.checkin}”</div>}
                  <div className="bar limebar"><i style={{ width: `${m.progress}%` }} /></div>
                  <div className="small muted">{m.progress}% through session · {m.online ? ((m.status==='studying'||m.status==='focusing')?'Focusing now':m.progress>=100?'Finished':'Here, ready') : 'Offline'}</div>{s.joined && !m.isSelf && <div className="encourage-row">
                  <button className="btn ghost small-btn" onClick={()=>sendToMember(m,'encourage')}>Encourage</button>
                  <button className="btn ghost small-btn" onClick={()=>sendToMember(m,'nudge')}>Nudge</button>
                  {isAdmin && <><button className="btn ghost small-btn" onClick={()=>confirmAction(`Make ${m.name} admin?`,()=>circleAction('circles:transferAdmin',{targetUserId:m.id},`${m.name} is now admin.`))}>Make admin</button><button className="btn ghost small-btn" onClick={()=>confirmAction(`Remove ${m.name} from this circle?`,()=>circleAction('circles:removeMember',{targetUserId:m.id},`${m.name} removed.`))}>Remove</button></>}
                  <button className="btn ghost small-btn" onClick={()=>reportMember(m)}>Report</button>
                  <button className="btn ghost small-btn" onClick={()=>blockMember(m, true)}>Block</button>
                </div>}
                </div>
              </div>
            ))}
            {s.joined && peerCount === 0 && <p className="muted small">Share code <b>{s.circleCode}</b> to invite people.</p>}
            {(circleData?.blockedIds || []).length > 0 && (
              <div className="blocked-members">
                <p className="muted small">{circleData.blockedIds.length} blocked member{circleData.blockedIds.length === 1 ? '' : 's'} hidden for you.</p>
                {circleData.blockedIds.map(id => (
                  <button key={id} type="button" className="btn ghost small-btn"
                    onClick={() => blockMember({ id, name: 'Blocked member' }, false)}>
                    Unblock member
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="card circle-settings-card">
            <div className="kicker">Circle settings</div><h2>{displayName}</h2>
            <p className="muted small">{allMembers.length}/{circle.capacity||s.circleCapacity||12} members · {circle.streak||0} day forgiving streak · {isAdmin?'You are admin':'Admin controls are for the creator'}</p>
            {s.joined && <div className="circle-settings-actions">
              {isAdmin && circleSessionState === 'idle' && <button className="btn lime circle-action-primary" onClick={()=>circleAction('circles:startTogether',{delaySeconds:10},'Countdown started. Everyone in the circle can see it.')}>Start together in 10s</button>}
              {isAdmin && circleSessionState === 'countdown' && <button className="btn ghost circle-action-primary" onClick={()=>circleAction('circles:cancelStartTogether',{},'Countdown cancelled. Your circle was notified.')}>Cancel countdown</button>}
              {isAdmin && circleSessionState === 'active' && <button className="btn ghost danger circle-action-primary" onClick={()=>endCircleSessionForEveryone()}>End circle session</button>}
              {!isAdmin && circleSessionState === 'idle' && <p className="muted small circle-action-primary">Waiting for the admin to start together. Set your personal time, energy, intensity and material below.</p>}
              {!isAdmin && circleSessionState === 'countdown' && <p className="muted small circle-action-primary">Admin started the countdown. Circle Session opens on this page at zero.</p>}
              {!isAdmin && circleSessionState === 'active' && <p className="muted small circle-action-primary">Circle session is active. Finish, stay, encourage, or leave when ready.</p>}
              <button className="btn ghost" onClick={async()=>{if('Notification' in window){const p=await Notification.requestPermission();setCircleMsg(p==='granted'?'Browser notifications on.':'Browser notifications not granted. In-app toasts still work.');}else setCircleMsg('Browser notifications are not supported here. In-app toasts still work.');}}>Enable notifications</button>
              <button className="btn ghost" onClick={()=>circleAction('circles:setMuted',{muted:!circleData?.me?.muted},circleData?.me?.muted?'Notifications unmuted.':'Notifications muted.')}>{circleData?.me?.muted?'Unmute notifications':'Mute notifications'}</button>
              <button className="btn ghost" onClick={()=>circleAction('circles:markNotificationsRead',{},'Notifications marked read.')}>Mark notifications read</button>
            </div>}
            {(circleData?.notifications||[]).slice(0,5).map(n=><div className="msg" key={n.id}><b>{n.from}</b> {n.kind}<br/>{n.text}</div>)}
            {isAdmin && <div className="circle-admin-form">
              <label>Circle name<input maxLength="80" value={settings.name} onChange={e=>editSettings({name:e.target.value.slice(0, 80)})} /></label>
              <label>Course<input maxLength="80" value={settings.course} onChange={e=>editSettings({course:e.target.value.slice(0, 80)})} /></label>
              <label>Topic<input maxLength="100" value={settings.topic} onChange={e=>editSettings({topic:e.target.value.slice(0, 100)})} /></label>
              <label>Shared target minutes<input type="number" min="1" max="480" value={settings.sharedTargetMinutes} onChange={e=>editSettings({sharedTargetMinutes:Number(e.target.value)})} /></label>
              <label>Shared intensity<select value={settings.intensity} onChange={e=>editSettings({intensity:e.target.value})}><option value="gentle">Gentle</option><option value="steady">Steady</option><option value="deep">Deep</option></select><small>Shared guidance only. Each student keeps their own plan intensity.</small></label>
              <label>Capacity<input type="number" min="2" max="50" value={settings.capacity} onChange={e=>editSettings({capacity:Number(e.target.value)})} /></label>
              <label>Pinned announcement<textarea maxLength="300" value={settings.pinnedAnnouncement} onChange={e=>editSettings({pinnedAnnouncement:e.target.value.slice(0, 300)})} /></label>
              <label className="ai-consent circle-share-material">
                <input type="checkbox" checked={shareMaterial} onChange={e=>{shareDirtyRef.current=true;setShareMaterial(e.target.checked);}} />
                <span><b>Share my saved material with this circle.</b> Tick this one box, then press Save settings. Every member automatically receives it inside StudyPulse and can use it for Stuck help and practice. You do not send it by WhatsApp or any external app. Turning it off and saving removes the shared copy. {wordCount(s.materialText) ? `${s.materialName || 'My material'} · ${wordCount(s.materialText)} words ready.` : 'No saved material in Diagnostic yet.'}</span>
              </label>
              {shareMaterial && sharedMaterialText && s.materialText && s.materialText !== sharedMaterialText && (
                <label className="ai-consent circle-share-material">
                  <input type="checkbox" checked={updateSharedMaterial} onChange={e=>setUpdateSharedMaterial(e.target.checked)} />
                  <span><b>Replace the shared copy with my current material.</b> Your saved material changed since you shared it. Saving settings alone keeps the copy members already have. Tick this only when you want them to get the newer notes.</span>
                </label>
              )}
              <div className="circle-settings-actions circle-admin-actions"><button className="btn circle-action-primary" onClick={async()=>{
                // Material is sent only on an explicit share change:
                // first tick, untick, or the replace box above. A
                // name-only save must never reshare newer notes.
                const sendMaterial = shareDirtyRef.current || updateSharedMaterial;
                const args = { ...settings, sharedTargetMinutes: Math.max(1, Math.min(480, Math.round(Number(settings.sharedTargetMinutes) || 25))), capacity: Math.max(2, Math.min(50, Math.round(Number(settings.capacity) || 12))), intensity: ['gentle','steady','deep'].includes(settings.intensity) ? settings.intensity : 'steady', ...(sendMaterial ? { shareMaterial, sharedMaterialText: shareMaterial ? s.materialText : '', sharedMaterialName: s.materialName || 'Admin material' } : {}) };
                const result = await circleAction('circles:updateCircleSettings', args, sendMaterial && shareMaterial ? 'Circle settings and shared material saved. Members were notified if the material changed.' : 'Circle settings saved.');
                if (result) { settingsDirtyRef.current=false; shareDirtyRef.current=false; setUpdateSharedMaterial(false); settingsServerKeyRef.current=''; }
              }}>Save settings</button>
              <button className="btn ghost" onClick={()=>confirmAction('Reset invite code? Old code will stop working.',async()=>{const chars='ABCDEFGHJKMNPQRSTUVWXYZ23456789';const code=Array.from({length:6},()=>chars[Math.floor(Math.random()*chars.length)]).join('');await circleAction('circles:resetCode',{newCode:code},`Invite code reset to ${code}.`);})}>Reset invite code</button>
              <button className="btn ghost danger" onClick={()=>deleteCircleForEveryone()}>Delete circle</button></div>
            </div>}
            {s.joined && <div className="circle-leave-row"><button className="btn ghost danger" onClick={()=>leaveCircle()}>Leave circle</button></div>}
          </div>
          <div className="card circle-activity-card"><div className="kicker">Activity</div><h2>What happened</h2>
            {!recentActivity.length && <p className="muted small">No activity in the last 7 days. Joins, starts, finishes, nudges and resources will appear here.</p>}
            <div className={`circle-feed-list ${showAllActivity ? 'expanded' : ''}`}>
              {visibleActivity.map(a=><div className="msg" key={a.id}><b>{a.from}</b> <span className="muted small">{a.kind} · {new Date(a.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</span><br/>{a.text}<div className="reaction-row">{['🔥','👏','💪'].map(e=><button key={e} aria-label={`React ${e}`} className="reaction-btn" onClick={()=>circleAction('circles:react',{targetType:'activity',targetId:a.id,emoji:e})}>{e}{(a.reactions||[]).find(r=>r.emoji===e)?.count ? <span>{(a.reactions||[]).find(r=>r.emoji===e).count}</span> : null}</button>)}</div></div>)}
            </div>
            {recentActivity.length > 3 && <button className="btn ghost feed-toggle" aria-expanded={showAllActivity} onClick={()=>setShowAllActivity(v=>!v)}>{showAllActivity ? 'Show less' : `View all ${recentActivity.length}`}</button>}
            {archivedActivityCount > 0 && <p className="muted small archive-note">Older activity is archived after 7 days.</p>}
          </div>
          <div className="card circle-messages-card">
            <div className="kicker">Check-ins</div>
            <h2>Keep each other in</h2>
            {recentMessages.length === 0 && <p className="muted small">No check-ins in the last 7 days. Send the first gentle check-in.</p>}
            <div className={`circle-feed-list ${showAllCheckins ? 'expanded' : ''}`}>
              {visibleMessages.map(m => <div className="msg" key={m.id}><b>{m.from}</b> <span className="muted small">{new Date(m.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</span><br />{m.text}</div>)}
            </div>
            {recentMessages.length > 3 && <button className="btn ghost feed-toggle" aria-expanded={showAllCheckins} onClick={()=>setShowAllCheckins(v=>!v)}>{showAllCheckins ? 'Show less' : `View all ${recentMessages.length}`}</button>}
            {archivedMessageCount > 0 && <p className="muted small archive-note">Older check-ins are archived after 7 days.</p>}
            <label htmlFor="circle-message">Message / gentle nudge</label>
            <input id="circle-message" placeholder="Still with us? Two minutes to the break." maxLength="500" value={msgText} onChange={e => setMsgText(e.target.value.slice(0, 500))} onKeyDown={e => { if (e.key === 'Enter' && s.joined && msgText.trim()) sendChat(); }} />
            <button className="btn" disabled={!s.joined || !msgText.trim()}
              onClick={sendChat}>Send check-in</button>
            {!s.joined && <p className="muted small">Join a circle to message.</p>}
          </div>
        </div>}
      </section>
    </div>
  );
}
