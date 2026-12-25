# Issue #33: test results

Run on 2026-12-25 from the worktree `ms-issue-33` (branch `issue-33-ai-assistant-type-plain-ui`).

## How the screenshots were produced

- Launcher: `screenshot-harness.js` in this folder (it also writes the measurement probe, `<prefix>-probe.json`), derived from the managed `mailspring-ui-smoke` launcher (Playwright Electron driver, `--dev`, throwaway `--config-dir-path` in `/tmp`, one fake IMAP account `smoke@example.invalid`, under `xvfb-run` with `--ozone-platform=x11 --no-sandbox --disable-gpu`). Config also sets `core.theme` per run, `core.workspace.mode: split` and `core.tutorial.seen` (all tips, as in `playwright/helpers.ts`, so Mailspring's `div.tutorial-tip` onboarding dot is not in the shots), `ai-assistant.enabled`, `ai-assistant.panel.open` and `core.whatsNew.seen` (so the What's New modal does not cover the panel). The user's real `~/.config/Mailspring` is never read.
- Conversation: the fake account has no threads and no model, so the harness writes four rows straight into the throwaway `ai-chat.db` (the `chats` table the panel reads at start-up) under `ai-assistant.currentSession`: user, assistant (numbered list, bold, two paragraphs), user, assistant (short draft reply). No request is sent to any model.
- Focused thread: the harness sets `FocusedContentStore._focused.thread` to a `Thread` with subject "Q3 budget review: headcount forecast" and triggers the store, so the header shows a subject and the "Use as draft reply" button appears.
- Hover state: the footer is hover-only, so the harness forces `:hover` on the turn through the DevTools protocol (`CSS.forcePseudoState`); page content is not touched.
- "Before" screenshots were taken from the same harness against the unmodified code (changes stashed), "after" with the changes.
- The Xvfb window cannot be maximised, so the window is set to 1500x960; the panel keeps its default 380px width.

### Screenshots (this folder)

| Case | Before | After |
|---|---|---|
| Conversation, light | `before-light-conversation-thread.png` | `after-light-conversation-thread.png` |
| Conversation, dark | `before-dark-conversation-thread.png` | `after-dark-conversation-thread.png` |
| Hover actions, light | `before-light-conversation-thread-hover.png` | `after-light-conversation-thread-hover.png` |
| Hover actions, dark | `before-dark-conversation-thread-hover.png` | `after-dark-conversation-thread-hover.png` |
| Hover on a user turn, light | n/a | `after-light-conversation-thread-hover-user.png` |
| No thread focused, light / dark | `before-light-conversation.png`, `before-dark-conversation.png` | `after-light-conversation.png`, `after-dark-conversation.png` |
| New chat with suggestion chips, light / dark | `before-light-empty-thread.png`, `before-dark-empty-thread.png` | `after-light-empty-thread.png`, `after-dark-empty-thread.png` |
| Send enabled, light / dark | `before-light-empty-thread-send-enabled.png`, `before-dark-empty-thread-send-enabled.png` | `after-light-empty-thread-send-enabled.png`, `after-dark-empty-thread-send-enabled.png` |
| Community theme (after only) | n/a | `after-taiga-*.png` (same views) |
| Launcher label | n/a | `after-light-launcher.png` |

Screenshots were retaken in fix round 1 (split mode, tutorial tips seeded, pointer parked); the first-round shots and `probe-after-light.txt` were replaced. Probe files: `before-light-probe.json`, `after-light-probe.json`, `after-dark-probe.json`, `after-taiga-probe.json`.

## Results per case

Computed-style probe (run in the main window against the real stylesheet by `screenshot-harness.js`), saved as `after-light-probe.json` etc. Round-1 values for light; the spacing lines are superseded by the Fix round 1 section below:

```
bubbleAssistant: fontSize 14px, lineHeight 21px, backgroundColor transparent, border 0
bubbleUser:      fontSize 14px, backgroundColor color(srgb 0.9396 0.9385 0.9388) (7% text over panel), border 0
header:          backgroundImage none, backgroundColor rgb(246,246,246)
subject:         14px / 600      model: 12.04px, subtle colour
assistantWidth 332 (content width 335 incl. scrollbar), userWidthRatio 0.81
gapsBetweenTurns [16,16,16]     avatars 0     panelHasSparkle false
chip:            borderRadius 4px, border rgb(221,221,221), background transparent, fontSize 14px
sendClasses:     "btn ai-send-btn btn-disabled" (disabled=true), backgroundImage none
distinctFontSizesInPanel: ["12.04px", "14px"]
```

