// DESK-0 PART C: the environment probe.
//
// Every test here is a FIXTURE over a string. None of them shells out, reads /proc, or depends on the machine
// the suite runs on - a test that reported the runner's CPU would pass on one machine and fail on another
// for a reason that has nothing to do with the code.
//
// The one exception is BE-9, which runs the real command and asserts its SHAPE rather than its values, and
// BE-7, which asserts the module contains no network call at all. Those two are the properties that must
// hold on every machine, so they are the two that are allowed to look at the real thing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BENCH_ENV_SCHEMA,
  buildEnvironmentRecord,
  parseAvx2,
  parseMeminfo,
  parseOsEdition,
  parseProcCpuinfo,
  parseWin32VideoController,
  renderEnvironment,
} from '../src/system/bench-env.js';

const run = promisify(execFile);
const appRoot = dirname(dirname(fileURLToPath(import.meta.url)));

// A realistic /proc/cpuinfo block. Two processors, because the logical count is what the parser derives.
const CPUINFO = `processor\t: 0
vendor_id\t: GenuineIntel
cpu family\t: 6
model\t\t: 85
model name\t: Intel(R) Xeon(R) Platinum 8272CL CPU @ 2.60GHz
stepping\t: 7
cpu MHz\t\t: 2593.905
flags\t\t: fpu vme de pse tsc msr pae mce cx8 apic sep mtrr pge mca cmov pat pse36 clflush mmx fxsr sse sse2 ss ht syscall nx pdpe1gb rdtscp lm constant_tsc avx avx2 avx512f avx512dq fma
bogomips\t: 5187.81

processor\t: 1
vendor_id\t: GenuineIntel
cpu family\t: 6
model\t\t: 85
model name\t: Intel(R) Xeon(R) Platinum 8272CL CPU @ 2.60GHz
flags\t\t: fpu vme de pse tsc msr pae mce cx8 apic sep avx avx2 avx512f
bogomips\t: 5187.81
`;

const MEMINFO = `MemTotal:        4036352 kB
MemFree:          198432 kB
MemAvailable:    3174496 kB
Buffers:           61234 kB
SwapTotal:       2097152 kB
SwapFree:        2097152 kB
`;

const WMIC_TSV = `AMD Radeon RX 7900 XTX\t25753026560
Microsoft Basic Display Adapter\t
`;

const WMIC_CSV = `"Name","AdapterRAM"
"AMD Radeon RX 7900 XTX","25753026560"
"Intel(R) UHD Graphics 630","1073741824"
`;

test('BE-1: /proc/cpuinfo yields the model, the logical count and the AVX2 flag', () => {
  const cpu = parseProcCpuinfo(CPUINFO);
  assert.equal(cpu.model, 'Intel(R) Xeon(R) Platinum 8272CL CPU @ 2.60GHz');
  // Two blocks, so two logical processors. Counting the "processor :" lines rather than the blocks.
  assert.equal(cpu.logicalProcessors, 2);
  assert.equal(cpu.avx2, true);
  assert.equal(cpu.avx512, true);
  // Physical cores cannot be derived from this file alone and the parser must not pretend otherwise.
  assert.equal(cpu.physicalCores, null);
});

test('BE-2: a CPU WITHOUT the avx2 flag reports false, which is a reading and not a null', () => {
  // The distinction matters: `false` means the OS said no, `null` means nothing was read. A tool that
  // reported null for "read it and it said no" would make an unreadable machine indistinguishable from an
  // old one.
  // avx512 is removed too: "avx2" is a substring of nothing here, but a fixture that still listed avx512f
  // would leave avx512 true and make the assertion read as a contradiction.
  const old = CPUINFO.replace(/avx2/g, 'sse4_2').replace(/avx512f|avx512dq/g, 'sse4_1');
  const cpu = parseProcCpuinfo(old);
  assert.equal(cpu.avx2, false);
  assert.equal(cpu.avx512, false);
});

