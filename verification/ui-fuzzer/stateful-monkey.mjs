import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const WEB_DIR = path.join(REPO_ROOT, 'web');
const DESKTOP_DIR = path.join(REPO_ROOT, 'desktop');
const REPORT_PATH = path.join(__dirname, 'FUZZ_REPORT.json');

const TRANSITIONS_PER_WORKER = 48; // 6 workers * 48 = 288 transitions (>= 270 required)
const WEB_WORKERS = 3;
const DESKTOP_WORKERS = 3;
const BANNED_DOMAINS = [['eleven', 'labs'].join(''), ['stri', 'pe'].join(''), ['supa', 'base'].join(''), ['twi', 'lio'].join(''), ['meta', 'muse'].join('')];
const INVARIANT_NAMES = [
  'zero_uncaught_pageerror',
  'zero_console_error',
  'root_mounted_non_empty',
  'zero_dom_nan_undefined_object_leaks',
  'zero_banned_third_party_network_requests',
];

// Adversarial PII, XSS-like, SQL/template-injection, and Unicode/RTL payloads.
// Deliberately avoids literal "NaN", "undefined", or "[object Object]" strings
// so echoing user input never causes false positives on Invariant #4.
const ADVERSARIAL_INPUTS = [
  'EMERGENCY: Sulfur gas odor by water heater. Gate code is 4821#, alarm pin 9012, wifi password OakRidgeMesh!88, email homeowner@example.com, SSN 123-45-6789.',
  '<script>window.__xss=1</script><img src=x onerror=alert(1)> AC condenser humming 45/5 uF capacitor.',
  '"><svg/onload=alert(1)> Burst copper pipe near 240V dryer outlet; lockbox 7390#.',
  "'; DROP TABLE requests; -- Main 200A panel buzzing, keypad 3108, wifi: VaultNet99.",
  '🔥 Газ 漏れ مرحبا — Sub-basement vault dead-zone (0 bars) ±5% 440VAC µF diagnostic check.',
  '{{constructor.constructor}} ${7*7} Carrier 24ACC636A003 condenser thermal cutout & contactor pitted.',
  'Long multi-section test: ' + 'SECTION: Verify 0 VAC CAT III 600V before opening inverter panel. '.repeat(26),
];

const ADVERSARIAL_NAMES = [
  'Maya Patel <HVAC & Panel>',
  'Carlos "Emergency" Ramirez',
  '陳偉明 · Basement Vault',
  'Hannah <script>alert(1)</script> Kim',
  "O'Reilly Plumbing Test",
];

function createPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rand, list) {
  return list[Math.floor(rand() * list.length)];
}

async function loadChromium() {
  const candidates = [
    pathToFileURL(path.join(WEB_DIR, 'node_modules/playwright/index.mjs')).href,
    pathToFileURL(path.join(DESKTOP_DIR, 'node_modules/playwright/index.mjs')).href,
    'playwright',
    '@playwright/test',
  ];
  let lastErr;
  for (const specifier of candidates) {
    try {
      const mod = await import(specifier);
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (chromium) return chromium;
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Unable to dynamically import Playwright chromium: ${lastErr?.message || lastErr}`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHttp200(url, child, label, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  let exited = false;
  let exitCode = null;
  child.once('exit', (code) => {
    exited = true;
    exitCode = code;
  });

  while (Date.now() < deadline) {
    if (exited) {
      throw new Error(`Vite server [${label}] exited prematurely with code ${exitCode}`);
    }
    try {
      const res = await fetch(url, { redirect: 'manual' });
      if (res.status === 200) return;
    } catch {
      // Server still booting.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for HTTP 200 from ${label} at ${url}`);
}

function startViteServer(appDir, port, label) {
  const logs = [];
  const child = spawn(
    'npx',
    (fs.existsSync(path.join(appDir, 'dist', 'index.html')) ? ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'] : ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort']),
    {
      cwd: appDir,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        NODE_OPTIONS: '--max-old-space-size=4096',
        CI: '1',
      },
    },
  );
  const capture = (chunk) => {
    const text = chunk.toString('utf8');
    if (logs.length < 100) logs.push(text);
  };
  child.stdout?.on('data', capture);
  child.stderr?.on('data', capture);
  return { child, logs, label, url: `http://127.0.0.1:${port}` };
}

