// AI question shape guard. An empty or malformed question must never
// render as a blank card with no way out; callers show a retry instead.
export function usableQuestion(question) {
  if (!question || typeof question !== 'object') return null;
  const q = String(question.q || '').trim();
  const options = Array.isArray(question.options)
    ? question.options.map(option => String(option ?? '').trim()).filter(Boolean)
    : [];
  const answer = Number(question.answer);
  if (!q || options.length < 2 || options.length > 6) return null;
  if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return null;
  return {
    q: q.slice(0, 600),
    options: options.map(option => option.slice(0, 300)),
    answer,
    why: String(question.why || '').trim().slice(0, 600),
    ...(question.focus ? { focus: String(question.focus).trim().slice(0, 120) } : {}),
    ...(question.topic ? { topic: String(question.topic).trim().slice(0, 120) } : {}),
    ...(question.d != null ? { d: question.d } : {}),
  };
}

export function usableDiagnosticQuestions(questions, expected = 10) {
  if (!Array.isArray(questions) || questions.length !== expected) return null;
  const cleaned = questions.map(usableQuestion);
  return cleaned.every(Boolean) ? cleaned : null;
}

// Exactly the fields the server diagnostic question validator accepts.
export function diagnosticQuestionsForServer(questions) {
  const cleaned = usableDiagnosticQuestions(questions);
  if (!cleaned) return undefined;
  return cleaned.map(({ q, options, answer, why, focus, topic }) => ({
    q,
    options,
    answer,
    ...(why ? { why } : {}),
    ...(focus ? { focus } : {}),
    ...(topic ? { topic } : {}),
  }));
}
