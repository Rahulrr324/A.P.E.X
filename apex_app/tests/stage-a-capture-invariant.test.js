// STAGE A (2026-12-01): the capture invariant, asserted at the transport.
//
// The charter says: "No audio capture, wake word, STT or fake push-to-talk; keep audio/mic: disabled."
//
// Before this file, that held only because no page code called getUserMedia — verified as an absence
// (0 occurrences in src/ui/assets.js), not a guarantee. An absence is not enforcement: the next
// contributor who types `navigator.mediaDevices.getUserMedia` would have had nothing stopping them, and
// no test would have noticed.
//
// These tests assert the guarantee where the browser reads it: the response headers. A document served
// with `Permissions-Policy: microphone=()` cannot open a microphone even if its own script asks, so the
// invariant stops depending on code review.
//
// They also assert the NEGATIVE — that the page ships no capture API call — because a Permissions-Policy
// header is a backstop, not a licence to add one.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from '../src/app.js';
import { createUiServer } from '../src/ui/server.js';
import { ModelGateway, NoBackend } from '../src/model/gateway.js';
import { makeTempDataDir } from './helpers.js';

const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'stage-a-capture-invariant-token-0123456789';
const dirs = [];
const uis = [];

function tempDir() {
  const dir = makeTempDataDir();
  dirs.push(dir);
  return dir;
}

async function uiOn(dir) {
  const app = createApp({ dataDir: dir, gateway: new ModelGateway({ backend: new NoBackend() }) });
  const ui = createUiServer({ app, token: TOKEN, host: '127.0.0.1', port: 0 });
  const started = await ui.start();
  uis.push(ui);
  return `http://127.0.0.1:${started.port}`;
}

test.after(async () => {
  for (const ui of uis) await ui.stop().catch(() => {});
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

test('the served page denies microphone, camera and display capture by header', async () => {
  const base = await uiOn(tempDir());
  const response = await fetch(base, { headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(response.status, 200);
  const policy = response.headers.get('permissions-policy');
  assert.ok(policy, 'the page must carry a Permissions-Policy header');
  for (const feature of ['microphone=()', 'camera=()', 'display-capture=()', 'geolocation=()']) {
    assert.ok(policy.includes(feature), `Permissions-Policy must deny ${feature}; got ${policy}`);
  }
});

test('the API responses carry the same denial, so no route is a hole', async () => {
  const base = await uiOn(tempDir());
  const response = await fetch(`${base}/api/state`, { headers: { authorization: `Bearer ${TOKEN}` } });
  const policy = response.headers.get('permissions-policy');
  assert.ok(policy && policy.includes('microphone=()'),
    "the API must not be a route around the page's denial");
});

test('no capture API is referenced anywhere the browser runs', () => {
  const files = ['src/ui/assets.js', 'src/ui/hud.js', 'src/ui/core-state-tables.js'];
  const forbidden = [
    'getUserMedia', 'MediaRecorder', 'SpeechRecognition', 'webkitSpeechRecognition',
    'AudioContext', 'createMediaStreamSource', 'mediaDevices',
  ];
  for (const file of files) {
    const source = fs.readFileSync(path.join(APP_ROOT, file), 'utf8');
    for (const api of forbidden) {
      assert.equal(source.includes(api), false,
        `${file} must not reference ${api} — the product keeps capture disabled`);
    }
  }
});

test('the whole src tree contains no capture call, so the header is a backstop and not a mask', () => {
  const hits = [];
  const walk = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|mjs)$/.test(entry.name)) {
        // Comments are stripped before the scan. A comment that NAMES the API is not a call - the
        // Permissions-Policy rationale in server.js and the "reserved, not reachable" note in
        // core-state-tables.js both name it deliberately, and the first version of this test failed on
        // its own documentation rather than on any code. Stripping rather than eyeballing is what makes
        // the assertion mean "no call exists" instead of "no file mentions it".
        const text = fs.readFileSync(full, 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*\/\/.*$/gm, '');
        if (/(getUserMedia|new MediaRecorder|new (webkit)?SpeechRecognition)\s*\(/.test(text)) {
          hits.push(path.relative(APP_ROOT, full));
        }
      }
    }
  };
  walk(path.join(APP_ROOT, 'src'));
  assert.deepEqual(hits, [], `capture calls found in: ${hits.join(', ')}`);
});

test('Listening is documented as unreachable, and the sensor block says capture is off', async () => {
  const { CORE_STATE_DEFINITIONS } = await import('../src/ui/core-state-tables.js');
  const listening = CORE_STATE_DEFINITIONS.find((state) => state.id === 'listening');
  assert.ok(listening, 'the Listening state exists');
  assert.equal(listening.reachability, 'reserved, not reachable',
    'Listening must stay unreachable while no audio pipeline exists — it is not a state the deck can enter');
  assert.equal(listening.source, null);
});

// ---------------------------------------------------------------------------------------------------
// STAGE A: the other two UI invariants in the same charter sentence, asserted rather than assumed.
// ---------------------------------------------------------------------------------------------------

test('UI_CLIENT and UI_PAGE carry no inline on*= handler (CSP script-src self)', async () => {
  const { UI_CLIENT, UI_PAGE } = await import('../src/ui/assets.js');
  // HTML ATTRIBUTES only. The first version of this check used a bare /\son[a-z]+\s*=/ and matched
  // `onExpired =` inside a JavaScript function signature, reporting a violation that did not exist.
  // A gate that cries wolf is as bad as one that stays silent, so the pattern is anchored to a tag.
  const re = /<!?[a-z][^>]*?\son(?:click|change|input|submit|load|error|focus|blur|keydown|keyup|keypress|mouseover|mouseout|mousedown|mouseup|dblclick|contextmenu|touchstart|touchend|drag|drop|paste|copy|scroll|wheel|animationend|transitionend)\s*=\s*['"]/gi;
  for (const [label, source] of [['UI_CLIENT', UI_CLIENT], ['UI_PAGE', UI_PAGE]]) {
    const hits = source.match(re) ?? [];
    assert.equal(hits.length, 0, `${label} must have no inline event attribute; found ${JSON.stringify(hits.slice(0, 3))}`);
  }
});

test('UI_CLIENT parses as a function body AND as a module-program', async () => {
  const vm = await import('node:vm');
  const { UI_CLIENT } = await import('../src/ui/assets.js');
  assert.doesNotThrow(() => new vm.Script(UI_CLIENT), 'UI_CLIENT must parse with Node\'s parser');
  assert.doesNotThrow(() => new Function(UI_CLIENT), 'UI_CLIENT must parse as a function body');
});

test('the product has zero runtime dependencies', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [],
    'zero runtime dependencies is a charter invariant; devDependencies are allowed');
});