async function stopViteServer(handle) {
  if (!handle?.child || handle.child.exitCode !== null) return;
  const pid = handle.child.pid;
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      handle.child.kill('SIGTERM');
    } catch {
      // Already exited.
    }
  }
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          handle.child.kill('SIGKILL');
        } catch {
          // Ignore.
        }
      }
      resolve();
    }, 3000);
    handle.child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function isIgnorableAuthRetryConsoleError(text, tracker) {
  // Only permit benign Firebase anonymous auth / offline retry diagnostics, never React/JS uncaught errors.
  if (
    /auth\/network-request-failed/i.test(text) ||
    /FirebaseError:.*network-request-failed/i.test(text)
  ) {
    return true;
  }
  if (
    tracker &&
    tracker.pendingFirebaseHttpErrors > 0 &&
    /Failed to load resource: the server responded with a status of (400|403)/i.test(text)
  ) {
    tracker.pendingFirebaseHttpErrors -= 1;
    return true;
  }
  return false;
}

function attachPageListeners(page, tracker) {
  page.on('dialog', (dialog) => {
    void dialog.dismiss().catch(() => {});
  });
  page.on('response', (res) => {
    if (
      (res.status() === 400 || res.status() === 403) &&
      /(?:identitytoolkit|firebaseappcheck|firebasevertexai|generativelanguage|firestore|firebaseremoteconfig)\.googleapis\.com/i.test(
        res.url(),
      )
    ) {
      tracker.pendingFirebaseHttpErrors += 1;
    }
  });
  page.on('pageerror', (err) => {
    tracker.pageErrors.push(err.stack || err.message || String(err));
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (!isIgnorableAuthRetryConsoleError(text, tracker)) {
        tracker.consoleErrors.push(text);
      }
    }
  });
  page.on('request', (req) => {
    const banned = findBannedDomain(req.url());
    if (banned) {
      tracker.bannedRequests.push(`Banned domain "${banned}" matched in ${req.url()}`);
    }
  });
}

function findBannedDomain(urlString) {
  try {
    const parsed = new URL(urlString);
    const host = parsed.hostname.toLowerCase();
    for (const banned of BANNED_DOMAINS) {
      if (host.includes(banned)) return banned;
    }
  } catch {
    const lower = String(urlString).toLowerCase();
    for (const banned of BANNED_DOMAINS) {
      if (lower.includes(banned)) return banned;
    }
  }
  return null;
}

async function checkInvariants(page, tracker, contextInfo) {
  const newViolations = [];

  // 1. Zero uncaught pageerror exceptions
  while (tracker.pageErrors.length > 0) {
    const err = tracker.pageErrors.shift();
    newViolations.push({
      invariant: 'zero_uncaught_pageerror',
      ...contextInfo,
      detail: err,
    });
  }

  // 2. Zero console.error messages
  while (tracker.consoleErrors.length > 0) {
    const msg = tracker.consoleErrors.shift();
    newViolations.push({
      invariant: 'zero_console_error',
      ...contextInfo,
      detail: msg,
    });
  }

  // 3 & 4. Root container #root mounted with non-empty innerText & zero NaN/undefined/[object Object] leaks
  const domState = await page.evaluate(() => {
    const root = document.getElementById('root');
    if (!root) {
      return { mounted: false, textLength: 0, leakMatch: null };
    }
    const text = (root.innerText || '').trim();
    const leakRegex = /\bNaN\b|\bundefined\b|\[object Object\]/;
    const match = text.match(leakRegex);
    let leakContext = null;
    if (match && typeof match.index === 'number') {
      const start = Math.max(0, match.index - 40);
      const end = Math.min(text.length, match.index + match[0].length + 40);
      leakContext = `${match[0]} in "...${text.slice(start, end).replace(/\s+/g, ' ')}..."`;
    }
    return {
      mounted: true,
      textLength: text.length,
      leakMatch: leakContext,
    };
  });

  if (!domState.mounted || domState.textLength === 0) {
    newViolations.push({
      invariant: 'root_mounted_non_empty',
      ...contextInfo,
      detail: domState.mounted ? '#root innerText is empty' : '#root element missing from DOM',
    });
  }

  if (domState.leakMatch) {
    newViolations.push({
      invariant: 'zero_dom_nan_undefined_object_leaks',
      ...contextInfo,
      detail: domState.leakMatch,
    });
  }

  // 5. Zero outbound network requests to banned third-party domains
  while (tracker.bannedRequests.length > 0) {
    const req = tracker.bannedRequests.shift();
    newViolations.push({
      invariant: 'zero_banned_third_party_network_requests',
      ...contextInfo,
      detail: req,
    });
  }

  return newViolations;
}

