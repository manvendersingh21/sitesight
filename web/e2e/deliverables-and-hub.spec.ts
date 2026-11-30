import { existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function startStaticDistServer(distDir: string, defaultFile = 'index.html'): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const rel = reqPath === '/' ? `/${defaultFile}` : reqPath;
      const safeRel = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
      let filePath = path.join(distDir, safeRel);
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, defaultFile);
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream' });
      res.end(readFileSync(filePath));
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Unable to resolve static dist server port'));
        return;
      }
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

test.describe('Multi-Deliverable Web, Workstation, Extension & Hub Verification', () => {
  test('verifies desktop website, Hybrid AI Lab drawer, /contractor login, and /downloads SF hub', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Hybrid AI Lab', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Hybrid AI Lab', exact: true }).click();
    await expect(page.getByRole('button', { name: /Sub-Basement Dead-Zone/i })).toBeVisible();
    await page.getByRole('button', { name: /Frosted Heat Pump TXV Nameplate/i }).click();
    await expect(
      page.getByAltText(/Synthetic equipment nameplate and thermal fault preview: Frosted Heat Pump TXV/i),
    ).toBeVisible();

    await page.goto('/contractor', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('form', { name: 'Developer login' })).toBeVisible();

    await page.goto('/downloads/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Test Logins' })).toBeVisible();
    await expect(page.getByText('marcus', { exact: true })).toBeVisible();
    const apkLink = page.getByRole('link', { name: /Download Android App \(APK\)/i });
    await expect(apkLink).toBeVisible();
    await expect(apkLink).toHaveAttribute('href', /^https:\/\/storage\.googleapis\.com\/sitesight-51fe4-downloads\/SiteSight-Hybrid\.apk$/);
    const ipaLink = page.getByRole('link', { name: /Download Native Swift iPhone App/i });
    await expect(ipaLink).toBeVisible();
    await expect(ipaLink).toHaveAttribute('href', /^https:\/\/storage\.googleapis\.com\/sitesight-51fe4-downloads\/SiteSight-Hybrid-iOS\.ipa$/);

    expect(pageErrors).toEqual([]);
  });

  test('verifies standalone Desktop Workstation (desktop/) and Chrome Extension Side Panel (chrome-extension/)', async ({
    browser,
  }) => {
    test.skip(Boolean(process.env.E2E_BASE_URL), 'Sibling local dist deliverables run during local build suite.');

    const desktopDist = path.join(REPO_ROOT, 'desktop', 'dist');
    const extDist = path.join(REPO_ROOT, 'chrome-extension', 'dist');
    expect(existsSync(desktopDist)).toBe(true);
    expect(existsSync(extDist)).toBe(true);

    const desktopServer = await startStaticDistServer(desktopDist, 'index.html');
    const extServer = await startStaticDistServer(extDist, 'sidepanel.html');
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageErrors: string[] = [];

    try {
      const wsPage = await ctx.newPage();
      wsPage.on('pageerror', (err) => pageErrors.push(err.message));
      await wsPage.goto(desktopServer.baseUrl, { waitUntil: 'domcontentloaded' });
      await expect(wsPage.getByTestId('desktop-workstation')).toBeVisible();
      await expect(wsPage.getByTestId('proof-tile-tlc')).toContainText('389,200 distinct states');
      await wsPage.getByRole('button', { name: 'SF Email Sign-In' }).click();
      await wsPage.getByPlaceholder('marcus@sitesight.app').fill('marcus@sitesight.app');
      await wsPage.getByPlaceholder('SiteSight2026!').fill('SiteSight2026!');
      await wsPage.getByRole('button', { name: 'Sign In', exact: true }).click();
      await expect(wsPage.getByRole('button', { name: 'Sign out' })).toBeVisible();
      await wsPage.getByTestId('auto-assign-optimal-tech-btn').click();
      await expect(wsPage.getByRole('status')).toContainText(/Auto-assigned/i);

      const extPage = await ctx.newPage();
      await extPage.setViewportSize({ width: 420, height: 800 });
      extPage.on('pageerror', (err) => pageErrors.push(err.message));
      await extPage.goto(`${extServer.baseUrl}/sidepanel.html`, { waitUntil: 'domcontentloaded' });
      await extPage.getByRole('button', { name: /Sample Customer Email/i }).click();
      await expect(extPage.locator('body')).toContainText('Carlos Mendez');
      await extPage.getByRole('button', { name: /Sample Supplier SKU/i }).click();
      await expect(extPage.locator('body')).toContainText('HVAC-CAP-455');
    } finally {
      await ctx.close();
      await desktopServer.close();
      await extServer.close();
    }

    expect(pageErrors).toEqual([]);
  });
});
