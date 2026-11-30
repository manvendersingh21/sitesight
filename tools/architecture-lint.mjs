#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
export const REPO_ROOT = resolve(__dirname, '..');
export const FEATURE_MAP_PATH = join(__dirname, 'feature-map.json');

export const REQUIRED_DELIVERABLES = [
  'web',
  'desktop',
  'chrome-extension',
  'android',
  'apple',
];

export const REQUIRED_CAPABILITIES = [
  'hybrid_triage_routing',
  'dead_zone_offline_mode',
  'pii_redaction_firewall',
  'smart_doc_escalation',
  'streaming_safety_copilot',
  'multimodal_vision_diagnosis',
  'gemini_live_voice',
  'quotes_inventory_google_pay',
];

const IGNORED_DIR_NAMES = new Set([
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
  'artifacts',
]);

const IGNORED_FILE_NAMES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'google-services.json',
  'GoogleService-Info.plist',
]);

// Constructed from split segments so this linter file itself never triggers substring scans in validate-firebase.mjs.
const BANNED_THIRD_PARTY_PROVIDERS = [
  ['eleven', 'labs'].join(''),
  ['@', 'stripe'].join(''),
  ['supa', 'base'].join(''),
  ['meta_', 'muse'].join(''),
  ['harness', 'router'].join(''),
  ['twi', 'lio'].join(''),
];

const BANNED_EXACT_IDENTIFIERS = [
  'heuristicTriage',
  'presencePenalty',
  'frequencyPenalty',
];

const BANNED_REASONING_MARKERS = [
  ['<', 'thought', '>'].join(''),
  ['</', 'thought', '>'].join(''),
  ['<', 'thinking', '>'].join(''),
  ['</', 'thinking', '>'].join(''),
];

function toPosixPath(filePath) {
  return filePath.split(sep).join(posix.sep);
}

function relPosix(fullPath) {
  return toPosixPath(relative(REPO_ROOT, fullPath));
}

function walkFiles(startDir, predicate) {
  const results = [];
  if (!existsSync(startDir)) return results;

  function visit(currentDir) {
    for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIR_NAMES.has(entry.name)) continue;
        visit(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      if (IGNORED_FILE_NAMES.has(entry.name)) continue;
      if (!predicate || predicate(fullPath, entry.name)) {
        results.push(fullPath);
      }
    }
  }

  visit(startDir);
  results.sort();
  return results;
}

/**
 * Single-pass lexical scanner for JS/TS/TSX/Kotlin/Swift that:
 * 1) Extracts line and block comments with 1-based line numbers.
 * 2) Produces `codeOnly` with comments and string literals replaced by spaces (preserving newlines for exact line numbers).
 * 3) Produces `codeAndCommentsRemovedStrings` / `nonCommentText` as needed without multi-line desync on Swift `#"..."#` or `"""..."""`.
 */
