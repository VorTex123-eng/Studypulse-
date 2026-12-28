'use client';
import { useEffect, useState } from 'react';
import { emailLooksValid, normalizeEmail, passwordChecks, passwordProblem } from '../lib/account.js';

// Account UI for the dedicated account.html page only. One panel, clear
// states: create (fresh or guest upgrade), sign in, forgot, reset, and
// signed-in settings with material sync and change password.
export default function AccountPanel({
  profile = null,
  hasLocalData = false,
  materialWords = 0,
  initialMode = 'create',
  resetToken = '',
  verifyToken = '',
  notice = '',
  onSignUp,
  onLogIn,
  onForgot,
  onReset,
  onVerifyEmail,
  onResendVerification,
  onGuest,
  onToggleMaterialSync,
  onChangePassword,
  onDeleteAccount,
  onSignOut,
  onModeChange,
}) {
  const [mode, setMode] = useState(resetToken ? 'reset' : verifyToken ? 'verify' : ['create', 'login', 'forgot'].includes(initialMode) ? initialMode : 'create');
  const [name, setName] = useState(profile && !profile.guest ? profile.name : '');
  const [email, setEmail] = useState(profile?.email || '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [materialSync, setMaterialSync] = useState(Boolean(profile?.materialSync));
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(notice || '');
  const [msgKind, setMsgKind] = useState(notice ? 'info' : '');
  const [successAction, setSuccessAction] = useState(null);
  const idPrefix = 'account';
  const isUpgrade = Boolean(profile && !profile.account);
  const checks = passwordChecks(password, email, name);

  useEffect(() => { if (resetToken) setMode('reset'); }, [resetToken]);
  useEffect(() => { if (verifyToken) setMode('verify'); }, [verifyToken]);
  useEffect(() => {
    if (!resetToken && !verifyToken && ['create', 'login', 'forgot'].includes(initialMode)) setMode(initialMode);
  }, [initialMode, resetToken, verifyToken]);
  useEffect(() => {
    if (notice) {
      setMsg(notice);
      setMsgKind('info');
      setSuccessAction(null);
    }
  }, [notice]);
  useEffect(() => { setMaterialSync(Boolean(profile?.materialSync)); }, [profile?.materialSync]);

  function switchMode(next) {
    setMode(next);
    setPassword('');
    setConfirm('');
    setCurrentPassword('');
    setMsg('');
    setMsgKind('');
    setSuccessAction(null);
    onModeChange?.(next);
  }

  async function run(kind, work, onError) {
    setBusy(kind);
    setMsg('');
    setMsgKind('');
    setSuccessAction(null);
    try {
      const result = await work();
      const message = typeof result === 'string' ? result : result?.message;
      if (message) {
        setMsg(message);
        setMsgKind('ok');
      }
      if (result && typeof result === 'object' && result.redirectTo) {
        setSuccessAction({
          href: result.redirectTo,
          label: result.redirectLabel || 'Continue',
        });
        if (result.autoRedirect) {
          setTimeout(() => { window.location.assign(result.redirectTo); }, 1200);
        }
      }
    } catch (error) {
      onError?.();
      setMsg(error?.message || 'Something went wrong. Try again.');
      setMsgKind('error');
    } finally {
      setBusy('');
    }
  }

  function validateEmailPassword(needName) {
    if (needName && !name.trim()) return 'Add your name first.';
    if (!emailLooksValid(email)) return 'That email looks invalid. Check it and try again.';
    return '';
  }

  async function submitCreate(event) {
    event.preventDefault();
    const problem = validateEmailPassword(true) || passwordProblem(password, email, name)
      || (password !== confirm ? 'Passwords do not match. Type the same password twice.' : '');
    if (problem) { setMsg(problem); setMsgKind('error'); return; }
    await run('create', async () => {
      const message = await onSignUp({
        name: name.trim(),
        email: normalizeEmail(email),
        password,
        materialSync,
      });
      setPassword('');
      setConfirm('');
      return message;
    });
  }

  async function submitLogin(event) {
    event.preventDefault();
    const problem = validateEmailPassword(false) || (!password ? 'Add your password.' : '');
    if (problem) { setMsg(problem); setMsgKind('error'); return; }
    await run('login', async () => {
      const message = await onLogIn({ email: normalizeEmail(email), password });
      setPassword('');
      return message;
    });
  }

  async function submitForgot(event) {
    event.preventDefault();
    const problem = validateEmailPassword(false);
    if (problem) { setMsg(problem); setMsgKind('error'); return; }
    await run('forgot', () => onForgot({ email: normalizeEmail(email) }));
  }

  async function submitReset(event) {
    event.preventDefault();
    const problem = passwordProblem(password, email, name)
      || (password !== confirm ? 'Passwords do not match. Type the same password twice.' : '');
    if (problem) { setMsg(problem); setMsgKind('error'); return; }
    await run('reset', async () => {
      const message = await onReset({ token: resetToken, password });
      setPassword('');
      setConfirm('');
      return message;
    });
  }

  async function submitVerify(event) {
    event.preventDefault();
    await run('verify', () => onVerifyEmail({ token: verifyToken }));
  }

  async function submitChangePassword(event) {
    event.preventDefault();
    const problem = (!currentPassword ? 'Add your current password.' : '')
      || passwordProblem(password, profile?.email || '', profile?.name || '')
      || (password !== confirm ? 'New passwords do not match.' : '');
    if (problem) { setMsg(problem); setMsgKind('error'); return; }
    await run('change', async () => {
      const message = await onChangePassword({ currentPassword, newPassword: password });
      setCurrentPassword('');
      setPassword('');
      setConfirm('');
      return message;
    });
  }

  async function submitDeleteAccount(event) {
    event.preventDefault();
    if (!deletePassword) { setMsg('Add your password to confirm deletion.'); setMsgKind('error'); return; }
    if (deleteConfirm.trim() !== 'DELETE') { setMsg('Type DELETE exactly to confirm. Nothing was deleted.'); setMsgKind('error'); return; }
    await run('delete', async () => {
      const message = await onDeleteAccount({ password: deletePassword });
      setDeletePassword('');
      setDeleteConfirm('');
      return message;
    });
  }

  const passwordField = (label, value, setValue, autoComplete) => (
    <>
      <label htmlFor={`${idPrefix}-${label.replace(/\s+/g, '-').toLowerCase()}`}>{label}</label>
      <div className="account-password-row">
        <input
          id={`${idPrefix}-${label.replace(/\s+/g, '-').toLowerCase()}`}
          type={showPassword ? 'text' : 'password'}
          autoComplete={autoComplete}
          maxLength="128"
          value={value}
          onChange={event => setValue(event.target.value.slice(0, 128))}
          required
        />
        <button type="button" className="account-show" onClick={() => setShowPassword(v => !v)} aria-pressed={showPassword}>
          {showPassword ? 'Hide' : 'Show'}
        </button>
      </div>
    </>
  );

  const checksList = (
    <ul className="account-checks" aria-label="Password requirements">
      {checks.map(check => (
        <li key={check.id} className={check.ok ? 'ok' : ''}>
          <span aria-hidden="true">{check.ok ? '✓' : '○'}</span>{check.label}
        </li>
      ))}
    </ul>
  );

  const message = msg ? (
    <div className={`account-msg ${msgKind}`} role={msgKind === 'error' ? 'alert' : 'status'}>
      <span>{msg}</span>
      {successAction && (
        <a className="btn lime account-continue" href={successAction.href}>{successAction.label}</a>
      )}
    </div>
  ) : null;

  if (mode === 'verify') {
    return (
      <div className="account-panel">
        <h3>Confirm your email</h3>
        <p className="muted small">
          One tap finishes it. The link works once and expires 24 hours after it was sent.
          You can keep using StudyPulse either way, this only confirms the email is yours.
        </p>
        <form onSubmit={submitVerify}>
          {message}
          {!successAction && (
            <button className="btn lime" type="submit" disabled={Boolean(busy) || !verifyToken}>
              {busy === 'verify' ? 'Confirming…' : 'Confirm my email'}
            </button>
          )}
        </form>
        {!successAction && (
          <p className="muted small">
            Link expired or already used? Sign in, open Account settings, and ask for a new confirmation email.
          </p>
        )}
      </div>
    );
  }

  if (profile?.account && mode !== 'reset' && mode !== 'forgot') {
    const expiry = profile.sessionExpiresAt
      ? new Date(profile.sessionExpiresAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
      : '';
    return (
      <div className="account-panel">
        <h3>Account settings</h3>
        <p className="muted small">Your account, material sync and password live here, on their own page.</p>
        <div className="account-status">
          <b>Account active</b>
          <span>{profile.email}</span>
          {expiry && <span>Signed in on this device until {expiry}, unless you sign out.</span>}
          <span>{profile.emailVerified ? 'Email confirmed.' : 'Email not confirmed yet. You can keep using StudyPulse, this only proves the email is yours. Confirm on any device and this page updates by itself, no refresh needed.'}</span>
        </div>
        {!profile.emailVerified && (
          <button
            className="btn ghost"
            type="button"
            disabled={Boolean(busy)}
            onClick={() => run('resend', onResendVerification)}
          >
            {busy === 'resend' ? 'Sending…' : 'Send confirmation email'}
          </button>
        )}
        <label className="account-check-row">
          <input
            type="checkbox"
            checked={materialSync}
            disabled={Boolean(busy)}
            onChange={event => {
              const next = event.target.checked;
              setMaterialSync(next);
              run('material', () => onToggleMaterialSync(next), () => setMaterialSync(!next));
            }}
          />
          <span>
            <b>Sync my material to my account</b>
            <small>Your notes follow you to another phone. Off means material text stays on this device.</small>
          </span>
        </label>
        <details className="account-details">
          <summary>Change password</summary>
          <form onSubmit={submitChangePassword}>
            {passwordField('Current password', currentPassword, setCurrentPassword, 'current-password')}
            {passwordField('New password', password, setPassword, 'new-password')}
            {passwordField('Repeat new password', confirm, setConfirm, 'new-password')}
            {checksList}
            <button className="btn lime" type="submit" disabled={Boolean(busy)}>
              {busy === 'change' ? 'Changing…' : 'Change password'}
            </button>
          </form>
        </details>
        <details className="account-details account-danger">
          <summary>Delete account</summary>
          <p className="muted small">
            This deletes your account sign-in, diagnostic, synced material, sessions and progress,
            circle memberships, and your messages and board posts. Circles you admin pass to the
            longest-standing other member. A circle with only you is deleted. Other members keep
            their own work. This cannot be undone.
          </p>
          <form onSubmit={submitDeleteAccount}>
            {passwordField('Password to confirm deletion', deletePassword, setDeletePassword, 'current-password')}
            <label htmlFor={`${idPrefix}-delete-confirm`}>Type DELETE to confirm</label>
            <input
              id={`${idPrefix}-delete-confirm`}
              autoComplete="off"
              placeholder="DELETE"
              maxLength="6"
              value={deleteConfirm}
              onChange={event => setDeleteConfirm(event.target.value.slice(0, 6))}
              required
            />
            <button
              className="btn account-delete-btn"
              type="submit"
              disabled={Boolean(busy) || !deletePassword || deleteConfirm.trim() !== 'DELETE'}
            >
              {busy === 'delete' ? 'Deleting account…' : 'Delete my account permanently'}
            </button>
          </form>
        </details>
        {message}
        <button className="btn ghost" type="button" disabled={Boolean(busy)} onClick={() => run('signout', onSignOut)}>
          {busy === 'signout' ? 'Signing out…' : 'Sign out and clear this device'}
        </button>
      </div>
    );
  }

  return (
    <div className="account-panel">
      {mode !== 'reset' && mode !== 'verify' && (
        <div className="account-tabs" role="tablist" aria-label="Account options">
          <button type="button" role="tab" aria-selected={mode === 'create'} className={mode === 'create' ? 'on' : ''} onClick={() => switchMode('create')}>
            Create account
          </button>
          <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'on' : ''} onClick={() => switchMode('login')}>
            Sign in
          </button>
        </div>
      )}

      {mode === 'create' && (
        <form onSubmit={submitCreate}>
          <h3>{isUpgrade ? 'Save this guest work to an account' : 'Create your account'}</h3>
          <p className="muted small">
            {isUpgrade
              ? 'Your diagnostic, material, circle and progress stay exactly as they are. They just gain a password and follow you to another phone.'
              : hasLocalData
                ? 'This device already has StudyPulse data. Creating an account attaches that diagnostic, circle and progress to you.'
                : 'Your diagnostic, circle and progress will follow you to another phone.'}
          </p>
          <label htmlFor={`${idPrefix}-name`}>Your name</label>
          <input id={`${idPrefix}-name`} autoComplete="name" maxLength="60" placeholder="e.g. Eghosa" value={name} onChange={event => setName(event.target.value.slice(0, 60))} required />
          <label htmlFor={`${idPrefix}-email`}>Email</label>
          <input id={`${idPrefix}-email`} type="email" autoComplete="email" maxLength="254" placeholder="you@university.edu" value={email} onChange={event => setEmail(event.target.value.slice(0, 254))} required />
          {passwordField('Password', password, setPassword, 'new-password')}
          {passwordField('Repeat password', confirm, setConfirm, 'new-password')}
          {checksList}
          <label className="account-check-row">
            <input type="checkbox" checked={materialSync} onChange={event => setMaterialSync(event.target.checked)} />
            <span>
              <b>Sync my material to my account</b>
              <small>
                {materialWords
                  ? `Your current material, about ${materialWords} words, will be saved to your account so another phone can open it.`
                  : 'Material you add later will be saved to your account so another phone can open it.'}
                {' '}Off means material text stays on this device.
              </small>
            </span>
          </label>
          {message}
          <button className="btn lime" type="submit" disabled={Boolean(busy)}>
            {busy === 'create' ? 'Creating account…' : isUpgrade ? 'Create account and keep my work' : 'Create account'}
          </button>
        </form>
      )}

      {mode === 'login' && (
        <form onSubmit={submitLogin}>
          <h3>Sign in</h3>
          <p className="muted small">Use the email and password from your StudyPulse account. Your diagnostic, circle and progress load from your account.</p>
          <label htmlFor={`${idPrefix}-login-email`}>Email</label>
          <input id={`${idPrefix}-login-email`} type="email" autoComplete="email" maxLength="254" placeholder="you@university.edu" value={email} onChange={event => setEmail(event.target.value.slice(0, 254))} required />
          {passwordField('Password', password, setPassword, 'current-password')}
          {message}
          <button className="btn lime" type="submit" disabled={Boolean(busy)}>
            {busy === 'login' ? 'Signing in…' : 'Sign in'}
          </button>
          <button type="button" className="account-link" onClick={() => switchMode('forgot')}>Forgot password?</button>
        </form>
      )}

      {mode === 'forgot' && (
        <form onSubmit={submitForgot}>
          <h3>Reset password</h3>
          <p className="muted small">Add your account email. If reset email is ready, a link that expires in 30 minutes will be sent. If it is not ready, we will say so plainly.</p>
          <label htmlFor={`${idPrefix}-forgot-email`}>Email</label>
          <input id={`${idPrefix}-forgot-email`} type="email" autoComplete="email" maxLength="254" placeholder="you@university.edu" value={email} onChange={event => setEmail(event.target.value.slice(0, 254))} required />
          {message}
          <button className="btn lime" type="submit" disabled={Boolean(busy)}>
            {busy === 'forgot' ? 'Checking…' : 'Send reset link'}
          </button>
          <button type="button" className="account-link" onClick={() => switchMode('login')}>Back to sign in</button>
        </form>
      )}

      {mode === 'reset' && (
        <form onSubmit={submitReset}>
          <h3>Choose a new password</h3>
          <p className="muted small">This reset link works once and expires 30 minutes after it was created. Other devices will be signed out.</p>
          {passwordField('New password', password, setPassword, 'new-password')}
          {passwordField('Repeat new password', confirm, setConfirm, 'new-password')}
          {checksList}
          {message}
          <button className="btn lime" type="submit" disabled={Boolean(busy)}>
            {busy === 'reset' ? 'Resetting…' : 'Reset password and sign in'}
          </button>
          <button type="button" className="account-link" onClick={() => switchMode('forgot')}>Request a new reset link</button>
          <button type="button" className="account-link" onClick={() => switchMode(profile?.account ? 'settings' : 'login')}>
            {profile?.account ? 'Back to account settings' : 'Back to sign in'}
          </button>
        </form>
      )}

      {onGuest && mode !== 'reset' && mode !== 'verify' && !successAction && (
        <div className="account-guest">
          <span>Just looking?</span>
          <button className="btn ghost" type="button" onClick={onGuest}>{profile?.guest ? 'Continue or start as a new guest' : 'Continue as guest'}</button>
          <small>{profile?.guest ? 'Same student keeps guest work. A new student clears it from this device.' : 'Guest work stays on this device until you create an account.'}</small>
        </div>
      )}
    </div>
  );
}
