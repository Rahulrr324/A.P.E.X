import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveUiUrl } from '../src/ui-url.js';

test('the URL comes from APEX_UI_URL when no --url argument is given', () => {
  const result = resolveUiUrl([], { APEX_UI_URL: 'http://127.0.0.1:41234/' });
  assert.deepEqual(result, {
    ok: true,
    url: 'http://127.0.0.1:41234/',
    source: 'APEX_UI_URL',
  });
});

test('--url=VALUE wins over the environment', () => {
  const result = resolveUiUrl(
    ['--url=http://127.0.0.1:5000/'],
    { APEX_UI_URL: 'http://127.0.0.1:41234/' },
  );
  assert.deepEqual(result, { ok: true, url: 'http://127.0.0.1:5000/', source: '--url' });
});

test('--url VALUE (space-separated) also wins over the environment', () => {
  const result = resolveUiUrl(
    ['--url', 'http://[::1]:5000/'],
    { APEX_UI_URL: 'http://127.0.0.1:41234/' },
  );
  assert.deepEqual(result, { ok: true, url: 'http://[::1]:5000/', source: '--url' });
});

test('other argv tokens do not confuse the scan', () => {
  // Electron's argv carries the electron binary and the app path before user arguments.
  const result = resolveUiUrl(
    ['/usr/bin/electron', '.', '--enable-logging', '--url=http://127.0.0.1:9/'],
    {},
  );
  assert.deepEqual(result, { ok: true, url: 'http://127.0.0.1:9/', source: '--url' });
});

test('the first --url wins when the flag is repeated', () => {
  const result = resolveUiUrl(
    ['--url=http://127.0.0.1:1/', '--url=http://127.0.0.1:2/'],
    {},
  );
  assert.deepEqual(result, { ok: true, url: 'http://127.0.0.1:1/', source: '--url' });
});

test('nothing to load is a clear error naming both mechanisms', () => {
  const result = resolveUiUrl([], {});
  assert.equal(result.ok, false);
  assert.match(result.error, /--url/);
  assert.match(result.error, /APEX_UI_URL/);
});

test('an empty APEX_UI_URL counts as missing, not as a URL', () => {
  const result = resolveUiUrl([], { APEX_UI_URL: '' });
  assert.equal(result.ok, false);
  assert.match(result.error, /no UI URL/);
});

test('--url with no value is an error, not a fall-through to the environment', () => {
  for (const argv of [['--url'], ['--url', '--other'], ['--url=']]) {
    const result = resolveUiUrl(argv, { APEX_UI_URL: 'http://127.0.0.1:1/' });
    assert.equal(result.ok, false, `argv ${JSON.stringify(argv)} must fail`);
    assert.match(result.error, /--url argument needs a value/);
  }
});

test('parsing does not judge the URL: a non-loopback value parses and reaches main.js', () => {
  // The loopback gate is isLoopbackUrl() in main.js, not here — this pins the boundary so
  // nobody moves the security decision into the parser by accident.
  const result = resolveUiUrl(['--url=https://example.com/'], {});
  assert.deepEqual(result, { ok: true, url: 'https://example.com/', source: '--url' });
});
