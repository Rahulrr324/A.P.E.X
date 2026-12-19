// Environment probe: what this machine is, read from the operating system and written to a file.
//
// WHY THIS EXISTS. Every latency claim in the project is currently UNVERIFIED, and a benchmark run on an
// unknown machine produces a number that means nothing. Before anyone measures prompt-eval speed or a
// transcription real-time factor, the machine has to be identified - CPU model and core count, RAM, GPU and
// its adapter memory, the OS edition, and whether AVX2 is available. This module reads those and nothing else.
//
// WHAT IT DELIBERATELY DOES NOT DO.
//   - It downloads nothing. There is no network call in this file, and a test asserts that.
//   - It starts no model, loads no weights and imports no runtime.
//   - It writes no file unless asked, and the file it writes contains no path from the user's home
//     directory, no username, no hostname and no environment dump.
//
// PARSING IS SEPARATE FROM COLLECTION. `parseProcCpuinfo`, `parseMeminfo`, `parseWin32VideoController` and
// `parseAvx2` are pure functions over text, so every test is a fixture and needs no particular machine. The
// collectors that shell out live at the bottom and are only reached by the command itself.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { sha256Hex } from '../memory/memory-store.js';
import { stableStringify } from '../tasks/model.js';

const run = promisify(execFile);

export const BENCH_ENV_SCHEMA = 'apex.bench.environment/1';
export const BENCH_ENV_VERSION = 1;

// A probe must never hang the command line. Each collector is bounded and a timeout is reported as an
// unreadable field, never as a zero.
const PROBE_TIMEOUT_MS = 4000;

// ------------------------------------------------------------------------------- pure parsers

// /proc/cpuinfo on Linux. Every logical processor repeats the same model name and flags, so only the first
// block is read. Returns nulls rather than guesses when a field is absent.
export function parseProcCpuinfo(text) {
  const source = typeof text === 'string' ? text : '';
  const modelMatch = /^model name\s*:\s*(.+)$/m.exec(source);
  const flagsLine = /^flags\s*:\s*(.+)$/m.exec(source);
  // Counted with matchAll, not by reusing a /g/ regex in String.match: that returns null on no match (so
  // `.length` throws) and a shared /g/ object also carries lastIndex between calls. matchAll returns an
  // iterator that is empty when nothing matched, which is the answer we actually want — zero, not a crash.
  const cores = [...source.matchAll(/^processor\s*:\s*\d+$/gm)].length || null;
  const flags = flagsLine === null ? [] : flagsLine[1].trim().split(/\s+/);
  // A flag line that EXISTS and omits avx2 is a reading: the OS listed this CPU's capabilities and avx2 was
  // not among them. A file with no flag line at all read nothing, so the answer is null. Collapsing the two
  // would make an unreadable machine look like an old one.
  const hasFlagList = flagsLine !== null;
  return {
    model: modelMatch === null ? null : modelMatch[1].trim(),
    logicalProcessors: cores,
    physicalCores: null,   // requires /proc/cpuinfo "cpu cores" or lscpu; not guessed from the logical count
    avx2: hasFlagList ? flags.includes('avx2') : null,
    avx512: hasFlagList ? flags.some((flag) => flag.startsWith('avx512')) : null,
  };
}

// /proc/meminfo. Values are in kB. Converted to whole MiB; a missing field is null.
export function parseMeminfo(text) {
  const source = typeof text === 'string' ? text : '';
  const read = (key) => {
    const match = new RegExp(`^${key}:\\s+(\\d+)\\s*kB`, 'm').exec(source);
    // FLOOR, not round. Memory totals are reported in kB and are not multiples of 1024; rounding 4036352 kB
    // gave 3942 MiB where the machine has 3941 whole MiB. A benchmark machine description should understate
    // by less than 1 MiB rather than overstate capacity it does not have.
    return match === null ? null : Math.floor(Number(match[1]) / 1024);
  };
  return {
    totalMiB: read('MemTotal'),
    availableMiB: read('MemAvailable'),
    swapTotalMiB: read('SwapTotal'),
  };
}

