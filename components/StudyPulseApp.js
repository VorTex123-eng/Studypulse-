'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildPlan, nextDifficulty, normalizeCircleIntensity, normalizePlanIntensity, planForServer, planIntensityToCircle, circleIntensityToPlan } from '../lib/plan.js';
import { freshState, progressSummary, makeRoomCode, aggregateSessionsByDay, FUZZY_LIMIT, REFLECTION_LIMIT, clampReflection, resolveCirclePersonalMinutes } from '../lib/state.js';
import { materialStats, extractMaterialFile } from '../lib/material.js';
import { backendAction, backendEnabled, backendMutation, backendQuery, backendUnavailable, cleanBackendError, clearAccountSession, clearGuestIdentity, functionMissing, getAccountSession, getGuestIdentity, hasAccountSession, peekGuestIdentity, isStaleCircleError, setAccountSession, sha256Hex, subscribeBackend } from '../lib/backend.js';
import { accountProfileFrom, guestDisplayName, isGuestDisplayName, normalizeEmail } from '../lib/account.js';
import { accountHref, accountReturnTarget, parseAccountRoute, safeReturnPath } from '../lib/accountRoute.js';
import { mergeMembers, withDisplayStatus } from '../lib/circlePresence.js';
import NotificationIsland from './NotificationIsland.js';
import { aiReady, aiBlockedReason, requestAi, localReflection, localPitfalls } from '../lib/ai.js';
import { buildDiagnosticReport, diagnosticReportForServer, diagnosticSignature } from '../lib/diagnostic.js';
import { mergeServerState as mergeServerStateLib, cleanCircleList } from '../lib/mergeState.js';
import { TEXT_LIMITS, clampText, clampNumber } from '../lib/limits.js';
import { usableQuestion, usableDiagnosticQuestions, diagnosticQuestionsForServer } from '../lib/questions.js';
import { capLocalState, saveLocalState } from '../lib/localState.js';
import { cleanJoinCode, clearPendingJoin, clearPendingSync, enqueuePendingSync, failPendingSync, nextPendingSyncAt, pendingSyncDue, readDeadLetterSync, readPendingJoin, readPendingSync, rememberPendingJoin, removePendingSync, requeuePendingSync } from '../lib/pendingSync.js';
import { sessionFocus } from '../lib/focus.js';
import { circleMaterialStatus } from '../lib/circleMaterial.js';
import { appendSessionOnce, circleCompletionSummary, needsEarlyFinishConfirm, shouldPromptAtTimeUp } from '../lib/circleFinish.js';
import { freshIslandNotifications, notificationLabel, readSeenNotificationIds, rememberSeenNotificationIds } from '../lib/notifications.js';
import { EMAIL_CONFIRMED_DELAY_MS, EMAIL_CONFIRMED_REDIRECT, serverEmailConfirmed, shouldShowEmailConfirmed } from '../lib/emailVerification.js';

const KEY = 'studypulse-v2';
const OLD_KEY = 'studypulse-v1';
const RUNTIME_KEY = 'studypulse-session-runtime';
const MEMBER_KEY = 'studypulse-member-id';
const BOOTED_KEY = 'studypulse-booted';
const ISLAND_SEEN_KEY = 'studypulse-island-seen-v1';
const EMAIL_BANNER_KEY = 'studypulse-email-banner-dismissed-v1';
const SECTION_IDS = ['today', 'circle', 'session', 'board', 'progress'];
const PAGE_TITLES = { landing: 'StudyPulse', account: 'Account | StudyPulse', diagnostic: 'Diagnostic | StudyPulse', today: 'Today | StudyPulse', circle: 'Circle | StudyPulse', session: 'Session | StudyPulse', board: 'Board | StudyPulse', progress: 'Progress | StudyPulse' };

// One loader for every page load: the lime ECG line is the progress bar.
// A faint track shows the full route, the bright line draws across it, and
// a glowing head travels the peaks. Reduced motion gets the full static line.
const BOOT_ECG_PATH = 'M2 36h146l15-19 19 36 15-17h104l15-19 19 36 15-17h104l15-19 19 36 15-17h135';
function BootScreen() {
  return (
    <div className="boot-screen" role="status" aria-label="Loading StudyPulse">
      <div className="boot-mark">
        <div className="logo">Study<i>Pulse</i></div>
        <svg className="boot-ecg" viewBox="0 0 640 72" aria-hidden="true" focusable="false">
          <path className="boot-ecg-track" pathLength="100" d={BOOT_ECG_PATH} />
          <path className="boot-ecg-progress" pathLength="100" d={BOOT_ECG_PATH} />
          <path className="boot-ecg-travel" pathLength="100" d={BOOT_ECG_PATH} />
        </svg>
        <p>Finding your circle…</p>
      </div>
    </div>
  );
}


