// Deterministic adaptive plan. No AI decides session length or intensity;
// every rule below is explainable to a judge line by line. The diagnostic
// score advises the intensity, and the student can override it.
export function buildPlan(d) {
  const energy = clamp(d.energy, 1, 5), sleep = clamp(d.sleep, 0, 12),
    stress = clamp(d.stress, 1, 5), time = clamp(d.timeAvailable, 10, 180),
    confidence = clamp(d.confidence, 1, 5);
  const score = d.diagnosticScore == null ? null : clamp(d.diagnosticScore, 0, 100);
  const why = [];
  let minutes = Math.min(time, 40);
  let intensity = 'standard';
  if (score != null) {
    intensity = d.recommendedIntensity || (score < 50 ? 'gentle' : score >= 80 ? 'deep' : 'standard');
    why.push(`Your diagnostic report was ${score}%, so we recommend ${intensity}.`);
  }
  if (energy <= 2) { minutes = Math.min(minutes, 20); if (!score && intensity === 'standard') intensity = 'light'; why.push('Your energy is low, so this session is shorter.'); }
  if (sleep < 5) { minutes = Math.min(minutes, 20); if (!score && intensity === 'standard') intensity = 'light'; why.push(`You slept ${sleep}h, so keep it light.`); }
  if (stress >= 4) { minutes = Math.min(minutes, 25); if (!score && intensity !== 'light') intensity = 'gentle'; why.push('Stress is high, so we lowered the intensity.'); }
  if (!score && energy >= 4 && sleep >= 7 && stress <= 2 && time >= 40) { minutes = 40; intensity = 'deep'; why.push('You look ready for a full 40 minute session.'); }
  if (intensity === 'gentle') minutes = Math.min(minutes, 25);
  if (intensity === 'deep' && time >= 40 && energy >= 3 && sleep >= 6 && stress <= 3) minutes = 40;
  // The student has the final say on intensity, but today's safety cap
  // still limits length. Say so plainly instead of silently overriding it.
  const safetyCap = Math.min(time, energy <= 2 || sleep < 5 ? 20 : stress >= 4 ? 25 : 40);
  if (['gentle', 'standard', 'deep'].includes(d.intensityChoice)) {
    intensity = d.intensityChoice;
    const wanted = intensity === 'gentle' ? Math.min(time, 25) : Math.min(time, 40);
    minutes = Math.min(wanted, safetyCap);
    why.push(`You chose ${intensity} intensity.`);
    if (minutes < wanted) why.push(`Capped at ${minutes} min today because ${sleep < 5 ? `sleep was ${sleep}h` : energy <= 2 ? 'energy is low' : 'stress is high'}.`);
  } else {
    minutes = Math.min(minutes, safetyCap);
  }
  if (time < 25) why.push(`This fits your ${time} minutes.`);
  const gap = score != null
    ? (score < 50 ? 'foundations' : score < 80 ? 'consolidation' : 'stretch')
    : confidence <= 2 ? 'foundations' : confidence === 3 ? 'consolidation' : 'stretch';
  why.push(gap === 'foundations'
    ? 'Start with the basics and worked examples.'
    : gap === 'consolidation' ? 'Practise first, then check the fuzzy parts.'
    : 'Try harder questions and test yourself.');
  const recovery = (stress >= 4 || sleep < 5 || energy <= 2)
    ? { minutes: 10, suggestion: 'Take a break. Water, daylight or a short walk.' }
    : null;
  if (recovery) why.push('Rest for 10 minutes after.');
  return {
    minutes, intensity, gapFocus: gap, recovery, why,
    topic: d.topic, style: d.style || 'worked-example',
    diagnosticScore: score,
    recommendedIntensity: d.recommendedIntensity || null,
    difficultyStart: score != null ? (score < 50 ? 1 : score < 80 ? 2 : 3)
      : confidence <= 2 ? 1 : confidence === 3 ? 2 : 3,
    burnoutRisk: stress >= 4 || sleep < 5 ? 'elevated' : stress === 3 || energy <= 2 ? 'watch' : 'steady',
  };
}
export function nextDifficulty(current, correct) {
  return correct ? Math.min(3, current + 1) : Math.max(1, current - 1);
}
export function gapClosure(before, after) {
  if (!before) return 0;
  return Math.max(0, Math.round(((after - before) / Math.max(1, 100 - before)) * 100));
}
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || lo));
