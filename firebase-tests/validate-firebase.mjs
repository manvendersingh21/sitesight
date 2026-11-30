#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

let passed = 0;
let failed = 0;

function runCheck(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

function toPosix(filePath) {
  return filePath.split(sep).join(posix.sep);
}

function readJson(relPath) {
  const fullPath = join(REPO_ROOT, relPath);
  assert.ok(existsSync(fullPath), `Expected ${relPath} to exist at ${fullPath}`);
  const raw = readFileSync(fullPath, 'utf8');
  return JSON.parse(raw);
}

function readText(relPath) {
  const fullPath = join(REPO_ROOT, relPath);
  assert.ok(existsSync(fullPath), `Expected ${relPath} to exist at ${fullPath}`);
  return readFileSync(fullPath, 'utf8');
}

function assertBalancedBraces(source, label) {
  let depth = 0;
  for (const ch of source) {
    if (ch === '{') depth += 1;
    if (ch === '}') depth -= 1;
    assert.ok(depth >= 0, `${label} has an unexpected closing brace`);
  }
  assert.equal(depth, 0, `${label} has unbalanced braces (net depth ${depth})`);
}

function extractMatchBlock(rulesSource, matchHeader) {
  const idx = rulesSource.indexOf(matchHeader);
  assert.ok(idx >= 0, `Missing "${matchHeader}" block in rules`);
  const openIdx = rulesSource.indexOf('{', idx + matchHeader.length);
  assert.ok(openIdx >= 0, `Missing opening "{" for "${matchHeader}"`);
  let depth = 0;
  for (let i = openIdx; i < rulesSource.length; i += 1) {
    if (rulesSource[i] === '{') depth += 1;
    else if (rulesSource[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return rulesSource.slice(openIdx + 1, i);
      }
    }
  }
  assert.fail(`Unclosed block for "${matchHeader}"`);
}

console.log('SiteSight Firebase & Zero-Leak Validation Suite\n');

// 1. Validate firebase.json
runCheck('firebase.json configures Firestore, Storage, Remote Config, Hosting, and Emulators', () => {
  const firebaseJson = readJson('firebase.json');
  assert.equal(firebaseJson?.firestore?.rules, 'firestore.rules');
  assert.equal(firebaseJson?.firestore?.indexes, 'firestore.indexes.json');
  assert.equal(firebaseJson?.storage?.rules, 'storage.rules');
  assert.equal(firebaseJson?.remoteconfig?.template, 'remoteconfig.template.json');

  for (const refFile of [
    firebaseJson.firestore.rules,
    firebaseJson.firestore.indexes,
    firebaseJson.storage.rules,
    firebaseJson.remoteconfig.template,
  ]) {
    assert.ok(existsSync(join(REPO_ROOT, refFile)), `Referenced file ${refFile} is missing`);
  }

  assert.equal(firebaseJson?.hosting?.public, 'web/dist');
  assert.ok(
    Array.isArray(firebaseJson?.hosting?.rewrites) &&
      firebaseJson.hosting.rewrites.some(
        (r) => r.source === '**' && r.destination === '/index.html',
      ),
    'firebase.json hosting must include SPA rewrite "**" -> "/index.html"',
  );

  assert.equal(typeof firebaseJson?.emulators?.auth?.port, 'number');
  assert.equal(typeof firebaseJson?.emulators?.firestore?.port, 'number');
  assert.equal(typeof firebaseJson?.emulators?.storage?.port, 'number');
  assert.equal(typeof firebaseJson?.emulators?.hosting?.port, 'number');
});

// 2. Validate .firebaserc
runCheck('.firebaserc defines a valid default Firebase project', () => {
  const firebaserc = readJson('.firebaserc');
  const defaultProject = firebaserc?.projects?.default;
  assert.equal(typeof defaultProject, 'string', '.firebaserc projects.default must be a string');
  assert.match(
    defaultProject.trim(),
    /^[a-z0-9][a-z0-9-]{2,29}$/,
    `Invalid Firebase project ID "${defaultProject}" in .firebaserc`,
  );
});

// 3. Validate firestore.indexes.json
runCheck('firestore.indexes.json defines composite/collection indexes for requests, quotes, bookings, telemetry', () => {
  const indexesJson = readJson('firestore.indexes.json');
  assert.ok(Array.isArray(indexesJson.indexes), 'indexes must be an array');
  assert.ok(Array.isArray(indexesJson.fieldOverrides), 'fieldOverrides must be an array');

  const byGroup = new Map();
  for (const entry of indexesJson.indexes) {
    assert.equal(typeof entry.collectionGroup, 'string');
    assert.equal(entry.queryScope, 'COLLECTION');
    assert.ok(Array.isArray(entry.fields) && entry.fields.length >= 1);
    for (const f of entry.fields) {
      assert.equal(typeof f.fieldPath, 'string');
      assert.ok(
        f.order === 'ASCENDING' || f.order === 'DESCENDING' || typeof f.arrayConfig === 'string',
        `Invalid index field definition on ${entry.collectionGroup}.${f.fieldPath}`,
      );
    }
    byGroup.set(entry.collectionGroup, entry);
  }

  for (const requiredGroup of ['requests', 'quotes', 'bookings', 'telemetry']) {
    assert.ok(
      byGroup.has(requiredGroup),
      `firestore.indexes.json missing index for "${requiredGroup}"`,
    );
  }

  const reqFields = byGroup.get('requests').fields.map((f) => `${f.fieldPath}:${f.order}`);
  assert.deepEqual(reqFields, ['status:ASCENDING', 'created_at:DESCENDING']);

  const quoteFields = byGroup.get('quotes').fields.map((f) => `${f.fieldPath}:${f.order}`);
  assert.deepEqual(quoteFields, ['status:ASCENDING', 'created_at:DESCENDING']);

  const telemetryFields = byGroup.get('telemetry').fields.map((f) => `${f.fieldPath}:${f.order}`);
  assert.deepEqual(telemetryFields, ['platform:ASCENDING', 'created_at:DESCENDING']);
});

// 4. Validate remoteconfig.template.json
runCheck('remoteconfig.template.json defaults to gemini-3.5-flash-lite, gemini-3.5-flash, and Aoede', () => {
  const rc = readJson('remoteconfig.template.json');
  const params = rc?.parameters;
  assert.ok(params && typeof params === 'object', 'remoteconfig.template.json missing parameters');

  assert.equal(
    params.cloud_fast_model?.defaultValue?.value,
    'gemini-3.5-flash-lite',
    'cloud_fast_model default must be gemini-3.5-flash-lite',
  );
  assert.equal(
    params.cloud_vision_model?.defaultValue?.value,
    'gemini-3.5-flash',
    'cloud_vision_model default must be gemini-3.5-flash',
  );
  assert.equal(
    params.live_voice_name?.defaultValue?.value,
    'Aoede',
    'live_voice_name default must be Aoede',
  );
  assert.equal(
    params.hybrid_default_mode?.defaultValue?.value,
    'prefer_on_device',
    'hybrid_default_mode default must be prefer_on_device',
  );
  assert.match(
    String(params.live_voice_model?.defaultValue?.value ?? ''),
    /^gemini-.*native-audio/,
    'live_voice_model must use a Google Gemini native-audio model',
  );
  assert.equal(params.privacy_scrub_on_device?.defaultValue?.value, 'true');
  assert.ok(Number(params.complex_prompt_char_threshold?.defaultValue?.value) > 0);
});

// 5. Validate firestore.rules
runCheck('firestore.rules enforces auth & schema rules for requests, quotes, inventory, orders, telemetry', () => {
  const rules = readText('firestore.rules');
  assertBalancedBraces(rules, 'firestore.rules');
  assert.match(rules, /rules_version\s*=\s*'2'\s*;/);
  assert.match(rules, /service\s+cloud\.firestore/);
  assert.match(rules, /function\s+signedIn\(\)\s*\{\s*return\s+request\.auth\s*!=\s*null\s*;\s*\}/);

  assert.match(rules, /function\s+validServiceType\(value\)/);
  for (const trade of ['hvac', 'plumbing', 'electrical']) {
    assert.ok(rules.includes(`'${trade}'`), `validServiceType must allow '${trade}'`);
  }
  assert.match(rules, /function\s+validRequestCreate\(\)/);
  assert.match(rules, /request\.resource\.data\.customer_name\s+is\s+string/);
  assert.match(rules, /request\.resource\.data\.customer_name\.size\(\)\s*>\s*0/);
  assert.match(rules, /request\.resource\.data\.customer_name\.size\(\)\s*<=\s*120/);
  assert.match(rules, /request\.resource\.data\.phone\s+is\s+string/);
  assert.doesNotMatch(rules, /request\.resource\.data\.phone\.size\(\)\s*>=\s*7/, 'Phone numbers are optional: customers reach pros in-app without sharing a number');
  assert.match(rules, /request\.resource\.data\.phone\.size\(\)\s*<=\s*32/);
  assert.match(rules, /validServiceType\(request\.resource\.data\.service_type\)/);
  assert.match(rules, /request\.resource\.data\.description\s+is\s+string/);
  assert.match(rules, /request\.resource\.data\.description\.size\(\)\s*>\s*0/);
  assert.match(rules, /request\.resource\.data\.description\.size\(\)\s*<=\s*4000/);

  const requestsBlock = extractMatchBlock(rules, 'match /requests/{requestId}');
  assert.match(requestsBlock, /allow\s+create:\s*if\s+validRequestCreate\(\)\s*;/);
  assert.match(requestsBlock, /allow\s+read,\s*update,\s*delete:\s*if\s+signedIn\(\)\s*;/);

  for (const privateBlock of ['match /calls/{callId}', 'match /messages/{messageId}']) {
    assert.match(
      extractMatchBlock(rules, privateBlock),
      /allow\s+read:\s*if\s+signedIn\(\)\s*;/,
      `${privateBlock} holds transcripts, locations and chats, so reads require sign-in`,
    );
  }

  const proPhotosBlock = extractMatchBlock(rules, 'match /pro_photos/{photoId}');
  assert.match(proPhotosBlock, /allow\s+read:\s*if\s+signedIn\(\)\s*;/);
  assert.match(proPhotosBlock, /image_data\.size\(\)\s*<=\s*400000/, 'work photos must stay well under the 1 MiB document limit');
  assert.match(proPhotosBlock, /caption\.size\(\)\s*<=\s*120/);
  assert.match(proPhotosBlock, /allow\s+update:\s*if\s+false\s*;/);

  const tokenUsageBlock = extractMatchBlock(rules, 'match /token_usage/{usageId}');
  assert.match(tokenUsageBlock, /allow\s+read:\s*if\s+signedIn\(\)\s*;/, 'per-contractor AI usage is not public');
  for (const field of ['cloud_tokens', 'on_device_tokens', 'cloud_runs', 'on_device_runs']) {
    assert.match(tokenUsageBlock, new RegExp(`request\\.resource\\.data\\.${field}\\s+is\\s+number`));
  }
  const calendarLinksBlock = extractMatchBlock(rules, 'match /calendar_links/{contractorId}');
  assert.match(calendarLinksBlock, /allow\s+read:\s*if\s+signedIn\(\)\s*;/);
  assert.match(calendarLinksBlock, /writer\s+in\s+\['web',\s*'android'\]/);

  const contractorsBlock = extractMatchBlock(rules, 'match /contractors/{contractorId}');
  assert.match(contractorsBlock, /rate_items\.size\(\)\s*<=\s*12/, 'contractor price lists stay small');

  const quotesBlock = extractMatchBlock(rules, 'match /quotes/{quoteId}');
  assert.match(quotesBlock, /allow\s+get:\s*if\s+true\s*;/, 'direct /pay/{quoteId} links must keep working');
  assert.match(quotesBlock, /allow\s+list:\s*if\s+signedIn\(\)\s*;/, 'unauthenticated clients must not bulk-list quotes');
  assert.doesNotMatch(quotesBlock, /allow\s+read:\s*if\s+true/, 'quotes must not be globally listable');
  assert.match(quotesBlock, /allow\s+create:\s*if\s+signedIn\(\)\s*;/);
  assert.match(quotesBlock, /allow\s+update,\s*delete:\s*if\s+signedIn\(\)\s*&&\s*resource\.data\.get\('status',\s*''\)\s*!=\s*'paid'\s*;/, 'paid quotes are immutable');

  for (const signedWriteBlock of ['match /calls/{callId}', 'match /messages/{messageId}', 'match /account_bindings/{emailKey}']) {
    assert.match(
      extractMatchBlock(rules, signedWriteBlock),
      /allow\s+create,\s*update:\s*if\s+signedIn\(\)\s*&&/,
      `${signedWriteBlock} create/update requires sign-in`,
    );
  }

  const inventoryBlock = extractMatchBlock(rules, 'match /inventory/{itemId}');
  assert.match(inventoryBlock, /allow\s+read,\s*write:\s*if\s+signedIn\(\)\s*;/);

  const ordersBlock = extractMatchBlock(rules, 'match /orders/{orderId}');
  assert.match(ordersBlock, /allow\s+read,\s*write:\s*if\s+signedIn\(\)\s*;/);

  const telemetryBlock = extractMatchBlock(rules, 'match /telemetry/{eventId}');
  assert.match(telemetryBlock, /allow\s+read:\s*if\s+true\s*;/);
  assert.match(
    telemetryBlock,
    /allow\s+create:\s*if\s+request\.resource\.data\.source\s+in\s+\['on_device',\s*'in_cloud'\]/,
  );
  assert.match(telemetryBlock, /request\.resource\.data\.platform\s+is\s+string/);
  assert.match(telemetryBlock, /request\.resource\.data\.task\s+is\s+string/);
  assert.match(telemetryBlock, /allow\s+update,\s*delete:\s*if\s+signedIn\(\)\s*;/);
});

// 6. Validate storage.rules
runCheck('storage.rules enforces authenticated access and an 8 MB image-only upload limit', () => {
  const storageRules = readText('storage.rules');
  assertBalancedBraces(storageRules, 'storage.rules');
  assert.match(storageRules, /rules_version\s*=\s*'2'\s*;/);
  assert.match(storageRules, /service\s+firebase\.storage/);

  const reqMediaBlock = extractMatchBlock(storageRules, 'match /requests/{requestId}/{allPaths=**}');
  assert.match(reqMediaBlock, /allow\s+read:\s*if\s+request\.auth\s*!=\s*null\s*;/);
  assert.match(reqMediaBlock, /allow\s+write:\s*if\s+request\.auth\s*!=\s*null/);
  assert.ok(
    /request\.resource\.size\s*<\s*8\s*\*\s*1024\s*\*\s*1024/.test(reqMediaBlock) ||
      /request\.resource\.size\s*<\s*8388608/.test(reqMediaBlock),
    'storage.rules must enforce an 8 MB limit on request.resource.size',
  );
  assert.match(
    reqMediaBlock,
    /request\.resource\.contentType\.matches\('image\/\.\*'\)/,
    'storage.rules must restrict uploads to image/* content types',
  );
});

// 7. Validate .mcp.json and Firebase Hosting workflow configuration
runCheck('.mcp.json configures Firebase MCP exclusively and .github/workflows deploys to Firebase Hosting', () => {
  const mcp = readJson('.mcp.json');
  assert.deepEqual(Object.keys(mcp?.mcpServers ?? {}), ['firebase']);
  assert.equal(mcp.mcpServers.firebase?.command, 'npx');
  assert.deepEqual(mcp.mcpServers.firebase?.args, [
    '-y',
    'firebase-tools@latest',
    'experimental:mcp',
  ]);

  const hostingWorkflow = readText('.github/workflows/firebase-hosting.yml');
  assert.match(hostingWorkflow, /FirebaseExtended\/action-hosting-deploy@v0/);
  assert.match(hostingWorkflow, /projectId:\s*sitesight-51fe4/);
  assert.match(hostingWorkflow, /FIREBASE_SERVICE_ACCOUNT_SITESIGHT_51FE4/);
  assert.doesNotMatch(hostingWorkflow, /site-sigh\b|SITE_SIGH|fbailogic26vrt-3009/);
  assert.match(hostingWorkflow, /VITE_FIREBASE_PROJECT_ID:\s*\$\{\{\s*vars\.VITE_FIREBASE_PROJECT_ID\s*\}\}/);

  const legacyWorkflowRel = join('.github', 'workflows', ['ver', 'cel', '.yml'].join(''));
  assert.equal(
    existsSync(join(REPO_ROOT, legacyWorkflowRel)),
    false,
    `Legacy workflow ${legacyWorkflowRel} must be removed`,
  );
});

// 8. Zero third-party provider leak scan across deliverables, .mcp.json, .github/workflows/, agent_docs/, and firebase-tests/
runCheck('deliverable apps, .mcp.json, .github/workflows/, and agent_docs/ contain zero forbidden third-party provider leaks', () => {
  // Assembled dynamically from split segments so this validation script itself contains zero literal forbidden substrings.
  const CORE_FORBIDDEN_PROVIDERS = [
    ['ele', 'ven', 'labs'].join(''),
    ['@', 'str', 'ipe'].join(''),
    ['sup', 'aba', 'se'].join(''),
    ['met', 'a_m', 'use'].join(''),
    ['har', 'ness', 'router'].join(''),
    ['twi', 'lio'].join(''),
    ['ver', 'cel'].join(''),
    ['tok', 'enr', 'outer'].join(''),
    ['sen', 'dgr', 'id'].join(''),
  ];

  const EXTENDED_CONFIG_AND_DOC_FORBIDDEN = [
    ...CORE_FORBIDDEN_PROVIDERS,
    ['str', 'ipe'].join(''),
    ['pos', 'tgr', 'es'].join(''),
    ['sq', 'li', 'te'].join(''),
    ['rea', 'ct ', 'nat', 'ive'].join(''),
  ];

  const EXTENDED_WHOLE_WORD_FORBIDDEN = [
    {
      label: ['ru', 'st'].join(''),
      regex: new RegExp(`\\b${['ru', 'st'].join('')}\\b`, 'i'),
    },
  ];

  const IGNORED_DIRS = new Set([
    'node_modules',
    '.git',
    'dist',
    'build',
    '.gradle',
    '.kotlin',
    '.idea',
    '.build',
    'DerivedData',
    'SiteSight.xcodeproj',
    'coverage',
    'target',
    '__pycache__',
  ]);

  const ALLOWED_DOT_ENTRIES = new Set([
    '.firebaserc',
    '.mcp.json',
    '.github',
  ]);

  const SCANNED_EXTENSIONS = new Set([
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
    '.mjs',
    '.cjs',
    '.json',
    '.html',
    '.css',
    '.kt',
    '.kts',
    '.xml',
    '.swift',
    '.plist',
    '.rules',
    '.toml',
    '.yaml',
    '.yml',
    '.gradle',
    '.properties',
  ]);

  const IGNORED_FILENAMES = new Set([
    'package-lock.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'google-services.json',
    'GoogleService-Info.plist',
  ]);

  const leaks = [];
  const scannedRelPaths = new Set();

  function isExtendedScopePath(relPath) {
    return (
      relPath === '.mcp.json' ||
      relPath.startsWith('.github/workflows/') ||
      relPath.startsWith('agent_docs/') ||
      relPath.startsWith('firebase-tests/')
    );
  }

  function scanDir(dirPath) {
    for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
      if (entry.name.startsWith('.') && !ALLOWED_DOT_ENTRIES.has(entry.name)) continue;
      const fullPath = join(dirPath, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        scanDir(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (IGNORED_FILENAMES.has(entry.name)) continue;

      const relPath = toPosix(relative(REPO_ROOT, fullPath));
      const ext = extname(entry.name).toLowerCase();
      const inAgentDocs = relPath.startsWith('agent_docs/');
      const allowedExt =
        SCANNED_EXTENSIONS.has(ext) ||
        entry.name === '.firebaserc' ||
        entry.name === '.mcp.json' ||
        (inAgentDocs && ext === '.md');

      if (!allowedExt) continue;
      const stat = statSync(fullPath);
      if (stat.size > 2 * 1024 * 1024) continue;

      scannedRelPaths.add(relPath);
      const lower = readFileSync(fullPath, 'utf8').toLowerCase();
      const tokenList = isExtendedScopePath(relPath)
        ? EXTENDED_CONFIG_AND_DOC_FORBIDDEN
        : CORE_FORBIDDEN_PROVIDERS;

      for (const forbidden of tokenList) {
        if (lower.includes(forbidden)) {
          leaks.push(`${relPath} -> "${forbidden}"`);
        }
      }

      if (isExtendedScopePath(relPath)) {
        for (const { label, regex } of EXTENDED_WHOLE_WORD_FORBIDDEN) {
          if (regex.test(lower)) {
            leaks.push(`${relPath} -> "${label}"`);
          }
        }
      }
    }
  }

  scanDir(REPO_ROOT);

  for (const requiredScanned of [
    '.mcp.json',
    '.github/workflows/ci.yml',
    '.github/workflows/firebase-hosting.yml',
    'agent_docs/01_Product_Requirements_Document.md',
    'agent_docs/02_System_Architecture.md',
    'agent_docs/03_Agent_Workflows.md',
    'agent_docs/04_Execution_Timeline.md',
    'firebase-tests/validate-firebase.mjs',
  ]) {
    assert.ok(
      scannedRelPaths.has(requiredScanned),
      `Expected zero-leak scanner to inspect ${requiredScanned}`,
    );
  }

  assert.deepEqual(
    leaks,
    [],
    `Detected forbidden third-party provider reference(s):\n${leaks.join('\n')}`,
  );
});

runCheck('Mobile install hub links download straight from the public sitesight-51fe4-downloads bucket', () => {
  const hub = readText('web/public/downloads/index.html');
  assert.match(hub, /href="https:\/\/storage\.googleapis\.com\/sitesight-51fe4-downloads\/SiteSight-Hybrid\.apk"/);
  assert.match(hub, /href="https:\/\/storage\.googleapis\.com\/sitesight-51fe4-downloads\/SiteSight-Hybrid-iOS\.ipa"/);
  assert.doesNotMatch(hub, /github\.com\/[^"]*\/releases/, 'The repository is private, so GitHub release links 404 on phones');
  const ci = readText('.github/workflows/ci.yml');
  assert.match(ci, /ANDROID_DEBUG_KEYSTORE_B64/, 'CI must sign APKs with the fixed debug keystore so updates install in place');
  assert.match(ci, /SITESIGHT_DEBUG_KEYSTORE/, 'CI must hand the fixed keystore to Gradle explicitly');
  assert.match(ci, /"\$APKSIGNER" verify --verbose --print-certs/, 'CI must prove the APK is signed with the fixed keystore');
  const gradle = readText('android/app/build.gradle.kts');
  assert.match(gradle, /System\.getenv\("SITESIGHT_DEBUG_KEYSTORE"\)/, 'Gradle debug signing must read SITESIGHT_DEBUG_KEYSTORE');
  assert.match(ci, /gs:\/\/sitesight-51fe4-downloads\/SiteSight-Hybrid\.apk/);
  assert.match(ci, /gs:\/\/sitesight-51fe4-downloads\/SiteSight-Hybrid-iOS\.ipa/);
});

runCheck('Developer PIN accounts match tools/dev-accounts.json on web, Android, and Apple', () => {
  const contract = readJson('tools/dev-accounts.json');
  assert.equal(contract.pin, '0000');
  const expected = contract.contractors.map((c) => `${c.handle}:${c.contractorId}`);
  const pairPattern = /handle\s*[:=]\s*["']([a-z]+)["']\s*,\s*contractorId\s*[:=]\s*["']([a-z_]+)["']/g;
  for (const rel of [
    'web/src/devAccounts.ts',
    'android/app/src/main/java/com/sitesight/hybrid/model/DevAccounts.kt',
    'apple/Sources/SiteSightCore/DevAccounts.swift',
  ]) {
    const found = [...readText(rel).matchAll(pairPattern)].map((m) => `${m[1]}:${m[2]}`);
    assert.deepEqual(found, expected, `${rel} must list exactly the tools/dev-accounts.json contractors in order`);
  }
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  process.exit(1);
}
process.exit(0);
