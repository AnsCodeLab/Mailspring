# Issue #37: AI Assistant replies, correct Markdown, tables, highlighted code and charts

Issue: https://github.com/AnsCodeLab/Mailspring/issues/37

## Scope

Everything rendered **inside** an assistant reply. Layout of the panel, type scale and chips belong to #33; render with `em`/`inherit` font sizes so #33's scale applies.

## Files

- New `app/internal_packages/ai-assistant/lib/markdown/`:
  - `render.tsx`: `renderReply(markdown: string): React.ReactElement`
  - `parse.ts`: markdown → sanitized HTML string
  - `chart.tsx`: chart JSON parsing + SVG chart component
  - `code.ts`: highlighting helper
- `lib/chat-panel.tsx`: replace the `renderMarkdown(...)` call (~line 1225) with `renderReply`, delete the old renderer (`parseTableRow`, `renderInline`, `renderMarkdown`, lines ~149-345). No other edits in this file.
- `lib/prompts.ts`: append a short "Formatting" section to the chat system prompt in `buildChatPrompt` (tables, `chart` blocks with the exact schema, when to use them).
- New `styles/ai-markdown.less` (do not edit `ai-assistant.less`, #33 owns it).
- `app/package.json`: add `marked` (current major) and `highlight.js` 11.x. Record the bundle-size delta.
- Specs: `specs/markdown-render-spec.ts`, `specs/markdown-chart-spec.ts`.

## Approach

1. **Parser.** `marked` with GFM (tables, task lists, strikethrough, autolinks), `breaks: false`.
   - Raw HTML: override the `html` renderer to escape it, so model-written HTML shows as text.
   - Output through `DOMPurify` with an allowlist (no `script`, `style`, `iframe`, event handlers, `form`).
   - Render into a container via `dangerouslySetInnerHTML` after sanitising, then hydrate code blocks and charts by replacing placeholder elements in a `componentDidUpdate`/effect, or render with a token walk to React elements. Pick the simpler correct option; React token walk is preferred if it keeps streaming stable.
2. **Lists.** CommonMark handles blank-line-separated items and `start` numbers; spec the exact real-world reply (three `1. **Title.** text` items separated by blank lines and continuation lines) renders one `<ol>` with items 1-3.
3. **Links.** Only `http:`, `https:`, `mailto:` become links; open via the app's existing external-link path (`shell.openExternal` through Mailspring's helper) on click, never in-panel navigation; `title` shows the full URL. Other schemes render as text.
4. **Images.** Remote `http(s)` images are never loaded: render `[image: alt] (url)` as text. `data:image/*` allowed. Spec it.
5. **Code blocks.** highlight.js 11 with a small language subset (js/ts, json, bash, python, sql, html/xml, css, csharp, java, go, yaml, markdown) to limit size; theme-aware token colours in `ai-markdown.less` for light and dark; language label and Copy button; inline code styled.
6. **Tables.** Wrapped in a horizontally scrollable container; header row, alignment from GFM, divider rows; "Copy as CSV" button producing RFC 4180 CSV (quotes doubled, fields with comma/quote/newline quoted).
7. **Charts.** Code fence language `chart` with JSON `{type: "bar"|"line"|"area"|"pie", stacked?: boolean, title?, labels: string[], series: [{name, data: number[]}], unit?}`.
   - Validate strictly (lengths match, numbers finite, <=12 series, <=200 points); on failure render the block as code plus a one-line note.
   - SVG drawn in-repo (no chart library): axes with "nice" ticks, gridlines, legend when >1 series, `<title>` tooltips per point/bar/slice, colours from a fixed theme-aware palette, responsive width via `viewBox`, accessible `role="img"` with an `aria-label` summary.
8. **Streaming.** While streaming, an unterminated ```` ```chart ```` fence renders as a "drawing chart…" placeholder rather than half-parsed JSON; finished content above must not re-mount (stable keys per block).
9. **Reply actions.** "Copy" on each assistant message copies the original Markdown (add in the reply renderer's wrapper, not in chat-panel layout).
10. **Prompt.** Add to `buildChatPrompt`'s system content: Markdown is rendered; use tables for structured comparisons; for numeric series use a `chart` block with the schema above; never emit HTML or remote images.

## Tests (write first)

- The exact numbered-list reply → one `<ol>`, three `<li>`.
- Table with alignment → `<table>` with `text-align`; CSV text for a cell containing a comma and a quote.
- Raw `<script>`/`<img onerror>` in model text → escaped, no element.
- Remote image → no `<img>`; data image → `<img>`.
- `javascript:` link → text; `https:` link → anchor.
- Code fence ```` ```ts ```` → highlighted spans and language label.
- Chart: each type renders an `<svg>` with expected bar/path/slice counts; invalid JSON → code block + note; mismatched lengths → fallback.

