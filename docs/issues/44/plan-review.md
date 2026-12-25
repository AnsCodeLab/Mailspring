# Plan review: issue #44, AI Assistant settings on the shared layout

## Verdict: APPROVE WITH RULINGS

The kit can carry this tab and no kit change is required. The plan must not be coded as written, though. Findings 1 to 4 are blockers: followed literally, the plan hides most of the tab, breaks every toggle, throws on number rows, and asks for an acceptance spec that can't pass.

Paths are relative to `app/`. `prefs` = `internal_packages/ai-assistant/lib/preferences.tsx`, `kit` = `src/components/settings-group.tsx`, `kit.less` = `static/style/components/settings-group.less`.

Checked by reading the code. The one thing executed was a `setSelectionRange` probe in headless Chrome (finding 3). No specs or builds were run.

## Blockers

### 1. "Everything below renders only when it's enabled, as today" is false
Plan, Mapping 1. `prefs:421-433` renders the enable checkbox, then every other section unconditionally (`434`, `874`, `1008`, `1358`, `1437`, `1486`). Only the MCP tab gates on its enable switch (`mcp-server/lib/preferences-mcp.tsx`, `{enabled && (`).

Enabled defaults to false (`lib/config.ts:103`). Gating would therefore stop a new user from setting up and testing a provider before the feature UI starts. It would also break `omp-cli-preferences-spec.tsx`, which never sets `ai-assistant.enabled`.

**Ruling:** don't gate. Always render all sections. Delete that sentence from the plan. Keep only the gates that exist today:
- the web search fields, on web search being enabled (`prefs:1368`)
- the backend status (`894`) and the index progress (`979`), on the knowledge base being enabled. The backend and embedding model controls stay visible when it's off.

### 2. A `Switch` can't take "the same `checked`/`onChange`"
Plan, Mapping 8. `src/components/switch.tsx:37,42` calls `onChange` with a click or keyboard event from a `<div>`, so `e.target.checked` is `undefined`. All seven handlers read it: `prefs:428, 880, 1315, 1364, 1449, 1463, 1477`. Each toggle would write `undefined`. TypeScript won't catch it, because the prop is `(...args: any[]) => any`.

**Ruling:** negate the value being shown and never read the event:
- `onChange={() => this._set(K.enabled, !AIConfig.isEnabled())}`, and the same for the knowledge base, web search and three skill switches
- `onChange={() => this._setPreferSpeed(!preferSpeed)}`, which must keep going through `_setPreferSpeed` because it re-runs auto-tune

Spec both directions, on to off and off to on, using a skill switch (default on) and the enable switch (default off).

### 3. `className="text-field"` doesn't work on typed inputs, and number rows throw
Plan, Reference patterns and Mapping 4. There are two separate problems:

- **Styling.** `.text-field` is one class. `static/style/inputs.less:4-25` styles `input[type='text'|'number'|'password']` with higher specificity, and `:47` and `:68` add focus and Windows rules. A raw `<input type="text" className="text-field">` keeps its border, background and padding. `TextField` avoids this by setting no `type` (`src/components/text-field.tsx:133-145`), as does the raw input in `composer-signature/lib/preferences-signatures.tsx:188-195`.
- **Exception.** `kit:59-73` focuses a row's `.text-field`, then calls `setSelectionRange`. On `type="number"`, Chrome throws `InvalidStateError: The input element's type ('number') does not support selection` (confirmed). Every single press on a parameter's label, hint or empty space would raise an uncaught error.

**Ruling:**
- Text inputs: `className="text-field"` with the `type="text"` attribute removed.
- Number inputs: keep `type="number"` with `min`, `max` and `step`, and do not add `text-field`. They keep the app's standard bordered look. Add one local width rule, since `inputs.less:16` sets `width: 100%`. Use `label={<label htmlFor={id}>…</label>}` so pressing the label still focuses the field.
- Password inputs: keep `type="password"` and the bordered look, as `preferences/lib/tabs/preferences-ai.tsx` does for the OpenRouter key. The kit already focuses these from the row.
- Record in test-results.md that number and password fields are bordered. The issue asks for "the kit's row field styling", which the kit doesn't provide for these types.
- If the owner insists on plain-text number fields, that needs a generic kit guard (`if (field.selectionStart !== null)` before `setSelectionRange`), stronger CSS, and a case in `spec/components/settings-row-spec.tsx`.

### 4. The proposed "no native `select`" spec can't pass
Plan, Verification. `TextSelect` renders a native `<select>` (`src/components/text-select.tsx:11-18`), and `SettingsGroup` renders an `<h2>` (`kit:23`).

**Ruling:** assert that these match nothing:
- `input[type="checkbox"]`
- `select:not(.text-select select)`
- `h2:not(.settings-group-heading), h3`

Run it with web search and the knowledge base on, advanced settings open, and RAG mode `auto-tune`. Otherwise the "Prioritize speed" checkbox (`prefs:1311-1319`) and the web provider select are never rendered. Stub `Indexer` and the embedding provider so the knowledge base doesn't start real work.

## Coverage gaps

### 5. Controls and states the mapping doesn't mention

| Today | Evidence | Ruling |
|---|---|---|
| API transport "Provider" select (OpenAI, Anthropic, Gemini, Local) | `prefs:774-792` | Row with `TextSelect`. Keep the handler whole: it sets state, writes the endpoint and refetches models |
| Permanent install hints for Antigravity and Gemini, as well as their transport notes | `704-708`, `765-769` | Transport note is the Transport row's hint; install note is the Model row's hint |
| "Model list unavailable" hints, worded per CLI, and "Connect to endpoint…" for the API | `508, 576, 639, 844` | Model row hint, only when the list is empty and not loading |
| Refresh tooltip per provider, disabled and "Refreshing" states | `503, 571, 634, 699, 760, 839` | Keep each `title`, `disabled` and label |
| `__manual__` option for a saved model that isn't in the list | `814-825` | Keep the option and the guard that never saves `__manual__` |
| Hugging Face model ID field | `931-941` | Own row, only when `isCustomEmbed` |
| Embedding details line (dimensions, size, description) | `943-956` | Hint on the Embedding model row |
| Local server URL and free-text embedding model | `960-977` | Two text rows for the `server` backend |
| Backend checking, ready and error states | `894-909` | Hint on the Embeddings backend row; error uses the typed warning |
| `<progress>` bar, Re-index (disabled while running), Clear index | `979-1004` | One row: "Indexed x / y" as label, both buttons as controls, bar in the hint, shown when total > 0 |
| Description of the selected RAG mode | `1297-1306` | Hint on the mode row |
| Read-only values in Default and Auto-tune modes | `1035-1093` | Rows using the kit's `.settings-row-value` (`kit.less:113`); delete `.ai-param-readonly` |
| "Prioritize speed" toggle | `1310-1320` | Switch row, auto-tune mode only |
| Computing state, source note, Recompute, Compute now, "No emails indexed yet" | `1321-1350` | One row: button as control; status or source note as hint; the no-emails case as a typed warning |

Keep today's section names, "Knowledge base (local)" and "Web search (agent skill)" (`875`, `1359`). The plan's shorter names are copy changes. A custom web provider has a URL field but no API key field (`1392-1408`); keep that too.

### 6. Moving the advanced toggle to `headingAction` leaves an empty box
Today the closed `<details>` hides everything, including the mode switcher (`prefs:1010-1352`). `SettingsGroup` always draws its box (`kit:35`), so a collapsed section would be an empty bordered strip. The issue also asks for the toggle inside the box.

**Ruling:** make it the group's first row, with a `btn` reading Show/Hide advanced settings and carrying `aria-expanded`. When open, the mode row and the parameter rows follow. Keep `advancedOpen` defaulting to false.

## Will the kit fit?

### 7. The instruction textarea needs local CSS
`.settings-row-main` is a single-line flex row (`kit.less:68`) and `SettingsRow` takes no `className`. Label, reset button and textarea would sit side by side.

**Ruling:** no kit change. Put the button and textarea in one `SettingsRow` and add a scoped rule: `.settings-row-main:has(> .composer-instruction-field) { flex-wrap: wrap; }`, with the textarea at `flex: 1 0 100%`, a small row gap and bottom padding.
- Don't put `text-field` on the textarea.
- Keep `<label htmlFor>` as the row label, plus `rows`, `placeholder`, `value` and `disabled={!value}` on the reset button.
- `btn-bare` gets link color and size only inside a heading row (`kit.less:33`), and has no disabled style. Keep a small local rule for both.
- Keep the plain controlled `<textarea>`. `TextField multiline` saves on blur, but this field saves on every change.

### 8. Wrapper elements break kit spacing and dividers
- `.settings-group-heading:first-child` drops its 28px top margin (`kit.less:12`). A `<section>` around a group makes its heading a first child, so the groups run together. `ComposerInstructionsSection` returns a `<section>` today.
- Dividers use `.settings-row + .settings-row` (`kit.less:63`), so rows must be direct siblings.

**Ruling:** use fragments only. `ComposerInstructionsSection` returns its `SettingsGroup` directly. The `#ai-index-progress` and `.ai-prefs-grid-wrap` divs go. Don't put a `SettingsNotice` between rows, because it breaks the divider and has no margin there; use row hints.

### 9. `TextSelect` fits every option set
It passes all select props through, so dynamic model lists work, and long names are cut with an ellipsis. Two notes:
- `.settings-row-controls` has `flex-shrink: 0` (`kit.less:100`), so a long model ID inside it can overflow the row. Put the `TextSelect` or input and the Refresh button directly in the row, with the button set not to shrink.
- After a choice, focus moves to the page (`text-select.tsx:16`). Every other tab does this. Accept it.

## Behavior preservation

