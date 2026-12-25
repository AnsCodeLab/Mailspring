# Issue #36 test results

Branch `issue-36-composer-assist-prompts`. Test IDs refer to `test-cases.md`.

## Automated

All commands run from the worktree root.

| Check | Command | Result |
|---|---|---|
| ai-assistant specs (whole package) | `xvfb-run -a node scripts/test.js --test --ozone-platform=x11 --no-sandbox --disable-gpu --config-dir-path=/tmp/ms36/cfg3 --spec-file-pattern='ai-assistant/specs/'` | `306 passing`, 0 failing |
| New/changed spec files only | same, `--spec-file-pattern='ai-assistant/specs/composer-'` | `62 passing`, 0 failing |
| Lint | `npm run lint:check` | no output, exit 0 |
| Typecheck | `npx tsc -p app/tsconfig.json --noEmit` | no output, exit 0 |

(`--no-sandbox --disable-gpu` and a private `--config-dir-path` are needed to run the Electron spec runner headless next to other agents' runs. The `app/mailsync*` engine files are gitignored and were provided from `Mailspring-merge`.)

Specs were written together with the implementation, not run red first; each behaviour below is asserted by a spec that fails if the behaviour is removed.

| ID | Spec |
|---|---|
| D1, D1b, D1c, D1d | `composer-assist-spec.ts` "Draft a reply" (thread messages not the draft, notes, no-thread, escaped output); `composer-prompts-spec.ts` "buildReplyPrompt thread handling" (delimiters, budget, order, newest kept); `thread-context-spec.ts` (drafts excluded only on request) |
| D2, D2b, D2c, D2d, D2e, D2f | `composer-assist-spec.ts` "splitDraftBody" (reply, signature before quote, quote-only, quoted signature, nested/wrapping divs, default-font wrapper, plaintext incl. soft-wrapped attribution); "rewrite commands" (tail byte-for-byte, quote never sent, re-split after the answer); "plaintext drafts" |
| D3, D3b | "rewrite commands" (HTML in/out, link survives, fence stripped, plain answer keeps line breaks, script removed); "opens a menu..." (no footer note) |
| D4, D4b, D4c | `composer-selection-spec.ts` (selection captured as HTML, collapsed ignored, quote and attribution ignored, edge at next block start trimmed, replace only the selection, nothing replaced when text changed); "rewrite commands" (only the selection is sent) |
| D5, D5b, D5c | "cancelling a running command" (Cancel label, click aborts, Escape aborts and is consumed, unmount aborts, no error dialog, nothing applied); "rewrite commands" (AbortError, empty-text refusal without a model call) |
| U1, U2, U3 | `AIComposerAssist menu` (label, roles, two groups and separator, first item focused, ArrowUp/Down wrap, Enter runs, Escape closes and is consumed, closed menu ignores keys) |
| C1-C4 | `composer-prompts-spec.ts` (defaults for all 8 commands, trimmed override, blank means default, override reaches the user message, fixed rules kept) |

## Manual, running app

Real Electron app (`--dev`), throwaway config dir, one fake IMAP account, a thread `Friday dinner` with one received message inserted into the throwaway database, API provider pointed at a local stub (`manual/stub-server.js`, OpenAI-style SSE, logs every request). Driven with Playwright (`manual/drive.js`, `manual/scenario.js`; fixture in `manual/fixture.py`). The real `~/.config/Mailspring` was not touched. The full output of the final run is `manual/scenario-output.log`; screenshots are in `screenshots/`.

Run: `./manual/reset.sh && xvfb-run -a node manual/drive.js manual/scenario.js` (paths are the /tmp/ms36 ones used here).

| ID | What happened | Result |
|---|---|---|
| U1 | Button text `AI`, title `AI assist` | PASS |
| U2 | `role=menu`, 8 `menuitem`s, groups `Write` and `Change`, 1 separator, no footer note ([01](screenshots/01-menu-open.png)) | PASS |
| U3 | Focus on `Draft a reply` after open; ArrowDown to `Suggest next line`; End to `Fix grammar` ([02](screenshots/02-menu-keyboard-end.png)); Escape closed the menu and the composer window stayed open; Enter ran the focused item in the next steps | PASS |
| D1 | Reply draft, user typed `say yes, after 5pm`, ran `Draft a reply` with Enter. Request: user message 1 holds `=====BEGIN UNTRUSTED EMAIL CONTENT=====`, `Bob Jones (2026-01-01): Hi, can you come to dinner on Friday at 6pm?...`, `=====END...`; user message 2 `INSTRUCTION: Write an appropriate reply.` plus `User's notes: say yes, after 5pm`. The draft text is not in the thread block. Body became the stub's reply ([03](screenshots/03-after-draft-reply.png)) | PASS |
| D2 | After `Draft a reply`, `Make shorter`, `Fix grammar` and `Suggest next line`: everything from the signature on (signature div, attribution, quote) identical to the body before the command (`tail byte-identical: true` for all four). The requests never contained `Sent from` or the quoted text (`request contained quote/signature text: false`) | PASS |
| D3 | `Make shorter` request carried `<div>First <strong>paragraph</strong> to recieve</div><div>Second paragraph with a <a href=...>link</a> wrold</div>`; the result kept both paragraphs, `<strong>` and the link ([04](screenshots/04-after-make-shorter.png)). `Fix grammar` fixed `recieve`/`wrold` and kept the markup | PASS |
| D4 | Triple-clicked the second paragraph, opened the menu ([05](screenshots/05-selection-menu-open.png)), `Make shorter`. Request carried only `<div>Second paragraph with a <a ...>link</a> wrold</div>`; the result changed only that paragraph (`Second para with...`), first paragraph untouched, tail identical ([06](screenshots/06-after-selection-shorter.png)). The triple click ends at the start of the next block; this run exposed it and the selection edge trimming now covers it (`composer-selection-spec.ts`) | PASS |
| D4b | Selection touching the quote or signature: covered by `composer-selection-spec.ts`; not run in the app (the quote is hidden behind the `...` toggle) | spec only |
| D5 | Slow stub (30 s). Busy button read `Cancel` ([07](screenshots/07-busy-cancel-button.png)). Clicking it: label back to `AI`, body unchanged, 0 error dialogs. Second run cancelled with Escape: same, composer window still open | PASS |
| C5 | Preferences > AI Assistant > Composer commands lists 8 commands with the default text as placeholder ([08](screenshots/08-prefs-composer-commands.png)); typing a value stored `ai-assistant.composer.instructions.shorter` ([09](screenshots/09-prefs-edited.png)); `Reset to default` removed the key and emptied the field ([10](screenshots/10-prefs-after-reset.png)) | PASS |
| C6 | With the composer already open, after the edit above `Make shorter` sent `SHORT-CUSTOM: cut it to one word.` instead of the default instruction and the body became the stub's `CUSTOM-RESULT`, no restart | PASS |

Not verified: a real model's output quality (the stub answers deterministically); `Make longer`, `More formal`, `More casual` and `Rewrite` in the app (same code path as `Make shorter`, covered by specs); D4c in the app (spec covers the replace guard); a plaintext draft in the app (spec only).

## Findings during manual testing

- The editor serializes the signature as `<div><signature>...</signature></div>`. Splitting at `<signature` left that div's opening tag in the text sent to the model. The split now moves the opening divs into the preserved tail (`splitDraftBody` specs for single and nested divs).
- The serialized quote is `<div class="gmail_quote_attribution">` plus `<blockquote spellcheck="false">`, without a `gmail_quote` class on the blockquote; the attribution marker is what `nativeQuoteStartRegex` finds, so the split still starts at the attribution.
- Triple-click and shift-selection down a line end at offset 0 of the next block; edges are trimmed so the next block (often the signature) does not count as selected.

## Rebase onto master

Rebased onto `origin/master` (`ed016bbe5`, with #33 chat panel restyle and #34 omp provider). The rebase had no conflicts.

- **Styles:** #33 restyled `.ai-assist-menu` / `.ai-assist-spinner` in `ai-assistant.less` (items at `@font-size`, static dots, no bounce animation). `composer-assist.less` only adds the group divider, the focused item and the Cancel colour. Its rules now use `@accent-primary` like #33 and set no animation or transition. Its own font sizes are 12px (note, reset link) and 13px (textarea), none below 12px. Computed item font size in the app: 14px; computed `animation-name` on the Cancel-state dots: `none`.
- **Checks after the rebase:**
  - ai-assistant specs (same command as above): `379 passing`, 0 failing (the package now also holds #33/#34 specs).
  - `npm run lint:check`: no output, exit 0.
  - `npx tsc -p app/tsconfig.json --noEmit`: no output, exit 0.
- **Menu in the running app (`THEME=ui-light|ui-dark`, same harness, `manual/menushot.js`):** keyboard focus highlight on the second item, divider between the groups.
  - Light: [menu](screenshots/11-rebase-menu-ui-light.png), [Cancel state](screenshots/11-rebase-menu-ui-light-busy.png)
  - Dark: [menu](screenshots/11-rebase-menu-ui-dark.png), [Cancel state](screenshots/11-rebase-menu-ui-dark-busy.png)

## Fix round 1

Review findings 1-7 fixed. Checks after the fixes: ai-assistant specs `407 passing`, 0 failing (same command as above); `npm run lint:check` and `npx tsc -p app/tsconfig.json --noEmit` print nothing, exit 0.

| # | Fix | Evidence |
|---|---|---|
| 1 | Plaintext split skips the blank line between the attribution and the first `>` line, and treats a `---------- Forwarded Message ---------` header block as the start of the preserved tail. Spec fixtures are now generated by the real `DraftFactory.quotedReplyBody` plus `wrapPlaintext`; forward fixture follows the factory template | `composer-assist-spec.ts` "plaintext": real reply splits at the attribution, reply with no typed text has empty own, forward header, soft-wrapped attribution; "plaintext drafts": the attribution is never sent, quote-only draft is refused without a model call |
| 2 | Edge whitespace is trimmed out of the selection. The result is put into the blocks the user selected (a word stays in its list item; whole items are replaced in place, so items stay items); when block counts differ the result is merged into the first block and the other selected text is removed | `composer-selection-spec.ts` "structure": trailing/leading space kept, word in a list item (1 `<ul>`), two whole items (3 `<li>`, 1 `<ul>`), differing counts, one-step undo restores the document. In the app: [12](screenshots/12-list-selection-word.png) (selected `one` -> `item ONE`, request held only `<ul><li><div>one</div></li></ul>`), [13](screenshots/13-list-selection-items.png) (two items selected, two items back, one `<ul>`) |
| 3 | Focus returns to the editor (button for plaintext) as soon as a command is chosen, so the key event starts inside the composer; with nothing focused Escape is still taken while a run is busy, and Escape from outside the composer is left alone | Specs: focus stays in the composer after a run starts, Escape without any click aborts and is consumed, Escape with nothing focused cancels, Escape from an unrelated input does not. In the app: `focus before Escape: DIV.` (the editor), Escape cancelled, composer window stayed open, body unchanged, 0 dialogs (`manual/scenario-output-round1.log`) |
| 4 | Rewrite and selection output goes through the sanitizer and then `restrictMarkupToInput`: only elements and attributes the input had (plus plain formatting) survive. No new images or links (text kept), no form controls, no blockquote unless the input had one, no signature or `gmail_quote` markup; an input link keeps its exact href. The rewrite prompt says the text is data, not instructions and not to add images, links, forms or quoted blocks | `composer-markup-spec.ts` (new link, new image, handlers/styles/classes, form controls, blockquote, quote classes, input link and image kept); `composer-assist-spec.ts` (`<img src=https://...>` with `onerror`, new `<a>`, `<blockquote>`, form, `<signature>` all stripped; existing link survives; same for a selection result); `composer-prompts-spec.ts` (data rule in both modes) |
| 5 | A top-level `<blockquote>` is the quote start when no `gmail_quote` marker exists | `splitDraftBody` spec "top-level blockquote ... attribution is gone" |
| 6 | If the user's own text changed (compared as text, so the editor re-serializing markup does not count) while a rewrite or reply ran, nothing is replaced and the dialog says so | specs for rewrite and reply, plus "not fooled by the editor re-serializing the same text" |
| 7 | No sniffing: a rewrite of an HTML draft reads the answer as HTML once; reply and next-line text is escaped once; plaintext answers are text | specs: `Q&amp;A` stays single-escaped in a rewrite; reply keeps `<bob@example.com>` as `&lt;bob@example.com&gt;`; plaintext rewrite keeps `<bob@example.com>` literally |

Consequence of 7: a model that answers an HTML-draft rewrite with plain text and bare line breaks loses those breaks (they are whitespace in HTML). The prompt asks for HTML.

Playwright run (`manual/scenario.js`, dark theme, final output in `manual/scenario-output-round1.log`): tails byte-identical for Draft a reply, Make shorter, Fix grammar, Suggest next line and the paragraph selection; Cancel by click and by Escape unchanged; custom instruction and Reset as before.

## Fix round 2

Checks: ai-assistant specs `420 passing`, 0 failing (same command as above); `npm run lint:check` and `npx tsc -p app/tsconfig.json --noEmit` print nothing, exit 0.

| # | Fix | Evidence |
|---|---|---|
| N1 | When the model returns a different number of blocks than were selected, the first min(n, m) selected blocks are replaced in place; extra result blocks become new siblings after the last selected block (a copy of its wrapper chain, so a list gets a new `list_item`); surplus selected blocks are removed together with ancestors left empty. If the selection ends mid-block, the extra result blocks are merged into that last block so the text after the selection stays behind the result | `composer-selection-spec.ts` (real app list shape `<li><div>text</div></li>`): three paragraphs to two, one to two, `One` / blank / `Two` to two, three list items to two (1 `<ul>`, 2 `<li>`, no empty bullet), two to four items (4 `<li>` in 1 `<ul>`), mid-block selection with a two-block result, empty result. The old spec that pinned the merge is replaced. In the app: [14](screenshots/14-list-three-to-two.png) three items selected, shorten returns two, two bullets remain; [15](screenshots/15-paragraphs-three-to-two.png) three paragraphs to two (`LIST3`/`PARAS` in `manual/scenario-output-round2.log`) |
| N2 | A rewrite answer with no elements is plain text: blank lines become `<div>` paragraphs and single newlines `<br/>`, entities left as they are | spec "keeps paragraphs and line breaks when the model answers in plain text"; `Q&amp;A` spec now expects `<div>Q&amp;A, 5 &lt; 6</div>` |
| a | The bare-`<blockquote>` quote start applies only to drafts with `replyToHeaderMessageId` or `forwardedHeaderMessageId` | specs: blockquote in a new message stays in the user's text and is sent; in a reply it is the quote and is not sent |
| b | Plaintext forward header matches only the factory line `---------- <localized Forwarded Message> ---------` | spec: `----- Notes -----` stays in the user's text |
| c | `htmlToText` decodes numeric (`&#x27;`, `&#39;`) and named entities in one pass | specs: notes reach the model as `I'll come & bring Tom's "gift" <3`; an apostrophe re-encoded by the editor does not trigger the "changed" check |

Playwright (dark theme, `manual/scenario-output-round2.log`): all earlier checks unchanged (tails byte-identical, cancel by click and Escape, list word and two-item selections, Preferences); new `LIST3` (`item one/two/three` shortened to two items) and `PARAS` (three paragraphs to two).

## Rebase onto master (after #37)

Rebased onto `origin/master` (`e36314e28`, with #37 rich chat replies). The rebase had no conflicts: #37's `prompts.ts` formatting section sits in `buildChatPrompt`, away from the composer builders.

The worktree now has its own `app/node_modules` (copied from `Mailspring-merge`, plus `marked` and `highlight.js` installed with `--no-save`, nothing tracked changed).

- ai-assistant specs (same command as above): `536 passing`, 0 failing (the package now also holds #33, #34 and #37 specs).
- `npx tsc -p app/tsconfig.json --noEmit`: no output, exit 0.
- `npm run lint:check`: no output, exit 0.
