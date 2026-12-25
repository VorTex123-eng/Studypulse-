// Diagnostic report. Marking happens only after the student submits all
// answers. The recommendation is advice; the student can override it.
export const DIAGNOSTIC_QUESTION_COUNT = 10;
export const INTENSITY_CHOICES = ['gentle', 'standard', 'deep'];

export function recommendedIntensity(score, state = {}) {
  const energy = Number(state.energy) || 3;
  const sleep = Number(state.sleep ?? 7);
  const stress = Number(state.stress) || 3;
  if (score < 50 || energy <= 2 || sleep < 5 || stress >= 4) return 'gentle';
  if (score >= 80 && energy >= 3 && sleep >= 6 && stress <= 3) return 'deep';
  return 'standard';
}

export function buildDiagnosticReport(questions = [], answers = {}, state = {}) {
  const total = questions.length;
  const rows = questions.map((q, i) => ({
    index: i,
    focus: String(q.focus || q.topic || 'Material understanding').trim() || 'Material understanding',
    correct: answers[i] === q.answer,
  }));
  const correct = rows.filter(r => r.correct).length;
  const score = total ? Math.round((correct / total) * 100) : 0;
  const weakTopics = [...new Set(rows.filter(r => !r.correct).map(r => r.focus))];
  const strongTopics = [...new Set(rows.filter(r => r.correct).map(r => r.focus))];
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