| ID | Result | Evidence |
|---|---|---|
| TC-1 | PASS | probe: assistant and user bubble 14px, line height 21px |
| TC-2 | PASS with concern | probe: only 12.04px and 14px in the panel (before: 10px, 11px, 11.5px, 12px, 13px, 14px). `grep -n "font-size: *\(9\|10\|11\)[0-9.]*px" ai-assistant.less` still finds `404: font-size: 10px` in `.ai-code-lang`, inside the `.ai-md-*` / `.ai-code-*` block the plan assigns to #37 for deletion. Left untouched on purpose. |
| TC-3 | PASS | probe: transparent background, 0 border, 0 avatars, width 332 of 335; `after-light-conversation-thread.png` |
| TC-4 | PASS | probe: user tint is `color-mix` of the text colour, no border, ratio 0.81 (<= 0.85), right edge 349 = content edge; screenshots in light, dark, taiga |
| TC-5 | PASS (re-measured in fix round 1) | `bubbleToBubbleGaps [16,16,16]` in all `after-*-probe.json`; see Fix round 1 |
| TC-6 | PASS (reworked in fix round 1) | `after-light-conversation-thread-hover.png`, `after-dark-...`, `after-taiga-...`: actions in a row under the reply, absolutely positioned inside the 16px gap so they take no layout space; see Fix round 1 |
| TC-7 | PASS | probe header: `backgroundImage none`, `rgb(246,246,246)`; subject 14px/600; model 12.04px; screenshots show no sparkle |
| TC-8 | PASS | probe chip values; `after-*-empty-thread.png` (wrapping row, 8px gap), follow-up chips in `after-*-conversation-thread.png` |
| TC-9 | PASS | probe `sendClasses` has `btn-disabled`; `after-light-empty-thread.png` shows the standard disabled button |
| TC-10 | PASS | `after-light-empty-thread-send-enabled.png`, `after-dark-empty-thread-send-enabled.png` show the standard `btn` |
| TC-11 | PASS by inspection | `chat-panel.tsx` renders `btn ai-send-btn cancel[ urgent]`; the LESS rule `.ai-send-btn.cancel.urgent` sets a flat `@color-danger` fill. Not exercised live because streaming needs a working provider. |
| TC-12 | PASS (corrected in fix round 1) | `after-light-launcher.png`: `SVGIcons.Sparkle` (monochrome line icon from the component kit, the same one the AI preferences tab uses) beside the text `AI`, no emoji. The round-1 claim that no suitable icon existed was wrong: it only searched the raster images in `app/static/images`. |
| TC-13 | PASS | `after-light-empty-thread.png` is the focused-thread suggestion view; the no-thread empty state markup no longer has `.ai-empty-icon` (`grep ✦ lib/chat-panel.tsx` returns nothing). Not screenshotted: a conversation exists in the seeded session, so the no-thread empty state was not reachable without a second harness. |
| TC-14 | PASS | `grep -n "linear-gradient\|#6366f1\|ai-badge-pulse\|ai-assist-bounce\|btn-emphasis" styles/ai-assistant.less` returns nothing |
| TC-15 | PASS | `@keyframes` left: `ai-blink`, `ai-turn-in` (opacity only, 0.15s). `@media (prefers-reduced-motion: reduce)` disables `.ai-turn`, `.ai-cursor`, `.ai-followup-chip`, `.ai-pending-email` animations. |
| TC-16 | PASS by inspection | `thread-chat-badge.tsx` renders an empty `div.ai-thread-badge[.active]`; LESS draws a ring, solid when active, no animation. Thread list needs real threads, so not screenshotted. |
| TC-17 | PASS | light, dark and taiga screenshots: header, user tint, chips, buttons follow each theme and stay legible |
| TC-18 | PASS | no horizontal overflow in any screenshot; subject ellipsis not needed at this length, rule `text-overflow: ellipsis` unchanged |
| TC-19 | PASS | spec `ChatTurn` (4 specs) below |
| TC-20 | PASS | spec "omits the footer when there is nothing to act on" |
| TC-21 | PASS | `after-light-conversation-thread-hover-user.png`: copy and retry right-aligned under the user bubble |
| TC-22 | PASS by inspection | `.ai-assist-menu .note` is `@ai-font-secondary`; `.ai-assist-spinner .dot` has no animation. Composer popover not screenshotted (needs a composer window). |
| TC-23 | PASS | commands below |

## Commands

Red first: the new spec was run before `lib/chat-turn.tsx` existed.

```
xvfb-run -a ./node_modules/.bin/electron ./app --enable-logging --test --ozone-platform=x11 \
  --config-dir-path=/tmp/ms33/specdir --spec-file-pattern='chat-turn-spec'
=> Error requiring spec file ...chat-turn-spec.tsx: Cannot find module '../lib/chat-turn'
```

After the change:

```
xvfb-run -a ./node_modules/.bin/electron ./app --enable-logging --test --ozone-platform=x11 \
  --config-dir-path=/tmp/ms33/specdir2 --spec-file-pattern='ai-assistant/specs/'
=> 248 passing   (includes ChatTurn: 4 passing)

npm run lint:check                  => exit 0, no output
npx prettier --check <changed files> => All matched files use Prettier code style
npx tsc -p ./app --noEmit            => no errors (single pass)
```

## Concerns

- `.ai-code-lang` (10px) remains in `ai-assistant.less`; it sits in the `.ai-md-*` / `.ai-code-*` block that #37 deletes. The acceptance grep for sizes below 12px passes only once #37 lands.
- `lib/preferences.tsx:973` still has an inline `var(--accent-primary, #6366f1)` and `lib/composer-assist.tsx:190` still reads `✨ AI`. Both files belong to other tickets (#36).
- Spacing: the hover-only actions row sits in the gap to the next turn; its 20px buttons overflow the 16px gap by 2px on each side, so with actions visible they touch the edge of the next turn.

## Fix round 1

Review findings addressed in commit `fix(ai-assistant): sparkle launcher icon, footer takes no layout space, chip hover tint (#33)` plus the evidence commit.

1. **Launcher icon.** `chat-panel.tsx` now renders `<SVGIcons.Sparkle size={14} />` before `AI` (`SVGIcons` from `mailspring-component-kit`). Probe: `launcher: {"text":"AI","hasSvg":true,"fontSize":"14px"}` in all three themes; `after-light-launcher.png`. TC-12 corrected above.
2. **Turn spacing and streaming shift.** The footer was in flow (22px + margins), adding 16px to every turn with actions. It is now `position: absolute; top: 100%; height: 16px` inside a `position: relative` turn, takes no layout space, ignores the pointer (`pointer-events: none`) until the turn is hovered or focused, and its buttons are 20px. A streaming turn has no footer, so nothing moves when streaming ends. The comment in the LESS was rewritten to say this. Measured with `screenshot-harness.js` on the four-turn conversation, `.ai-bubble` box to next `.ai-bubble` box, and text range to text range:

   | Run | bubble to bubble | text to text | turn height minus bubble height |
   |---|---|---|---|
   | before (original code) | `[10, 36, 10]` | `[33, 57, 33]` | `[0, 26, 0, 26]` |
   | after, light | `[16, 16, 16]` | `[26, 25, 26]` | `[0, 0, 0, 0]` |
   | after, dark | `[16, 16, 16]` | `[26, 25, 26]` | `[0, 0, 0, 0]` |
   | after, taiga | `[16, 16, 16]` | `[26, 25, 26]` | `[0, 0, 0, 0]` |

   Bubble to bubble is the 16px gap; text to text is larger only because the user bubble has 8px of padding inside its tint. The turn box now equals its bubble (`turnHeightMinusBubbleHeight` all 0), so a turn does not grow when its actions appear. Round 1 measured turn boxes, which included the hidden footer, and missed the problem.
3. **Chip hover.** `.ai-quiet-chip:hover` now uses `color-mix(in srgb, @text-color 7%, @background-primary)`, the same tint as user bubbles. Not captured in a screenshot (the harness does not hover chips); verified by the compiled rule.
4. **Indigo in preferences.** `lib/preferences.tsx` "Advanced settings" summary: the inline `color: 'var(--accent-primary, #6366f1)'` is replaced by `className="ai-adv-summary"`; `ai-assistant.less` defines `.ai-adv-summary { color: @accent-primary; }`. That is the only change in the file. `grep -rn "#6366f1" app/internal_packages/ai-assistant` now returns nothing.
5. **Probe reproducible.** The probe is part of `screenshot-harness.js` and writes `<prefix>-probe.json` for every run; the `probe-after-light.txt` from round 1 is removed.

Evidence cleanup: the harness config now sets `core.workspace.mode: split` and `core.tutorial.seen`, so the panel sits next to the message list and the magenta dot (Mailspring's `div.tutorial-tip`) is gone (`tutorialTips: 0` in every probe). The fake thread now has `accountId`, `folders`, `labels` and `participants` so the split-mode thread toolbar renders. All before/after screenshots were retaken (light, dark, plus Taiga after); Darkside shots were dropped.

Commands:

```
npm run lint:check                                                  => exit 0, no output
npx tsc -p ./app --noEmit                                           => exit 0, no output
xvfb-run -a ./node_modules/.bin/electron ./app --enable-logging --test --ozone-platform=x11 \
  --config-dir-path=/tmp/ms33/specdir3 --spec-file-pattern='ai-assistant/specs/'
=> 248 passing (ChatTurn: 4 passing)
```