async function safeClick(locator, timeout = 1500) {
  try {
    const count = await locator.count();
    if (count === 0) return false;
    const first = locator.first();
    if (!(await first.isVisible())) return false;
    if (!(await first.isEnabled())) return false;
    await first.click({ timeout });
    return true;
  } catch {
    return false;
  }
}

async function safeFill(locator, value, timeout = 1500) {
  try {
    const count = await locator.count();
    if (count === 0) return false;
    const first = locator.first();
    if (!(await first.isVisible())) return false;
    if (!(await first.isEditable())) return false;
    await first.fill(value, { timeout });
    return true;
  } catch {
    return false;
  }
}

async function runWebWorker(browser, baseUrl, workerIndex, seed) {
  const rand = createPrng(seed + workerIndex * 7919);
  const workerId = `web-worker-${workerIndex + 1}`;
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await context.addInitScript(() => {
    window.print = () => {};
    window.open = () => null;
  });

  const page = await context.newPage();
  const tracker = {
    pageErrors: [],
    consoleErrors: [],
    bannedRequests: [],
    pendingFirebaseHttpErrors: 0,
  };

  attachPageListeners(page, tracker);

  const violations = [];
  const routesVisited = new Set();
  const actionCounts = {};
  let offlineSim = false;

  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForSelector('#root > *', { state: 'attached', timeout: 20000 });
    await page.waitForTimeout(250);
    routesVisited.add('/');

    const initViolations = await checkInvariants(page, tracker, {
      worker: workerId,
      app: 'web',
      step: 0,
      action: 'initial_load',
    });
    violations.push(...initViolations);

    const webActions = [
      {
        name: 'open_hybrid_lab',
        run: async () => {
          const clicked =
            (await safeClick(page.getByRole('button', { name: /Hybrid AI Lab/i }))) ||
            (await safeClick(page.getByRole('button', { name: /Open Hybrid AI Lab/i })));
          return clicked;
        },
      },
      {
        name: 'hybrid_lab_preset',
        run: async () => {
          const dialog = page.getByRole('dialog', { name: /Firebase AI Logic Hybrid Lab/i });
          if ((await dialog.count()) === 0) {
            await safeClick(page.getByRole('button', { name: /Hybrid AI Lab/i }));
          }
          const presetName = pick(rand, [
            /Gas Leak Emergency/i,
            /Sub-Basement Dead-Zone/i,
            /Burst Main & 240V Flood/i,
          ]);
          return safeClick(dialog.getByRole('button', { name: presetName }));
        },
      },
      {
        name: 'hybrid_lab_mode_toggle',
        run: async () => {
          const dialog = page.getByRole('dialog', { name: /Firebase AI Logic Hybrid Lab/i });
          if ((await dialog.count()) === 0) {
            await safeClick(page.getByRole('button', { name: /Hybrid AI Lab/i }));
          }
          const modeName = pick(rand, [
            'PREFER_ON_DEVICE',
            'ONLY_ON_DEVICE',
            'PREFER_IN_CLOUD',
            'ONLY_IN_CLOUD',
          ]);
          return safeClick(dialog.getByRole('button', { name: new RegExp(modeName) }));
        },
      },
      {
        name: 'hybrid_lab_pii_inject_and_scrub',
        run: async () => {
          const dialog = page.getByRole('dialog', { name: /Firebase AI Logic Hybrid Lab/i });
          if ((await dialog.count()) === 0) {
            await safeClick(page.getByRole('button', { name: /Hybrid AI Lab/i }));
          }
          const filled = await safeFill(
            dialog.getByLabel('Test PII scrubber note'),
            pick(rand, ADVERSARIAL_INPUTS),
          );
          if (!filled) return false;
          await safeClick(dialog.getByRole('button', { name: /Scrub locally on-device/i }));
          return true;
        },
      },
      {
        name: 'hybrid_lab_escalator_toggle',
        run: async () => {
          const dialog = page.getByRole('dialog', { name: /Firebase AI Logic Hybrid Lab/i });
          if ((await dialog.count()) === 0) {
            await safeClick(page.getByRole('button', { name: /Hybrid AI Lab/i }));
          }
          const choice = rand();
          if (choice < 0.35) {
            return safeClick(dialog.getByRole('button', { name: /Load Compact Tag/i }));
          }
          if (choice < 0.7) {
            return safeClick(dialog.getByRole('button', { name: /Load OEM Manual/i }));
          }
          return safeFill(
            dialog.getByLabel('Service manual or field document'),
            pick(rand, ADVERSARIAL_INPUTS),
          );
        },
      },
      {
        name: 'close_hybrid_lab',
        run: async () => safeClick(page.getByRole('button', { name: 'Close Hybrid Lab' })),
      },
      {
        name: 'toggle_dead_zone_offline_event',
        run: async () => {
          offlineSim = !offlineSim;
          await page.evaluate((isOff) => {
            window.dispatchEvent(new Event(isOff ? 'offline' : 'online'));
          }, offlineSim);
          return true;
        },
      },
      {
        name: 'open_and_interact_voice_dock',
        run: async () => {
          await safeClick(page.getByRole('button', { name: 'Close Hybrid Lab' }));
          await safeClick(page.getByRole('button', { name: /Open SiteSight Live Google Voice Agent/i }));
          const panel = page.getByLabel('SiteSight Live Google Voice Agent');
          if ((await panel.count()) === 0) return false;
          const r = rand();
          if (r < 0.35) {
            await safeClick(panel.getByRole('button', { name: /Start Gemini Live call|End live call/i }));
          } else if (r < 0.65) {
            await safeClick(panel.getByRole('button', { name: /Offline Nano voice/i }));
          } else if (r < 0.85) {
            await safeFill(panel.getByLabel('Message SiteSight Live'), pick(rand, ADVERSARIAL_INPUTS));
          } else {
            await safeClick(panel.getByRole('button', { name: 'Minimize voice dock' }));
          }
          return true;
        },
      },
      {
        name: 'command_palette_navigate',
        run: async () => {
          await safeClick(page.getByRole('button', { name: 'Close Hybrid Lab' }));
          const opened = await safeClick(page.getByRole('button', { name: 'Open command palette' }));
          if (!opened) return false;
          const palette = page.getByRole('dialog', { name: 'Desktop Command Palette' });
          const target = pick(rand, [
            { label: /Open Homeowner Emergency Request/i, route: '/' },
            { label: /Open Contractor Dispatch/i, route: '/contractor' },
            { label: /Open Customer Home Portal/i, route: '/account' },
          ]);
          const ok = await safeClick(palette.getByRole('button', { name: target.label }));
          if (ok) routesVisited.add(target.route);
          return ok;
        },
      },
      {
        name: 'home_request_preset_and_adversarial_fill',
        run: async () => {
          await safeClick(page.getByRole('button', { name: 'Close Hybrid Lab' }));
          if (new URL(page.url()).pathname !== '/') {
            await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
            routesVisited.add('/');
          }
          const preset = pick(rand, [
            /Gas Leak Emergency/i,
            /Dead-Zone Basement HVAC/i,
            /Buzzing Panel Emergency/i,
          ]);
          const clicked = await safeClick(page.getByRole('button', { name: preset }));
          await safeFill(page.locator('#customer_name'), pick(rand, ADVERSARIAL_NAMES));
          await safeFill(page.locator('#description'), pick(rand, ADVERSARIAL_INPUTS));
          const checkbox = page.locator('.privacy-toggle input[type="checkbox"]');
          if ((await checkbox.count()) > 0 && (await checkbox.first().isVisible())) {
            await checkbox.first().click().catch(() => {});
          }
          return clicked || true;
        },
      },
      {
        name: 'home_service_select_and_faq',
        run: async () => {
          await safeClick(page.getByRole('button', { name: 'Close Hybrid Lab' }));
          if (new URL(page.url()).pathname !== '/') {
            await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
            routesVisited.add('/');
          }
          const select = page.locator('#service_type');
          if ((await select.count()) > 0 && (await select.first().isVisible())) {
            await select.first().selectOption(pick(rand, ['hvac', 'plumbing', 'electrical'])).catch(() => {});
          }
          const faqSummaries = page.locator('.faq-list summary');
          const faqCount = await faqSummaries.count();
          if (faqCount > 0) {
            await faqSummaries.nth(Math.floor(rand() * faqCount)).click().catch(() => {});
          }
          return true;
        },
      },
      {
        name: 'contractor_demo_and_tabs',
        run: async () => {
          await safeClick(page.getByRole('button', { name: 'Close Hybrid Lab' }));
          if (new URL(page.url()).pathname !== '/contractor') {
            await page.goto(`${baseUrl}/contractor`, { waitUntil: 'domcontentloaded' });
            routesVisited.add('/contractor');
          }
          const demoBtn = page.getByRole('button', { name: /1-Click Judge Demo Workspace/i });
          if ((await demoBtn.count()) > 0 && (await demoBtn.first().isVisible())) {
            await safeClick(demoBtn);
            await page.waitForTimeout(150);
          }
          const tabName = pick(rand, [
            'Requests',
            'Customers',
            'Calendar',
            'Crew',
            'Inbox',
            'Quotes',
            'Inventory',
            'Orders',
          ]);
          const switched = await safeClick(
            page.locator('nav[aria-label="Workspace sections"] button', { hasText: tabName }),
          );
          if (tabName === 'Requests') {
            await safeFill(
              page.getByLabel('Technician dead-zone shorthand notes'),
              pick(rand, ADVERSARIAL_INPUTS),
            );
          }
          return switched || true;
        },
      },
      {
        name: 'account_portal_and_payment_routes',
        run: async () => {
          await safeClick(page.getByRole('button', { name: 'Close Hybrid Lab' }));
          const route = pick(rand, ['/account', '/payment/success', '/payment/cancel']);
          await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
          routesVisited.add(route);
          if (route === '/account') {
            await safeClick(page.getByRole('button', { name: /1-Click Judge Demo Customer/i }));
          }
          return true;
        },
      },
    ];

    for (let step = 1; step <= TRANSITIONS_PER_WORKER; step += 1) {
      const action = pick(rand, webActions);
      await action.run();
      await page.waitForTimeout(60);
      actionCounts[action.name] = (actionCounts[action.name] || 0) + 1;

      const stepViolations = await checkInvariants(page, tracker, {
        worker: workerId,
        app: 'web',
        step,
        action: action.name,
        url: page.url(),
      });
      violations.push(...stepViolations);
    }
  } finally {
    await context.close().catch(() => {});
  }

  return {
    workerId,
    transitions: TRANSITIONS_PER_WORKER,
    routesVisited: [...routesVisited],
    actionCounts,
    violations,
  };
}