### 10. Keep the React keys that protect uncontrolled inputs
Most text fields use `defaultValue` with save on blur. Without a key, React reuses the previous provider's input, and a later blur saves the wrong path.
- `<React.Fragment key="omp-cli">` (`prefs:520`) is covered by an existing spec.
- `key={this.state.webSearchProvider}` (`1400`) refreshes the provider URL.
- `key={advancedResetKey}` (`1099`) makes Reset to defaults refresh the numbers. Move it to a keyed `Fragment` around the parameter rows.

**Ruling:** keep all three. If the five CLI panels become one helper, key it by provider. That also fixes the same stale-path bug between the other CLIs; record it in test-results.md.

### 11. Don't swap raw inputs for `TextField`
`TextField` saves only when the text changed, and Esc reverts. Today every blur saves, and an endpoint blur also refetches models (`prefs:803-806`). The endpoint's `onChange` updates the detected provider as you type (`797-802`).

**Ruling:** keep raw inputs with their current `onChange` and `onBlur`. Numbers keep `Number(e.target.value)` in both handlers: `onChange` drives the live hints, `onBlur` saves.

### 12. Every field needs an accessible name
Today each input sits inside a `<label>`. `SettingsRow` draws its label as a plain `<div>` (`kit:82`). The plan covers switches and selects only.

**Ruling:** give every text, password and number input an `aria-label`, or a real `<label htmlFor>`.

### 13. Existing bug to leave alone, but report
The web search API key field never loads the saved key, and leaving it empty deletes that key (`prefs:1424-1427` with `_saveKey` at `311-314`). Focusing and leaving the field is enough. The kit widens the area that focuses it from the label to the whole row.

**Ruling:** preserve the handler here, since this ticket changes no behavior, and file a separate issue.

## Project rules and verification

### 14. Localization
Several existing strings are not localized: all the parameter hints (`prefs:1042-1259`), the embedding details (`949`), the `(manual)` suffix (`825`) and the auto-tune note (`lib/auto-tune.ts:98`). The plan's "strings go through `localized()`" conflicts with "layout only" here.

**Ruling:** localize every new or reworded string. Move the existing ones unchanged and note them in test-results.md. No em dash or glyph problems found in the plan's proposed text.

### 15. Connection result
A failure as a typed warning hint is fine and matches the issue. The result moves out of the button's parent, which affects a spec and the harness.

**Ruling:** keep `<span className="ai-prefs-test-result ok|error">` inside the hint message. Drop its 14px font size (`ai-assistant.less:139`) so it matches other hints. Label the row something other than "Test connection", which is already the button's text.

### 16. LESS scope
- Composer command styles are in `composer-assist.less:29-78`, not `ai-assistant.less`. The plan's `styles/*.less` covers it; the issue doesn't name it.
- Remove `.ai-prefs-root`'s 600px width (`ai-assistant.less:199`) so the tab matches the others' 800px.
- Remove the generic `.container-ai-assistant label` and `section` rules, which would restyle the kit's contents.
- Remove `.ai-adv-summary` at the end of the file.
- The mode switcher keeps hard-coded `white` and `rgba(0, 0, 0, 0.06)` (`206-239`). Use theme variables; the hover is nearly invisible in dark.

### 17. The #42 screenshot harness will miss half the tab
It opens advanced settings through `details.open = true`. With no `<details>`, that does nothing and raises no error, so the "after" shots would show the section collapsed. It also relies on `.container-ai-assistant`, `button.btn` and `.ai-prefs-test-result`.

**Ruling:**
- Copy it to `docs/issues/44/`. Click the Show advanced settings button when there is no `<details>`, so one script handles before and after.
- Keep the `container-ai-assistant` class on the root.
- Add a shot with the knowledge base on and one in auto-tune mode. The current config covers neither.
- One column is taller than the old grid. Check that Composer commands is fully in the image, and raise the 2900px window height if not.

## Specs that must be updated

1. `internal_packages/ai-assistant/specs/omp-cli-preferences-spec.tsx`, the only existing spec that renders this tab:
   - `:55` `resultText()` reads `button.parentElement`. The result will be in the row's hint, so use `button.closest('.settings-row')`.
   - `:128` and `:137` keep passing if the `ai-prefs-test-result` class stays (finding 15).
   - `:84-103` select queries keep passing, since `TextSelect` contains a native select.
   - The placeholder queries and the stale-path test keep passing if finding 10 is followed.

New specs, in `internal_packages/ai-assistant/specs/`:

2. Markup spec, with the selectors and state from finding 4.
3. Switch spec, writing the right key in both directions (finding 2).
4. Reset to defaults refreshes the visible number inputs (finding 10).

No change needed: `config-spec.ts` (no markup), `preferences/specs/preferences-ai-spec.tsx` (a different tab), and `spec/components/settings-row-spec.tsx` unless the kit guard in finding 3 is chosen. The plan's spec pattern doesn't run `spec/components/`, so add it if the kit changes.
