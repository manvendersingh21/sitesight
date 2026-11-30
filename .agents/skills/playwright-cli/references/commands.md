# Playwright CLI Reference

## Core Session & Navigation Commands

- `playwright-cli --version` — verify CLI installation.
- `playwright-cli open <url> [--headed]` — launch Chromium and navigate to `<url>`.
- `playwright-cli -s=<name> open <url>` — open a named session (ideal for testing two roles side by side).
- `playwright-cli goto <url>` — navigate current session to a new URL.
- `playwright-cli resize <width> <height>` — resize viewport (e.g., `390 844` for iPhone or `1440 900` for Desktop).
- `playwright-cli close` / `playwright-cli close-all` — close active or all browser sessions.

## Snapshot & Element Interaction

- `playwright-cli snapshot` — generate an interactive accessibility snapshot with short element refs (`e1`, `e2`, ...).
- `playwright-cli click <ref>` — click an element by snapshot ref.
- `playwright-cli fill <ref> "<text>"` — focus and fill an input or textarea.
- `playwright-cli type "<text>"` — type text keystroke-by-keystroke.
- `playwright-cli press <key>` — press a keyboard key (`Enter`, `Escape`, `Tab`).
- `playwright-cli select <ref> "<value>"` — select a dropdown option.
- `playwright-cli check <ref>` / `playwright-cli uncheck <ref>` — toggle a checkbox or switch.

## Verification, Screenshots & Diagnostics

- `playwright-cli screenshot [--filename=<path>] [--full-page]` — save a PNG screenshot.
- `playwright-cli console` — print captured browser console messages and errors.
- `playwright-cli network` — inspect recent network requests and statuses.
- `playwright-cli eval "<js>"` — evaluate a short expression in page context.
