// Deterministic adaptive plan. No AI decides session length or intensity;
// every rule below is explainable to a judge line by line. The diagnostic
// score advises the intensity, and the student can override it inside
// today's safety limits.
//
// Canonical vocabularies differ by surface and must never leak across:
//   plan / diagnostic: gentle | standard | deep
//   circle:            gentle | steady   | deep
// Older builds also wrote "light" for a plan. It is read as gentle and
// is never written again.
export const PLAN_INTENSITIES = ['gentle', 'standard', 'deep'];
export const CIRCLE_INTENSITIES = ['gentle', 'steady', 'deep'];

export function normalizePlanIntensity(value, fallback = 'standard') {
  const clean = String(value || '').trim().toLowerCase();
  if (clean === 'light' || clean === 'gentle') return 'gentle';
  if (clean === 'steady' || clean === 'standard') return 'standard';
  if (clean === 'deep') return 'deep';
  return PLAN_INTENSITIES.includes(fallback) ? fallback : 'standard';
}

export function normalizeCircleIntensity(value, fallback = 'steady') {
  const clean = String(value || '').trim().toLowerCase();
  if (clean === 'light' || clean === 'gentle') return 'gentle';
  if (clean === 'steady' || clean === 'standard') return 'steady';
  if (clean === 'deep') return 'deep';
  return CIRCLE_INTENSITIES.includes(fallback) ? fallback : 'steady';
}

export function planIntensityToCircle(value) {
  return normalizeCircleIntensity(normalizePlanIntensity(value));
}

export function circleIntensityToPlan(value) {
  return normalizePlanIntensity(normalizeCircleIntensity(value));
}

const clamp = (v, lo, hi, fallback = lo) => {
  const n = Number(v);
  return Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : fallback));
};

// The one safety rule for a recommendation. A stored or stale
// recommendation is never trusted over the score and today's state:
// 0% (or anything under 50) can never be recommended deep, and low
// energy, short sleep or high stress always pull it back to gentle.
export function safeRecommendedIntensity({ score = null, energy = 3, sleep = 7, stress = 3 } = {}) {
  const e = clamp(energy, 1, 5, 3);
  const sl = clamp(sleep, 0, 12, 7);
  const st = clamp(stress, 1, 5, 3);
  const hasScore = score != null && Number.isFinite(Number(score));
  const sc = hasScore ? clamp(score, 0, 100, 0) : null;
  if ((hasScore && sc < 50) || e <= 2 || sl < 5 || st >= 4) return 'gentle';
  if (hasScore && sc >= 80 && e >= 3 && sl >= 6 && st <= 3) return 'deep';
  if (!hasScore && e >= 4 && sl >= 7 && st <= 2) return 'deep';
  return 'standard';
}

