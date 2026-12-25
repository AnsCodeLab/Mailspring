# Issue #37 test results

Run on the `issue-37-rich-chat-replies` worktree, Electron app launched under `xvfb-run` with
`dbus-run-session`, own config dir.

## Automated

| Check | Command | Result |
|-------|---------|--------|
| ai-assistant specs (whole package) | `npm test -- --ozone-platform=x11 --no-sandbox --config-dir-path=/tmp/ms37cfg --spec-file-pattern=ai-assistant/specs/` (under `dbus-run-session -- xvfb-run -a`) | `324 passing`, 0 failing |
| Markdown specs only | same, `--spec-file-pattern=ai-assistant/specs/markdown` | `79 passing` |
| Prompt specs | same, `--spec-file-pattern=ai-assistant/specs/prompts` | `14 passing` |
| Lint | `npm run lint:check` | exit 0, no problems |
| Typecheck | `npx tsc -p ./app --noEmit` | exit 0, no output |

The new specs were written first and failed because `lib/markdown/*` did not exist; the final
run above is after implementation. During implementation four specs failed for the right reasons
and were fixed (`require('electron').clipboard` is `undefined` in the renderer, so the code uses
`@electron/remote`; one spec mis-indexed stacked bars; one used a Jasmine 2 matcher the runner
does not have).

### Mapping to cases (test-cases.md)

| Case | Spec |
|------|------|
| AC1, E1, E2, E3 | `markdown-render-spec.ts` lists, inline formatting |
| AC2, AC3, E20, E21 | tables, `toCsv` |
| AC4, E5, E22 | code blocks |
| AC5, E11-E15 | `parseChartSpec`, `niceTicks` |
| AC6, E16, E18, E19 | chart rendering |
| AC7, E8 | chart rendering, fallback and placeholder |
| AC8, AC9 | images |
| AC10 | links |
| AC11, E4 | raw HTML |
| AC12, E6, E7, E9, E10 | streaming, chart rendering |
| AC13, E23 | `prompts-spec.ts` |

## Real app (V cases)

