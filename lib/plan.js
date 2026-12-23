// Deterministic adaptive plan. No AI decides session length or intensity;
// every rule below is explainable to a judge line by line.
export function buildPlan(d) {
  const energy = clamp(d.energy, 1, 5), sleep = clamp(d.sleep, 0, 12),
    stress = clamp(d.stress, 1, 5), time = clamp(d.timeAvailable, 10, 180),
    confidence = clamp(d.confidence, 1, 5);
  const why = [];
  let minutes = Math.min(time, 40);
  let intensity = 'standard';
  if (energy <= 2) { minutes = Math.min(minutes, 20); intensity = 'light'; why.push('Your energy is low, so this session is shorter.'); }
  if (sleep < 5) { minutes = Math.min(minutes, 20); intensity = 'light'; why.push(`You slept ${sleep}h, so keep it light.`); }
  if (stress >= 4) { minutes = Math.min(minutes, 25); if (intensity !== 'light') intensity = 'gentle'; why.push('Stress is high, so we lowered the intensity.'); }
  if (energy >= 4 && sleep >= 7 && stress <= 2 && time >= 40) { minutes = 40; intensity = 'deep'; why.push('You look ready for a full 40 minute session.'); }
  if (time < 25) why.push(`This fits your ${time} minutes.`);
  const gap = confidence <= 2 ? 'foundations' : confidence === 3 ? 'consolidation' : 'stretch';
  why.push(confidence <= 2
    ? 'Start with the basics and worked examples.'
    : confidence === 3 ? 'Practise first, then check the fuzzy parts.'
    : 'Try harder questions and test yourself.');
  const recovery = (stress >= 4 || sleep < 5 || energy <= 2)
    ? { minutes: 10, suggestion: 'Take a break. Water, daylight or a short walk.' }
    : null;
  if (recovery) why.push('Rest for 10 minutes after.');
  return {
    minutes, intensity, gapFocus: gap, recovery, why,
    topic: d.topic, style: d.style || 'worked-example',
    difficultyStart: confidence <= 2 ? 1 : confidence === 3 ? 2 : 3,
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
