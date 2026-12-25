# Issue 42: AI Assistant settings polish

Presentation and copy only. Provider logic and settings behaviour stay identical.

## Files
- `app/internal_packages/ai-assistant/lib/preferences.tsx`: drop all inline `fontSize`, move repeated `style={...}` blocks to named classes, rewrite visible copy, remove glyph icons.
- `app/internal_packages/ai-assistant/styles/ai-assistant.less` (`.container-ai-assistant` block): new classes. Body text uses `@font-size`; hints use `@font-size-smaller`, the size `.settings-row-hint` uses in Preferences (`static/style/components/settings-group.less`).
- `app/internal_packages/ai-assistant/styles/composer-assist.less`: replace hardcoded `12px`/`13px` with theme variables.
- `app/internal_packages/ai-assistant/specs/omp-cli-preferences-spec.tsx`: update assertions pinned to `✓ Connected`.
- `preferences/lib/tabs/preferences-ai.tsx`: audited, expected no change.

## Approach
1. Classes: `ai-prefs-root`, `ai-prefs-note`, `ai-prefs-field-hint` (+ `.warn`), `ai-prefs-model-row`, `ai-prefs-test-row`, `ai-prefs-test-result` (`.ok` / `.error`), `ai-prefs-backend-status`, grid/actions rows, skill hints.
2. Connection result: a boolean `testOk` state selects the colour class; text is `Connected` or `Connection failed: <reason>`, no tick.
3. Refresh button: text `Refresh`, busy `Refreshing`.
4. Dashes become colons, commas, periods or parentheses; `5 to 10`; `≈` becomes `about`; `→` becomes words; `Backend ready` loses the tick.
5. Inline styles remain only where a value is computed at runtime (none expected).

## Verification
ai-assistant and preferences specs, `npm run lint:check`, `tsc --noEmit`, grep acceptance checks, light/dark before/after screenshots.
