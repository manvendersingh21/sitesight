import { defineConfig } from '@playwright/test';

const externalBaseUrl = (process.env.E2E_BASE_URL || '').trim();
const localPreviewPort = 4185;
const resolvedBaseUrl = externalBaseUrl || `http://127.0.0.1:${localPreviewPort}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: {
    timeout: 12_000,
  },
  reporter: [['list']],
  use: {
    baseURL: resolvedBaseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    headless: true,
    launchOptions: {
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    },
  },
  webServer: externalBaseUrl
    ? undefined
    : {
        command: `npm run preview -- --host 127.0.0.1 --port ${localPreviewPort} --strictPort`,
        url: `http://127.0.0.1:${localPreviewPort}/`,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
