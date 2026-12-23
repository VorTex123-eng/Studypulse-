// Local explain/practice content. Used when no GEMINI_API_KEY is set, and as
// the honest fallback if the AI route fails. Content bank for common MTH 101 topics; any custom topic gets a generic local template.
export const TOPICS = ['Integration by Parts', 'Logarithms', 'Surds', 'Quadratic Equations'];
const BANK = {
  'Integration by Parts': {
    explain: {
      'worked-example': 'Integration by parts trades a hard integral for an easier one: ∫u dv = uv − ∫v du. Worked example: ∫x·eˣ dx. Choose u = x (it simplifies when differentiated), dv = eˣ dx so v = eˣ. Then ∫x·eˣ = x·eˣ − ∫eˣ dx = x·eˣ − eˣ + C. Rule of thumb: pick u as the part that gets simpler when differentiated (LIATE order).',
      'analogy': 'Think of it as swapping jobs with a partner. You hand the hard part to your partner (differentiation) and take the easy part yourself (integration), then settle the difference. ∫u dv = uv − ∫v du. For ∫x·eˣ, let x be the part that shrinks when differentiated.',
      'step-by-step': '1) Split the integrand into u and dv. 2) Differentiate u to get du. 3) Integrate dv to get v. 4) Apply ∫u dv = uv − ∫v du. 5) Solve the new, simpler integral. Check: differentiate your answer to confirm.',
      'visual': 'Picture two boxes: u shrinks each time you differentiate it, dv grows into v when integrated. The formula uv − ∫v du is the area of the big rectangle minus the leftover strip. Choose u so the leftover strip is smaller than what you started with.',
    },
    questions: [
      { d: 1, q: 'In ∫x·eˣ dx, what is the best choice for u?', options: ['u = eˣ', 'u = x', 'u = x·eˣ', 'u = 1'], answer: 1, why: 'u = x simplifies to 1 when differentiated (LIATE: algebraic before exponential).' },
      { d: 2, q: '∫x·sin x dx equals?', options: ['−x cos x + sin x + C', 'x cos x − sin x + C', '−x cos x − sin x + C', 'x sin x + cos x + C'], answer: 0, why: 'u=x, dv=sin x dx, v=−cos x. So −x cos x + ∫cos x dx = −x cos x + sin x + C.' },
      { d: 3, q: '∫ln x dx equals?', options: ['1/x + C', 'x ln x − x + C', 'x ln x + x + C', 'ln x / x + C'], answer: 1, why: 'u=ln x, dv=dx, v=x. So x ln x − ∫1 dx = x ln x − x + C.' },
    ],
  },
  'Logarithms': {
    explain: {
      'worked-example': 'Logs undo powers: logₐ(x) asks "a to what power gives x?" Laws: log(xy)=log x+log y, log(x/y)=log x−log y, log(xⁿ)=n log x. Example: log₂(32)=5 because 2⁵=32. Solve 2ˣ=20 by taking logs: x = log 20 / log 2 ≈ 4.32.',
      'analogy': 'A logarithm is a question, not a calculation: "how many times do I multiply the base to reach this number?" log₂(8)=3 because three doublings reach 8.',
      'step-by-step': '1) Identify base and argument. 2) Convert to index form: logₐ(x)=y means aʸ=x. 3) Apply laws to combine or split. 4) Solve, then check by substituting back.',
      'visual': 'On a graph, log curves rise fast then flatten: each equal step right multiplies the value. That flattening is why logs compress huge ranges into readable scales.',
    },
    questions: [
      { d: 1, q: 'log₃(81) = ?', options: ['3', '4', '9', '27'], answer: 1, why: '3⁴ = 81, so log₃(81) = 4.' },
      { d: 2, q: 'log(50) − log(5) = ?', options: ['log(45)', '1', '10', 'log(10) only if base 10 is wrong'], answer: 1, why: 'log(50/5)=log(10)=1 in base 10.' },
      { d: 3, q: 'If log₂(x) + log₂(x−2) = 3, x = ?', options: ['2', '4', '6', '8'], answer: 1, why: 'log₂(x(x−2))=3 → x²−2x=8 → x=4 (x=−2 rejected, log undefined).' },
    ],
  },
  'Surds': {
    explain: {
      'worked-example': 'A surd is an irrational root left exact, like √2. Simplify by extracting square factors: √50 = √(25·2) = 5√2. Rationalise denominators: 1/(3+√2) × (3−√2)/(3−√2) = (3−√2)/7. Never round a surd early; exact form keeps marks.',
      'analogy': 'Surds are like keeping a fraction unsimplified in reverse: √2 is the exact name of the number, 1.414 is only its nickname. Examiners want the real name.',
      'step-by-step': '1) Factor out perfect squares under the root. 2) Combine like surds only (2√3+5√3=7√3). 3) Rationalise denominators using the conjugate. 4) Leave the answer exact.',
      'visual': '√2 is the diagonal of a unit square. It exists exactly as a length even though its decimal never ends. That is why we keep the symbol.',
    },
    questions: [
      { d: 1, q: '√72 simplified is?', options: ['6√2', '8√9', '3√8', '2√18'], answer: 0, why: '√72 = √(36·2) = 6√2.' },
      { d: 2, q: '2√3 + √12 = ?', options: ['3√3', '4√3', '2√15', '√36'], answer: 1, why: '√12 = 2√3, so 2√3 + 2√3 = 4√3.' },
      { d: 3, q: '1/(√5−2) rationalised is?', options: ['√5+2', '√5−2', '(√5+2)/9', '1/√3'], answer: 0, why: 'Multiply by conjugate (√5+2): denominator 5−4=1, giving √5+2.' },
    ],
  },
  'Quadratic Equations': {
    explain: {
      'worked-example': 'ax²+bx+c=0. Factorise if possible: x²−5x+6=(x−2)(x−3), so x=2 or 3. Otherwise formula x = (−b ± √(b²−4ac))/2a. The discriminant b²−4ac tells you the roots before solving: positive two real, zero one repeated, negative none real.',
      'analogy': 'The discriminant is a weather forecast for roots: check it first and you know whether to expect two crossings, one touch, or none before doing the work.',
      'step-by-step': '1) Rearrange to ax²+bx+c=0. 2) Try factorising. 3) If stuck, use the formula carefully with signs. 4) Check roots by substitution.',
      'visual': 'A quadratic graph is a parabola. Roots are where it crosses the x-axis. Discriminant positive: crosses twice. Zero: touches once. Negative: floats above or below.',
    },
    questions: [
      { d: 1, q: 'Roots of x² − 7x + 12 = 0?', options: ['3 and 4', '2 and 6', '−3 and −4', '1 and 12'], answer: 0, why: '(x−3)(x−4)=0, so x=3 or x=4.' },
      { d: 2, q: 'Discriminant of 2x² + 3x + 5 = 0?', options: ['49', '−31', '31', '−49'], answer: 1, why: 'b²−4ac = 9 − 40 = −31, no real roots.' },
      { d: 3, q: 'x² − 4x + 1 = 0, roots are?', options: ['2 ± √3', '2 ± √5', '−2 ± √3', '4 ± √3'], answer: 0, why: 'x = (4 ± √(16−4))/2 = (4 ± √12)/2 = 2 ± √3.' },
    ],
  },
};
export function explainLocal(topic, style) {
  const t = BANK[topic];
  if (t) return t.explain[style] || t.explain['worked-example'];
  return `Start with the definition of ${topic}, then one worked example, then the common trap examiners set on it. Write the key formula from memory before looking. (Local template: connect GEMINI_API_KEY for AI explanations on any topic.)`;
}
export function questionLocal(topic, difficulty, exclude = []) {
  const t = BANK[topic];
  if (!t) return { d: difficulty, q: `Closed book: write everything you remember about ${topic}, then check against your notes. Did you recall the definition and one example?`, options: ['Yes, both', 'Definition only', 'Example only', 'Neither yet'], answer: 0, why: 'Honest self-check. Anything below "both" means this topic stays in your next session.' };
  const pool = t.questions.filter(q => !exclude.includes(q.q));
  return pool.find(q => q.d === difficulty) || pool[0] || t.questions[0];
}
export const DIAGNOSTIC = [
  { q: '∫x·eˣ dx: best choice for u?', options: ['eˣ', 'x'], answer: 1 },
  { q: 'log₂(32) = ?', options: ['4', '5'], answer: 1 },
  { q: '√50 simplified?', options: ['5√2', '25√2'], answer: 0 },
];
export const DEMO_PEERS = [
  { id: 'demo-ada', name: 'Ada', demo: true, topic: 'Integration by Parts', progress: 35, status: 'studying', checkin: 'In. Phone on silent.' },
  { id: 'demo-tunde', name: 'Tunde', demo: true, topic: 'Integration by Parts', progress: 55, status: 'studying', checkin: '25 minutes, let us finish this.' },
  { id: 'demo-zainab', name: 'Zainab', demo: true, topic: 'Logarithms', progress: 20, status: 'recovering', checkin: 'Low energy today, light session.' },
];
export const DEMO_RESOURCES = [
  { id: 'r1', kind: 'past-question', title: 'MTH 101 2024 Q3: ∫x sin x dx', topic: 'Integration by Parts', by: 'Ada (demo)' },
  { id: 'r2', kind: 'pitfall', title: 'Choosing u = eˣ loses the simplification. LIATE order first.', topic: 'Integration by Parts', by: 'Tunde (demo)' },
  { id: 'r3', kind: 'note', title: 'Log laws one-pager: product, quotient, power.', topic: 'Logarithms', by: 'Zainab (demo)' },
];
