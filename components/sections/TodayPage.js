'use client';
import { TOPICS } from '../../lib/content.js';
import { SegmentedControl, ConstraintControls, SCALE_LABELS } from '../controls.js';
import MaterialField from '../MaterialField.js';

// Today page. Route file: app/today/page.js
// Greeting, reality strip, circle pulse, adaptive plan, gaps, activity, material.
export default function TodayPage({ s, up, topic, greeting, firstName, peerCount, allMembers, pulse, summary, todaySessions, todayMinutes, scoreAfter, makePlan, gapBars, messages, matStats, materialMsg, setMaterialMsg, handleMaterialFile }) {
  return (
    <>
    <div className="dash-head">
      <div>
        <div className="kicker">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · {s.course || 'Your course'}</div>
        <h1 className="dash-greeting">{greeting}, {firstName}.</h1>
        <p className="dash-focus">
          {topic
            ? <>One focus today: <b>{topic}</b>. {peerCount === 0 ? 'Your circle is waiting for its first classmates.' : `${peerCount} classmate${peerCount === 1 ? '' : 's'} studying with you.`}</>
            : 'Set one focus topic and your circle does the rest.'}
        </p>
      </div>
      <div className="reality-strip" aria-label="Today's reality">
        <div><span>Energy</span><b>{s.energy}/5</b></div>
        <div><span>Sleep</span><b>{s.sleep}h</b></div>
        <div><span>Stress</span><b>{s.stress}/5</b></div>
        <div><span>Time</span><b>{s.timeAvailable}m</b></div>
      </div>
    </div>

    <div className="dash-grid">
      <div className="card dark pulse-card">
        <div className="pulse-card-head">
          <div>
            <div className="kicker" style={{ color: '#a7a7ae' }}>Circle pulse</div>
            <div className="pulse-headline">{allMembers.length ? `${pulse}%` : '0 members'}</div>
            <p className="small" style={{ color: '#c9c9cf' }}>
              {allMembers.length === 0 ? 'Nobody here yet. Share your room code and start together.'
                : peerCount === 0 ? 'Just you so far. Share your code.'
                : `${allMembers.filter(m => m.progress >= 100).length}/${allMembers.length} finished · average progress`}
            </p>
            {s.circleCode && <span className="pill lime">Code {s.circleCode}</span>}
          </div>
          <div className="pulse-stage pulse-stage-sm" role="img" aria-label={`Circle pulse: ${allMembers.length} members, average progress ${pulse} percent`}>
            <div className="pulse-ring" />
            <div className="pulse-core"><b>{allMembers.length ? `${pulse}%` : '0'}</b><span>{allMembers.length ? 'pulse' : 'members yet'}</span></div>
            {allMembers.slice(0, 5).map((m, i, arr) => {
              const a = (i / Math.max(1, arr.length)) * Math.PI * 2 - Math.PI / 2;
              return <div key={m.id} className={`orbit-node ${m.demo ? 'demo' : ''}`} style={{ left: `${50 + 38 * Math.cos(a)}%`, top: `${50 + 38 * Math.sin(a)}%` }}>
                <span className="live" />{m.name.replace(' (you)', '')}<small>{m.progress}%</small>
              </div>;
            })}
            {allMembers.length === 0 && <div className="orbit-node empty-node" style={{ left: '50%', top: '12%' }}>Empty<small>invite peers</small></div>}
          </div>
        </div>
        <svg className="ecg" viewBox="0 0 600 54" aria-hidden="true"><path d="M0 27h90l14-20 20 38 16-18h110l14-20 20 38 16-18h110l14-20 20 38 16-18h140" /></svg>
      </div>

      <div className="dash-side">
        {s.plan ? (
          <div className="card plan-card">
            <div className="kicker">Adaptive plan · {s.course || 'today'}</div>
            <div className="plan-minutes">{s.plan.minutes}<span>min</span> · {s.plan.intensity}</div>
            <p className="small muted">{topic} · {s.plan.gapFocus} focus{s.plan.recovery ? ` · then ${s.plan.recovery.minutes} min recovery` : ''}</p>
            <ul className="why">{s.plan.why.slice(0, 3).map((w, i) => <li key={i}>{w}</li>)}</ul>
            {s.plan.burnoutRisk !== 'steady' && <p><span className="pill lime">Burnout watch: {s.plan.burnoutRisk}</span></p>}
          </div>
        ) : (
          <div className="card empty-card plan-card">
            <div className="kicker">Adaptive plan</div>
            <h3>No plan yet</h3>
            <p className="muted">Build a session that fits today.</p>
          </div>
        )}
        <div className="card summary-card">
          <div className="kicker">Daily summary</div>
          {summary.sessions === 0 ? (
            <p className="muted" style={{ margin: '10px 0 0' }}>No finished sessions yet.</p>
          ) : (
            <div className="summary-stats">
              <div><b>{todaySessions.length}</b><span>sessions today</span></div>
              <div><b>{todayMinutes}m</b><span>studied today</span></div>
              <div><b>{summary.streak}</b><span>day streak</span></div>
              <div><b>{scoreAfter != null ? `${scoreAfter}%` : 'Not yet'}</b><span>latest practice</span></div>
            </div>
          )}
        </div>
      </div>
    </div>
      <section>
        <div className="section-no">01. TODAY</div><h2 className="mega">Reality, gaps, circle</h2>
        <p className="sub">Update how today feels. We will adjust the plan.</p>
        <div className="grid">
          <div className="card">
            <label>Course</label>
            <input value={s.course} onChange={e => up({ course: e.target.value })} />
            <label>Topic focus</label>
            <select value={s.topic} onChange={e => up({ topic: e.target.value })}>
              <option value="">Choose a topic…</option>
              {TOPICS.map(t => <option key={t}>{t}</option>)}
            </select>
            <label>Or your own topic</label>
            <input value={s.customTopic} onChange={e => up({ customTopic: e.target.value })} />
            <label>Explanation style</label>
            <select value={s.style} onChange={e => up({ style: e.target.value })}>
              <option value="worked-example">Worked example</option>
              <option value="analogy">Analogy first</option>
              <option value="step-by-step">Step by step</option>
              <option value="visual">Visual picture</option>
            </select>
            <SegmentedControl label="Confidence" value={s.confidence} labels={SCALE_LABELS.confidence} onChange={v => up({ confidence: v })} />
          </div>
          <div className="card">
            <h3>How today feels</h3>
            <ConstraintControls s={s} up={up} />
            <button className="btn lime" onClick={makePlan}>Rebuild my plan</button>
          </div>
          {s.plan ? (
            <div className="card dark">
              <div className="kicker" style={{ color: '#bdbdc4' }}>Plan · {s.course}</div>
              <div className="big">{s.plan.minutes} min · {s.plan.intensity}</div>
              <p>{topic} · {s.plan.gapFocus} focus{s.plan.recovery ? ` · then ${s.plan.recovery.minutes} min recovery` : ''}</p>
              <ul className="why">{s.plan.why.map((w, i) => <li key={i}>{w}</li>)}</ul>
              {s.plan.burnoutRisk !== 'steady' && <p><span className="pill lime">Burnout watch: {s.plan.burnoutRisk}</span></p>}
            </div>
          ) : (
            <div className="card empty-card"><h3>No plan yet</h3><p className="muted">Set your constraints and build a realistic plan.</p></div>
          )}
          <div className="card gap-card">
            <h3>Where the gap is</h3>
            <p className="muted small">Bigger bar, bigger gap.</p>
            {gapBars.map(g => (
              <div className="gap-row" key={g.label}>
                <div className="gap-head"><b>{g.label}</b><span>{g.value != null ? `${g.value}%` : 'not measured'}</span></div>
                <div className="bar gap-bar"><i style={{ width: `${g.value ?? 0}%` }} /></div>
                <div className="muted small">{g.note}</div>
              </div>
            ))}
            {s.fuzzy && <p className="small" style={{ marginTop: 12 }}>Still fuzzy: <b>{s.fuzzy}</b></p>}
          </div>
          <div className="card activity-card">
            <h3>Circle activity</h3>
            {messages.length === 0 && allMembers.length <= 1 && (
              <div className="empty-mini"><b>Quiet for now.</b><span>{s.circleCode ? `Share code ${s.circleCode}. Check-ins and finishes land here.` : 'Create a circle and activity lands here.'}</span></div>
            )}
            {allMembers.slice(0, 4).map(m => (
              <div className="activity-row" key={m.id}>
                <div className={`avatar ${m.demo ? 'demo' : ''}`}>{m.name[0]}</div>
                <div className="grow"><b>{m.name}</b><div className="small muted"><span className={`dot ${m.online ? '' : 'off'}`} />{m.status} · {m.progress}%</div></div>
              </div>
            ))}
            {messages.slice(-3).map(m => <div className="msg" key={m.id}><b>{m.from}</b> <span className="muted small">{new Date(m.at).toLocaleTimeString()}</span><br />{m.text}</div>)}
          </div>
          <div className="card material-card">
            <h3>Your material</h3>
            <MaterialField s={s} up={up} matStats={matStats} materialMsg={materialMsg} setMaterialMsg={setMaterialMsg} handleMaterialFile={handleMaterialFile} />
          </div>
        </div>
      </section>
    </>
  );
}
