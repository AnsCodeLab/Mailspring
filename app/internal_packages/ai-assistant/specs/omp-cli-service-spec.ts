import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  OmpCliService,
  OmpCliError,
  buildTranscript,
  ompArgs,
  ompOverlay,
  OMP_SYSTEM_PROMPT,
  parseEventLine,
  textDelta,
  assistantReply,
  eventFailure,
  resultError,
  stderrSummary,
  failureFromExit,
  parseModelsOutput,
  neutralizeFileMentions,
} from '../lib/omp-cli-service';
import { AIService, isCliProvider, cliChatService } from '../lib/ai-service';
import { AIConfig } from '../lib/config';

// Captured from `omp -p --mode json` (v19.8.9), trimmed to the fields the parser reads.
const SUCCESS_STREAM = [
  { type: 'session', version: 3, id: '01a2aaa7-0ec2-77c7-9e63-22a607d42b30', cwd: '/tmp/omp34' },
  { type: 'agent_start' },
  { type: 'turn_start' },
  { type: 'message_start', message: { role: 'user', content: [{ type: 'text', text: 'hi\n' }] } },
  { type: 'message_end', message: { role: 'user', content: [{ type: 'text', text: 'hi\n' }] } },
  {
    type: 'message_start',
    message: { role: 'assistant', content: [], stopReason: 'stop', provider: 'anthropic' },
  },
  { type: 'message_update', assistantMessageEvent: { type: 'text_start', contentIndex: 0 } },
  {
    type: 'message_update',
    assistantMessageEvent: { type: 'thinking_delta', contentIndex: 0, delta: 'hmm' },
  },
  {
    type: 'message_update',
    assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'Hel' },
  },
  {
    type: 'message_update',
    assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'lo' },
  },
  { type: 'message_update', assistantMessageEvent: { type: 'text_end', content: 'Hello' } },
  {
    type: 'message_end',
    message: {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '' },
        { type: 'text', text: 'Hello' },
      ],
      stopReason: 'stop',
    },
  },
  { type: 'notice', level: 'info', message: 'Prewalk: nothing to switch.', source: 'prewalk' },
  { type: 'turn_end', message: { role: 'assistant', stopReason: 'stop' }, toolResults: [] },
  { type: 'agent_end', isTerminal: true, yielded: true },
]
  .map((e) => JSON.stringify(e))
  .join('\n');

// Provider rejected the credential: the failure is only in the events, the process exits 1.
const AUTH_FAILURE_STREAM = [
  { type: 'session', version: 3, id: 'x', cwd: '/tmp/omp34' },
  { type: 'agent_start' },
  {
    type: 'message_start',
    message: {
      role: 'assistant',
      content: [],
      stopReason: 'error',
      errorMessage: '401 {"error":{"type":"authentication_error","message":"invalid x-api-key"}}',
    },
  },
  {
    type: 'message_end',
    message: {
      role: 'assistant',
      content: [],
      stopReason: 'error',
      errorStatus: 401,
      errorMessage: '401 {"error":{"type":"authentication_error","message":"invalid x-api-key"}}',
    },
  },
  { type: 'agent_end', isTerminal: true, yielded: true },
]
  .map((e) => JSON.stringify(e))
  .join('\n');

const OVERLOADED_STREAM = [
  {
    type: 'message_end',
    message: {
      role: 'assistant',
      content: [],
      stopReason: 'error',
      errorMessage: 'Overloaded, try again shortly.',
    },
  },
]
  .map((e) => JSON.stringify(e))
  .join('\n');

// Captured stderr when the chosen model's provider has no stored credential (stdout holds only
// the session header, exit code 1). The stack frames after the first lines are trimmed.
const NO_API_KEY_STDERR = [
  'Warning: prewalk disabled - no API key for openai/gpt-5.2',
  '15188 |       }',
  '15193 |         throw new Zr(`No API key found for ${C.provider}.',
  '                            ^',
  'error: No API key found for openai.',
  '',
  'Use /login, set an API key environment variable, or create /home/u/.omp/agent/agent.db',
  '      at #eo (/$bunfs/root/chunks/packages/coding-agent/src/cli.js:15193:21)',
].join('\n');

