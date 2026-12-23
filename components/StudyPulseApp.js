'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { buildPlan, nextDifficulty } from '../lib/plan.js';
import { DIAGNOSTIC, DEMO_PEERS, DEMO_RESOURCES, explainLocal, questionLocal } from '../lib/content.js';
import { freshState, demoState, progressSummary, makeRoomCode } from '../lib/state.js';
import { materialStats, extractPdfText } from '../lib/material.js';

const KEY = 'studypulse-v2';
const OLD_KEY = 'studypulse-v1';
const RUNTIME_KEY = 'studypulse-session-runtime';
const MEMBER_KEY = 'studypulse-member-id';
const BOOTED_KEY = 'studypulse-booted';
const SECTION_IDS = ['today', 'circle', 'session', 'board', 'progress'];


// Shared shell: state, routing guards, header, drawer, bottom pill, floating button.
// Each section screen lives in its own file under components/sections/ and is
// passed in as Page by its route file (app/today/page.js and so on).
export default function StudyPulseApp({ section = 'landing', Page }) {
  const router = useRouter();
  const tab = SECTION_IDS.includes(section) ? section : 'today';
  const [s, setS] = useState(freshState);
  const [loaded, setLoaded] = useState(false);
  const [demoMode, setDemoMode] = useState(false);
  const [members, setMembers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [serverResources, setServerResources] = useState([]);
  const [msgText, setMsgText] = useState('');
  const [resTitle, setResTitle] = useState('');
  const [resKind, setResKind] = useState('past-question');
  const [stuck, setStuck] = useState('');
  const [timer, setTimer] = useState(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [demoTick, setDemoTick] = useState(0);
  const [explain, setExplain] = useState('');
  const [explainMode, setExplainMode] = useState('');
  const [question, setQuestion] = useState(null);
  const [picked, setPicked] = useState(null);
  const [difficulty, setDifficulty] = useState(1);
  const [answered, setAnswered] = useState([]);
  const [correctCount, setCorrectCount] = useState(0);
  const [signin, setSignin] = useState({ name: '', email: '' });
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [materialMsg, setMaterialMsg] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const [booting, setBooting] = useState(true);
  const [runtimeLoaded, setRuntimeLoaded] = useState(false);
  const menuBtnRef = useRef(null);
  const drawerRef = useRef(null);
  const closeBtnRef = useRef(null);
  const memberId = useRef('m-' + Math.random().toString(36).slice(2, 9));
  const intentionalNavRef = useRef('');
  const explainRequestedRef = useRef('');

  useEffect(() => {
    const demo = new URLSearchParams(window.location.search).get('demo') === 'true';
    setDemoMode(demo);
    if (demo) {
      const d = demoState();
      d.plan = buildPlan(d);
      setS(d);
    } else {
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) setS({ ...freshState(), ...JSON.parse(raw) });
      } catch {}
    }
    try {
      const savedMember = sessionStorage.getItem(MEMBER_KEY);
      if (savedMember) memberId.current = savedMember;
      else sessionStorage.setItem(MEMBER_KEY, memberId.current);
      const runtime = JSON.parse(sessionStorage.getItem(RUNTIME_KEY) || 'null');
      if (runtime && runtime.demo === demo) {
        setTimer(runtime.timer || null);
        setSessionActive(Boolean(runtime.sessionActive));
        setExplain(runtime.explain || '');
        setExplainMode(runtime.explainMode || '');
        setQuestion(runtime.question || null);
        setPicked(runtime.picked ?? null);
        setDifficulty(runtime.difficulty || 1);
        setAnswered(runtime.answered || []);
        setCorrectCount(runtime.correctCount || 0);
      }
    } catch {}
    setRuntimeLoaded(true);
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded && !demoMode) localStorage.setItem(KEY, JSON.stringify(s)); }, [s, loaded, demoMode]);
  const routeFor = (id) => `/${id}${demoMode ? '?demo=true' : ''}`;
  function goTab(id) {
    intentionalNavRef.current = routeFor(id);
    router.push(routeFor(id));
  }
  // Route guards and old hash links. Each section is a real route file:
  // app/today, app/circle, app/session, app/board, app/progress.
  useEffect(() => {
    if (!loaded || intentionalNavRef.current) return;
    const hash = window.location.hash.replace('#', '');
    if (SECTION_IDS.includes(hash) && section !== hash) {
      router.replace(routeFor(hash));
      return;
    }
    if (section === 'landing' && s.profile) {
      router.replace(s.onboarded ? routeFor('today') : '/diagnostic');
    } else if (section === 'diagnostic') {
      if (!s.profile) router.replace('/');
      else if (s.onboarded) router.replace(routeFor('today'));
    } else if (SECTION_IDS.includes(section)) {
      if (!s.profile) router.replace('/');
      else if (!s.onboarded) router.replace('/diagnostic');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, section, s.profile, s.onboarded, demoMode]);
  // Session runtime survives moving between dedicated route files.
  useEffect(() => {
    if (!loaded || !runtimeLoaded) return;
    try {
      sessionStorage.setItem(RUNTIME_KEY, JSON.stringify({
        demo: demoMode, timer, sessionActive, explain, explainMode,
        question, picked, difficulty, answered, correctCount,
      }));
    } catch {}
  }, [loaded, runtimeLoaded, demoMode, timer, sessionActive, explain, explainMode, question, picked, difficulty, answered, correctCount]);
  useEffect(() => {
    if (!loaded) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let alreadyBooted = false;
    try { alreadyBooted = sessionStorage.getItem(BOOTED_KEY) === '1'; } catch {}
    const t = setTimeout(() => {
      setBooting(false);
      try { sessionStorage.setItem(BOOTED_KEY, '1'); } catch {}
    }, reduced || alreadyBooted ? 80 : 720);
    return () => clearTimeout(t);
  }, [loaded]);
  useEffect(() => {
    if (!loaded || booting) return;
    const els = [...document.querySelectorAll('.hero, section, .card, .result-hero, .steps li, .member, .msg')];
    els.forEach((el, i) => { el.classList.add('reveal'); el.style.setProperty('--reveal-delay', `${(i % 6) * 65}ms`); if (el.closest('.dash-grid,.dash-head,.landing-wrap')) el.classList.add('in'); });
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      els.forEach(el => el.classList.add('in')); return;
    }
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }), { threshold: 0.08, rootMargin: '0px 0px -4% 0px' });
    els.forEach(el => io.observe(el));
    return () => io.disconnect();
  }, [loaded, booting, tab, s.profile, s.onboarded, s.plan, members.length, messages.length, resourcesKey()]);
  useEffect(() => {
    if (!navOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => closeBtnRef.current?.focus(), 60);
    const onKey = (e) => {
      if (e.key === 'Escape') closeNav();
      if (e.key === 'Tab' && drawerRef.current) {
        const f = [...drawerRef.current.querySelectorAll('button:not([disabled]), a[href], input, select, textarea')];
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prevOverflow; document.removeEventListener('keydown', onKey); clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navOpen]);
  function resourcesKey() { return `${serverResources.length}-${s.resources.length}-${demoMode}`; }
  function closeNav() { setNavOpen(false); setTimeout(() => menuBtnRef.current?.focus(), 40); }
  const up = (patch) => setS(prev => ({ ...prev, ...patch }));
  const topic = s.customTopic.trim() || s.topic;
  const summary = progressSummary(s.sessionsList);
  const scoreAfter = summary.latest?.score ?? null;

  function remaining() {
    if (!timer) return 0;
    if (timer.pausedLeft != null) return timer.pausedLeft;
    return Math.max(0, Math.round((timer.endsAt - nowTick) / 1000));
  }
  const rem = remaining();
  const mmss = `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
  const myProgress = timer ? Math.min(100, Math.round((1 - rem / timer.total) * 100)) : 0;

  async function circleCall(action, extra = {}, codeOverride) {
    const code = codeOverride || s.circleCode;
    if (!code) return null;
    try {
      const r = await fetch('/api/circle', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, action, memberId: memberId.current, name: s.profile?.name || 'Student', topic, progress: myProgress, status: timer ? 'studying' : 'ready', checkin: s.checkin, ...extra }),
      });
      const d = await r.json();
      if (d.members) { setMembers(d.members); setMessages(d.messages || []); setServerResources(d.resources || []); }
      return d;
    } catch { return null; }
  }
  useEffect(() => {
    if (!s.joined || !s.circleCode) return;
    circleCall('heartbeat');
    const iv = setInterval(async () => {
      try {
        const r = await fetch(`/api/circle?code=${encodeURIComponent(s.circleCode)}`);
        const d = await r.json();
        if (d.members) { setMembers(d.members); setMessages(d.messages || []); setServerResources(d.resources || []); }
      } catch {}
      circleCall('heartbeat');
    }, 4000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.joined, s.circleCode]);
  useEffect(() => {
    const iv = setInterval(() => { setNowTick(Date.now()); setDemoTick(t => t + 1); }, 1000);
    return () => clearInterval(iv);
  }, []);

  const diagScore = DIAGNOSTIC.filter((q, i) => s.diagAnswers[i] === q.answer).length;
  const diagAnswered = Object.keys(s.diagAnswers).length;

  function signInLocal(e) {
    e.preventDefault();
    const name = signin.name.trim();
    if (!name) return;
    const profile = { name, email: signin.email.trim(), guest: false, createdAt: Date.now() };
    // A different person on this device starts empty; same name resumes.
    const returning = !(s.lastProfileName && s.lastProfileName !== name);
    if (!returning) setS({ ...freshState(), profile, lastProfileName: name });
    else up({ profile, lastProfileName: name });
    intentionalNavRef.current = returning && s.onboarded ? '/today' : '/diagnostic';
    router.push(intentionalNavRef.current);
  }
  function signInGuest() {
    const profile = { name: 'Guest student', email: '', guest: true, createdAt: Date.now() };
    const returning = !(s.lastProfileName && s.lastProfileName !== 'Guest student');
    if (!returning) setS({ ...freshState(), profile, lastProfileName: 'Guest student' });
    else up({ profile, lastProfileName: 'Guest student' });
    intentionalNavRef.current = returning && s.onboarded ? '/today' : '/diagnostic';
    router.push(intentionalNavRef.current);
  }
  function signOut() {
    setNavOpen(false);
    up({ profile: null, joined: false });
    setMembers([]); setMessages([]); setServerResources([]); setTimer(null); setSessionActive(false);
    try { sessionStorage.removeItem(RUNTIME_KEY); } catch {}
    intentionalNavRef.current = '/';
    router.push('/');
  }
  function resetAll() {
    setNavOpen(false);
    try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch {}
    setS(freshState());
    setMembers([]); setMessages([]); setServerResources([]); setTimer(null); setSessionActive(false);
    setExplain(''); setQuestion(null); setAnswered([]); setCorrectCount(0);
    try { sessionStorage.removeItem(RUNTIME_KEY); } catch {}
    if (demoMode) window.location.href = '/';
    else { intentionalNavRef.current = '/'; router.push('/'); }
  }
  function makePlan() {
    const plan = buildPlan({ ...s, topic });
    const before = diagAnswered ? Math.round((diagScore / DIAGNOSTIC.length) * 100) : s.confidence * 20;
    up({ plan, scoreBefore: before });
    setDifficulty(plan.difficultyStart);
  }
  async function createCircle() {
    const code = makeRoomCode();
    goTab('circle');
    up({ circleCode: code, joined: true, onboarded: true });
    setTimeout(() => circleCall('join', {}, code), 50);
  }
  async function joinCircle(codeInput) {
    const code = String(codeInput || joinCode || s.circleCode).toUpperCase().trim();
    if (!code) return;
    goTab('circle');
    up({ circleCode: code, joined: true, onboarded: true });
    setTimeout(() => circleCall('join', {}, code), 50);
  }
  function startSession(demo = false) {
    const total = demo ? 60 : (s.plan?.minutes || 25) * 60;
    const nextTimer = { endsAt: Date.now() + total * 1000, total, pausedLeft: null };
    const startDifficulty = s.plan?.difficultyStart || 1;
    const firstQuestion = questionLocal(topic, startDifficulty, []);
    setTimer(nextTimer);
    setSessionActive(true);
    setAnswered([]); setCorrectCount(0);
    setDifficulty(startDifficulty);
    setQuestion(firstQuestion); setPicked(null);
    setExplain(''); setExplainMode('');
    explainRequestedRef.current = '';
    try {
      sessionStorage.setItem(RUNTIME_KEY, JSON.stringify({
        demo: demoMode, timer: nextTimer, sessionActive: true, explain: '', explainMode: '',
        question: firstQuestion, picked: null, difficulty: startDifficulty, answered: [], correctCount: 0,
      }));
    } catch {}
    goTab('session');
  }
  async function loadExplain() {
    setExplain(''); setExplainMode('');
    try {
      const r = await fetch('/api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ topic, style: s.style }) });
      const d = await r.json();
      if (d.mode === 'gemini' && d.text) { setExplain(d.text); setExplainMode('AI explanation'); return; }
      setExplain(explainLocal(topic, s.style));
      setExplainMode('Explanation');
    } catch {
      setExplain(explainLocal(topic, s.style));
      setExplainMode('Explanation');
    }
  }
  useEffect(() => {
    if (section !== 'session' || !loaded || !sessionActive || explain) return;
    const key = `${topic}|${s.style}|${timer?.endsAt || ''}`;
    if (explainRequestedRef.current === key) return;
    explainRequestedRef.current = key;
    loadExplain();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, loaded, sessionActive, explain, topic, s.style, timer?.endsAt]);
  function nextQuestion(diff, seen) { setQuestion(questionLocal(topic, diff, seen)); setPicked(null); }
  function answer(i) {
    if (picked != null || !question) return;
    setPicked(i);
    const correct = i === question.answer;
    if (correct) setCorrectCount(c => c + 1);
    setAnswered(prev => [...prev, question.q]);
    setDifficulty(nextDifficulty(difficulty, correct));
  }
  function completeSession() {
    if (!sessionActive) { goTab('progress'); return; }
    const totalQ = answered.length;
    const score = totalQ ? Math.round((correctCount / totalQ) * 100) : null;
    const record = {
      id: 'sess-' + Date.now(), at: Date.now(), topic, course: s.course,
      minutes: timer ? Math.max(1, Math.round((timer.total - rem) / 60)) : (s.plan?.minutes || 0),
      correct: correctCount, answered: totalQ, score,
      energy: s.energy, stress: s.stress, fuzzy: s.fuzzy, reflection: s.reflection,
    };
    up({ sessionsList: [...s.sessionsList, record] });
    setTimer(null); setSessionActive(false);
    try { sessionStorage.removeItem(RUNTIME_KEY); } catch {}
    if (s.joined) circleCall('message', { text: `finished the session. ${correctCount}/${totalQ} practice correct.`, kind: 'done' });
    goTab('progress');
  }

  function exportBackup() {
    const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'studypulse-backup.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function scrollToId(id) { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  function navTo(id, event) {
    setNavOpen(false);
    if (!s.profile) {
      event?.preventDefault();
      intentionalNavRef.current = '/#signin';
      router.push('/#signin');
      return;
    }
    if (!s.onboarded) {
      event?.preventDefault();
      scrollToId(id === 'circle' ? 'onboard-circle' : 'onboard-diagnose');
      return;
    }
    intentionalNavRef.current = routeFor(id);
  }
  const NAV = [['today', 'Today', '◐'], ['circle', 'Circle', '◎'], ['session', 'Session', '▶'], ['board', 'Board', '▦'], ['progress', 'Progress', '↗']];
  function renderChrome(primary, opts = {}) {
    const showNav = opts.showNav !== false;
    return <>
      {booting && (
        <div className="boot-screen" role="status" aria-label="Loading StudyPulse">
          <div className="boot-mark"><div className="logo">Study<i>Pulse</i></div>
            <svg className="ecg boot-ecg" viewBox="0 0 600 54" aria-hidden="true"><path d="M0 27h90l14-20 20 38 16-18h110l14-20 20 38 16-18h110l14-20 20 38 16-18h140" /></svg>
            <p>Finding your circle…</p><div className="boot-bar"><i /></div>
          </div>
        </div>
      )}
      <header className="top"><div className="top-in">
        <button ref={menuBtnRef} className="menu-btn" aria-label="Open navigation menu" aria-expanded={navOpen} aria-controls="side-nav" onClick={() => setNavOpen(true)}>
          <span /><span /><span />
        </button>
        <div className="logo">Study<i>Pulse</i></div>
        <div className="top-context">{s.profile ? <><b>{s.course || 'StudyPulse'}</b><span>{topic || (s.onboarded ? 'Your circle' : 'Getting started')}</span></> : <><b>Welcome</b><span>Your study circle</span></>}</div>
        {s.profile && <div className="top-avatar" aria-label={`${s.profile.name}${s.profile.guest ? ', guest' : ''}`}>{s.profile.name[0]}</div>}
      </div></header>
      <button className={`drawer-overlay ${navOpen ? 'open' : ''}`} aria-label="Close navigation menu" tabIndex={navOpen ? 0 : -1} onClick={closeNav} />
      <aside id="side-nav" ref={drawerRef} className={`drawer ${navOpen ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label="StudyPulse navigation" aria-hidden={!navOpen}>
        <div className="drawer-head">
          <div className="logo">Study<i>Pulse</i></div>
          <button ref={closeBtnRef} className="drawer-close" aria-label="Close menu" onClick={closeNav}>×</button>
        </div>
        {s.profile ? (
          <div className="drawer-profile">
            <div className="avatar">{s.profile.name[0]}</div>
            <div><b>{s.profile.name}</b><span>{s.profile.guest ? 'Guest student' : (s.profile.email || 'Local profile')}</span>
            {s.circleCode && <span>Circle {s.circleCode}</span>}</div>
          </div>
        ) : <p className="drawer-note">Sign in to start.</p>}
        <div className="drawer-actions">
          <div className="drawer-label">Actions</div>
          {s.profile && s.onboarded && <button onClick={() => { setNavOpen(false); startSession(true); }}>Short session (60s)</button>}
          {s.profile && <button onClick={() => { setNavOpen(false); exportBackup(); }}>Export backup</button>}
          {demoMode
            ? <a href="/">Exit demo mode</a>
            : <a href="/?demo=true">Demo mode</a>}
          {s.profile && <button onClick={signOut}>Sign out</button>}
          <button className="danger" onClick={resetAll}>Reset profile &amp; all data</button>
        </div>
        <p className="drawer-foot">Study with people. Finish more.</p>
      </aside>
      {showNav && <nav className="bottom-nav" aria-label="Primary" style={{ '--active-index': s.profile && s.onboarded ? Math.max(0, NAV.findIndex(([id]) => id === tab)) : 0 }}>
        <span className="bottom-nav-indicator" aria-hidden="true" />
        {NAV.map(([id, label, icon]) => {
          const active = s.profile && s.onboarded ? tab === id : id === 'today';
          return (
            <Link key={id} href={routeFor(id)} className={active ? 'on' : ''} onClick={(event) => navTo(id, event)} aria-current={active ? 'page' : undefined}>
              <i aria-hidden="true">{icon}</i><span>{label}</span>
            </Link>
          );
        })}
      </nav>}
      {primary && (
        <button className="floating-cta above-pill" disabled={primary.disabled} onClick={primary.onClick} aria-label={primary.label}>
          <span><b>{primary.label}</b>{primary.sub && <small>{primary.sub}</small>}</span><i aria-hidden="true">→</i>
        </button>
      )}
    </>;
  }
  const demoPeers = demoMode ? DEMO_PEERS.map((p, i) => ({
    ...p, online: true, progress: Math.min(100, p.progress + Math.floor(demoTick / (6 + i * 3))),
  })) : [];
  const realMembers = members.filter(m => m.id !== memberId.current);
  const allMembers = [
    ...(s.joined && s.profile ? [{ id: 'me', name: `${s.profile.name} (you)`, topic, progress: myProgress, status: timer ? 'studying' : 'ready', checkin: s.checkin, online: true }] : []),
    ...realMembers,
    ...demoPeers,
  ];
  const peerCount = allMembers.length - (s.joined ? 1 : 0);
  const resources = useMemo(() => {
    const seen = new Set(); const out = [];
    for (const r of [...serverResources, ...s.resources, ...(demoMode ? DEMO_RESOURCES : [])]) {
      const k = r.id || r.title;
      if (!seen.has(k)) { seen.add(k); out.push(r); }
    }
    return out;
  }, [serverResources, s.resources, demoMode]);
  const chartData = s.sessionsList.slice(-7).map(x => ({
    day: new Date(x.at).toLocaleDateString(undefined, { weekday: 'short' }), energy: x.energy, stress: x.stress,
  }));
  const chartPts = (key) => chartData.map((d, i) => `${20 + i * 46},${110 - d[key] * 18}`).join(' ');
  const pulse = allMembers.length ? Math.round(allMembers.reduce((a, m) => a + m.progress, 0) / allMembers.length) : 0;
  const firstName = (s.profile?.name || 'Student').split(' ')[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const todayKey = new Date().toDateString();
  const todaySessions = s.sessionsList.filter(x => new Date(x.at).toDateString() === todayKey);
  const todayMinutes = todaySessions.reduce((a, x) => a + (x.minutes || 0), 0);
  const matStats = materialStats(s.materialText);
  const gapBars = [
    { label: 'Confidence gap', note: `${s.confidence}/5 confidence on ${topic || 'your topic'}`, value: Math.round((1 - s.confidence / 5) * 100) },
    { label: 'Diagnostic gap', note: diagAnswered ? `${diagScore}/${DIAGNOSTIC.length} quick check correct` : 'Quick check not answered yet', value: diagAnswered ? Math.round((1 - diagScore / DIAGNOSTIC.length) * 100) : null },
    { label: 'Practice gap', note: scoreAfter != null ? `Latest practice ${scoreAfter}%` : 'No practice session finished yet', value: scoreAfter != null ? 100 - scoreAfter : null },
  ];
  async function handleMaterialFile(file) {
    if (!file) return;
    setMaterialMsg(`Reading ${file.name}…`);
    try {
      let text = '';
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
        text = await extractPdfText(await file.arrayBuffer());
        if (!text) { setMaterialMsg('I could not read that PDF. Paste the text instead.'); return; }
      } else {
        text = await file.text();
      }
      up({ materialText: text.slice(0, 60000), materialName: file.name, materialSource: 'upload' });
      setMaterialMsg(`Saved ${file.name}. ${materialStats(text).words} words.`);
    } catch { setMaterialMsg('Could not read that file. Paste the text instead.'); }
  }
  if (!loaded) return (
    <div className="boot-screen" role="status" aria-label="Loading StudyPulse">
      <div className="boot-mark"><div className="logo">Study<i>Pulse</i></div>
        <svg className="ecg boot-ecg" viewBox="0 0 600 54" aria-hidden="true"><path d="M0 27h90l14-20 20 38 16-18h110l14-20 20 38 16-18h110l14-20 20 38 16-18h140" /></svg>
        <p>Finding your circle…</p><div className="boot-bar"><i /></div>
      </div>
    </div>
  );

  const redirecting =
    (section === 'landing' && Boolean(s.profile)) ||
    (section === 'diagnostic' && (!s.profile || s.onboarded)) ||
    (SECTION_IDS.includes(section) && (!s.profile || !s.onboarded));
  if (redirecting && !intentionalNavRef.current) return (
    <div className="boot-screen" role="status" aria-label="Loading StudyPulse">
      <div className="boot-mark"><div className="logo">Study<i>Pulse</i></div>
        <p>Finding your circle…</p><div className="boot-bar"><i /></div>
      </div>
    </div>
  );

  // Props handed to the section page component for this route.
  const ctx = {
    s, up, topic, greeting, firstName, peerCount, allMembers, pulse, summary,
    todaySessions, todayMinutes, scoreAfter, makePlan, gapBars, messages,
    matStats, materialMsg, setMaterialMsg, handleMaterialFile,
    diagScore, joinCode, setJoinCode, joinCircle, createCircle,
    msgText, setMsgText, circleCall, copied, setCopied,
    timer, setTimer, rem, mmss, myProgress, explain, explainMode, difficulty,
    question, picked, answer, nextQuestion, answered, correctCount, sessionActive,
    stuck, setStuck, resKind, setResKind, resTitle, setResTitle, resources,
    chartData, chartPts, signin, setSignin, signInLocal, signInGuest, scrollToId,
  };

  // ---------- Landing / sign in (components/sections/LandingPage.js) ----------
  if (section === 'landing') {
    return (
      <>
        {renderChrome(null, { showNav: false })}
        <Page {...ctx} />
      </>
    );
  }

  // ---------- Diagnostic (components/sections/DiagnosticPage.js) ----------
  if (section === 'diagnostic') {
    return (
      <>
        {renderChrome(!s.plan
          ? { label: 'Build my plan', sub: !s.course.trim() || !topic ? 'Add course + topic first' : 'Realistic for today', disabled: !s.course.trim() || !topic, onClick: () => { makePlan(); setTimeout(() => scrollToId('onboard-circle'), 350); } }
          : { label: 'Create my circle', sub: 'Get your room code', onClick: createCircle })}
        <Page {...ctx} />
      </>
    );
  }

  // ---------- Dashboard ----------
  const primary =
    tab === 'today' ? (s.plan
      ? { label: 'Go to your circle', sub: peerCount ? `${peerCount} peer${peerCount === 1 ? '' : 's'} waiting` : 'Share your room code', onClick: () => navTo('circle') }
      : { label: 'Build my plan', sub: 'For the day you actually have', onClick: makePlan })
    : tab === 'circle' ? (s.plan
      ? { label: 'Start session together', sub: `${s.plan.minutes} min · ${s.plan.intensity}`, onClick: () => startSession(false) }
      : { label: 'Start 60s session', sub: 'Build a plan for longer', onClick: () => startSession(true) })
    : tab === 'session' ? (sessionActive
      ? { label: 'Finish session', sub: 'Save reflection + progress', onClick: completeSession }
      : { label: s.plan ? `Start ${s.plan.minutes} min session` : 'Start 60s session', sub: topic || 'Your topic', onClick: () => startSession(!s.plan) })
    : tab === 'board' ? (stuck.trim()
      ? { label: 'Ask the circle', sub: 'Post what you are stuck on', onClick: async () => { if (s.joined) await circleCall('message', { text: `I'm stuck on: ${stuck}`, kind: 'stuck' }); up({ resources: [{ id: 'stuck-' + Date.now(), kind: 'stuck', title: `Stuck: ${stuck}`, topic, by: s.profile.name }, ...s.resources] }); setStuck(''); } }
      : { label: resTitle.trim() ? 'Add to board' : 'Add a resource', sub: resTitle.trim() ? resKind : 'Past question, note or pitfall', onClick: async () => { if (!resTitle.trim()) { document.getElementById('resource-title')?.focus(); scrollToId('board-add'); return; } const item = { kind: resKind, title: resTitle, topic }; if (s.joined) await circleCall('resource', item); up({ resources: [{ id: 'r-' + Date.now(), ...item, by: s.profile.name }, ...s.resources] }); setResTitle(''); } })
    : { label: summary.sessions ? 'Start next session' : 'Go to your circle', sub: summary.sessions ? 'Keep the streak alive' : 'Finish your first session', onClick: () => navTo('circle') };
  return (
    <>
      {renderChrome(primary)}
      <div className="wrap app-wrap" key={tab}>
        {demoMode && <div className="demo-banner">Demo mode. <a href="/">Exit demo</a></div>}
        <Page {...ctx} />
        <footer>StudyPulse</footer>
      </div>
    </>
  );
}
