# Issue 42 test cases

Preconditions for the UI cases: dev app with a throwaway config dir, AI assistant enabled, omp CLI transport pointing at a stub binary, web search enabled, RAG mode Custom, Advanced settings expanded. Open Preferences, AI Assistant tab. Run once in `ui-light` and once in `ui-dark`.

| ID | Scenario | Steps | Expected |
|----|----------|-------|----------|
| TC1 | No inline font sizes | `rg -n "fontSize" app/internal_packages/ai-assistant/lib/preferences.tsx` | No output |
| TC2 | No inline styles | `grep -c "style=" app/internal_packages/ai-assistant/lib/preferences.tsx` | 0 (nothing is computed at runtime) |
| TC3 | No dashes or glyph icons in visible copy | `grep -nP "—\|–\|✓\|↺\|≈\|→"` over `preferences.tsx`, `auto-tune.ts`, `composer-instructions-prefs.tsx`, `preferences/lib/tabs/preferences-ai.tsx` | No output |
| TC4 | Hint size matches Preferences | In the running tab, compare computed `font-size` of `.ai-prefs-field-hint` with `.settings-row-hint` in another tab | Equal (`@font-size-smaller`); body text and inputs use `@font-size` |
| TC5 | Refresh button | Provider panels (6) | Text button `Refresh`; `Refreshing` while the model list loads |
| TC6 | Connection success | Press Test connection with a working stub | Plain text `Connected (replied "OK")` in the success colour, no tick |
| TC7 | Connection failure | Test connection with a wrong CLI path | `Connection failed: <reason>` in the error colour |
| TC8 | Backend status | Enable knowledge base with a working backend | `Backend ready` without tick |
| TC9 | Composer commands | Scroll to Composer commands | Note, textareas and Reset buttons use theme sizes (no 12px/13px literals in `composer-assist.less`) |
| TC10 | Behaviour unchanged | ai-assistant and preferences specs, lint, tsc | All pass |
