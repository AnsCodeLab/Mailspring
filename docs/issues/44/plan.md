# #44 Plan: AI Assistant settings on the shared settings layout

Issue: https://github.com/AnsCodeLab/Mailspring/issues/44

## Goal

Preferences → AI Assistant renders with the same component kit as every other Preferences tab: boxed groups, label-left/control-right rows, hints under labels, switches. Only layout and markup change. Every control keeps its config key, default, validation and side effects.

## Reference patterns

- `app/src/components/settings-group.tsx` exports `SettingsPageHeading`, `SettingsGroup` (`heading`, `headingAction`, `description`, `footnote`), `SettingsRow` (`label`, `hint`, typed `{ type: 'warning', message }`), `SettingsNotice`, `SettingsAddRow` and `SettingsRemoveButton`. Styles are in `app/static/style/components/settings-group.less`.
- `Switch` and `TextSelect` come from `mailspring-component-kit`.
- `app/internal_packages/mcp-server/lib/preferences-mcp.tsx` is the closest model: an add-on tab with a page heading, an enable switch in the first box, groups, `TextSelect` and inline buttons.
- A text input in a row uses `className="text-field"`. The kit styles it as plain text that fills the row, and a press anywhere on the row focuses it.

## Files

| File | Owner |
|---|---|
| `app/internal_packages/ai-assistant/lib/preferences.tsx` | this ticket |
| `app/internal_packages/ai-assistant/lib/composer-instructions-prefs.tsx` | this ticket |
| `app/internal_packages/ai-assistant/styles/*.less` (the preference rules only) | this ticket |
| `app/internal_packages/ai-assistant/specs/*` that query preferences markup | this ticket |
| `app/src/components/settings-group.tsx` and its LESS | not touched, unless a generic missing piece is unavoidable (then add it generically and record why in test-results.md) |

## Mapping

1. **Page:** wrap in a container class. `SettingsPageHeading` "AI Assistant" replaces the `<h2>`. The first `SettingsGroup` holds the "Enable AI assistant" row with a `Switch`. Everything below renders only when it's enabled, as today.
2. **Chat model:** a `SettingsGroup heading="Chat model"`.
   - Transport is a row with a `TextSelect`, and the transport explanation becomes its hint.
   - Each transport-specific field is a row: API key, base URL, CLI path and model.
   - The Model row holds the `TextSelect` (or text field) and the Refresh button.
   - Test connection is a row whose hint shows the connection result. The success text stays green; a failure uses the typed warning hint.
3. **Knowledge base:** the enable switch, embeddings backend and embedding model rows, each with its hint. The status and progress lines become hints or a `SettingsNotice`.
4. **RAG and agent parameters:**
   - Default / Auto-tune / Custom keeps its segmented control in a full-width row.
   - "Show/Hide advanced settings" moves to the group's `headingAction`, or into a row if that reads better; record which in test-results.md.
   - Each numeric parameter is its own row with its hint. The two-column grid goes away, since rows are the kit's unit.
   - "Reset to defaults" is a row with the re-index note as its hint.
5. **Web search:** the enable switch, provider `TextSelect`, API key and URL rows. The provider's sign-up link stays in the hint.
6. **Agent skills:** the group's `description` holds the confirmation note, and each skill is a row with a `Switch` and its hint.
7. **Composer commands** (`composer-instructions-prefs.tsx`): a `SettingsGroup` with heading and description. Each command is a row labelled with the command name, with a `btn-bare` "Reset to default" control on the label line. The multi-line instruction textarea spans the row's full width under it and keeps its placeholder and `onChange`.
8. **Every checkbox** becomes a `Switch`, with the same `checked`/`onChange` and an accessible `label`.
9. **Every `<select>`** becomes a `TextSelect`, with the same options, value and handler, plus an `aria-label`.
10. **Local LESS:** delete the rules that only laid out the old markup (headings, grid, spacing). Keep only what the kit doesn't provide, using theme variables. No new hard-coded colors or font sizes.

## Constraints (from #42 and project rules)

- Body text is 14 px and hints 12 px, both from the kit. No visible text below 12 px.
- No em dashes and no decorative glyph icons in visible text.
- User-facing strings go through `localized()`. Reuse the existing strings where the meaning is unchanged.
- No behavior changes. Any handler, validation or state logic is moved as is, never rewritten.

## Verification

- **Specs:** `xvfb-run -a node scripts/test.js --test --ozone-platform=x11 --no-sandbox --disable-gpu --config-dir-path=/tmp/ms44/cfg --spec-file-pattern='internal_packages/(ai-assistant|preferences)/specs/'`.
  - Update spec selectors only where the markup changed.
  - Add a spec that the tab renders no `input[type=checkbox]`, no native `select`, and no `h2`/`h3` outside the kit.
  - Add a spec that toggling one `Switch` writes the same config key the checkbox did.
- **Checks:** `npm run lint:check` and `npx tsc -p ./app --noEmit`.
- **Screenshots:** `xvfb-run -a -s "-screen 0 1600x3000x24" node docs/issues/42/screenshot-harness.js <repo> docs/issues/44 <before|after> <ui-light|ui-dark>`. Take before (origin/master) and after, in light and dark, and compare against the Shortcuts tab.
- **Write-ups:** test-cases.md and test-results.md in `docs/issues/44/`.

## Plan review verdict and binding rulings

The review is APPROVE WITH RULINGS; see `plan-review.md` (all 17 findings). These rulings override the mapping above where they conflict:

1. **No gating:** don't gate sections behind "Enable AI assistant". Every section renders as it does today.
2. **Switch handlers:** a `Switch` `onChange` toggles by negating the current config value and never reads the event. This applies to all seven toggles.
3. **Field classes:**
   - Text inputs drop `type="text"` and take `className="text-field"`.
   - Number and password inputs stay bordered and do not get `text-field`, which avoids the row-press `InvalidStateError` on number inputs.
   - The shared kit is not changed.
4. **Acceptance spec:** use the selectors and tab state named in `plan-review.md`, not "no native select". `TextSelect` renders a native select.
5. **Missing controls:** cover every control and state the review lists as missing from the mapping, including the API provider select, Re-index and Clear index, the progress bar, the Hugging Face model field, Prioritize speed and Recompute.
6. **Advanced toggle:** "Show/Hide advanced settings" is a row inside the RAG box, not a `headingAction`.
7. **Markup:** use fragments rather than wrapper `<section>`/`<div>`. Keep the three React keys that protect uncontrolled inputs.
8. **Screenshots:** copy the #42 harness to `docs/issues/44/screenshot-harness.js` and make sure the advanced section is expanded when captured.
9. **Web search API key bug:** filed as #45. It is fixed on this branch as its own commit (`fix(ai-assistant): ... (#45)`), done first, because the row layout makes the accidental delete easier to trigger.