// `wmic path win32_VideoController get ...` / PowerShell CIM output, as tab- or comma-separated columns.
// The parser accepts the plain "Name<TAB>AdapterRAM" shape and the CSV shape with a header, because both are
// produced depending on the command used. Anything it cannot attribute stays null; a GPU with an unknown
// memory size is reported as unknown, never as 0.
export function parseWin32VideoController(text) {
  const source = typeof text === 'string' ? text : '';
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  if (lines.length === 0) return [];
  const header = lines[0].toLowerCase();
  const hasHeader = header.includes('name') && (header.includes('adapterram') || header.includes('name,'));
  const rows = hasHeader ? lines.slice(1) : lines;
  const adapters = [];
  for (const line of rows) {
    // ConvertTo-Csv quotes every field, including the name. The quotes are CSV syntax, not part of the
    // device name, and they were being printed into the report.
    const parts = line.split(/\s*[\t,]\s*/).map((part) => part.trim().replace(/^"|"$/g, ''));
    const name = parts[0];
    if (name === undefined || name.length === 0) continue;
    // "Microsoft Basic Display Adapter" and the like carry no memory figure; that is a fact, not a failure.
    const raw = parts[1];
    const bytes = raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : null;
    adapters.push({
      name,
      adapterMemoryMiB: bytes === null ? null : Math.round(bytes / (1024 * 1024)),
    });
  }
  return adapters;
}

// AVX2 detection where /proc/cpuinfo is not available (Windows/macOS). The probe prefers the OS-reported
// flag list; where there is none, this parses the vendor string if one was produced. It NEVER executes a
// CPU instruction probe - a command line must not run code to find out what the CPU can run.
export function parseAvx2(text) {
  const source = typeof text === 'string' ? text.toLowerCase() : '';
  if (source.trim().length === 0) return null;
  if (/\bavx2\b/.test(source)) return true;
  return null;   // absence of the string is not evidence the CPU lacks AVX2
}

