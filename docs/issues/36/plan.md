# Issue #36: Composer AI menu, fix reply/rewrite defects, configurable prompts

Issue: https://github.com/AnsCodeLab/Mailspring/issues/36

## Scope

The composer AI button and menu: correctness of what is sent and replaced, menu UX, and per-command prompts editable in Preferences.

Out of scope: the chat panel (#33, #37) and the CLI provider list (#34).

## Files

- `app/internal_packages/ai-assistant/lib/composer-assist.tsx` (logic and markup)
- `lib/prompts.ts`: `buildReplyPrompt`, `buildRewritePrompt`, new exported `DEFAULT_COMPOSER_INSTRUCTIONS`
- `lib/config.ts`: `ai-assistant.composer.instructions.<key>` per command; `getComposerInstruction(key)` returning the trimmed custom text or the default
- `lib/preferences.tsx`: new "Composer commands" section
- New `styles/composer-assist.less`: move the `.composer-ai-assist` and `.ai-assist-menu` rules out of `ai-assistant.less` into it and restyle there (12px+ fonts, no emoji, no bounce animation)
- Specs: extend `specs/composer-assist-spec.ts`; new `specs/composer-prompts-spec.ts`

## Approach

1. **Body split.** One pure function `splitDraftBody(html) -> { own, quote, signature }`:
   - `signature`: existing `splitSignature` logic.
   - `quote`: everything from the first quoted-reply marker (`gmail_quote_attribution`, `div.gmail_quote`, `blockquote.gmail_quote`, as produced by `draft-factory.ts:245-283`) to the end, kept **byte-for-byte**.
   - `own`: the rest. After a command, the new body is `newOwn + quote + signature` in the original order.
2. **Draft a reply.** Load the draft's thread (`DatabaseStore.find(Thread, draft.threadId)`), then `loadThreadMessages(thread)` from `lib/thread-context.ts`, excluding drafts (the message whose id is the draft's, or `draft: true`). Use the most recent messages within the existing clip budget. The user's `own` text, if non-empty, becomes the instruction. Wrap thread content in the existing `=====BEGIN UNTRUSTED EMAIL CONTENT=====` delimiters in a `user` message. No thread (new message): fall back to drafting from the instruction alone. Replace only `own`.
3. **Rewrites keep formatting.** All rewrite commands (rewrite, shorter, longer, formal, casual, grammar) send `own` as HTML and ask for HTML back with the same fixed system rules grammar uses today (preserve tags/attributes, output only HTML, no fences). Sanitize the result with `SanitizeTransformer`. Strip a wrapping ``` fence if the model adds one. Remove the footer note.
4. **Selection.** Find how composer toolbar buttons access the Slate editor (search `Composer:ActionButton` consumers and the composer editor/`session` APIs). If a non-empty selection exists inside the editor, rewrite commands send only the selected fragment and replace only it via the editor API; otherwise use `own`. If the editor handle is unreachable from this extension point, stop and report back rather than hacking DOM ranges.
5. **Cancel.** Hold an `AbortController` per run and pass `signal` to `AIService.chat`. While busy the button reads `Cancel` and clicking it (or Escape in the composer) aborts; aborted runs change nothing and show no error dialog.
6. **Menu UX.** Button label `AI` (no emoji, keep `title`). Two groups with a divider: Write (Draft a reply, Suggest next line), Change (Rewrite, Make shorter, Make longer, More formal, More casual, Fix grammar). Keyboard: menu opens with focus on the first item, ArrowUp/Down move, Enter runs, Escape closes. `role="menu"`/`role="menuitem"`.
7. **Configurable instructions.**
   - `DEFAULT_COMPOSER_INSTRUCTIONS` holds today's instruction strings per key (`reply`, `rewrite`, `shorter`, `longer`, `formal`, `casual`, `grammar`, `nextline`).
   - Prompt builders take the instruction from `AIConfig.getComposerInstruction(key)`; fixed parts stay in code (sender line, output-only rule, HTML-preservation rule, no-em-dash rule, untrusted delimiters).
   - Preferences: section "Composer commands" listing each command label with a multi-line text field (placeholder = default text) and a "Reset" link that clears the custom value. Empty = default. Read at run time, so no restart.

## Tests (write first)

- `splitDraftBody`: reply body with attribution + blockquote + signature round-trips exactly; body without quote; quote-only body.
- Reply prompt uses thread messages (not the draft text) and the draft text as instruction; untrusted delimiters present; new message without thread works.
- Rewrite: quote and signature unchanged byte-for-byte after a stubbed AI response; paragraphs and a link survive (HTML mode).
- Custom instruction override reaches the user message; empty custom value falls back to the default.
- Cancel: aborted run leaves the body unchanged.
- Menu keyboard navigation (ArrowDown + Enter runs the second item).

## Verification

- Specs, `npm run lint:check`, `tsc`.
- Manual in the running app: reply to a real thread, run Draft a reply, Make shorter, Fix grammar; confirm the quoted original and signature are untouched; edit the Make shorter instruction in Preferences and confirm it changes the result; cancel a slow run. Record in `test-results.md` with screenshots.

## Open questions

- Selection support depends on editor access from `Composer:ActionButton` (step 4).

## Gate A: plan review (independent reviewer, Opus)

# Plan review: issue #36

Verdict: APPROVE WITH CHANGES

Required changes:
1. **Body split order.** The signature comes *before* the quote (signature-utils.ts:60-73; spec composer-assist-spec.ts:15). `newOwn + quote + signature` would move it below the quote. `mailspringSignatureRegex` is also greedy (regexp-utils.ts:216), so a quoted Mailspring email with its own `<signature>` gets swallowed. Fix: find the quote start with `RegExpUtils.nativeQuoteStartRegex()`. Look for the signature only before it. `own` = text before the signature or quote; `tail` = the rest, byte-for-byte; result = `newOwn + tail`. Update the spec at :14-19.
2. **Plaintext drafts.** These use a textarea (composer-view.tsx:186-197), and their quote has no gmail_quote marker (draft-factory.ts:252). HTML mode would write tags into the body and miss the quote. Specify text in/out, split at the attribution and `>` lines, no selection. Or turn rewrites off for plaintext.
3. **Step 4 can be built.** The editor is `props.session._mountedEditor` (draft-editing-session.ts:205, set at composer-view.tsx:207). Use `editor.value.selection`/`.fragment`. Get HTML with `ComposerSupport.Conversion.convertToHTML`. Replace with `editor.select(range).insertFragment(convertFromHTML(html).document)`. Take the selection snapshot on button mousedown and `preventDefault`. Fall back to `own` if the selection touches a quote node (`isQuoteNode`, base-block-plugins.tsx:507) or the signature block; Ctrl+A with the quote hidden selects it. Remove the open question.
4. **Reply prompt:**
   - (a) `ThreadMsg` has no id or draft fields (thread-context.ts:47-70). Add an opt-in drafts filter so the chat panel is unchanged.
   - (b) No total budget exists (prompts.ts:150). Name it: `AIConfig.getContextBudget()`, newest messages kept, output in date order.
   - (c) Define how the `reply` instruction and the user's own text combine.
5. **Escape the reply and next-line output.** Raw model text goes into HTML today (composer-assist.tsx:103, :139). Untrusted thread content could inject `<img>` or `<a>`, which the sanitizer allows (sanitize-transformer.ts:10,57). HTML-escape it first.
6. **Escape key.** It is bound to `core:pop-sheet` (keymaps/base.json:30), so handlers must `stopPropagation`. Abort on unmount. `suggestNextLine` needs `signal` (next-line.ts:4).

Suggestions:
1. Pass `instruction` into the builders, which keeps them pure.
2. Make the grammar default the non-HTML string.
3. Re-split the *current* body when the run finishes, so text typed meanwhile survives.
4. `.composer-ai-assist` has no rules to move. Move `.ai-assist-menu`, `.ai-assist-spinner` and `ai-assist-bounce` instead.
5. Judge whether `own` is empty by its text, not its HTML.

## Rulings on the review (binding for implementation)

All required changes adopted; suggestions 1-5 adopted.
- Split: quote start via `RegExpUtils.nativeQuoteStartRegex()`; signature searched only before it; `own` = text before signature/quote, `tail` = rest byte-for-byte; result `newOwn + tail`. Update the existing spec at `composer-assist-spec.ts:14-19`.
- Plaintext drafts: commands work in text mode (text in, text out), quote split at the attribution line and following `>` lines; selection not supported in plaintext.
- Selection via `props.session._mountedEditor` exactly as the review describes (snapshot on mousedown with `preventDefault`, convert with `ComposerSupport.Conversion`, fall back to `own` when the selection touches a quote node or the signature). The open question is closed.
- Reply: opt-in drafts filter on `loadThreadMessages` (chat panel unchanged); budget `AIConfig.getContextBudget()`, newest kept, emitted in date order; instruction = configured reply instruction, followed by `User's notes: <own text>` when own text is non-empty.
- HTML-escape model output before inserting for reply and next-line; rewrites go through sanitize as planned.
- Escape handlers `stopPropagation` (`core:pop-sheet`); abort on unmount; thread `signal` through `suggestNextLine`.
- Styles: **do not move** existing `.ai-assist-menu`/`.ai-assist-spinner` rules (#33 restyles them in place in `ai-assistant.less`). Put only rules for new markup (group divider, focused item, Cancel state) in new `styles/composer-assist.less`.
- Re-split the current body when a run finishes, so text typed during the run survives outside the replaced range; emptiness of `own` judged by text content.
