'use client';
import AccountPanel from '../AccountPanel.js';

// Dedicated account page: account.html. Create, sign in, forgot/reset,
// guest upgrade and signed-in settings all live here, like a real app.
// The drawer and landing page only link to this page.
export default function AccountPage({
  s,
  signInGuest,
  accountPanelProps,
  accountRoute,
  hasLocalStudyData,
}) {
  const profile = s.profile;
  // A reset or confirmation link always wins over signed-in settings:
  // opening the emailed link while signed in must land on that link's
  // own step, never on Change password with a current-password field.
  const mode = accountPanelProps.verifyToken
    ? 'verify'
    : accountPanelProps.resetToken
      ? 'reset'
      : ['create', 'login', 'forgot', 'settings'].includes(accountRoute?.mode)
        ? (accountRoute.mode === 'settings' && !profile?.account ? 'login' : accountRoute.mode)
        : profile?.account
          ? 'settings'
          : accountPanelProps.initialMode;
  const isUpgrade = Boolean(profile && !profile.account);
  const heading = mode === 'settings'
    ? 'Account settings'
    : mode === 'login'
      ? 'Welcome back'
      : mode === 'forgot'
        ? 'Reset your password'
        : mode === 'reset'
          ? 'Choose a new password'
          : mode === 'verify'
            ? 'Confirm your email'
          : isUpgrade
            ? 'Keep your guest work'
            : 'Create your account';
  const lede = mode === 'settings'
    ? 'Material sync, password and sign out. Nothing hidden in a side menu.'
    : mode === 'login'
      ? 'Sign in and your diagnostic, circle and progress load from your account.'
      : mode === 'forgot' || mode === 'reset'
        ? 'One clear step at a time. Reset links expire after 30 minutes.'
        : mode === 'verify'
          ? 'One tap proves this email is yours. Confirmation links expire after 24 hours, and nothing is locked while you wait.'
        : isUpgrade
          ? 'Your diagnostic, material, circle and progress stay exactly as they are. They just gain a password and follow you to another phone.'
          : 'Your diagnostic, circle and progress will follow you to another phone. Guest mode still works if you are only looking.';
  // Signed out, "back" goes home, never into the invite guard loop.
  const backHref = profile ? (accountRoute?.next || '/today.html') : '/index.html';
  const backLabel = profile ? 'Back to StudyPulse' : 'Back to StudyPulse home';

  return (
    <main className="wrap account-wrap">
      <a className="account-back" href={backHref}>← {backLabel}</a>
      <div className="account-layout">
        <section className="account-intro" aria-labelledby="account-heading">
          <div className="kicker"><span className="hl-dot" aria-hidden="true" />StudyPulse account</div>
          <h1 id="account-heading">{heading}</h1>
          <p className="lede">{lede}</p>
          {accountRoute?.join && (
            <div className="account-invite-note" role="status">
              <b>Circle invite kept</b>
              <span>Code {accountRoute.join} will join after you create an account, sign in, or continue as guest.</span>
            </div>
          )}
          <ul className="account-points">
            <li><b>Diagnostic kept</b><span>Questions, report, weak topics and plan stay attached.</span></li>
            <li><b>Circle kept</b><span>Membership and personal setup follow the same identity.</span></li>
            <li><b>Progress kept</b><span>Finished sessions do not start again on another phone.</span></li>
          </ul>
          {hasLocalStudyData && !profile?.account && (
            <p className="account-local-note">
              This device already has StudyPulse work. Creating an account here attaches it instead of replacing it.
            </p>
          )}
        </section>
        <section className="card account-page-card" aria-label="Account form">
          <AccountPanel onGuest={profile?.account ? undefined : signInGuest} {...accountPanelProps} />
        </section>
      </div>
      <footer>StudyPulse · Study alone is easy to quit. Finish in a circle.</footer>
    </main>
  );
}
