#!/usr/bin/env node
/**
 * SiteSight Formal Verification Suite Runner (Node ESM)
 *
 * Orchestrates:
 *   1. TLA+ TLC exhaustive model checking + temporal liveness (HybridDispatch.tla)
 *   2. Lean 4 mechanized theorem proving (HybridProofs.lean)
 *   3. Z3 SMT solver invariant verification (prove_invariants.py)
 *
 * Cleans /dev/shm/sitesight-ram/tlc/states, writes PROOF_REPORT.json,
 * and exits 0 if and only if all 3 provers succeed with zero errors/warnings.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const FORMAL_DIR = path.dirname(__filename);

const TLC_JAR = '/tmp/tla2tools.jar';
const TLC_TMP_DIR = fs.existsSync('/dev/shm') ? '/dev/shm/sitesight-ram/tlc' : path.join(os.tmpdir(), 'sitesight-tlc');
const TLC_STATES_DIR = path.join(TLC_TMP_DIR, 'states');
const LEAN_BIN = '/tmp/elan/bin/lean';
const ELAN_HOME = '/tmp/elan';

const TLA_FILE = path.join(FORMAL_DIR, 'HybridDispatch.tla');
const CFG_FILE = path.join(FORMAL_DIR, 'HybridDispatch.cfg');
const LEAN_FILE = path.join(FORMAL_DIR, 'HybridProofs.lean');
const Z3_SCRIPT = path.join(FORMAL_DIR, 'prove_invariants.py');
const REPORT_FILE = path.join(FORMAL_DIR, 'PROOF_REPORT.json');

const REQUIRED_LEAN_THEOREMS = [
  'selectEscalationMode_sound',
  'onlyOnDevice_never_routes_cloud',
  'onlyOnDevice_trace_never_routes_cloud',
  'deadZone_never_routes_cloud',
  'quote_tiers_monotonic',
  'inventory_reorder_covers_shortfall',
  'telemetry_on_device_pct_bounded',
  'crew_rank_trade_match_dominates',
  'pii_scrub_idempotent_state',
];

function execCommand(cmd, args, options = {}) {
  return new Promise((resolve) => {
    const start = performance.now();
    const child = spawn(cmd, args, {
      cwd: options.cwd ?? FORMAL_DIR,
      env: { ...process.env, ...(options.env ?? {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      const durationMs = Math.round(performance.now() - start);
      resolve({
        exitCode: -1,
        stdout,
        stderr: `${stderr}\n${err.message}`.trim(),
        durationMs,
      });
    });
    child.on('close', (code) => {
      const durationMs = Math.round(performance.now() - start);
      resolve({
        exitCode: code ?? -1,
        stdout,
        stderr,
        durationMs,
      });
    });
  });
}

function parseCfgMetadata(cfgSource) {
  const invariants = [];
  const properties = [];
  const constants = {};
  let section = null;

  for (const rawLine of cfgSource.split(/\r?\n/)) {
    const line = rawLine.replace(/\\\*.*$/, '').trim();
    if (!line) continue;
    if (/^SPECIFICATION\b/.test(line)) {
      section = 'SPECIFICATION';
      continue;
    }
    if (/^CONSTANTS?\b/.test(line)) {
      section = 'CONSTANTS';
      continue;
    }
    if (/^INVARIANTS?\b/.test(line)) {
      section = 'INVARIANTS';
      const inline = line.replace(/^INVARIANTS?\s*/, '').trim();
      if (inline) invariants.push(...inline.split(/\s+/));
      continue;
    }
    if (/^PROPERT(?:Y|IES)\b/.test(line)) {
      section = 'PROPERTIES';
      const inline = line.replace(/^PROPERT(?:Y|IES)\s*/, '').trim();
      if (inline) properties.push(...inline.split(/\s+/));
      continue;
    }

    if (section === 'CONSTANTS') {
      const eqIdx = line.indexOf('=');
      if (eqIdx > 0) {
        const key = line.slice(0, eqIdx).trim();
        const val = line.slice(eqIdx + 1).trim();
        constants[key] = val;
      }
    } else if (section === 'INVARIANTS') {
      invariants.push(...line.split(/\s+/));
    } else if (section === 'PROPERTIES') {
      properties.push(...line.split(/\s+/));
    }
  }

  return { constants, invariants, properties };
}

