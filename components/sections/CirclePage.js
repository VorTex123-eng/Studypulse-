'use client';
// Circle page. Route file: app/circle/page.js
export default function CirclePage({ s, up, topic, peerCount, allMembers, messages, msgText, setMsgText, circleCall, createCircle, joinCode, setJoinCode, joinCircle, copied, setCopied }) {
  return (
    <>
    <div className="page-head">
      <div className="kicker">{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</div>
      <p className="page-head-note">Your people, in one place.</p>
    </div>
      <section>
        <div className="section-no">02. CIRCLE</div><h2 className="mega">Accountability circle</h2>
        <p className="sub">2 to 5 students. Same topic. Start together.</p>
        <div className="grid">
          <div className="card">
            {s.joined && s.circleCode ? <>
              <label>Room code</label>
              <div className="room-code">{s.circleCode}</div>
              <button className="btn lime" onClick={async () => {
                const text = `Join my StudyPulse circle for ${s.course} ${topic}. Room code: ${s.circleCode}`;
                try { await navigator.clipboard.writeText(text); setCopied(true); } catch {}
              }}>{copied ? 'Invite copied' : 'Copy invite'}</button>
              {typeof navigator !== 'undefined' && navigator.share && (
                <button className="btn ghost" onClick={() => navigator.share({ title: 'StudyPulse circle', text: `Join my StudyPulse circle. Room code: ${s.circleCode}`, url: window.location.href }).catch(() => {})}>Share invite</button>
              )}
              <p><span className="dot" />You are in. {peerCount === 0 ? 'Waiting for peers.' : `${peerCount} peer${peerCount === 1 ? '' : 's'} here.`}</p>
            </> : <>
              <h3>No circle yet</h3>
              <p className="muted">Create one and invite classmates, or join with their code.</p>
              <button className="btn lime" onClick={createCircle}>Create a circle</button>
              <label>Join with room code</label>
              <input placeholder="e.g. K7QX2M" value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} />
              <button className="btn" disabled={!joinCode.trim()} onClick={() => joinCircle()}>Join circle</button>
            </>}
            <label>Check-in message</label>
            <input placeholder="In. Phone on silent, 25 minutes." value={s.checkin} onChange={e => up({ checkin: e.target.value })} />
          </div>
          <div className="card">
            <h3>Who is here</h3>
            {allMembers.length === 0 && <div className="empty-card"><p className="muted">Nobody here yet. Create or join a circle above.</p></div>}
            {allMembers.map(m => (
              <div className="member" key={m.id}>
                <div className={`avatar ${m.demo ? 'demo' : ''}`}>{m.name[0]}</div>
                <div className="grow">
                  <b>{m.name}</b> {m.demo && <span className="pill">demo peer</span>}
                  <div className="small muted"><span className={`dot ${m.online ? '' : 'off'}`} />{m.status} · {m.topic}</div>
                  {m.checkin && <div className="small">“{m.checkin}”</div>}
                  <div className="bar limebar"><i style={{ width: `${m.progress}%` }} /></div>
                  <div className="small muted">{m.progress}% through session</div>
                </div>
              </div>
            ))}
            {s.joined && peerCount === 0 && <p className="muted small">Share code <b>{s.circleCode}</b> to invite people.</p>}
          </div>
          <div className="card">
            <h3>Circle check-ins</h3>
            {messages.length === 0 && <p className="muted small">No messages yet. Send the first gentle check-in.</p>}
            {messages.map(m => <div className="msg" key={m.id}><b>{m.from}</b> <span className="muted small">{new Date(m.at).toLocaleTimeString()}</span><br />{m.text}</div>)}
            <label>Message / gentle nudge</label>
            <input placeholder="Still with us? Two minutes to the break." value={msgText} onChange={e => setMsgText(e.target.value)} />
            <button className="btn" disabled={!s.joined || !msgText.trim()}
              onClick={async () => { await circleCall('message', { text: msgText }); setMsgText(''); }}>Send check-in</button>
            {!s.joined && <p className="muted small">Join a circle to message.</p>}
          </div>
        </div>
      </section>
    </>
  );
}
