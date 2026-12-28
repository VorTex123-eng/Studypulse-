// Feature-flagged Convex client.
//
// Disabled unless both values are present at build time:
//   NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED=1
//   NEXT_PUBLIC_CONVEX_URL=https://<studypulse-deployment>.convex.cloud
//
// When disabled, every helper resolves to null and the app keeps using
// localStorage. The old unauthenticated /api/circle fallback is disabled
// in production (410); circles need this Convex backend. The guest token
// is held only in this device's localStorage, separate from exported
// state.
const IDENTITY_KEY = 'studypulse-guest-identity-v1';
const SESSION_KEY = 'studypulse-account-session-v1';

export function convexConfig(env) {
  // Read the keys explicitly: Next only inlines process.env.NEXT_PUBLIC_*
  // references at build time, not the whole process.env object.
  const source = env || {
    NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED: process.env.NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED,
    NEXT_PUBLIC_CONVEX_URL: process.env.NEXT_PUBLIC_CONVEX_URL,
  };
  const url = String(source.NEXT_PUBLIC_CONVEX_URL || '').trim();
  // Convex URLs may carry a region label, e.g.
  // https://lovely-platypus-943.eu-west-1.convex.cloud
  const enabled = source.NEXT_PUBLIC_STUDYPULSE_CONVEX_ENABLED === '1' && /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)?\.convex\.cloud$/i.test(url);
  return { enabled, url: enabled ? url : '' };
}

// True when the deployment exists but functions are not pushed yet, or the
// backend cannot be reached at all. Callers fall back to device state
// instead of pretending Convex worked. Real validation errors (bad code,
// not a member) are not unavailable.
export function backendUnavailable(error) {
  const message = String(error?.message || error || '');
  return /could not find public function|failed to fetch|network|websocket|connection|timed? ?out|unavailable/i.test(message);
}

// A function that is not pushed yet is not a dead backend. Core circle
// sync (join, heartbeat, messages, subscription) can be live while a
// newer optional function is still waiting for a Convex sync. Treating
// that as "backend down" rerouted heartbeat and Encourage/Nudge into
// temporary sync and made members flicker, so callers must not flip
// the whole app into fallback mode for this error alone.
export function functionMissing(error) {
  const message = String(error?.message || error || '');
  return /could not find public function/i.test(message);
}

function randomToken(bytes = 32) {
  const values = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(values);
  return [...values].map(value => value.toString(16).padStart(2, '0')).join('');
}

export function getGuestIdentity(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(IDENTITY_KEY) || 'null');
    if (saved?.guestId && saved?.guestToken) return saved;
  } catch {}
  const identity = {
    guestId: `guest_${randomToken(12)}`,
    guestToken: randomToken(32),
    createdAt: Date.now(),
  };
  try { storage.setItem(IDENTITY_KEY, JSON.stringify(identity)); } catch {}
  return identity;
}

// Read the guest identity without creating one. Used on reset and
// identity switch so a shared phone never hands the previous student's
// guest row to the next person.
export function peekGuestIdentity(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(IDENTITY_KEY) || 'null');
    if (saved?.guestId && saved?.guestToken) return saved;
  } catch {}
  return null;
}

export function clearGuestIdentity(storage = globalThis.localStorage) {
  try { storage.removeItem(IDENTITY_KEY); } catch {}
}

export async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text || ''));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

let clientPromise = null;
async function getClient() {
  const config = convexConfig();
  if (!config.enabled) return null;
  if (!clientPromise) {
    clientPromise = (async () => {
      const [{ ConvexClient }, { anyApi }] = await Promise.all([
        import('convex/browser'),
        import('convex/server'),
      ]);
      return { client: new ConvexClient(config.url), api: anyApi };
    })().catch(error => {
      clientPromise = null;
      throw error;
    });
  }
  return clientPromise;
}

// Account session token, separate from exported state like the guest
// token. Expired sessions are dropped on read so the UI can ask for a
// fresh sign-in instead of failing every backend call.
export function getAccountSession(storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(SESSION_KEY) || 'null');
    if (saved?.token && saved?.expiresAt && saved.expiresAt > Date.now()) return saved;
    if (saved) storage.removeItem(SESSION_KEY);
  } catch {}
  return null;
}