`.superpowers/fake-ai.js` (not committed) is an OpenAI-compatible stub that streams a canned
reply chosen by a `[keyword]` in the user message (14 characters every 15 ms). The app ran with
that endpoint configured, the chat panel open and the theme set to `ui-light` or `ui-dark`
(`.superpowers/shoot.js`, Playwright's Electron driver). The fake IMAP account never syncs, so
there is no thread context; the replies themselves are the real streaming path through
`chat-panel.tsx`.

Screenshots (bubble of the assistant reply), `docs/issues/37/screenshots/`:

| Reply | Light | Dark |
|-------|-------|------|
| Numbered list, task list, link, quote (AC1) | `numbered-list-light.png` | `numbered-list-dark.png` |
| Table with Copy as CSV (AC2) | `table-light.png` | `table-dark.png` |
| Highlighted code, TS and bash (AC4) | `code-light.png` | `code-dark.png` |
| Bar chart (AC6) | `chart-bar-light.png` | `chart-bar-dark.png` |
| Stacked bar chart with legend | `chart-stacked-light.png` | `chart-stacked-dark.png` |
| Line chart, two series | `chart-line-light.png` | `chart-line-dark.png` |
| Area chart | `chart-area-light.png` | `chart-area-dark.png` |
| Pie chart with legend | `chart-pie-light.png` | `chart-pie-dark.png` |
| Invalid chart, code plus note (AC7) | `chart-invalid-light.png` | `chart-invalid-dark.png` |
| Panel after a long streamed reply ending in a chart | `panel-full-window-light.png` | `panel-full-window-dark.png` |

All screenshots were viewed. In both themes text, table borders, token colours and chart series
are legible; the dark charts use the dark panel background and the same series hues.

Driver output (light run; the dark run printed the same lines except the reply Copy line, which was added to the driver afterwards):

```
CSV clipboard: "Plan,Seats,Price / month,Notes\r\nStarter,5,$12.50,Email support only\r\nTeam,25,$89,\"Priority support, SSO, audit log and a very long note that makes this column wide\"\r\nBusiness,100,$320,Dedicated manager"
code clipboard: "// Count emails per day\nexport function countByDay(dates: Da"
typeof require(electron).clipboard in renderer: undefined
reply Copy button clipboard: "Here is a helper that groups emails by day:\n\n```ts"
openExternal calls: ["https://example.com/channel"]
stream: first paragraph remounted 0 times; sawPending true ; final svg 1
```

| Case | Evidence | Result |
|------|----------|--------|
| AC1 | `numbered-list-*.png`: one list 1, 2, 3 | PASS |
| AC2 | `table-*.png`; CSV clipboard line above is RFC 4180 with the comma cell quoted | PASS |
| AC4 | `code-*.png` (language label, coloured tokens, Copy); code clipboard line above | PASS |
| AC6 | `chart-*.png` for bar, stacked, line, area, pie | PASS |
| AC7 | `chart-invalid-*.png` | PASS |
| AC10 | clicking the https link produced exactly one `shell.openExternal` call with the URL | PASS |
| AC12 | A 12 paragraph reply ending in a chart streamed in; a MutationObserver counted 0 re-mounts of the first paragraph, saw the "Drawing chart" placeholder while the fence was open, and the final reply holds one chart svg | PASS |
| AC14 | Reply Copy button wrote the raw Markdown (fence included) to the clipboard | PASS |

### Finding fixed on the way

The reply Copy button in `chat-panel.tsx` called `require('electron').clipboard.writeText`, and
`require('electron').clipboard` is `undefined` in the renderer (driver line above), so it threw
on click. It now uses `require('@electron/remote').clipboard`, which is what the rest of the app
uses; the driver confirms the clipboard receives the Markdown.

## Bundle size

`app/build/build.js` packs all of `app/node_modules` minus the ignore list (`*.md`, `*.map`,
`*.yml`, `docs`, `test`, ...). Applying that ignore list to the two new packages and packing
them with `asar pack`:

| Package | Files kept, bytes | gzip |
|---------|-------------------|------|
| `marked` 15.0.12 | 313,029 | 68,902 |
| `highlight.js` 11.13.0 | 5,482,332 | 1,135,831 |
| both, asar | **6,234,929 (about +6.2 MB)** | zstd -19 of the tree: 504,177 |

Our own code adds 30 KB of source in `lib/markdown/` and 8.7 KB of LESS. The root checkout has a
`highlight.js` 9.18.5 only as a dev dependency, so none of it is in the packaged app today and the
delta is the full amount. Importing `highlight.js/lib/core` with 13 languages cuts load time and
memory, not the shipped size: the package's `es/` (2.1 MB), `styles/` (2.6 MB) and `scss/` (1.4 MB)
directories are never loaded. Ignoring `node_modules/highlight.js/{es,styles,scss}` in
`app/build/build.js` would drop about 4 MB of the 6.2 MB; that file is outside this ticket's
assignment. Done after the rebase: see "Rebase onto master" below (asar delta now about +2.2 MB).

## Rebase onto master (2026-12-25)

Rebased onto `origin/master`, which now carries #33 (ChatTurn layout, 14px body scale) and #34
(omp provider). The conflict in `chat-panel.tsx` was resolved by keeping #33's `ChatTurn`
structure and reapplying the three #37 changes: `renderReply` replaces `renderMarkdown`,
reply Copy uses `require('@electron/remote').clipboard`, and the standalone cursor shows only
while the reply is still empty.

### Small-text audit vs #33's scale

The panel body is 14px, and `ai-markdown.less` inherits it (`em` sizes throughout). Changes made
so nothing renders below 12px at the default zoom:

- `.ai-code-lang`, `.ai-code-copy`, `.ai-md-table-copy`: 0.8em (11.2px) raised to 0.86em (12px).
- Chart axis/tick text: 10 to 11.5 viewBox units; with the 280-wide viewBox and a 300px
  `min-width` on the svg plus horizontal scroll on the chart container, axis text never scales
  below 12px instead of shrinking in narrow panels.
- Chart viewBox shrunk from 360x210 to 280x170 (pie radius 78 to 62) so charts stay legible at
  the panel width #33 gives them.
- Table and code horizontal scrollers get theme scrollbars instead of the platform light ones.

The screenshot driver scans every text node in each reply bubble (SVG text corrected for the
viewBox scale) and reported no text under 12px in any bubble, light or dark.

### Package size cut

Added one ignore rule to the existing `ignore` list in `app/build/build.js` (no new mechanism):
`/node_modules[/]+highlight\.js[/]+(es|styles|scss)$/`, with a comment noting `lib/` is the
only part loaded. Trunk `types/` (12 KB of `.d.ts`) is kept. Measured by packing `marked` +
`highlight.js` with the build.js ignore rules via `asar pack`:

| | asar bytes | gzip of the tree |
|---|---|---|
| Before (full highlight.js) | 6,234,929 | hljs 1,135,831 + marked 68,902 |
| After (lib + languages only) | 2,184,264 (about +2.2 MB) | hljs 490,004 + marked 68,902 |

`highlight.js` in the tree is now 1.76 MB (lib + 13 languages) plus 313 KB for `marked`.
The `lib/core` + `json` smoke require still highlights correctly.

### Re-verification after the rebase

| Check | Result |
|-------|--------|
| ai-assistant specs (`ai-assistant/specs/`) | `397 passing`, 0 failing (up from 324: the #33 ChatTurn and #34 omp specs merged into the same package directory since the first run) |
| `npm run lint:check` | exit 0 |
| `npx tsc -p ./app --noEmit` | exit 0 |
| Screenshots | All 20 retaken on the rebased branch, so numbered-list, table, bar chart and full-window shots now show #33's layout; the driver re-confirmed one `openExternal` call, clipboard contents, first paragraph re-mounted 0 times, and the small-text scan |

## Fix round 1 (review findings)

| # | Finding | Fix | Evidence |
|---|---------|-----|----------|
| 1 | `niceTicks` looped forever (and threw after about 95 s) for values a few float steps apart | Tick loop capped at 12; a range below 1e-12 of the magnitude is padded into a flat axis; ticks rounded to the step's own decimals instead of `toPrecision(12)`; values beyond +-1e15 rejected in validation so stacked sums cannot overflow; magnitudes below 1e-90 use a 0..1 axis | Node, same function: `[0.3, 0.30000000000000004]` 5 ticks in 0.15 ms; `[100.1, 100.10000000000001]` 6 ticks in 0.03 ms; `[1e16, 1e16+2]` 6 ticks in 0.02 ms; `[1766620800001, 1766620800004]` gives the four exact ticks in 0.01 ms. Specs: 15 renders (line, area, bar x 5 inputs) assert an `svg`, no NaN or Infinity in any coordinate attribute and render time under 500 ms; a spec for `niceTicks` on the former hang inputs; `1e308 + 1e308` stacked and `1e16` rejected |
| 2 | Paragraphs of a loose list item glued | `text` tokens become `<p>` when the item is loose or has several text runs; tight items stay inline | Spec with `1. **Title.**\n\n   Explanation text.\n\n   Second para.` gives three `<p>`; tight `- one` keeps no `<p>` |
| 3 | Reference link defined after its use stayed plain text | The memo also compares the lexer's reference definitions | Spec: `See [docs][1].` has no link, then gains the anchor once `[1]: https://example.com/docs` streams in, and keeps exactly one after streaming ends |
| 4 | Small values shown as 0 | Values below 1 use three significant digits | Spec: `[0.001, 0.004]` gives ticks, tooltips (`x, p0: 0.001 x`) and aria-label `p1 0.004` |
| 5 | Entity decoding | Lookup through a `Map` (no inherited names); added mdash, ndash, hellip, quotes, copy, reg, trade, arrows and others; `&amp;` decoded in link targets | Specs: `&constructor; &toString; &hasOwnProperty;` stay literal; `a &mdash; b&hellip; &copy; &rarr;` decode; `?a=1&amp;b=2` href becomes `?a=1&b=2` |
| 6 | 20,000 character token took about 2.3 s | Highlight cap lowered from 20,000 to 12,000 characters and any line over 400 characters is shown plain | Spec: a 8,000 character single line in Java renders as plain code in under 500 ms |

Also covered: a 1e-80 range keeps finite distinct ticks; 5e-324 no longer yields NaN ticks.

| Check | Result |
|-------|--------|
| ai-assistant specs | `424 passing`, 0 failing |
| `npm run lint:check` | exit 0 |
| `npx tsc -p ./app --noEmit` | exit 0 |

## Pre-push fixes

| # | Defect | Fix | Evidence |
|---|--------|-----|----------|
| 1 | Loose task item (`- [x] a\n\n- [ ] b`): checkbox on its own line above the label | The checkbox is rendered inside the item's first paragraph (before a non-paragraph first block it stays a sibling) | Spec: both `li.ai-md-task` have `:scope > p > input` and no direct `input`; checked state kept; a tight task item still starts with its checkbox. Screenshots `chart-line-offset-*.png` show the two loose items with the box beside the label |
| 2 | Tick labels repeated for narrow ranges (`[100.001, 100.004]` showed `100` each time) | Labels take the precision of the tick step (`tickFormatter`); `formatValue` (tooltips, aria-label) now keeps six significant digits | Specs: ticks distinct and containing the data values for `[100.001, 100.004]`, `[0.5001, 0.5004]`, `[1766620800001, 1766620800004]`; tooltips `x, p0: 100.001` / `x, p1: 100.004`; ordinary bar ticks still `0 2 4 6 8` |
| 3 | Axis line of a line chart not starting at zero drawn off the chart (y=1368 in a 170 high viewBox) | Baseline clamped to the plot area | Spec: for `[90, 100, 95]` the axis y lies inside the viewBox and on the lowest gridline; with zero in range (`[-2, 5]`) it stays between the gridlines. Screenshot: `chart-line-offset-light.png` and `-dark.png` (axis on the bottom edge, ticks 90 to 100) |

Five of the new specs fail with the three fixes removed (checked by stashing `lib/markdown`), and pass with them.

| Check | Result |
|-------|--------|
| ai-assistant specs | `433 passing`, 0 failing |
| `npm run lint:check` | exit 0 |
| `npx tsc -p ./app --noEmit` | exit 0 |
| Screenshots | all 20 retaken, plus new `chart-line-offset-{light,dark}.png`; line charts viewed in both themes |

## Not covered

- No real model was used; replies come from the stub, so the prompt's effect on a model's
  output (it emitting valid `chart` JSON) is not verified, only that the prompt carries the schema.
- No thread was open (the fake account has no mail), so "Use as draft reply" and thread-context
  chips were not exercised.