// The OS edition line. Three shapes reach this function and all three are real:
//   - Windows:          `Caption : Microsoft Windows 11 Pro`
//   - Linux os-release: `PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"`  (quoted, and the quotes are noise)
//   - macOS sw_vers:    a bare `14.5`
// The Linux branch strips the KEY= and the surrounding quotes, because printing `PRETTY_NAME="..."` into a
// report is the tool showing its plumbing instead of the answer.
export function parseOsEdition(text) {
  const source = typeof text === 'string' ? text.trim() : '';
  if (source.length === 0) return null;

  // `Get-CimInstance ... .Caption` prints the VALUE alone; a formatted table prints `Caption` and the value
  // on the following line; a single-line form prints `Caption : value`. All three are handled, in that
  // order of specificity, because the first version returned the literal word "Caption" for the table form.
  const inline = /Caption\s*:\s*(\S.+)/i.exec(source);
  if (inline !== null) return inline[1].trim();
  const lines = source.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  const captionAt = lines.findIndex((line) => /^Caption$/i.test(line));
  if (captionAt !== -1 && lines[captionAt + 1] !== undefined) return lines[captionAt + 1];

  const pretty = /^PRETTY_NAME\s*=\s*(.+)$/m.exec(source);
  if (pretty !== null) return pretty[1].trim().replace(/^["']|["']$/g, '');

  // A single bare line (sw_vers) is the answer itself. A multi-line blob with no recognised key is not an
  // edition and saying so is better than printing the first line of something else.
  const firstLine = source.split(/\r?\n/)[0].trim();
  return firstLine.length > 0 && firstLine.length <= 120 ? firstLine : null;
}

// ------------------------------------------------------------------------------- assembly

// Build the record from already-collected strings. Every collector supplies `{ ok, text }` or
// `{ ok: false, error }`. This is the function the tests drive.
export function buildEnvironmentRecord({ platform, arch, release, cpuinfo, meminfo, osText, gpuText, avxText,
  logicalFromOs = null, now = null, headSha = null } = {}) {
  const cpu = cpuinfo !== undefined && cpuinfo !== null && cpuinfo.ok
    ? parseProcCpuinfo(cpuinfo.text)
    : { model: null, logicalProcessors: null, physicalCores: null, avx2: null, avx512: null };

  // The OS's own logical-processor count is the fallback when /proc/cpuinfo is unavailable.
  const logical = cpu.logicalProcessors ?? logicalFromOs ?? null;

  const memory = meminfo !== undefined && meminfo !== null && meminfo.ok
    ? parseMeminfo(meminfo.text)
    : { totalMiB: null, availableMiB: null, swapTotalMiB: null };

  // AN ABSENT PROBE IS NOT AN EMPTY RESULT.
  //
  // The first version of this function mapped "could not read the GPU" to `[]`, and the command then printed
  // "gpu none reported" — a confident claim that the machine has no GPU, made on a machine where `lspci` is
  // simply not installed. That is the exact failure this project treats as worse than an omission: a missing
  // reading presented as a reading. The two states are now distinct: `gpu: []` means the OS answered and
  // listed nothing, and `gpu: null` means nothing answered. The renderer prints them differently.
  const gpuReadable = gpuText !== undefined && gpuText !== null && gpuText.ok;
  const adapters = gpuReadable ? parseWin32VideoController(gpuText.text) : null;

  // AVX2: the flag list wins; the vendor string is only consulted when there is no flag list.
  let avx2 = cpu.avx2 === true ? true : null;
  if (avx2 === null && avxText !== undefined && avxText !== null && avxText.ok) {
    avx2 = parseAvx2(avxText.text);
  }

  const record = {
    schema: BENCH_ENV_SCHEMA,
    version: BENCH_ENV_VERSION,
    probedAt: (now === null ? new Date() : now).toISOString(),
    platform: platform ?? null,
    arch: arch ?? null,
    osRelease: release ?? null,
    osEdition: osText !== undefined && osText !== null && osText.ok ? parseOsEdition(osText.text) : null,
    cpu: {
      model: cpu.model,
      logicalProcessors: logical,
      physicalCores: cpu.physicalCores,
      avx2,
      avx512: cpu.avx512 === true ? true : null,
    },
    memory,
    gpu: adapters,
    // Every field above that could not be read is null, and the record says so rather than filling in a
    // plausible number. The command prints which ones were null.
    readingsUnavailable: [],
  };

  for (const [path, value] of Object.entries(flatten(record))) {
    if (value === null) record.readingsUnavailable.push(path);
  }

  record.headSha = headSha;
  // The digest covers everything except the digest itself, so the same machine on the same commit
  // produces the same value and a changed field is detectable.
  record.digest = sha256Hex(stableStringify(record));
  return record;
}

function flatten(value, prefix = '') {
  const out = {};
  if (value === null || typeof value !== 'object') {
    out[prefix] = value;
    return out;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) out[prefix] = value;
    return out;
  }
  // handled by the null branch above
  for (const [key, child] of Object.entries(value)) {
    Object.assign(out, flatten(child, prefix === '' ? key : `${prefix}.${key}`));
  }
  return out;
}

// ------------------------------------------------------------------------------- rendering

export function renderEnvironment(record) {
  const lines = [];
  lines.push(`Bench environment (${record.schema})`);
  lines.push(`  platform        ${record.platform ?? 'unknown'} ${record.arch ?? ''}`.trimEnd());
  if (record.osEdition !== null) lines.push(`  edition         ${record.osEdition}`);
  if (record.osRelease !== null) lines.push(`  kernel          ${record.osRelease}`);
  lines.push(`  cpu             ${record.cpu.model ?? 'unknown'}`);
  lines.push(`  cores           ${record.cpu.logicalProcessors ?? 'unknown'} logical`
    + (record.cpu.physicalCores === null ? '' : `, ${record.cpu.physicalCores} physical`));
  lines.push(`  avx2            ${record.cpu.avx2 === null ? 'unknown' : record.cpu.avx2 ? 'yes' : 'no'}`);
  if (record.cpu.avx512 !== null) lines.push(`  avx-512         ${record.cpu.avx512 ? 'yes' : 'no'}`);
  if (record.memory.totalMiB === null) {
    lines.push('  memory          unknown');
  } else {
    lines.push(`  memory          ${record.memory.totalMiB} MiB total`
      + (record.memory.availableMiB === null ? '' : `, ${record.memory.availableMiB} MiB available`));
  }
  if (record.gpu === null) {
    // NOT "none". Nothing answered.
    lines.push('  gpu             NOT READ (no probe available on this platform)');
  } else if (record.gpu.length === 0) {
    lines.push('  gpu             none reported by the OS');
  } else {
    for (const adapter of record.gpu) {
      lines.push(`  gpu             ${adapter.name}`
        + (adapter.adapterMemoryMiB === null ? ' (adapter memory unknown)' : ` — ${adapter.adapterMemoryMiB} MiB`));
    }
  }
  if (record.readingsUnavailable.length > 0) {
    lines.push(`  not readable    ${record.readingsUnavailable.join(', ')}`);
  }
  lines.push(`  head            ${record.headSha ?? 'unknown'}`);
  lines.push(`  digest          ${record.digest}`);
  lines.push('');
  lines.push('Read only. Nothing was downloaded, started or measured for speed.');
  return lines.join('\n');
}

// ------------------------------------------------------------------------------- collectors
//
// The only code below that touches the operating system. It shells out to commands that are present on the
// platform, never to anything fetched, and every failure becomes an unreadable field.

async function capture(file, args, { platform, env }) {
  try {
    const { stdout } = await run(file, args, {
      timeout: PROBE_TIMEOUT_MS,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
      env: { ...env, LC_ALL: 'C' },
    });
    return { ok: true, text: String(stdout) };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

// A Linux-only convenience: read a /proc file. Absent elsewhere, and absent is not an error.
async function readProc(file, fsPromises) {
  try {
    const text = await fsPromises.readFile(file, 'utf8');
    return { ok: true, text };
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}

export async function collectEnvironment({
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  fsPromises,
  osRelease = null,
  logicalFromOs = null,
  headSha = null,
  now = null,
} = {}) {
  let cpuinfo = null;
  let meminfo = null;
  let osText = null;
  let gpuText = null;
  let avxText = null;

  if (platform === 'linux' && fsPromises !== undefined) {
    cpuinfo = await readProc('/proc/cpuinfo', fsPromises);
    meminfo = await readProc('/proc/meminfo', fsPromises);
    osText = await readProc('/etc/os-release', fsPromises);
    // GPU names on Linux come from lspci, which is frequently absent in a container. Absence is recorded as
    // an unreadable field, not as "no GPU".
    gpuText = await capture('lspci', ['-nn'], { platform, env });
  } else if (platform === 'win32') {
    // PowerShell CIM is the supported route; wmic is deprecated and absent on newer images.
    osText = await capture('powershell', ['-NoProfile', '-Command',
      '(Get-CimInstance Win32_OperatingSystem).Caption'], { platform, env });
    gpuText = await capture('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Csv -NoTypeInformation'],
    { platform, env });
    avxText = await capture('powershell', ['-NoProfile', '-Command',
      '$env:PROCESSOR_IDENTIFIER'], { platform, env });
  } else {
    // macOS and everything else. The probe reports what it can and marks the rest unreadable; it does not
    // pretend to know.
    osText = await capture('sw_vers', ['-productVersion'], { platform, env });
    gpuText = await capture('system_profiler', ['SPDisplaysDataType'], { platform, env });
    avxText = await capture('sysctl', ['-n', 'machdep.cpu.features'], { platform, env });
  }

  return buildEnvironmentRecord({
    platform, arch, release: osRelease, cpuinfo, meminfo, osText, gpuText, avxText,
    logicalFromOs, headSha, now,
  });
}
