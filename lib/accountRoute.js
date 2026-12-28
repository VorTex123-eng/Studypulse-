// Dedicated account-page routing. Account forms live on account.html,
// never in the side drawer or landing page. These helpers keep the
// mode, safe return destination and circle invite intact across that
// real page change.
import { cleanJoinCode } from './pendingSync.js';

export const ACCOUNT_MODES = ['create', 'login', 'forgot', 'reset', 'verify', 'settings'];
const RETURN_PAGES = new Set([
  '/today.html',
  '/circle.html',
  '/session.html',
  '/board.html',
  '/progress.html',
  '/diagnostic.html',
]);

export function cleanAccountMode(value, fallback = 'create') {
  const mode = String(value || '').trim().toLowerCase();
  return ACCOUNT_MODES.includes(mode) ? mode : fallback;
}

export function safeReturnPath(value, fallback = '/today.html') {
  const raw = String(value || '').trim();
  if (!raw || raw.includes('\\') || /[\u0000-\u001f\u007f]/.test(raw)) return fallback;
  try {
    const url = new URL(raw, 'https://studypulse.invalid');
    if (url.origin !== 'https://studypulse.invalid') return fallback;
    if (!RETURN_PAGES.has(url.pathname)) return fallback;
    const join = cleanJoinCode(url.searchParams.get('join'));
    if (url.pathname === '/circle.html' && join.length === 6) {
      return `/circle.html?join=${join}`;
    }
    return url.pathname;
  } catch {
    return fallback;
  }
}

export function accountHref({ mode = 'create', next = '', join = '', resetToken = '', verifyToken = '' } = {}) {
  const params = new URLSearchParams();
  params.set('mode', cleanAccountMode(mode));
  const safeNext = safeReturnPath(next, '');
  if (safeNext) params.set('next', safeNext);
  const cleanJoin = cleanJoinCode(join);
  if (cleanJoin.length === 6) params.set('join', cleanJoin);
  if (/^[a-f0-9]{64}$/i.test(String(resetToken || ''))) {
    params.set('mode', 'reset');
    params.set('resetToken', String(resetToken));
  }
  if (/^[a-f0-9]{64}$/i.test(String(verifyToken || ''))) {
    params.set('mode', 'verify');
    params.set('verifyToken', String(verifyToken));
  }
  return `/account.html?${params.toString()}`;
}

export function parseAccountRoute(search = '') {
  const params = search instanceof URLSearchParams
    ? search
    : new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const resetToken = /^[a-f0-9]{64}$/i.test(params.get('resetToken') || '')
    ? params.get('resetToken')
    : '';
  const verifyToken = /^[a-f0-9]{64}$/i.test(params.get('verifyToken') || '')
    ? params.get('verifyToken')
    : '';
  const join = cleanJoinCode(params.get('join'));
  const next = safeReturnPath(params.get('next'), '');
  return {
    mode: resetToken ? 'reset' : verifyToken ? 'verify' : cleanAccountMode(params.get('mode')),
    next: next || (join.length === 6 ? `/circle.html?join=${join}` : ''),
    join: join.length === 6 ? join : '',
    resetToken,
    verifyToken,
  };
}

export function accountReturnTarget({ next = '', join = '', joined = false } = {}) {
  const cleanJoin = cleanJoinCode(join);
  if (cleanJoin.length === 6 && !joined) return `/circle.html?join=${cleanJoin}`;
  return safeReturnPath(next, '/today.html');
}
