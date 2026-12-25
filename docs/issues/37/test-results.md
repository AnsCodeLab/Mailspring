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
assignment, so it is left for the owner to decide.

## Not covered

- No real model was used; replies come from the stub, so the prompt's effect on a model's
  output (it emitting valid `chart` JSON) is not verified, only that the prompt carries the schema.
- No thread was open (the fake account has no mail), so "Use as draft reply" and thread-context
  chips were not exercised.
