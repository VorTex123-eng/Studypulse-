// Empty-state application state. A brand-new install has no profile, no
// circle, no resources and no progress. Everything shown later is created
// by the signed-in user or by real peers who join their room code.
export function freshState() {
  return {
    profile: null, // { name, email, guest, account, materialSync, sessionExpiresAt, createdAt }
    lastProfileName: '',
    lastProfileEmail: '',
    onboarded: false,
    course: '', topic: '', customTopic: '', style: 'worked-example',
    confidence: 3, energy: 3, sleep: 7, stress: 3, timeAvailable: 30, calendar: '',
    diagAnswers: {}, diagSubmittedAt: null, diagReport: null, intensityChoice: '',
    plan: null, diagnosticSavedAt: null, diagnosticSavedSignature: '',
    materialText: '', materialName: '', materialSource: '', // user notes and past questions
    circleCode: '', joined: false, checkin: '', circleName: '', circleCapacity: 12, circleMuted: false,
    circlePersonal: { minutes: null, minutesChosen: false, energy: 3, intensity: 'steady', materialChoice: 'mine', materialText: '', materialName: '', materialSource: '' },
    sessionsList: [], // actual completed sessions only
    resources: [], boardMarks: {}, pendingBoardMarks: [], reflection: '', fuzzy: '',
    scoreBefore: null,
    aiConsent: false, aiDiagnostic: null, aiDiagnosticMode: '',
    reflectionAnalysis: null, pitfallsSummary: null,
    stuckInput: '', stuckAnswer: null, stuckMsg: '',
  };
}
export function computeStreak(sessionsList, today = new Date()) {
  if (!sessionsList?.length) return 0;
  const days = new Set(sessionsList.map(s => new Date(s.at).toDateString()));
  let streak = 0;
  const d = new Date(today);
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) { streak++; d.setDate(d.getDate() - 1); }
  return streak;
}
// Progress charts are per calendar day, never per session. Ten finished
// sessions on Friday are one Friday bar with their minutes and practice
// added together. The window is the last seven local calendar days,
// including today, so a weekday can never appear twice in one chart.
export function aggregateSessionsByDay(sessionsList = [], days = 7, today = new Date()) {
  const count = Math.max(1, Math.min(7, Math.floor(days) || 7));
  const end = new Date(today);
  end.setHours(0, 0, 0, 0);
  const buckets = [];
  const byKey = new Map();
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(end);
    date.setDate(end.getDate() - offset);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const bucket = {
      key,
      at: date.getTime(),
      day: date.toLocaleDateString(undefined, { weekday: 'short' }),
      dayNarrow: date.toLocaleDateString(undefined, { weekday: 'narrow' }),
      dateLabel: date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
      minutes: 0,
      sessions: 0,
      correct: 0,
      answered: 0,
      energyTotal: 0,
      stressTotal: 0,
      energy: null,
      stress: null,
    };
    buckets.push(bucket);
    byKey.set(key, bucket);
  }
  for (const session of sessionsList || []) {
    const at = new Date(session?.at);
    if (Number.isNaN(at.getTime())) continue;
    const key = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    const bucket = byKey.get(key);
    if (!bucket) continue;
    bucket.sessions += 1;
    bucket.minutes += Math.max(0, Number(session.minutes) || 0);
    bucket.correct += Math.max(0, Number(session.correct) || 0);
    bucket.answered += Math.max(0, Number(session.answered) || 0);
    if (Number.isFinite(Number(session.energy))) bucket.energyTotal += Number(session.energy);
    if (Number.isFinite(Number(session.stress))) bucket.stressTotal += Number(session.stress);
  }
  for (const bucket of buckets) {
    if (bucket.sessions > 0) {
      bucket.energy = bucket.energyTotal / bucket.sessions;
      bucket.stress = bucket.stressTotal / bucket.sessions;
    }
    delete bucket.energyTotal;
    delete bucket.stressTotal;
  }
  return buckets;
}
export function progressSummary(sessionsList = []) {
  const sessions = sessionsList.length;
  const latest = sessionsList[sessionsList.length - 1] || null;
  const minutes = sessionsList.reduce((a, s) => a + (s.minutes || 0), 0);
  const correct = sessionsList.reduce((a, s) => a + (s.correct || 0), 0);
  const answered = sessionsList.reduce((a, s) => a + (s.answered || 0), 0);
  return { sessions, latest, minutes, correct, answered, streak: computeStreak(sessionsList) };
}
export function makeRoomCode(random = Math.random) {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(random() * chars.length)]).join('');
}

// Server caps for a finished session (convex/study.ts completeSession).
// The reflect boxes use the same limits so a long reflection can never
// be rejected silently at sync time.
export const FUZZY_LIMIT = 500;
export const REFLECTION_LIMIT = 1000;
export function clampReflection(value, limit) {
  return String(value || '').slice(0, limit);
}
