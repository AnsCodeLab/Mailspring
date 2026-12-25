# Issue #33: AI Assistant chat panel, larger font and plain full-width layout

Issue: https://github.com/AnsCodeLab/Mailspring/issues/33

## Scope

Visual layer of the AI Assistant **chat panel** only: type scale, layout of messages, header, suggestion chips, Send button, decorative effects.

Out of scope (owned by other tickets, do not touch):
- What renders inside a reply (Markdown parser, tables, code, charts, `renderMarkdown` in `chat-panel.tsx`): #37.
- The composer AI button and menu (`lib/composer-assist.tsx`, the `.composer-ai-assist` / `.ai-assist-menu` blocks in `ai-assistant.less`): #36.

## Files

- `app/internal_packages/ai-assistant/styles/ai-assistant.less` (all chat-panel rules; leave the composer-assist blocks alone)
- `app/internal_packages/ai-assistant/lib/chat-panel.tsx` (markup only: avatar, message wrappers, chips, `✨ AI` launcher label at ~line 416; not `renderMarkdown`)

## Approach

1. **Type scale.** At the top of `ai-assistant.less` define a small scale and use it everywhere in chat-panel rules:
   - `@ai-font-body: 14px` (message text, input), `@ai-font-secondary: 12px` (timestamps, citations, badges, hints, model name), `@ai-font-title: 14px` semibold (header subject), empty-state heading may stay larger.
   - Remove every `9px`, `10px`, `11px` size. Nothing below 12px.
   - Line height 1.5 for message text.
2. **Messages.**
   - Assistant replies: no bubble, no border, panel background, full panel width minus normal padding (16px). Remove the avatar element and its column from the markup.
   - User messages: right-aligned, subtle background (`@background-secondary` or theme equivalent), no accent tint, max-width ~85%.
   - Spacing: consistent 16px between turns.
3. **Header.** Flat `@background-primary`/`@background-secondary`, bottom divider only, no gradient. Subject at `@ai-font-title`, model name at `@ai-font-secondary` in `@text-color-subtle`. Icon buttons keep their size.
4. **Suggestion chips.** Quiet secondary buttons: theme text colour, 1px `@border-color-divider` border, small radius (4px), no accent fill or accent border, wrap with 8px gap.
5. **Send button.** Use the app's standard button classes (`btn` / `btn-emphasis` when enabled); disabled uses the standard disabled style, not a pale accent block.
6. **Decoration removal (chat panel).**
   - Remove the header `linear-gradient` and the avatar gradient.
   - Replace the `✨ AI` launcher label in `chat-panel.tsx` with plain `AI` text (no emoji).
   - Delete `ai-badge-pulse`; keep `ai-turn-in` only if subtle (<=150ms opacity) and wrap all remaining animations (`ai-blink`, `ai-turn-in`) in `@media (prefers-reduced-motion: no-preference)`.
   - Replace `var(--accent-primary, #6366f1)` fallbacks in chat-panel rules with theme LESS variables (`@accent-primary`, `@component-active-color`).
7. **Themes.** Use only theme variables so light, dark (ui-dark) and community themes (Darkside, Taiga, Less-is-more) all work.

## Tests

- No meaningful unit test for pure CSS. Add a spec that renders the chat panel's message list for one user and one assistant turn (enzyme/ReactDOMServer as existing specs do) and asserts no avatar element and no `✨` in the output.
- A LESS lint-style check in the spec or a script: `ai-assistant.less` contains no `font-size` below 12px outside the composer-assist blocks, and no `linear-gradient`.

## Verification

- `npm run lint:check`, `tsc` (single pass), ai-assistant specs.
- Visual: launch the app (dev, `npm start` from this worktree is fine with a dev config) or use the existing smoke harness, open the chat panel with a conversation, screenshot before and after in light and dark themes. Save screenshots under `docs/issues/33/` and reference them in `test-results.md`.

## Open questions

- None blocking. If the chat panel has an "empty state" heading at 32px, it may stay.

## Gate A: plan review (independent reviewer, Opus)

# Plan review: issue #33

**Verdict:** APPROVE WITH CHANGES

## Required changes

Bare `:N` line numbers refer to `app/internal_packages/ai-assistant/styles/ai-assistant.less`.