test('BE-3: empty or absent cpuinfo yields nulls, never zero', () => {
  for (const input of ['', null, undefined, 'processor\t: 0\n']) {
    const cpu = parseProcCpuinfo(input);
    assert.equal(cpu.model, null, `model for ${JSON.stringify(input)}`);
    if (input === '' || input === null || input === undefined) {
      assert.equal(cpu.logicalProcessors, null);
      assert.equal(cpu.avx2, null, 'no flag list at all means NOT READ, which is null and not false');
    }
  }
});

test('BE-4: /proc/meminfo converts kB to whole MiB and leaves absent fields null', () => {
  const mem = parseMeminfo(MEMINFO);
  assert.equal(mem.totalMiB, 3941);       // 4036352 kB / 1024 = 3941.75 -> 3941
  assert.equal(mem.availableMiB, 3100);   // 3174496 / 1024 = 3100.0 exactly
  assert.equal(mem.swapTotalMiB, 2048);

  const partial = parseMeminfo('MemTotal:        1024 kB\n');
  assert.equal(partial.totalMiB, 1);
  assert.equal(partial.availableMiB, null);
  assert.equal(parseMeminfo('').totalMiB, null);
});

test('BE-5: Win32_VideoController parses both the TSV and the CSV shape, and keeps unknown memory null', () => {
  const tsv = parseWin32VideoController(WMIC_TSV);
  assert.equal(tsv.length, 2);
  assert.equal(tsv[0].name, 'AMD Radeon RX 7900 XTX');
  // 25753026560 bytes = 24560 MiB
  assert.equal(tsv[0].adapterMemoryMiB, 24560);
  // "Microsoft Basic Display Adapter" reports no memory. Null, NOT zero: a zero would read as a real size.
  assert.equal(tsv[1].adapterMemoryMiB, null);

  const csv = parseWin32VideoController(WMIC_CSV);
  assert.equal(csv.length, 2);
  assert.equal(csv[1].name, 'Intel(R) UHD Graphics 630');
  assert.equal(csv[1].adapterMemoryMiB, 1024);

  assert.deepEqual(parseWin32VideoController(''), []);
});

test('BE-6: OS edition parsing strips the plumbing from every real shape', () => {
  // Windows CIM.
  assert.equal(parseOsEdition('Caption                            \nMicrosoft Windows 11 Pro'), 'Microsoft Windows 11 Pro');
  // Linux os-release: the KEY= and the quotes are noise, and printing them is the tool showing its wiring.
  assert.equal(parseOsEdition('PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"'), 'Debian GNU/Linux 12 (bookworm)');
  assert.equal(parseOsEdition("PRETTY_NAME='Ubuntu 24.04.1 LTS'"), 'Ubuntu 24.04.1 LTS');
  // macOS sw_vers is a bare version.
  assert.equal(parseOsEdition('14.5\n'), '14.5');
  assert.equal(parseOsEdition('   '), null);
});