export function setAccountSession(session, storage = globalThis.localStorage) {
  try {
    storage.setItem(SESSION_KEY, JSON.stringify({
      token: session.token,
      expiresAt: session.expiresAt,
      email: session.email || '',
      name: session.name || '',
    }));
  } catch {}
}

export function clearAccountSession(storage = globalThis.localStorage) {
  try { storage.removeItem(SESSION_KEY); } catch {}
}

export function hasAccountSession() {
  return Boolean(getAccountSession());
}

// The credential already stored on this device, for routes that verify
// it server-side (the /api/ai function checks it against Convex
// study:getMyState). Account session wins over guest identity, matching
// authArgs below. Unlike getGuestIdentity this never creates a new
// identity: a fresh, unregistered guest token would fail verification,
// so callers get null and can say sign-in is needed instead.
export function storedCredential(storage = globalThis.localStorage) {
  if (!storage) return null;
  const session = getAccountSession(storage);
  if (session) return { sessionToken: session.token };
  const guest = peekGuestIdentity(storage);
  if (guest) return { guestId: guest.guestId, guestToken: guest.guestToken };
  return null;
}

function authArgs() {
  const session = getAccountSession();
  if (session) return { sessionToken: session.token };
  const { guestId, guestToken } = getGuestIdentity();
  return { guestId, guestToken };
}

// Convex retries a dead connection for a long time. Bound each call so
// the honest fallback engages instead of leaving the user waiting.
function withTimeout(promise, ms = 8000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('Backend connection timed out.')), ms)),
  ]);
}

export async function backendMutation(path, args = {}) {
  const backend = await getClient();
  if (!backend) return null;
  const [moduleName, functionName] = path.split(':');
  return withTimeout(backend.client.mutation(backend.api[moduleName][functionName], { ...authArgs(), ...args }));
}

// Account actions take explicit args only. Login must not carry a guest
// identity, and signup passes the guest identity it is upgrading.
export async function backendAction(path, args = {}) {
  const backend = await getClient();
  if (!backend) return null;
  const [moduleName, functionName] = path.split(':');
  return withTimeout(
    backend.client.action(backend.api[moduleName][functionName], args),
    30000,
  );
}

export async function backendQuery(path, args = {}) {
  const backend = await getClient();
  if (!backend) return null;
  const [moduleName, functionName] = path.split(':');
  return withTimeout(backend.client.query(backend.api[moduleName][functionName], { ...authArgs(), ...args }));
}

export async function subscribeBackend(path, args, onValue, onError) {
  const backend = await getClient();
  if (!backend) return null;
  const [moduleName, functionName] = path.split(':');
  return backend.client.onUpdate(
    backend.api[moduleName][functionName],
    { ...authArgs(), ...args },
    onValue,
    onError,
  );
}

export function backendEnabled() {
  return convexConfig().enabled;
}

export function cleanBackendError(error, fallback = 'Circle could not sync just now. Your page still works.') {
  let message = String(error?.message || error || '');
  const convexMatch = message.match(/ConvexError:\s*([^\n]+)/i);
  if (convexMatch) message = convexMatch[1];
  message = message
    .replace(/\[Request ID:[^\]]+\]/gi, '')
    .replace(/Server Error/gi, '')
    .replace(/Uncaught/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!message || /could not find public function|failed to fetch|websocket|network/i.test(message)) return fallback;
  if (/join this circle first/i.test(message)) return 'That circle is no longer active for this account. Join again with a current code.';
  if (/circle code was not found/i.test(message)) return 'That circle code is no longer active. Check the current code and join again.';
  if (/session has expired/i.test(message)) return 'Your session has expired. Sign in again.';
  if (/sign in to your account/i.test(message)) return 'Sign in to your account to continue.';
  return message.length > 220 ? fallback : message;
}

export function isStaleCircleError(error) {
  const message = String(error?.message || error || '');
  return /join this circle first|circle code was not found/i.test(message);
}