1. **Scope conflicts with acceptance.** #33 requires no `font-size` below 12px anywhere in `ai-assistant.less` and no emoji or attention animation in the assistant UI, including `ai-assist-bounce`. #36 does not own this; it says "keep the two consistent". Restyle `.ai-assist-menu` (:115-148, `.note` 10px), `.ai-assist-spinner` and `ai-assist-bounce` (:1038-1075). Change `'✨ AI'` at `composer-assist.tsx:190`. Leave menu behaviour alone. There is no `.composer-ai-assist` rule in the LESS file.
2. **Thread badge and dead CSS.** `.ai-thread-badge` (:1078-1093, from `thread-chat-badge.tsx`) has the only 9px size and uses `ai-badge-pulse`. Say how `.active` looks once the pulse is gone. Delete `.ai-panel-reopen-tab` (:150-185, 10px, unused in `lib/`).
3. **Type variables.** The issue asks for `@font-size-*` variables. Use `@font-size` and `@font-size-smaller` (`ui-variables.less:109-111`), not hard-coded px.
4. **Send button.** `.btn` styles disabled only via the `.btn-disabled` class (`buttons.less:107`). `.btn-emphasis` paints a `linear-gradient` (`buttons.less:125`). Name the exact classes, for example `btn` plus a conditional `btn-disabled`. Cover the Stop/`.urgent` variant (`chat-panel.tsx:1402-1414`).
5. **Full width.** Removing the avatar is not enough: `.ai-turn` is a flex row with `.ai-turn-actions` beside the body, and `.ai-turn-body` has `max-width: calc(100% - 34px)` (:449). Move the actions below the reply and drop that max-width.
6. **Sparkles.** Decide on the header `✦` (`chat-panel.tsx:1146`) and the empty-state `✦` (:1191). The issue asks for `AI` plus a monochrome icon; the plan gives plain text with no reason.
7. **Indigo fallback.** The issue bans it everywhere. It remains in Preferences (:69-71), the composer (:133-134) and the badge (:1082).
8. **Spec harness.** No ai-assistant spec renders React, and the turn markup is inline in `AIChatPanel.render`. Extract a `ChatTurn` component and render it with `ReactDOMServer` (as `app/spec/intl-spec.tsx` does), or drop the spec. Turn the LESS grep into a verification command, not a source-text spec.

## Suggestions

1. Use the repo's existing `@media (prefers-reduced-motion: reduce)` convention (`nav-rail.less:146`). Make `ai-turn-in` opacity-only; it currently moves the turn with `translateY`.
2. Check user-bubble contrast in themes where `@background-secondary` is close to `@background-primary`.

## Rulings on the review (binding for implementation)

All required changes adopted, with this ownership split between tickets:
- #33 owns **all of `ai-assistant.less`**: restyle `.ai-assist-menu`, `.ai-assist-spinner` and `ai-assist-bounce` in place (no emoji, nothing below 12px, no bounce), the thread badge without pulse (`.active` = solid accent dot or bold text, no animation), delete unused `.ai-panel-reopen-tab`, replace every `#6366f1` fallback in the file (Preferences, composer, badge too).
- #33 does **not** edit `composer-assist.tsx`; #36 owns that file, including the `✨ AI` label.
- #33 does **not** touch the `.ai-md-*` / `.ai-code-*` rules (~499-545); #37 deletes them.
- Sizes use `@font-size` and `@font-size-smaller` from `ui-variables.less:109-111`.
- Send/Stop: plain `btn` with a conditional `btn-disabled` class; no `btn-emphasis` (it paints a gradient). Stop keeps its `.urgent` meaning with a flat danger colour.
- Copy/retry actions move below the reply; drop `max-width: calc(100% - 34px)`.
- Header `✦` and empty-state `✦` removed. Launcher: use an existing monochrome icon if one fits (search `app/static/images`), else plain text `AI`; record which.
- Reduced motion: use the repo's `@media (prefers-reduced-motion: reduce)` convention; `ai-turn-in` opacity only.
- Spec: extract a small `ChatTurn` component and render with `ReactDOMServer` (as `app/spec/intl-spec.tsx`), asserting no avatar/`✦`. The LESS checks run as verification commands (grep), not as a source-text spec.
