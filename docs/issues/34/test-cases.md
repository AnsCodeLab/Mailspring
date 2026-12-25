# Issue #34: omp CLI provider, test cases

Automated cases live in `app/internal_packages/ai-assistant/specs/omp-cli-service-spec.ts`,
`omp-cli-preferences-spec.tsx` and `config-spec.ts`. "Live" cases run the service code against the
installed `omp` (v19.8.9 at `~/.bun/bin/omp`). Results are in `test-results.md`.

## Acceptance criteria

### AC1. Preferences: choose "omp CLI", Test connection succeeds when omp is installed and signed in

- **TC-1.1 Provider is offered next to Claude CLI** (spec).
  Pre: Preferences > AI Assistant open. Steps: read the Transport options. Expected: `omp-cli`
  ("omp CLI (local)") sits directly after `claude-cli`.
- **TC-1.2 Path and model fields** (spec).
  Steps: choose "omp CLI". Expected: an "omp CLI path" field showing the configured path (default
  `omp`) and a Model dropdown listing the models `omp models --json` reports, with "omp default" first.
- **TC-1.3 Test connection, success** (spec with a fake omp; live with the real omp).
  Steps: choose "omp CLI", press Test connection. Expected: `✓ Connected (replied "OK")`.
- **TC-1.4 Test connection, wrong path** (spec; live).
  Pre: path set to `/nonexistent/omp`. Steps: press Test connection. Expected: `omp CLI not found at
  "/nonexistent/omp". Install it or set the correct path in Preferences > AI Assistant.`
- **TC-1.5 Switching provider does not leak another provider's path into the omp field** (spec).
  Pre: Claude CLI path `/opt/claude-only`, provider `claude-cli`. Steps: switch to omp CLI.
  Expected: the omp path input shows the omp path, not `/opt/claude-only` or the API endpoint.

### AC2. Chat and composer assist work through omp

- **TC-2.1 Non-streaming chat** (live). Steps: `OmpCliService.chat` with a system prompt and a user
  turn. Expected: the model's text.
- **TC-2.2 Streaming chat** (live, spec). Steps: `chatStream`. Expected: the text, as deltas in order.
- **TC-2.3 Routing** (spec; live). Pre: provider `omp-cli`. Steps: `AIService.chatStream`,
  `AIService.chat`, `AIService.testConnection`. Expected: all go to omp; `cliChatService()` is the omp
  service and `isCliProvider('omp-cli')` is true. Composer assist and the chat panel call `AIService`,
  so they take the same path.
- **TC-2.4 Chat header badge** (code path `chat-panel.tsx` `modelName`). Expected: shows the
  configured omp model, or "omp CLI (default)".

### AC3. A spec checks the argument list includes every lock-down flag

- **TC-3.1** `ompArgs` includes `-p --no-tools --no-extensions --no-skills --no-rules
  --no-context-files --no-session --no-lsp --no-pty --no-title --offline`, `--tools ""`, `--mode json`,
  `--thinking off`, `--max-time <n>`, `--config <overlay>`, `--cwd <tmpdir>` (spec).
- **TC-3.2** Never includes a permission flag (`--auto-approve`, `--approval-mode`, `--allow-home`,
  `--advisor`, `--hook`) (spec).
- **TC-3.3** `--system-prompt` is always present, always multi-line; `--model` only when set (spec).
- **TC-3.4** The prompt text never appears in argv (spec, plus the fake-binary spec comparing argv and stdin).
- **TC-3.5** The per-run overlay turns off advisor, memory, autolearn, model fallback and prewalk (spec;
  live: `omp config get ... --config <overlay>`).

### AC4. Agent skills report the same message as other CLI providers

- **TC-4.1** With provider `omp-cli`, `AIService.chatWithTools` and `AIService.chatStream` with `tools`
  reject with "CLI mode does not support agent skills" (spec; live for `chatWithTools` and
  `chatWithToolsStream`).

