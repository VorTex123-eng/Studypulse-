// Diagnostic report. Marking happens only after the student submits all
// answers. The recommendation is advice inside safety limits; the
// student can override it except where deep would be unsafe.
import { normalizePlanIntensity, safeRecommendedIntensity } from './plan.js';

export const DIAGNOSTIC_QUESTION_COUNT = 10;
export const INTENSITY_CHOICES = ['gentle', 'standard', 'deep'];

export function recommendedIntensity(score, state = {}) {
  return safeRecommendedIntensity({
    score,
    energy: state.energy,
    sleep: state.sleep,
    stress: state.stress,
  });
}

export function buildDiagnosticReport(questions = [], answers = {}, state = {}) {
  const total = questions.length;
  const rows = questions.map((q, i) => ({
    index: i,
    focus: String(q.focus || q.topic || 'Material understanding').trim().slice(0, 120) || 'Material understanding',
    correct: answers[i] === q.answer,
  }));
  const correct = rows.filter(r => r.correct).length;
  const score = total ? Math.round((correct / total) * 100) : 0;
  const weakTopics = [...new Set(rows.filter(r => !r.correct).map(r => r.focus))].slice(0, 10);
  const strongTopics = [...new Set(rows.filter(r => r.correct).map(r => r.focus))].slice(0, 10);
  const recommendation = recommendedIntensity(score, state);
  const advice = recommendation === 'gentle'
    ? (score < 50
      ? 'Start gentle. Rebuild the weak parts first, then practise.'
      : 'Keep it gentle today. Practise the weak parts without pushing intensity.')
    : recommendation === 'deep'
      ? 'You know this material well. A deep session can stretch you.'
      : 'Standard session. Practise the weak parts, then check yourself again.';
  return { total, correct, score, weakTopics, strongTopics, recommendation, advice };
}

// Exactly the fields the server report validator accepts, with the
// recommendation re-checked for safety so a stale stored report can
// never send "deep" for a 0% score.
export function diagnosticReportForServer(report, state = {}) {
  if (!report || typeof report !== 'object') return undefined;
  const score = Math.max(0, Math.min(100, Math.round(Number(report.score) || 0)));
  return {
    total: Math.max(0, Math.min(50, Math.round(Number(report.total) || 0))),
    correct: Math.max(0, Math.min(50, Math.round(Number(report.correct) || 0))),
    score,
    weakTopics: (Array.isArray(report.weakTopics) ? report.weakTopics : [])
      .slice(0, 10).map(topic => String(topic || '').slice(0, 120)),
    strongTopics: (Array.isArray(report.strongTopics) ? report.strongTopics : [])
      .slice(0, 10).map(topic => String(topic || '').slice(0, 120)),
    recommendation: recommendedIntensity(score, state),
    advice: String(report.advice || '').slice(0, 400),
  };
}

export function diagnosticSignature(s = {}) {
  return JSON.stringify({
    course: s.course || '', topic: s.topic || '', style: s.style || '',
    confidence: s.confidence, energy: s.energy, sleep: s.sleep, stress: s.stress,
    timeAvailable: s.timeAvailable, calendar: s.calendar || '',
    materialText: s.materialText || '', materialName: s.materialName || '',
    aiConsent: Boolean(s.aiConsent), diagAnswers: s.diagAnswers || {},
    diagSubmittedAt: s.diagSubmittedAt || null, intensityChoice: s.intensityChoice || '',
    aiDiagnostic: s.aiDiagnostic || null,
  });
}

// The server stamps savedAt after the device does, so a server copy of
// the diagnostic the student just saved always looks "newer". It is
// the same diagnostic when course, topic and answers match; merging it
// must keep the local questions, score and weak topics instead of
// wiping the report the student is reading.
export function isSameDiagnostic(local = {}, server = null) {
  if (!server) return false;
  const localTopic = String(local.topic || '').trim();
  const serverTopic = String(server.customTopic?.trim() || server.topic || '').trim();
  if (!localTopic || localTopic !== serverTopic) return false;
  if (String(local.course || '').trim() !== String(server.course || '').trim()) return false;
  const localAnswers = local.diagAnswers || {};
  const serverAnswers = server.answers || {};
  const keys = new Set([...Object.keys(localAnswers), ...Object.keys(serverAnswers)]);
  for (const key of keys) {
    if (Number(localAnswers[key] ?? -1) !== Number(serverAnswers[key] ?? -1)) return false;
  }
  return true;
}

export { normalizePlanIntensity };
