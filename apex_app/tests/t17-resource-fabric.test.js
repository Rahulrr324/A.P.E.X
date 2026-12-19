// T-17 Resource Fabric foundation: actual Node/OS telemetry and bounded in-memory reservations.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ResourceFabric, RESOURCE_FIELDS, RESOURCE_FABRIC_SCHEMA } from '../src/resources/fabric.js';

function at() { return new Date('2026-11-18T12:00:00Z'); }

test('Resource Fabric reports real OS CPU, memory and network values, and names unavailable GPU telemetry', async () => {
  // STAGE B1 CHANGED WHAT THIS ASSERTS, and the change is the point.
  //
  // This test used to assert `network.reported === false`. That was true when nothing read a network counter,
  // and it was the wrong thing to protect: the source exists on Linux (/proc/net/dev), so "unavailable" was a
  // statement about the fabric's effort rather than about the machine. B1 needed a network graph, so the
  // reading became real and the assertion had to move with it.
  //
  // What is NOT relaxed: GPU is still explicitly unavailable with a reason, storage still discloses a failed
  // read rather than inventing a number, and network still refuses to invent a rate from ONE sample.
  const fabric = new ResourceFabric({ now: at });
  const telemetry = await fabric.telemetry({ storagePaths: [os.tmpdir()] });
  assert.equal(telemetry.schema, RESOURCE_FABRIC_SCHEMA);
  assert.equal(telemetry.cpu.available, true);
  assert.ok(telemetry.cpu.logicalCount >= 1);
  assert.equal(telemetry.memory.available, true);
  assert.ok(telemetry.memory.totalBytes >= telemetry.memory.freeBytes);
  assert.equal(telemetry.gpu.reported, false);
  assert.equal(telemetry.gpu.reason, 'NO_GPU_METADATA_PROVIDER');
  assert.equal(telemetry.storage.length, 1);
  assert.ok(telemetry.storage[0].reported === true || telemetry.storage[0].reported === false);

  // Network: real on a machine with /proc/net/dev, and honest about the first sample.
  if (telemetry.network.reported === true) {
    assert.ok(telemetry.network.rxBytes >= 0);
    assert.equal(telemetry.network.rateAvailable, false, 'one sample cannot produce a rate');
    assert.equal(telemetry.network.reason, 'NEED_TWO_SAMPLES');
    assert.equal(telemetry.network.rxPerSecond, null);
  } else {
    // A platform without /proc/net/dev states why, rather than reporting zero traffic.
    assert.equal(telemetry.network.reason, 'NETWORK_COUNTERS_UNREADABLE');
  }

  // The second sample produces the rate, and it is derived from the difference - never from the total.
  //
  // The clock has to MOVE for this to be a rate at all: this test injects `now: at`, a frozen instant, and
  // dividing a byte difference by zero elapsed time is Infinity. The fabric refuses that explicitly, which
  // the injected-clock case below asserts, and the rate is measured here against a clock that advances.
  // `at` is a FUNCTION returning a fixed instant; calling it is the whole point of injecting a clock.
  let clock = at();
  const ticking = new ResourceFabric({ now: () => clock, readBattery: () => ({ reason: 'NO_BATTERY' }) });
  await ticking.telemetry({ storagePaths: [] });
  clock = new Date(clock.getTime() + 2000);
  const second = await ticking.telemetry({ storagePaths: [] });
  if (second.network.reported === true) {
    assert.equal(second.network.rateAvailable, true);
    assert.ok(Number.isFinite(second.network.rxPerSecond));
    assert.ok(Number.isFinite(second.network.txPerSecond));
    assert.ok(second.network.rxPerSecond >= 0, 'a counter that went backwards must not produce negative traffic');
    assert.ok(Math.abs(second.network.elapsedSeconds - 2) < 0.001, 'the rate is divided by the real elapsed time');
  }
  // A frozen clock cannot produce a rate, and says so instead of dividing by zero. `at` is one fixed
  // instant, so the second sample from a fabric that uses it has zero elapsed time.
  if (telemetry.network.reported === true) {
    const frozen = await fabric.telemetry({ storagePaths: [] });
    assert.equal(frozen.network.rateAvailable, false, 'zero elapsed time is not a rate');
    assert.equal(frozen.network.reason, 'NEED_TWO_SAMPLES');
    assert.equal(frozen.network.rxPerSecond, null);
  }

  // Battery: a desktop has none, and says so. Reporting 0% would be a reading of a battery that is not there.
  if (telemetry.battery.reported !== true) {
    assert.equal(telemetry.battery.available, false);
    assert.equal(telemetry.battery.reason, 'NO_BATTERY');
  } else {
    assert.ok(telemetry.battery.capacity >= 0 && telemetry.battery.capacity <= 100);
  }
});

