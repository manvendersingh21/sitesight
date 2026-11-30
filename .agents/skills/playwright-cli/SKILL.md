---
name: playwright-cli
description: >-
  Automate web browsers, inspect interactive DOM snapshots, fill forms, test
  multi-page workflows, and capture screenshots using token-efficient
  playwright-cli commands instead of streaming full DOM trees. Use whenever
  verifying UI flows, debugging front-end regressions, or taking visual
  screenshots via the command line.
---

# Playwright CLI Browser Automation

Use `playwright-cli` for fast, token-efficient headless or headed Chromium automation backed by snapshot element references (`e1`, `e2`, ...) saved to disk rather than dumping full accessibility trees into context.

See [commands.md](./references/commands.md) for the complete command reference.

## Standard Workflow

1. Open the target page (and optionally name a session with `-s=<name>` when testing two devices/tabs simultaneously):
   ```bash
   playwright-cli open http://127.0.0.1:4179/app
   ```
2. Take a lightweight snapshot to obtain element refs (`e1`, `e2`, ...):
   ```bash
   playwright-cli snapshot
   ```
3. Interact using the refs reported by the snapshot:
   ```bash
   playwright-cli click e3
   playwright-cli fill e5 "alex@sitesight.app"
   playwright-cli press Enter
   ```
4. Capture visual evidence or inspect runtime logs:
   ```bash
   playwright-cli screenshot --filename=audit.png
   playwright-cli console
   ```
5. Close sessions cleanly when finished:
   ```bash
   playwright-cli close
   ```

## Multi-Session Testing (e.g., Two Phones)

Pass `-s=<session>` on every command to drive two isolated or shared browser contexts concurrently:

```bash
playwright-cli -s=customer open http://127.0.0.1:4179/app
playwright-cli -s=contractor open http://127.0.0.1:4179/app
playwright-cli -s=customer snapshot
playwright-cli -s=contractor snapshot
playwright-cli close-all
```
