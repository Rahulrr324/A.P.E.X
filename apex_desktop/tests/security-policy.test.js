import test from 'node:test';
import assert from 'node:assert/strict';

import {
  LOOPBACK_HOSTS,
  requiredWebPreferences,
  isLoopbackUrl,
  navigationDecision,
  windowOpenDecision,
} from '../src/security-policy.js';

test('the loopback host set mirrors apex_app: 127.0.0.1 and ::1 only', () => {
  assert.ok(Object.isFrozen(LOOPBACK_HOSTS));
  assert.deepEqual([...LOOPBACK_HOSTS], ['127.0.0.1', '::1']);
});

test('requiredWebPreferences is exactly contextIsolation on, nodeIntegration off, sandbox on', () => {
  const prefs = requiredWebPreferences();
  assert.deepEqual(prefs, {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  });
  assert.ok(Object.isFrozen(prefs), 'the policy object must not be mutable by a caller');
});

test('the loopback UI URL, on either loopback host and any port, is allowed', () => {
  assert.equal(isLoopbackUrl('http://127.0.0.1:41234/api/state'), true);
  assert.equal(isLoopbackUrl('http://127.0.0.1:0/'), true);
  assert.equal(isLoopbackUrl('http://127.0.0.1/'), true);
  assert.equal(isLoopbackUrl('http://[::1]:41234/'), true);
});

test('everything that is not the loopback UI URL is denied', () => {
  const denied = [
    'https://127.0.0.1/',          // wrong scheme: apex_app serves plain http
    'http://localhost:41234/',     // not a host apex_app answers to
    'http://127.0.0.1.example.com/', // look-alike hostname
    'http://example.com/',
    'https://example.com/',
    'file:///etc/passwd',
    'file:///home/user/.apex/data',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'chrome://settings',
    'app://./index.html',
    'http://user:pass@127.0.0.1/', // credentials in the URL
    'not a url at all',
    '',
  ];
  for (const url of denied) assert.equal(isLoopbackUrl(url), false, `must deny ${url}`);
  assert.equal(isLoopbackUrl(null), false);
  assert.equal(isLoopbackUrl(undefined), false);
  assert.equal(isLoopbackUrl(123), false);
});

test('navigationDecision allows only the loopback URL and denies the rest', () => {
  assert.deepEqual(navigationDecision('http://127.0.0.1:41234/'), { action: 'allow' });
  assert.deepEqual(navigationDecision('https://127.0.0.1/'), { action: 'deny' });
  assert.deepEqual(navigationDecision('file:///etc/passwd'), { action: 'deny' });
  assert.ok(Object.isFrozen(navigationDecision('http://127.0.0.1/')));
  assert.ok(Object.isFrozen(navigationDecision('http://example.com/')));
});

test('new windows are denied for every URL', () => {
  assert.deepEqual(windowOpenDecision(), { action: 'deny' });
  assert.deepEqual(windowOpenDecision('http://127.0.0.1:41234/'), { action: 'deny' });
  assert.deepEqual(windowOpenDecision('http://example.com/'), { action: 'deny' });
  assert.ok(Object.isFrozen(windowOpenDecision()));
});