## Verification

- Specs, `npm run lint:check`, `tsc`.
- Running app: ask the chat for (a) a numbered action list, (b) a comparison table, (c) "count emails per day this week as a chart", (d) a code snippet; screenshot light and dark into `docs/issues/37/`; note bundle size delta in `test-results.md`.

## Open questions

- `marked` vs a token walk to React: decide by streaming stability during implementation; record the choice.

## Gate A: plan review (independent reviewer, Opus)

# Plan review: issue #37

Verdict: APPROVE WITH CHANGES

Required changes:
1. **Pin a CommonJS-capable parser.** `marked` latest (18.x) is ESM-only: `"type":"module"`, and its exports point only at `lib/marked.esm.js`. The app compiles to CommonJS (`app/tsconfig.json:6-7`) and loads ESM-only packages only via `await import` (`local-ai-worker.js:27`, `embeddings/in-app.ts:19`). Use `marked@^15`. Also commit `app/package-lock.json`.
2. **Decide on the React token walk now and drop the open question.** Use `marked.lexer()`, map each token type to React elements explicitly, and render `html` tokens and unknown types as text. With `innerHTML`, every streamed token replaces the whole DOM: text selection is lost and charts re-hydrate. The walk produces no HTML string, so DOMPurify only applies to highlight.js output. Wrap each top-level block in `React.memo` (key = index, compare `raw`) so finished code and chart blocks are not re-highlighted on every token.
3. **Pass streaming state in.** `renderReply(markdown)` cannot know whether the reply is still streaming (`isStreaming` is set in `chat-panel.tsx:1217`). Use `renderReply(markdown, { streaming })`. Detect an unterminated fence by checking that `token.raw` has no closing fence. While streaming, show the placeholder; once streaming has ended, show the block as code plus the note.
4. **Drop step 9.** Every assistant message already has a Copy button that copies the raw Markdown (`chat-panel.tsx:1250-1256`).
5. **Links: render a plain `<a href title>` and add no click handler.** The global handler (`window-event-handler.ts:196-200` → `openLink`, lines 363-405) already routes http/https to `shell.openExternal` and mailto to `application.openUrl`. An extra `onClick` would open the link twice. Emit anchors only for absolute URLs, because `openLink` prefixes `http://` to links that have no scheme.
6. **Use `breaks: true`.** The current renderer turns single newlines into `<br>` (`chat-panel.tsx:376-381`). Drafts shown in chat in the required format (`prompts.ts:33-34`) would otherwise run signature and address lines together.
7. **Close the chart-schema gaps.** `pie` needs exactly one series with non-negative data. `stacked` is valid only for `bar`/`area`. Palette colours come from LESS classes using `ui-variables`, not hex values in TSX.

Suggestions:
1. The highlight.js language subset cuts load time, not shipped size: all of `node_modules` is packaged (`app/build/build.js`). Record the asar size delta. Check that TS resolves `highlight.js/lib/core` under `moduleResolution: node`.
2. Never call `highlightAuto`. Leave the last unterminated fence unhighlighted while streaming.
3. CSV copy: neutralise cells starting with `=`, `+`, `-` or `@` (formula injection).
4. The `.ai-md-*` and `.ai-code-*` rules in `ai-assistant.less:499-545` become dead.
5. The streaming cursor `▊` lands on its own line.

## Rulings on the review (binding for implementation)

All required changes and suggestions adopted:
- `marked@^15` (CommonJS-loadable) and `highlight.js@^11` via `highlight.js/lib/core` with registered languages; commit `app/package-lock.json`.
- React token walk over `marked.lexer()` output, explicit mapping per token type, `html` and unknown tokens rendered as text; each top-level block in `React.memo` keyed by index comparing `raw`. DOMPurify only for highlight.js output.
- `renderReply(markdown, { streaming })`; unterminated last fence detected from `token.raw`; placeholder while streaming, code + note after.
- Step 9 dropped (Copy already exists).
- Links: plain `<a href title>` for absolute `http`/`https`/`mailto` URLs only, no click handler (global handler opens them).
- `breaks: true`.
- Chart schema: `pie` exactly one series, non-negative; `stacked` only for bar/area; colours via LESS classes (`.ai-chart-series-1..6`) using theme variables.
- Record packaged asar size delta; never call `highlightAuto`; leave the last unterminated fence unhighlighted while streaming; CSV cells starting with `= + - @` prefixed with `'`.
- Delete the dead `.ai-md-*` / `.ai-code-*` rules in `ai-assistant.less` (~499-545); touch nothing else in that file (#33 owns it).
- Streaming cursor stays inline after the last block's text.