async function runTlcSuite() {
  console.log('[1/3] Running TLA+ TLC Model Checker on HybridDispatch.tla ...');
  const cfgSource = fs.readFileSync(CFG_FILE, 'utf8');
  const cfgMeta = parseCfgMetadata(cfgSource);

  fs.mkdirSync(TLC_TMP_DIR, { recursive: true });
  fs.rmSync(TLC_STATES_DIR, { recursive: true, force: true });

  const tlcArgs = [
    '-XX:+UseParallelGC',
    '-Xmx10g',
    `-Djava.io.tmpdir=${TLC_TMP_DIR}`,
    '-cp',
    TLC_JAR,
    'tlc2.TLC',
    '-workers',
    '8',
    '-metadir',
    TLC_STATES_DIR,
    '-config',
    'HybridDispatch.cfg',
    'HybridDispatch.tla',
  ];

  let res;
  try {
    res = await execCommand('java', tlcArgs, { cwd: FORMAL_DIR });
  } finally {
    fs.rmSync(TLC_STATES_DIR, { recursive: true, force: true });
  }

  const statesDirCleaned = !fs.existsSync(TLC_STATES_DIR);
  const combined = `${res.stdout}\n${res.stderr}`;
  const noErrorBanner = combined.includes('Model checking completed. No error has been found.');

  // Parse: "<N> states generated, <M> distinct states found, <K> states left on queue."
  const statsRegex =
    /([\d,]+)\s+states\s+generated,\s+([\d,]+)\s+distinct\s+states\s+found,\s+([\d,]+)\s+states\s+left\s+on\s+queue\./g;
  let lastMatch = null;
  for (const m of combined.matchAll(statsRegex)) {
    lastMatch = m;
  }

  const statesGenerated = lastMatch ? Number(lastMatch[1].replace(/,/g, '')) : 0;
  const distinctStates = lastMatch ? Number(lastMatch[2].replace(/,/g, '')) : 0;
  const statesLeftOnQueue = lastMatch ? Number(lastMatch[3].replace(/,/g, '')) : -1;

  const depthMatch = combined.match(/The depth of the complete state graph search is\s+([\d,]+)\./);
  const graphDepth = depthMatch ? Number(depthMatch[1].replace(/,/g, '')) : 0;

  const passed =
    res.exitCode === 0 &&
    noErrorBanner &&
    distinctStates > 0 &&
    statesLeftOnQueue === 0 &&
    statesDirCleaned;

  const durationSeconds = Number((res.durationMs / 1000).toFixed(2));
  console.log(
    `      TLC ${passed ? 'PASS' : 'FAIL'} — ${distinctStates.toLocaleString()} distinct states (${statesGenerated.toLocaleString()} generated, depth ${graphDepth}) in ${durationSeconds}s`,
  );
  if (!passed) {
    console.error(combined);
  }

  return {
    prover: 'tlc',
    specFile: 'HybridDispatch.tla',
    configFile: 'HybridDispatch.cfg',
    passed,
    exitCode: res.exitCode,
    noErrorBanner,
    workers: 8,
    durationMs: res.durationMs,
    durationSeconds,
    statesGenerated,
    distinctStates,
    statesLeftOnQueue,
    graphDepth,
    constants: cfgMeta.constants,
    invariantsChecked: cfgMeta.invariants,
    temporalPropertiesChecked: cfgMeta.properties,
    statesDirCleaned,
  };
}

