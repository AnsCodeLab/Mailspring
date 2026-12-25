# Issue #36 test cases

Draft used unless stated: a reply draft whose body is the user's text, a blank line, the Mailspring signature, then the quoted original (`div.gmail_quote_attribution` + `blockquote.gmail_quote`).

Layer: **S** = Jasmine spec (stubbed `AIService`), **M** = manual in the running app against a local stub HTTP server.

## Defects

| ID | Layer | Scenario | Steps | Expected |
|---|---|---|---|---|
| D1 | S, M | Draft a reply reads the thread | Reply draft in a thread of 2 received messages and the draft itself; run Draft a reply with the draft text "say yes" | Model receives the received messages (not the draft) inside `=====BEGIN/END UNTRUSTED EMAIL CONTENT=====` in a `user` message; the draft text arrives as `User's notes: say yes`; the unsent draft is not in the thread block |
| D1b | S | New message, no thread | Draft without `threadId`, text "ask about the invoice" | No thread block, no thread lookup; the notes still reach the model; the body becomes the model's text |
| D1c | S | Thread longer than the budget | Messages totalling more than `contextBudget` | Newest messages kept, emitted oldest first; the newest is kept even if it alone exceeds the budget |
| D1d | S | Reply output is escaped | Model answers `Sure <img src="https://evil.test/p.png"> & thanks` | Body holds `&lt;img ...&gt;`, no `<img` |
| D2 | S, M | Quote and signature survive a rewrite | Run Make shorter on the reply draft | Everything from the signature on (signature, attribution, blockquote) is byte-for-byte the original; the quoted text is never sent to the model |
| D2b | S | Signature inside the quoted original | Quote that itself contains `<signature ...>` | It stays in the tail; `own` is only the user's text |
| D2c | S | Signature order | Body `own + signature + quote` | The result keeps `new own + <br/> + signature + quote` (signature stays above the quote) |
| D2d | S | Default-font wrapper | Body wrapped in `<div style="font-family: ...;">` | The wrapper stays around the whole result |
| D2e | S | Edits during the run | Quote edited while the model works | The finished result is built from the current body, so those edits survive |
| D2f | S | Plaintext draft | Plaintext reply with `> ` quote under "On ... wrote:" | Text in, text out; attribution and `>` lines unchanged, also when the attribution is soft-wrapped |
| D3 | S, M | Formatting survives | Draft with two paragraphs, a bold word and a link; run Rewrite / Make shorter / Fix grammar | Model receives HTML; paragraph, bold and link tags come back; fenced output is unwrapped; `<script>` is removed by the sanitizer; plain-text answers keep line breaks (escaped) |
| D3b | S | Footer note gone | Open the menu | No "Rewrite commands output plain text" note |
| D4 | S, M | Selection | Select one sentence of the draft, run Make shorter | Only the selected fragment is sent and replaced; the rest, quote and signature unchanged |
| D4b | M | Selection touching the quote or signature | Ctrl+A (quote hidden/shown), run a rewrite | Falls back to the whole own text; quote and signature unchanged |
| D4c | M | Selection changed during the run | Edit the selected text while the model works | Nothing replaced; an error dialog explains why |
| D5 | S, M | Cancel | Start a command with a slow model; click Cancel; repeat with Escape | The request is aborted (signal), the body is unchanged, no error dialog, button back to `AI`; Escape does not close the composer |
| D5b | S | Unmount | Close the composer while a command runs | The request is aborted; nothing applied |
| D5c | S | Empty own text | Run Make shorter on a draft with only quote and signature | Error dialog "There is no text to change", no model call |

## UI

| ID | Layer | Scenario | Expected |
|---|---|---|---|
| U1 | S, M | Label | Button reads `AI`, no emoji; `title` present |
| U2 | S, M | Groups | Menu has role `menu`; group Write (Draft a reply, Suggest next line), separator, group Change (Rewrite, Make shorter, Make longer, More formal, More casual, Fix grammar); items have role `menuitem` |
| U3 | S, M | Keyboard | Opening focuses the first item; ArrowDown/ArrowUp move (wrapping), Home/End jump, Enter runs the focused item, Escape closes the menu without closing the composer, Tab closes |

## Configurable instructions

| ID | Layer | Scenario | Expected |
|---|---|---|---|
| C1 | S | Defaults | `getComposerInstruction(k)` returns today's text for all 8 commands |
| C2 | S | Override | A stored value (trimmed) is returned |
| C3 | S | Blank means default | Empty and whitespace-only values return the default |
| C4 | S | Override reaches the model | Custom instruction appears in the user message of rewrite / reply / next-line prompts, the default does not; fixed rules (output only, HTML preservation, no em dash, sender line, untrusted delimiters) remain |
| C5 | M | Preferences | AI Assistant > Composer commands lists 8 commands with default text as placeholder; typing stores the value; Reset to default clears it |
| C6 | M | No restart | Edit Make shorter in Preferences, run it in an open composer: the new instruction is what the stub server receives |