export function buildPlan(d = {}) {
  const energy = clamp(d.energy, 1, 5, 3), sleep = clamp(d.sleep, 0, 12, 7),
    stress = clamp(d.stress, 1, 5, 3), time = clamp(d.timeAvailable, 10, 180, 30),
    confidence = clamp(d.confidence, 1, 5, 3);
  // 0 is a real score, not "no diagnostic". Keep null distinct.
  const score = d.diagnosticScore == null || !Number.isFinite(Number(d.diagnosticScore))
    ? null : clamp(d.diagnosticScore, 0, 100, 0);
  const why = [];
  const recommended = safeRecommendedIntensity({ score, energy, sleep, stress });
  let minutes = Math.min(time, 40);
  let intensity = recommended;
  if (score != null) {
    why.push(`Your diagnostic report was ${score}%, so we recommend ${recommended}.`);
    const supplied = d.recommendedIntensity
      ? normalizePlanIntensity(d.recommendedIntensity, '') : '';
    if (supplied && supplied !== recommended) {
      why.push(`That earlier ${supplied} recommendation is not safe for ${score}% today, so it was lowered to ${recommended}.`);
    }
  }
  if (energy <= 2) { minutes = Math.min(minutes, 20); why.push('Your energy is low, so this session is shorter.'); }
  if (sleep < 5) { minutes = Math.min(minutes, 20); why.push(`You slept ${sleep}h, so keep it light.`); }
  if (stress >= 4) { minutes = Math.min(minutes, 25); why.push('Stress is high, so we lowered the intensity.'); }
  if (score == null && recommended === 'deep' && time >= 40) {
    minutes = 40;
    why.push('You look ready for a full 40 minute session.');
  }
  if (intensity === 'gentle') minutes = Math.min(minutes, 25);
  if (intensity === 'deep' && time >= 40 && energy >= 3 && sleep >= 6 && stress <= 3) minutes = 40;
  // The student has the final say inside today's safety limits. Deep is
  // blocked under 50% and on a low-energy, short-sleep or high-stress
  // day; the length cap still applies and is said out loud.
  const safetyCap = Math.min(time, energy <= 2 || sleep < 5 ? 20 : stress >= 4 ? 25 : 40);
  const choice = d.intensityChoice
    ? normalizePlanIntensity(d.intensityChoice, '') : '';
  if (choice) {
    const deepBlocked = choice === 'deep' && recommended !== 'deep';
    intensity = deepBlocked ? 'standard' : choice;
    const wanted = intensity === 'gentle' ? Math.min(time, 25) : Math.min(time, 40);
    minutes = Math.min(wanted, safetyCap);
    if (deepBlocked) {
      why.push(score != null && score < 50
        ? `Deep is not available at ${score}% yet. Standard is the highest safe intensity until the foundations are stronger.`
        : 'Deep is not safe today with your energy, sleep or stress. Standard is the highest safe intensity today.');
    } else {
      why.push(`You chose ${intensity} intensity.`);
    }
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
    minutes: Math.max(1, Math.round(minutes)),
    intensity,
    gapFocus: gap,
    recovery,
    why: why.slice(0, 8),
    topic: String(d.topic || '').slice(0, 100),
    style: String(d.style || 'worked-example').slice(0, 60),
    diagnosticScore: score,
    recommendedIntensity: recommended,
    difficultyStart: score != null ? (score < 50 ? 1 : score < 80 ? 2 : 3)
      : confidence <= 2 ? 1 : confidence === 3 ? 2 : 3,
    burnoutRisk: stress >= 4 || sleep < 5 ? 'elevated' : stress === 3 || energy <= 2 ? 'watch' : 'steady',
  };
}

// Exactly the fields convex planValidator accepts. Sending the whole
// local plan (with diagnosticScore / recommendedIntensity) made every
// diagnostic save fail validation and sit in the retry queue.
export function planForServer(plan) {
  if (!plan || typeof plan !== 'object') return undefined;
  return {
    minutes: Math.max(1, Math.min(480, Math.round(Number(plan.minutes) || 25))),
    intensity: normalizePlanIntensity(plan.intensity),
    gapFocus: String(plan.gapFocus || 'consolidation').slice(0, 40),
    recovery: plan.recovery
      ? {
        minutes: Math.max(0, Math.min(120, Math.round(Number(plan.recovery.minutes) || 0))),
        suggestion: String(plan.recovery.suggestion || '').slice(0, 220),
      }
      : null,
    why: (Array.isArray(plan.why) ? plan.why : []).slice(0, 8)
      .map(reason => String(reason || '').slice(0, 220)),
    topic: String(plan.topic || '').slice(0, 100),
    style: String(plan.style || 'worked-example').slice(0, 60),
    difficultyStart: Math.max(1, Math.min(5, Math.round(Number(plan.difficultyStart) || 1))),
    burnoutRisk: String(plan.burnoutRisk || 'steady').slice(0, 40),
  };
}

export function nextDifficulty(current, correct) {
  const level = Math.max(1, Math.min(3, Math.round(Number(current) || 1)));
  return correct ? Math.min(3, level + 1) : Math.max(1, level - 1);
}

// 0% to 100% closes the whole gap. Starting at 100% and staying there
// is a closed gap, not 0. Never below 0 or above 100.
export function gapClosure(before, after) {
  if (before == null || after == null
    || !Number.isFinite(Number(before)) || !Number.isFinite(Number(after))) return 0;
  const start = clamp(before, 0, 100, 0);
  const end = clamp(after, 0, 100, 0);
  if (start >= 100) return end >= 100 ? 100 : 0;
  return Math.max(0, Math.min(100, Math.round(((end - start) / (100 - start)) * 100)));
}
