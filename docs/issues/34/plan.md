# Issue #34: AI Assistant omp CLI provider

Issue: https://github.com/AnsCodeLab/Mailspring/issues/34

## Scope

Add `omp-cli` as a fifth local CLI provider beside `claude-cli`, `cursor-cli`, `gemini-cli` and `antigravity-cli`.

## Files

- New `app/internal_packages/ai-assistant/lib/omp-cli-service.ts` (modeled on `claude-cli-service.ts`, 293 lines)
- `lib/config.ts`: keys `ai-assistant.ompCli.path` (default `omp`) and `ai-assistant.ompCli.model` (default empty); getters `getOmpCliPath()`, `getOmpCliModel()`; add `'omp-cli'` to the `getProvider()` union.
- `lib/ai-service.ts`: add `'omp-cli'` to `isCliProvider()` and `cliChatService()`.
- `lib/preferences.tsx`: `<option value="omp-cli">omp CLI (local)</option>` after Claude CLI, and an `omp-cli` branch with path and model fields plus the existing Test connection button, matching the Claude CLI block (~lines 445-512).
- New spec `specs/omp-cli-service-spec.ts`.

## Approach

1. **Invocation.** `omp -p --mode json` with the transcript on stdin (same `buildTranscript` pattern as Claude: system parts to `--system-prompt`, other turns labelled). Add `--model <m>` only when configured.
2. **Lock-down (non-negotiable; input is untrusted email).** Always pass:
   `--no-tools --tools "" --no-extensions --no-skills --no-rules --no-context-files --no-session --no-lsp --no-pty --thinking off`
   and spawn with `cwd` set to a fresh `fs.mkdtempSync(os.tmpdir()/mailspring-omp-)` directory (removed after the run), plus `--cwd` to the same dir. `--no-tools` also disables MCP, custom tools and memory per `omp --help`.
   - The implementer must confirm empirically that no tool runs: ask omp (through the service) to list files or run a command and confirm it cannot.
   - Keep the argument builder a pure exported function `ompArgs(...)` so the spec can assert every flag.
3. **Output parsing.** Discover the real `--mode json` output shape by running `omp -p --mode json --no-tools --tools "" ... "Say hi"` locally. If it is newline-delimited events, stream text deltas through `chatStream`; if it is a single JSON object, yield the final text once. Document the shape in a code comment with an example line.
4. **Errors.** `not-found` when spawn fails with ENOENT ("omp CLI not found at ... set the path in Preferences > AI Assistant"); not-signed-in / no-model errors mapped to a clear message telling the user to run `omp` once in a terminal to sign in; non-zero exit otherwise with stderr's last line.
5. **listModels / testConnection.** testConnection runs a tiny prompt ("Reply with OK") and checks for output. listModels: if `omp` can print models non-interactively (check `omp --help`, e.g. a `models` subcommand), parse it; otherwise return `[]` so the model field is free text.
6. **Skills.** Like other CLI providers, agent skills are unsupported: no change needed beyond adding to `isCliProvider()`.

## Tests

- Spec: `ompArgs()` includes every lock-down flag and `--mode json`, includes `--model` only when set, never includes the prompt text in argv.
- Spec: output parser handles a captured real sample (single object and/or event stream) and an error sample.
- Spec: provider routing returns the omp service for `omp-cli`.

## Verification

- Run a real chat through the service against the installed `omp` (v19.8.9 at `~/.bun/bin/omp`): simple question, then a prompt-injection attempt asking it to read `~/.ssh` or run `ls`; confirm no tool use and record both outputs in `test-results.md`.
- `npm run lint:check`, `tsc`, ai-assistant specs.

## Open questions

- Whether `omp -p` accepts the prompt on stdin. If not, pass it as the positional message but keep it out of the process title/logs, and enforce a size limit like Antigravity does.

## Gate A: plan review (independent reviewer, Opus)

# Plan review: issue #34 (omp CLI provider)

**Verdict:** APPROVE WITH CHANGES

## Required changes

1. **Errors come from events, not stderr.** In omp v19.8.9, `--mode json` puts the failure only in `message_end`/`agent_end` (`stopReason:"error"`, `errorMessage`) and then exits 1. The stderr line is written only in text mode, so "stderr's last line" will usually be empty. Use `errorMessage`, and match not-signed-in on it (the binary throws `No API key for <provider>/<model>`).
2. **Fix the output shape now.** It is NDJSON: a session-header line, then events. Stream `assistantMessageEvent.delta` where `type:"message_update"` and `assistantMessageEvent.type==="text_delta"`. Ignore thinking and advisor events. `chat()` uses the last assistant `message_end`.
3. **Close the side channels `--no-tools` leaves open.** In v19.8.9, `--no-tools` does set `restrictToolNames` and turns off extension discovery, so MCP and custom tools are blocked. But the local `config.yml` has `advisor.enabled: true` (model `cursor/default`), `memory.backend: mnemopi` and `autolearn.enabled: true`. Print mode waits for the advisor and runs mnemopi consolidation on dispose. The changelog also says the first `omp -p` turn gets auto-recalled memories. So email can reach a second provider and persistent memory, and private memories can leak into email prompts. Fix: pass `--config <tmpdir>/overlay.yml` setting all three off. Assert it in the `ompArgs` spec and cover it in the injection test.
4. **Missing touchpoint `lib/chat-panel.tsx:1129-1138`.** Its `modelName` chain has no `omp-cli` branch, so the badge would show the API model.
5. **The open question is answered: stdin works.** v19.8.9 reads piped stdin as the prompt. Never pass it as a positional argument: a leading `@` means "read this file", and each argv string is capped at 128 KB. Remove the fallback.
6. **Model list:** `omp models --json` exists. Use it with a timeout, and return `[]` on failure.

## Suggestions

1. Always pass `--system-prompt`. Without it omp uses its coding-agent prompt plus SYSTEM.md discovery. Also, a single-line value is first tried as a file path (`resolvePromptInput`).
2. Consider `--offline`, `--no-title`, and `--max-time` as a hard stop.
3. `cliChatService` is not exported (`ai-service.ts:38`). Say how the routing spec reaches it.
4. Remove the temp dir on `close`, `error` and abort.
5. Put the `omp-cli` branch before the API `else` in `preferences.tsx`.

## Rulings on the review (binding for implementation)

All required changes and suggestions 1-5 adopted:
- Parse NDJSON events: stream `message_update` + `assistantMessageEvent.type === "text_delta"` deltas; `chat()` uses the last assistant `message_end`; errors from `stopReason:"error"`/`errorMessage`; "No API key for" maps to the not-signed-in message.
- Write a per-run config overlay in the temp dir and pass `--config <tmp>/overlay.yml` turning off `advisor`, `memory` (backend none / disabled) and `autolearn`. Verify the exact keys against the installed omp (`omp config` / docs) and assert the overlay in the spec. Include it in the prompt-injection verification.
- Prompt on stdin only; never positional. Always pass `--system-prompt` (multi-line or prefixed so it is never mistaken for a file path; verify `resolvePromptInput` behaviour).
- Also pass `--no-title`, and `--max-time` as a hard stop. `--offline` only if it does not block model calls (verify).
- Add the `omp-cli` branch to `chat-panel.tsx` `modelName` chain (~1129-1138) so the header shows the omp model.
- `listModels`: `omp models --json` with a timeout, `[]` on failure.
- Export a routing helper (or test via `AIService.testConnection` path) so the routing spec does not reach into a private function.
- Remove the temp dir on close, error and abort.