// Shared shell: state, guards, header, drawer, bottom pill, floating button.
// Static export writes connected HTML files (today.html, circle.html, ...).
// Navigation deliberately loads those .html files; state is persisted first.
export default function StudyPulseApp({ section = 'landing', Page }) {
  const tab = SECTION_IDS.includes(section) ? section : 'today';
  const [s, setS] = useState(freshState);
  const [loaded, setLoaded] = useState(false);
  const [members, setMembers] = useState([]);
  const [messages, setMessages] = useState([]);
  const [serverResources, setServerResources] = useState([]);
  const [msgText, setMsgText] = useState('');
  const [resTitle, setResTitle] = useState('');
  const [resKind, setResKind] = useState('past-question');
  const [stuck, setStuck] = useState('');
  const [timer, setTimer] = useState(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [sessionMode, setSessionMode] = useState('solo');
  const [circleFinished, setCircleFinished] = useState(false);
  const [circleCompletion, setCircleCompletion] = useState(null);
  const [circleTimeUpPrompt, setCircleTimeUpPrompt] = useState(false);
  const [completingSession, setCompletingSession] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [explain, setExplain] = useState('');
  const [explainMode, setExplainMode] = useState('');
  const [explainLoading, setExplainLoading] = useState(false);
  const [stuckBusy, setStuckBusy] = useState(false);
  const [questionMode, setQuestionMode] = useState('');
  const [aiBusy, setAiBusy] = useState('');
  const [aiDiagMsg, setAiDiagMsg] = useState('');
  const [question, setQuestion] = useState(null);
  const [picked, setPicked] = useState(null);
  const [difficulty, setDifficulty] = useState(1);
  const [answered, setAnswered] = useState([]);
  const [correctCount, setCorrectCount] = useState(0);
  const [accountNotice, setAccountNotice] = useState('');
  const [storageNotice, setStorageNotice] = useState('');
  const [syncNotice, setSyncNotice] = useState('');
  const [actionBusy, setActionBusy] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [verifyToken, setVerifyToken] = useState('');
  const [emailBannerDismissed, setEmailBannerDismissed] = useState(false);
  const [emailJustConfirmed, setEmailJustConfirmed] = useState(false);
  const [accountRoute, setAccountRoute] = useState({ mode: 'create', next: '', join: '', resetToken: '', verifyToken: '' });
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [materialMsg, setMaterialMsg] = useState('');
  const [diagnosticSaveMsg, setDiagnosticSaveMsg] = useState('');
  const [boardMsg, setBoardMsg] = useState('');
  const [circleMsg, setCircleMsg] = useState('');
  const [circleData, setCircleData] = useState(null);
  const [backendDown, setBackendDown] = useState(false);
  const [islandQueue, setIslandQueue] = useState([]);
  const seenNotificationsRef = useRef(null);
  const [navOpen, setNavOpen] = useState(false);
  const [booting, setBooting] = useState(true);
  const [runtimeLoaded, setRuntimeLoaded] = useState(false);
  const menuBtnRef = useRef(null);
  const drawerRef = useRef(null);
  const closeBtnRef = useRef(null);
  const memberId = useRef('m-' + Math.random().toString(36).slice(2, 9));
  const intentionalNavRef = useRef('');
  const explainRequestedRef = useRef('');
  const practiceRequestedRef = useRef('');
  const explainKeyRef = useRef('');
  const practiceKeyRef = useRef('');
  const stateRef = useRef(s);
  const timerRef = useRef(null);
  const sessionActiveRef = useRef(false);
  const sessionModeRef = useRef('solo');
  const progressRef = useRef(0);
  const finishedRef = useRef(false);
  const seenCountdownRef = useRef('');
  const handledCountdownRef = useRef('');
  const handledEndedRef = useRef('');
  const completingRef = useRef(false);
  const timeUpHandledRef = useRef('');
  const setupAppliedAtRef = useRef(0);
  const setupEditedAtRef = useRef(0);
  const explainSeqRef = useRef(0);
  const practiceSeqRef = useRef(0);
  const actionBusyRef = useRef(new Set());
  const heartbeatVersionRef = useRef(Date.now());

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const parsedAccountRoute = parseAccountRoute(params);
    const inviteCode = cleanJoinCode(params.get('join')) || parsedAccountRoute.join;
    if (inviteCode.length === 6) { setJoinCode(inviteCode); rememberPendingJoin(inviteCode); }
    else { const pending = readPendingJoin(); if (pending) setJoinCode(pending); }
    setAccountRoute({
      ...parsedAccountRoute,
      join: inviteCode.length === 6 ? inviteCode : readPendingJoin(),
    });
    if (parsedAccountRoute.resetToken) setResetToken(parsedAccountRoute.resetToken);
    if (parsedAccountRoute.verifyToken) setVerifyToken(parsedAccountRoute.verifyToken);
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        // Topic is free text now. Fold any old custom topic into it.
        let merged = capLocalState({ ...freshState(), ...saved, topic: saved.customTopic?.trim() || saved.topic || '', customTopic: '', circles: cleanCircleList(saved.circles || []), circlePersonal: { ...freshState().circlePersonal, ...(saved.circlePersonal || {}) } });
        if (merged.plan) merged.plan = { ...merged.plan, intensity: normalizePlanIntensity(merged.plan.intensity) };
        merged.circlePersonal = {
          ...merged.circlePersonal,
          intensity: normalizeCircleIntensity(merged.circlePersonal.intensity),
          minutesChosen: Number(merged.circlePersonal.minutes) > 0 || Boolean(merged.circlePersonal.minutesChosen),
        };
        if (merged.plan && merged.course?.trim() && merged.topic?.trim()) merged.onboarded = true;
        if (merged.aiDiagnostic && !usableDiagnosticQuestions(merged.aiDiagnostic)) {
          merged.aiDiagnostic = null; merged.aiDiagnosticMode = ''; merged.diagAnswers = {};
          merged.diagSubmittedAt = null; merged.diagReport = null;
        }
        const session = getAccountSession();
        if (merged.profile?.account && !session) {
          // Expired session on a shared phone: private local data goes
          // with it. Signing in again restores the account copy.
          merged = { ...freshState(), lastProfileName: merged.lastProfileName || '', lastProfileEmail: merged.lastProfileEmail || '' };
          clearPendingSync();
          try { localStorage.removeItem(RUNTIME_KEY); localStorage.removeItem(ISLAND_SEEN_KEY); } catch {}
          setAccountNotice('Your session has expired. Sign in again to load your account.');
        } else if (session && merged.profile && normalizeEmail(merged.profile.email) !== normalizeEmail(session.email)) {
          // Session belongs to someone else than the local copy.
          merged = { ...freshState() };
          clearPendingSync();
          try { localStorage.removeItem(RUNTIME_KEY); localStorage.removeItem(ISLAND_SEEN_KEY); } catch {}
          merged.profile = {
            name: session.name || 'Student', email: session.email || '', guest: false,
            account: true, materialSync: false, sessionExpiresAt: session.expiresAt,
            createdAt: Date.now(),
          };
          merged.lastProfileName = merged.profile.name;
          merged.lastProfileEmail = merged.profile.email;
        } else if (session && !merged.profile) {
          merged.profile = {
            name: session.name || 'Student', email: session.email || '', guest: false,
            account: true, materialSync: false, sessionExpiresAt: session.expiresAt,
            createdAt: Date.now(),
          };
          merged.lastProfileName = merged.profile.name;
          merged.lastProfileEmail = merged.profile.email;
        } else if (session && merged.profile?.account) {
          merged.profile = { ...merged.profile, sessionExpiresAt: session.expiresAt };
        }
        setS(merged);
      } else {
        const session = getAccountSession();
        if (session) {
          setS({
            ...freshState(),
            profile: {
              name: session.name || 'Student', email: session.email || '', guest: false,
              account: true, materialSync: false, sessionExpiresAt: session.expiresAt,
              createdAt: Date.now(),
            },
            lastProfileName: session.name || 'Student',
            lastProfileEmail: session.email || '',
          });
        }
      }
    } catch {
      // Malformed local copy: start clean, but a valid account session
      // still restores the account instead of stranding the student.
      try {
        const session = getAccountSession();
        if (session) {
          setS({
            ...freshState(),
            profile: {
              name: session.name || 'Student', email: session.email || '', guest: false,
              account: true, materialSync: false, sessionExpiresAt: session.expiresAt,
              createdAt: Date.now(),
            },
            lastProfileName: session.name || 'Student',
            lastProfileEmail: session.email || '',
          });
        }
        localStorage.removeItem(KEY);
      } catch {}
    }
    try {
      const savedMember = sessionStorage.getItem(MEMBER_KEY);
      if (savedMember) memberId.current = savedMember;
      else sessionStorage.setItem(MEMBER_KEY, memberId.current);
      const runtime = JSON.parse(localStorage.getItem(RUNTIME_KEY) || 'null');
      const runtimeStale = runtime?.timer?.endsAt
        && runtime.timer.pausedLeft == null
        && Date.now() - runtime.timer.endsAt > 4 * 60 * 60 * 1000;
      if (runtimeStale) {
        // A timer from days ago must not hijack account or reset pages
        // by completing itself on load.
        try { localStorage.removeItem(RUNTIME_KEY); } catch {}
      } else if (runtime && !runtime.demo) {
        setTimer(runtime.timer || null);
        setSessionActive(Boolean(runtime.sessionActive));
        setSessionMode(runtime.sessionMode === 'circle' ? 'circle' : 'solo');
        sessionModeRef.current = runtime.sessionMode === 'circle' ? 'circle' : 'solo';
        setCircleFinished(Boolean(runtime.circleFinished));
        finishedRef.current = Boolean(runtime.circleFinished);
        setCircleCompletion(runtime.circleCompletion || null);
        setCircleTimeUpPrompt(Boolean(runtime.circleTimeUpPrompt));
        const staleLoading = runtime.explain === 'Loading your explanation…' || runtime.explainMode === 'Loading';
        setExplain(staleLoading ? '' : (runtime.explain || ''));
        setExplainMode(staleLoading ? '' : (runtime.explainMode || ''));
        setQuestionMode(runtime.questionMode || '');
        setQuestion(usableQuestion(runtime.question));
        setPicked(runtime.picked ?? null);
        setDifficulty(runtime.difficulty || 1);
        setAnswered(runtime.answered || []);
        setCorrectCount(runtime.correctCount || 0);
        explainKeyRef.current = staleLoading ? '' : (runtime.explainKey || '');
        practiceKeyRef.current = runtime.practiceKey || '';
      }
    } catch {}
    setRuntimeLoaded(true);
    setLoaded(true);
  }, []);
  useEffect(() => { if (loaded) persistState(s); }, [s, loaded]);
  useEffect(() => {
    if (!loaded) return undefined;
    seenNotificationsRef.current = readSeenNotificationIds(localStorage);
  }, [loaded]);
  const backendSyncedRef = useRef('');
  // Set when Convex is enabled but unreachable or connection is interrupted. Circle actions then fail honestly and say nothing was sent.
  const backendDownRef = useRef(false);
  // True once a real Convex circle snapshot has arrived. From then on
  // fallback snapshots must never replace the member list.
  const convexSeenRef = useRef(false);
  useEffect(() => {
    if (!loaded || !s.profile || !backendEnabled()) return;
    const syncKey = `${s.profile.name}|${s.profile.email || ''}|${s.profile.guest}|${s.profile.account ? 'account' : 'guest'}|${s.profile.sessionExpiresAt || ''}`;
    if (backendSyncedRef.current === syncKey) return;
    backendSyncedRef.current = syncKey;
    (async () => {
      try {
        await ensureBackendIdentity(s.profile);
        const server = await backendQuery('study:getMyState');
        if (!server) return;
        setS(prev => mergeServerState(prev, server));
      } catch (error) {
        backendSyncedRef.current = '';
        if (!handleRevokedSession(error)) {
          setCircleMsg('Backend sync could not start. Your device copy still works.');
        }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, s.profile]);
  useEffect(() => {
    if (!loaded || !s.profile?.account || s.profile.emailVerified) return;
    try {
      const dismissed = JSON.parse(localStorage.getItem(EMAIL_BANNER_KEY) || 'null');
      setEmailBannerDismissed(Boolean(
        dismissed && dismissed.email === s.profile.email
        && Date.now() - dismissed.at < 24 * 60 * 60 * 1000,
      ));
    } catch { setEmailBannerDismissed(false); }
  }, [loaded, s.profile?.account, s.profile?.email, s.profile?.emailVerified]);
  // Instant confirmation sync: while this account is unverified, listen
  // to the reactive account state. Confirming the link on another
  // device flips emailVerified here with no refresh, so the reminder
  // banner clears on every page. If the subscription cannot start,
  // poll the same query and re-check on focus instead. Unverified use
  // stays fully open; this only watches for the confirmed flip.
  const unverifiedAccountSeenRef = useRef(false);
  const emailConfirmHandledRef = useRef(false);
  useEffect(() => {
    if (loaded && s.profile?.account && !s.profile.emailVerified) {
      unverifiedAccountSeenRef.current = true;
      emailConfirmHandledRef.current = false;
    }
  }, [loaded, s.profile?.account, s.profile?.email, s.profile?.emailVerified]);
  useEffect(() => {
    if (!loaded || !s.profile?.account || s.profile.emailVerified || !backendEnabled() || !hasAccountSession()) return undefined;
    let cancelled = false;
    let unsubscribe = null;
    let pollIv = null;
    const applyServer = (server) => {
      if (cancelled || !serverEmailConfirmed(server, stateRef.current.profile)) return;
      const nextState = {
        ...stateRef.current,
        profile: { ...stateRef.current.profile, emailVerified: true },
      };
      setS(nextState);
      persistState(nextState);
      setEmailBannerDismissed(false);
      try { localStorage.removeItem(EMAIL_BANNER_KEY); } catch {}
    };
    const pollOnce = async () => {
      try { applyServer(await backendQuery('study:getMyState')); } catch {}
    };
    const startPolling = () => {
      if (pollIv) return;
      pollOnce();
      pollIv = setInterval(pollOnce, 3000);
    };
    subscribeBackend('study:getMyState', {}, applyServer, () => startPolling())
      .then(fn => { if (cancelled) fn?.(); else unsubscribe = fn; })
      .catch(() => startPolling());
    const onVisible = () => { if (document.visibilityState === 'visible') pollOnce(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      cancelled = true;
      unsubscribe?.();
      if (pollIv) clearInterval(pollIv);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, s.profile?.account, s.profile?.email, s.profile?.emailVerified]);
  // Account page waiting state: the moment this device sees the flip
  // from unverified to verified (another device confirmed, this device
  // tapped the link, or a stale page caught up), say so plainly, then
  // move to Today. A settings page that loads already verified stays.
  useEffect(() => {
    if (!loaded) return undefined;
    if (shouldShowEmailConfirmed({
      section,
      profile: s.profile,
      wasUnverified: unverifiedAccountSeenRef.current,
      handled: emailConfirmHandledRef.current,
    })) {
      emailConfirmHandledRef.current = true;
      setEmailJustConfirmed(true);
      const t = setTimeout(() => {
        persistState(stateRef.current);
        intentionalNavRef.current = EMAIL_CONFIRMED_REDIRECT;
        window.location.assign(EMAIL_CONFIRMED_REDIRECT);
      }, EMAIL_CONFIRMED_DELAY_MS);
      return () => clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, section, s.profile?.account, s.profile?.emailVerified]);
  useEffect(() => { document.title = PAGE_TITLES[section] || 'StudyPulse'; }, [section]);
  useEffect(() => {
    const onPageShow = (event) => { if (event.persisted) window.location.reload(); };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);
  const routeFor = (id) => `/${id}.html`;
  function persistState(nextState = s) {
    const result = saveLocalState(localStorage, KEY, nextState);
    if (!result.ok) {
      setStorageNotice('This device storage is full, so the newest changes could not be saved here. Export a backup from the side menu, then reset old data.');
    } else if (result.pruned) {
      setStorageNotice('Device storage was nearly full, so older local history was trimmed to keep StudyPulse saving. Export a backup from the side menu if you need the full copy.');
    }
    return result.state;
  }
  function goTab(id, nextState = s) {
    persistState(nextState);
    intentionalNavRef.current = routeFor(id);
    window.location.assign(routeFor(id));
  }
  function replacePage(url) {
    intentionalNavRef.current = url;
    window.location.replace(url);
  }
  // Guards and old hash links. The browser address stays on the actual
  // exported file: /index.html, /diagnostic.html, /today.html, and so on.
  useEffect(() => {
    if (!loaded || intentionalNavRef.current) return;
    const hash = window.location.hash.replace('#', '');
    if (SECTION_IDS.includes(hash) && section !== hash) {
      replacePage(routeFor(hash));
      return;
    }
    const invite = cleanJoinCode(new URLSearchParams(window.location.search).get('join')) || readPendingJoin();
    if (invite.length === 6) rememberPendingJoin(invite);
    if (verifyToken && section !== 'account') {
      replacePage(accountHref({ mode: 'verify', verifyToken, next: accountRoute.next, join: invite }));
      return;
    }
    if (resetToken && section !== 'account') {
      // Old reset emails pointed at index.html#signin. Send them to the
      // dedicated account page without losing invite or return path.
      replacePage(accountHref({ mode: 'reset', resetToken, next: accountRoute.next, join: invite }));
      return;
    }
    if (section === 'landing' && hash === 'signin' && !s.profile) {
      replacePage(accountHref({ mode: 'login', join: invite }));
      return;
    }
    if (section === 'landing' && s.profile) {
      replacePage(routeFor('today'));
    } else if (section === 'diagnostic') {
      if (!s.profile) replacePage(accountHref({ mode: 'login', next: '/diagnostic.html', join: invite }));
    } else if (SECTION_IDS.includes(section)) {
      if (!s.profile) {
        // Invite links must survive account entry: keep the code, land
        // on account.html, and join right after guest/account entry.
        const next = section === 'circle' && invite.length === 6
          ? `/circle.html?join=${invite}`
          : routeFor(section);
        replacePage(accountHref({ mode: invite.length === 6 ? 'create' : 'login', next, join: invite }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, section, s.profile, resetToken, verifyToken, accountRoute.next]);
  // Session runtime survives moving between dedicated route files.
  useEffect(() => {
    if (!loaded || !runtimeLoaded) return;
    try {
      localStorage.setItem(RUNTIME_KEY, JSON.stringify({
        timer, sessionActive, sessionMode, circleFinished, circleCompletion, circleTimeUpPrompt, explain, explainMode, questionMode,
        question, picked, difficulty, answered, correctCount,
        explainKey: explainKeyRef.current, practiceKey: practiceKeyRef.current,
      }));
    } catch {}
  }, [loaded, runtimeLoaded, timer, sessionActive, sessionMode, circleFinished, circleCompletion, circleTimeUpPrompt, explain, explainMode, questionMode, question, picked, difficulty, answered, correctCount]);
  useEffect(() => {
    if (!loaded) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let alreadyBooted = false;
    try { alreadyBooted = sessionStorage.getItem(BOOTED_KEY) === '1'; } catch {}
    const t = setTimeout(() => {
      setBooting(false);
      try { sessionStorage.setItem(BOOTED_KEY, '1'); } catch {}
    }, reduced || alreadyBooted ? 80 : 760);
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
  function resourcesKey() { return `${serverResources.length}-${s.resources.length}`; }
  function closeNav() { setNavOpen(false); setTimeout(() => menuBtnRef.current?.focus(), 40); }
  const up = (patch) => setS(prev => {
    const next = { ...prev, ...patch };
    // Central long-text guard: every field is capped at the server
    // limit no matter which input wrote it.
    if ('course' in patch) next.course = clampText(next.course, TEXT_LIMITS.course);
    if ('topic' in patch) next.topic = clampText(next.topic, TEXT_LIMITS.topic);
    if ('calendar' in patch) next.calendar = clampText(next.calendar, TEXT_LIMITS.calendar);
    if ('checkin' in patch) next.checkin = clampText(next.checkin, TEXT_LIMITS.checkin);
    if ('circleName' in patch) next.circleName = clampText(next.circleName, TEXT_LIMITS.circleName);
    if ('circleCapacity' in patch) next.circleCapacity = clampNumber(next.circleCapacity, 2, 50, 12);
    if ('materialText' in patch) next.materialText = clampText(next.materialText, TEXT_LIMITS.material);
    if ('materialName' in patch) next.materialName = clampText(next.materialName, TEXT_LIMITS.materialName);
    if ('reflection' in patch) next.reflection = clampText(next.reflection, TEXT_LIMITS.reflection);
    if ('fuzzy' in patch) next.fuzzy = clampText(next.fuzzy, TEXT_LIMITS.fuzzy);
    if ('stuckInput' in patch) next.stuckInput = clampText(next.stuckInput, TEXT_LIMITS.stuck);
    if ('intensityChoice' in patch) {
      next.intensityChoice = next.intensityChoice
        ? normalizePlanIntensity(next.intensityChoice, '') : '';
    }
    if ('circlePersonal' in patch && next.circlePersonal) {
      next.circlePersonal = {
        ...next.circlePersonal,
        intensity: normalizeCircleIntensity(next.circlePersonal.intensity),
        materialText: clampText(next.circlePersonal.materialText, TEXT_LIMITS.material),
        materialName: clampText(next.circlePersonal.materialName, TEXT_LIMITS.materialName),
      };
    }
    // Changing what the plan/report were built from invalidates them.
    // A plan for the old topic or a report from old material must
    // never present as current.
    const materialChanged = 'materialText' in patch && next.materialText !== prev.materialText;
    const subjectChanged = (('course' in patch && next.course !== prev.course)
      || ('topic' in patch && next.topic !== prev.topic));
    if (materialChanged || subjectChanged) {
      next.aiDiagnostic = null;
      next.aiDiagnosticMode = '';
      next.diagAnswers = {};
      next.diagSubmittedAt = null;
      next.diagReport = null;
      next.plan = null;
    } else if (['style', 'confidence', 'energy', 'sleep', 'stress', 'timeAvailable', 'calendar', 'intensityChoice']
      .some(key => key in patch && next[key] !== prev[key])) {
      next.plan = null;
    }
    if ('resources' in patch) next.pitfallsSummary = null;
    if ('sessionsList' in patch || 'resources' in patch) return capLocalState(next);
    return next;
  });
  const topic = s.topic.trim();
  const summary = progressSummary(s.sessionsList, s.serverProgress);
  const scoreAfter = summary.latest?.score ?? null;
  const focus = sessionFocus(s);

  function remaining() {
    if (!timer) return 0;
    if (timer.pausedLeft != null) return timer.pausedLeft;
    return Math.max(0, Math.round((timer.endsAt - nowTick) / 1000));
  }
  const rem = remaining();
  const mmss = `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
  const myProgress = timer ? Math.min(100, Math.round((1 - rem / timer.total) * 100)) : 0;
  stateRef.current = s;
  timerRef.current = timer;
  sessionActiveRef.current = sessionActive;
  progressRef.current = myProgress;
  const circleSession = circleData?.circle || null;
  const circleSessionState = !circleSession?.startTogetherAt || circleSession.circleSessionState === 'idle' || circleSession.circleSessionState === 'ended'
    ? 'idle'
    : circleSession.startTogetherAt > nowTick ? 'countdown'
    : nowTick - circleSession.startTogetherAt > 4 * 60 * 60 * 1000 ? 'idle' : 'active';
  const circleCountdown = circleSessionState === 'countdown'
    ? Math.max(0, Math.ceil((circleSession.startTogetherAt - nowTick) / 1000)) : 0;
  const circlePersonal = {
    energy: s.energy || 3,
    intensity: planIntensityToCircle(s.plan?.intensity || 'steady'),
    materialChoice: 'mine', materialText: '', materialName: '', materialSource: '',
    ...(s.circlePersonal || {}),
    // A stored personal value is the choice, with or without the
    // minutesChosen flag older state may lack. Only a missing value
    // follows the solo plan, so a 40 minute circle setup can never
    // silently start as the 10 minute plan.
    minutes: resolveCirclePersonalMinutes(
      // Server setup is the same personal choice restored on this
      // device; prefer it when local state has no value yet.
      Number(s.circlePersonal?.minutes) > 0
        ? s.circlePersonal
        : { minutes: circleData?.me?.setup?.minutes },
      s.plan?.minutes,
      s.timeAvailable,
    ),
    minutesChosen: Number(s.circlePersonal?.minutes) > 0
      || Number(circleData?.me?.setup?.minutes) > 0
      || Boolean(s.circlePersonal?.minutesChosen),
  };
  circlePersonal.intensity = normalizeCircleIntensity(circlePersonal.intensity);
  const sharedMaterialText = circleData?.circle?.sharedMaterialText || '';
  const circleMaterial = circleMaterialStatus({
    choice: circlePersonal.materialChoice,
    ownText: s.materialText || '',
    changedText: circlePersonal.materialText || '',
    sharedText: sharedMaterialText,
    sharedName: circleData?.circle?.sharedMaterialName || '',
    sharedState: circleData?.circle?.sharedMaterialState,
    circleLoaded: Boolean(circleData?.circle),
    backendDown: backendDown || !backendEnabled(),
    aiConsent: Boolean(s.aiConsent),
  });
  const circleMaterialText = circleMaterial.text;
  const circleMaterialName = circlePersonal.materialChoice === 'admin'
    ? (circleData?.circle?.sharedMaterialName || 'Admin material')
    : circlePersonal.materialChoice === 'change' ? (circlePersonal.materialName || 'Changed material') : (s.materialName || 'My material');
  const circleCourse = circleData?.circle?.course || s.course || '';
  const circleTopic = circleData?.circle?.topic || topic || '';
  function effectiveAiState() {
    const inCircle = sessionModeRef.current === 'circle' || section === 'circle';
    if (!inCircle) return s;
    return {
      ...s,
      course: circleCourse,
      topic: circleTopic,
      energy: circlePersonal.energy,
      materialText: circleMaterialText,
      materialName: circleMaterialName,
      plan: { ...(s.plan || {}), minutes: circlePersonal.minutes, intensity: circlePersonal.intensity, difficultyStart: s.plan?.difficultyStart || 1 },
    };
  }
  function effectiveTopic() { return (sessionModeRef.current === 'circle' || section === 'circle') ? circleTopic : topic; }
  function clearStaleCircle(message = 'That circle is no longer active for this account. Join again with a current code.') {
    const nextState = {
      ...stateRef.current, joined: false, circleCode: '', circleName: '', circleNotice: message,
      circles: (stateRef.current.circles || []).filter(circle => circle.code !== stateRef.current.circleCode),
    };
    setS(nextState);
    persistState(nextState);
    convexSeenRef.current = false;
    setCircleData(null); setMembers([]); setMessages([]); setServerResources([]);
    setCircleMsg(message);
  }

  async function circleCall(action, extra = {}, codeOverride) {
    const code = codeOverride || s.circleCode;
    if (!code) return null;
    if (!backendEnabled()) {
      setCircleMsg('Circle sync needs the live backend, which is not configured in this build. Nothing was sent.');
      return null;
    }
    try {
      await ensureBackendIdentity();
      if (action === 'join') return await backendMutation('circles:joinCircle', { code });
      if (action === 'heartbeat') {
        const inCircle = sessionActiveRef.current && sessionModeRef.current === 'circle';
        const paused = inCircle && timerRef.current?.pausedLeft != null && timerRef.current.pausedLeft > 0;
        const result = await backendMutation('circles:heartbeat', {
          code,
          status: finishedRef.current ? 'finished' : paused ? 'paused' : inCircle ? 'focusing' : 'ready',
          topic: clampText((circleData?.circle?.topic || stateRef.current.topic || '').trim(), TEXT_LIMITS.topic),
          progress: finishedRef.current ? 100 : inCircle ? progressRef.current : 0,
          checkin: clampText(stateRef.current.checkin, TEXT_LIMITS.checkin),
          version: ++heartbeatVersionRef.current,
        });
        if (result?.stale) { clearStaleCircle(); return result; }
        if (result?.code && result.code !== stateRef.current.circleCode) up({ circleCode: result.code });
        return result;
      }
      if (action === 'message') return await backendMutation('circles:sendMessage', {
        code,
        kind: extra.kind === 'encouragement' ? 'encourage' : (extra.kind || 'chat'),
        text: clampText(extra.text || '', TEXT_LIMITS.message),
        ...(extra.targetUserId ? { targetUserId: extra.targetUserId } : {}),
      });
      if (action === 'resource') return await backendMutation('board:addResource', {
        code, kind: extra.kind || 'note',
        title: clampText(extra.title || '', TEXT_LIMITS.boardTitle),
        topic: clampText(extra.topic || topic, TEXT_LIMITS.topic),
      });
      return null;
    } catch (error) {
      if (handleRevokedSession(error)) return null;
      if (isStaleCircleError(error)) { clearStaleCircle(); return null; }
      if (backendUnavailable(error)) {
        backendDownRef.current = true; setBackendDown(true);
        // No fallback claiming success real members
        // never see. The action simply did not send.
        if (action !== 'heartbeat') {
          setCircleMsg(functionMissing(error)
            ? 'That circle action needs the updated live backend. Run the Convex sync, then try again. Nothing was sent.'
            : 'Connection interrupted. Nothing was sent. Try again when you are back online.');
        }
        return null;
      }
      setCircleMsg(cleanBackendError(error));
      return null;
    }
  }
  async function markIslandRead(notification) {
    if (!notification?.id || notification.demo || ['circle-deleted','member-removed'].includes(notification.kind) || !backendEnabled() || backendDownRef.current) return;
    const code = notification.code || s.circleCode;
    if (!code) return;
    try {
      await backendMutation('circles:markNotificationRead', { code, notificationId: notification.id });
    } catch (error) {
      // Older deployed functions only support marking the circle read.
      if (backendUnavailable(error)) {
        try { await backendMutation('circles:markNotificationsRead', { code }); } catch {}
      }
    }
  }
  function dismissIsland(notification) {
    setIslandQueue(prev => prev.filter(n => n.id !== notification.id));
    markIslandRead(notification);
  }
  function joinIsland(notification) {
    setIslandQueue(prev => prev.filter(n => n.id !== notification.id));
    markIslandRead(notification);
    if (section !== 'circle') goTab('circle');
  }
  async function circleAction(path, args = {}, success = '') {
    if (!backendEnabled() || backendDownRef.current) { setCircleMsg('This needs the live backend connection. Nothing was sent. Try again when you are back online.'); return null; }
    try {
      await ensureBackendIdentity();
      const result = await backendMutation(path, { code: s.circleCode, ...args });
      if (success) setCircleMsg(success);
      if (result?.code && result.code !== s.circleCode) {
        up({
          circleCode: result.code,
          circles: cleanCircleList((stateRef.current.circles || []).map(circle => (
            circle.code === s.circleCode ? { ...circle, code: result.code } : circle
          ))),
        });
      }
      if (path === 'circles:setMuted' && args.muted) setIslandQueue([]);
      if (path === 'circles:updateCircleSettings') {
        up({
          circleName: args.name ?? stateRef.current.circleName,
          circleCapacity: clampNumber(args.capacity, 2, 50, stateRef.current.circleCapacity || 12),
          circles: cleanCircleList((stateRef.current.circles || []).map(circle => (
            circle.code === s.circleCode
              ? { ...circle, name: args.name ?? circle.name, course: args.course ?? circle.course, topic: args.topic ?? circle.topic, capacity: args.capacity ?? circle.capacity }
              : circle
          ))),
        });
      }
      if (result?.left || result?.deleted) {
        const nextState = {
          ...stateRef.current, joined: false, circleCode: '', circleName: '',
          circles: (stateRef.current.circles || []).filter(circle => circle.code !== s.circleCode),
        };
        setS(nextState); persistState(nextState);
        setCircleData(null); setMembers([]); setMessages([]); setServerResources([]);
        if (sessionModeRef.current === 'circle') { setTimer(null); setSessionActive(false); setSessionMode('solo'); sessionModeRef.current = 'solo'; try { localStorage.removeItem(RUNTIME_KEY); } catch {} }
        finishedRef.current = false; setCircleFinished(false); setCircleCompletion(null); setCircleTimeUpPrompt(false);
        if (section !== 'circle') goTab('circle', nextState);
      }
      return result;
    } catch (error) {
      if (handleRevokedSession(error)) return null;
      if (backendUnavailable(error)) setCircleMsg('This circle action needs the updated live backend. Run the Convex sync, then try again.');
      else if (isStaleCircleError(error)) clearStaleCircle();
      else setCircleMsg(cleanBackendError(error, 'Circle action could not sync just now.'));
      return null;
    }
  }
  useEffect(() => {
    if (!s.joined || !s.circleCode) return;
    let unsubscribe = null;
    let cancelled = false;
    circleCall('heartbeat');
    let pollIv = null;
    const startPolling = () => {
      if (pollIv) return;
      // Retry the real backend only. Snapshot fallbacks made
      // members disappear and claimed messages nobody received.
      pollIv = setInterval(() => circleCall('heartbeat'), 15000);
    };
    if (backendEnabled() && !backendDownRef.current) {
      subscribeBackend('circles:getCircle', { code: s.circleCode, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' }, (d) => {
        if (cancelled || !d) return;
        if (d.deleted || d.removed) {
          const notes = d.notifications || [];
          if (seenNotificationsRef.current === null) seenNotificationsRef.current = readSeenNotificationIds(localStorage);
          const fresh = freshIslandNotifications(notes, seenNotificationsRef.current, { muted: false });
          if (fresh.length) {
            fresh.forEach(n => seenNotificationsRef.current.add(n.id));
            rememberSeenNotificationIds(localStorage, seenNotificationsRef.current);
            setIslandQueue(prev => [...prev, ...fresh.map(n => ({ ...n, code: s.circleCode }))]);
          }
          if (sessionModeRef.current === 'circle') { setTimer(null); setSessionActive(false); setSessionMode('solo'); sessionModeRef.current = 'solo'; }
          finishedRef.current = false; setCircleFinished(false); setCircleCompletion(null); setCircleTimeUpPrompt(false);
          clearStaleCircle(d.deleted ? 'This circle was deleted by the admin.' : 'You were removed from this circle.');
          return;
        }
        if (d.me?.setup?.updatedAt
          && d.me.setup.updatedAt > setupAppliedAtRef.current
          && Date.now() - setupEditedAtRef.current > 3000) {
          // Only a genuinely newer server setup applies, and never
          // over a choice the student just made on this device.
          setupAppliedAtRef.current = d.me.setup.updatedAt;
          const setup = d.me.setup;
          setS(prev => {
            const current = prev.circlePersonal || {};
            const nextPersonal = {
              ...current,
              minutes: setup.minutes ?? current.minutes,
              minutesChosen: setup.minutes ? true : current.minutesChosen,
              energy: setup.energy ?? current.energy,
              intensity: normalizeCircleIntensity(setup.intensity ?? current.intensity),
              materialChoice: setup.materialChoice ?? current.materialChoice,
            };
            if (JSON.stringify(nextPersonal) === JSON.stringify(current)) return prev;
            return { ...prev, circlePersonal: nextPersonal };
          });
        }
        convexSeenRef.current = true;
        if (backendDownRef.current) { backendDownRef.current = false; setBackendDown(false); }
        setMembers(prev => mergeMembers(prev, withDisplayStatus(d.members || []), { authoritative: true, convexSeen: true }));
        setMessages(d.messages || []);
        setServerResources(d.resources || []);
        setCircleData(d);
        if (d.circle?.code && d.circle.code !== stateRef.current.circleCode) up({ circleCode: d.circle.code });
        const notes = d.notifications || [];
        if (seenNotificationsRef.current === null) seenNotificationsRef.current = readSeenNotificationIds(localStorage);
        const fresh = freshIslandNotifications(notes, seenNotificationsRef.current, { muted: Boolean(d.me?.muted) });
        if (fresh.length) {
          fresh.forEach(n => seenNotificationsRef.current.add(n.id));
          rememberSeenNotificationIds(localStorage, seenNotificationsRef.current);
          const queued = fresh.map(n => ({ ...n, code: s.circleCode }));
          setIslandQueue(prev => {
            const ids = new Set(prev.map(n => n.id));
            return [...prev, ...queued.filter(n => !ids.has(n.id))];
          });
          if ('Notification' in window && Notification.permission === 'granted') {
            fresh.forEach(n => {
              try { new Notification('StudyPulse circle', { body: `${notificationLabel(n)}: ${n.text}`, tag: `studypulse-${n.id}` }); } catch {}
            });
          }
        }
      }, (error) => {
        if (backendUnavailable(error)) {
          backendDownRef.current = true; setBackendDown(true);
          setCircleMsg('Connection interrupted. Circle updates will resume when you are back online.');
          startPolling();
        } else if (isStaleCircleError(error)) {
          clearStaleCircle();
        } else {
          setCircleMsg('Circle live sync paused. Your page still works.');
        }
      })
        .then(fn => { if (cancelled) fn?.(); else unsubscribe = fn; })
        .catch((error) => {
          if (backendUnavailable(error)) { backendDownRef.current = true; setBackendDown(true); startPolling(); }
          else if (isStaleCircleError(error)) clearStaleCircle();
          else setCircleMsg('Circle live sync paused. Your page still works.');
        });
      const iv = setInterval(() => circleCall('heartbeat'), 15000);
      const onVisible = () => { if (document.visibilityState === 'visible') circleCall('heartbeat'); };
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('focus', onVisible);
      return () => { cancelled = true; unsubscribe?.(); clearInterval(iv); if (pollIv) clearInterval(pollIv); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', onVisible); };
    }
    startPolling();
    return () => { if (pollIv) clearInterval(pollIv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.joined, s.circleCode]);
  useEffect(() => {
    const iv = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  const diagQuestions = s.aiDiagnostic?.length === 10 ? s.aiDiagnostic : [];
  const diagSubmitted = Boolean(s.diagSubmittedAt && s.diagReport);
  const diagScore = diagSubmitted ? s.diagReport.score : 0;
  const diagAnsweredCount = diagQuestions.filter((q, i) => s.diagAnswers[i] != null).length;
  const diagAnswered = diagSubmitted ? diagQuestions.length : 0;
  const diagnosticClean = Boolean(s.diagnosticSavedAt && s.plan
    && s.diagnosticSavedSignature
    && s.diagnosticSavedSignature === diagnosticSignature(s));
  const diagnosticSaved = Boolean(s.diagnosticSavedAt && s.plan && s.course.trim() && topic);
  function planInputs(state = s) {
    return {
      ...state, topic: state.topic.trim(),
      diagnosticScore: state.diagSubmittedAt && state.diagReport ? state.diagReport.score : null,
      recommendedIntensity: state.diagReport?.recommendation || null,
      intensityChoice: state.intensityChoice || '',
    };
  }
  function submitDiagnostic() {
    if (diagQuestions.length !== 10 || diagAnsweredCount < 10) return;
    const report = buildDiagnosticReport(diagQuestions, s.diagAnswers, s);
    up({ diagReport: report, diagSubmittedAt: Date.now() });
    setAiDiagMsg(`Marked. You scored ${report.correct} of 10. Read your report, choose your intensity, then save.`);
  }
  function changeDiagnosticAnswers() {
    up({ diagSubmittedAt: null, diagReport: null });
    setAiDiagMsg('Answers unlocked. Change them, then submit again.');
  }

  // Account sessions skip guest creation. Guests ensure their device
  // identity row before any backend call, exactly as before.
  async function ensureBackendIdentity(profile = s.profile) {
    if (hasAccountSession()) return null;
    return backendMutation('identity:ensureGuest', {
      name: profile?.name || 'Student',
      email: profile?.email || undefined,
      isGuest: true,
    });
  }

  // Merge account/server state into device state (lib/mergeState.js):
  // sessions union, unsaved local edits beat a stale server copy, and
  // every circle membership is restored for the switcher.
  function mergeServerState(prev, server) {
    return capLocalState(mergeServerStateLib(prev, server));
  }

  // Retry queued sync items on load, when the browser comes back
  // online, and on the backoff timer. Failures count attempts; an
  // item that exhausts them moves to the dead-letter list and the
  // student sees a notice with a manual retry.
  const pendingSyncRunningRef = useRef(false);
  const pendingSyncTimerRef = useRef(null);
  function refreshSyncNotice() {
    const pending = readPendingSync();
    const dead = readDeadLetterSync();
    if (dead.length) {
      setSyncNotice(`${dead.length} saved item${dead.length === 1 ? '' : 's'} could not sync after repeated tries. Your work is still on this device. Tap Retry sync when your connection is back.`);
    } else if (pending.length) {
      const attempts = Math.max(...pending.map(item => Number(item.attempts) || 0));
      setSyncNotice(attempts
        ? `${pending.length} item${pending.length === 1 ? '' : 's'} waiting to sync. StudyPulse will retry by itself, or tap Retry sync now.`
        : '');
    } else {
      setSyncNotice('');
    }
    return { pending, dead };
  }
  function schedulePendingSync() {
    if (pendingSyncTimerRef.current) clearTimeout(pendingSyncTimerRef.current);
    const nextAt = nextPendingSyncAt(readPendingSync());
    if (!nextAt) return;
    pendingSyncTimerRef.current = setTimeout(
      () => flushPendingSync(),
      Math.max(1000, Math.min(nextAt - Date.now(), 30 * 60 * 1000)),
    );
  }
  async function flushPendingSync() {
    if (pendingSyncRunningRef.current || !backendEnabled() || !stateRef.current.profile) {
      refreshSyncNotice();
      return;
    }
    const ownerEmail = normalizeEmail(stateRef.current.profile?.email || '');
    const mismatched = readPendingSync().filter(item => item.ownerEmail
      && normalizeEmail(item.ownerEmail) !== ownerEmail);
    if (mismatched.length) {
      // Queued work from a previous account never flushes under the
      // next student. It is dropped with a notice, not leaked.
      for (const item of mismatched) removePendingSync(item.id);
      setSyncNotice('Queued sync from a previous account on this device was cleared instead of sending it under your account.');
    }
    const due = readPendingSync().filter(item => pendingSyncDue(item));
    if (!due.length) { refreshSyncNotice(); schedulePendingSync(); return; }
    pendingSyncRunningRef.current = true;
    try {
      await ensureBackendIdentity(stateRef.current.profile);
      for (const item of due) {
        try {
          await backendMutation(item.path, item.args);
          removePendingSync(item.id);
          if (item.id === 'diagnostic') setDiagnosticSaveMsg('Diagnostic synced. Your saved plan and report are on the server now.');
          if (item.id.startsWith('session:')) setCircleMsg('Your finished session synced to Progress.');
        } catch (error) {
          failPendingSync(item.id, error);
        }
      }
    } catch (error) {
      // Identity unreachable counts as an attempt for due items too,
      // so an offline phone backs off instead of hammering.
      for (const item of due) failPendingSync(item.id, error);
    }
    pendingSyncRunningRef.current = false;
    refreshSyncNotice();
    schedulePendingSync();
  }
  function retryPendingSync() {
    requeuePendingSync();
    setSyncNotice('Retrying sync now.');
    flushPendingSync();
  }
  useEffect(() => {
    if (!loaded || !s.profile) return undefined;
    flushPendingSync();
    const onOnline = () => flushPendingSync();
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
      if (pendingSyncTimerRef.current) clearTimeout(pendingSyncTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, s.profile]);

  // Invite link landed us on Circle after sign-in: join with the kept
  // code instead of making the student retype it.
  const pendingJoinTriedRef = useRef('');
  useEffect(() => {
    if (!loaded || section !== 'circle' || !s.profile || s.joined) return;
    const pending = cleanJoinCode(new URLSearchParams(window.location.search).get('join'));
    if (!pending || pendingJoinTriedRef.current === pending) return;
    pendingJoinTriedRef.current = pending;
    setJoinCode(pending);
    joinCircle(pending);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, section, s.profile, s.joined]);

  // Shared-phone hygiene: when the person on this device changes, the
  // previous student's guest identity, island-seen list, member id,
  // runtime and queued sync must not carry over.
  function clearDeviceIdentityKeys() {
    clearGuestIdentity();
    clearPendingSync();
    seenNotificationsRef.current = new Set();
    try {
      localStorage.removeItem(ISLAND_SEEN_KEY);
      localStorage.removeItem(RUNTIME_KEY);
      localStorage.removeItem(EMAIL_BANNER_KEY);
      // Per-circle handled markers name the previous student's circles.
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('studypulse-circle-start-')
          || key.startsWith('studypulse-circle-ended-')) {
          localStorage.removeItem(key);
        }
      }
      sessionStorage.removeItem(MEMBER_KEY);
    } catch {}
    memberId.current = 'm-' + Math.random().toString(36).slice(2, 9);
    try { sessionStorage.setItem(MEMBER_KEY, memberId.current); } catch {}
    backendSyncedRef.current = '';
    convexSeenRef.current = false;
    setSyncNotice('');
  }

  // Everything private on screen goes too, not only storage keys.
  function clearPrivateUi() {
    setMembers([]); setMessages([]); setServerResources([]); setCircleData(null);
    setTimer(null); setSessionActive(false); setSessionMode('solo');
    sessionModeRef.current = 'solo';
    setCircleFinished(false); finishedRef.current = false;
    setCircleCompletion(null); setCircleTimeUpPrompt(false);
    setExplain(''); setExplainMode(''); setQuestion(null); setQuestionMode('');
    setPicked(null); setAnswered([]); setCorrectCount(0);
    setMsgText(''); setResTitle(''); setStuck(''); setIslandQueue([]);
    explainRequestedRef.current = ''; practiceRequestedRef.current = '';
    explainKeyRef.current = ''; practiceKeyRef.current = '';
  }

  async function runOnce(key, work) {
    if (actionBusyRef.current.has(key)) return null;
    actionBusyRef.current.add(key);
    setActionBusy(key);
    try { return await work(); }
    finally {
      actionBusyRef.current.delete(key);
      setActionBusy(current => (current === key ? '' : current));
    }
  }

  // A revoked or expired account session is surfaced plainly: clear
  // the private device copy and land on sign in, instead of leaving a
  // signed-in shell whose every action fails.
  function handleRevokedSession(error) {
    if (!stateRef.current.profile?.account) return false;
    if (!/session has expired/i.test(String(error?.message || error || ''))) return false;
    const email = stateRef.current.profile.email || '';
    clearAccountSession();
    clearDeviceIdentityKeys();
    clearPrivateUi();
    const nextState = { ...freshState(), lastProfileEmail: email };
    setS(nextState);
    persistState(nextState);
    setAccountNotice('Your session has expired or was signed out on another device. Sign in again to load your account.');
    if (section !== 'account') {
      intentionalNavRef.current = accountHref({ mode: 'login', next: currentReturnPath(), join: readPendingJoin() });
      window.location.assign(intentionalNavRef.current);
    }
    return true;
  }

  function accountError(error, fallback) {
    if (functionMissing(error)) {
      return new Error('Accounts need the updated live backend. Run the Convex sync, then try again. Guest mode still works.');
    }
    return new Error(cleanBackendError(error, fallback));
  }

  async function applyAccountResult(result, { baseState = s, navigate = true, message = '' } = {}) {
    if (!result?.sessionToken || !result?.user) throw new Error('Account response was incomplete. Try again.');
    setAccountSession({
      token: result.sessionToken,
      expiresAt: result.sessionExpiresAt,
      email: result.user.email,
      name: result.user.name,
    });
    const profile = accountProfileFrom(result.user, result.sessionExpiresAt, baseState.profile || {});
    let nextState = {
      ...baseState,
      profile,
      lastProfileName: profile.name,
      lastProfileEmail: profile.email,
    };
    let note = '';
    try {
      if (profile.materialSync && nextState.materialText) {
        await backendMutation('study:syncMaterialText', {
          name: nextState.materialName || '',
          source: nextState.materialSource === 'upload' ? 'upload' : 'paste',
          text: nextState.materialText.slice(0, 60000),
          contentHash: await sha256Hex(nextState.materialText),
          wordCount: materialStats(nextState.materialText).words,
          charCount: nextState.materialText.length,
        });
      }
      const server = await backendQuery('study:getMyState');
      nextState = mergeServerState(nextState, server);
      nextState.profile = accountProfileFrom(server?.user || result.user, result.sessionExpiresAt, profile);
    } catch {
      note = ' Account is active on this device. Server sync will retry when the backend is reachable.';
    }
    backendSyncedRef.current = '';
    // The account session is the identity now. Drop the guest identity
    // so a later guest on this phone is a new student, not this row.
    clearGuestIdentity();
    setS(nextState);
    persistState(nextState);
    const target = accountReturnTarget({
      next: accountRoute.next,
      join: readPendingJoin() || accountRoute.join,
      joined: nextState.joined,
    });
    if (navigate) {
      intentionalNavRef.current = target;
      window.location.assign(target);
      return `${message}${note}`;
    }
    return {
      message: `${message}${note}`,
      redirectTo: target,
      redirectLabel: target.startsWith('/circle.html') ? 'Continue to your circle' : 'Continue to StudyPulse',
    };
  }

  // Shared-phone guard for every account entry. Local work only ever
  // attaches to the same email, or to a guest upgrade. Anything else
  // prompts, then clears the previous student's local copy instead of
  // merging it into the next account.
  function prepareBaseForAccount(email, actionLabel, { allowGuestUpgrade = false } = {}) {
    const normalized = normalizeEmail(email);
    if (!hasLocalStudyData()) return s;
    if (s.lastProfileEmail && normalizeEmail(s.lastProfileEmail) === normalized) return s;
    const guestWork = !s.lastProfileEmail
      && (s.profile?.guest || isGuestDisplayName(s.lastProfileName));
    if (allowGuestUpgrade && guestWork) return s;
    const owner = s.lastProfileName || s.lastProfileEmail || 'another student';
    if (!window.confirm(`This device has StudyPulse data for ${owner}. ${actionLabel} will clear that local copy. The account data will load instead. Continue?`)) {
      throw new Error('Cancelled. Local data was kept.');
    }
    clearDeviceIdentityKeys();
    clearPrivateUi();
    return freshState();
  }

  async function handleSignUp({ name, email, password, materialSync }) {
    if (!backendEnabled()) throw new Error('Accounts need the live backend, which is not configured in this build. Guest mode still works.');
    const baseState = prepareBaseForAccount(email, 'Creating this account', { allowGuestUpgrade: true });
    try {
      const identity = getGuestIdentity();
      const result = await backendAction('accounts:signUp', {
        guestId: identity.guestId,
        guestToken: identity.guestToken,
        name: clampText(String(name || '').trim(), TEXT_LIMITS.name),
        email: normalizeEmail(email),
        password,
        materialSync,
      });
      const kept = [];
      if (result.preserved?.diagnostic) kept.push('diagnostic');
      if (result.preserved?.circles) kept.push(result.preserved.circles === 1 ? 'circle' : `${result.preserved.circles} circles`);
      if (result.preserved?.sessions) kept.push(`${result.preserved.sessions} finished session${result.preserved.sessions === 1 ? '' : 's'}`);
      const keptMessage = kept.length
        ? `Account created. Kept your ${kept.join(', ')}.`
        : 'Account created. Welcome to StudyPulse.';
      const message = result.verificationEmail?.message
        ? `${keptMessage} ${result.verificationEmail.message}`
        : keptMessage;
      return applyAccountResult(result, { baseState, navigate: false, message });
    } catch (error) {
      throw accountError(error, 'Account could not be created just now. Try again.');
    }
  }

  function hasLocalStudyData(state = s) {
    return Boolean(state.course?.trim() || state.topic?.trim() || state.materialText
      || state.circleCode || state.circles?.length || state.sessionsList?.length
      || state.resources?.length || state.reflection || state.fuzzy
      || state.diagnosticSavedAt);
  }

  async function handleLogIn({ email, password }) {
    if (!backendEnabled()) throw new Error('Accounts need the live backend, which is not configured in this build. Guest mode still works.');
    const normalized = normalizeEmail(email);
    const baseState = prepareBaseForAccount(normalized, `Signing in as ${normalized}`);
    try {
      const result = await backendAction('accounts:logIn', { email: normalized, password });
      return applyAccountResult(result, {
        baseState,
        navigate: true,
        message: `Welcome back, ${(result.user?.name || 'Student').split(' ')[0]}.`,
      });
    } catch (error) {
      throw accountError(error, 'Sign-in could not finish just now. Try again.');
    }
  }

  async function handleForgot({ email }) {
    if (!backendEnabled()) throw new Error('Password reset needs the live backend, which is not configured in this build.');
    try {
      const result = await backendAction('accounts:requestPasswordReset', { email: normalizeEmail(email) });
      return result?.message || 'If an account exists for that email, a reset link is on its way.';
    } catch (error) {
      throw accountError(error, 'Password reset could not start just now. Try again.');
    }
  }

  async function handleReset({ token, password }) {
    if (!backendEnabled()) throw new Error('Password reset needs the live backend, which is not configured in this build.');
    try {
      const result = await backendAction('accounts:resetPassword', { token, password });
      setResetToken('');
      setAccountRoute(prev => ({ ...prev, mode: 'settings', resetToken: '' }));
      const resetEmail = normalizeEmail(result.user?.email);
      const sameOwner = !hasLocalStudyData()
        || (s.lastProfileEmail && normalizeEmail(s.lastProfileEmail) === resetEmail);
      if (!sameOwner) { clearDeviceIdentityKeys(); clearPrivateUi(); }
      const applied = await applyAccountResult(result, {
        baseState: sameOwner ? s : freshState(),
        navigate: false,
        message: 'Password reset. You are signed in. Taking you to StudyPulse…',
      });
      return { ...applied, autoRedirect: true };
    } catch (error) {
      throw accountError(error, 'Password could not be reset just now. Request a new link and try again.');
    }
  }

  async function handleVerifyEmail({ token }) {
    if (!backendEnabled()) throw new Error('Email confirmation needs the live backend, which is not configured in this build.');
    try {
      const result = await backendAction('accounts:verifyEmail', { token });
      setVerifyToken('');
      setAccountRoute(prev => ({ ...prev, mode: s.profile?.account ? 'settings' : 'login', verifyToken: '' }));
      try {
        window.history.replaceState(null, '', accountHref({
          mode: s.profile?.account ? 'settings' : 'login',
          next: accountRoute.next,
          join: readPendingJoin() || accountRoute.join,
        }));
      } catch {}
      if (s.profile?.account && result.user?.email === s.profile.email) {
        const nextState = { ...s, profile: { ...s.profile, emailVerified: true } };
        setS(nextState);
        persistState(nextState);
      }
      return {
        message: result?.message || 'Email confirmed. Thanks, your account is fully set up.',
        redirectTo: s.profile?.account
          ? accountReturnTarget({ next: accountRoute.next, join: readPendingJoin() || accountRoute.join, joined: s.joined })
          : accountHref({ mode: 'login', next: accountRoute.next, join: readPendingJoin() || accountRoute.join }),
        redirectLabel: s.profile?.account ? 'Continue to StudyPulse' : 'Sign in',
      };
    } catch (error) {
      throw accountError(error, 'That confirmation link could not be used. Sign in and ask for a new one.');
    }
  }

  async function handleResendVerification() {
    const session = getAccountSession();
    if (!session) throw new Error('Your session has expired. Sign in again.');
    try {
      const result = await backendAction('accounts:resendVerificationEmail', {
        sessionToken: session.token,
      });
      if (result?.alreadyVerified && s.profile?.account) {
        const nextState = { ...s, profile: { ...s.profile, emailVerified: true } };
        setS(nextState);
        persistState(nextState);
      }
      return result?.message || 'Confirmation email sent. It expires in 24 hours.';
    } catch (error) {
      throw accountError(error, 'Confirmation email could not be sent just now. Try again later.');
    }
  }

  async function handleToggleMaterialSync(materialSync) {
    try {
      await backendMutation('accounts:setMaterialSync', { materialSync });
      let note = materialSync
        ? 'Material sync is on. Your material will follow your account.'
        : 'Material sync is off. Synced material text was removed from your account.';
      if (materialSync && s.materialText) {
        await backendMutation('study:syncMaterialText', {
          name: clampText(s.materialName || '', TEXT_LIMITS.materialName),
          source: s.materialSource === 'upload' ? 'upload' : 'paste',
          text: s.materialText.slice(0, 60000),
          contentHash: await sha256Hex(s.materialText),
          wordCount: materialStats(s.materialText).words,
          charCount: s.materialText.length,
        });
        note = 'Material sync is on. Current material saved to your account.';
      }
      const nextState = { ...s, profile: { ...s.profile, materialSync } };
      setS(nextState);
      persistState(nextState);
      return note;
    } catch (error) {
      throw accountError(error, 'Material sync could not change just now. Try again.');
    }
  }

  async function handleChangePassword({ currentPassword, newPassword }) {
    const session = getAccountSession();
    if (!session) throw new Error('Your session has expired. Sign in again.');
    try {
      const result = await backendAction('accounts:changePassword', {
        sessionToken: session.token,
        currentPassword,
        newPassword,
      });
      return result?.message || 'Password changed. Other devices were signed out.';
    } catch (error) {
      throw accountError(error, 'Password could not be changed just now. Try again.');
    }
  }

  async function handleDeleteAccount({ password }) {
    const session = getAccountSession();
    if (!session) throw new Error('Your session has expired. Sign in again.');
    try {
      await backendAction('accounts:deleteAccount', {
        sessionToken: session.token,
        password,
      });
    } catch (error) {
      if (functionMissing(error)) {
        throw new Error('Account deletion needs the updated live backend. Run the Convex sync, then try again. Nothing was deleted.');
      }
      throw accountError(error, 'Account could not be deleted just now. Nothing was deleted. Try again.');
    }
    // Server data is gone. Clear this device fully and land on the
    // landing page signed out, with no local copy left behind.
    clearAccountSession();
    clearDeviceIdentityKeys();
    clearPendingJoin();
    try {
      localStorage.removeItem(KEY);
      localStorage.removeItem(OLD_KEY);
      localStorage.removeItem(EMAIL_BANNER_KEY);
      localStorage.removeItem(RUNTIME_KEY);
      localStorage.removeItem(ISLAND_SEEN_KEY);
    } catch {}
    setS(freshState());
    setMembers([]); setMessages([]); setServerResources([]); setCircleData(null);
    setTimer(null); setSessionActive(false); setSessionMode('solo'); sessionModeRef.current = 'solo';
    setCircleFinished(false); finishedRef.current = false; setCircleCompletion(null); setCircleTimeUpPrompt(false);
    setNavOpen(false);
    intentionalNavRef.current = '/index.html';
    window.location.assign('/index.html');
    return 'Account deleted. Your StudyPulse data is gone.';
  }

  function signInGuest() {
    const namedData = s.lastProfileName && !isGuestDisplayName(s.lastProfileName);
    if (namedData && !window.confirm(`This device has StudyPulse data for ${s.lastProfileName}. Continuing as guest will clear that local data. Continue?`)) return;
    // A previous guest's work on a shared phone must not silently
    // become the next student's. Ask: same student returning, or new?
    let returning = !namedData;
    if (returning && hasLocalStudyData()) {
      returning = window.confirm('This device has guest StudyPulse data from before. Tap OK if you are the same student continuing. Tap Cancel to start fresh as a new student and clear that guest data.');
    }
    if (!returning) { clearDeviceIdentityKeys(); clearPrivateUi(); }
    // Unique, stable guest name so circle members can tell guests
    // apart. A returning guest keeps theirs; a new student gets a new
    // suffix from their fresh guest identity.
    const keptName = returning && isGuestDisplayName(s.profile?.name)
      ? s.profile.name
      : returning && isGuestDisplayName(s.lastProfileName) && s.lastProfileName !== 'Guest student'
        ? s.lastProfileName
        : guestDisplayName(getGuestIdentity().guestId);
    const profile = { name: keptName, email: '', guest: true, account: false, createdAt: s.profile?.createdAt || Date.now() };
    const nextState = returning
      ? { ...s, profile, lastProfileName: keptName, lastProfileEmail: '' }
      : { ...freshState(), profile, lastProfileName: keptName, lastProfileEmail: '' };
    setS(nextState);
    persistState(nextState);
    intentionalNavRef.current = accountReturnTarget({
      next: accountRoute.next,
      join: readPendingJoin() || accountRoute.join,
      joined: nextState.joined,
    });
    window.location.assign(intentionalNavRef.current);
  }
  async function signOut() {
    setNavOpen(false);
    if (hasAccountSession()) {
      try { await backendMutation('accounts:logout', {}); } catch {}
      clearAccountSession();
    }
    // Sign out clears the private local copy on this device. Account
    // data stays on the server and loads again at sign in; nothing of
    // this student is left for the next person on a shared phone.
    clearDeviceIdentityKeys();
    clearPrivateUi();
    const nextState = freshState();
    setS(nextState);
    try { localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY); } catch {}
    persistState(nextState);
    if (section === 'account') {
      setAccountNotice('Signed out. This device copy was cleared. Sign in again to load your account.');
      setAccountRoute(prev => ({ ...prev, mode: 'login', resetToken: '' }));
      try {
        window.history.replaceState(null, '', accountHref({
          mode: 'login',
          next: accountRoute.next,
          join: readPendingJoin() || accountRoute.join,
        }));
      } catch {}
      return;
    }
    intentionalNavRef.current = '/index.html';
    window.location.assign('/index.html');
  }
  async function resetAll() {
    const account = Boolean(s.profile?.account);
    if (!window.confirm(account
      ? 'Reset this device? Your local StudyPulse data will be cleared and this device will be signed out. Your account and its saved server data stay. This cannot be undone on this device.'
      : 'Reset profile and all data on this device? Guest diagnostic, material, circle and progress stored here will be cleared. This cannot be undone.')) return;
    setNavOpen(false);
    if (hasAccountSession()) {
      // Revoke the session server side too, not only on this device.
      try { await backendMutation('accounts:logout', {}); } catch {}
    }
    clearAccountSession();
    clearDeviceIdentityKeys();
    clearPendingJoin();
    try {
      localStorage.removeItem(KEY); localStorage.removeItem(OLD_KEY);
    } catch {}
    setS(freshState());
    setMembers([]); setMessages([]); setServerResources([]); setCircleData(null); setTimer(null); setSessionActive(false); setSessionMode('solo'); sessionModeRef.current='solo'; setCircleFinished(false); finishedRef.current = false; setCircleCompletion(null); setCircleTimeUpPrompt(false);
    setExplain(''); setQuestion(null); setAnswered([]); setCorrectCount(0);
    try { localStorage.removeItem(RUNTIME_KEY); } catch {}
    intentionalNavRef.current = '/index.html';
    window.location.assign('/index.html');
  }
  function makePlan() {
    if (!s.course.trim() || !topic) {
      persistState();
      intentionalNavRef.current = '/diagnostic.html';
      window.location.assign('/diagnostic.html');
      return;
    }
    const plan = buildPlan(planInputs());
    const before = diagSubmitted ? s.diagReport.score : s.confidence * 20;
    up({ plan, scoreBefore: before });
    setDifficulty(plan.difficultyStart);
  }
  async function generateDiagnostic() {
    if (!aiReady(s)) { setAiDiagMsg(aiBlockedReason(s)); return; }
    setAiBusy('diagnostic'); setAiDiagMsg('Reading your material and making 10 questions…');
    const result = await requestAi('diagnostic', s, { topic });
    setAiBusy('');
    const questions = result.ok ? usableDiagnosticQuestions(result.data.questions) : null;
    if (questions) {
      up({ aiDiagnostic: questions, aiDiagnosticMode: '10 AI questions from your material', diagAnswers: {}, diagSubmittedAt: null, diagReport: null });
      setAiDiagMsg('10 questions made from your material. Answer all 10, then submit.');
    } else if (result.ok && result.data.insufficient) {
      setAiDiagMsg(`Your material does not cover enough yet: ${result.data.reason} Add more material, then tap Make 10 questions again.`);
    } else if (result.ok) {
      // Empty or malformed AI output: keep any questions already here
      // and say plainly that tapping again retries.
      setAiDiagMsg('AI returned empty or broken questions, so nothing was loaded. Tap Make 10 questions to try again.');
    } else {
      setAiDiagMsg('AI unavailable right now. No preset questions were loaded. Tap Make 10 questions to try again when AI is back.');
    }
  }
  async function analyseReflection() {
    if (!s.aiConsent) {
      up({ reflectionAnalysis: { ...localReflection(s), mode: 'AI unavailable · local reflection' } });
      return;
    }
    setAiBusy('reflection');
    const totalQ = answered.length;
    const score = totalQ ? Math.round((correctCount / totalQ) * 100) : null;
    const result = await requestAi('reflection', effectiveAiState(), {
      topic: effectiveTopic(), reflection: s.reflection, fuzzy: s.fuzzy, score,
    });
    setAiBusy('');
    if (result.ok && String(result.data.analysis || '').trim()) {
      up({ reflectionAnalysis: { analysis: String(result.data.analysis).slice(0, 2000), nextFocus: String(result.data.nextFocus || '').slice(0, 300), encouragement: String(result.data.encouragement || '').slice(0, 300), mode: 'AI reflection' } });
    } else {
      up({ reflectionAnalysis: { ...localReflection(s, score), mode: 'AI unavailable · local reflection' } });
    }
  }
  async function saveDiagnosticInner() {
    const savedAt = Date.now();
    const missing = [];
    if (!s.course.trim()) missing.push('course');
    if (!topic) missing.push('topic');
    const complete = missing.length === 0;
    const plan = complete ? buildPlan(planInputs()) : s.plan;
    const before = diagSubmitted ? s.diagReport.score : s.confidence * 20;
    const nextState = {
      ...s,
      diagnosticSavedAt: savedAt,
      plan,
      onboarded: complete ? true : s.onboarded,
      scoreBefore: complete ? before : s.scoreBefore,
    };
    nextState.diagnosticSavedSignature = diagnosticSignature(nextState);
    setS(nextState);
    persistState(nextState);
    if (complete) setDifficulty(plan.difficultyStart);
    const time = new Date(savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const words = materialStats(s.materialText).words;
    const summary = `Course: ${s.course.trim() || 'not added yet'}. Topic: ${topic || 'not added yet'}. Material: ${words} word${words === 1 ? '' : 's'}.`;
    let savedWhere = 'on this device';
    if (backendEnabled() && s.profile) {
      const serverPlan = planForServer(plan);
      const serverQuestions = diagnosticQuestionsForServer(s.aiDiagnostic);
      const serverReport = diagnosticReportForServer(s.diagReport, s);
      const diagnosticArgs = {
        clientSavedAt: savedAt,
        course: clampText(s.course, TEXT_LIMITS.course), topic: clampText(topic, TEXT_LIMITS.topic), customTopic: '', style: clampText(s.style, 60),
        confidence: clampNumber(s.confidence, 1, 5, 3), energy: clampNumber(s.energy, 1, 5, 3), sleep: clampNumber(s.sleep, 0, 24, 7), stress: clampNumber(s.stress, 1, 5, 3),
        timeAvailable: clampNumber(s.timeAvailable, 1, 720, 30), calendar: clampText(s.calendar, TEXT_LIMITS.calendar),
        answers: Object.fromEntries(Object.entries(s.diagAnswers).map(([k, value]) => [String(k), Number(value)])),
        ...(nextState.scoreBefore != null ? { scoreBefore: nextState.scoreBefore } : {}),
        ...(serverPlan ? { plan: serverPlan } : {}),
        // Persist the report itself so a second phone, and this phone
        // after merging server state, keep questions, score and weak
        // topics instead of wiping them.
        ...(serverQuestions ? { aiQuestions: serverQuestions } : {}),
        ...(serverReport ? { diagReport: serverReport } : {}),
        ...(s.diagSubmittedAt ? { diagSubmittedAt: s.diagSubmittedAt } : {}),
        ...(s.intensityChoice ? { intensityChoice: normalizePlanIntensity(s.intensityChoice, '') } : {}),
        material: {
          name: s.materialName || '', source: s.materialText ? (s.materialSource === 'upload' ? 'upload' : 'paste') : 'none',
          wordCount: words, charCount: s.materialText.length, contentHash: await sha256Hex(s.materialText),
          ...(s.profile.account && s.profile.materialSync && s.materialText
            ? { text: s.materialText.slice(0, 60000) }
            : {}),
        },
      };
      try {
        await ensureBackendIdentity();
        const result = await backendMutation('study:saveDiagnostic', diagnosticArgs);
        removePendingSync('diagnostic');
        // Store the server stamp so the next merge does not treat our
        // own save as a newer diagnostic and clear the report.
        if (result?.savedAt) {
          nextState.diagnosticSavedAt = result.savedAt;
          nextState.diagnosticSavedSignature = diagnosticSignature(nextState);
          setS(nextState);
          persistState(nextState);
        }
        savedWhere = 'and synced';
      } catch (error) {
        enqueuePendingSync({ id: 'diagnostic', path: 'study:saveDiagnostic', args: diagnosticArgs, ownerEmail: s.profile?.email || '' });
        failPendingSync('diagnostic', error);
        refreshSyncNotice();
        savedWhere = 'on this device. Backend sync is queued and will retry by itself';
      }
    }
    setDiagnosticSaveMsg(complete
      ? `Saved at ${time} ${savedWhere}. ${summary} Your plan is built: ${plan.minutes} min, ${plan.intensity}.`
      : `Saved at ${time} ${savedWhere}. ${summary} Add your ${missing.join(' and ')} to build your plan.`);
    return nextState;
  }
  async function createCircleInner() {
    let code = makeRoomCode();
    if (backendEnabled() && !backendDownRef.current) {
      let created = false;
      for (let attempt = 0; attempt < 4 && !created; attempt++) {
        try {
          await ensureBackendIdentity();
          await backendMutation('circles:createCircle', {
            code, course: clampText(s.course || '', TEXT_LIMITS.course), topic: clampText(topic || '', TEXT_LIMITS.topic),
            sharedTargetMinutes: clampNumber(s.plan?.minutes || s.timeAvailable || 25, 1, 480, 25),
            intensity: planIntensityToCircle(s.plan?.intensity || 'steady'),
            name: clampText(s.circleName || '', TEXT_LIMITS.circleName),
            capacity: clampNumber(s.circleCapacity, 2, 50, 12),
          });
          created = true;
        } catch (error) {
          if (String(error?.message || '').includes('already in use')) { code = makeRoomCode(); continue; }
          if (backendUnavailable(error)) {
            backendDownRef.current = true; setBackendDown(true);
            setCircleMsg('Connection interrupted. The circle was not created. Try again when you are back online.');
            return;
          }
          setCircleMsg(cleanBackendError(error, 'Circle could not be created just now. Try again.'));
          return;
        }
      }
      if (!created) { setCircleMsg('Circle could not be created just now. Try again.'); return; }
    }
    const entry = {
      code, name: s.circleName || '', course: s.course || '', topic,
      capacity: clampNumber(s.circleCapacity, 2, 50, 12), role: 'owner', isAdmin: true,
      personal: { minutes: circlePersonal.minutes, energy: circlePersonal.energy, intensity: circlePersonal.intensity, materialChoice: circlePersonal.materialChoice },
      joinedAt: Date.now(),
    };
    const nextState = {
      ...s, circleCode: code, joined: true, onboarded: true,
      circles: cleanCircleList([entry, ...(s.circles || [])]),
    };
    setS(nextState);
    goTab('circle', nextState);
  }
  async function joinCircleInner(codeInput) {
    const code = String(codeInput || joinCode || s.circleCode).toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) { setCircleMsg('Room codes are 6 characters. Check the code and try again.'); return; }
    setCircleMsg('');
    if (backendEnabled() && !backendDownRef.current) {
      try {
        await ensureBackendIdentity();
        await backendMutation('circles:joinCircle', { code });
      } catch (error) {
        if (backendUnavailable(error)) {
          backendDownRef.current = true; setBackendDown(true);
          setCircleMsg('Connection interrupted. You have not joined yet. Try again when you are back online.');
          return;
        } else {
          setCircleMsg(cleanBackendError(error, 'Circle code was not found. Check it and try again.'));
          return;
        }
      }
    }
    clearPendingJoin();
    const known = (stateRef.current.circles || []).find(circle => circle.code === code);
    const nextState = {
      ...stateRef.current, circleCode: code, joined: true, onboarded: true,
      circleName: known?.name || stateRef.current.circleName,
      circles: cleanCircleList([
        known || { code, name: '', course: '', topic: '', capacity: 12, role: 'member', isAdmin: false, personal: {}, joinedAt: Date.now() },
        ...(stateRef.current.circles || []),
      ]),
    };
    setS(nextState);
    goTab('circle', nextState);
  }
  // Switch between restored circles without losing the others.
  function switchCircle(codeInput) {
    const code = cleanJoinCode(codeInput);
    const target = (s.circles || []).find(circle => circle.code === code);
    if (!target || code === s.circleCode) return;
    if (sessionActive && sessionModeRef.current === 'circle') {
      setCircleMsg('Finish or end your circle session before switching circles.');
      return;
    }
    const nextState = {
      ...s,
      circleCode: code,
      joined: true,
      circleName: target.name || '',
      circleCapacity: target.capacity || 12,
      circlePersonal: {
        ...s.circlePersonal,
        ...(target.personal?.minutes ? { minutes: target.personal.minutes, minutesChosen: true } : {}),
        ...(target.personal?.energy ? { energy: target.personal.energy } : {}),
        ...(target.personal?.intensity ? { intensity: normalizeCircleIntensity(target.personal.intensity) } : {}),
        ...(target.personal?.materialChoice ? { materialChoice: target.personal.materialChoice } : {}),
      },
    };
    convexSeenRef.current = false;
    setCircleData(null); setMembers([]); setMessages([]); setServerResources([]);
    setCircleFinished(false); finishedRef.current = false;
    setCircleCompletion(null); setCircleTimeUpPrompt(false);
    setS(nextState);
    persistState(nextState);
    setCircleMsg(`Switched to ${target.name || `circle ${code}`}.`);
    if (section !== 'circle') goTab('circle', nextState);
  }
  const createCircle = () => runOnce('create-circle', createCircleInner);
  const joinCircle = (code) => runOnce('join-circle', () => joinCircleInner(code));
  const saveDiagnostic = () => runOnce('save-diagnostic', saveDiagnosticInner);
  const addResource = () => runOnce('add-resource', addResourceInner);
  const askCircle = () => runOnce('ask-circle', askCircleInner);
  const endCircleSessionForEveryone = () => runOnce('end-circle', endCircleSessionForEveryoneInner);
  const leaveCircleFromSummary = () => runOnce('leave-circle', leaveCircleFromSummaryInner);
  function startSession() {
    if (sessionActive && sessionModeRef.current === 'circle') { if (section !== 'circle') goTab('circle'); return; }
    finishedRef.current = false; setCircleFinished(false); setCircleCompletion(null); setCircleTimeUpPrompt(false);
    if (sessionActive) { if (section !== 'session') goTab('session'); return; }
    if (!s.plan) { goTab('diagnostic'); return; }
    const total = s.plan.minutes * 60;
    const nextTimer = { endsAt: Date.now() + total * 1000, total, pausedLeft: null, sessionId: 'sess-' + Date.now() };
    const startDifficulty = s.plan?.difficultyStart || 1;
    const firstQuestion = null;
    setTimer(nextTimer);
    setSessionActive(true);
    setSessionMode('solo'); sessionModeRef.current = 'solo';
    setAnswered([]); setCorrectCount(0);
    setDifficulty(startDifficulty);
    const keepExplain = explain && explainKeyRef.current === sessionContentKey();
    const keepQuestion = question && practiceKeyRef.current === sessionContentKey();
    setQuestion(keepQuestion ? question : firstQuestion); setPicked(null);
    if (!keepExplain) { setExplain(''); setExplainMode(''); explainRequestedRef.current = ''; }
    if (!keepQuestion) { setQuestionMode(''); practiceRequestedRef.current = ''; }
    // A new session starts with a clean reflection trail.
    const nextState = { ...s, reflection: '', fuzzy: '', reflectionAnalysis: null, stuckInput: '', stuckAnswer: null, stuckMsg: '' };
    setS(nextState);
    try {
      localStorage.setItem(RUNTIME_KEY, JSON.stringify({
        timer: nextTimer, sessionActive: true, sessionMode: 'solo', circleFinished: false, circleCompletion: null, circleTimeUpPrompt: false,
        explain: keepExplain ? explain : '', explainMode: keepExplain ? explainMode : '',
        questionMode: keepQuestion ? questionMode : '',
        question: keepQuestion ? question : firstQuestion, picked: null,
        difficulty: startDifficulty, answered: [], correctCount: 0,
        explainKey: explainKeyRef.current, practiceKey: practiceKeyRef.current,
      }));
    } catch {}
    if (section !== 'session') goTab('session', nextState);
    else { persistState(nextState); setCircleMsg(''); }
    circleCall('heartbeat');
  }
  async function updateCirclePersonal(patch) {
    const nextPersonal = {
      ...circlePersonal, ...patch,
      ...(patch.minutes ? { minutes: clampNumber(patch.minutes, 1, 480, 25), minutesChosen: true } : {}),
      ...(patch.energy ? { energy: clampNumber(patch.energy, 1, 5, 3) } : {}),
      intensity: normalizeCircleIntensity(patch.intensity || circlePersonal.intensity),
      materialChoice: ['mine', 'admin', 'change'].includes(patch.materialChoice || circlePersonal.materialChoice)
        ? (patch.materialChoice || circlePersonal.materialChoice) : 'mine',
    };
    setupEditedAtRef.current = Date.now();
    up({ circlePersonal: nextPersonal });
    if (!s.joined || !s.circleCode) return;
    if (!backendEnabled()) { setCircleMsg('Choice saved on this device. Circle sync is unavailable until the updated backend is synced.'); return; }
    try {
      await ensureBackendIdentity();
      await backendMutation('circles:updateMyCircleSetup', {
        code: s.circleCode,
        minutes: clampNumber(nextPersonal.minutes, 1, 480, 25),
        energy: clampNumber(nextPersonal.energy, 1, 5, 3),
        intensity: normalizeCircleIntensity(nextPersonal.intensity),
        materialChoice: nextPersonal.materialChoice || 'mine',
      });
    } catch (error) {
      if (backendUnavailable(error)) { setCircleMsg('Choice saved on this device. Circle sync is unavailable until the updated backend is synced.'); }
      else setCircleMsg(cleanBackendError(error, 'Personal circle setup could not sync just now.'));
    }
  }
  async function handleCircleMaterialFile(file) {
    if (!file) return;
    try {
      const got = await extractMaterialFile(file);
      up({ circlePersonal: { ...circlePersonal, materialChoice: 'change', materialText: got.text, materialName: got.name, materialSource: 'upload' } });
      setCircleMsg(`Changed material saved on this device. ${got.words} words ready.${got.truncated ? ' Long document, first 60,000 characters kept.' : ''}`);
    } catch (err) {
      setCircleMsg(err?.message || 'Could not read that file. Paste the text instead.');
    }
  }
  function startCircleSession() {
    if (sessionActive && sessionModeRef.current === 'circle') {
      if (section !== 'circle') goTab('circle');
      return;
    }
    finishedRef.current = false; setCircleFinished(false); setCircleCompletion(null); setCircleTimeUpPrompt(false);
    timeUpHandledRef.current = '';
    const minutes = Math.max(1, Math.min(480, Number(circlePersonal.minutes) || 25));
    const total = minutes * 60;
    const nextTimer = { endsAt: Date.now() + total * 1000, total, pausedLeft: null, sessionId: 'sess-' + Date.now() };
    const startDifficulty = circlePersonal.intensity === 'deep' ? 2 : 1;
    setTimer(nextTimer);
    setSessionActive(true);
    setSessionMode('circle'); sessionModeRef.current = 'circle';
    setAnswered([]); setCorrectCount(0); setPicked(null);
    setDifficulty(startDifficulty);
    setExplain(''); setExplainMode(''); explainRequestedRef.current = ''; explainKeyRef.current = '';
    setQuestion(null); setQuestionMode(''); practiceRequestedRef.current = ''; practiceKeyRef.current = '';
    const nextState = {
      ...s, reflection: '', fuzzy: '', reflectionAnalysis: null,
      stuckAnswer: null, stuckMsg: '',
    };
    setS(nextState);
    try {
      localStorage.setItem(RUNTIME_KEY, JSON.stringify({
        timer: nextTimer, sessionActive: true, sessionMode: 'circle', circleFinished: false, circleCompletion: null, circleTimeUpPrompt: false,
        explain: '', explainMode: '', questionMode: '', question: null, picked: null,
        difficulty: startDifficulty, answered: [], correctCount: 0, explainKey: '', practiceKey: '',
      }));
    } catch {}
    if (section !== 'circle') goTab('circle', nextState);
    else {
      persistState(nextState);
      setTimeout(() => document.getElementById('circle-session-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    }
    setTimeout(() => circleCall('heartbeat'), 50);
  }
  function sessionContentKey() {
    const aiState = effectiveAiState();
    return `${sessionModeRef.current}|${section}|${aiState.course}|${effectiveTopic()}|${s.style}|${s.diagnosticSavedAt || ''}|${circlePersonal.materialChoice}|${circleData?.circle?.sharedMaterialAt || ''}|${aiState.materialText.length}|${aiState.materialText.slice(0, 80)}|${focus.weakTopics.join(',')}|${focus.fuzzyPoint}`;
  }
  async function loadExplain() {
    setExplain(''); setExplainMode(''); setExplainLoading(true);
    const aiState = effectiveAiState();
    if (!aiReady(aiState)) {
      setExplainLoading(false);
      setExplainMode(section === 'circle' || sessionModeRef.current === 'circle' ? circleMaterial.message : aiBlockedReason(aiState));
      return;
    }
    explainKeyRef.current = sessionContentKey();
    const seq = ++explainSeqRef.current;
    const result = await requestAi('explain', aiState, { topic: effectiveTopic() });
    if (seq !== explainSeqRef.current) return;
    setExplainLoading(false);
    if (result.ok && String(result.data.text || '').trim()) {
      const text = String(result.data.text).trim().slice(0, 4000);
      setExplain(result.data.trap ? `${text} Watch out: ${String(result.data.trap).slice(0, 500)}` : text);
      setExplainMode('AI explanation from your material');
    } else if (result.ok && result.data.insufficient) {
      setExplain('');
      explainRequestedRef.current = '';
      setExplainMode(`Material not enough yet: ${result.data.reason}`);
    } else {
      setExplain('');
      explainRequestedRef.current = '';
      setExplainMode(result.ok
        ? 'AI returned an empty explanation. Tap Try again.'
        : 'AI unavailable right now. No preset explanation was loaded. Tap Try again when you are ready.');
    }
  }
  function retryExplain() {
    explainRequestedRef.current = '';
    setExplain('');
    setExplainMode('');
    loadExplain();
  }
  useEffect(() => {
    const inCircleSession = section === 'circle' && circleSessionState === 'active';
    if (!loaded || (section !== 'session' && !inCircleSession) || (section === 'session' && !s.plan)) return;
    if (explain && explainKeyRef.current === sessionContentKey()) return;
    if (explain) { setExplain(''); setExplainMode(''); explainRequestedRef.current = ''; return; }
    const key = sessionContentKey();
    if (explainRequestedRef.current === key) return;
    explainRequestedRef.current = key;
    loadExplain();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, loaded, s.plan, explain, topic, circleTopic, circleSessionState, sessionMode, circlePersonal.materialChoice, circlePersonal.materialText, sharedMaterialText, s.style, s.aiConsent, s.materialText, s.diagnosticSavedAt, focus.weakTopics.join(','), focus.fuzzyPoint]);
  async function explainStuck() {
    const stuckQuestion = String(s.stuckInput || '').trim();
    if (!stuckQuestion) { up({ stuckMsg: 'Type or paste the exact part you are stuck on first.' }); return; }
    const aiState = effectiveAiState();
    if (!aiReady(aiState)) {
      up({ stuckMsg: section === 'circle' || sessionModeRef.current === 'circle'
        ? circleMaterial.message
        : !s.aiConsent
          ? 'AI consent is off. Turn it on in Diagnostic, then tap Explain this.'
          : 'Your saved material is missing or too short. Add fuller material in Diagnostic, then tap Explain this.' });
      return;
    }
    setStuckBusy(true);
    up({ stuckMsg: '' });
    const result = await requestAi('explain', aiState, { topic: effectiveTopic(), stuckQuestion });
    setStuckBusy(false);
    if (result.ok && String(result.data.text || '').trim()) {
      up({
        stuckAnswer: {
          forText: stuckQuestion,
          text: String(result.data.text).trim().slice(0, 4000),
          trap: String(result.data.trap || '').slice(0, 500),
          mode: `AI explanation from ${section === 'circle' || sessionModeRef.current === 'circle' ? circleMaterialName : 'your saved material'}`,
        },
        stuckMsg: '',
      });
    } else if (result.ok && result.data.insufficient) {
      up({ stuckMsg: `The chosen material does not cover this yet: ${result.data.reason} Add that part or choose another material, then try again.` });
    } else if (result.ok) {
      up({ stuckMsg: 'AI returned an empty explanation. Your stuck part is saved here. Tap Explain this to try again.' });
    } else {
      const messages = {
        'rate-limited': 'Too many AI requests just now. Wait a minute, then tap Explain this again. Your stuck part is saved here.',
        'provider-rate-limited': 'The AI provider is rate limited right now. Wait a minute, then tap Explain this again. Your stuck part is saved here.',
        'provider-timeout': 'That hard question timed out after retries. Your stuck part is saved here. Tap Explain this again, or shorten the exact part.',
        'invalid-output': 'The AI answer came back in a broken format after retries. Your stuck part is saved here. Tap Explain this again.',
      };
      up({ stuckMsg: messages[result.code] || 'AI provider is unavailable right now. Your stuck part is saved here. Try Explain this again in a bit.' });
    }
  }
  async function generatePractice(diff, seen) {
    const aiState = effectiveAiState();
    if (!aiReady(aiState)) {
      setQuestion(null);
      practiceRequestedRef.current = '';
      setQuestionMode(section === 'circle' || sessionModeRef.current === 'circle' ? circleMaterial.message : aiBlockedReason(aiState));
      setPicked(null);
      return;
    }
    setAiBusy('practice');
    practiceKeyRef.current = sessionContentKey();
    const seq = ++practiceSeqRef.current;
    const result = await requestAi('practice', aiState, { topic: effectiveTopic(), difficulty: diff, exclude: seen });
    if (seq !== practiceSeqRef.current) return;
    setAiBusy('');
    const usable = result.ok ? usableQuestion(result.data.question) : null;
    if (usable) {
      setQuestion({ ...usable, d: diff });
      setQuestionMode(`AI practice from ${section === 'circle' || sessionModeRef.current === 'circle' ? circleMaterialName : 'your material'}`);
    } else {
      setQuestion(null);
      // Clear the request guard so Try again can actually retry
      // instead of the card sitting on "being made" forever.
      practiceRequestedRef.current = '';
      setQuestionMode(result.ok && result.data.insufficient
        ? `Material not enough yet: ${result.data.reason}`
        : result.ok
          ? 'AI returned an empty question, so nothing was loaded. Tap Try again.'
          : 'AI unavailable right now. No preset question was loaded. Tap Try again when you are ready.');
    }
    setPicked(null);
  }
  function nextQuestion(diff, seen) { generatePractice(diff, seen); }
  function retryPractice() {
    practiceRequestedRef.current = '';
    setQuestionMode('');
    generatePractice(difficulty, answered);
  }
  useEffect(() => {
    const inCircleSession = section === 'circle' && circleSessionState === 'active';
    if (!loaded || (section !== 'session' && !inCircleSession) || (section === 'session' && !s.plan) || answered.length || picked != null) return;
    if (question && practiceKeyRef.current !== sessionContentKey()) { setQuestion(null); setQuestionMode(''); return; }
    if (question) return;
    const key = sessionContentKey();
    if (practiceRequestedRef.current === key) return;
    practiceRequestedRef.current = key;
    const startDifficulty = section === 'circle' ? (circlePersonal.intensity === 'deep' ? 2 : 1) : (s.plan?.difficultyStart || difficulty);
    setDifficulty(startDifficulty);
    generatePractice(startDifficulty, []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, loaded, s.plan, question, answered.length, picked, topic, circleTopic, circleSessionState, sessionMode, circlePersonal.materialChoice, circlePersonal.materialText, circlePersonal.intensity, sharedMaterialText, s.aiConsent, s.materialText, s.diagnosticSavedAt, focus.weakTopics.join(','), focus.fuzzyPoint]);
  function answer(i) {
    if (picked != null || !question) return;
    setPicked(i);
    const correct = i === question.answer;
    if (correct) setCorrectCount(c => c + 1);
    setAnswered(prev => [...prev, question.q]);
    setDifficulty(nextDifficulty(difficulty, correct));
  }
  async function completeSession(options = {}) {
    if (completingRef.current) return false;
    if (!sessionActive) { if (section === 'circle') return false; goTab('progress'); return false; }
    const completingCircle = sessionModeRef.current === 'circle';
    const elapsedSeconds = timer ? Math.max(0, timer.total - rem) : 0;
    if (!options.fromCircleEnded
      && needsEarlyFinishConfirm({ elapsedSeconds, answered: answered.length, fromTimerZero: Boolean(options.fromTimerZero) })
      && !window.confirm('This session is under 1 minute with no practice questions answered. Finish and save it to Progress anyway?')) return false;
    completingRef.current = true;
    setCompletingSession(true);
    try {
      const totalQ = answered.length;
      const score = totalQ ? Math.round((correctCount / totalQ) * 100) : null;
      const record = {
        id: timer?.sessionId || 'sess-' + Date.now(), at: Date.now(), topic: completingCircle ? circleTopic : topic, course: completingCircle ? circleCourse : s.course,
        minutes: timer ? Math.max(1, Math.round(elapsedSeconds / 60)) : (completingCircle ? circlePersonal.minutes : (s.plan?.minutes || 0)),
        correct: correctCount, answered: totalQ, score,
        energy: completingCircle ? circlePersonal.energy : s.energy, stress: s.stress, fuzzy: clampReflection(s.fuzzy, FUZZY_LIMIT), reflection: clampReflection(s.reflection, REFLECTION_LIMIT),
      };
      // Reflection is saved into the record, then cleared so the next
      // session never starts with the last one's words.
      const nextState = capLocalState({
        ...s,
        sessionsList: appendSessionOnce(s.sessionsList, record),
        reflection: '', fuzzy: '', reflectionAnalysis: null,
        stuckInput: '', stuckAnswer: null, stuckMsg: '',
      });
      setS(nextState);
      persistState(nextState);
      finishedRef.current = completingCircle; setCircleFinished(completingCircle); setCircleTimeUpPrompt(false);
      let backendSaved = false;
      let allFinished = false;
      if (backendEnabled()) {
        const sessionArgs = {
          ...(completingCircle && s.joined && s.circleCode ? { code: s.circleCode } : {}),
          clientSessionId: record.id, course: record.course || '', topic: record.topic || '',
          minutes: record.minutes, correct: record.correct, answered: record.answered,
          ...(record.score != null ? { score: record.score } : {}),
          energy: record.energy, stress: record.stress, fuzzy: record.fuzzy || '',
          reflection: record.reflection || '', completedAt: record.at,
        };
        try {
          if (backendDownRef.current) throw new Error('backend down');
          await ensureBackendIdentity();
          const result = await backendMutation('study:completeSession', sessionArgs);
          removePendingSync(`session:${record.id}`);
          backendSaved = true;
          allFinished = Boolean(result?.allFinished);
        } catch (error) {
          enqueuePendingSync({ id: `session:${record.id}`, path: 'study:completeSession', args: sessionArgs, ownerEmail: s.profile?.email || '' });
          failPendingSync(`session:${record.id}`, error);
          refreshSyncNotice();
          schedulePendingSync();
          setCircleMsg('Session saved on this device. Backend sync is queued and will retry by itself.');
        }
      }
      setTimer(null); setSessionActive(false);
      if (completingCircle) {
        const completion = circleCompletionSummary(record, { backendSaved, allFinished });
        setCircleCompletion(completion);
        try { localStorage.setItem(RUNTIME_KEY, JSON.stringify({ timer: null, sessionActive: false, sessionMode: 'circle', circleFinished: true, circleCompletion: completion, circleTimeUpPrompt: false, explain, explainMode, questionMode, question, picked, difficulty, answered, correctCount, explainKey: explainKeyRef.current, practiceKey: practiceKeyRef.current })); } catch {}
      } else {
        setSessionMode('solo'); sessionModeRef.current = 'solo';
        try { localStorage.removeItem(RUNTIME_KEY); } catch {}
      }
      if (completingCircle) {
        const noticeState = { ...nextState, circleNotice: allFinished
          ? 'Everyone finished. Your summary is saved. Stay, view progress, or leave. Admin can end the sitting to return everyone to setup.'
          : 'Circle session finished. You are still in the circle. See who is focusing, encourage them, or leave when ready.' };
        setS(noticeState); persistState(noticeState); setCircleMsg(noticeState.circleNotice);
        if (section !== 'circle') goTab('circle', noticeState);
        setTimeout(() => {
          circleCall('heartbeat');
          document.getElementById('circle-completion-summary')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      } else if (!options.fromCountdown) {
        goTab('progress', nextState);
      }
      return true;
    } finally {
      completingRef.current = false;
      setCompletingSession(false);
    }
  }
  function stayInCircle() {
    setCircleCompletion(null);
    setCircleMsg('You are staying in the circle. Encourage or message people still focusing.');
    setTimeout(() => scrollToId('circle-live-card'), 60);
  }
  function viewCircleProgress() {
    persistState();
    goTab('progress');
  }
  async function leaveCircleFromSummaryInner() {
    if (!window.confirm('Leave this circle?')) return;
    await circleAction('circles:leaveCircle', {}, 'You left the circle.');
  }
  async function saveOwnBeforeCircleExit(actionLabel) {
    const ownUnfinished = sessionActive && sessionModeRef.current === 'circle' && !circleFinished;
    if (!ownUnfinished) return true;
    if (!window.confirm(`Your own circle session is still running. Tap OK to save your progress first, then ${actionLabel}. Tap Cancel to keep studying.`)) {
      setCircleMsg('Circle session kept running. Finish your session first.');
      return false;
    }
    const saved = await completeSession({ fromCircleEnded: true });
    if (!saved) setCircleMsg('Your session was not saved, so nothing was ended or left.');
    return Boolean(saved);
  }
  async function leaveCircle() {
    if (!await saveOwnBeforeCircleExit('leave this circle')) return null;
    if (!circleFinished && !window.confirm('Leave this circle?')) return null;
    return circleAction('circles:leaveCircle', {}, 'You left the circle.');
  }
  async function deleteCircleForEveryone() {
    if (!await saveOwnBeforeCircleExit('delete this circle for everyone')) return null;
    if (!window.confirm('Delete this circle for everyone?')) return null;
    return circleAction('circles:deleteCircle', {}, 'Circle deleted.');
  }
  // End for everyone must never throw away the admin's own unfinished
  // session. Save it first, or cancel the end entirely.
  async function endCircleSessionForEveryoneInner() {
    const ownUnfinished = sessionActive && sessionModeRef.current === 'circle' && !circleFinished;
    if (ownUnfinished) {
      if (!window.confirm('Your own circle session is still running. Tap OK to save your progress first, then end for everyone. Tap Cancel to keep studying and not end yet.')) {
        setCircleMsg('Circle session kept running. Finish your session, then end for everyone.');
        return null;
      }
      const saved = await completeSession({ fromCircleEnded: true });
      if (!saved) {
        setCircleMsg('Your session was not saved, so the circle session was not ended.');
        return null;
      }
    } else if (!window.confirm('End the circle session for everyone? The group and code will remain.')) {
      return null;
    }
    return circleAction('circles:endCircleSession', {}, 'Circle session ended. Everyone was notified.');
  }

  // Timer zero is an event, not a silent 00:00. With a reflection it saves
  // at once. Without one it stops on a clear Reflect or Finish prompt.
  useEffect(() => {
    if (!loaded || !sessionActive || !timer || timer.pausedLeft != null || rem > 0 || completingRef.current) return;
    const key = timer.sessionId || `${timer.endsAt}-${timer.total}`;
    if (timeUpHandledRef.current === key) return;
    // Time up outside the session/circle page (account, reset, landing)
    // pauses at 00:00 with a banner instead of completing itself and
    // hijacking the page the student is on.
    const inSessionPlace = sessionModeRef.current === 'circle'
      ? section === 'circle'
      : section === 'session';
    if (!inSessionPlace) {
      setTimer({ ...timer, pausedLeft: 0 });
      if (sessionModeRef.current === 'circle') setCircleTimeUpPrompt(true);
      return;
    }
    timeUpHandledRef.current = key;
    if (sessionModeRef.current === 'circle' && shouldPromptAtTimeUp({ reflection: s.reflection, fuzzy: s.fuzzy })) {
      setTimer({ ...timer, pausedLeft: 0 });
      setCircleTimeUpPrompt(true);
      setCircleMsg('Time is up. Add one reflection line, or finish now. Your session has not been saved yet.');
      setTimeout(() => document.getElementById('circle-time-up')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
      return;
    }
    completeSession({ fromTimerZero: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, sessionActive, timer, rem, s.reflection, s.fuzzy]);

  useEffect(() => {
    if (!loaded || !s.joined || !circleSession?.startTogetherAt) return;
    const key = `${s.circleCode}:${circleSession.circleSessionId || circleSession.startTogetherAt}`;
    if (circleSessionState === 'countdown') {
      seenCountdownRef.current = key;
      return;
    }
    if (circleSessionState !== 'active' || handledCountdownRef.current === key) return;
    const age = Date.now() - circleSession.startTogetherAt;
    const wasPresent = seenCountdownRef.current === key;
    if (!wasPresent && age > 60000) return;
    handledCountdownRef.current = key;
    try {
      const handledKey = `studypulse-circle-start-${key}`;
      if (localStorage.getItem(handledKey)) return;
      localStorage.setItem(handledKey, '1');
    } catch {}
    if (sessionActiveRef.current && sessionModeRef.current === 'solo') {
      // A countdown must not silently destroy a running solo session.
      const join = window.confirm('Your circle session is starting, but your solo session is still running. Tap OK to save the solo session to Progress and join the circle. Tap Cancel to keep your solo session.');
      if (!join) {
        setCircleMsg('You kept your solo session. Join the circle session from Circle when you are ready.');
        return;
      }
      completeSession({ fromCountdown: true }).then(saved => { if (saved) startCircleSession(); else setCircleMsg('Solo session kept. Join the circle session from Circle when you are ready.'); });
    } else if (!(sessionActiveRef.current && sessionModeRef.current === 'circle')) startCircleSession();
    else if (section !== 'circle') goTab('circle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, s.joined, s.circleCode, circleSession?.startTogetherAt, circleSession?.circleSessionId, circleSessionState, nowTick]);
  useEffect(() => {
    const endedAt = circleSession?.circleSessionEndedAt;
    if (!loaded || !s.joined || !endedAt) return;
    const key = `${s.circleCode}:${endedAt}`;
    if (handledEndedRef.current === key) return;
    handledEndedRef.current = key;
    let firstTime = true;
    try {
      const handledKey = `studypulse-circle-ended-${key}`;
      firstTime = !localStorage.getItem(handledKey);
      localStorage.setItem(handledKey, '1');
    } catch {}
    if (!firstTime) return;
    if (sessionModeRef.current === 'circle' && (timerRef.current || sessionActiveRef.current || finishedRef.current)) {
      const cleanup = (savedOwn) => {
        setTimer(null); setSessionActive(false); setSessionMode('solo'); sessionModeRef.current = 'solo'; finishedRef.current = false; setCircleFinished(false); setCircleCompletion(null); setCircleTimeUpPrompt(false);
        try { localStorage.removeItem(RUNTIME_KEY); } catch {}
        const nextState = {
          ...stateRef.current,
          circleNotice: savedOwn
            ? 'The admin ended the circle session. Your progress was saved to Progress first. You are back in the circle.'
            : 'The admin ended the circle session. You are back in the circle.',
        };
        setS(nextState); persistState(nextState); setCircleMsg(nextState.circleNotice);
        if (section !== 'circle') goTab('circle', nextState);
      };
      // An unfinished member session is saved, never silently cleared,
      // when the admin ends the sitting for everyone.
      if (sessionActiveRef.current && !finishedRef.current) {
        completeSession({ fromCircleEnded: true })
          .then(saved => cleanup(Boolean(saved)))
          .catch(() => cleanup(false));
      } else {
        cleanup(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, s.joined, s.circleCode, circleSession?.circleSessionEndedAt]);
  async function askCircleInner() {
    const text = clampText(stuck.trim(), TEXT_LIMITS.boardStuck);
    if (!text) return;
    const item = { kind: 'stuck', title: `Stuck: ${text}`.slice(0, TEXT_LIMITS.boardTitle), topic: clampText(topic, TEXT_LIMITS.topic), circleCode: s.joined ? s.circleCode : '' };
    if (s.joined) {
      // Board first: other members must actually see it on the wall,
      // not only as a chat message. Chat is the notification.
      const posted = await circleCall('resource', item);
      if (!posted) {
        setBoardMsg('Could not post to the board just now. Your stuck point is still in the box. Try again.');
        return;
      }
      const messaged = await circleCall('message', { text: clampText(`I'm stuck on: ${text}`, TEXT_LIMITS.message), kind: 'stuck' });
      up({ resources: [{ id: posted.id || 'stuck-' + Date.now(), ...item, by: s.profile.name }, ...s.resources] });
      setStuck('');
      setBoardMsg(messaged
        ? 'Posted to the board. Your circle can see the stuck point.'
        : 'Posted to the board. The chat message did not send, but the board item is live for your circle.');
      return;
    }
    up({ resources: [{ id: 'stuck-' + Date.now(), ...item, by: s.profile.name }, ...s.resources] });
    setStuck(''); setBoardMsg('Saved to your board. Join a circle to share it with classmates.');
  }
  async function addResourceInner() {
    if (!resTitle.trim()) { document.getElementById('resource-title')?.focus(); scrollToId('board-add'); return; }
    const item = { kind: resKind, title: clampText(resTitle.trim(), TEXT_LIMITS.boardTitle), topic: clampText(topic, TEXT_LIMITS.topic), circleCode: s.joined ? s.circleCode : '' };
    if (s.joined) {
      const posted = await circleCall('resource', item);
      if (!posted) {
        setBoardMsg('Could not add to the board just now. Your title is still in the box. Try again.');
        return;
      }
      up({ resources: [{ id: posted.id || 'r-' + Date.now(), ...item, by: s.profile.name }, ...s.resources] });
      setResTitle(''); setBoardMsg('Added to the board. Your circle can see it.');
      return;
    }
    up({ resources: [{ id: 'r-' + Date.now(), ...item, by: s.profile.name }, ...s.resources] });
    setResTitle(''); setBoardMsg('Added to your board. Join a circle to share it.');
  }
  async function markResource(resource, kind, desired) {
    const id = typeof resource === 'object' ? resource?.id : resource;
    if (!backendEnabled() || !id) return;
    let serverId = id;
    if (/^(r-|stuck-)/.test(String(id))) {
      const match = serverResources.find(r => r.kind === resource.kind
        && String(r.title || '').trim().toLowerCase() === String(resource.title || '').trim().toLowerCase()
        && (r.by || '') === (resource.by || ''));
      if (!match) {
        const ck = `${resource.kind}|${String(resource.title || '').trim().toLowerCase()}|${resource.by || ''}`;
        up({ pendingBoardMarks: [...(s.pendingBoardMarks || []), { contentKey: ck, kind, desired }] });
        setBoardMsg('Mark saved. It will sync when the board item reaches the circle.');
        return;
      }
      serverId = match.id;
    }
    try {
      await backendMutation('board:markResource', { resourceId: serverId, kind, desired });
      removePendingSync(`mark:${serverId}:${kind}`);
    } catch (error) {
      enqueuePendingSync({ id: `mark:${serverId}:${kind}`, path: 'board:markResource', args: { resourceId: serverId, kind, desired }, ownerEmail: s.profile?.email || '' });
      failPendingSync(`mark:${serverId}:${kind}`, error);
      refreshSyncNotice();
      schedulePendingSync();
      setBoardMsg('Mark saved on this device. Backend sync is queued and will retry by itself.');
    }
  }
  useEffect(() => {
    if (!loaded || !backendEnabled() || !(s.pendingBoardMarks || []).length || !serverResources.length) return;
    const ready = [];
    const waiting = [];
    for (const pending of s.pendingBoardMarks) {
      const match = serverResources.find(r => `${r.kind}|${String(r.title || '').trim().toLowerCase()}|${r.by || ''}` === pending.contentKey);
      if (match) ready.push({ ...pending, serverId: match.id }); else waiting.push(pending);
    }
    if (!ready.length) return;
    up({ pendingBoardMarks: waiting });
    ready.forEach(p => backendMutation('board:markResource', { resourceId: p.serverId, kind: p.kind, desired: p.desired }).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, serverResources, s.pendingBoardMarks]);
  function exportBackup() {
    const blob = new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'studypulse-backup.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function scrollToId(id) { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  function navTo(id, event) {
    setNavOpen(false);
    event?.preventDefault();
    if (!s.profile) {
      intentionalNavRef.current = accountHref({ mode: 'login', next: routeFor(id), join: readPendingJoin() });
      window.location.assign(intentionalNavRef.current);
      return;
    }
    goTab(id);
  }
  const NAV = [['today', 'Today', '◐'], ['circle', 'Circle', '◎'], ['session', 'Session', '▶'], ['board', 'Board', '▦'], ['progress', 'Progress', '↗']];
  function currentReturnPath() {
    if (section === 'account') return safeReturnPath(accountRoute.next, '/today.html');
    if (section === 'diagnostic') return '/diagnostic.html';
    if (SECTION_IDS.includes(section)) return routeFor(section);
    return '/today.html';
  }
  function handleAccountModeChange(mode) {
    setAccountNotice('');
    if (mode !== 'reset') setResetToken('');
    if (mode !== 'verify') setVerifyToken('');
    setAccountRoute(prev => {
      const nextRoute = {
        ...prev, mode,
        resetToken: mode === 'reset' ? prev.resetToken : '',
        verifyToken: mode === 'verify' ? prev.verifyToken : '',
      };
      try {
        window.history.replaceState(null, '', accountHref({
          mode,
          next: nextRoute.next,
          join: readPendingJoin() || nextRoute.join,
          resetToken: nextRoute.resetToken,
          verifyToken: nextRoute.verifyToken,
        }));
      } catch {}
      return nextRoute;
    });
  }
  function renderChrome(primary, opts = {}) {
    const showNav = opts.showNav !== false;
    return <>
      {booting && <BootScreen />}
      <NotificationIsland queue={islandQueue} onDismiss={dismissIsland} onJoin={joinIsland} />
      {s.joined && circleSessionState === 'countdown' && (
        <div className="circle-countdown-overlay" role="status" aria-live="assertive">
          <span>Circle session starts in</span>
          <b>{circleCountdown}</b>
          <small>{circleData?.me?.isAdmin ? 'Everyone in the circle can see this countdown.' : 'Get your material ready. Circle Session opens here at zero.'}</small>
          {circleData?.me?.isAdmin && (
            <button className="btn ghost small-btn" onClick={() => circleAction('circles:cancelStartTogether', {}, 'Countdown cancelled. Your circle was notified.')}>Cancel countdown</button>
          )}
        </div>
      )}
      {s.joined && circleSessionState === 'active' && section !== 'circle' && !(sessionActive && sessionMode === 'circle') && (
        <div className="circle-countdown-overlay active" role="status">
          <span>Circle session is active</span>
          <small>{circleFinished ? 'You finished. You can stay and encourage the circle.' : 'Join inside Circle with your own setup.'}</small>
          <button className="btn lime small-btn" onClick={() => circleFinished ? goTab('circle') : startCircleSession()}>{circleFinished ? 'View circle' : 'Join circle session'}</button>
        </div>
      )}
      <header className="top"><div className="top-in">
        <button ref={menuBtnRef} className="menu-btn" aria-label="Open navigation menu" aria-expanded={navOpen} aria-controls="side-nav" onClick={() => setNavOpen(true)}>
          <span /><span /><span />
        </button>
        <div className="logo">Study<i>Pulse</i></div>
        <div className="top-context">{s.profile ? <><b>{section === 'account' ? 'Account' : SECTION_IDS.includes(section) ? section[0].toUpperCase() + section.slice(1) : (s.course || 'StudyPulse')}</b><span>{s.course || 'StudyPulse'}{topic ? ` · ${topic}` : ''}</span></> : <><b>Welcome</b><span>Your study circle</span></>}</div>
        {s.profile && <div className="top-avatar" aria-label={`${s.profile.name}${s.profile.guest ? ', guest' : ''}`}>{s.profile.name[0]}</div>}
      </div></header>
      {storageNotice && (
        <div className="wrap email-verify-banner storage-banner" role="alert">
          <div><b>Device storage.</b><span>{storageNotice}</span></div>
          <button type="button" className="email-verify-banner-link" onClick={exportBackup}>Export backup</button>
          <button type="button" className="email-verify-banner-close" aria-label="Dismiss storage notice" onClick={() => setStorageNotice('')}>×</button>
        </div>
      )}
      {syncNotice && s.profile && (
        <div className="wrap email-verify-banner sync-banner" role="status">
          <div><b>Sync.</b><span>{syncNotice}</span></div>
          <button type="button" className="email-verify-banner-link" onClick={retryPendingSync}>Retry sync</button>
          <button type="button" className="email-verify-banner-close" aria-label="Dismiss sync notice" onClick={() => setSyncNotice('')}>×</button>
        </div>
      )}
      {sessionActive && timer?.pausedLeft === 0 && (
        <div className="wrap email-verify-banner time-up-banner" role="alert">
          <div><b>Time is up.</b><span>Your session is paused at 00:00 and not saved yet.</span></div>
          <button type="button" className="email-verify-banner-link" onClick={() => goTab(sessionMode === 'circle' ? 'circle' : 'session')}>
            Reflect or finish
          </button>
        </div>
      )}
      {emailJustConfirmed && section === 'account' && (
        <div className="wrap email-verify-banner email-confirmed-banner" role="status" aria-live="polite">
          <div>
            <b>Email confirmed.</b>
            <span>Your account is fully set up. Taking you to Today…</span>
          </div>
        </div>
      )}
      {s.profile?.account && !s.profile.emailVerified && !emailBannerDismissed
        && section !== 'account' && section !== 'landing' && (
        <div className="wrap email-verify-banner" role="status">
          <div>
            <b>Confirm your email when you can.</b>
            <span>Nothing is locked. Confirmation only proves {s.profile.email} is yours.</span>
          </div>
          <a
            className="email-verify-banner-link"
            href={accountHref({ mode: 'settings', next: currentReturnPath(), join: readPendingJoin() })}
            onClick={() => persistState()}
          >
            Send confirmation email
          </a>
          <button
            type="button"
            className="email-verify-banner-close"
            aria-label="Dismiss email confirmation reminder for today"
            onClick={() => {
              setEmailBannerDismissed(true);
              try {
                localStorage.setItem(EMAIL_BANNER_KEY, JSON.stringify({ email: s.profile.email, at: Date.now() }));
              } catch {}
            }}
          >
            ×
          </button>
        </div>
      )}
      <button className={`drawer-overlay ${navOpen ? 'open' : ''}`} aria-label="Close navigation menu" tabIndex={navOpen ? 0 : -1} onClick={closeNav} />
      <aside id="side-nav" ref={drawerRef} className={`drawer ${navOpen ? 'open' : ''}`} role="dialog" aria-modal="true" aria-label="StudyPulse navigation" aria-hidden={!navOpen} inert={!navOpen ? true : undefined}>
        <div className="drawer-head">
          <div className="logo">Study<i>Pulse</i></div>
          <button ref={closeBtnRef} className="drawer-close" aria-label="Close menu" onClick={closeNav}>×</button>
        </div>
        {s.profile ? (
          <div className="drawer-profile">
            <div className="avatar">{s.profile.name[0]}</div>
            <div><b>{s.profile.name}</b><span>{s.profile.account ? s.profile.email : s.profile.guest ? 'Guest student' : (s.profile.email || 'Local profile')}</span>
            {s.circleCode && <span>Circle {s.circleCode}</span>}</div>
          </div>
        ) : <p className="drawer-note">Sign in to start.</p>}
        <div className="drawer-account">
          <div className="drawer-label">{s.profile?.account ? 'Account' : 'Keep your work'}</div>
          <div className="drawer-account-status">
            <b>{s.profile?.account ? 'Account active' : s.profile ? 'Guest student' : 'No account yet'}</b>
            <span>
              {s.profile?.account
                ? s.profile.email
                : s.profile
                  ? 'Your work is on this device. Create an account on the account page to keep it on another phone.'
                  : 'Create an account or sign in on the account page.'}
            </span>
          </div>
          {s.profile?.account ? (
            <a
              className="drawer-account-btn"
              href={accountHref({ mode: 'settings', next: currentReturnPath(), join: readPendingJoin() })}
              onClick={() => { persistState(); setNavOpen(false); }}
            >
              Account settings <span aria-hidden="true">→</span>
            </a>
          ) : (
            <a
              className="drawer-account-btn"
              href={accountHref({ mode: 'create', next: currentReturnPath(), join: readPendingJoin() || accountRoute.join })}
              onClick={() => { persistState(); setNavOpen(false); }}
            >
              Sign up / Sign in <span aria-hidden="true">→</span>
            </a>
          )}
        </div>
        <div className="drawer-actions">
          <div className="drawer-label">Actions</div>
          {s.profile && (
            <a className="drawer-diagnostic" href="/diagnostic.html" onClick={() => { persistState(); setNavOpen(false); }}>
              <b>Diagnostic / Upload materials</b>
              <span>Add your course, notes and past questions.</span>
            </a>
          )}
          {(s.circles || []).length > 1 && (
            <div className="drawer-circles" aria-label="Your circles">
              <div className="drawer-label">Your circles</div>
              {s.circles.map(entry => (
                <button key={entry.code} type="button"
                  disabled={entry.code === s.circleCode && s.joined}
                  aria-current={entry.code === s.circleCode && s.joined ? 'true' : undefined}
                  onClick={() => { setNavOpen(false); switchCircle(entry.code); }}>
                  {entry.name || entry.course || 'Circle'} · {entry.code}
                </button>
              ))}
            </div>
          )}
          {s.profile && <button onClick={() => { setNavOpen(false); exportBackup(); }}>Export backup</button>}
          {s.profile?.account && <button onClick={signOut}>Sign out and clear this device</button>}
          <button className="danger" onClick={resetAll}>Reset profile &amp; all data</button>
        </div>
        <p className="drawer-foot">Study with people. Finish more.</p>
      </aside>
      {showNav && <nav className="bottom-nav" aria-label="Primary" style={{ '--active-index': SECTION_IDS.includes(section) ? Math.max(0, NAV.findIndex(([id]) => id === tab)) : 0 }}>
        <span className="bottom-nav-indicator" aria-hidden="true" style={SECTION_IDS.includes(section) ? undefined : { opacity: 0 }} />
        {NAV.map(([id, label, icon]) => {
          const active = SECTION_IDS.includes(section) && tab === id;
          return (
            <a key={id} href={routeFor(id)} className={active ? 'on' : ''} aria-current={active ? 'page' : undefined} onClick={() => persistState()}>
              <i aria-hidden="true">{icon}</i><span>{label}</span>
            </a>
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
  const realMembers = withDisplayStatus(members.filter(m => m.id !== memberId.current && m.id !== circleData?.me?.id), nowTick);
  const selfStatus = circleFinished
    ? 'finished'
    : sessionActive && sessionMode === 'circle' && timer?.pausedLeft != null && timer.pausedLeft > 0
      ? 'paused'
      : sessionActive && sessionMode === 'circle' ? 'focusing' : 'ready';
  const allMembers = [
    ...(s.joined && s.profile ? [{ id: circleData?.me?.id || 'me', isSelf: true, name: `${s.profile.name} (you)`, topic, progress: circleFinished ? 100 : (sessionMode === 'circle' ? myProgress : 0), status: selfStatus, checkin: s.checkin, online: true, isAdmin: Boolean(circleData?.me?.isAdmin), role: circleData?.me?.isAdmin ? 'owner' : 'member', lastSeenAt: Date.now() }] : []),
    ...realMembers.map(member => ({ ...member, isSelf: false })),
  ];
  const peerCount = allMembers.length - (s.joined ? 1 : 0);
  const resources = useMemo(() => {
    const seen = new Set(); const out = [];
    const localResources = (s.resources || []).filter(resource => (
      s.joined
        ? resource.circleCode === s.circleCode
        : !resource.circleCode
    ));
    for (const r of [...serverResources, ...localResources]) {
      const k = `${r.kind}|${String(r.title || '').trim().toLowerCase()}|${r.by || ''}`;
      if (!seen.has(k)) { seen.add(k); out.push(r); }
    }
    return out;
  }, [serverResources, s.resources, s.joined, s.circleCode]);
  async function summarisePitfalls() {
    const items = resources.filter(r => ['pitfall', 'stuck', 'note', 'past-question'].includes(r.kind));
    if (!s.aiConsent) {
      up({ pitfallsSummary: { pitfalls: localPitfalls(resources), mode: 'AI unavailable · from your board' } });
      return;
    }
    setAiBusy('pitfalls');
    const result = await requestAi('pitfalls', s, {
      topic,
      resources: items.map(r => ({ kind: r.kind, title: r.title, topic: r.topic || '' })),
    });
    setAiBusy('');
    if (result.ok && result.data.pitfalls?.length) {
      up({ pitfallsSummary: { pitfalls: result.data.pitfalls, mode: 'AI summary from your board' } });
    } else {
      up({ pitfallsSummary: { pitfalls: localPitfalls(resources), mode: 'AI unavailable · from your board' } });
    }
  }
  const dailyProgress = aggregateSessionsByDay(s.sessionsList, 7);
  const chartData = dailyProgress.filter(d => d.sessions > 0);
  const chartX = (i) => chartData.length <= 1 ? 160 : 24 + i * (272 / (chartData.length - 1));
  const chartPts = (key) => chartData.map((d, i) => `${chartX(i)},${110 - d[key] * 18}`).join(' ');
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
    { label: 'Diagnostic gap', note: diagSubmitted ? `${diagScore}/${diagQuestions.length} knowledge check correct` : 'Knowledge check not submitted yet', value: diagSubmitted ? Math.round((1 - diagScore / diagQuestions.length) * 100) : null },
    { label: 'Practice gap', note: scoreAfter != null ? `Latest practice ${scoreAfter}%` : 'No practice session finished yet', value: scoreAfter != null ? 100 - scoreAfter : null },
  ];
  async function handleMaterialFile(file) {
    if (!file) return;
    setMaterialMsg(`Reading ${file.name}…`);
    try {
      const got = await extractMaterialFile(file);
      up({ materialText: got.text, materialName: got.name, materialSource: 'upload' });
      setMaterialMsg(`Saved ${got.name}. ${got.words} words extracted.${got.truncated ? ' Long document, first 60,000 characters kept.' : ''} Check the preview below.`);
    } catch (err) {
      // Keep the previous material. A failed upload must not wipe good text.
      setMaterialMsg(err?.message || 'Could not read that file. Paste the text instead.');
    }
  }
  function removeMaterial() {
    up({ materialText: '', materialName: '', materialSource: '' });
    setMaterialMsg('Material removed. Paste or upload again when ready.');
  }
  if (!loaded) return <BootScreen />;

  const redirecting =
    (section === 'landing' && Boolean(s.profile)) ||
    ((section === 'diagnostic' || SECTION_IDS.includes(section)) && !s.profile);
  if (redirecting && !intentionalNavRef.current) return <BootScreen />;

  // Props handed to the section page component for this route.
  const ctx = {
    s, up, topic, greeting, firstName, peerCount, allMembers, pulse, summary,
    todaySessions, todayMinutes, scoreAfter, makePlan, gapBars, messages, focus,
    matStats, materialMsg, setMaterialMsg, handleMaterialFile, removeMaterial, saveDiagnostic, diagnosticSaveMsg,
    diagScore, diagQuestions, diagAnsweredCount, diagSubmitted, submitDiagnostic, changeDiagnosticAnswers, diagnosticClean, diagnosticSaved, generateDiagnostic, aiBusy, aiDiagMsg, questionMode, analyseReflection, summarisePitfalls, joinCode, setJoinCode, joinCircle, createCircle,
    msgText, setMsgText, circleCall, circleAction, switchCircle, endCircleSessionForEveryone, leaveCircle, deleteCircleForEveryone, actionBusy, circleData, circleSessionState, circleCountdown, copied, setCopied, startSession, startCircleSession, sessionMode, circleFinished, circleCompletion, circleTimeUpPrompt, completingSession, stayInCircle, viewCircleProgress, leaveCircleFromSummary, circlePersonal, updateCirclePersonal, handleCircleMaterialFile, circleMaterialText, circleMaterialName, circleMaterial, sharedMaterialText, completeSession,
    timer, setTimer, rem, mmss, myProgress, explain, explainMode, explainLoading, retryExplain, explainStuck, stuckBusy, difficulty,
    question, picked, answer, nextQuestion, retryPractice, answered, correctCount, sessionActive,
    stuck, setStuck, startSession, addResource, askCircle, markResource, boardMsg, circleMsg, setCircleMsg, resKind, setResKind, resTitle, setResTitle, resources,
    dailyProgress, chartData, chartPts, chartX, signInGuest, scrollToId, accountRoute, hasLocalStudyData: hasLocalStudyData(),
    accountPanelProps: {
      profile: s.profile,
      hasLocalData: hasLocalStudyData(),
      materialWords: matStats.words,
      initialMode: accountRoute.mode,
      resetToken,
      verifyToken,
      notice: accountNotice,
      onModeChange: handleAccountModeChange,
      onSignUp: handleSignUp,
      onLogIn: handleLogIn,
      onForgot: handleForgot,
      onReset: handleReset,
      onVerifyEmail: handleVerifyEmail,
      onResendVerification: handleResendVerification,
      onToggleMaterialSync: handleToggleMaterialSync,
      onChangePassword: handleChangePassword,
      onDeleteAccount: handleDeleteAccount,
      onSignOut: signOut,
    },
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

  // ---------- Account (components/sections/AccountPage.js) ----------
  if (section === 'account') {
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
        {renderChrome(diagnosticClean
          ? { label: `Start ${s.plan.minutes} min session`, sub: `${topic} · ${s.plan.intensity}`, onClick: () => startSession() }
          : { label: 'Save and build plan', sub: !s.course.trim() || !topic ? 'Saves now, add course + topic' : 'Then start your session', onClick: () => { saveDiagnostic(); setTimeout(() => scrollToId('diagnostic-save'), 100); } })}
        <Page {...ctx} />
      </>
    );
  }

  // ---------- Dashboard ----------
  const primary =
    tab === 'today' ? (s.plan
      ? { label: sessionActive ? 'Continue session' : `Start reading · ${s.plan.minutes} min`, sub: focus.weakTopics.length ? `Weak parts: ${focus.weakTopics.slice(0, 2).join(', ')}` : topic || 'Your topic', onClick: () => startSession() }
      : (!s.course.trim() || !topic
        ? { label: 'Diagnostic / Upload materials', sub: 'Important for your plan', onClick: () => { persistState(); intentionalNavRef.current = '/diagnostic.html'; window.location.assign('/diagnostic.html'); } }
        : { label: 'Build my plan', sub: 'For the day you actually have', onClick: makePlan }))
    : tab === 'circle' && circleSessionState === 'active' ? null
    : tab === 'circle' ? (!s.joined
      ? { label: 'Create or join a circle', sub: 'Set up your people first', onClick: () => scrollToId('circle-setup') }
      : circleSessionState === 'countdown'
      ? { label: `Circle starts in ${circleCountdown}s`, sub: 'Your personal setup is ready', disabled: true, onClick: () => {} }
      : circleSessionState === 'active' && sessionActive && sessionMode === 'circle'
      ? { label: 'Finish circle session', sub: `${mmss} left · ${circlePersonal.minutes} min personal setup`, onClick: completeSession }
      : circleSessionState === 'active' && circleFinished
      ? { label: 'Stay with the circle', sub: 'You finished. Encourage who is focusing', onClick: () => scrollToId('circle-session-workspace') }
      : circleSessionState === 'active'
      ? { label: 'Join circle session', sub: `${circlePersonal.minutes} min · ${circlePersonal.intensity} · your setup`, onClick: startCircleSession }
      : circleData?.me?.isAdmin
      ? { label: 'Start together in 10s', sub: 'Admin starts for everyone here', onClick: () => circleAction('circles:startTogether', { delaySeconds: 10 }, 'Countdown started. Everyone in the circle can see it.') }
      : { label: 'Your circle setup', sub: 'Waiting for admin to start', onClick: () => scrollToId('circle-personal-setup') })
    : tab === 'session' ? (sessionActive
      ? { label: 'Finish session', sub: 'Save reflection + progress', onClick: completeSession }
      : s.plan ? { label: `Start ${s.plan.minutes} min session`, sub: topic || 'Your topic', onClick: () => startSession() }
      : { label: 'Diagnostic / Upload materials', sub: 'Build your plan first', onClick: () => navTo('diagnostic') })
    : tab === 'board' ? (stuck.trim()
      ? { label: 'Ask the circle', sub: 'Post what you are stuck on', onClick: askCircle }
      : { label: resTitle.trim() ? 'Add to board' : 'Add a resource', sub: resTitle.trim() ? resKind : 'Past question, note or common mistake', onClick: addResource })
    : { label: summary.sessions ? 'Start next session' : 'Go to your circle', sub: summary.sessions ? 'Keep the streak alive' : 'Finish your first session', onClick: () => navTo('circle') };
  return (
    <>
      {renderChrome(primary)}
      <main className={`wrap app-wrap page-shell page-${tab}`} key={tab} data-page={tab}>
        {!s.onboarded && !diagnosticSaved && !s.plan && (
          <div className="card" style={{ marginTop: 18, display: 'flex', gap: 14, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div><b>Add your materials.</b><div className="muted small">Course, topic and notes help StudyPulse build your plan. Find Diagnostic in the side menu.</div></div>
            <a className="btn" href="/diagnostic.html">Upload materials</a>
          </div>
        )}
        <Page {...ctx} />
        <footer>StudyPulse</footer>
      </main>
    </>
  );
}
