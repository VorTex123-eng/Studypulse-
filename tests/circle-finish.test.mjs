import test from 'node:test';
import assert from 'node:assert/strict';
import { appendSessionOnce, circleCompletionSummary, needsEarlyFinishConfirm, shouldPromptAtTimeUp } from '../lib/circleFinish.js';

test('timer zero prompts only when reflection and fuzzy are empty', () => {
  assert.equal(shouldPromptAtTimeUp({ reflection: '', fuzzy: ' ' }), true);
  assert.equal(shouldPromptAtTimeUp({ reflection: 'Rule', fuzzy: '' }), false);
  assert.equal(shouldPromptAtTimeUp({ reflection: '', fuzzy: 'Shielding' }), false);
});

test('early finish confirm matches solo rule and never blocks timer zero', () => {
  assert.equal(needsEarlyFinishConfirm({ elapsedSeconds: 30, answered: 0 }), true);
  assert.equal(needsEarlyFinishConfirm({ elapsedSeconds: 30, answered: 1 }), false);
  assert.equal(needsEarlyFinishConfirm({ elapsedSeconds: 90, answered: 0 }), false);
  assert.equal(needsEarlyFinishConfirm({ elapsedSeconds: 30, answered: 0, fromTimerZero: true }), false);
});

test('progress record is appended once by stable session id', () => {
  const record = { id: 'sess-1', minutes: 10 };
  assert.equal(appendSessionOnce([], record).length, 1);
  assert.equal(appendSessionOnce([record], record).length, 1);
});

test('completion summary keeps score and sync state', () => {
  const summary = circleCompletionSummary(
    { id: 'sess-1', at: 1, course: 'CHM101', topic: 'Periodicity', minutes: 15, answered: 4, correct: 3, score: 75, fuzzy: 'Dips' },
    { backendSaved: true, allFinished: true },
  );
  assert.deepEqual(summary, {
    id: 'sess-1', at: 1, course: 'CHM101', topic: 'Periodicity', minutes: 15,
    answered: 4, correct: 3, score: 75, fuzzy: 'Dips', reflection: '', backendSaved: true, allFinished: true,
  });
});