test('BE-7: the probe module contains NO network call and starts no model', () => {
  // This is the property the charter names: "it must never download anything, start a model, or open the
  // network". Asserted against the source because a runtime assertion would need the network to prove it
  // is not used.
  const source = readFileSync(join(appRoot, 'src', 'system', 'bench-env.js'), 'utf8');
  for (const forbidden of ['node:http', 'node:https', 'node:net', 'node:tls', 'node:dns', 'node:http2']) {
    assert.ok(!source.includes(forbidden), `bench-env must not import ${forbidden}`);
  }
  // No fetch of any kind, and no dynamic import of a network module.
  //
  // Asserted against CODE with comments stripped. The first version matched the whole file, so the module's
  // own sentence "There is no network call in this file" failed the assertion that there is no network call.
  // A gate that a comment can trip teaches the next person to delete the comment.
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')      // block comments
    .replace(/^\s*\/\/.*$/gm, ' ');            // line comments
  assert.doesNotMatch(code, /[^.\w]fetch\s*\(/, 'bench-env must not call fetch');
  assert.doesNotMatch(code, /\bimport\s*\(/, 'bench-env must not dynamically import');
  // execFile is the permitted spawn; the child_process exec/spawn functions are not.
  //
  // The first version matched "exec(" and fired on `regex.exec(source)` — RegExp.exec is not a process. The
  // pattern now requires the name NOT to be preceded by a dot, and asserts the module imports execFile from
  // child_process, which is the only spawn it is allowed to have.
  assert.doesNotMatch(code, /(?<!\.)\bexec\s*\(/, 'bench-env must not call exec');
  assert.doesNotMatch(code, /(?<!\.)\bspawn\s*\(/, 'bench-env must not call spawn');
  assert.match(code, /import\s*\{\s*execFile\s*\}\s*from\s*'node:child_process'/, 'the only spawn is execFile');
  // Nothing that loads or starts a model.
  assert.doesNotMatch(code, /\bllama\b|\bwhisper\b|\bgguf\b|\btransformers\b/i, 'bench-env must not reference a model runtime');
  // The only process spawning is execFile with a fixed binary; no shell, so no caller text can become a command.
  assert.ok(!source.includes('shell: true'), 'bench-env must not use a shell');

});

test('BE-8: the assembled record is complete, carries a digest, and lists every null it found', () => {
  const record = buildEnvironmentRecord({
    platform: 'win32',
    arch: 'x64',
    release: '10.0.22631',
    cpuinfo: { ok: true, text: CPUINFO },
    meminfo: { ok: true, text: MEMINFO },
    osText: { ok: true, text: 'Caption\nMicrosoft Windows 11 Pro' },
    gpuText: { ok: true, text: WMIC_CSV },
    avxText: null,
    logicalFromOs: 16,
    now: new Date('2026-12-11T00:00:00.000Z'),
    headSha: 'abcdef0123456789abcdef0123456789abcdef01',
  });

  assert.equal(record.schema, BENCH_ENV_SCHEMA);
  assert.equal(record.probedAt, '2026-12-11T00:00:00.000Z');
  assert.equal(record.osEdition, 'Microsoft Windows 11 Pro');
  assert.equal(record.cpu.model, 'Intel(R) Xeon(R) Platinum 8272CL CPU @ 2.60GHz');
  // The cpuinfo count wins over the OS hint when both are present.
  assert.equal(record.cpu.logicalProcessors, 2);
  assert.equal(record.memory.totalMiB, 3941);
  assert.equal(record.gpu.length, 2);
  assert.equal(record.headSha, 'abcdef0123456789abcdef0123456789abcdef01');
  assert.match(record.digest, /^[0-9a-f]{64}$/);
  // physicalCores is the one field nothing could supply, and the record says so rather than leaving a hole
  // for a reader to interpret.
  assert.deepEqual(record.readingsUnavailable, ['cpu.physicalCores']);

  // Determinism: the same inputs and the same clock produce the same digest.
  const again = buildEnvironmentRecord({
    platform: 'win32',
    arch: 'x64',
    release: '10.0.22631',
    cpuinfo: { ok: true, text: CPUINFO },
    meminfo: { ok: true, text: MEMINFO },
    osText: { ok: true, text: 'Caption\nMicrosoft Windows 11 Pro' },
    gpuText: { ok: true, text: WMIC_CSV },
    avxText: null,
    logicalFromOs: 16,
    now: new Date('2026-12-11T00:00:00.000Z'),
    headSha: 'abcdef0123456789abcdef0123456789abcdef01',
  });
  assert.equal(again.digest, record.digest);

  // And a changed field changes it.
  const changed = buildEnvironmentRecord({
    platform: 'win32',
    arch: 'x64',
    release: '10.0.22631',
    cpuinfo: { ok: true, text: CPUINFO },
    meminfo: { ok: true, text: MEMINFO.replace('4036352', '8192000') },
    osText: { ok: true, text: 'Caption\nMicrosoft Windows 11 Pro' },
    gpuText: { ok: true, text: WMIC_CSV },
    avxText: null,
    logicalFromOs: 16,
    now: new Date('2026-12-11T00:00:00.000Z'),
    headSha: 'abcdef0123456789abcdef0123456789abcdef01',
  });
  assert.notEqual(changed.digest, record.digest);
});

test('BE-8b: an UNREAD GPU is not "no GPU", and the two print differently', () => {
  // The defect this pins: the first version mapped "could not read" to an empty list, and the command then
  // printed "gpu none reported" — a confident claim about the machine's hardware made on a machine where
  // the probe was simply absent. An omission must never be rendered as a finding.
  const unread = buildEnvironmentRecord({ platform: 'linux', arch: 'x64', gpuText: { ok: false, error: 'lspci missing' } });
  assert.equal(unread.gpu, null, 'an unread GPU is null, not an empty list');
  assert.ok(unread.readingsUnavailable.includes('gpu'));
  assert.match(renderEnvironment(unread), /gpu\s+NOT READ/);
  assert.doesNotMatch(renderEnvironment(unread), /none reported/);

  const empty = buildEnvironmentRecord({ platform: 'linux', arch: 'x64', gpuText: { ok: true, text: '' } });
  assert.deepEqual(empty.gpu, [], 'the OS answered and listed nothing');
  assert.match(renderEnvironment(empty), /gpu\s+none reported by the OS/);
});

test('BE-9: the real command runs, exits 0, and its output never claims a measurement', async () => {
  // The only test that runs the command. It asserts SHAPE, not values: the machine running this suite is
  // not the machine the owner will benchmark, and a test that pinned the runner's CPU model would be a
  // test of the runner.
  const { stdout } = await run(process.execPath, [join(appRoot, 'bin', 'apex.js'), 'bench-env'], {
    cwd: appRoot,
    timeout: 30_000,
    env: { ...process.env, APEX_DATA_DIR: join(appRoot, 'tests', '.tmp-bench-env') },
  });

  assert.match(stdout, /^Bench environment \(apex\.bench\.environment\/1\)/);
  assert.match(stdout, /Read only\. Nothing was downloaded, started or measured for speed\./);
  assert.match(stdout, /digest\s+[0-9a-f]{64}/);
  // The header fields are present even when their values are unknown, so a reader can never mistake a
  // missing line for a missing capability.
  for (const field of ['platform', 'cpu', 'cores', 'avx2', 'memory', 'gpu', 'head']) {
    assert.match(stdout, new RegExp(`\\b${field}\\b`), `the report must carry a ${field} line`);
  }
  // NO SPEED FIGURE IS PRINTED. This command reads the machine; BENCH_PLAN.md is what measures speed, and
  // it has not been run.
  assert.doesNotMatch(stdout, /tokens\/s|tok\/s|prompt eval|ms\/token|real-time factor|RTF/i,
    'bench-env must print no latency or throughput figure');
});

test('BE-10: --json emits a parseable record with the same schema', async () => {
  const { stdout } = await run(process.execPath, [join(appRoot, 'bin', 'apex.js'), 'bench-env', '--json'], {
    cwd: appRoot,
    timeout: 30_000,
    env: { ...process.env, APEX_DATA_DIR: join(appRoot, 'tests', '.tmp-bench-env') },
  });
  const record = JSON.parse(stdout);
  assert.equal(record.schema, BENCH_ENV_SCHEMA);
  assert.equal(record.version, 1);
  assert.match(record.digest, /^[0-9a-f]{64}$/);
  assert.ok(Array.isArray(record.readingsUnavailable));
  // The record must not carry anything from the user's environment. It is a hardware description.
  const serialised = JSON.stringify(record);
  assert.doesNotMatch(serialised, /APEX_DATA_DIR|APEX_MODEL_URL|TOKEN|SECRET|PASSWORD/i,
    'the environment record must not echo environment variables');
});

test('BE-11: the parser rejects a stray argument instead of guessing what was meant', () => {
  // A usage error is the correct answer to `bench-env nonsense`. A command that measured nothing must not
  // exit 0 having silently ignored the words it did not understand.
  return run(process.execPath, [join(appRoot, 'bin', 'apex.js'), 'bench-env', 'nonsense'], {
    cwd: appRoot,
    timeout: 30_000,
    env: { ...process.env, APEX_DATA_DIR: join(appRoot, 'tests', '.tmp-bench-env') },
  }).then(
    () => { throw new Error('expected a usage error'); },
    (error) => {
      assert.equal(error.code, 2, 'a usage error exits 2');
      assert.match(String(error.stderr), /usage: bench-env/);
    },
  );
});