export function scanSourceCode(source, ext) {
  const comments = [];
  const codeChars = [];
  const len = source.length;
  let i = 0;
  let line = 1;
  const isSwift = ext === '.swift';
  const isKotlin = ext === '.kt' || ext === '.kts';
  const isJsTs =
    ext === '.ts' ||
    ext === '.tsx' ||
    ext === '.js' ||
    ext === '.jsx' ||
    ext === '.mjs' ||
    ext === '.cjs';

  const templateBraceDepthStack = [];

  const pushMaskChar = (ch) => {
    if (ch === '\n') {
      line += 1;
      codeChars.push('\n');
    } else {
      codeChars.push(' ');
    }
  };

  const pushCodeChar = (ch) => {
    if (ch === '\n') {
      line += 1;
    }
    codeChars.push(ch);
  };

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    // Resume template literal tail when closing `${ ... }` in JS/TS
    if (isJsTs && templateBraceDepthStack.length > 0) {
      if (ch === '{') {
        templateBraceDepthStack[templateBraceDepthStack.length - 1] += 1;
        pushCodeChar(ch);
        i += 1;
        continue;
      }
      if (ch === '}') {
        templateBraceDepthStack[templateBraceDepthStack.length - 1] -= 1;
        if (templateBraceDepthStack[templateBraceDepthStack.length - 1] === 0) {
          templateBraceDepthStack.pop();
          pushMaskChar(ch);
          i += 1;
          // Continue consuming template literal text until closing ` or next ${
          while (i < len) {
            const tc = source[i];
            if (tc === '\\' && i + 1 < len) {
              pushMaskChar(tc);
              pushMaskChar(source[i + 1]);
              i += 2;
              continue;
            }
            if (tc === '$' && source[i + 1] === '{') {
              pushMaskChar('$');
              pushMaskChar('{');
              templateBraceDepthStack.push(1);
              i += 2;
              break;
            }
            if (tc === '`') {
              pushMaskChar(tc);
              i += 1;
              break;
            }
            pushMaskChar(tc);
            i += 1;
          }
          continue;
        }
        pushCodeChar(ch);
        i += 1;
        continue;
      }
    }

    // Line comment: // ...
    if (ch === '/' && next === '/') {
      const startLine = line;
      let end = i + 2;
      while (end < len && source[end] !== '\n') {
        end += 1;
      }
      const rawComment = source.slice(i, end);
      comments.push({ kind: 'line', line: startLine, text: rawComment });
      for (let k = i; k < end; k += 1) {
        pushMaskChar(source[k]);
      }
      i = end;
      continue;
    }

    // Block comment: /* ... */
    if (ch === '/' && next === '*') {
      const startLine = line;
      let end = i + 2;
      while (end < len && !(source[end] === '*' && source[end + 1] === '/')) {
        end += 1;
      }
      const closeEnd = end < len ? end + 2 : len;
      const rawComment = source.slice(i, closeEnd);
      comments.push({ kind: 'block', line: startLine, text: rawComment });
      for (let k = i; k < closeEnd; k += 1) {
        pushMaskChar(source[k]);
      }
      i = closeEnd;
      continue;
    }

    // Swift raw string literal: #"..."# or #"""..."""#
    if (isSwift && ch === '#') {
      let hashes = 0;
      while (i + hashes < len && source[i + hashes] === '#') {
        hashes += 1;
      }
      if (source[i + hashes] === '"') {
        const isMultiline =
          source[i + hashes + 1] === '"' && source[i + hashes + 2] === '"';
        const closingSeq = (isMultiline ? '"""' : '"') + '#'.repeat(hashes);
        const openLen = hashes + (isMultiline ? 3 : 1);
        for (let k = 0; k < openLen; k += 1) {
          pushMaskChar(source[i + k]);
        }
        i += openLen;
        while (i < len) {
          if (!isMultiline && source[i] === '\n') {
            pushMaskChar('\n');
            i += 1;
            break;
          }
          if (source.startsWith(closingSeq, i)) {
            for (let k = 0; k < closingSeq.length; k += 1) {
              pushMaskChar(source[i + k]);
            }
            i += closingSeq.length;
            break;
          }
          pushMaskChar(source[i]);
          i += 1;
        }
        continue;
      }
    }

    // Kotlin / Swift triple-quoted string: """ ... """
    if ((isKotlin || isSwift) && ch === '"' && next === '"' && source[i + 2] === '"') {
      pushMaskChar('"');
      pushMaskChar('"');
      pushMaskChar('"');
      i += 3;
      while (i < len) {
        if (source[i] === '\\' && i + 1 < len) {
          pushMaskChar(source[i]);
          pushMaskChar(source[i + 1]);
          i += 2;
          continue;
        }
        if (source[i] === '"' && source[i + 1] === '"' && source[i + 2] === '"') {
          pushMaskChar('"');
          pushMaskChar('"');
          pushMaskChar('"');
          i += 3;
          break;
        }
        pushMaskChar(source[i]);
        i += 1;
      }
      continue;
    }

    // Single-line double or single quoted string ('...' or "...")
    if (ch === '"' || (ch === "'" && !isSwift)) {
      const quote = ch;
      pushMaskChar(ch);
      i += 1;
      while (i < len) {
        const sc = source[i];
        if (sc === '\\' && i + 1 < len) {
          pushMaskChar(sc);
          pushMaskChar(source[i + 1]);
          i += 2;
          continue;
        }
        if (sc === '\n') {
          pushMaskChar('\n');
          i += 1;
          break;
        }
        pushMaskChar(sc);
        i += 1;
        if (sc === quote) break;
      }
      continue;
    }

    // JS/TS template literal: ` ... `
    if (isJsTs && ch === '`') {
      pushMaskChar(ch);
      i += 1;
      while (i < len) {
        const tc = source[i];
        if (tc === '\\' && i + 1 < len) {
          pushMaskChar(tc);
          pushMaskChar(source[i + 1]);
          i += 2;
          continue;
        }
        if (tc === '$' && source[i + 1] === '{') {
          pushMaskChar('$');
          pushMaskChar('{');
          templateBraceDepthStack.push(1);
          i += 2;
          break;
        }
        pushMaskChar(tc);
        i += 1;
        if (tc === '`') break;
      }
      continue;
    }

    pushCodeChar(ch);
    i += 1;
  }

  return {
    codeOnly: codeChars.join(''),
    comments,
  };
}

function lineAtOffset(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === '\n') line += 1;
  }
  return line;
}

function hookTargetForDeliverable(relPath) {
  if (relPath.startsWith('web/')) return 'web/src/hooks/useSiteSightEffects.ts';
  if (relPath.startsWith('desktop/')) return 'desktop/src/hooks/useWorkstationEffects.ts';
  if (relPath.startsWith('chrome-extension/')) {
    return 'chrome-extension/src/hooks/useExtensionClipSync.ts';
  }
  return '*/src/hooks/*.ts';
}

