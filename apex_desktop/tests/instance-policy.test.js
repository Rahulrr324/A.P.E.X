import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SECOND_INSTANCE_ACTION,
  instanceLockDecision,
  secondInstanceAction,
} from '../src/instance-policy.js';

test('only a literal true keeps the process running', () => {
  assert.equal(instanceLockDecision(true).keepRunning, true, 'literal true keeps running');
  for (const value of [false, undefined, 0, 1, 'true', null]) {
    assert.equal(
      instanceLockDecision(value).keepRunning,
      false,
      `keepRunning must be false for ${String(value)}`,
    );
  }
});

test('instanceLockDecision output is frozen and cannot be changed', () => {
  const decision = instanceLockDecision(true);
  assert.ok(Object.isFrozen(decision));
  assert.throws(() => {
    decision.keepRunning = false;
  }, TypeError);
  assert.equal(decision.keepRunning, true, 'the mutation did not land');
});

test('secondInstanceAction shows the main window only for a literal true', () => {
  assert.deepEqual(secondInstanceAction(true), { action: 'show-main-window' });
  for (const value of [false, undefined, 0, 1, 'true', null, {}, []]) {
    assert.deepEqual(
      secondInstanceAction(value),
      { action: 'ignore' },
      `ignore for ${String(value)}`,
    );
  }
});

test('secondInstanceAction output is frozen and the action constant is exact', () => {
  const decision = secondInstanceAction(false);
  assert.ok(Object.isFrozen(decision));
  assert.throws(() => {
    decision.action = 'show-main-window';
  }, TypeError);
  assert.equal(SECOND_INSTANCE_ACTION, 'show-main-window');
});

test('the module output carries no token, dataDir, or server-start wording', () => {
  const output = JSON.stringify({
    action: SECOND_INSTANCE_ACTION,
    lock: instanceLockDecision(true),
    lockRefused: instanceLockDecision(false),
    show: secondInstanceAction(true),
    ignore: secondInstanceAction(false),
  }).toLowerCase();
  for (const forbidden of ['token', 'datadir', 'data_dir', 'server', 'spawn', 'listen']) {
    assert.ok(!output.includes(forbidden), `output must not contain "${forbidden}"`);
  }
});
