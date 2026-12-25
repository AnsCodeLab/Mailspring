import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import { KeyManager } from 'mailspring-exports';
import AIPreferences from '../lib/preferences';
import { RAG_DEFAULTS } from '../lib/config';

const { Indexer } = require('../lib/indexer');
const embeddings = require('../lib/embeddings/provider');

// The tab as the settings kit lays it out: boxed groups, switches and text selects, with every
// control still writing the config key it wrote before.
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

  beforeEach(() => {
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
    toggle(label);
    expect(AppEnv.config.get('ai-assistant.rag.preferSpeed')).toBe(true);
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
});
