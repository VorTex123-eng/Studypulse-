// Session focus comes from evidence the student already gave:
// weak parts from the submitted diagnostic report, plus the fuzzy
// point saved at the end of the latest finished session.

export function sessionFocus(s = {}) {
  const weakTopics = [...new Set(
    (Array.isArray(s.diagReport?.weakTopics) ? s.diagReport.weakTopics : [])
      .map(x => String(x || '').trim())
      .filter(Boolean),
  )].slice(0, 5);
  const sessions = Array.isArray(s.sessionsList) ? s.sessionsList : [];
  const latestFuzzy = [...sessions].reverse()
    .map(x => String(x?.fuzzy || '').trim())
    .find(Boolean) || '';
  const fuzzyPoint = latestFuzzy || String(s.reflectionAnalysis?.nextFocus || '').trim();
  return { weakTopics, fuzzyPoint };
}

export function focusLabel(focus = {}) {
  const weak = Array.isArray(focus.weakTopics) ? focus.weakTopics.filter(Boolean) : [];
  if (weak.length) return `Focusing on your weak parts: ${weak.join(', ')}.`;
  if (focus.fuzzyPoint) return `Focusing on your last fuzzy point: ${focus.fuzzyPoint}.`;
  return '';
}
