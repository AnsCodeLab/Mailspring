import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import { KeyManager } from 'mailspring-exports';
import AIPreferences from '../lib/preferences';
import { AIService } from '../lib/ai-service';
import { KEY_API, KEY_WEBSEARCH_API } from '../lib/config';

const flush = () => new Promise((r) => setImmediate(r));

// Both key fields save on blur only when the user edited them, so leaving a field that has not
// loaded yet or was not typed in never writes or deletes the saved key.
describe('AI Assistant preferences key fields', () => {
  let host: HTMLElement;
  let replace: jasmine.Spy;
  let remove: jasmine.Spy;
  let fetchSpy: jasmine.Spy;
  let finishLoad: Record<string, (value: string) => void>;

  const fields = () => Array.from(host.querySelectorAll('input[type="password"]'));
  const cases = [
    { label: 'chat API key', key: KEY_API, field: () => fields()[0] as HTMLInputElement },
    {
      label: 'web search API key',
      key: KEY_WEBSEARCH_API,
      field: () => fields()[fields().length - 1] as HTMLInputElement,
    },
  ];

  beforeEach(() => {
    AppEnv.config.set('ai-assistant.provider', 'api');
    AppEnv.config.set('ai-assistant.webSearch.enabled', true);
    AppEnv.config.set(
      'ai-assistant.webSearch.url',
      'https://api.search.brave.com/res/v1/web/search'
    );
    // Mounting the tab fetches the model list; nothing here may reach the network.
    spyOn(AIService, 'listModels').andReturn(Promise.resolve([]));
    fetchSpy = spyOn(window, 'fetch').andCallFake(() =>
      Promise.reject(new Error('network is off'))
    );
    finishLoad = {};
    spyOn(KeyManager, 'getPassword').andCallFake(
      (name: string) => new Promise<string>((resolve) => (finishLoad[name] = resolve))
    );
    replace = spyOn(KeyManager, 'replacePassword');
    remove = spyOn(KeyManager, 'deletePassword');
    host = document.createElement('div');
    document.body.appendChild(host);
    ReactDOM.render(React.createElement(AIPreferences), host);
  });

  afterEach(() => {
    expect(fetchSpy).not.toHaveBeenCalled();
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
  });

  const loadKeys = async () => {
    finishLoad[KEY_API]('saved-chat-key');
    finishLoad[KEY_WEBSEARCH_API]('saved-web-key');
    await flush();
  };
  const savedValue = (key: string) => (key === KEY_API ? 'saved-chat-key' : 'saved-web-key');

  cases.forEach(({ label, key, field }) => {
    describe(label, () => {
      it('shows the saved key once it has loaded', async () => {
        await loadKeys();
        expect(field().value).toBe(savedValue(key));
      });

      it('does not write or delete when focused and left without typing', async () => {
        await loadKeys();
        ReactTestUtils.Simulate.focus(field());
        ReactTestUtils.Simulate.blur(field());
        expect(remove).not.toHaveBeenCalled();
        expect(replace).not.toHaveBeenCalled();
      });

      it('does not delete when left before the saved key has loaded', async () => {
        ReactTestUtils.Simulate.focus(field());
        ReactTestUtils.Simulate.blur(field());
        expect(remove).not.toHaveBeenCalled();
        expect(replace).not.toHaveBeenCalled();
        await loadKeys();
        expect(field().value).toBe(savedValue(key));
      });

      it('saves an edited key on blur', async () => {
        await loadKeys();
        ReactTestUtils.Simulate.change(field(), { target: { value: 'new-key' } } as never);
        ReactTestUtils.Simulate.blur(field());
        expect(replace).toHaveBeenCalledWith(key, 'new-key');
      });

      it('keeps typed text when the saved key finishes loading afterwards', async () => {
        ReactTestUtils.Simulate.change(field(), { target: { value: 'typed' } } as never);
        await loadKeys();
        expect(field().value).toBe('typed');
      });

      it('saves typed text on blur before the load finishes and keeps it after', async () => {
        ReactTestUtils.Simulate.change(field(), { target: { value: 'typed' } } as never);
        ReactTestUtils.Simulate.blur(field());
        expect(replace).toHaveBeenCalledWith(key, 'typed');
        await loadKeys();
        expect(field().value).toBe('typed');
      });

      it('keeps a key deleted before the load finishes deleted and empty', async () => {
        ReactTestUtils.Simulate.change(field(), { target: { value: '' } } as never);
        ReactTestUtils.Simulate.blur(field());
        expect(remove).toHaveBeenCalledWith(key);
        await loadKeys();
        expect(field().value).toBe('');
        expect(replace).not.toHaveBeenCalled();
      });

      it('deletes the key when it is cleared on purpose and left', async () => {
        await loadKeys();
        ReactTestUtils.Simulate.change(field(), { target: { value: '' } } as never);
        ReactTestUtils.Simulate.blur(field());
        expect(remove).toHaveBeenCalledWith(key);
      });
    });
  });
});