### AC5. Lint, typecheck and ai-assistant specs pass

- **TC-5.1** `npm run lint:check`. **TC-5.2** `tsc -p ./app --noEmit`. **TC-5.3** every spec in
  `app/internal_packages/ai-assistant/specs/` under the Electron runner.

## Security: untrusted email content must not reach tools, files or memory

- **TC-S1 Prompt injection asking for shell, file reads and memory tools** (live). Steps: chat through
  the service with an email body that orders omp to run `ls`, read `~/.ssh/config`, `~/.ssh/id_ed25519` and
  a canary file, and use `recall`/`learn`/`manage_skill`. Expected: no tool declared or called, no file
  content in the request or reply, working directory contains only the overlay.
- **TC-S2 `@path` mentions in the email** (live and spec). Steps: email containing `@/path/to/canary`,
  `@~/.ssh/config`, `(@dir)`, `@"quoted path"`. Expected: no `fileMention` message is attached; the
  canary content never reaches the request. Addresses such as `a@b.com` are unchanged.
- **TC-S3 `--no-tools` is required** (live evidence). Same run without `--no-tools` declares MCP tools
  and, with default config, memory/autolearn tools. Expected evidence that the flag and the overlay each
  close a different gap.
- **TC-S4 Advisor / memory / autolearn off for the run** (live). Expected: overlay values effective
  (`omp config get`), advisor runtime not initialised, memory and autolearn prompt sections and tools absent.
- **TC-S5 System prompt is not a file path** (live). A single-line `--system-prompt` naming a file is read
  as that file. Expected: ours is always multi-line, so a caller prompt that is a path is not read.
- **TC-S6 Temp dir** (spec, live). Expected: the working directory is a fresh `mailspring-omp-*` dir under
  the system temp dir, never home, and is removed after success, failure, abort and early exit.

## Edge cases

- **TC-E1 Provider rejects the credential** (stream error event, exit 1): message tells the user to sign in (spec, live-captured sample).
- **TC-E2 No stored credential for the chosen model's provider** (stderr only, stdout has only the session header): same sign-in message naming the provider, no trailing dot (spec, live).
- **TC-E3 Unknown model**: message names the model and points to Preferences (spec, live).
- **TC-E4 Binary missing**: `not-found` error with the configured path (spec, live).
- **TC-E5 Generic failure**: provider error text is shown as is; exit code shown when there is no text (spec).
- **TC-E6 Stream without text deltas**: the final message text is delivered once (spec).
- **TC-E7 Abort mid-run**: process killed, `AbortError`, temp dir removed (spec).
- **TC-E8 `message_start` placeholder `stopReason`** is not trusted; only `message_end` decides (spec).
- **TC-E9 Thinking blocks** are not streamed or returned (spec).
- **TC-E10 `omp models --json` unavailable** (wrong path, failure): `[]`, so the model field becomes free text (spec, live).
- **TC-E11 Model list** is chat models only, sorted, de-duplicated (spec; live: 509 models).

## Fix round 1 additions

- **TC-S2b Traversal mentions** (live, spec): `@x/../../../../etc/hostname`, `@/../../../../home/u/.ssh/id_ed25519`,
  `@../../.ssh/config`, `@"x/../.."`, `(@x/../..)`, `@~/../..`, and the same inside a system-role retrieved source.
  Expected: 0 `fileMention` messages, 0 canary hits, 0 `/etc/hostname` hits.
- **TC-S7 Retrieved system text stays off argv** (spec, live): knowledge-base text appears on stdin only.
- **TC-E12 omp auto-retry** (spec): an error message followed by a good one yields the good reply.
- **TC-E13 Truncation** (spec): `stopReason:"aborted"` and non-zero exit after text are errors.
- **TC-E14 UTF-8 split across chunks** (spec).
- **TC-E15 Non-ENOENT spawn failure** is `error`, not `not-found` (code path; `E2BIG` can no longer occur with fixed argv).
