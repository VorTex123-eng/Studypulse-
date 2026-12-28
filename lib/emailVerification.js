// Instant email-confirmation sync.
//
// The confirmation link stays the mechanism. While an account is
// unverified, every signed-in device subscribes to the reactive
// study:getMyState query, so confirming on a phone updates the laptop
// without a refresh: the reminder banner clears everywhere, and the
// account page shows the confirmed state, then moves to Today.
// Unverified accounts keep full use either way. Nothing is locked.

export const EMAIL_CONFIRMED_REDIRECT = '/today.html';
export const EMAIL_CONFIRMED_DELAY_MS = 1200;

// True only when the server state is this same account, now verified.
export function serverEmailConfirmed(server, profile) {
  return Boolean(
    profile?.account
    && !profile.emailVerified
    && server?.user?.account
    && server.user.emailVerified
    && server.user.email
    && profile.email
    && String(server.user.email).toLowerCase() === String(profile.email).toLowerCase(),
  );
}

// The account page celebrates and redirects only on a real transition:
// this device saw the account unverified, and it is verified now. A
// page that loads already verified (account settings later) stays put.
export function shouldShowEmailConfirmed({ section, profile, wasUnverified, handled }) {
  return Boolean(
    section === 'account'
    && profile?.account
    && profile.emailVerified
    && wasUnverified
    && !handled,
  );
}
