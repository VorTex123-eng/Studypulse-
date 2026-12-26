// Pure finish-flow decisions, shared by the app and unit tests.
export function shouldPromptAtTimeUp({ reflection = '', fuzzy = '' } = {}) {
  return !String(reflection).trim() && !String(fuzzy).trim();
}

export function needsEarlyFinishConfirm({ elapsedSeconds = 0, answered = 0, fromTimerZero = false } = {}) {
  return !fromTimerZero && elapsedSeconds < 60 && answered === 0;
}

export function appendSessionOnce(sessions = [], record) {
  if (!record?.id) return [...sessions];
  return sessions.some(session => session.id === record.id) ? [...sessions] : [...sessions, record];
}

export function circleCompletionSummary(record = {}, { backendSaved = false, allFinished = false } = {}) {
  return {
    id: record.id || '',
    at: record.at || Date.now(),
    course: record.course || '',
    topic: record.topic || '',
    minutes: Math.max(1, Number(record.minutes) || 1),
    answered: Math.max(0, Number(record.answered) || 0),
    correct: Math.max(0, Number(record.correct) || 0),
    score: record.score == null ? null : Number(record.score),
    fuzzy: record.fuzzy || '',
    reflection: record.reflection || '',
    backendSaved: Boolean(backendSaved),
    allFinished: Boolean(allFinished),
  };
}