async function runLeanSuite() {
  console.log('[2/3] Compiling Lean 4 Mechanized Proofs in HybridProofs.lean ...');
  const leanSource = fs.readFileSync(LEAN_FILE, 'utf8');

  // Strip comments before checking for sorry/axiom or parsing theorem names
  const stripped = leanSource
    .replace(/\/-[\s\S]*?-\//g, '')
    .replace(/--.*$/gm, '');

  const sorryMatches = stripped.match(/\bsorry\b/g) ?? [];
  const axiomMatches = stripped.match(/\baxiom\s+[A-Za-z0-9_']+/g) ?? [];
  const theoremNames = [...stripped.matchAll(/^\s*theorem\s+([A-Za-z0-9_']+)/gm)].map(
    (m) => m[1],
  );

  const missingRequired = REQUIRED_LEAN_THEOREMS.filter((t) => !theoremNames.includes(t));

  const versionRes = await execCommand(LEAN_BIN, ['--version'], {
    env: { ELAN_HOME },
  });
  const leanVersion = versionRes.stdout.trim().split('\n')[0] ?? 'unknown';

  const res = await execCommand(LEAN_BIN, ['HybridProofs.lean'], {
    cwd: FORMAL_DIR,
    env: { ELAN_HOME },
  });

  const diagnostics = `${res.stdout}\n${res.stderr}`.trim();
  const warningCount = (diagnostics.match(/\bwarning:/gi) ?? []).length;
  const errorCount = (diagnostics.match(/\berror:/gi) ?? []).length;

  const passed =
    res.exitCode === 0 &&
    diagnostics.length === 0 &&
    warningCount === 0 &&
    errorCount === 0 &&
    sorryMatches.length === 0 &&
    axiomMatches.length === 0 &&
    missingRequired.length === 0;

  console.log(
    `      Lean 4 ${passed ? 'PASS' : 'FAIL'} — ${theoremNames.length} theorems verified (0 sorry, 0 warnings, 0 errors) in ${(res.durationMs / 1000).toFixed(2)}s`,
  );
  if (!passed) {
    if (diagnostics) console.error(diagnostics);
    if (missingRequired.length > 0) {
      console.error('Missing required Lean theorems:', missingRequired);
    }
  }

  return {
    prover: 'lean4',
    file: 'HybridProofs.lean',
    leanVersion,
    passed,
    exitCode: res.exitCode,
    durationMs: res.durationMs,
    durationSeconds: Number((res.durationMs / 1000).toFixed(2)),
    sorryCount: sorryMatches.length,
    customAxiomCount: axiomMatches.length,
    warningCount,
    errorCount,
    theoremCount: theoremNames.length,
    requiredTheoremsVerified: REQUIRED_LEAN_THEOREMS.filter((t) => theoremNames.includes(t)),
    missingRequiredTheorems: missingRequired,
    theorems: theoremNames,
  };
}

async function runZ3Suite() {
  console.log('[3/3] Running Z3 SMT Invariant Proofs in prove_invariants.py ...');
  const res = await execCommand('python3', ['prove_invariants.py', '--json'], {
    cwd: FORMAL_DIR,
  });

  let parsed = null;
  try {
    parsed = JSON.parse(res.stdout);
  } catch {
    parsed = null;
  }

  const passed =
    res.exitCode === 0 &&
    parsed !== null &&
    parsed.passed === true &&
    parsed.totalChecks > 0 &&
    parsed.unsatChecks === parsed.totalChecks &&
    parsed.failedChecks === 0;

  console.log(
    `      Z3 ${passed ? 'PASS' : 'FAIL'} — ${parsed?.unsatChecks ?? 0}/${parsed?.totalChecks ?? 0} checks proved UNSAT in ${(res.durationMs / 1000).toFixed(2)}s`,
  );
  if (!passed) {
    console.error(res.stdout);
    console.error(res.stderr);
  }

  return {
    prover: 'z3',
    file: 'prove_invariants.py',
    z3Version: parsed?.z3Version ?? 'unknown',
    passed,
    exitCode: res.exitCode,
    durationMs: res.durationMs,
    durationSeconds: Number((res.durationMs / 1000).toFixed(2)),
    totalChecks: parsed?.totalChecks ?? 0,
    unsatChecks: parsed?.unsatChecks ?? 0,
    failedChecks: parsed?.failedChecks ?? -1,
    categories: parsed?.categories ?? [],
    checks: parsed?.checks ?? [],
  };
}

async function main() {
  const suiteStart = performance.now();

  const javaVerRes = await execCommand('java', ['-version']);
  const javaVersion =
    `${javaVerRes.stdout}\n${javaVerRes.stderr}`.trim().split('\n')[0] ?? 'unknown';

  const tlc = await runTlcSuite();
  const lean4 = await runLeanSuite();
  const z3 = await runZ3Suite();

  const totalDurationMs = Math.round(performance.now() - suiteStart);
  const allPassed = tlc.passed && lean4.passed && z3.passed;

  const report = {
    suite: 'SiteSight Formal Verification Suite',
    generatedAt: new Date().toISOString(),
    allPassed,
    totalDurationMs,
    totalDurationSeconds: Number((totalDurationMs / 1000).toFixed(2)),
    environment: {
      nodeVersion: process.version,
      javaVersion,
      leanVersion: lean4.leanVersion,
      z3Version: z3.z3Version,
      platform: `${os.platform()}-${os.arch()}`,
      cpuCores: os.cpus().length,
      totalMemoryGiB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
    },
    tlc,
    lean4,
    z3,
  };

  fs.writeFileSync(REPORT_FILE, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`\nWrote formal verification report to ${REPORT_FILE}`);
  console.log(`Overall Suite Result: ${allPassed ? 'ALL 3 PROVERS PASSED' : 'FAILED'}`);

  process.exit(allPassed ? 0 : 1);
}

main().catch((err) => {
  fs.rmSync(TLC_STATES_DIR, { recursive: true, force: true });
  console.error('Unhandled error in run-formal-suite.mjs:', err);
  process.exit(1);
});
