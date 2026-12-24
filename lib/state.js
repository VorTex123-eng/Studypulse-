// Empty-state application state. A brand-new install has no profile, no
// circle, no resources and no progress. Everything shown later is created
// by the signed-in user or by real peers who join their room code.
export function freshState() {
  return {
    profile: null, // { name, email, guest, createdAt }
    lastProfileName: '',
    onboarded: false,
    course: '', topic: '', customTopic: '', style: 'worked-example',
    confidence: 3, energy: 3, sleep: 7, stress: 3, timeAvailable: 30, calendar: '',
    diagAnswers: {}, plan: null, diagnosticSavedAt: null,
    materialText: '', materialName: '', materialSource: '', // user notes and past questions
    circleCode: '', joined: false, checkin: '', circleName: '', circleCapacity: 12, circleMuted: false,
    sessionsList: [], // actual completed sessions only
    resources: [], boardMarks: {}, reflection: '', fuzzy: '',
    scoreBefore: null,
    aiConsent: false, aiDiagnostic: null, aiDiagnosticMode: '',
    reflectionAnalysis: null, pitfallsSummary: null,
  };
}
export function demoState() {
  // Only ever used behind explicit ?demo=true. Never the default.
  return {
    ...freshState(),
    profile: { name: 'Demo Student', email: '', guest: true, createdAt: Date.now() },
    onboarded: true, course: 'MTH 101', topic: 'Integration by Parts',
    confidence: 2, energy: 2, sleep: 5, stress: 4, timeAvailable: 30,
    circleCode: 'DEMO1', joined: true, scoreBefore: 33,
    plan: null,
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
