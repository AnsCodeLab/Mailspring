# Test cases: #44 settings layout and #45 web search key

## #45 web search API key (`specs/web-search-key-spec.tsx`)

1. A saved web search key shows (masked) when the tab opens.
2. Focus then blur without typing keeps the key (`replacePassword` called with the saved value, `deletePassword` not called).
3. Clearing the field then blurring deletes the key.

## #44 layout (`specs/preferences-layout-spec.tsx`)

4. With web search and the knowledge base on, advanced settings open and mode `auto-tune`: no `input[type="checkbox"]`, no `select:not(.text-select select)`, no `h2:not(.settings-group-heading), h3`; 7 `[role="switch"]` and 7 `.settings-group` boxes.
5. Enable AI assistant switch writes `ai-assistant.enabled` on (false to true) and off (true to false).
6. Send email switch (default on) writes `ai-assistant.skills.sendEmail` off then on.
7. Web search switch writes `ai-assistant.webSearch.enabled` both ways and reveals the provider rows.
8. Prioritize speed switch writes `ai-assistant.rag.preferSpeed` both ways (through `_setPreferSpeed`, which re-runs auto-tune).
9. Reset to defaults in Custom mode puts the default value back in the visible number field and the config.

## Existing, updated (`specs/omp-cli-preferences-spec.tsx`)

10. Test connection result is read from the row (`.settings-row`) that holds the button; success and failure keep the `.ai-prefs-test-result.ok|error` classes.
11. Switching transport remounts the path input (keyed fragment), so another provider's path is not shown.

## Manual (screenshots, `docs/issues/44/`)

12. Light and dark: boxed groups, label left and control right, hint under the label, switches, advanced RAG section expanded, Composer commands fully in the image, Auto-tune mode shot.
