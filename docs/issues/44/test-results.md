# Test results: #44 and #45

## Commands

- Specs: `xvfb-run -a node scripts/test.js --test --ozone-platform=x11 --no-sandbox --disable-gpu --config-dir-path=/tmp/ms44/cfg --spec-file-pattern='internal_packages/(ai-assistant|preferences)/specs/'`: **659 passing, 0 failing** after the review fixes (was 644 before; see Review round).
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

## Environment note

The worktree's own `app/mailsync` wrapper exits 2 on migrate (relative `app/icu-tzdata` lookup), so the spec and screenshot runs use a gitignored wrapper that execs the main checkout's engine. Not committed.

## Review round (code review fixes)

- Specs: 659 passing, 0 failing. `npm run lint:check` and `npx tsc -p ./app --noEmit`: no output (pass).
- Reset to defaults row now has the label "Default values", so the hint no longer overlaps the button.
- Model rows: `.settings-row-main:has(> .ai-prefs-refresh) > .settings-row-label { margin-right: auto; }` puts the select and Refresh together at the right edge for the API and all five CLI transports.
- RAG mode switcher: the selected segment uses `background: color-mix(in srgb, @accent-primary 16%, transparent)`, `color: @text-color`, border `@accent-primary`. I read every `ui-*` theme's variables: in ui-taiga `@text-color-inverse` and `@accent-primary` both resolve to `@taiga-light` without an OS accent, and `@white` is `#0a0a0a` in ui-dark, so no "text on accent" variable is safe in every theme. `@text-color` always contrasts with the theme's own background, and a 16% tint of the accent keeps that background close to it. Checked visually in ui-light, ui-dark and ui-taiga (`after-ui-taiga.png`, `after-ui-taiga-autotune.png`).
- Key fields (chat `KEY_API` and web search `KEY_WEBSEARCH_API`): blur saves only if the user edited the field since it was loaded or last saved (`_editedKeys`); a late load never overwrites typed text. `key-spec` covers, for both fields: loaded value shown, focus/blur without typing writes nothing, blur before the key has loaded writes nothing and the key still appears afterwards, editing saves, clearing deletes.
- Web search API key and chat API key share a `flex: 0 1 220px` width in LESS.
- Specs no longer reach the network: `AIService.listModels` is stubbed and `window.fetch` is a spy asserted never called in `afterEach` (both spec files).
- New specs: five CLI transports write only their own path and model keys; knowledge base (also `Indexer.start` once ready), trash and archive switches in both directions; Prioritize speed re-runs `Indexer.corpusStats`.
- The two history-style comments were reworded.
- Behavior change from the dirty flag: focusing and blurring a key field without typing no longer rewrites the same value to the keychain.
- Key fields also track "typed since mount" (`_typedKeys`, never cleared), so a keychain read that finishes after the user typed and blurred cannot restore an old key. Specs cover typing, blur and deleting before the load finishes, for both fields.