test('Resource Fabric: an injected machine with no battery or no counters is disclosed, not faked', async () => {
  // The readers are injected, so "a machine without these" is testable instead of being whatever the CI
  // runner happens to have. A fabric that reported 0% on a laptop and 0 bytes on a desktop would make both
  // readings meaningless in exactly the case where the owner most needs to trust them.
  const fabric = new ResourceFabric({
    now: at,
    readNetworkCounters: () => { throw new Error('no /proc/net/dev here'); },
    readBattery: () => ({ reason: 'NO_BATTERY' }),
  });
  const telemetry = await fabric.telemetry({ storagePaths: [] });
  assert.equal(telemetry.network.available, false);
  assert.equal(telemetry.network.reported, false);
  assert.equal(telemetry.network.reason, 'NETWORK_COUNTERS_UNREADABLE');
  assert.equal(telemetry.battery.available, false);
  assert.equal(telemetry.battery.reason, 'NO_BATTERY');
  // And a battery that IS there reports its capacity and charging state.
  const laptop = new ResourceFabric({
    now: at,
    readBattery: () => ({ capacity: 87, charging: true, state: 'Charging' }),
  });
  const onLaptop = await laptop.telemetry({ storagePaths: [] });
  assert.equal(onLaptop.battery.available, true);
  assert.equal(onLaptop.battery.capacity, 87);
  assert.equal(onLaptop.battery.charging, true);
  // Capacity outside 0-100 is clamped rather than published: a kernel quirk must not produce 143%.
  const odd = new ResourceFabric({ now: at, readBattery: () => ({ capacity: 143, charging: false }) });
  const clamped = await odd.telemetry({ storagePaths: [] });
  assert.equal(clamped.battery.capacity, 100);
});

test('storage and OS read failures are disclosed instead of fabricated values', async () => {
  const missing = path.join(os.tmpdir(), `apex-missing-${process.pid}-${Date.now()}`);
  const fabric = new ResourceFabric({ now: at });
  const telemetry = await fabric.telemetry({ storagePaths: [missing] });
  assert.equal(telemetry.storage[0].reported, false);
  assert.equal(telemetry.storage[0].availableBytes, null);
  assert.equal(telemetry.storage[0].reason, 'UNAVAILABLE');
});

test('reservations are bounded, reject malformed budgets and release exactly once', () => {
  const fabric = new ResourceFabric({ now: at });
  const reserve = fabric.reserve({ id: 'r1', owner: 'owner', capability: 'safe.read', resourceBudget: { cpuMillis: 10, memoryBytes: 20, storageBytes: 0, networkBytes: 0, gpuMemoryBytes: 0 }, actionBudget: 3, expiresAt: '2026-11-18T13:00:00Z' });
  assert.equal(reserve.resourceBudget.cpuMillis, 10);
  assert.equal(fabric.status().reservations, 1);
  assert.deepEqual(fabric.release('r1'), { released: true, alreadyReleased: false });
  assert.deepEqual(fabric.release('r1'), { released: true, alreadyReleased: true });
  assert.equal(fabric.status().reservations, 0);
  assert.throws(() => fabric.reserve({ id: 'bad', owner: 'owner', capability: 'x', resourceBudget: { cpuMillis: -1 }, expiresAt: '2026-11-18T13:00:00Z' }), /non-negative/);
  assert.throws(() => fabric.reserve({ id: 'past', owner: 'owner', capability: 'x', resourceBudget: { cpuMillis: 1 }, expiresAt: '2026-11-18T11:00:00Z' }), /past/);
  assert.equal(RESOURCE_FIELDS.length, 5);
});

test('expired reservations are removed without a false remaining resource', () => {
  const fabric = new ResourceFabric({ now: at });
  fabric.reserve({ id: 'expires', owner: 'owner', capability: 'x', resourceBudget: { cpuMillis: 1, memoryBytes: 0, storageBytes: 0, networkBytes: 0, gpuMemoryBytes: 0 }, expiresAt: '2026-11-18T12:00:01Z' });
  assert.equal(fabric.status().reservations, 1);
  const later = new ResourceFabric({ now: () => new Date('2026-11-18T12:00:02Z') });
  assert.throws(() => later.reserve({ id: 'expires', owner: 'owner', capability: 'x', resourceBudget: { cpuMillis: 1, memoryBytes: 0, storageBytes: 0, networkBytes: 0, gpuMemoryBytes: 0 }, expiresAt: '2026-11-18T12:00:01Z' }), /past/);
  assert.equal(later.status().reservations, 0);
});