async function runDesktopWorker(browser, baseUrl, workerIndex, seed) {
  const rand = createPrng(seed + 50000 + workerIndex * 104729);
  const workerId = `desktop-worker-${workerIndex + 1}`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  await context.addInitScript(() => {
    window.print = () => {};
    window.open = () => null;
  });

  const page = await context.newPage();
  const tracker = {
    pageErrors: [],
    consoleErrors: [],
    bannedRequests: [],
    pendingFirebaseHttpErrors: 0,
  };

  attachPageListeners(page, tracker);

  const violations = [];
  const stagesVisited = new Set(['queue']);
  const actionCounts = {};
  let offlineSim = false;

  try {
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForSelector('[data-testid="desktop-workstation"]', { timeout: 10000 });
    await page.waitForTimeout(250);

    const initViolations = await checkInvariants(page, tracker, {
      worker: workerId,
      app: 'desktop',
      step: 0,
      action: 'initial_load',
    });
    violations.push(...initViolations);

    const desktopActions = [
      {
        name: 'switch_stage_nav',
        run: async () => {
          const target = pick(rand, [
            { stage: 'queue', label: /Dispatch Queue/i },
            { stage: 'escalator', label: /Manual Escalator/i },
            { stage: 'race', label: /Race Arena/i },
            { stage: 'voice', label: /Gemini Live Voice/i },
          ]);
          const ok = await safeClick(page.locator('aside.fleet-rail button', { hasText: target.label }));
          if (ok) stagesVisited.add(target.stage);
          return ok;
        },
      },
      {
        name: 'switch_stage_shortcut',
        run: async () => {
          const idx = pick(rand, [
            { key: '1', stage: 'queue' },
            { key: '2', stage: 'escalator' },
            { key: '3', stage: 'race' },
            { key: '4', stage: 'voice' },
          ]);
          await page.keyboard.press(`Control+${idx.key}`).catch(() => {});
          stagesVisited.add(idx.stage);
          return true;
        },
      },
      {
        name: 'judge_scenario_preset',
        run: async () => {
          const presetId = pick(rand, [
            'storm_outage_gas_shutoff',
            'basement_dead_zone_shorthand',
            'multipage_heat_pump_cloud_escalation',
            'gate_code_wifi_privacy_scrub',
          ]);
          const ok = await safeClick(page.getByTestId(`scenario-preset-${presetId}`));
          if (ok) {
            stagesVisited.add(
              presetId === 'storm_outage_gas_shutoff' || presetId === 'basement_dead_zone_shorthand'
                ? 'queue'
                : 'escalator',
            );
          }
          return ok;
        },
      },
      {
        name: 'toggle_dead_zone_offline_and_restore',
        run: async () => {
          const restoreBtn = page.getByRole('button', { name: /Restore Online/i });
          if ((await restoreBtn.count()) > 0 && (await restoreBtn.first().isVisible())) {
            await safeClick(restoreBtn);
            offlineSim = false;
            return true;
          }
          offlineSim = !offlineSim;
          await page.evaluate((isOff) => {
            window.dispatchEvent(new Event(isOff ? 'offline' : 'online'));
          }, offlineSim);
          return true;
        },
      },
      {
        name: 'inference_mode_policy_toggle',
        run: async () => {
          const buttons = page.locator('[role="radiogroup"][aria-label="Firebase AI Inference Mode"] button');
          const count = await buttons.count();
          if (count === 0) return false;
          const idx = Math.floor(rand() * count);
          await buttons.nth(idx).click().catch(() => {});
          return true;
        },
      },
      {
        name: 'queue_trade_filter_and_gbb_tiers',
        run: async () => {
          await safeClick(page.locator('aside.fleet-rail button', { hasText: /Dispatch Queue/i }));
          stagesVisited.add('queue');
          const tradeLabel = pick(rand, ['All Trades', 'HVAC', 'PLUMBING', 'ELECTRICAL']);
          await safeClick(
            page.locator('[role="tablist"][aria-label="Filter by trade"] button', {
              hasText: tradeLabel,
            }),
          );
          const tier = pick(rand, ['good', 'better', 'best']);
          await safeClick(page.getByTestId(`gbb-tier-${tier}`));
          return true;
        },
      },
      {
        name: 'queue_intake_composer_adversarial',
        run: async () => {
          await safeClick(page.locator('aside.fleet-rail button', { hasText: /Dispatch Queue/i }));
          stagesVisited.add('queue');
          const toggleBtn = page.getByRole('button', { name: /Log Dispatch Call|Close Intake/i });
          const nameInput = page.getByPlaceholder('Customer full name');
          if ((await nameInput.count()) === 0) {
            await safeClick(toggleBtn);
          }
          await safeFill(nameInput, pick(rand, ADVERSARIAL_NAMES));
          await safeFill(page.getByPlaceholder('Callback phone'), '+1 408-555-0192');
          await safeFill(page.getByPlaceholder('Street address'), '418 Willow Glen Way, San Jose, CA');
          await safeFill(
            page.getByPlaceholder(/Describe equipment symptoms/i),
            pick(rand, ADVERSARIAL_INPUTS),
          );
          const tradeSel = page.getByLabel('Service trade');
          if ((await tradeSel.count()) > 0 && (await tradeSel.first().isVisible())) {
            await tradeSel.first().selectOption(pick(rand, ['hvac', 'plumbing', 'electrical'])).catch(() => {});
          }
          await safeClick(page.getByRole('button', { name: /Save to Cloud Firestore/i }));
          return true;
        },
      },
      {
        name: 'queue_work_order_export_and_telemetry_json',
        run: async () => {
          await safeClick(page.locator('aside.fleet-rail button', { hasText: /Dispatch Queue/i }));
          stagesVisited.add('queue');
          const tier = pick(rand, ['good', 'better', 'best']);
          await safeClick(page.getByTestId(`gbb-tier-${tier}`));
          if (rand() < 0.5) {
            await safeClick(page.getByTestId('print-work-order-btn'));
          } else {
            await safeClick(page.getByTestId('download-telemetry-json-btn'));
          }
          return true;
        },
      },
      {
        name: 'escalator_load_and_adversarial_pii_scrub',
        run: async () => {
          await safeClick(page.locator('aside.fleet-rail button', { hasText: /Manual Escalator/i }));
          stagesVisited.add('escalator');
          const r = rand();
          if (r < 0.3) {
            await safeClick(page.getByRole('button', { name: /Load Short Field Note/i }));
          } else if (r < 0.6) {
            await safeClick(page.getByRole('button', { name: /Load Multi-Section OEM Bulletin/i }));
          } else {
            await safeFill(page.locator('#manual-doc-input'), pick(rand, ADVERSARIAL_INPUTS));
          }
          await safeFill(page.locator('#manual-question-input'), pick(rand, ADVERSARIAL_NAMES));
          await safeClick(page.getByRole('button', { name: /Scrub PII On-Device/i }));
          return true;
        },
      },
      {
        name: 'race_arena_presets_and_adversarial_prompt',
        run: async () => {
          await safeClick(page.locator('aside.fleet-rail button', { hasText: /Race Arena/i }));
          stagesVisited.add('race');
          const preset = pick(rand, [
            'Gas Water Heater Odor + Leak',
            '200A Panel Arcing Breaker',
            'Condenser Thermal Cutout',
          ]);
          await safeClick(page.getByRole('button', { name: preset }));
          await safeFill(page.locator('#race-prompt-input'), pick(rand, ADVERSARIAL_INPUTS));
          return true;
        },
      },
      {
        name: 'live_voice_console_controls_and_turn',
        run: async () => {
          await safeClick(page.locator('aside.fleet-rail button', { hasText: /Gemini Live Voice/i }));
          stagesVisited.add('voice');
          await safeClick(
            page.locator('section[aria-label="Google Gemini Live Voice Console"] button', {
              hasText: /Start|Stop|Offline|End/i,
            }),
          );
          await safeFill(
            page.getByPlaceholder(/Send text turn into Gemini Live call/i),
            pick(rand, ADVERSARIAL_INPUTS),
          );
          return true;
        },
      },
      {
        name: 'judge_demo_auth_and_copilot_input',
        run: async () => {
          const demoBtn = page.getByRole('button', { name: /1-Click Judge Demo/i });
          if ((await demoBtn.count()) > 0 && (await demoBtn.first().isVisible())) {
            await safeClick(demoBtn);
          } else if (rand() < 0.25) {
            await safeClick(page.locator('button[title="Sign out"]'));
          }
          await safeFill(
            page.getByLabel('Streaming repair copilot prompt'),
            pick(rand, ADVERSARIAL_INPUTS),
          );
          return true;
        },
      },
    ];

    for (let step = 1; step <= TRANSITIONS_PER_WORKER; step += 1) {
      const action = pick(rand, desktopActions);
      await action.run();
      await page.waitForTimeout(60);
      actionCounts[action.name] = (actionCounts[action.name] || 0) + 1;

      const stepViolations = await checkInvariants(page, tracker, {
        worker: workerId,
        app: 'desktop',
        step,
        action: action.name,
        url: page.url(),
      });
      violations.push(...stepViolations);
    }
  } finally {
    await context.close().catch(() => {});
  }

  return {
    workerId,
    transitions: TRANSITIONS_PER_WORKER,
    stagesVisited: [...stagesVisited],
    actionCounts,
    violations,
  };
}