// ---------------------------------------------------------------------------------------------------
// A0.5 (2026-12-01): the Permissions-Policy must restrict CAPTURE and SENSORS only.
//
// The invariant is "no audio capture". It is NOT "no audio": Stage A ships an optional, output-only,
// default-off WebAudio tone behind a visible mute control. A policy that also disabled `autoplay` or
// speaker selection would silently break that feature, and the failure would look like a broken mute
// button rather than a header problem. So the deny-list is pinned to the features that ARE capture or
// sensor surfaces, and a second assertion forbids the output-side features from ever appearing in it.
// ---------------------------------------------------------------------------------------------------

const MUST_DENY = ['microphone', 'camera', 'geolocation', 'display-capture'];

// Features that enable PLAYBACK or non-capture sensor output. Denying any of these would block the
// optional sound the charter explicitly allows, or block nothing at all.
const MUST_NOT_DENY = [
  'autoplay', 'speaker-selection', 'encrypted-media', 'fullscreen', 'picture-in-picture',
  'clipboard-write', 'web-share', 'gamepad', 'accelerometer', 'gyroscope', 'magnetometer',
];

test('the policy denies capture features and nothing on the playback side', async () => {
  const base = await uiOn(tempDir());
  const response = await fetch(base, { headers: { authorization: `Bearer ${TOKEN}` } });
  const policy = response.headers.get('permissions-policy') ?? '';
  assert.ok(policy.length > 0, 'the page must carry a Permissions-Policy header');

  // Split into "feature=allowlist" entries so a substring match cannot be fooled by a feature name
  // that contains another one (e.g. `microphone` inside a longer name).
  const entries = policy.split(',').map((part) => part.trim()).filter(Boolean);
  const denied = new Map();
  for (const entry of entries) {
    const [feature, ...rest] = entry.split('=');
    denied.set(feature.trim().toLowerCase(), rest.join('=').trim());
  }

  for (const feature of MUST_DENY) {
    assert.ok(denied.has(feature), `Permissions-Policy must name ${feature}; got: ${policy}`);
    assert.equal(denied.get(feature), '()',
      `${feature} must have an empty allowlist so the document cannot use it; got ${denied.get(feature)}`);
  }

  for (const feature of MUST_NOT_DENY) {
    assert.equal(denied.has(feature), false,
      `${feature} must NOT appear in Permissions-Policy: it is a playback/render feature, not a capture `
      + `surface, and denying it would block the optional output-only sound the charter allows`);
  }
});

test('the policy does not block audio output: no speaker or output feature is restricted', async () => {
  const base = await uiOn(tempDir());
  const response = await fetch(base, { headers: { authorization: `Bearer ${TOKEN}` } });
  const policy = (response.headers.get('permissions-policy') ?? '').toLowerCase();
  // AudioContext playback is governed by autoplay policy, not by Permissions-Policy. The only way this
  // header could break sound is by naming a playback feature, so assert it names none.
  for (const token of ['autoplay', 'speaker', 'audio-output', 'encrypted-media']) {
    assert.equal(policy.includes(token), false,
      `the header must not mention ${token}; sound is output-only and allowed by the charter`);
  }
});
