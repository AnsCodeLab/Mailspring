# Issue #33: test cases

Common preconditions for the UI cases: dev build from this worktree, throwaway config dir with one fake IMAP account, AI Assistant enabled, panel open, a seeded conversation (4 turns, 2 user and 2 assistant, with a numbered list and bold text in the first reply), default zoom, panel at its default 380px width. See `test-results.md` for how the conversation is seeded.

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| TC-1 | Message body size | Open the panel with the seeded conversation. Read the computed `font-size` of `.ai-bubble` for an assistant and a user turn. | 14px, line height 1.5 (21px). |
| TC-2 | Nothing below 12px | Compute every distinct `font-size` inside `.ai-float-panel`. Grep `ai-assistant.less` for literal sizes below 12px. | Panel uses only 14px and 12.04px (`@font-size-smaller`). No literal 9, 10 or 11px, except the `.ai-code-lang` rule that #37 deletes (see concern in the results). |
| TC-3 | Assistant reply is plain, full width | Look at an assistant turn. | No bubble background, no border, no avatar element. Text spans the panel width minus the 16px padding. |
| TC-4 | User message | Look at a user turn. | Right-aligned, subtle neutral tint, no accent tint, no border, at most 85% of the content width. |
| TC-5 | Turn spacing | Measure `.ai-bubble` bottom to next `.ai-bubble` top, and turn box height minus bubble height. | 16px between every pair of bubbles; turn box equals its bubble, so spacing is the same with or without actions and nothing shifts when streaming ends. |
| TC-6 | Turn actions live below the turn | Hover an assistant turn that has a focused thread. | Copy, retry and "Use as draft reply" appear in a row below the reply (not beside it); reply width is unchanged. They are hidden when not hovered and take no layout space. |
| TC-7 | Header | Look at the header with a focused thread. | Flat `@background-secondary`, no gradient, no sparkle. Subject 14px semibold, model name 12px in the subtle text colour, bottom divider only. Icon buttons keep 26px. |
| TC-8 | Suggestion chips | Start a new chat on a focused thread, then look at the chips; also look at the follow-up chips after a reply. | Theme text colour, 1px divider border, 4px radius, transparent background, no accent fill or border, hover tint visible in every theme, wrapping with an 8px gap. |
| TC-9 | Send button, disabled | Empty input. | Standard `btn` with `btn-disabled`; no accent fill, no gradient. |
| TC-10 | Send button, enabled | Type text. | Standard `btn` look, no `btn-emphasis`, no gradient. |
| TC-11 | Stop button | While a reply streams, the Stop button is shown; once the phase is "urgent" it is a flat danger button. | `btn ai-send-btn cancel`; with `urgent`, flat `@color-danger` fill, no gradient. (Checked by CSS rule inspection: the streaming state needs a live provider.) |
| TC-12 | Launcher label | Look at the toolbar launcher. | `SVGIcons.Sparkle` line icon beside the text `AI`, no emoji. |
| TC-13 | Empty state | Open a new chat without a focused thread. | No sparkle icon; title and hint use theme colours. |
| TC-14 | No gradient, indigo or pulse in the stylesheet | Grep `ai-assistant.less` for `linear-gradient`, `#6366f1`, `ai-badge-pulse`, `ai-assist-bounce`. | No matches. |
| TC-15 | Reduced motion | Inspect the stylesheet. | `ai-blink` (cursor) and `ai-turn-in` (opacity only, 150ms) are the only keyframes; a `prefers-reduced-motion: reduce` block disables them. |
| TC-16 | Thread badge | Inspect `.ai-thread-badge` and its markup. | No glyph, no animation. Hollow ring = has history, solid dot = reply in progress. |
| TC-17 | Theme variables only | Render in `ui-light`, `ui-dark`, `ui-taiga`. | Panel is legible in all four; no hard-coded colours leak (user tint, chips and header follow the theme). |
| TC-18 | No clipping at new sizes | Inspect the screenshots of the long conversation and the history of chips. | No text clipped or overflowing horizontally; header subject truncates with an ellipsis. |
| TC-19 | ChatTurn markup (spec) | Render `ChatTurn` with `ReactDOMServer`. | No `ai-avatar`, no sparkle glyphs, footer after the bubble, footer omitted when there is nothing to act on. |
| TC-20 | Edge: streaming turn has no actions | Render an assistant turn that is streaming (no `actions`, no draft). | No footer element. |
| TC-21 | Edge: user turn actions | Hover a user turn. | Copy and retry are right-aligned below the bubble. |
| TC-22 | Composer popover restyle (in the same stylesheet) | Inspect `.ai-assist-menu .note` and `.ai-assist-spinner`. | Note is 12px; the busy indicator is three static dots (no bounce). The `✨ AI` label in `composer-assist.tsx` belongs to #36. |
| TC-23 | Lint, types, specs | `npm run lint:check`, `tsc -p ./app --noEmit`, ai-assistant specs. | All green. |
