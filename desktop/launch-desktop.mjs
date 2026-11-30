#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.SITESIGHT_DESKTOP_PORT || 5180);
const HOST = '127.0.0.1';
const APP_URL = `http://${HOST}:${PORT}`;
const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const NO_OPEN = process.argv.includes('--no-open');

function checkServerReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(Boolean(res.statusCode && res.statusCode < 500));
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForVite(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await checkServerReady(url)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function findWindowsChrome() {
  const prefixes = [
    process.env.ProgramFiles,
    process.env['ProgramFiles(x86)'],
    process.env.LocalAppData,
  ].filter(Boolean);

  for (const prefix of prefixes) {
    const candidate = path.join(prefix, 'Google', 'Chrome', 'Application', 'chrome.exe');
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function launchFramelessChromeWindow(url) {
  const chromeArgs = [
    `--app=${url}`,
    '--window-size=1520,940',
    '--new-window',
  ];

  if (process.platform === 'darwin') {
    const macCandidates = [
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ];
    const binary = macCandidates.find((candidate) => existsSync(candidate));
    if (binary) {
      const child = spawn(binary, chromeArgs, { detached: true, stdio: 'ignore' });
      child.unref();
      return;
    }
    const openChild = spawn('open', ['-na', 'Google Chrome', '--args', ...chromeArgs], {
      detached: true,
      stdio: 'ignore',
    });
    openChild.unref();
    return;
  }

  if (process.platform === 'win32') {
    const winChrome = findWindowsChrome();
    if (winChrome) {
      const child = spawn(winChrome, chromeArgs, { detached: true, stdio: 'ignore' });
      child.unref();
      return;
    }
    const fallback = spawn('cmd', ['/c', 'start', '', 'chrome', ...chromeArgs], {
      detached: true,
      stdio: 'ignore',
    });
    fallback.unref();
    return;
  }

  const linuxBins = ['google-chrome-unstable', 'google-chrome-stable', 'google-chrome', 'chromium-browser', 'chromium'];
  const tryNext = (index) => {
    if (index >= linuxBins.length) {
      const fallback = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      fallback.on('error', () => {});
      fallback.unref();
      return;
    }
    const child = spawn(linuxBins[index], chromeArgs, { detached: true, stdio: 'ignore' });
    child.on('error', () => tryNext(index + 1));
    child.unref();
  };
  tryNext(0);
}

async function main() {
  const viteBin = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  const viteProcess = spawn(
    process.execPath,
    [viteBin, '--host', HOST, '--port', String(PORT), '--strictPort'],
    {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      env: process.env,
    },
  );

  const shutdown = (signal) => {
    if (!viteProcess.killed) {
      viteProcess.kill(signal);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  viteProcess.on('exit', (code) => {
    process.exit(code ?? 0);
  });

  const ready = await waitForVite(APP_URL);
  if (ready && !NO_OPEN) {
    console.log(`[SiteSight Desktop] Opening native Chrome workstation window at ${APP_URL}`);
    launchFramelessChromeWindow(APP_URL);
  } else if (!ready) {
    console.error(`[SiteSight Desktop] Timed out waiting for Vite at ${APP_URL}`);
  }
}

void main();
