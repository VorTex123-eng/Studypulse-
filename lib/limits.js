// One place for every text limit the UI enforces. Values mirror the
// server caps so a long paste is trimmed here with a visible count,
// never rejected silently at sync time.
export const TEXT_LIMITS = {
  name: 60,
  email: 254,
  password: 128,
  course: 80,
  topic: 100,
  calendar: 180,
  material: 60000,
  materialName: 180,
  circleName: 80,
  checkin: 180,
  message: 500,
  announcement: 300,
  joinCode: 6,
  boardTitle: 220,
  boardStuck: 200,
  boardSearch: 100,
  stuck: 1200,
  fuzzy: 500,
  reflection: 1000,
};

export function clampText(value, limit) {
  return String(value ?? '').slice(0, Math.max(0, Number(limit) || 0));
}

export function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
