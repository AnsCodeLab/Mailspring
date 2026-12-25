import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import { KeyManager } from 'mailspring-exports';
import AIPreferences from '../lib/preferences';
import { AIService } from '../lib/ai-service';
import { AIConfig, RAG_DEFAULTS } from '../lib/config';

const { Indexer } = require('../lib/indexer');
const embeddings = require('../lib/embeddings/provider');

// The tab as the settings kit lays it out: boxed groups, switches and text selects. Each switch
// writes its own config key.
describe('AI Assistant preferences layout', () => {
  let host: HTMLElement;

  const render = () => {
    ReactDOM.render(React.createElement(AIPreferences), host);
  };
  const find = (selector: string) => host.querySelector(selector) as HTMLElement | null;
  const button = (text: string) =>
    Array.from(host.querySelectorAll('button')).find((b) =>
      (b.textContent || '').includes(text)
    ) as HTMLElement;
  const switchFor = (label: string) =>
    find(`[role="switch"][aria-label="${label}"]`) as HTMLElement;
  const toggle = (label: string) => ReactTestUtils.Simulate.click(switchFor(label));

  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    // Mounting the tab fetches the model list; nothing here may reach the network.
    spyOn(AIService, 'listModels').andReturn(Promise.resolve([]));
    fetchSpy = spyOn(window, 'fetch').andCallFake(() =>
      Promise.reject(new Error('network is off'))
    );
    spyOn(KeyManager, 'getPassword').andReturn(Promise.resolve(''));
    spyOn(embeddings, 'getEmbeddingProvider').andReturn({ ready: () => Promise.resolve() });
    spyOn(Indexer, 'progress').andReturn({ done: 0, total: 0, running: false });
    spyOn(Indexer, 'corpusStats').andReturn({ messageCount: 0, chunkCount: 0, medianChunkLen: 0 });
    spyOn(Indexer, 'start');
    spyOn(Indexer, 'stop');
    AppEnv.config.set('ai-assistant.provider', 'api');
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    expect(fetchSpy).not.toHaveBeenCalled();
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
    [
      'enabled',
      'knowledgeBase.enabled',
      'webSearch.enabled',
      'rag.mode',
      'rag.preferSpeed',
      'skills.sendEmail',
      'skills.trashThread',
      'skills.archiveThread',
      'provider',
    ].forEach((k) => AppEnv.config.unset(`ai-assistant.${k}`));
  });

  it('draws every section with the kit: no native checkbox, bare select, or loose heading', () => {
    AppEnv.config.set('ai-assistant.knowledgeBase.enabled', true);
    AppEnv.config.set('ai-assistant.webSearch.enabled', true);
    AppEnv.config.set('ai-assistant.rag.mode', 'auto-tune');
    render();
    ReactTestUtils.Simulate.click(button('Show advanced settings'));

    expect(host.querySelectorAll('input[type="checkbox"]').length).toBe(0);
    expect(host.querySelectorAll('select:not(.text-select select)').length).toBe(0);
    expect(host.querySelectorAll('h2:not(.settings-group-heading), h3').length).toBe(0);
    // Enable, knowledge base, prioritize speed, web search and the three skills.
    expect(host.querySelectorAll('[role="switch"]').length).toBe(7);
    expect(host.querySelectorAll('.settings-group').length).toBe(7);
  });

  it('turns the enable switch on and off through the same config key', () => {
    render();
    expect(AppEnv.config.get('ai-assistant.enabled')).toBeFalsy();
    toggle('Enable AI assistant');
    expect(AppEnv.config.get('ai-assistant.enabled')).toBe(true);
    toggle('Enable AI assistant');
    expect(AppEnv.config.get('ai-assistant.enabled')).toBe(false);
  });

  it('turns a skill switch off and back on through the same config key', () => {
    render();
    expect(switchFor('Send email').getAttribute('aria-checked')).toBe('true');
    toggle('Send email');
    expect(AppEnv.config.get('ai-assistant.skills.sendEmail')).toBe(false);
    expect(switchFor('Send email').getAttribute('aria-checked')).toBe('false');
    toggle('Send email');
    expect(AppEnv.config.get('ai-assistant.skills.sendEmail')).toBe(true);
  });

  it('turns web search on, which reveals the provider fields, and off again', () => {
    render();
    expect(find('option[value="tavily"]')).toBeNull();
    toggle('Enable web search');
    expect(AppEnv.config.get('ai-assistant.webSearch.enabled')).toBe(true);
    expect(host.querySelector('option[value="tavily"]')).not.toBeNull();
    toggle('Enable web search');
    expect(AppEnv.config.get('ai-assistant.webSearch.enabled')).toBe(false);
  });

  it('writes Prioritize speed in both directions', () => {
    AppEnv.config.set('ai-assistant.rag.mode', 'auto-tune');
    render();
    ReactTestUtils.Simulate.click(button('Show advanced settings'));
    const label = 'Prioritize speed (smaller context, good for slower hardware)';
    const before = Indexer.corpusStats.calls.length;
    toggle(label);
    expect(AppEnv.config.get('ai-assistant.rag.preferSpeed')).toBe(true);
    expect(Indexer.corpusStats.calls.length).toBeGreaterThan(before);
    toggle(label);
    expect(AppEnv.config.get('ai-assistant.rag.preferSpeed')).toBe(false);
  });

  it('Reset to defaults puts the default values back in the visible number fields', () => {
    AppEnv.config.set('ai-assistant.rag.mode', 'custom');
    render();
    ReactTestUtils.Simulate.click(button('Show advanced settings'));
    const field = () => find('#ai-param-chunkSize') as HTMLInputElement;
    field().value = '1500';
    ReactTestUtils.Simulate.change(field());
    ReactTestUtils.Simulate.blur(field());
    expect(AppEnv.config.get('ai-assistant.rag.chunkSize')).toBe(1500);

    ReactTestUtils.Simulate.click(button('Reset to defaults'));
    expect(field().value).toBe(String(RAG_DEFAULTS.chunkSize));
    expect(AppEnv.config.get('ai-assistant.rag.chunkSize')).toBe(RAG_DEFAULTS.chunkSize);
  });

  [
    ['Move threads to Trash', 'ai-assistant.skills.trashThread'],
    ['Archive threads', 'ai-assistant.skills.archiveThread'],
  ].forEach(([label, key]) => {
    it(`turns "${label}" off and back on through ${key}`, () => {
      render();
      toggle(label);
      expect(AppEnv.config.get(key)).toBe(false);
      toggle(label);
      expect(AppEnv.config.get(key)).toBe(true);
    });
  });

  it('turns the knowledge base on, which starts the indexer once the backend is ready', async () => {
    render();
    toggle('Enable knowledge base (index all mail locally)');
    expect(AppEnv.config.get('ai-assistant.knowledgeBase.enabled')).toBe(true);
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    expect(Indexer.start.calls.length).toBe(1);
    toggle('Enable knowledge base (index all mail locally)');
    expect(AppEnv.config.get('ai-assistant.knowledgeBase.enabled')).toBe(false);
  });

  // Each CLI transport edits its own path and model keys and no other provider's.
  const K = AIConfig.keys;
  const CLI_KEYS: Array<[string, string, string]> = [
    ['claude-cli', K.claudeCliPath, K.claudeCliModel],
    ['omp-cli', K.ompCliPath, K.ompCliModel],
    ['cursor-cli', K.cursorCliPath, K.cursorCliModel],
    ['antigravity-cli', K.antigravityCliPath, K.antigravityCliModel],
    ['gemini-cli', K.geminiCliPath, K.geminiCliModel],
  ];
  CLI_KEYS.forEach(([provider, pathKey, modelKey]) => {
    it(`${provider} writes only its own path and model keys`, () => {
      render();
      const transport = find('select[aria-label="Transport"]') as HTMLSelectElement;
      ReactTestUtils.Simulate.change(transport, { target: { value: provider } } as never);
      const snapshot = (excluded: string[]) =>
        CLI_KEYS.flatMap(([, p, m]) => [p, m])
          .filter((k) => !excluded.includes(k))
          .map((k) => AppEnv.config.get(k));
      const others = snapshot([pathKey, modelKey]);

      const inputs = host.querySelectorAll('input.text-field');
      const [pathInput, modelInput] = [inputs[0], inputs[1]] as HTMLInputElement[];
      pathInput.value = `/bin/${provider}`;
      ReactTestUtils.Simulate.blur(pathInput);
      modelInput.value = `model-of-${provider}`;
      ReactTestUtils.Simulate.blur(modelInput);

      expect(AppEnv.config.get(pathKey)).toBe(`/bin/${provider}`);
      expect(AppEnv.config.get(modelKey)).toBe(`model-of-${provider}`);
      expect(snapshot([pathKey, modelKey])).toEqual(others);
    });
  });
});
