# Issue 42 test results

Run in the main checkout on 48c3830fc (specs) by the controller; lint and tsc run in the worktree.

| Case | Result | Evidence |
|------|--------|----------|
| TC1 fontSize | pass | `rg -n fontSize preferences.tsx` returns nothing (27 before) |
| TC2 inline styles | pass | `style=` count 0 (68 before) |
| TC3 dashes and glyphs | pass | 0 of em/en dash, glyph icons, `≈`, `→` (14 dashes before); chevron replaced by "Show/Hide advanced settings" text |
| TC4 hint size | pass | probe JSON in `after-*-probe.json` |
| TC5 to TC8 | pass | `after-*.png` (Connected shown in plain text) and omp-cli-preferences spec |
| TC9 composer | pass | no px font sizes left in composer-assist.less |
| TC10 | pass | ai-assistant specs 536 passing, preferences specs 99 passing; `npm run lint:check` and `npx tsc -p ./app --noEmit` clean |

Screenshots: `before-light-ui-light.png`, `before-dark-ui-dark.png`, `after-light-ui-light.png`, `after-dark-ui-dark.png` plus matching `*-probe.json`. They predate the review fixes (chevron, spacing), so the after shots still show the old chevron; specs after the review fixes are to be rerun by the controller.