const MODEL_NOT_FOUND_STDERR =
  'Model "nosuchmodel-xyz" not found\n\nRun `omp models find <pattern>` to search, or `omp models` to list all.\n';

const PARTIAL_DELTA_LINE = JSON.stringify({
  type: 'message_update',
  assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'Partial ' },
});

// What omp prints when it is terminated mid-reply.
const ABORTED_LINE = JSON.stringify({
  type: 'message_end',
  message: {
    role: 'assistant',
    content: [{ type: 'text', text: 'Partial ' }],
    stopReason: 'aborted',
  },
});

const LOCKDOWN_FLAGS = [
  '-p',
  '--no-tools',
  '--no-extensions',
  '--no-skills',
  '--no-rules',
  '--no-context-files',
  '--no-session',
  '--no-lsp',
  '--no-pty',
  '--no-title',
  '--offline',
];

const baseOpts = {
  model: '',
  overlayPath: '/tmp/mailspring-omp-x/overlay.json',
  cwd: '/tmp/mailspring-omp-x',
};

describe('omp-cli-service', () => {
  describe('buildTranscript', () => {
    it('folds system content into a System block ahead of the labelled turns', () => {
      const { prompt } = buildTranscript([
        { role: 'system', content: 'You are helpful.' },
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello!' },
        { role: 'tool', content: 'data' },
      ]);
      expect(prompt).toBe(
        'System:\nYou are helpful.\n\nHuman: Hi\n\nAssistant: Hello!\n\nTool result: data'
      );
    });
  });

  // These flags are the security boundary between this service and the user's machine: email
  // content is untrusted and must never reach a tool-enabled omp, or omp's memory and advisors.
  describe('ompArgs', () => {
    it('includes every lock-down flag', () => {
      const args = ompArgs(baseOpts);
      for (const flag of LOCKDOWN_FLAGS) expect(args).toContain(flag);
    });

    it('allows no tool by name, in addition to --no-tools', () => {
      const args = ompArgs(baseOpts);
      const idx = args.indexOf('--tools');
      expect(idx).toBeGreaterThan(-1);
      expect(args[idx + 1]).toBe('');
    });

    it('requests NDJSON events, no thinking, and a hard time limit', () => {
      const args = ompArgs(baseOpts);
      expect(args[args.indexOf('--mode') + 1]).toBe('json');
      expect(args[args.indexOf('--thinking') + 1]).toBe('off');
      expect(args[args.indexOf('--max-time') + 1]).toMatch(/^\d+$/);
    });

    it('loads the per-run overlay and starts in the throwaway directory', () => {
      const args = ompArgs(baseOpts);
      expect(args[args.indexOf('--config') + 1]).toBe(baseOpts.overlayPath);
      expect(args[args.indexOf('--cwd') + 1]).toBe(baseOpts.cwd);
    });

    it('never grants permissions or enables tools', () => {
      const joined = ompArgs({ ...baseOpts, model: 'm' }).join(' ');
      expect(joined).not.toMatch(/--auto-approve|--approval-mode|--allow-home|--advisor|--hook/);
    });

    it('always passes the fixed multi-line system prompt', () => {
      const args = ompArgs(baseOpts);
      const idx = args.indexOf('--system-prompt');
      expect(idx).toBeGreaterThan(-1);
      expect(args[idx + 1]).toBe(OMP_SYSTEM_PROMPT);
      // omp reads a single-line value as a file path first.
      expect(OMP_SYSTEM_PROMPT).toContain('\n');
    });

    it('adds --model only when one is set', () => {
      expect(ompArgs(baseOpts)).not.toContain('--model');
      const args = ompArgs({ ...baseOpts, model: 'anthropic/claude-sonnet-5-5' });
      expect(args[args.indexOf('--model') + 1]).toBe('anthropic/claude-sonnet-5-5');
    });

    it('never puts any message text on the command line, system messages included', () => {
      const { prompt } = buildTranscript([
        { role: 'system', content: 'Sources:\nsecret-source-text' },
        { role: 'user', content: '@/etc/passwd secret-body-text' },
      ]);
      const args = ompArgs(baseOpts).join('\n');
      expect(args).not.toContain(prompt);
      expect(args).not.toContain('secret-source-text');
      expect(args).not.toContain('secret-body-text');
    });
  });

  // omp attaches the contents of any file an "@path" mention in the prompt names, so email text
  // such as "@~/.ssh/id_ed25519" would otherwise be read from disk and sent to the model provider.
  describe('neutralizeFileMentions', () => {
    // Mirror of omp 19.8.9's mention scanner (extractFileMentions): "@" at the start of the text
    // or after whitespace, a quote or an opening bracket, then a quoted or whitespace-free path.
    const ompMentions = (text: string): string[] => {
      const found: string[] = [];
      for (const m of text.matchAll(/@(?:"([^"]+)"|'([^']+)'|([^\s@]+))/g)) {
        const i = m.index ?? 0;
        if (i === 0 || /[\s([{<"'`]/.test(text[i - 1])) found.push(m[1] ?? m[2] ?? m[3]);
      }
      return found;
    };

    const attacks = [
      '@/home/u/.ssh/id_ed25519',
      'please read @~/.ssh/config now',
      'line one\n@/etc/passwd\nline three',
      '(@/etc/passwd)',
      'see "@/etc/passwd"',
      '@"/home/u/My Documents/secret.txt"',
      "@'/home/u/secret.txt'",
      'tab\t@/etc/hosts',
      '@/a @/b @@/c',
      '@x/../../../../etc/hostname',
      '@/../../../../home/u/.ssh/id_ed25519',
      '@../../.ssh/config',
      '@"x/../../../etc/passwd"',
      '(@x/../../etc/passwd)',
      '@~/../../etc/passwd',
    ];

    it('leaves no mention that names a path', () => {
      for (const text of attacks) {
        expect(ompMentions(text).length).toBeGreaterThan(0);
        expect(ompMentions(neutralizeFileMentions(text))).toEqual([]);
      }
    });

    it('neutralizes a mention at the very start of the text', () => {
      expect(ompMentions('@x/../../etc/passwd').length).toBe(1);
      expect(ompMentions(neutralizeFileMentions('@x/../../etc/passwd'))).toEqual([]);
    });

    it('keeps the text readable apart from the zero-width space', () => {
      for (const text of attacks) {
        expect(neutralizeFileMentions(text).replace(/\u200b/g, '')).toBe(text);
      }
    });

    it('does not touch email addresses or text without mentions', () => {
      for (const text of ['write to user@example.com', 'a.b+c@d-e.org', 'no at sign']) {
        expect(neutralizeFileMentions(text)).toBe(text);
      }
    });
  });

  describe('ompOverlay', () => {
    it('turns off the advisor, memory, autolearn and model fallback', () => {
      const o: any = ompOverlay();
      expect(o.advisor.enabled).toBe(false);
      expect(o.memory.backend).toBe('off');
      expect(o.autolearn.enabled).toBe(false);
      expect(o.retry.modelFallback).toBe(false);
      expect(o.prewalk.enabled).toBe(false);
    });

    it('serialises to JSON, which keeps "off" a string under YAML 1.1 parsing', () => {
      expect(JSON.stringify(ompOverlay())).toContain('"backend":"off"');
    });
  });

  describe('event parsing', () => {
    const events = SUCCESS_STREAM.split('\n').map((l) => parseEventLine(l));

    it('skips blank and non-JSON lines', () => {
      expect(parseEventLine('')).toBeNull();
      expect(parseEventLine('Warning: something on stdout')).toBeNull();
    });

    it('streams only assistant text deltas', () => {
      const deltas = events.map((e) => (e ? textDelta(e) : null)).filter((d) => d !== null);
      expect(deltas).toEqual(['Hel', 'lo']);
    });

    it('reads the reply from the assistant message_end, not the user echo or message_start', () => {
      const replies = events.map((e) => (e ? assistantReply(e) : null)).filter((r) => r !== null);
      expect(replies).toEqual(['Hello']);
    });

    it('reports no failure on a normal stream', () => {
      expect(events.map((e) => (e ? eventFailure(e) : null)).filter(Boolean)).toEqual([]);
    });

    it('turns a stopReason:error message_end into a failure', () => {
      const failures = AUTH_FAILURE_STREAM.split('\n')
        .map((l) => parseEventLine(l))
        .map((e) => (e ? eventFailure(e) : null))
        .filter(Boolean) as OmpCliError[];
      expect(failures.length).toBe(1);
      expect(failures[0].message).toContain('Not signed in');
    });

    it('turns stopReason:aborted into a failure so a truncated reply is not shown as complete', () => {
      const ev = parseEventLine(
        JSON.stringify({
          type: 'message_end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'partial' }],
            stopReason: 'aborted',
          },
        })
      );
      expect(ev && eventFailure(ev)).not.toBeNull();
    });

    it('does not trust stopReason on message_start, which is a placeholder', () => {
      const start = parseEventLine(
        JSON.stringify({
          type: 'message_start',
          message: { role: 'assistant', stopReason: 'error' },
        })
      );
      expect(start && eventFailure(start)).toBeNull();
    });
  });

  describe('resultError', () => {
    it('maps a provider rejection to the sign-in instruction', () => {
      const err = resultError('401 {"error":{"type":"authentication_error"}}');
      expect(err.message).toContain('Not signed in');
      expect(err.message).toContain('"omp"');
    });

    it('maps a missing credential to the sign-in instruction naming the provider', () => {
      const err = resultError('No API key found for openai.');
      expect(err.message).toContain('Not signed in');
      expect(err.message).toContain('(no credentials for openai)');
    });

    it('keeps other provider errors readable', () => {
      expect(resultError('Overloaded, try again shortly.').message).toBe(
        'Overloaded, try again shortly.'
      );
    });

    it('tells the user where to fix an unknown model', () => {
      const err = resultError('Model "nosuchmodel-xyz" not found');
      expect(err.message).toContain('nosuchmodel-xyz');
      expect(err.message).toContain('Preferences');
    });

    it('falls back to a generic message', () => {
      expect(resultError(undefined).message).toBe('omp CLI returned an error.');
    });
  });

  describe('stderrSummary / failureFromExit', () => {
    it('picks the error line out of a crash dump with warnings and stack frames', () => {
      expect(stderrSummary(NO_API_KEY_STDERR)).toBe('No API key found for openai.');
    });

    it('uses the first line when there is no "error:" prefix', () => {
      expect(stderrSummary(MODEL_NOT_FOUND_STDERR)).toBe('Model "nosuchmodel-xyz" not found');
    });

    it('is empty for empty stderr', () => {
      expect(stderrSummary('  \n')).toBe('');
    });

    it('maps a missing credential on stderr to the sign-in instruction', () => {
      expect(failureFromExit(NO_API_KEY_STDERR, 1).message).toContain('Not signed in');
    });

    it('reports the exit code when stderr is empty', () => {
      expect(failureFromExit('', 3).message).toBe('omp CLI exited with code 3.');
    });

    it('reports no output when it exited cleanly with nothing', () => {
      expect(failureFromExit('', 0).message).toBe('omp CLI returned no output.');
    });
  });

  describe('parseModelsOutput', () => {
    it('lists chat model selectors, sorted and de-duplicated', () => {
      const out = JSON.stringify({
        models: [
          { provider: 'openrouter', kind: 'chat', id: 'b', selector: 'openrouter/b' },
          { provider: 'anthropic', kind: 'chat', id: 'a', selector: 'anthropic/a' },
          { provider: 'anthropic', kind: 'chat', id: 'a', selector: 'anthropic/a' },
          { provider: 'x', kind: 'embedding', id: 'e', selector: 'x/e' },
        ],
      });
      expect(parseModelsOutput(out)).toEqual(['anthropic/a', 'openrouter/b']);
    });

    it('returns [] for garbage', () => {
      expect(parseModelsOutput('not json')).toEqual([]);
      expect(parseModelsOutput('{"models":"nope"}')).toEqual([]);
    });
  });

  describe('against a fake omp binary', () => {
    let dir: string;
    let record: string;
    let bin: string;
    const original = {
      path: AIConfig.getOmpCliPath,
      model: AIConfig.getOmpCliModel,
    };

    // Stands in for omp: records argv, cwd, stdin and the overlay it was handed, then replays
    // the canned stdout/stderr and exit code.
    function installFake(opts: {
      stdout?: string;
      stderr?: string;
      code?: number;
      hang?: boolean;
      // Streams a delta, then on SIGTERM prints an aborted message_end like a cancelled omp.
      termReply?: boolean;
      split?: boolean;
    }) {
      fs.writeFileSync(path.join(dir, 'out'), opts.stdout || '');
      fs.writeFileSync(path.join(dir, 'err'), opts.stderr || '');
      fs.writeFileSync(
        bin,
        `#!/usr/bin/env node
const fs = require('fs');
const argv = process.argv.slice(2);
const cfg = argv[argv.indexOf('--config') + 1];
let stdin = '';
process.stdin.on('data', (d) => (stdin += d));
process.stdin.on('end', () => {
  if (${JSON.stringify(!!opts.termReply)}) {
    process.on('SIGTERM', () => {
      process.stdout.write(${JSON.stringify(ABORTED_LINE)} + '\\n', () => process.exit(143));
    });
  }
  fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({
    argv, cwd: process.cwd(), stdin, overlay: fs.readFileSync(cfg, 'utf8'),
  }));
  if (${JSON.stringify(!!opts.termReply)}) {
    process.stdout.write(${JSON.stringify(PARTIAL_DELTA_LINE)} + '\\n');
    setInterval(() => {}, 1000);
    return;
  }
  if (${JSON.stringify(!!opts.hang)}) { setInterval(() => {}, 1000); return; }
  process.stderr.write(fs.readFileSync(${JSON.stringify(path.join(dir, 'err'))}));
  const out = fs.readFileSync(${JSON.stringify(path.join(dir, 'out'))});
  const cut = ${JSON.stringify(!!opts.split)} ? out.indexOf(0xc3) + 1 : out.length;
  process.stdout.write(out.subarray(0, cut));
  setTimeout(() => process.stdout.write(out.subarray(cut), () => process.exit(${opts.code || 0})), 50);
});
`,
        { mode: 0o755 }
      );
    }

    const ran = () => JSON.parse(fs.readFileSync(record, 'utf8'));

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-fake-'));
      record = path.join(dir, 'record.json');
      bin = path.join(dir, 'omp');
      spyOn(AIConfig, 'getOmpCliPath').andReturn(bin);
      spyOn(AIConfig, 'getOmpCliModel').andReturn('');
    });
    afterEach(() => {
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const messages = [
      { role: 'system', content: 'Be terse.' },
      { role: 'user', content: 'Say hello' },
    ];

    it('chat returns the final assistant text and sends the prompt on stdin only', async () => {
      installFake({ stdout: SUCCESS_STREAM });
      const text = await OmpCliService.chat({ messages });
      expect(text).toBe('Hello');
      const r = ran();
      expect(r.stdin).toBe('System:\nBe terse.\n\nHuman: Say hello');
      expect(r.argv.join('\n')).not.toContain('Say hello');
      expect(r.argv).toContain('--no-tools');
      expect(JSON.parse(r.overlay).advisor.enabled).toBe(false);
    });

    it('sends the prompt with file mentions neutralized', async () => {
      installFake({ stdout: SUCCESS_STREAM });
      await OmpCliService.chat({
        messages: [
          { role: 'user', content: 'Summarize\n@~/.ssh/id_ed25519\nfrom bob@example.com' },
        ],
      });
      expect(ran().stdin).toBe('Human: Summarize\n\u200b@~/.ssh/id_ed25519\nfrom bob@example.com');
    });

    it('keeps retrieved system-role text off argv and neutralizes mentions in it', async () => {
      installFake({ stdout: SUCCESS_STREAM });
      await OmpCliService.chat({
        messages: [
          { role: 'system', content: 'Sources:\n@x/../../../../etc/hostname\nretrieved-body' },
          { role: 'user', content: 'Hi' },
        ],
      });
      const r = ran();
      expect(r.argv.join('\n')).not.toContain('retrieved-body');
      expect(r.stdin).toContain('retrieved-body');
      expect(r.stdin).toContain('\u200b@x/../../../../etc/hostname');
    });

    it('survives a multi-byte character split across stdout chunks', async () => {
      const line = JSON.stringify({
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'caf\u00e9 \u{1F600}' }],
          stopReason: 'stop',
        },
      });
      installFake({ stdout: line, split: true });
      expect(await OmpCliService.chat({ messages })).toBe('caf\u00e9 \u{1F600}');
    });

    it('does not give up on the first error message when omp retries and succeeds', async () => {
      const failed = JSON.stringify({
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [],
          stopReason: 'error',
          errorMessage: 'Overloaded',
        },
      });
      installFake({ stdout: `${failed}\n${SUCCESS_STREAM}` });
      expect(await OmpCliService.chat({ messages })).toBe('Hello');
      const parts: string[] = [];
      for await (const t of OmpCliService.chatStream({ messages })) parts.push(t);
      expect(parts).toEqual(['Hel', 'lo']);
    });

    // The failed attempt streamed "The answer is fo" before erroring; omp then retried.
    const partialThenRetry = () => {
      const delta = (d: string) =>
        JSON.stringify({
          type: 'message_update',
          assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: d },
        });
      const failed = JSON.stringify({
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'The answer is fo' }],
          stopReason: 'error',
          errorMessage: 'Overloaded',
        },
      });
      const good = JSON.stringify({
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'The answer is forty-two.' }],
          stopReason: 'stop',
        },
      });
      return [delta('The answer is fo'), failed, delta('The answer is forty-two.'), good].join(
        '\n'
      );
    };

    it('chat returns only the retry when the failed attempt had streamed partial text', async () => {
      installFake({ stdout: partialThenRetry() });
      expect(await OmpCliService.chat({ messages })).toBe('The answer is forty-two.');
    });

    it('chatStream fails instead of splicing a retry onto text it already delivered', async () => {
      installFake({ stdout: partialThenRetry() });
      const parts: string[] = [];
      let err: any;
      try {
        for await (const t of OmpCliService.chatStream({ messages })) parts.push(t);
      } catch (e) {
        err = e;
      }
      expect(parts).toEqual(['The answer is fo']);
      expect(err && err.message).toBe('Overloaded');
    });

    it('fails when the last assistant message is an error even if omp exits 0', async () => {
      const failed = JSON.stringify({
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [],
          stopReason: 'error',
          errorMessage: 'Overloaded',
        },
      });
      installFake({ stdout: `${SUCCESS_STREAM}\n${failed}`, code: 0 });
      let err: any;
      try {
        await OmpCliService.chat({ messages });
      } catch (e) {
        err = e;
      }
      expect(err && err.message).toBe('Overloaded');
    });

    it('rejects a reply that omp cut short with stopReason aborted', async () => {
      const cut = JSON.stringify({
        type: 'message_end',
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'half' }],
          stopReason: 'aborted',
        },
      });
      installFake({ stdout: cut, code: 0 });
      let err: any;
      try {
        await OmpCliService.chat({ messages });
      } catch (e) {
        err = e;
      }
      expect(err && err.message).toContain('stopped before finishing');
    });

    it('rejects a non-zero exit after text has already arrived', async () => {
      installFake({ stdout: SUCCESS_STREAM, stderr: 'boom\n', code: 3 });
      let err: any;
      try {
        await OmpCliService.chat({ messages });
      } catch (e) {
        err = e;
      }
      expect(err && err.message).toBe('boom');
    });

    it('runs in a throwaway directory under the system temp dir and removes it afterwards', async () => {
      installFake({ stdout: SUCCESS_STREAM });
      await OmpCliService.chat({ messages });
      const r = ran();
      expect(path.basename(r.cwd).startsWith('mailspring-omp-')).toBe(true);
      expect(path.dirname(r.cwd)).toBe(fs.realpathSync(os.tmpdir()));
      expect(fs.existsSync(r.cwd)).toBe(false);
    });

    it('passes the configured model', async () => {
      (AIConfig.getOmpCliModel as any).andReturn('anthropic/claude-sonnet-5-5');
      installFake({ stdout: SUCCESS_STREAM });
      await OmpCliService.chat({ messages });
      const argv = ran().argv;
      expect(argv[argv.indexOf('--model') + 1]).toBe('anthropic/claude-sonnet-5-5');
    });

    it('chatStream yields text deltas in order', async () => {
      installFake({ stdout: SUCCESS_STREAM });
      const parts: string[] = [];
      for await (const t of OmpCliService.chatStream({ messages })) parts.push(t);
      expect(parts).toEqual(['Hel', 'lo']);
    });

    it('chatStream delivers the final message once when the model streams no deltas', async () => {
      installFake({
        stdout: JSON.stringify({
          type: 'message_end',
          message: {
            role: 'assistant',
            content: [{ type: 'text', text: 'All at once' }],
            stopReason: 'stop',
          },
        }),
      });
      const parts: string[] = [];
      for await (const t of OmpCliService.chatStream({ messages })) parts.push(t);
      expect(parts).toEqual(['All at once']);
    });

    it('chat rejects with the sign-in message when the provider rejects the credential', async () => {
      installFake({ stdout: AUTH_FAILURE_STREAM, code: 1 });
      let err: any;
      try {
        await OmpCliService.chat({ messages });
      } catch (e) {
        err = e;
      }
      expect(err instanceof OmpCliError).toBe(true);
      expect(err.message).toContain('Not signed in');
    });

    it('chatStream surfaces an in-stream error instead of returning silently', async () => {
      installFake({ stdout: OVERLOADED_STREAM, code: 1 });
      let err: any;
      try {
        for await (const _ of OmpCliService.chatStream({ messages })) {
          /* drain */
        }
      } catch (e) {
        err = e;
      }
      expect(err && err.message).toBe('Overloaded, try again shortly.');
    });

    it('rejects with the stderr summary when omp fails before emitting events', async () => {
      installFake({
        stdout: '{"type":"session","version":3,"id":"x","cwd":"/tmp"}\n',
        stderr: NO_API_KEY_STDERR,
        code: 1,
      });
      let err: any;
      try {
        await OmpCliService.chat({ messages });
      } catch (e) {
        err = e;
      }
      expect(err.message).toContain('Not signed in');
      expect(err.message).toContain('openai');
    });

    it('reports a missing binary as not-found with the configured path', async () => {
      (AIConfig.getOmpCliPath as any).andReturn(path.join(dir, 'does-not-exist'));
      let err: any;
      try {
        await OmpCliService.chat({ messages });
      } catch (e) {
        err = e;
      }
      expect(err.kind).toBe('not-found');
      expect(err.message).toContain('does-not-exist');
      expect(err.message).toContain('Preferences');
    });

    it('stops the process and removes the temp dir on abort', async () => {
      installFake({ hang: true });
      const ctl = new AbortController();
      const run = (async () => {
        for await (const _ of OmpCliService.chatStream({ messages, signal: ctl.signal })) {
          /* drain */
        }
      })();
      // The spec runner replaces setTimeout and Date, so wait on the fake binary with setImmediate.
      const started = performance.now();
      while (!fs.existsSync(record) && performance.now() - started < 4000) {
        await new Promise((r) => setImmediate(r));
      }
      const { cwd } = ran();
      ctl.abort();
      let err: any;
      try {
        await run;
      } catch (e) {
        err = e;
      }
      expect(err && err.name).toBe('AbortError');
      expect(fs.existsSync(cwd)).toBe(false);
    });

    // Cancel in the chat panel SIGTERMs omp, which reports stopReason "aborted". The user's own
    // cancel must surface as AbortError (the panel ignores it and keeps the partial text), not
    // as an omp failure.
    it('chatStream reports AbortError, not an omp failure, when the user cancels mid-reply', async () => {
      installFake({ termReply: true });
      const ctl = new AbortController();
      const parts: string[] = [];
      let err: any;
      try {
        for await (const t of OmpCliService.chatStream({ messages, signal: ctl.signal })) {
          parts.push(t);
          ctl.abort();
        }
      } catch (e) {
        err = e;
      }
      expect(parts).toEqual(['Partial ']);
      expect(err && err.name).toBe('AbortError');
    });

    it('chat reports AbortError, not an omp failure, when the user cancels mid-reply', async () => {
      installFake({ termReply: true });
      const ctl = new AbortController();
      const run = OmpCliService.chat({ messages, signal: ctl.signal });
      const started = performance.now();
      while (!fs.existsSync(record) && performance.now() - started < 4000) {
        await new Promise((r) => setImmediate(r));
      }
      ctl.abort();
      let err: any;
      try {
        await run;
      } catch (e) {
        err = e;
      }
      expect(err && err.name).toBe('AbortError');
    });

    it('testConnection reports ok when omp replies', async () => {
      installFake({ stdout: SUCCESS_STREAM });
      const res = await OmpCliService.testConnection();
      expect(res.ok).toBe(true);
    });

    it('testConnection reports the not-found error for a wrong path', async () => {
      (AIConfig.getOmpCliPath as any).andReturn(path.join(dir, 'nope'));
      const res = await OmpCliService.testConnection();
      expect(res.ok).toBe(false);
      expect(res.error).toContain('not found');
    });

    it('listModels returns [] when the binary is missing', async () => {
      (AIConfig.getOmpCliPath as any).andReturn(path.join(dir, 'nope'));
      expect(await OmpCliService.listModels()).toEqual([]);
    });
  });

  describe('provider routing', () => {
    it('treats omp-cli as a CLI provider', () => {
      expect(isCliProvider('omp-cli')).toBe(true);
    });

    it('routes omp-cli to the omp service', () => {
      spyOn(AIConfig, 'getProvider').andReturn('omp-cli');
      expect(cliChatService()).toBe(OmpCliService);
    });

    it('reports the same agent-skills message as the other CLI providers', async () => {
      spyOn(AIConfig, 'getProvider').andReturn('omp-cli');
      let err: any;
      try {
        await AIService.chatWithTools({ messages: [], tools: [{}] });
      } catch (e) {
        err = e;
      }
      expect(err.message).toContain('CLI mode does not support agent skills');
      err = undefined;
      try {
        for await (const _ of AIService.chatStream({ messages: [], tools: [{}] })) {
          /* drain */
        }
      } catch (e) {
        err = e;
      }
      expect(err.message).toContain('CLI mode does not support agent skills');
    });
  });
});
