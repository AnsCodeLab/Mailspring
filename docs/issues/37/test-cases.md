# Issue #37 test cases: AI Assistant replies (Markdown, tables, code, charts)

Automated cases live in `app/internal_packages/ai-assistant/specs/markdown-render-spec.ts` (R),
`markdown-chart-spec.ts` (C) and `prompts-spec.ts` (P). Visual cases (V) are run in the real app
against a local OpenAI-compatible stub that streams a canned Markdown reply per request, in the
light and dark themes.

## Acceptance criteria

| ID | Scenario | Preconditions | Steps | Expected |
|----|----------|---------------|-------|----------|
| AC1 | Numbered list from the bug report (R, V) | Reply of three `1. **Title.** text` items separated by blank lines with continuation lines | Render the reply | One `<ol>` with three `<li>`, numbered 1, 2, 3; bold titles kept |
| AC2 | Tables (R, V) | GFM table with `:--`, `:-:`, `--:` alignment | Render; click "Copy as CSV" | `<table>` with header and body rows, `text-align` left/center/right on th and td; clipboard holds RFC 4180 CSV |
| AC3 | CSV escaping (R) | Cells containing comma, quote, newline, formula starters | `toCsv` | Fields quoted and quotes doubled; CRLF between records; `= + - @` cells that are not plain numbers prefixed with `'` |
| AC4 | Code highlighting (R, V) | Fence with a known language | Render; click Copy | Language label, `hljs-*` token spans, Copy button puts the raw code on the clipboard |
| AC5 | Chart parsing (C) | `chart` JSON of each type | `parseChartSpec` | bar, line, area, pie, stacked bar, stacked area accepted |
| AC6 | Chart rendering (C, V) | Valid chart block of each type | Render | One `<svg>`; bar: one `rect` per series per label; line: one path and one marker per point; area: area plus line path; pie: one slice per non-zero value; legend for several series or pie; tooltips; axes with ticks |
| AC7 | Chart fallback (C, V) | Invalid JSON, mismatched lengths | Render | Block shown as code plus a one-line "Couldn't draw this chart" note |
| AC8 | Remote images blocked (R) | `![alt](https://host/x.png)` | Render | No `<img>`; alt text and URL shown as text |
| AC9 | Data images (R) | `![d](data:image/png;base64,...)`, `data:text/html` | Render | PNG shown as `<img>`; non-image data URL not shown as an image |
| AC10 | Link schemes (R, V) | http, https, mailto, javascript, data, file, relative links | Render; click an https link in the app | Only absolute http/https/mailto become `<a href title>`; others render as their label text; the click opens the system browser exactly once |
| AC11 | Raw HTML escaped (R) | `<script>`, `<img onerror>`, block `<div onclick>` / `<style>`, HTML inside a code fence | Render | No such elements or attributes exist; the markup is shown as text |
| AC12 | No flicker while streaming (R, V) | Reply growing token by token | Re-render with longer text | Earlier blocks keep their DOM nodes; finished code and chart blocks are not re-highlighted or redrawn; first paragraph never re-mounts in the real app |
| AC13 | Chart prompt (P) | `buildChatPrompt` | Read the system message | Mentions Markdown tables, the `chart` fence and the exact schema, and forbids HTML and images |
| AC14 | Reply Copy (V) | Assistant reply shown | Click the Copy action on the reply | Clipboard holds the original Markdown |
| AC15 | Lint, typecheck, specs | Worktree | `npm run lint:check`, `tsc`, package specs | All green |

## Edge cases

| ID | Scenario | Steps | Expected |
|----|----------|-------|----------|
| E1 | List numbering start | `3. three\n4. four` | `<ol start="3">` |
| E2 | Nested and task lists | `- parent\n  - child\n- [x] done\n- [ ] todo` | Nested `ul`; two disabled checkboxes, first checked |
| E3 | Single newlines | `a\nb` | `<br>` between lines (drafts keep address and signature lines) |
| E4 | Entities | `AT&amp;T &lt;b&gt; &#65;` | Shown as `AT&T <b> A` |
| E5 | Unknown / unlabelled fence language | ```` ```klingon ````, ```` ``` ```` | Plain text, no highlighting guess, no label for unlabelled |
| E6 | Partial table while streaming | `| a | b |` with no separator row | Plain paragraph, no table |
| E7 | Open code fence while streaming | ```` ```js\nlet a = 1; ```` then the closing fence arrives | Unhighlighted until closed, then highlighted |
| E8 | Open chart fence while streaming | ```` ```chart\n{"type":"bar","lab ```` | "Drawing chart" placeholder, no JSON text; once the stream has ended with the fence still open, the code plus note fallback |
| E9 | Chart closes mid-stream | Closed chart fence, reply still streaming | Chart drawn immediately |
| E10 | Streaming cursor | Streaming reply | Cursor inline after the last paragraph, heading or list item text; none after streaming ends |
| E11 | Chart schema limits | 13 series, 201 points, string/null data, wrong lengths, unknown or missing type, empty labels or series, series without a name | Rejected with a reason |
| E12 | Pie rules | Two series, negative value, all zeros | Rejected |
| E13 | Stacked rules | Stacked line or pie; stacked bar with a negative | Rejected |
| E14 | Numeric labels | `labels: [2024, 2025]` | Accepted and shown as text |
| E15 | Non-finite number | `1e999` in data | Rejected |
| E16 | Flat data | All zeros, one point, equal values | Chart drawn with a usable axis |
| E17 | Nice ticks | Ranges 0..7, 0..1000, -3..5, 0..0.3, flat | Round steps, no floating point noise, always include the data |
| E18 | Colours | Chart SVG | Series colours come from `.ai-chart-series-N` classes, no hex values in markup |
| E19 | Accessibility | Chart SVG | `role="img"` with an `aria-label` summarising title and values |
| E20 | Wide table | Table wider than the panel | Horizontal scroll inside the table container |
| E21 | Plain numbers in CSV | `-5`, `+3`, `-0.25` | Not prefixed |
| E22 | Highlight cost | Code over 20000 characters | Shown unhighlighted |
| E23 | Prompt budget | Existing budget specs | Still bounded after the formatting section was added |
