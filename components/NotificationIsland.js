'use client';
import { useEffect, useRef, useState } from 'react';
import { notificationLabel } from '../lib/notifications.js';

const KIND_MARK = {
  nudge: '↗',
  encourage: '♥',
  'start-together': '▶',
  'start-cancelled': '×',
  'session-finished': '✓',
  'session-ended': '■',
  'member-joined': '+',
  'member-left': '←',
  'member-removed': '×',
  'circle-deleted': '×',
  'material-shared': '▦',
};

export default function NotificationIsland({ queue, onDismiss, onJoin }) {
  const active = queue[0] || null;
  const [phase, setPhase] = useState('compact');
  const [paused, setPaused] = useState(false);
  const closingRef = useRef(false);
  const reducedRef = useRef(false);

  useEffect(() => {
    if (!active) return undefined;
    closingRef.current = false;
    reducedRef.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setPhase(reducedRef.current ? 'expanded' : 'compact');
    if (reducedRef.current) return undefined;
    const expandTimer = setTimeout(() => setPhase('expanded'), 620);
    return () => clearTimeout(expandTimer);
  }, [active?.id]);

  useEffect(() => {
    if (!active || phase !== 'expanded' || paused) return undefined;
    const collapseTimer = setTimeout(() => close('auto'), reducedRef.current ? 9000 : 6800);
    return () => clearTimeout(collapseTimer);
    // close is intentionally recreated with the active notification.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, phase, paused]);

  function close(action) {
    if (!active || closingRef.current) return;
    closingRef.current = true;
    const finish = () => {
      if (action === 'join') onJoin(active);
      else onDismiss(active);
    };
    if (reducedRef.current) {
      finish();
      return;
    }
    setPhase('collapsing');
    setTimeout(finish, 430);
  }

  if (!active) return null;

  const label = notificationLabel(active);
  const initial = String(active.from || 'S').trim().charAt(0).toUpperCase() || 'S';
  const expanded = phase === 'expanded';

  return (
    <div
      className={`notification-island phase-${phase}`}
      role="status"
      aria-live="polite"
      aria-label={`${label}. ${active.text || ''}`}
      data-notification-id={active.id}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="notification-island-compact" aria-hidden={expanded}>
        <span className="notification-island-mark">{KIND_MARK[active.kind] || '●'}</span>
        <span className="notification-island-pulse" />
        <span className="notification-island-avatar small">{initial}</span>
      </div>
      <div className="notification-island-body" aria-hidden={!expanded}>
        <div className="notification-island-avatar" aria-hidden="true">{initial}</div>
        <div className="notification-island-copy">
          <div className="notification-island-kicker">
            <span>{{'start-together':'Start together','start-cancelled':'Start cancelled','session-finished':'Session finished','session-ended':'Circle session ended','member-joined':'Member joined','member-left':'Member left','member-removed':'Circle update','circle-deleted':'Circle deleted','material-shared':'Shared material',encourage:'Encouragement',nudge:'Circle nudge'}[active.kind] || 'Circle update'}</span>
            {queue.length > 1 && <span className="notification-island-count">+{queue.length - 1} waiting</span>}
          </div>
          <b>{label}</b>
          <p>{active.text}</p>
        </div>
        <div className="notification-island-actions">
          <button type="button" className="notification-island-join" tabIndex={expanded ? 0 : -1} onClick={() => close('join')}>
            {active.kind === 'start-together' ? 'Open circle' : active.kind === 'circle-deleted' || active.kind === 'member-removed' ? 'Okay' : 'View circle'}
          </button>
          <button type="button" className="notification-island-dismiss" tabIndex={expanded ? 0 : -1} onClick={() => close('dismiss')} aria-label={`Dismiss notification from ${active.from || 'circle member'}`}>
            ×
          </button>
        </div>
      </div>
    </div>
  );
}
