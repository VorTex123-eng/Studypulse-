// Deterministic adaptive plan. No AI decides session length or intensity;
// every rule below is explainable to a judge line by line.
export function buildPlan(d) {
  const energy = clamp(d.energy, 1, 5), sleep = clamp(d.sleep, 0, 12),
    stress = clamp(d.stress, 1, 5), time = clamp(d.timeAvailable, 10, 180),
    confidence = clamp(d.confidence, 1, 5);
  const why = [];
  let minutes = Math.min(time, 40);
  let intensity = 'standard';
  if (energy <= 2) { minutes = Math.min(minutes, 20); intensity = 'light'; why.push('Energy is low, so the session is shortened instead of pretending you have a deep-work block in you.'); }
  if (sleep < 5) { minutes = Math.min(minutes, 20); intensity = 'light'; why.push(`Only ${sleep}h sleep reported. Light session, recovery first.`); }
  if (stress >= 4) { minutes = Math.min(minutes, 25); if (intensity !== 'light') intensity = 'gentle'; why.push('Stress is high, so intensity is dialled down and a recovery block is added.'); }
  if (energy >= 4 && sleep >= 7 && stress <= 2 && time >= 40) { minutes = 40; intensity = 'deep'; why.push('Energy, sleep and stress all look good, so a full 40-minute deep block is realistic today.'); }
  if (time < 25) why.push(`Only ${time} minutes available, so the plan fits inside it rather than overrunning your calendar.`);
  const gap = confidence <= 2 ? 'foundations' : confidence === 3 ? 'consolidation' : 'stretch';
  why.push(confidence <= 2
    ? 'Confidence is low on this topic, so we start with foundations and worked examples.'
    : confidence === 3 ? 'Mid confidence: consolidate with practice, then check what is still fuzzy.'
    : 'High confidence: stretch questions to test whether it is real.');
  const recovery = (stress >= 4 || sleep < 5 || energy <= 2)
    ? { minutes: 10, suggestion: 'Step away from the screen, water, daylight or a short walk. Tell your circle you are recovering, not quitting.' }
    : null;
  if (recovery) why.push('A 10-minute recovery block is scheduled after the session.');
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
