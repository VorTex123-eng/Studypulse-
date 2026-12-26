import test from 'node:test';
import assert from 'node:assert/strict';
import {
  freshIslandNotifications,
  notificationLabel,
  readSeenNotificationIds,
  rememberSeenNotificationIds,
} from '../lib/notifications.js';

test('island queue keeps unread receiver notifications in order and skips seen/read/muted', () => {
  const notes = [
    { id: 'n3', kind: 'start-together', from: 'Ada', at: 30 },
    { id: 'n1', kind: 'nudge', from: 'Ada', at: 10 },
    { id: 'n2', kind: 'encourage', from: 'Tunde', at: 20, readAt: 25 },
    { id: 'n0', kind: 'encourage', from: 'Zainab', at: 5 },
  ];
  assert.deepEqual(
    freshIslandNotifications(notes, new Set(['n0'])).map(n => n.id),
    ['n1', 'n3'],
  );
  assert.deepEqual(freshIslandNotifications(notes, new Set(), { muted: true }), []);
  assert.equal(notificationLabel(notes[1]), 'Ada nudged you');
  assert.equal(notificationLabel(notes[0]), 'Ada is starting the circle session');
  assert.equal(notificationLabel({ kind: 'session-finished', from: 'Ada' }), 'Ada finished their session');
  assert.equal(notificationLabel({ kind: 'session-ended', from: 'Ada' }), 'Circle session ended');
  assert.equal(notificationLabel({ kind: 'member-joined', from: 'Tunde' }), 'Tunde joined the circle');
  assert.equal(notificationLabel({ kind: 'member-left', from: 'Tunde' }), 'Tunde left the circle');
  assert.equal(notificationLabel({ kind: 'circle-deleted', from: 'Ada' }), 'Circle deleted');
  assert.equal(notificationLabel({ kind: 'material-shared', from: 'Ada' }), 'Ada shared material');
});

test('seen island notifications persist across page loads', () => {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  };
  rememberSeenNotificationIds(storage, new Set(['n1', 'n2']));
  assert.deepEqual([...readSeenNotificationIds(storage)], ['n1', 'n2']);
});
