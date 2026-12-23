'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { buildPlan, nextDifficulty, gapClosure } from '../lib/plan.js';
import { TOPICS, DIAGNOSTIC, DEMO_PEERS, DEMO_RESOURCES, explainLocal, questionLocal } from '../lib/content.js';
import { freshState, demoState, progressSummary, makeRoomCode } from '../lib/state.js';
import { materialStats, extractPdfText } from '../lib/material.js';

const KEY = 'studypulse-v2';
const OLD_KEY = 'studypulse-v1';
const RUNTIME_KEY = 'studypulse-session-runtime';
const MEMBER_KEY = 'studypulse-member-id';
const BOOTED_KEY = 'studypulse-booted';
const SECTION_IDS = ['today', 'circle', 'session', 'board', 'progress'];


const SCALE_LABELS = {
  confidence: ['Very low', 'Low', 'Okay', 'Good', 'Strong'],
  energy: ['Drained', 'Low', 'Okay', 'Good', 'Full'],
  stress: ['Calm', 'Light', 'Okay', 'High', 'Heavy'],
};
function SegmentedControl({ label, value, labels, onChange }) {
  return (
    <div className="control-block">
      <div className="control-head"><span>{label}</span><b>{labels[value - 1]}</b></div>
      <div className="segmented" role="group" aria-label={label}>
        {labels.map((text, i) => {
          const n = i + 1;
          return (
            <button key={text} type="button" className={`${n <= value ? 'filled' : ''} ${n === value ? 'selected' : ''}`}
              aria-pressed={n === value} aria-label={`${label}: ${text}`} onClick={() => onChange(n)}>
              <span>{n}</span><small>{text}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
function PillStepper({ label, value, unit, min, max, step, presets, onChange }) {
  const clean = n => Math.round(Math.min(max, Math.max(min, n)) * 10) / 10;
  const shown = Number.isInteger(value) ? value : value.toFixed(1);
  return (
    <div className="control-block">
      <div className="control-head"><span>{label}</span><b>{shown}{unit}</b></div>
      <div className="pill-stepper" role="group" aria-label={label}>
        <button type="button" aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(clean(value - step))}>−</button>
        <div className="stepper-presets">
          {presets.map(n => (
            <button key={n} type="button" className={value === n ? 'selected' : ''} aria-pressed={value === n}
              aria-label={`${label}: ${n}${unit}`} onClick={() => onChange(n)}>{n}{unit}</button>
          ))}
        </div>
        <button type="button" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(clean(value + step))}>+</button>
      </div>
    </div>
  );
}
function ConstraintControls({ s, up, includeConfidence = false, topic = '' }) {
  return <>
    {includeConfidence && <SegmentedControl label={`Confidence${topic ? ` on ${topic}` : ''}`} value={s.confidence} labels={SCALE_LABELS.confidence} onChange={v => up({ confidence: v })} />}
    <SegmentedControl label="Energy" value={s.energy} labels={SCALE_LABELS.energy} onChange={v => up({ energy: v })} />
    <PillStepper label="Sleep last night" value={s.sleep} unit="h" min={0} max={12} step={0.5} presets={[4, 6, 7, 8, 10]} onChange={v => up({ sleep: v })} />
    <SegmentedControl label="Stress" value={s.stress} labels={SCALE_LABELS.stress} onChange={v => up({ stress: v })} />
    <PillStepper label="Time available" value={s.timeAvailable} unit=" min" min={10} max={90} step={5} presets={[15, 25, 40, 60, 90]} onChange={v => up({ timeAvailable: v })} />
  </>;
}

const SLIDES = [
  { src: '/images/study-8199602.jpg', tag: 'The problem', caption: 'Studying alone is easy to put off.', alt: 'Three students resting their heads by a stack of books in a library' },
  { src: '/images/study-5940844.jpg', tag: 'The circle', caption: 'A small circle keeps you showing up.', alt: 'Five students talking around a table in a bright library' },
  { src: '/images/study-6684551.jpg', tag: 'The session', caption: 'Short sessions. Clear focus. Real progress.', alt: 'Students working through notes together at a table' },
  { src: '/images/study-7777667.jpg', tag: 'Recovery', caption: 'Rest is part of the plan, not a reward.', alt: 'Two students reading calmly at a round wooden table' },
];
function LandingSlideshow() {
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const iv = setInterval(() => setSlide(v => (v + 1) % SLIDES.length), 4000);
    return () => clearInterval(iv);
  }, [paused]);
  const go = (n) => setSlide(((n % SLIDES.length) + SLIDES.length) % SLIDES.length);
  return (
    <div className="slideshow" role="region" aria-roledescription="carousel" aria-label="Students studying together"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      {SLIDES.map((s, i) => (
        <img key={s.src} src={s.src} alt={i === slide ? s.alt : ''} aria-hidden={i !== slide}
          className={i === slide ? 'on' : ''} loading={i === 0 ? 'eager' : 'lazy'} />
      ))}
      <div className="slide-caption" aria-live="polite">
        <span>{SLIDES[slide].tag}</span>
        <b>{SLIDES[slide].caption}</b>
      </div>
      <div className="slide-controls">
        <button type="button" aria-label="Previous photo" onClick={() => go(slide - 1)}>←</button>
        <div className="slide-dots">
          {SLIDES.map((s, i) => (
            <button key={s.src} type="button" className={i === slide ? 'on' : ''}
              aria-label={`Show photo ${i + 1}: ${s.tag}`} aria-current={i === slide || undefined}
              onClick={() => go(i)} />
          ))}
        </div>
        <button type="button" aria-label="Next photo" onClick={() => go(slide + 1)}>→</button>
      </div>
    </div>
  );
}

export default function StudyPulseApp({ section = 'landing' }) {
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
        <div className="top-context">{s.profile ? <><b>{s.course || 'StudyPulse'}</b><span>{topic || (s.onboarded ? 'Your circle' : 'Getting started')}</span></> : <><b>Welcome</b><span>Finish in a circle</span></>}</div>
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
  function renderMaterialField() {
    return (
      <div className="material-field">
        <label>Notes or past questions</label>
        <textarea rows="5" placeholder="Paste your notes or past questions here."
          value={s.materialText} onChange={e => { up({ materialText: e.target.value, materialSource: 'paste' }); setMaterialMsg(''); }} />
        <div className="material-row">
          <label className="file-btn">Upload text / PDF
            <input type="file" accept=".txt,.md,.pdf,text/plain,application/pdf" hidden
              onChange={e => handleMaterialFile(e.target.files?.[0])} />
          </label>
          <span className="muted small">
            {matStats.words ? `${matStats.words} words${s.materialName ? ` · ${s.materialName}` : ''}` : 'No material yet'}
          </span>
        </div>
        {materialMsg && <p className="material-msg" role="status">{materialMsg}</p>}
      </div>
    );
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

  // ---------- Landing / sign in (no bottom pill, no floating button) ----------
  if (section === 'landing') {
    return (
      <>
        {renderChrome(null, { showNav: false })}
        <div className="wrap landing-wrap">
          <div className="hero landing-hero" id="welcome">
            <div className="hero-grid">
              <div>
                <div className="kicker">Welcome to StudyPulse</div>
                <h1>Study alone is easy to quit.<br /><span className="hl">Finish in a circle.</span></h1>
                <p className="lede">Most students do not fail because notes are missing. They fail because studying alone is lonely, plans ignore tired days, and nobody notices when they stop.</p>
                <p className="lede">StudyPulse fixes that. A short check of your topic and your energy, a small circle of classmates, and one session you can actually finish.</p>
                <div className="hero-actions">
                  <button className="btn lime hero-btn" onClick={() => scrollToId('signin')}>Start free</button>
                  <button className="btn ghost hero-btn" onClick={signInGuest}>Continue as guest</button>
                </div>
                <p className="muted small">No account needed to look around. Your name stays on this device.</p>
              </div>
              <LandingSlideshow />
            </div>
          </div>

          <section id="how">
            <div className="section-no">HOW IT WORKS</div><h2 className="mega">Four steps, one finished session</h2>
            <div className="grid how-grid">
              <div className="card"><div className="step-no">01</div><h3>Diagnostic</h3><p className="muted">Add your course and topic. Answer a few quick questions. Say how your energy, sleep and stress look today. Bring your own notes or past questions.</p></div>
              <div className="card"><div className="step-no">02</div><h3>Circle</h3><p className="muted">Create a room code or join with one. Two to five classmates, same topic. Check in, see who is here, start together.</p></div>
              <div className="card"><div className="step-no">03</div><h3>Session</h3><p className="muted">A session sized for your day, not a fantasy. Learn, practise with feedback, and watch your circle move with you.</p></div>
              <div className="card"><div className="step-no">04</div><h3>Reflect</h3><p className="muted">Write down what still feels fuzzy. That becomes the focus of your next session, so gaps close one by one.</p></div>
            </div>
          </section>

          <section id="features">
            <div className="section-no">WHY IT WORKS</div><h2 className="mega">Built for real student days</h2>
            <div className="grid">
              <div className="card"><h3>A plan that fits today</h3><p className="muted">Low energy means a shorter, lighter session. High stress means a gentler one. The plan explains itself, so you can trust it.</p></div>
              <div className="card"><h3>People who notice</h3><p className="muted">Presence, progress and gentle check-ins. It is harder to quietly disappear when your circle started with you.</p></div>
              <div className="card"><h3>Recovery counts</h3><p className="muted">Sleep and stress change the plan. Rest blocks are scheduled, not earned. Burnout watch keeps the load honest.</p></div>
              <div className="card"><h3>Your own material</h3><p className="muted">Paste notes or past questions, or upload a text PDF. StudyPulse works from what your lecturer actually set.</p></div>
            </div>
            <div className="card dark who-card">
              <div className="kicker" style={{ color: '#a7a7ae' }}>Who it is for</div>
              <h3 className="who-title">University students with big classes, small time and tired evenings.</h3>
              <p style={{ color: '#c9c9cf' }}>If you keep planning four hour sessions and doing none, this is for you. If study groups keep dying after one week, this is for you. Start with one topic, one circle, one finished session.</p>
              <button className="btn lime" onClick={() => scrollToId('signin')}>Create your circle</button>
            </div>
          </section>

          <section id="signin">
            <div className="section-no">START HERE</div><h2 className="mega">Sign in</h2>
            <div className="grid">
              <form className="card" onSubmit={signInLocal}>
                <h3>Continue with name &amp; email</h3>
                <label>Your name</label>
                <input placeholder="e.g. Eghosa" value={signin.name} onChange={e => setSignin({ ...signin, name: e.target.value })} required />
                <label>Email (optional)</label>
                <input type="email" placeholder="you@university.edu" value={signin.email} onChange={e => setSignin({ ...signin, email: e.target.value })} />
                <button className="btn lime" type="submit">Continue with local profile</button>
              </form>
              <div className="card dark">
                <h3>Just looking?</h3>
                <p>Start now. Add your name later if you want.</p>
                <button className="btn lime" onClick={signInGuest}>Continue as guest</button>
                <p className="small" style={{ color: '#bdbdc4' }}><a href="/?demo=true" style={{ color: '#d7fb6e' }}>Demo mode</a></p>
              </div>
            </div>
          </section>
          <footer>StudyPulse · Photos from Pexels</footer>
        </div>
      </>
    );
  }

  // ---------- Diagnostic ----------
  if (section === 'diagnostic') {
    return (
      <>
        {renderChrome(!s.plan
          ? { label: 'Build my plan', sub: !s.course.trim() || !topic ? 'Add course + topic first' : 'Realistic for today', disabled: !s.course.trim() || !topic, onClick: () => { makePlan(); setTimeout(() => scrollToId('onboard-circle'), 350); } }
          : { label: 'Create my circle', sub: 'Get your room code', onClick: createCircle })}
        <div className="wrap app-wrap">
          <div className="hero" style={{ paddingBottom: 28 }}>
            <div className="kicker">Welcome, {s.profile.name.split(' ')[0]}</div>
            <h1>First, your <span className="hl">reality.</span></h1>
            <p className="lede">Tell us what you are studying and how today feels. Then create your circle.</p>
          </div>
          <section id="onboard-diagnose">
            <div className="section-no">STEP 1. DIAGNOSE</div><h2 className="mega">Fast diagnostic</h2>
            <div className="grid">
              <div className="card">
                <label>Course</label>
                <input placeholder="e.g. MTH 101" value={s.course} onChange={e => up({ course: e.target.value })} />
                <label>Topic focus</label>
                <select value={s.topic} onChange={e => up({ topic: e.target.value })}>
                  <option value="">Choose a topic…</option>
                  {TOPICS.map(t => <option key={t}>{t}</option>)}
                </select>
                <label>Or your own topic</label>
                <input placeholder="Any topic you are revising" value={s.customTopic} onChange={e => up({ customTopic: e.target.value })} />
                <label>Explanation style</label>
                <select value={s.style} onChange={e => up({ style: e.target.value })}>
                  <option value="worked-example">Worked example</option>
                  <option value="analogy">Analogy first</option>
                  <option value="step-by-step">Step by step</option>
                  <option value="visual">Visual picture</option>
                </select>
                <label>Calendar constraint (optional)</label>
                <input placeholder="Lectures till 4pm" value={s.calendar} onChange={e => up({ calendar: e.target.value })} />
              </div>
              <div className="card">
                <h3>Quick knowledge check</h3>
                {DIAGNOSTIC.map((q, i) => (
                  <div key={i}>
                    <p className="small"><b>{i + 1}.</b> {q.q}</p>
                    <div className="row">{q.options.map((o, j) => (
                      <button key={j} className={`btn ${s.diagAnswers[i] === j ? 'lime' : 'ghost'}`}
                        onClick={() => up({ diagAnswers: { ...s.diagAnswers, [i]: j } })}>{o}</button>
                    ))}</div>
                  </div>
                ))}
                <p className="muted small">Diagnostic score: {diagScore}/{DIAGNOSTIC.length}</p>
                <SegmentedControl label={`Confidence on ${topic || 'your topic'}`} value={s.confidence} labels={SCALE_LABELS.confidence} onChange={v => up({ confidence: v })} />
              </div>
              <div className="card">
                <h3>How today feels</h3>
                <ConstraintControls s={s} up={up} />
              </div>
            </div>
            <div className="card material-card" style={{ marginTop: 16 }}>
              <h3>Bring your material</h3>
              {renderMaterialField()}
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
            <div className="section-no">STEP 2. CIRCLE</div><h2 className="mega">Create your first circle</h2>
            <p className="sub">Get a room code and share it with your classmates.</p>
            <div className="grid">
              <div className="card lime">
                <h3>New circle</h3>
                <p>Start one for {s.course || 'your course'}, {topic || 'your topic'}. Invite 2 to 4 people.</p>
                <p className="muted small">{s.plan ? 'Ready when you are.' : 'Build your plan first.'}</p>
              </div>
              <div className="card">
                <h3>Join with a code</h3>
                <label>Room code from a classmate</label>
                <input placeholder="e.g. K7QX2M" value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} />
                <button className="btn lime" disabled={!s.plan || !joinCode.trim()} onClick={() => joinCircle()}>Join circle</button>
              </div>
            </div>
          </section>
          <footer>StudyPulse</footer>
        </div>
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

        {/* ---- Today page: greeting, reality, pulse, plan ---- */}
        {tab === 'today' && <>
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

        </>}
        {tab !== 'today' && (
          <div className="page-head">
            <div className="kicker">{s.course || 'Your course'}{topic ? ` · ${topic}` : ''}</div>
            <p className="page-head-note">{tab === 'circle' ? 'Your people, in one place.' : tab === 'session' ? 'One session. Learn, practise, reflect.' : tab === 'board' ? 'What your circle has shared.' : 'Proof that small sessions add up.'}</p>
          </div>
        )}
        {tab === 'today' && (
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
                {renderMaterialField()}
              </div>
            </div>
          </section>
        )}

        {tab === 'circle' && (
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
        )}

        {tab === 'session' && (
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
        )}

        {tab === 'board' && (
          <section>
            <div className="section-no">04. BOARD</div><h2 className="mega">Circle resource board</h2>
            <p className="sub">Share past questions, notes and common mistakes.</p>
            <div className="grid" id="board-add">
              <div className="card">
                <label>I am stuck on</label>
                <input placeholder="The exact point where I got stuck" value={stuck} onChange={e => setStuck(e.target.value)} />
                <label>Add resource</label>
                <select value={resKind} onChange={e => setResKind(e.target.value)}>
                  <option value="past-question">Past question</option>
                  <option value="note">Concise note</option>
                  <option value="pitfall">Common pitfall</option>
                </select>
                <input id="resource-title" style={{ marginTop: 10 }} placeholder="Title / question text" value={resTitle} onChange={e => setResTitle(e.target.value)} />
              </div>
              <div className="card" style={{ gridColumn: 'span 2' }}>
                {resources.length === 0 && (
                  <div className="empty-card">
                    <h3>Board is empty</h3>
                    <p className="muted">Add the first one for {topic || 'your topic'}.</p>
                  </div>
                )}
                {resources.map(r => (
                  <div className="msg" key={r.id}>
                    <span className={`pill ${r.kind === 'stuck' ? 'lime' : ''}`}>{r.kind}</span>
                    <span className="pill">{r.topic}</span>
                    <div><b>{r.title}</b></div>
                    <div className="muted small">by {r.by}</div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {tab === 'progress' && (
          <section>
            <div className="section-no">05. PROGRESS</div><h2 className="mega">Progress that respects the human</h2>
            <p className="sub">Your finished sessions show here.</p>
            {summary.sessions === 0 ? (
              <div className="result-hero" style={{ marginBottom: 16 }}>
                <div className="kicker">No sessions yet</div>
                <div className="big">Your first<br />finish starts here.</div>
                <p style={{ fontSize: 18, maxWidth: 560 }}>Finish one session and your progress will show here.</p>
              </div>
            ) : (
              <div className="result-hero" style={{ marginBottom: 16 }}>
                <div className="kicker">Your result so far</div>
                <div className="big">{summary.sessions} session{summary.sessions === 1 ? '' : 's'}.<br />{summary.streak}-day streak.</div>
                <p style={{ fontSize: 18, maxWidth: 560 }}>Small sessions. Real people. Steady progress.</p>
              </div>
            )}
            <div className="grid">
              <div className="card lime"><div className="big">{summary.sessions}</div><p>Sessions completed</p></div>
              <div className="card"><div className="big">{summary.streak}</div><p>Day streak with your circle</p></div>
              <div className="card">
                <div className="big">{scoreAfter != null && s.scoreBefore != null ? `${gapClosure(s.scoreBefore, scoreAfter)}%` : 'Not yet'}</div>
                <p>Gap closure{scoreAfter != null && s.scoreBefore != null ? ` (${s.scoreBefore}% at first, ${scoreAfter}% latest)` : '. Finish a session to measure it.'}</p>
              </div>
              <div className="card">
                <h3>Energy vs stress</h3>
                {chartData.length === 0 ? (
                  <p className="muted">Finish a session and your chart will show here.</p>
                ) : <>
                  <svg viewBox="0 0 320 130" width="100%" role="img" aria-label="Energy and stress trend chart">
                    {chartData.length > 1 && <polyline points={chartPts('energy')} fill="none" stroke="#171719" strokeWidth="3" />}
                    {chartData.length > 1 && <polyline points={chartPts('stress')} fill="none" stroke="#77777f" strokeWidth="3" strokeDasharray="6 5" />}
                    {chartData.map((d, i) => <g key={i}>
                      <circle cx={20 + i * 46} cy={110 - d.energy * 18} r="4" fill="#171719" />
                      <circle cx={20 + i * 46} cy={110 - d.stress * 18} r="4" fill="#77777f" />
                      <text x={14 + i * 46} y="128" fontSize="11" fill="#77777f">{d.day}</text>
                    </g>)}
                  </svg>
                  <span className="pill dark">Energy</span><span className="pill">Stress</span>
                </>}
                {s.fuzzy && <p className="small" style={{ marginTop: 12 }}>Next focus from your reflection: <b>{s.fuzzy}</b></p>}
              </div>
            </div>
            {summary.sessions > 0 && (
              <div className="card" style={{ marginTop: 16 }}>
                <h3>Session history</h3>
                {[...s.sessionsList].reverse().map(x => (
                  <div className="msg" key={x.id}>
                    <b>{x.topic}</b> <span className="muted small">{new Date(x.at).toLocaleString()} · {x.minutes} min · {x.correct}/{x.answered} correct{x.score != null ? ` · ${x.score}%` : ''}</span>
                    {x.fuzzy && <div className="small">Fuzzy: {x.fuzzy}</div>}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <footer>StudyPulse</footer>
      </div>
    </>
  );
}
