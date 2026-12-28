// Account form helpers. Password rules mirror convex/lib/validation.ts;
// the server copy is the one that counts, this is instant feedback only.
const COMMON_PASSWORDS = new Set([
  'password123', 'password1234', '1234567890', 'qwerty12345', 'letmein123',
  'studypulse1', 'iloveyou12', 'admin12345', 'welcome123', 'football12',
]);

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function emailLooksValid(value) {
  const email = normalizeEmail(value);
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function passwordChecks(password, email = '', name = '') {
  const value = String(password || '');
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(re => re.test(value)).length;
  const lower = value.toLowerCase();
  const emailLocal = normalizeEmail(email).split('@')[0] || '';
  const firstName = String(name || '').trim().split(/\s+/)[0]?.toLowerCase() || '';
  return [
    { id: 'length', label: 'At least 10 characters', ok: value.length >= 10 && value.length <= 128 },
    { id: 'classes', label: 'Three of lowercase, uppercase, number, symbol', ok: classes >= 3 },
    {
      id: 'personal',
      label: 'Not common, and no email name or your name inside',
      ok: value.length > 0
        && !COMMON_PASSWORDS.has(lower)
        && !(emailLocal.length >= 4 && lower.includes(emailLocal))
        && !(firstName.length >= 4 && lower.includes(firstName)),
    },
  ];
}

export function passwordProblem(password, email = '', name = '') {
  const failed = passwordChecks(password, email, name).find(check => !check.ok);
  if (!failed) return '';
  if (failed.id === 'length') return 'Password must be at least 10 characters.';
  if (failed.id === 'classes') return 'Password needs at least three of: lowercase, uppercase, number, symbol.';
  return 'That password is too common or contains your name or email name. Choose a different one.';
}

// Guests are distinguishable in a circle: "Guest K7QX" instead of a
// room full of identical "Guest student" rows. The suffix comes from
// the device guest identity when there is one, so it stays stable for
// a returning guest and changes for a new student on a shared phone.
export function guestDisplayName(seed = '', random = Math.random) {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const fromSeed = String(seed || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  let suffix = '';
  if (fromSeed.length >= 4) {
    // Spread the seed so similar guest ids still read differently.
    let hash = 0;
    for (const ch of fromSeed) hash = ((hash * 31) + ch.charCodeAt(0)) >>> 0;
    for (let i = 0; i < 4; i += 1) {
      suffix += chars[hash % chars.length];
      hash = Math.floor(hash / chars.length) + (i + 1) * 7;
    }
  } else {
    suffix = Array.from(
      { length: 4 },
      () => chars[Math.floor(random() * chars.length)],
    ).join('');
  }
  return `Guest ${suffix}`;
}

export function isGuestDisplayName(name) {
  return name === 'Guest student' || /^Guest [A-Z0-9]{4}$/.test(String(name || ''));
}

export function sessionIsValid(session, now = Date.now()) {
  return Boolean(session?.token && session?.expiresAt && session.expiresAt > now);
}

export function accountProfileFrom(user, sessionExpiresAt, previous = {}) {
  return {
    name: user?.name || previous.name || 'Student',
    email: normalizeEmail(user?.email || previous.email || ''),
    guest: false,
    account: true,
    materialSync: Boolean(user?.materialSync ?? previous.materialSync),
    emailVerified: Boolean(user?.emailVerified),
    sessionExpiresAt: sessionExpiresAt || previous.sessionExpiresAt || null,
    createdAt: previous.createdAt || Date.now(),
  };
}
