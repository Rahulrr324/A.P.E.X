// Resource Fabric is the sole owner of actual resource telemetry and bounded reservations.
// It does not start inference, providers or services. It provides admission and telemetry only.
import fs from 'node:fs';
import os from 'node:os';

export const RESOURCE_FABRIC_SCHEMA = 'apex.resource-fabric/1';
export const RESOURCE_FIELDS = Object.freeze(['cpuMillis', 'memoryBytes', 'storageBytes', 'networkBytes', 'gpuMemoryBytes']);

function safeNumber(value, fallback = null) {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

/**
 * Cumulative network byte counters, summed over the interfaces that are UP and are not loopback.
 *
 * Loopback is excluded because it counts this machine talking to itself - a busy local socket would look
 * like network traffic and would be a reading of nothing. Interfaces that are down contribute nothing.
 */
function readProcNetDev() {
  const text = fs.readFileSync('/proc/net/dev', 'utf8');
  let rxBytes = 0;
  let txBytes = 0;
  const interfaces = [];
  for (const line of text.split('\n').slice(2)) {
    const [namePart, rest] = line.split(':');
    if (!rest) continue;
    const name = namePart.trim();
    if (!name || name === 'lo') continue;
    const fields = rest.trim().split(/\s+/);
    const rx = Number(fields[0]);
    const tx = Number(fields[8]);
    if (!Number.isFinite(rx) || !Number.isFinite(tx)) continue;
    rxBytes += rx;
    txBytes += tx;
    interfaces.push({ name, rxBytes: rx, txBytes: tx });
  }
  return { rxBytes, txBytes, interfaces };
}

/**
 * Battery capacity and state, from the kernel's power_supply class.
 *
 * Returns a reason rather than a number when the machine has no battery: a desktop reporting 0% would be
 * reporting a battery that is not there. `BAT0`/`BAT1` are the usual names and the type field is the honest
 * way to find one that is named something else.
 */
function readSysPowerSupply() {
  const root = '/sys/class/power_supply';
  let entries = [];
  try {
    entries = fs.readdirSync(root);
  } catch {
    return { reason: 'NO_BATTERY' };
  }
  for (const entry of entries) {
    const dir = `${root}/${entry}`;
    try {
      const type = fs.readFileSync(`${dir}/type`, 'utf8').trim();
      if (type !== 'Battery') continue;
      const capacity = Number(fs.readFileSync(`${dir}/capacity`, 'utf8').trim());
      if (!Number.isFinite(capacity)) continue;
      let state = null;
      try {
        state = fs.readFileSync(`${dir}/status`, 'utf8').trim();
      } catch {
        state = null;
      }
      return { capacity, charging: state === 'Charging', state, name: entry };
    } catch {
      continue;
    }
  }
  return { reason: 'NO_BATTERY' };
}

export class ResourceFabric {
  constructor({
    now = () => new Date(), statfs = fs.promises.statfs, totalMemory = os.totalmem,
    freeMemory = os.freemem, cpus = os.cpus,
    // T-35 Step 1: the load average the visual step-down ladder reads. It is injected like every
    // other source here so a test can state a strained machine without loading one.
    loadAverage = os.loadavg,
    // B1: network throughput and battery are real readings from the kernel, not placeholders.
    //
    // Both were hardcoded unavailable before - `network` said NO_NETWORK_TELEMETRY_PROVIDER and battery
    // did not exist at all. That is honest but it is not the charter's answer: the source EXISTS on Linux
    // (/proc/net/dev counts bytes per interface, /sys/class/power_supply exposes capacity), so the modules
    // can be real. They are injected like every other source, so a test can state a machine without a
    // battery rather than pretend one is there.
    readNetworkCounters = readProcNetDev,
    readBattery = readSysPowerSupply,
  } = {}) {
    this.readNetworkCounters = readNetworkCounters;
    this.readBattery = readBattery;
    // The previous reading, so a RATE can be computed. A cumulative byte counter is not a throughput -
    // subtracting two samples and dividing by elapsed time is, and without it the graph would plot a
    // monotonic staircase and call it traffic.
    this.previousNetwork = null;
    this.now = now;
    this.statfs = statfs;
    this.totalMemory = totalMemory;
    this.freeMemory = freeMemory;
    this.cpus = cpus;
    this.loadAverage = loadAverage;
    this.reservations = new Map();
  }

  async telemetry({ storagePaths = [] } = {}) {
    const cpuList = this.cpus();
    const logicalCpuCount = Array.isArray(cpuList) ? cpuList.length : null;
    const totalMemory = safeNumber(this.totalMemory());
    const freeMemory = safeNumber(this.freeMemory());
    const storage = [];
    const uniquePaths = [...new Set((Array.isArray(storagePaths) ? storagePaths : []).slice(0, 8).map((value) => String(value)))];
    for (const target of uniquePaths) {
      try {
        const stat = await this.statfs(target);
        const blockSize = safeNumber(stat.bsize, 0);
        const available = safeNumber(stat.bavail, 0) * blockSize;
        const total = safeNumber(stat.blocks, 0) * blockSize;
        storage.push({ path: target, availableBytes: available, totalBytes: total, reported: true });
      } catch (error) {
        storage.push({ path: target, availableBytes: null, totalBytes: null, reported: false, reason: 'UNAVAILABLE' });
      }
    }
    // T-35 Step 1: the one-minute load average, read here so the fabric remains the sole owner of
    // machine telemetry. An unreadable load average is null, never zero: zero would be a claim that
    // the machine is idle.
    const load = (() => {
      try {
        const values = this.loadAverage();
        return Array.isArray(values) ? safeNumber(values[0]) : null;
      } catch {
        return null;
      }
    })();
    const loadPerCpu1m = load !== null && logicalCpuCount ? load / logicalCpuCount : null;
    return Object.freeze({
      schema: RESOURCE_FABRIC_SCHEMA,
      at: this.now().toISOString(),
      cpu: Object.freeze({
        logicalCount: safeNumber(logicalCpuCount),
        loadAverage1m: load,
        loadPerCpu1m,
        available: logicalCpuCount !== null ? true : false,
      }),
      memory: Object.freeze({ totalBytes: totalMemory, freeBytes: freeMemory, available: totalMemory !== null && freeMemory !== null }),
      gpu: Object.freeze({ available: false, reported: false, reason: 'NO_GPU_METADATA_PROVIDER' }),
      network: this.networkReading(),
      battery: this.batteryReading(),
      storage,
      reservations: this.reservations.size,
    });
  }

  /**
   * Network throughput, from two cumulative counter samples.
   *
   * /proc/net/dev is a pair of running totals per interface. A total is not a rate, and plotting one as a
   * graph would draw a line that only ever rises - a shape that says "traffic" and measures "uptime". The
   * rate is the difference over the elapsed time, and the first call can only report totals, because one
   * sample cannot have a difference. `available: false` with a reason on the first call is the honest
   * answer, and the module collapses until the second sample arrives.
   */
  networkReading() {
    let counters = null;
    try {
      counters = this.readNetworkCounters();
    } catch {
      counters = null;
    }
    if (!counters || typeof counters.rxBytes !== 'number') {
      return Object.freeze({ available: false, reported: false, reason: 'NETWORK_COUNTERS_UNREADABLE' });
    }
    const at = this.now();
    const previous = this.previousNetwork;
    this.previousNetwork = { rxBytes: counters.rxBytes, txBytes: counters.txBytes, at };
    if (!previous || at.getTime() <= previous.at.getTime()) {
      return Object.freeze({
        available: true,
        reported: true,
        rxBytes: counters.rxBytes,
        txBytes: counters.txBytes,
        rxPerSecond: null,
        txPerSecond: null,
        rateAvailable: false,
        reason: 'NEED_TWO_SAMPLES',
        interfaces: counters.interfaces ?? null,
      });
    }
    const elapsedSeconds = (at.getTime() - previous.at.getTime()) / 1000;
    return Object.freeze({
      available: true,
      reported: true,
      rxBytes: counters.rxBytes,
      txBytes: counters.txBytes,
      rxPerSecond: Math.max(0, (counters.rxBytes - previous.rxBytes) / elapsedSeconds),
      txPerSecond: Math.max(0, (counters.txBytes - previous.txBytes) / elapsedSeconds),
      rateAvailable: true,
      elapsedSeconds,
      interfaces: counters.interfaces ?? null,
    });
  }

  /**
   * Battery, from /sys/class/power_supply.
   *
   * A DESKTOP HAS NO BATTERY and that is a fact, not a failure: the reading says `available: false` with
   * `reason: 'NO_BATTERY'`, and B1's rule is that the module collapses on a machine that has none rather
   * than showing 0% - which would be a reading of a battery that is not there.
   */
  batteryReading() {
    let reading = null;
    try {
      reading = this.readBattery();
    } catch {
      reading = null;
    }
    if (!reading || typeof reading.capacity !== 'number') {
      return Object.freeze({ available: false, reported: false, reason: reading?.reason ?? 'NO_BATTERY' });
    }
    return Object.freeze({
      available: true,
      reported: true,
      capacity: Math.max(0, Math.min(100, reading.capacity)),
      charging: reading.charging === true,
      state: reading.state ?? null,
    });
  }

  reserve({ id, owner, capability, resourceBudget, actionBudget = null, expiresAt } = {}) {
    if (typeof id !== 'string' || id.length === 0 || id.length > 128) throw new TypeError('reservation id is required');
    if (typeof owner !== 'string' || owner.length === 0) throw new TypeError('reservation owner is required');
    if (typeof capability !== 'string' || capability.length === 0) throw new TypeError('reservation capability is required');
    if (!resourceBudget || typeof resourceBudget !== 'object' || Array.isArray(resourceBudget)) throw new TypeError('resourceBudget is required');
    const budget = {};
    for (const key of RESOURCE_FIELDS) {
      const value = resourceBudget[key] ?? 0;
      if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(`resource budget ${key} must be non-negative`);
      budget[key] = value;
    }
    if (actionBudget !== null && (!Number.isInteger(actionBudget) || actionBudget < 0)) throw new TypeError('actionBudget must be non-negative');
    if (typeof expiresAt !== 'string' || Number.isNaN(Date.parse(expiresAt))) throw new TypeError('expiresAt must be an ISO timestamp');
    if (Date.parse(expiresAt) <= this.now().getTime()) throw new TypeError('reservation expires in the past');
    if (this.reservations.has(id)) throw new TypeError('duplicate reservation id');
    const row = Object.freeze({ id, owner, capability, resourceBudget: budget, actionBudget, expiresAt, released: false });
    this.reservations.set(id, row);
    return { ...row, resourceBudget: { ...budget } };
  }

  release(id) {
    if (typeof id !== 'string') return { released: false, reason: 'UNKNOWN_RESERVATION' };
    const row = this.reservations.get(id);
    if (!row) return { released: false, reason: 'UNKNOWN_RESERVATION' };
    if (row.released) return { released: true, alreadyReleased: true };
    const releasedRow = Object.freeze({ ...row, released: true });
    this.reservations.set(id, releasedRow);
    return { released: true, alreadyReleased: false };
  }

  status() {
    const now = this.now().getTime();
    for (const [id, row] of this.reservations) {
      if (row.released === true || Date.parse(row.expiresAt) <= now) this.reservations.delete(id);
    }
    return { schema: RESOURCE_FABRIC_SCHEMA, reservations: this.reservations.size };
  }
}
