# Test results: #44 and #45

## Commands

- Specs: `xvfb-run -a node scripts/test.js --test --ozone-platform=x11 --no-sandbox --disable-gpu --config-dir-path=/tmp/ms44/cfg --spec-file-pattern='internal_packages/(ai-assistant|preferences)/specs/'`: **644 passing, 0 failing** (includes the 3 new #45 specs and the 5 new layout specs).
- `npm run lint:check`: no output (pass).
- `npx tsc -p ./app --noEmit`: no output (pass).
- `npx prettier --check` on the files I changed: clean. `app/internal_packages/ai-assistant/package.json` is flagged, and I did not touch it.
- Screenshots: `xvfb-run -a -s "-screen 0 1600x3000x24" node docs/issues/44/screenshot-harness.js <repo> docs/issues/44 <before|after> <ui-light|ui-dark>`.

## Screenshots

`before-` was taken from the parent of the first commit in a temporary worktree (removed afterwards); `after-` from the final code.

- `before-ui-light.png`, `before-ui-dark.png`, `after-ui-light.png`, `after-ui-dark.png`: custom RAG mode, advanced expanded, knowledge base on (local server backend pointing at a dead port, so the backend error hint shows), web search on, omp CLI transport after Test connection.
- `*-autotune.png`: the same tab after choosing Auto-tune.
- `*-probe.json`: font size histogram. After: hints 12.04 px, body 14 px, no em dashes or glyph icons.

Compared with the Shortcuts tab: boxed groups, label left and control right, hint under the label, switches. The composer command textareas span the full row under the label.

## Deviations and decisions

- Rulings followed: no gating; Switch handlers negate the current value and never read the event; text inputs use `className="text-field"` with no `type`; number and password inputs stay bordered (the kit has no row styling for those types, and `text-field` on a number input would make the row press throw `InvalidStateError`); advanced toggle is a row in the RAG box; fragments only; the three React keys kept (`key={provider}` on the CLI rows fragment, `key={webSearchProvider}` on the provider URL input, `key={advancedResetKey}` on the parameter rows).
- The five CLI panels are now one helper keyed by provider. This also stops one CLI's path from showing in another's path field.
- Auto-tune: the source note (`autoTuneDescription`) is the hint of the Recompute row, and the "No emails indexed yet" case is a warning hint on the same row. The description is empty when there are no messages, so they never compete.
- Index progress: "Indexed x / y" is the row label, Re-index and Clear index are its controls, the `<progress>` bar is its hint (only when total > 0).
- Connection row: labelled "Connection"; the result stays a `.ai-prefs-test-result` span in the hint (typed warning on failure).
- Localization: parameter hints, the embedding details line and the "(manual)" suffix are now `localized()` templates with `%@`. Their wording is unchanged. Still not localized: the provider `sublabel` data and the in-app model descriptions, and the auto-tune note from `lib/auto-tune.ts` (outside my files).
- LESS: deleted the old section/label/grid/hint rules, `.ai-prefs-root` (600 px), `.ai-param-readonly`, `.ai-adv-summary`. The mode selector now uses `@text-color-inverse` and a `color-mix` hover instead of `white` and `rgba`. Kept: status colors, number/password widths, progress width, the composer textarea wrap rule (in `composer-assist.less`).
- The kit (`settings-group.tsx` and its LESS) is unchanged.

## Not verified

- The Windows and macOS looks; no behavior of the real embedding backends (stubbed in specs).
- Specs for the transports other than omp (claude, cursor, antigravity, gemini) beyond the shared helper; not exercised by a UI spec.

## Environment note

The worktree's own `app/mailsync` wrapper exits 2 on migrate (relative `app/icu-tzdata` lookup), so the spec and screenshot runs use a gitignored wrapper that execs the main checkout's engine. Not committed.
