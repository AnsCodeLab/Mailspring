import fs from 'fs';
import os from 'os';
import path from 'path';
import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import { KeyManager } from 'mailspring-exports';
import AIPreferences from '../lib/preferences';

const REPLY_STREAM = [
  {
    type: 'message_update',
    assistantMessageEvent: { type: 'text_delta', contentIndex: 0, delta: 'OK' },
  },
  {
    type: 'message_end',
    message: { role: 'assistant', content: [{ type: 'text', text: 'OK' }], stopReason: 'stop' },
  },
]
  .map((e) => JSON.stringify(e))
  .join('\n');

const MODELS = {
  models: [
    { kind: 'chat', selector: 'openrouter/x-model' },
    { kind: 'chat', selector: 'anthropic/claude-sonnet-5-5' },
  ],
};

// The settings screen as a user drives it: pick "omp CLI", read the model list omp reports, press
// Test connection. A fake omp stands in for the real binary.
describe('AI Assistant preferences with the omp CLI provider', () => {
  let dir: string;
  let host: HTMLElement;

  const settle = async (done: () => boolean) => {
    // The spec runner replaces setTimeout, so poll with setImmediate against a wall-clock budget.
    const started = performance.now();
    while (!done() && performance.now() - started < 4000) {
      await new Promise((r) => setImmediate(r));
    }
  };
  const find = (selector: string) => host.querySelector(selector) as HTMLElement | null;
  const testButton = () =>
    Array.from(host.querySelectorAll('button')).find((b) =>
      /Test connection/.test(b.textContent || '')
    ) as HTMLElement;
  // The button label turns into "Testing…" while it runs, so resolve it once per test.
  let button: HTMLElement;
  const press = () => {
    button = testButton();
    ReactTestUtils.Simulate.click(button);
    advanceClock(600);
  };
  const resultText = () => (button.closest('.settings-row') as HTMLElement).textContent || '';

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omp-prefs-'));
    const bin = path.join(dir, 'omp');
    fs.writeFileSync(
      bin,
      `#!/usr/bin/env node
if (process.argv[2] === 'models') { process.stdout.write(${JSON.stringify(JSON.stringify(MODELS))}); process.exit(0); }
process.stdin.resume();
process.stdin.on('end', () => process.stdout.write(${JSON.stringify(REPLY_STREAM)} + '\\n'));
`,
      { mode: 0o755 }
    );
    spyOn(KeyManager, 'getPassword').andReturn(Promise.resolve(''));
    AppEnv.config.set('ai-assistant.provider', 'api');
    AppEnv.config.set('ai-assistant.ompCli.path', bin);
    host = document.createElement('div');
    document.body.appendChild(host);
    ReactDOM.render(React.createElement(AIPreferences), host);
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const chooseOmp = () => {
    const select = find('select:has(option[value="omp-cli"])') as HTMLSelectElement;
    ReactTestUtils.Simulate.change(select, { target: { value: 'omp-cli' } } as never);
  };

  it('offers "omp CLI" right after Claude CLI', () => {
    const values = Array.from(
      host.querySelectorAll('select:has(option[value="omp-cli"]) option')
    ).map((o) => (o as HTMLOptionElement).value);
    expect(values.indexOf('omp-cli')).toBe(values.indexOf('claude-cli') + 1);
  });

  it('shows the path and model fields once omp CLI is chosen', async () => {
    chooseOmp();
    const pathInput = find('input[placeholder="omp"]') as HTMLInputElement;
    expect(pathInput).not.toBeNull();
    expect(pathInput.value).toBe(AppEnv.config.get('ai-assistant.ompCli.path'));
    await settle(() => !!find('select option[value="anthropic/claude-sonnet-5-5"]'));
    const modelOptions = Array.from(
      host.querySelectorAll('select:has(option[value="anthropic/claude-sonnet-5-5"]) option')
    ).map((o) => (o as HTMLOptionElement).value);
    expect(modelOptions).toEqual(['', 'anthropic/claude-sonnet-5-5', 'openrouter/x-model']);
  });

  // The path fields are uncontrolled inputs; without a key React reuses the previous provider's
  // input and keeps showing its value, which a later blur would save as the omp path.
  it("does not carry another provider's path into the omp path field", () => {
    AppEnv.config.set('ai-assistant.claudeCli.path', '/opt/claude-only');
    AppEnv.config.set('ai-assistant.provider', 'claude-cli');
    ReactDOM.unmountComponentAtNode(host);
    ReactDOM.render(React.createElement(AIPreferences), host);
    expect((find('input[placeholder="claude"]') as HTMLInputElement).value).toBe(
      '/opt/claude-only'
    );
    chooseOmp();
    const pathInput = find('input[placeholder="omp"]') as HTMLInputElement;
    expect(pathInput.value).toBe(AppEnv.config.get('ai-assistant.ompCli.path'));
  });

  it('Test connection succeeds when omp answers', async () => {
    chooseOmp();
    press();
    await settle(() => resultText().includes('Connected'));
    expect(resultText()).toContain('Connected (replied "OK")');
    expect(resultText()).not.toContain('✓');
    expect(find('.ai-prefs-test-result.ok')).not.toBeNull();
  });

  it('Test connection shows the not-found error for a wrong path', async () => {
    chooseOmp();
    AppEnv.config.set('ai-assistant.ompCli.path', '/nonexistent/omp');
    press();
    await settle(() => resultText().includes('not found'));
    expect(resultText()).toContain('Connection failed: omp CLI not found at "/nonexistent/omp"');
    expect(find('.ai-prefs-test-result.error')).not.toBeNull();
  });
});
