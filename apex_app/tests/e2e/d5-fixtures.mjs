// STAGE D CLOSURE - the fixture the attention rail and command-bar walk drives.
//
// Same discipline as the T-40 fixture: a temporary data directory, a real app, a real UI server and a Bearer token.
// Nothing reads the real APEX data directory, nothing touches the repository tree, and no model is configured.

import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createApp } from '../../src/app.js';
import { ModelGateway, NoBackend } from '../../src/model/gateway.js';
import { createUiServer } from '../../src/ui/server.js';

export const D5_TOKEN = 'D5-attention-rail-and-command-walk-0123456789';
export const D5_SCHEMA = 'apex.d5.attention-rail/1';

/**
 * Stand up an app whose watchpoints ALREADY breach, so the rail has a real producer behind it rather than a
 * stubbed array. `external_ports_count` is used because it can be supplied as a metric override, which means the
 * breach is deterministic on a machine with any number of listening sockets - including zero.
 */
export async function startD5Ui({ port = 0, breaches = 1, severity = 'critical' } = {}) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'apex-d5-e2e-'));
  const dataDir = path.join(root, 'data');
  await fsp.mkdir(dataDir, { recursive: true });

  const app = createApp({ dataDir, gateway: new ModelGateway({ backend: new NoBackend() }) });

  const created = [];
  for (let i = 0; i < breaches; i += 1) {
    created.push(app.watchpoints.create({
      title: i === 0 ? 'Too many external listening ports' : `Watchpoint ${i + 1}`,
      metric: 'external_ports_count',
      operator: 'gt',
      threshold: 0,
      severity: i === 0 ? severity : 'warning',
      enabled: true,
    }));
  }
  if (breaches > 0) {
    // The override is what makes the measurement deterministic; the evaluation is the REAL engine.
    await app.watchpoints.evaluate({ metricOverrides: { external_ports_count: 12 } });
  }

  const ui = createUiServer({ app, token: D5_TOKEN, host: '127.0.0.1', port });
  let started;
  try {
    started = await ui.start();
  } catch (error) {
    await fsp.rm(root, { recursive: true, force: true }).catch(() => {});
    throw error;
  }

  const base = `http://127.0.0.1:${started.port}`;
  const headers = { authorization: `Bearer ${D5_TOKEN}`, 'x-apex-ui': '1' };

  const get = async (pathname) => {
    const response = await fetch(`${base}${pathname}`, { headers });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const post = async (pathname, body) => {
    const response = await fetch(`${base}${pathname}`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  const stop = async () => {
    await ui.stop().catch(() => {});
    await fsp.rm(root, { recursive: true, force: true }).catch(() => {});
  };

  // `token` is returned so a browser walk can open the deck the way the owner does:
  // `${base}/?token=...`. Without it the server serves the token-gated landing page, the DOM has no deck in it,
  // and every selector assertion fails while the HTTP assertions pass - which is exactly what happened on CI run
  // 48590916997, in the first D5 test, and it took reading the spec's own goto to see it.
  return { app, ui, base, token: D5_TOKEN, headers, get, post, stop, created, dataDir };
}