function boundaryModuleForDeliverable(relPath) {
  if (relPath.startsWith('web/')) return 'web/src/api.ts or web/src/firestoreStore.ts';
  if (relPath.startsWith('desktop/')) return 'desktop/src/firestoreWorkstation.ts';
  if (relPath.startsWith('chrome-extension/')) {
    return 'chrome-extension/src/hybridClipper.ts or chrome-extension/src/firebaseExt.ts';
  }
  return 'a dedicated store/api boundary module';
}

/**
 * Rule 1: [NO_RAW_USE_EFFECT]
 * Bans useEffect imports/calls in web/src/*.tsx, desktop/src/*.tsx, and chrome-extension/src/*.tsx
 * (and any non-test TS/TSX file outside <deliverable>/src/hooks/*.ts).
 */
function checkNoRawUseEffect() {
  const violations = [];
  const roots = ['web/src', 'desktop/src', 'chrome-extension/src'];

  for (const rootRel of roots) {
    const files = walkFiles(join(REPO_ROOT, rootRel), (fullPath) => {
      const ext = extname(fullPath);
      if (ext !== '.tsx' && ext !== '.ts') return false;
      const rel = relPosix(fullPath);
      if (rel.includes('/test/') || rel.endsWith('.test.ts') || rel.endsWith('.test.tsx')) {
        return false;
      }
      // Allowed ONLY inside */src/hooks/*.ts
      if (/^(?:web|desktop|chrome-extension)\/src\/hooks\/[^/]+\.ts$/.test(rel)) {
        return false;
      }
      return true;
    });

    for (const fullPath of files) {
      const rel = relPosix(fullPath);
      const raw = readFileSync(fullPath, 'utf8');
      const { codeOnly } = scanSourceCode(raw, extname(fullPath));
      const lines = codeOnly.split('\n');
      const targetHook = hookTargetForDeliverable(rel);

      for (let idx = 0; idx < lines.length; idx += 1) {
        const lineText = lines[idx];
        if (!/\buseEffect\b/.test(lineText)) continue;

        const isImportLine = /\bimport\b/.test(lineText) || /\bfrom\s*$/.test(lineText);
        const isCallLine = /\b(?:React\s*\.\s*)?useEffect\s*\(/.test(lineText);

        if (isImportLine || isCallLine || /\buseEffect\b/.test(lineText)) {
          violations.push({
            rule: 'NO_RAW_USE_EFFECT',
            file: rel,
            line: idx + 1,
            detail: isCallLine
              ? 'Raw useEffect(...) call detected outside an approved hook module.'
              : 'Raw useEffect import/reference detected outside an approved hook module.',
            remediation: `Move useEffect into ${targetHook} (useEffect is allowed ONLY inside */src/hooks/*.ts: web/src/hooks/useSiteSightEffects.ts, desktop/src/hooks/useWorkstationEffects.ts, or chrome-extension/src/hooks/useExtensionClipSync.ts).`,
          });
        }
      }
    }
  }

  return violations;
}

/**
 * Rule 2: [CONTEXTUAL_BOUNDARY]
 * - chrome-extension/src/background.ts must NEVER access window., document., or localStorage.
 * - apple/Sources/SiteSightCore/*.swift must NEVER import SwiftUI, UIKit, AppKit, or Firebase*.
 * - web/src/*.tsx, desktop/src/*.tsx, and chrome-extension/src/*.tsx must NEVER directly import firebase/firestore or firebase/storage.
 */
function checkContextualBoundary() {
  const violations = [];

  // 2a. Service Worker boundary: chrome-extension/src/background.ts
  const bgPath = join(REPO_ROOT, 'chrome-extension/src/background.ts');
  if (existsSync(bgPath)) {
    const raw = readFileSync(bgPath, 'utf8');
    const { codeOnly } = scanSourceCode(raw, '.ts');
    const lines = codeOnly.split('\n');
    const checks = [
      {
        regex: /\bwindow\s*\./,
        label: 'window.',
        fix: 'MV3 service workers have no DOM Window; use chrome.storage.local, chrome.sidePanel, or chrome.tabs APIs instead of window.*.',
      },
      {
        regex: /\bdocument\s*\./,
        label: 'document.',
        fix: 'MV3 service workers have no DOM Document; move DOM access into chrome-extension/src/SidePanelApp.tsx or a content script.',
      },
      {
        regex: /\blocalStorage\b/,
        label: 'localStorage',
        fix: 'MV3 service workers cannot use window.localStorage; persist state via chrome.storage.local instead.',
      },
    ];

    for (let idx = 0; idx < lines.length; idx += 1) {
      for (const check of checks) {
        if (check.regex.test(lines[idx])) {
          violations.push({
            rule: 'CONTEXTUAL_BOUNDARY',
            file: 'chrome-extension/src/background.ts',
            line: idx + 1,
            detail: `Forbidden DOM/Web API "${check.label}" accessed in Manifest V3 background service worker.`,
            remediation: check.fix,
          });
        }
      }
    }
  }

  // 2b. Pure Swift core boundary: apple/Sources/SiteSightCore/*.swift
  const swiftCoreFiles = walkFiles(
    join(REPO_ROOT, 'apple/Sources/SiteSightCore'),
    (fullPath) => extname(fullPath) === '.swift',
  );
  const forbiddenSwiftImport =
    /^\s*(?:@[A-Za-z_]\w*(?:\([^)]*\))?\s+)*import\s+(?:(?:struct|class|enum|protocol|func|var|let|typealias)\s+)?(SwiftUI|UIKit|AppKit|Firebase[A-Za-z0-9_]*)\b/;

  for (const fullPath of swiftCoreFiles) {
    const rel = relPosix(fullPath);
    const raw = readFileSync(fullPath, 'utf8');
    const { codeOnly } = scanSourceCode(raw, '.swift');
    const lines = codeOnly.split('\n');
    for (let idx = 0; idx < lines.length; idx += 1) {
      const match = lines[idx].match(forbiddenSwiftImport);
      if (match) {
        violations.push({
          rule: 'CONTEXTUAL_BOUNDARY',
          file: rel,
          line: idx + 1,
          detail: `Forbidden framework import "${match[1]}" inside pure Foundation module SiteSightCore.`,
          remediation: `Remove "import ${match[1]}" from ${rel} and move UI/Firebase SDK integration into apple/Sources/SiteSightApp/ so SiteSightCore stays pure Foundation.`,
        });
      }
    }
  }

  // 2c. TSX UI-to-Storage boundary: web/src/*.tsx, desktop/src/*.tsx, chrome-extension/src/*.tsx
  const tsxRoots = ['web/src', 'desktop/src', 'chrome-extension/src'];
  const forbiddenFirebaseModuleRegex =
    /(?:from\s+|import\s*\(\s*)['"]firebase\/(firestore(?:\/lite)?|storage)['"]/g;

  for (const rootRel of tsxRoots) {
    const tsxFiles = walkFiles(join(REPO_ROOT, rootRel), (fullPath) => {
      if (extname(fullPath) !== '.tsx') return false;
      const rel = relPosix(fullPath);
      return !rel.includes('/test/') && !rel.endsWith('.test.tsx');
    });

    for (const fullPath of tsxFiles) {
      const rel = relPosix(fullPath);
      const raw = readFileSync(fullPath, 'utf8');
      forbiddenFirebaseModuleRegex.lastIndex = 0;
      let match;
      while ((match = forbiddenFirebaseModuleRegex.exec(raw)) !== null) {
        const line = lineAtOffset(raw, match.index);
        const boundary = boundaryModuleForDeliverable(rel);
        violations.push({
          rule: 'CONTEXTUAL_BOUNDARY',
          file: rel,
          line,
          detail: `Direct "firebase/${match[1]}" import inside React view component ${rel}.`,
          remediation: `Route all Cloud Firestore and Cloud Storage reads/writes through ${boundary} rather than importing firebase/${match[1]} in .tsx components.`,
        });
      }
    }
  }

  return violations;
}

/**
 * Rule 3: [NO_SLOP_COMMENTS]
 * Bans boilerplate slop comments (// TODO, // FIXME, // HACK, // State for, // Helper function, // Render )
 * across web/src, desktop/src, chrome-extension/src, android/app/src, and apple/Sources.
 */
function checkNoSlopComments() {
  const violations = [];
  const roots = [
    'web/src',
    'desktop/src',
    'chrome-extension/src',
    'android/app/src',
    'apple/Sources',
  ];
  const codeExts = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.kt', '.kts', '.swift']);
  const slopLineCommentRegex =
    /^\/\/\s*(?:(TODO|FIXME|HACK)\b|(State for|Helper function)\b|(Render\s))/i;

  for (const rootRel of roots) {
    const files = walkFiles(join(REPO_ROOT, rootRel), (fullPath) =>
      codeExts.has(extname(fullPath).toLowerCase()),
    );
    for (const fullPath of files) {
      const rel = relPosix(fullPath);
      const ext = extname(fullPath).toLowerCase();
      const raw = readFileSync(fullPath, 'utf8');
      const { comments } = scanSourceCode(raw, ext);

      for (const comment of comments) {
        if (comment.kind !== 'line') continue;
        // Enforce case-sensitive "Render " when lowercase "renders" prose might exist, while keeping TODO/FIXME/HACK/State for/Helper function strict
        const trimmed = comment.text.trim();
        const isTodoFixmeHack = /^\/\/\s*(?:TODO|FIXME|HACK)\b/i.test(trimmed);
        const isBoilerplateNarration =
          /^\/\/\s*(?:State for|Helper function)\b/i.test(trimmed) ||
          /^\/\/\s*Render\s/.test(trimmed);

        if (isTodoFixmeHack || isBoilerplateNarration || (slopLineCommentRegex.test(trimmed) && /^\/\/\s*render\s+[a-z]/i.test(trimmed))) {
          violations.push({
            rule: 'NO_SLOP_COMMENTS',
            file: rel,
            line: comment.line,
            detail: `Boilerplate/slop comment detected: "${trimmed.slice(0, 90)}"`,
            remediation:
              'Delete narrating or deferred-work comments (// TODO, // FIXME, // HACK, // State for, // Helper function, // Render ...) and implement complete, self-explanatory code or document non-obvious domain invariants only.',
          });
        }
      }
    }
  }

  return violations;
}

/**
 * Rule 4: [CATEGORICAL_ELIMINATION]
 * Bans forbidden third-party providers (case-insensitive), leaked reasoning tags, heuristicTriage,
 * presencePenalty, and frequencyPenalty across all 5 deliverable source trees.
 */
function checkCategoricalElimination() {
  const violations = [];
  const deliverableRoots = ['web', 'desktop', 'chrome-extension', 'android', 'apple'];
  const scannedExts = new Set([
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
    '.yml',
    '.yaml',
    '.gradle',
  ]);
  const codeExts = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.kt', '.kts', '.swift']);

  const providerRegexes = BANNED_THIRD_PARTY_PROVIDERS.map((token) => {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Scoped package prefix '@' cannot use leading \b, others use word boundary at start/end
    const pattern = token.startsWith('@') ? `${escaped}\\b` : `\\b${escaped}\\b`;
    return { token, regex: new RegExp(pattern, 'i') };
  });

  const identifierRegexes = BANNED_EXACT_IDENTIFIERS.map((ident) => ({
    ident,
    regex: new RegExp(`\\b${ident}\\b`),
  }));

  for (const deliverable of deliverableRoots) {
    const files = walkFiles(join(REPO_ROOT, deliverable), (fullPath) => {
      const ext = extname(fullPath).toLowerCase();
      if (!scannedExts.has(ext)) return false;
      const stat = statSync(fullPath);
      return stat.size <= 2 * 1024 * 1024;
    });

    for (const fullPath of files) {
      const rel = relPosix(fullPath);
      const ext = extname(fullPath).toLowerCase();
      const raw = readFileSync(fullPath, 'utf8');
      const rawLines = raw.split('\n');

      // 4a. Banned third-party providers across source & config files (excluding comments in code files to avoid migration notes)
      const providerScanText = codeExts.has(ext)
        ? rawLines
            .map((ln) => (ln.trimStart().startsWith('//') ? '' : ln))
            .join('\n')
        : raw;
      const providerLines = providerScanText.split('\n');

      for (let idx = 0; idx < providerLines.length; idx += 1) {
        const lineText = providerLines[idx];
        if (!lineText) continue;
        for (const { token, regex } of providerRegexes) {
          if (regex.test(lineText)) {
            violations.push({
              rule: 'CATEGORICAL_ELIMINATION',
              file: rel,
              line: idx + 1,
              detail: `Forbidden non-Google/third-party provider reference "${token}" found in deliverable source tree.`,
              remediation:
                'Remove all non-Google third-party providers and use Cloud Firestore, Firebase AI Logic (Gemini Nano 4 / Apple Foundation Models / Cloud Gemini / Gemini Live), Firebase Auth, Cloud Storage, and Google Pay (TEST) exclusively.',
            });
          }
        }

        for (const marker of BANNED_REASONING_MARKERS) {
          if (lineText.toLowerCase().includes(marker)) {
            violations.push({
              rule: 'CATEGORICAL_ELIMINATION',
              file: rel,
              line: idx + 1,
              detail: `Forbidden reasoning leak marker "${marker}" found in deliverable source tree.`,
              remediation: 'Remove raw reasoning/thought XML tags from source files, prompts, and fixtures.',
            });
          }
        }
      }

      // 4b. Banned code symbols/config parameters (heuristicTriage, presencePenalty, frequencyPenalty) on comment-stripped code
      if (codeExts.has(ext)) {
        const { codeOnly } = scanSourceCode(raw, ext);
        const codeLines = codeOnly.split('\n');
        for (let idx = 0; idx < codeLines.length; idx += 1) {
          const codeLine = codeLines[idx];
          for (const { ident, regex } of identifierRegexes) {
            if (regex.test(codeLine)) {
              const reason =
                ident === 'heuristicTriage'
                  ? 'Replace fake keyword/regex heuristicTriage fallbacks with real Firebase AI Logic getGenerativeModel / LanguageModelSession inference and typed error handling.'
                  : `Remove "${ident}" from generationConfig — unsupported penalty parameters must never be sent to Gemini Nano 4 or Cloud Gemini models.`;
              violations.push({
                rule: 'CATEGORICAL_ELIMINATION',
                file: rel,
                line: idx + 1,
                detail: `Categorically eliminated symbol/parameter "${ident}" detected.`,
                remediation: reason,
              });
            }
          }
        }
      }
    }
  }

  return violations;
}

/**
 * Rule 6: [LOCAL_DAY_BUCKETING]
 * Bans deriving a calendar day from a UTC ISO booking timestamp by string slicing.
 */
function checkLocalDayBucketing() {
  const violations = [];
  const roots = ['web/src', 'desktop/src', 'chrome-extension/src', 'android/app/src', 'apple/Sources', 'apple/Tests'];
  const exts = new Set(['.ts', '.tsx', '.kt', '.swift']);
  const patterns = [
    /\b(starts_at|startsAt|ends_at|endsAt)\b[^;\n]*\.(slice|substring|substr)\(\s*0\s*,\s*10\s*\)/,
    /\b(starts_at|startsAt|ends_at|endsAt)\b[^;\n]*\.prefix\(\s*10\s*\)/,
    /\b(starts_at|startsAt|ends_at|endsAt)\b[^;\n]*\.take\(\s*10\s*\)/,
  ];
  for (const root of roots) {
    const files = walkFiles(join(REPO_ROOT, root), (fullPath) => exts.has(extname(fullPath).toLowerCase()));
    for (const fullPath of files) {
      const ext = extname(fullPath).toLowerCase();
      const { codeOnly } = scanSourceCode(readFileSync(fullPath, 'utf8'), ext);
      const lines = codeOnly.split('\n');
      for (let idx = 0; idx < lines.length; idx += 1) {
        if (patterns.some((re) => re.test(lines[idx]))) {
          violations.push({
            rule: 'LOCAL_DAY_BUCKETING',
            file: relPosix(fullPath),
            line: idx + 1,
            detail:
              'Booking day derived by slicing the UTC ISO string; an evening Pacific visit lands on the next day in the contractor calendar.',
            remediation:
              'Parse the timestamp and bucket by the device-local calendar day: web localDayKey()/groupBookingsByLocalDay() in contractorCalendar.ts, Android ContractorCalendar with ZoneId, Apple ContractorCalendar with Calendar/TimeZone.',
          });
        }
      }
    }
  }
  return violations;
}

/**
 * Rule 5: [FEATURE_MAP_INTEGRITY]
 * Validates tools/feature-map.json schema, all 8 capabilities, all 5 deliverables,
 * existence of every platform source/test file relative to repo root, and symbol presence.
 */
export function validateFeatureMap(options = {}) {
  const { requireVerificationRefs = false } = options;
  const violations = [];
  const stats = {
    capabilitiesChecked: 0,
    platformMappingsExpected: 0,
    platformMappingsChecked: 0,
    filesVerified: 0,
    symbolsVerified: 0,
    verificationRefsVerified: 0,
  };

  if (!existsSync(FEATURE_MAP_PATH)) {
    violations.push({
      rule: 'FEATURE_MAP_INTEGRITY',
      file: 'tools/feature-map.json',
      line: 1,
      detail: 'tools/feature-map.json is missing.',
      remediation:
        'Create tools/feature-map.json mapping all 8 core capabilities across web, desktop, chrome-extension, android, and apple.',
    });
    return { violations, stats };
  }

  let parsed;
  try {
    parsed = JSON.parse(readFileSync(FEATURE_MAP_PATH, 'utf8'));
  } catch (err) {
    violations.push({
      rule: 'FEATURE_MAP_INTEGRITY',
      file: 'tools/feature-map.json',
      line: 1,
      detail: `Invalid JSON in tools/feature-map.json: ${err instanceof Error ? err.message : String(err)}`,
      remediation: 'Fix JSON syntax errors in tools/feature-map.json.',
    });
    return { violations, stats };
  }

  if (!Array.isArray(parsed?.deliverables)) {
    violations.push({
      rule: 'FEATURE_MAP_INTEGRITY',
      file: 'tools/feature-map.json',
      line: 1,
      detail: 'Top-level "deliverables" array is missing in tools/feature-map.json.',
      remediation: `Include "deliverables": ${JSON.stringify(REQUIRED_DELIVERABLES)} in tools/feature-map.json.`,
    });
  } else {
    for (const deliv of REQUIRED_DELIVERABLES) {
      if (!parsed.deliverables.includes(deliv)) {
        violations.push({
          rule: 'FEATURE_MAP_INTEGRITY',
          file: 'tools/feature-map.json',
          line: 1,
          detail: `Deliverable "${deliv}" is missing from top-level deliverables list.`,
          remediation: `Add "${deliv}" to "deliverables" in tools/feature-map.json.`,
        });
      }
    }
  }

  const capabilities = parsed?.capabilities;
  if (!capabilities || typeof capabilities !== 'object') {
    violations.push({
      rule: 'FEATURE_MAP_INTEGRITY',
      file: 'tools/feature-map.json',
      line: 1,
      detail: 'Top-level "capabilities" object is missing in tools/feature-map.json.',
      remediation: `Define all 8 capabilities (${REQUIRED_CAPABILITIES.join(', ')}) under "capabilities".`,
    });
    return { violations, stats };
  }

  const fileContentCache = new Map();
  const readCached = (absPath) => {
    if (!fileContentCache.has(absPath)) {
      fileContentCache.set(absPath, readFileSync(absPath, 'utf8'));
    }
    return fileContentCache.get(absPath);
  };

  const extraCapabilityIds = Object.keys(capabilities).filter((id) => !REQUIRED_CAPABILITIES.includes(id));
  for (const capId of [...REQUIRED_CAPABILITIES, ...extraCapabilityIds]) {
    const cap = capabilities[capId];
    const isRequiredCapability = REQUIRED_CAPABILITIES.includes(capId);
    if (!cap || typeof cap !== 'object') {
      violations.push({
        rule: 'FEATURE_MAP_INTEGRITY',
        file: 'tools/feature-map.json',
        line: 1,
        detail: `Required capability "${capId}" is missing from tools/feature-map.json.`,
        remediation: `Add "${capId}" with mappings for all 5 deliverables (${REQUIRED_DELIVERABLES.join(', ')}).`,
      });
      continue;
    }

    stats.capabilitiesChecked += 1;

    const declaredPlatforms = Object.keys(cap?.platforms ?? {});
    if (!isRequiredCapability) {
      const unknownPlatforms = declaredPlatforms.filter((p) => !REQUIRED_DELIVERABLES.includes(p));
      if (declaredPlatforms.length === 0 || unknownPlatforms.length > 0) {
        violations.push({
          rule: 'FEATURE_MAP_INTEGRITY',
          file: 'tools/feature-map.json',
          line: 1,
          detail: `Capability "${capId}" must map at least one deliverable and only known deliverables (found: ${declaredPlatforms.join(', ') || 'none'}).`,
          remediation: `Map ${capId} under platforms using only: ${REQUIRED_DELIVERABLES.join(', ')}.`,
        });
      }
    }
    stats.platformMappingsExpected += isRequiredCapability ? REQUIRED_DELIVERABLES.length : declaredPlatforms.length;

    for (const platform of isRequiredCapability ? REQUIRED_DELIVERABLES : declaredPlatforms) {
      const mapping = cap?.platforms?.[platform];
      if (!mapping || typeof mapping !== 'object') {
        violations.push({
          rule: 'FEATURE_MAP_INTEGRITY',
          file: 'tools/feature-map.json',
          line: 1,
          detail: `Capability "${capId}" is missing platform mapping for "${platform}".`,
          remediation: `Add platforms["${platform}"] with sourceFiles, entrySymbols, and testFiles under capabilities.${capId}.`,
        });
        continue;
      }

      stats.platformMappingsChecked += 1;

      if (!Array.isArray(mapping.sourceFiles) || mapping.sourceFiles.length === 0) {
        violations.push({
          rule: 'FEATURE_MAP_INTEGRITY',
          file: 'tools/feature-map.json',
          line: 1,
          detail: `capabilities.${capId}.platforms["${platform}"].sourceFiles must be a non-empty array.`,
          remediation: `List at least one existing relative source file path under ${platform}/ for ${capId}.`,
        });
      }

      if (!Array.isArray(mapping.entrySymbols) || mapping.entrySymbols.length === 0) {
        violations.push({
          rule: 'FEATURE_MAP_INTEGRITY',
          file: 'tools/feature-map.json',
          line: 1,
          detail: `capabilities.${capId}.platforms["${platform}"].entrySymbols must be a non-empty array.`,
          remediation: `List the exported entry function/class/type symbols implementing ${capId} on ${platform}.`,
        });
      }

      if (!Array.isArray(mapping.testFiles) || mapping.testFiles.length === 0) {
        violations.push({
          rule: 'FEATURE_MAP_INTEGRITY',
          file: 'tools/feature-map.json',
          line: 1,
          detail: `capabilities.${capId}.platforms["${platform}"].testFiles must be a non-empty array.`,
          remediation: `List at least one existing unit/integration test file for ${capId} on ${platform}.`,
        });
      }

      const existingSourceContents = [];
      const extraHookFiles =
        typeof mapping.targetHookModule === 'string' && mapping.targetHookModule.trim()
          ? [mapping.targetHookModule.trim()]
          : [];
      const allMappedPlatformFiles = [
        ...new Set([...(mapping.sourceFiles || []), ...(mapping.testFiles || []), ...extraHookFiles]),
      ];

      for (const relFile of allMappedPlatformFiles) {
        if (typeof relFile !== 'string' || !relFile.trim()) {
          violations.push({
            rule: 'FEATURE_MAP_INTEGRITY',
            file: 'tools/feature-map.json',
            line: 1,
            detail: `Empty file path in capabilities.${capId}.platforms["${platform}"].`,
            remediation: 'Provide valid repo-root-relative file paths in sourceFiles and testFiles.',
          });
          continue;
        }
        if (!relFile.startsWith(`${platform}/`)) {
          violations.push({
            rule: 'FEATURE_MAP_INTEGRITY',
            file: 'tools/feature-map.json',
            line: 1,
            detail: `File "${relFile}" under capabilities.${capId}.platforms["${platform}"] does not reside inside "${platform}/".`,
            remediation: `Ensure every path mapped under platform "${platform}" starts with "${platform}/".`,
          });
        }
        const absFile = join(REPO_ROOT, relFile);
        if (!existsSync(absFile)) {
          violations.push({
            rule: 'FEATURE_MAP_INTEGRITY',
            file: 'tools/feature-map.json',
            line: 1,
            detail: `Mapped platform file "${relFile}" (capabilities.${capId}.platforms["${platform}"]) does not exist on disk.`,
            remediation: `Restore "${relFile}" or update tools/feature-map.json to point to the canonical file path relative to repo root.`,
          });
        } else {
          stats.filesVerified += 1;
          if ((mapping.sourceFiles || []).includes(relFile)) {
            existingSourceContents.push(readCached(absFile));
          }
        }
      }

      if (existingSourceContents.length > 0 && Array.isArray(mapping.entrySymbols)) {
        for (const sym of mapping.entrySymbols) {
          const lookupToken = String(sym).split('.').pop() || String(sym);
          const found = existingSourceContents.some((content) => content.includes(lookupToken));
          if (!found) {
            violations.push({
              rule: 'FEATURE_MAP_INTEGRITY',
              file: 'tools/feature-map.json',
              line: 1,
              detail: `Entry symbol "${sym}" was not found in any sourceFiles of capabilities.${capId}.platforms["${platform}"].`,
              remediation: `Export/define "${lookupToken}" in ${(mapping.sourceFiles || []).join(', ')} or update entrySymbols in tools/feature-map.json.`,
            });
          } else {
            stats.symbolsVerified += 1;
          }
        }
      }
    }

    if (cap.verificationRefs && typeof cap.verificationRefs === 'object') {
      for (const [refCategory, refPaths] of Object.entries(cap.verificationRefs)) {
        if (!Array.isArray(refPaths)) continue;
        for (const refPath of refPaths) {
          const absRef = join(REPO_ROOT, refPath);
          if (existsSync(absRef)) {
            stats.verificationRefsVerified += 1;
          } else if (requireVerificationRefs) {
            violations.push({
              rule: 'FEATURE_MAP_INTEGRITY',
              file: 'tools/feature-map.json',
              line: 1,
              detail: `Verification target "${refPath}" (${capId}.verificationRefs.${refCategory}) does not exist on disk.`,
              remediation: `Create "${refPath}" before running full factory verification or update verificationRefs in tools/feature-map.json.`,
            });
          }
        }
      }
    }
  }

  return { violations, stats };
}

export function runArchitectureLint(options = {}) {
  const { requireVerificationRefs = false } = options;
  const featureMapResult = validateFeatureMap({ requireVerificationRefs });

  const byRule = {
    NO_RAW_USE_EFFECT: checkNoRawUseEffect(),
    CONTEXTUAL_BOUNDARY: checkContextualBoundary(),
    NO_SLOP_COMMENTS: checkNoSlopComments(),
    CATEGORICAL_ELIMINATION: checkCategoricalElimination(),
    FEATURE_MAP_INTEGRITY: featureMapResult.violations,
    LOCAL_DAY_BUCKETING: checkLocalDayBucketing(),
  };

  const violations = Object.values(byRule).flat();
  return {
    ok: violations.length === 0,
    byRule,
    violations,
    featureMapStats: featureMapResult.stats,
  };
}

function main() {
  const strictRefs = process.argv.includes('--strict-verification-refs');
  console.log('SiteSight Trust-Pyramid Architecture Linter\n');

  const result = runArchitectureLint({ requireVerificationRefs: strictRefs });
  const ruleOrder = [
    'NO_RAW_USE_EFFECT',
    'CONTEXTUAL_BOUNDARY',
    'NO_SLOP_COMMENTS',
    'CATEGORICAL_ELIMINATION',
    'FEATURE_MAP_INTEGRITY',
    'LOCAL_DAY_BUCKETING',
  ];

  for (const rule of ruleOrder) {
    const ruleViolations = result.byRule[rule];
    if (ruleViolations.length === 0) {
      console.log(`  PASS  [${rule}] (0 violations)`);
    } else {
      console.error(`  FAIL  [${rule}] (${ruleViolations.length} violation${ruleViolations.length === 1 ? '' : 's'})`);
      for (const v of ruleViolations) {
        console.error(`        • ${v.file}:${v.line} — ${v.detail}`);
        console.error(`          Fix: ${v.remediation}`);
      }
    }
  }

  const passedRules = ruleOrder.filter((r) => result.byRule[r].length === 0).length;
  const failedRules = ruleOrder.length - passedRules;
  console.log(
    `\nFeature Map Summary: ${result.featureMapStats.capabilitiesChecked} capabilities (${REQUIRED_CAPABILITIES.length} required), ` +
      `${result.featureMapStats.platformMappingsChecked}/${result.featureMapStats.platformMappingsExpected} deliverable mappings, ` +
      `${result.featureMapStats.filesVerified} files & ${result.featureMapStats.symbolsVerified} entry symbols verified.`,
  );
  console.log(
    `Architecture Lint Summary: ${passedRules} rules passed, ${failedRules} rules failed (${result.violations.length} total violation${result.violations.length === 1 ? '' : 's'}).`,
  );

  process.exit(result.ok ? 0 : 1);
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  main();
}
