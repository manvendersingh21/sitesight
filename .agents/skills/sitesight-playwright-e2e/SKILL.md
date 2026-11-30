---
name: sitesight-playwright-e2e
description: >-
  Run and extend SiteSight's multi-deliverable Playwright E2E suite covering the
  mobile San Francisco contractor directory, real-time two-phone Customer to
  Contractor call & Google Pay quote flow, desktop dispatch workstation, chrome
  extension side panel, and live production deployment checks. Use whenever
  making UI, Firestore, Auth, or call workflow changes.
---

# SiteSight Playwright E2E Skill

## Running the E2E Suite

Run [run-e2e.sh](./scripts/run-e2e.sh) or invoke the suite directly from `web/`:

```bash
./.agents/skills/sitesight-playwright-e2e/scripts/run-e2e.sh
```

Or target live production (`https://sitesight-51fe4.web.app`):

```bash
E2E_BASE_URL=https://sitesight-51fe4.web.app cd web && npm run test:e2e
```

## Critical SiteSight Playwright Rules

1. **Never use `waitUntil: 'networkidle'`**: Cloud Firestore maintains long-lived streaming WebChannel connections, so `networkidle` will time out. Always use `waitUntil: 'domcontentloaded'` and wait on visible roles/testids.
2. **Test Two-Phone Calls in Shared Origin Context**: Opening the Customer (`/app`) and Contractor (`/app`) pages inside the same browser context allows instant `BroadcastChannel` + `localStorage` sync alongside Cloud Firestore real-time listeners.
3. **Seeded San Francisco Accounts (Password: `SiteSight2026!`)**:
   - Customers: `alex@sitesight.app`, `maya@sitesight.app`
   - Plumbers: `marcus@sitesight.app`, `carlos@sitesight.app`, `leo@sitesight.app`
   - HVAC: `elena@sitesight.app`, `priya@sitesight.app`, `samir@sitesight.app`
   - Electricians: `devon@sitesight.app`, `hannah@sitesight.app`, `andre@sitesight.app`
4. **Trust-Pyramid Hygiene**: All `.ts`/`.tsx` files under `web/e2e/` are scanned by `tools/architecture-lint.mjs` — keep strict TypeScript types (zero `as any` / `@ts-ignore`) and zero `TODO`/`FIXME` comments.
