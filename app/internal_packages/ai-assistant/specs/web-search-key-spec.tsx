import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import { KeyManager } from 'mailspring-exports';
import AIPreferences from '../lib/preferences';
import { KEY_WEBSEARCH_API } from '../lib/config';

describe('AI Assistant preferences web search API key', () => {
  let host: HTMLElement;
  let replace: jasmine.Spy;
  let remove: jasmine.Spy;

  const webKeyField = () => {
    const fields = Array.from(host.querySelectorAll('input[type="password"]'));
    return fields[fields.length - 1] as HTMLInputElement;
  };

  beforeEach(async () => {
    AppEnv.config.set('ai-assistant.provider', 'claude-cli');
    AppEnv.config.set('ai-assistant.webSearch.enabled', true);
    AppEnv.config.set(
      'ai-assistant.webSearch.url',
      'https://api.search.brave.com/res/v1/web/search'
    );
    spyOn(KeyManager, 'getPassword').andCallFake((name: string) =>
      Promise.resolve(name === KEY_WEBSEARCH_API ? 'saved-key' : '')
    );
    replace = spyOn(KeyManager, 'replacePassword');
    remove = spyOn(KeyManager, 'deletePassword');
    host = document.createElement('div');
    document.body.appendChild(host);
    ReactDOM.render(React.createElement(AIPreferences), host);
    const started = performance.now();
    while (webKeyField().value !== 'saved-key' && performance.now() - started < 4000) {
      await new Promise((r) => setImmediate(r));
    }
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
  });

  it('shows the saved key when the tab opens', () => {
    expect(webKeyField().value).toBe('saved-key');
  });

  it('keeps the key when the field is focused and left without typing', () => {
    ReactTestUtils.Simulate.focus(webKeyField());
    ReactTestUtils.Simulate.blur(webKeyField());
    expect(remove).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith(KEY_WEBSEARCH_API, 'saved-key');
  });

  it('deletes the key once the field is cleared and left', () => {
    ReactTestUtils.Simulate.change(webKeyField(), { target: { value: '' } } as never);
    ReactTestUtils.Simulate.blur(webKeyField());
    expect(remove).toHaveBeenCalledWith(KEY_WEBSEARCH_API);
  });
});