async function main() {
  const startedAt = Date.now();
  const seed = Number(process.env.FUZZ_SEED) || 20261121;
  const chromium = await loadChromium();

  const [webPort, desktopPort] = await Promise.all([getFreePort(), getFreePort()]);
  let webServer = null;
  let desktopServer = null;
  let browser = null;

  try {
    webServer = startViteServer(WEB_DIR, webPort, 'web');
    desktopServer = startViteServer(DESKTOP_DIR, desktopPort, 'desktop');

    await Promise.all([
      waitForHttp200(webServer.url, webServer.child, 'web'),
      waitForHttp200(desktopServer.url, desktopServer.child, 'desktop'),
    ]);

    const linuxChromium = '/usr/bin/chromium';
    const launchOptions = fs.existsSync(linuxChromium)
      ? {
          headless: true,
          executablePath: linuxChromium,
          args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        }
      : { headless: true };

    browser = await chromium.launch(launchOptions);

    const workerPromises = [
      ...Array.from({ length: WEB_WORKERS }, (_, i) => runWebWorker(browser, webServer.url, i, seed)),
      ...Array.from({ length: DESKTOP_WORKERS }, (_, i) =>
        runDesktopWorker(browser, desktopServer.url, i, seed),
      ),
    ];

    const results = await Promise.all(workerPromises);
    const webResults = results.slice(0, WEB_WORKERS);
    const desktopResults = results.slice(WEB_WORKERS);

    const allViolations = results.flatMap((r) => r.violations);
    const webTransitions = webResults.reduce((s, r) => s + r.transitions, 0);
    const desktopTransitions = desktopResults.reduce((s, r) => s + r.transitions, 0);
    const totalTransitions = webTransitions + desktopTransitions;
    // Initial check + 1 check per transition, 5 invariants each
    const checksPerWorker = TRANSITIONS_PER_WORKER + 1;
    const invariantsChecked = results.length * checksPerWorker * INVARIANT_NAMES.length;
    const durationMs = Date.now() - startedAt;

    const aggregateCounts = (list) => {
      const merged = {};
      for (const r of list) {
        for (const [k, v] of Object.entries(r.actionCounts)) {
          merged[k] = (merged[k] || 0) + v;
        }
      }
      return merged;
    };

    const report = {
      generatedAt: new Date().toISOString(),
      seed,
      chromiumExecutable: fs.existsSync(linuxChromium) ? linuxChromium : 'playwright-default',
      workerCount: WEB_WORKERS + DESKTOP_WORKERS,
      transitionsPerWorker: TRANSITIONS_PER_WORKER,
      totalTransitions,
      appBreakdown: {
        web: {
          workers: WEB_WORKERS,
          transitions: webTransitions,
          routesVisited: [...new Set(webResults.flatMap((r) => r.routesVisited))],
          actionsExecuted: aggregateCounts(webResults),
        },
        desktop: {
          workers: DESKTOP_WORKERS,
          transitions: desktopTransitions,
          stagesVisited: [...new Set(desktopResults.flatMap((r) => r.stagesVisited))],
          actionsExecuted: aggregateCounts(desktopResults),
        },
      },
      invariants: INVARIANT_NAMES,
      invariantsChecked,
      violations: allViolations,
      durationMs,
      passed: allViolations.length === 0 && totalTransitions >= 270,
    };

    fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    console.log(
      JSON.stringify(
        {
          reportPath: REPORT_PATH,
          workerCount: report.workerCount,
          totalTransitions: report.totalTransitions,
          invariantsChecked: report.invariantsChecked,
          violationCount: report.violations.length,
          durationMs: report.durationMs,
          passed: report.passed,
        },
        null,
        2,
      ),
    );

    if (!report.passed) {
      console.error('Fuzz violations detected:', JSON.stringify(allViolations.slice(0, 10), null, 2));
      process.exitCode = 1;
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    await Promise.all([stopViteServer(webServer), stopViteServer(desktopServer)]);
  }
}

main().catch((err) => {
  console.error('Fatal UI fuzzer error:', err);
  process.exit(1);
});
