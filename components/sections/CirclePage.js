'use client';
import { useEffect, useRef, useState } from 'react';
// Circle page. Route file: app/circle/page.js
// Visual identity: a dark room. Members orbit the room code.
export default function CirclePage({ s, up, topic, summary, peerCount, allMembers, messages, msgText, setMsgText, circleCall, circleAction, circleData, circleSessionState, circleCountdown, createCircle, joinCode, setJoinCode, joinCircle, copied, setCopied, circleMsg, setCircleMsg, startSession }) {
  const circle = circleData?.circle || {};
  const isAdmin = Boolean(circleData?.me?.isAdmin);
  const displayName = circle.name || s.circleName || `${circle.course || s.course || 'Study'} Circle`;
  const sharedCourse = circle.course || s.course || 'Your course';
  const sharedTopic = circle.topic || topic || '';
  const inviteUrl = typeof window !== 'undefined' && s.circleCode ? `${window.location.origin}/circle.html?join=${s.circleCode}` : '';
  const inviteText = `Join my StudyPulse circle ${displayName} for ${sharedCourse} ${sharedTopic}. Room code: ${s.circleCode}. ${inviteUrl}`;
  const [settings, setSettings] = useState({ name:'', course:'', topic:'', sharedTargetMinutes:25, intensity:'steady', capacity:12, pinnedAnnouncement:'' });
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
  return (
    <div className="section-page circle-page">
      <header className="page-hero circle-hero">
        <div className="page-breadcrumb"><span>StudyPulse</span><i>/</i><b>Circle</b><em>{sharedCourse}{sharedTopic ? ` · ${sharedTopic}` : ''}</em></div>
        <div className="circle-hero-grid">
          <div>
            <div className="page-eyebrow light">Your people</div>
            <h1>Circle</h1>{s.joined && <p className="circle-display-name">{displayName}</p>}
            <p className="room-identity">{sharedCourse}{sharedTopic ? ` · ${sharedTopic}` : ''}</p><p className="muted small">Admin sets shared circle settings. Your material, time and intensity stay personal.</p><p className="page-purpose">Start together. See who is here, who is studying and who finished.</p><p className="shared-target"><span>Shared target</span><b>{circle.sharedTargetMinutes ? `${circle.sharedTargetMinutes} min · ${circle.intensity || s.plan?.intensity || 'steady'}` : (topic || 'Choose a topic')}</b>{s.circleCode && <small>Code {s.circleCode} · {allMembers.length} member{allMembers.length===1?'':'s'}</small>}</p>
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
        {circle.pinnedAnnouncement && <div className="card pinned-announcement"><span>Pinned by admin</span><b>{circle.pinnedAnnouncement}</b></div>}
        {circleSessionState === 'countdown' && <div className="card start-together"><b>Starting together in {countdown}s</b><span>Everyone moves to Session at zero with their own plan.</span>{isAdmin && <button className="btn ghost" onClick={() => circleAction('circles:cancelStartTogether', {}, 'Countdown cancelled. Your circle was notified.')}>Cancel countdown</button>}</div>}
        {circleSessionState === 'active' && <div className="card start-together"><b>Circle session is active</b><span>Finished members stay here and can encourage people still focusing.</span><button className="btn lime" onClick={() => startSession()}>Join session</button>{isAdmin && <button className="btn ghost danger" onClick={() => confirmAction('End the circle session for everyone? The group and code will remain.', () => circleAction('circles:endCircleSession', {}, 'Circle session ended. Everyone was notified.'))}>End circle session</button>}</div>}
        <div className="circle-layout">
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
              <label htmlFor="circle-name">Circle name optional</label><input id="circle-name" placeholder="Type a circle name" value={s.circleName||''} onChange={e=>up({circleName:e.target.value})} />
              <label htmlFor="circle-capacity">Capacity</label><input id="circle-capacity" type="number" min="2" max="50" value={s.circleCapacity||12} onChange={e=>up({circleCapacity:Number(e.target.value)})} />
              <button className="btn lime" onClick={createCircle}>Create a circle</button>
              <label htmlFor="circle-room-code">Join with room code</label>
              <input id="circle-room-code" autoComplete="off" placeholder="e.g. K7QX2M" value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} />
              <button className="btn" disabled={!joinCode.trim()} onClick={() => joinCircle()}>Join circle</button>
            </>}
            <label htmlFor="circle-checkin">Check-in message</label>
            <input id="circle-checkin" placeholder="In. Phone on silent, 25 minutes." value={s.checkin} onChange={e => up({ checkin: e.target.value })} />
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
                  <div className="small muted">{m.progress}% through session · {m.online ? ((m.status==='studying'||m.status==='focusing')?'Focusing now':m.progress>=100?'Finished':'Here, ready') : 'Offline'}</div>{s.joined && !m.name.includes('(you)') && <div className="encourage-row">
                  <button className="btn ghost small-btn" onClick={async()=>{await circleCall('message',{text:`${m.name}, keep going. You are close.`,kind:'encourage',targetUserId:m.id});setCircleMsg(`Encouragement sent to ${m.name}.`);}}>Encourage</button>
                  <button className="btn ghost small-btn" onClick={async()=>{await circleCall('message',{text:`${m.name}, still with us? Start when ready.`,kind:'nudge',targetUserId:m.id});setCircleMsg(`Nudge sent to ${m.name}.`);}}>Nudge</button>
                  {isAdmin && <><button className="btn ghost small-btn" onClick={()=>confirmAction(`Make ${m.name} admin?`,()=>circleAction('circles:transferAdmin',{targetUserId:m.id},`${m.name} is now admin.`))}>Make admin</button><button className="btn ghost small-btn" onClick={()=>confirmAction(`Remove ${m.name} from this circle?`,()=>circleAction('circles:removeMember',{targetUserId:m.id},`${m.name} removed.`))}>Remove</button></>}
                  <button className="btn ghost small-btn" onClick={()=>confirmAction(`Report ${m.name} to the circle admin?`,()=>circleAction('circles:reportMember',{targetUserId:m.id,reason:'Reported from circle member list'},'Report sent.'))}>Report</button>
                  <button className="btn ghost small-btn" onClick={()=>confirmAction(`Block ${m.name}? You will not see their circle messages.`,()=>circleAction('circles:blockMember',{targetUserId:m.id,blocked:true},`${m.name} blocked.`))}>Block</button>
                </div>}
                </div>
              </div>
            ))}
            {s.joined && peerCount === 0 && <p className="muted small">Share code <b>{s.circleCode}</b> to invite people.</p>}
          </div>

          <div className="card circle-settings-card">
            <div className="kicker">Circle settings</div><h2>{displayName}</h2>
            <p className="muted small">{allMembers.length}/{circle.capacity||s.circleCapacity||12} members · {circle.streak||0} day forgiving streak · {isAdmin?'You are admin':'Admin controls are for the creator'}</p>
            {s.joined && <div className="circle-settings-actions">
              {isAdmin && circleSessionState === 'idle' && <button className="btn lime circle-action-primary" onClick={()=>circleAction('circles:startTogether',{delaySeconds:10},'Countdown started. Everyone in the circle can see it.')}>Start together in 10s</button>}
              {isAdmin && circleSessionState === 'countdown' && <button className="btn ghost circle-action-primary" onClick={()=>circleAction('circles:cancelStartTogether',{},'Countdown cancelled. Your circle was notified.')}>Cancel countdown</button>}
              {isAdmin && circleSessionState === 'active' && <button className="btn ghost danger circle-action-primary" onClick={()=>confirmAction('End the circle session for everyone? The group and code will remain.',()=>circleAction('circles:endCircleSession',{},'Circle session ended. Everyone was notified.'))}>End circle session</button>}
              {!isAdmin && circleSessionState === 'idle' && <p className="muted small circle-action-primary">Waiting for the admin to start together. You can still start your own session.</p>}
              {!isAdmin && circleSessionState === 'countdown' && <p className="muted small circle-action-primary">Admin started the countdown. You will move to Session at zero.</p>}
              {!isAdmin && circleSessionState === 'active' && <p className="muted small circle-action-primary">Circle session is active. Finish, stay, encourage, or leave when ready.</p>}
              <button className="btn ghost" onClick={async()=>{if('Notification' in window){const p=await Notification.requestPermission();setCircleMsg(p==='granted'?'Browser notifications on.':'Browser notifications not granted. In-app toasts still work.');}else setCircleMsg('Browser notifications are not supported here. In-app toasts still work.');}}>Enable notifications</button>
              <button className="btn ghost" onClick={()=>circleAction('circles:setMuted',{muted:!circleData?.me?.muted},circleData?.me?.muted?'Notifications unmuted.':'Notifications muted.')}>{circleData?.me?.muted?'Unmute notifications':'Mute notifications'}</button>
              <button className="btn ghost" onClick={()=>circleAction('circles:markNotificationsRead',{},'Notifications marked read.')}>Mark notifications read</button>
            </div>}
            {(circleData?.notifications||[]).slice(0,5).map(n=><div className="msg" key={n.id}><b>{n.from}</b> {n.kind}<br/>{n.text}</div>)}
            {isAdmin && <div className="circle-admin-form">
              <label>Circle name<input value={settings.name} onChange={e=>editSettings({name:e.target.value})} /></label>
              <label>Course<input value={settings.course} onChange={e=>editSettings({course:e.target.value})} /></label>
              <label>Topic<input value={settings.topic} onChange={e=>editSettings({topic:e.target.value})} /></label>
              <label>Shared target minutes<input type="number" min="1" max="480" value={settings.sharedTargetMinutes} onChange={e=>editSettings({sharedTargetMinutes:Number(e.target.value)})} /></label>
              <label>Shared intensity<select value={settings.intensity} onChange={e=>editSettings({intensity:e.target.value})}><option value="gentle">Gentle</option><option value="steady">Steady</option><option value="deep">Deep</option></select><small>Shared guidance only. Each student keeps their own plan intensity.</small></label>
              <label>Capacity<input type="number" min="2" max="50" value={settings.capacity} onChange={e=>editSettings({capacity:Number(e.target.value)})} /></label>
              <label>Pinned announcement<textarea value={settings.pinnedAnnouncement} onChange={e=>editSettings({pinnedAnnouncement:e.target.value})} /></label>
              <div className="circle-settings-actions circle-admin-actions"><button className="btn circle-action-primary" onClick={async()=>{const result=await circleAction('circles:updateCircleSettings',settings,'Circle settings saved and shared with the circle.');if(result){settingsDirtyRef.current=false;settingsServerKeyRef.current='';}}}>Save settings</button>
              <button className="btn ghost" onClick={()=>confirmAction('Reset invite code? Old code will stop working.',async()=>{const chars='ABCDEFGHJKMNPQRSTUVWXYZ23456789';const code=Array.from({length:6},()=>chars[Math.floor(Math.random()*chars.length)]).join('');await circleAction('circles:resetCode',{newCode:code},`Invite code reset to ${code}.`);})}>Reset invite code</button>
              <button className="btn ghost danger" onClick={()=>confirmAction('Delete this circle for everyone?',()=>circleAction('circles:deleteCircle',{},'Circle deleted.'))}>Delete circle</button></div>
            </div>}
            {s.joined && <div className="circle-leave-row"><button className="btn ghost danger" onClick={()=>confirmAction('Leave this circle?',()=>circleAction('circles:leaveCircle',{},'You left the circle.'))}>Leave circle</button></div>}
          </div>
          <div className="card circle-activity-card"><div className="kicker">Activity</div><h2>What happened</h2>
            {!recentActivity.length && <p className="muted small">No activity in the last 7 days. Joins, starts, finishes, nudges and resources will appear here.</p>}
            <div className={`circle-feed-list ${showAllActivity ? 'expanded' : ''}`}>
              {visibleActivity.map(a=><div className="msg" key={a.id}><b>{a.from}</b> <span className="muted small">{a.kind} · {new Date(a.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</span><br/>{a.text}<div className="reaction-row">{['🔥','👏','💪'].map(e=><button key={e} aria-label={`React ${e}`} className="reaction-btn" onClick={()=>circleAction('circles:react',{targetType:'activity',targetId:a.id,emoji:e})}>{e}{(a.reactions||[]).find(r=>r.emoji===e)?.count ? <span>{(a.reactions||[]).find(r=>r.emoji===e).count}</span> : null}</button>)}</div></div>)}
            </div>
            {recentActivity.length > 3 && <button className="btn ghost feed-toggle" aria-expanded={showAllActivity} onClick={()=>setShowAllActivity(v=>!v)}>{showAllActivity ? 'Show less' : `View all ${recentActivity.length}`}</button>}
            {archivedActivityCount > 0 && <p className="muted small archive-note">{archivedActivityCount} older {archivedActivityCount===1?'item':'items'} archived after 7 days.</p>}
          </div>
          <div className="card circle-messages-card">
            <div className="kicker">Check-ins</div>
            <h2>Keep each other in</h2>
            {recentMessages.length === 0 && <p className="muted small">No check-ins in the last 7 days. Send the first gentle check-in.</p>}
            <div className={`circle-feed-list ${showAllCheckins ? 'expanded' : ''}`}>
              {visibleMessages.map(m => <div className="msg" key={m.id}><b>{m.from}</b> <span className="muted small">{new Date(m.at).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</span><br />{m.text}</div>)}
            </div>
            {recentMessages.length > 3 && <button className="btn ghost feed-toggle" aria-expanded={showAllCheckins} onClick={()=>setShowAllCheckins(v=>!v)}>{showAllCheckins ? 'Show less' : `View all ${recentMessages.length}`}</button>}
            {archivedMessageCount > 0 && <p className="muted small archive-note">{archivedMessageCount} older {archivedMessageCount===1?'check-in':'check-ins'} archived after 7 days.</p>}
            <label htmlFor="circle-message">Message / gentle nudge</label>
            <input id="circle-message" placeholder="Still with us? Two minutes to the break." value={msgText} onChange={e => setMsgText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && s.joined && msgText.trim()) { circleCall('message', { text: msgText }); setMsgText(''); } }} />
            <button className="btn" disabled={!s.joined || !msgText.trim()}
              onClick={async () => { await circleCall('message', { text: msgText }); setMsgText(''); }}>Send check-in</button>
            {!s.joined && <p className="muted small">Join a circle to message.</p>}
          </div>
        </div>
      </section>
    </div>
  );
}
