import React from 'react';
import ReactDOM from 'react-dom';
import { Contact, DatabaseStore, DraftFactory, localized, Message } from 'mailspring-exports';
import { wrapPlaintext } from '../../../src/components/composer-editor/plaintext';
import AIComposerAssist, { runComposerCommand, splitDraftBody } from '../lib/composer-assist';
import { AIService } from '../lib/ai-service';
import { DEFAULT_COMPOSER_INSTRUCTIONS } from '../lib/config';

const SIG =
  '<signature id="abc-123">Sent from <a href="https://getmailspring.com">Mailspring</a></signature>';
const QUOTE =
  '<div class="gmail_quote_attribution">On Jan 1 2026, Bob &lt;bob@example.com&gt; wrote:</div>\n' +
  '<blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex;">' +
  '<div>Can you come on Friday?</div><br/></blockquote>\n  ';
const OWN =
  '<div>My <b>reply</b></div><div>Second paragraph with a <a href="https://x.test">link</a></div>';
const REPLY_BODY = `${OWN}<br/>${SIG}${QUOTE}`;

describe('splitDraftBody', () => {
  const rejoin = (body: string, plaintext = false) => {
    const { head, own, tail } = splitDraftBody(body, plaintext);
    return head + own + tail;
  };

  it('splits a reply into own text and a byte-exact tail, signature before the quote', () => {
    const { own, tail } = splitDraftBody(REPLY_BODY);
    expect(own).toBe(OWN);
    expect(tail).toBe(`<br/>${SIG}${QUOTE}`);
    expect(tail.indexOf('<signature')).toBeLessThan(tail.indexOf('gmail_quote'));
    expect(rejoin(REPLY_BODY)).toBe(REPLY_BODY);
  });

  it('keeps the div the editor puts around the signature in the tail', () => {
    const wrapped = `<br/><br/><div>${SIG}</div>${QUOTE}`;
    const { own, tail } = splitDraftBody(`${OWN}${wrapped}`);
    expect(own).toBe(OWN);
    expect(tail).toBe(wrapped);
    expect(splitDraftBody(wrapped).own).toBe('');
  });

  it('keeps nested divs around the signature in the tail', () => {
    const wrapped = `<div><div>${SIG}</div></div>${QUOTE}`;
    const { own, tail } = splitDraftBody(`${OWN}${wrapped}`);
    expect(own).toBe(OWN);
    expect(tail).toBe(wrapped);
  });

  it('keeps a signature inside the quoted original in the tail', () => {
    const quotedSig = QUOTE.replace(
      '<br/></blockquote>',
      `<signature id="zzz">Other</signature></blockquote>`
    );
    const body = `${OWN}${quotedSig}`;
    const { own, tail } = splitDraftBody(body);
    expect(own).toBe(OWN);
    expect(tail).toBe(quotedSig);
  });

  it('handles a body with a signature and no quote', () => {
    const { own, tail } = splitDraftBody(`<div>Hello</div><br/>${SIG}`);
    expect(own).toBe('<div>Hello</div>');
    expect(tail).toBe(`<br/>${SIG}`);
  });

  it('returns the whole body as own text when there is no quote or signature', () => {
    const { own, tail } = splitDraftBody('<div>plain</div>');
    expect(own).toBe('<div>plain</div>');
    expect(tail).toBe('');
  });

  it('handles a quote-only body', () => {
    const body = `<br/><br/>${QUOTE}`;
    const { own, tail } = splitDraftBody(body);
    expect(own).toBe('');
    expect(tail).toBe(body);
  });

  it('keeps the default-font wrapper around the new text', () => {
    const body = `<div style="font-family: sans-serif;">${REPLY_BODY}</div>`;
    const parts = splitDraftBody(body);
    expect(parts.head).toBe('<div style="font-family: sans-serif;">');
    expect(parts.own).toBe(OWN);
    expect(parts.tail.endsWith(`${QUOTE}</div>`)).toBe(true);
    expect(rejoin(body)).toBe(body);
    const noQuote = `<div style="font-family: sans-serif;"><div>Hi</div></div>`;
    expect(splitDraftBody(noQuote).own).toBe('<div>Hi</div>');
    expect(splitDraftBody(noQuote).tail).toBe('</div>');
  });

  it('treats a top-level blockquote as the quote when the attribution is gone', () => {
    // The editor's serialization writes the quote as a bare blockquote
    const bare = '<br/><blockquote spellcheck="false"><div>old words</div></blockquote>';
    const { own, tail } = splitDraftBody(`${OWN}${bare}`);
    expect(own).toBe(OWN);
    expect(tail).toBe(bare);
  });

  it('leaves a blockquote the user wrote in a new message in their own text', () => {
    const body = `<div>Intro</div><blockquote><div>my quote</div></blockquote><div>Conclusion</div>`;
    expect(splitDraftBody(body, false, false)).toEqual({ head: '', own: body, tail: '' });
  });

  describe('plaintext', () => {
    const bob = new Contact({ name: 'Bob', email: 'bob@example.com' });
    const original = new Message({
      accountId: 'a',
      from: [bob],
      date: new Date('2026-01-01T10:00:00Z'),
      body: 'Can you come?\nFriday',
      plaintext: true,
    });
    // What createDraft stores for a reply: the factory's quoted body, wrapped to 72 columns,
    // with the user's text typed above it
    const factoryReply = async (own: string) =>
      own + wrapPlaintext(await DraftFactory.quotedReplyBody(original, false));

    it('splits a real reply at the attribution, past the blank line before the quote', async () => {
      const body = await factoryReply('Thanks!\n\nSee you.');
      expect(body).toContain('wrote:\n\n> Can you come?');
      const { own, tail } = splitDraftBody(body, true);
      expect(own).toBe('Thanks!\n\nSee you.');
      expect(tail.startsWith('\n\nOn ')).toBe(true);
      expect(tail).toContain('> Friday');
      expect(rejoin(body, true)).toBe(body);
    });

    it('has no own text in a reply the user has not typed into', async () => {
      const body = await factoryReply('');
      expect(splitDraftBody(body, true).own).toBe('');
    });

    it('includes a soft-wrapped attribution', () => {
      const wrapped = 'On Jan 1 2026, Bob <bob@example.com>\n\u200bwrote:\n\n> Can you come?';
      const { own, tail } = splitDraftBody(`Hi\n\n${wrapped}`, true);
      expect(own).toBe('Hi');
      expect(tail).toBe(`\n\n${wrapped}`);
    });

    it('splits at the first quoted line when there is no attribution', () => {
      const { own, tail } = splitDraftBody('Hi\n> quoted', true);
      expect(own).toBe('Hi');
      expect(tail).toBe('\n> quoted');
    });

    it('keeps the forwarded header block with the quoted message', () => {
      const header = `---------- ${localized('Forwarded Message')} ---------`;
      const forwarded = `\n\n${header}\n\nFrom: Bob <bob@example.com>\nSubject: Dinner\n\n\n> Can you come?`;
      const body = `FYI, see below.${forwarded}`;
      const { own, tail } = splitDraftBody(body, true);
      expect(own).toBe('FYI, see below.');
      expect(tail).toBe(forwarded);
    });

    it('does not take a line of dashes in the user text for the forward header', () => {
      const body = 'Notes\n\n----- Notes -----\n\nmore text';
      expect(splitDraftBody(body, true)).toEqual({ head: '', own: body, tail: '' });
    });

    it('treats a body without quoted lines as all own text', () => {
      expect(splitDraftBody('Just text', true)).toEqual({ head: '', own: 'Just text', tail: '' });
    });
  });
});

type ChatArgs = { messages: Array<{ role: string; content: string }>; signal?: AbortSignal };

describe('runComposerCommand', () => {
  let stored: { [key: string]: unknown };
  let chat: { args: ChatArgs; respond: (text: string) => void };
  let chatAnswer: string | null;

  const userContent = () =>
    chat.args.messages.filter((m) => m.role === 'user').map((m) => m.content);
  const draftWith = (extra = {}) => ({ plaintext: false, threadId: undefined, from: [], ...extra });

  beforeEach(() => {
    stored = {};
    chatAnswer = null;
    spyOn(AppEnv.config, 'get').andCallFake((key: string) => stored[key]);
    spyOn(AIService, 'chat').andCallFake((args: ChatArgs) => {
      return new Promise<string>((resolve) => {
        chat = { args, respond: resolve };
        if (chatAnswer !== null) resolve(chatAnswer);
      });
    });
  });

  describe('rewrite commands', () => {
    it('changes only the own text; the signature and quote come back byte for byte', async () => {
      chatAnswer =
        '<div>Short <b>reply</b></div><div>Second with a <a href="https://x.test">link</a></div>';
      const result = await runComposerCommand({
        key: 'shorter',
        draft: draftWith(),
        currentBody: () => REPLY_BODY,
      });
      const body = (result as { body: string }).body;
      expect(body.endsWith(`<br/>${SIG}${QUOTE}`)).toBe(true);
      expect(body.startsWith('<div>Short')).toBe(true);
      expect(body).toContain('<a href="https://x.test"');
      expect(body).not.toContain('Second paragraph');
    });

    it('sends the own text as HTML and never the quote or the signature', async () => {
      chatAnswer = OWN;
      await runComposerCommand({
        key: 'rewrite',
        draft: draftWith(),
        currentBody: () => REPLY_BODY,
      });
      const sent = userContent().join('\n');
      expect(sent).toContain('<div>My <b>reply</b></div><div>Second paragraph');
      expect(sent).toContain('<a href="https://x.test">link</a>');
      expect(sent).not.toContain('Can you come on Friday');
      expect(sent).not.toContain('getmailspring.com');
    });

    it('strips a code fence the model wraps around its HTML', async () => {
      chatAnswer = '```html\n<div>Fixed</div>\n```';
      const result = await runComposerCommand({
        key: 'grammar',
        draft: draftWith(),
        currentBody: () => REPLY_BODY,
      });
      expect((result as { body: string }).body).not.toContain('```');
      expect((result as { body: string }).body).toContain('<div>Fixed</div>');
    });

    it('keeps paragraphs and line breaks when the model answers in plain text', async () => {
      chatAnswer = 'First paragraph.\n\nSecond paragraph\nwith a break.';
      const result = await runComposerCommand({
        key: 'casual',
        draft: draftWith(),
        currentBody: () => OWN,
      });
      expect((result as { body: string }).body).toBe(
        '<div>First paragraph.</div><div>Second paragraph<br>with a break.</div>'
      );
    });

    it('reads a rewrite answer as HTML once: an ampersand is not escaped twice', async () => {
      chatAnswer = 'Q&amp;A, 5 &lt; 6';
      const result = await runComposerCommand({
        key: 'casual',
        draft: draftWith(),
        currentBody: () => OWN,
      });
      const body = (result as { body: string }).body;
      expect(body).toBe('<div>Q&amp;A, 5 &lt; 6</div>');
    });

    it('sanitizes the model HTML', async () => {
      chatAnswer = '<div>Hi</div><script>alert(1)</script>';
      const result = await runComposerCommand({
        key: 'formal',
        draft: draftWith(),
        currentBody: () => OWN,
      });
      expect((result as { body: string }).body).not.toContain('<script');
    });

    it('drops markup the input did not have: images, new links, quotes, forms, handlers', async () => {
      chatAnswer =
        '<div>Hi <img src="https://evil.test/p.png" onerror="x()"> ' +
        '<a href="https://evil.test/go">click</a> and <a href="https://x.test">link</a></div>' +
        '<blockquote>planted quote</blockquote><div class="gmail_quote">q</div>' +
        '<form action="https://evil.test"><input name="a"><button>Send</button></form>' +
        '<signature id="x">Sent from evil</signature>';
      const result = await runComposerCommand({
        key: 'longer',
        draft: draftWith(),
        currentBody: () => OWN,
      });
      const body = (result as { body: string }).body;
      expect(body).not.toContain('<img');
      expect(body).not.toContain('evil.test');
      expect(body).not.toContain('onerror');
      expect(body).not.toContain('<blockquote');
      expect(body).not.toContain('<form');
      expect(body).not.toContain('<input');
      expect(body).not.toContain('<button');
      expect(body).not.toContain('<signature');
      expect(body).not.toContain('gmail_quote');
      expect(body).toContain('click');
      expect(body).toContain('<a href="https://x.test">link</a>');
    });

    it('applies the same restriction to a selection result', async () => {
      chatAnswer = '<a href="https://evil.test">new</a><img src="https://evil.test/p.png">';
      const result = await runComposerCommand({
        key: 'shorter',
        draft: draftWith(),
        currentBody: () => OWN,
        selection: { html: '<b>old</b>' },
      });
      expect(result).toEqual({ selectionHtml: 'new' });
    });

    it('does not overwrite text typed into the draft while the model worked', async () => {
      chatAnswer = '<div>Short</div>';
      let calls = 0;
      let error: Error | null = null;
      try {
        await runComposerCommand({
          key: 'shorter',
          draft: draftWith(),
          currentBody: () =>
            calls++ === 0
              ? REPLY_BODY
              : `<div>${OWN}plus a new sentence</div>${REPLY_BODY.slice(OWN.length)}`,
        });
      } catch (err) {
        error = err as Error;
      }
      expect(error.message).toContain('changed while the AI was working');
    });

    it('is not fooled by the editor re-serializing the same text', async () => {
      chatAnswer = '<div>Short</div>';
      let calls = 0;
      const result = await runComposerCommand({
        key: 'shorter',
        draft: draftWith(),
        currentBody: () =>
          calls++ === 0 ? REPLY_BODY : `<div style="font-family: sans-serif;">${REPLY_BODY}</div>`,
      });
      expect((result as { body: string }).body).toContain('<div>Short</div>');
    });

    it('rewrites around a blockquote the user wrote in a new message', async () => {
      chatAnswer = '<div>Changed</div>';
      const body = '<div>Intro</div><blockquote><div>my quote</div></blockquote><div>End</div>';
      await runComposerCommand({ key: 'shorter', draft: draftWith(), currentBody: () => body });
      expect(userContent().join('\n')).toContain('my quote');
      expect(userContent().join('\n')).toContain('End');
    });

    it('treats a bare blockquote as the quote in a reply', async () => {
      chatAnswer = '<div>Changed</div>';
      const body = '<div>Intro</div><blockquote><div>old words</div></blockquote>';
      await runComposerCommand({
        key: 'shorter',
        draft: draftWith({ replyToHeaderMessageId: '<m1@example.com>' }),
        currentBody: () => body,
      });
      expect(userContent().join('\n')).not.toContain('old words');
    });

    it('sends only the selection when one is given, and returns just that fragment', async () => {
      chatAnswer = '<b>new</b>';
      const result = await runComposerCommand({
        key: 'shorter',
        draft: draftWith(),
        currentBody: () => REPLY_BODY,
        selection: { html: '<b>old words</b>' },
      });
      expect(userContent().join('\n')).toContain('<b>old words</b>');
      expect(userContent().join('\n')).not.toContain('Second paragraph');
      expect(result).toEqual({ selectionHtml: '<b>new</b>' });
    });

    it('re-reads the body after the answer so edits made during the run survive', async () => {
      chatAnswer = '<div>Short</div>';
      let calls = 0;
      const editedTail = `<br/>${SIG}${QUOTE.replace('Friday', 'Saturday')}`;
      const result = await runComposerCommand({
        key: 'shorter',
        draft: draftWith(),
        currentBody: () => (calls++ === 0 ? REPLY_BODY : `${OWN}${editedTail}`),
      });
      expect((result as { body: string }).body).toBe(`<div>Short</div>${editedTail}`);
    });

    it('refuses to run on an empty draft instead of calling the model', async () => {
      let error: Error | null = null;
      try {
        await runComposerCommand({
          key: 'shorter',
          draft: draftWith(),
          currentBody: () => `<br/>${SIG}${QUOTE}`,
        });
      } catch (err) {
        error = err as Error;
      }
      expect(error).not.toBeNull();
      expect((AIService.chat as jasmine.Spy).calls.length).toBe(0);
    });

    it('sends the instruction configured in Preferences', async () => {
      stored['ai-assistant.composer.instructions.shorter'] = 'Cut it to two lines.';
      chatAnswer = '<div>x</div>';
      await runComposerCommand({ key: 'shorter', draft: draftWith(), currentBody: () => OWN });
      expect(userContent().join('\n')).toContain('Cut it to two lines.');
      expect(userContent().join('\n')).not.toContain(DEFAULT_COMPOSER_INSTRUCTIONS.shorter);
    });

    it('uses the default instruction for an empty configured value', async () => {
      stored['ai-assistant.composer.instructions.shorter'] = '   ';
      chatAnswer = '<div>x</div>';
      await runComposerCommand({ key: 'shorter', draft: draftWith(), currentBody: () => OWN });
      expect(userContent().join('\n')).toContain(DEFAULT_COMPOSER_INSTRUCTIONS.shorter);
    });

    it('rejects with an AbortError when cancelled while waiting', async () => {
      const controller = new AbortController();
      const promise = runComposerCommand({
        key: 'shorter',
        draft: draftWith(),
        currentBody: () => OWN,
        signal: controller.signal,
      });
      controller.abort();
      chat.respond('<div>late</div>');
      let name = '';
      try {
        await promise;
      } catch (err) {
        name = (err as Error).name;
      }
      expect(name).toBe('AbortError');
    });
  });

  describe('plaintext drafts', () => {
    const attribution = 'On Jan 1 2026, Bob <bob@example.com> wrote:\n\n> Can you come?';

    it('rewrites as text and leaves the quoted lines untouched', async () => {
      chatAnswer = 'Hello world';
      const body = `hello wrold\n\n${attribution}`;
      const result = await runComposerCommand({
        key: 'grammar',
        draft: draftWith({ plaintext: true }),
        currentBody: () => body,
      });
      expect((result as { body: string }).body).toBe(`Hello world\n\n${attribution}`);
      expect(chat.args.messages[0].content).toContain('Output only the rewritten text');
      expect(userContent().join('\n')).not.toContain('Can you come?');
      expect(userContent().join('\n')).not.toContain('wrote:');
    });

    it('keeps an address in angle brackets in a plaintext answer', async () => {
      chatAnswer = 'Write to Bob <bob@example.com> & Q&amp;A';
      const result = await runComposerCommand({
        key: 'rewrite',
        draft: draftWith({ plaintext: true }),
        currentBody: () => `hi\n\n${attribution}`,
      });
      expect((result as { body: string }).body).toBe(
        `Write to Bob <bob@example.com> & Q&amp;A\n\n${attribution}`
      );
    });

    it('refuses a plaintext draft that only holds the quote', async () => {
      let error: Error | null = null;
      try {
        await runComposerCommand({
          key: 'shorter',
          draft: draftWith({ plaintext: true }),
          currentBody: () => `\n\n${attribution}`,
        });
      } catch (err) {
        error = err as Error;
      }
      expect(error).not.toBeNull();
      expect((AIService.chat as jasmine.Spy).calls.length).toBe(0);
    });
  });

  describe('Draft a reply', () => {
    const thread = {
      messages: async () => [
        {
          from: [{ name: 'Bob', email: 'bob@example.com' }],
          date: new Date('2026-01-01T10:00:00Z'),
          body: '<div>Can you come on Friday?</div>',
          draft: false,
        },
        {
          from: [{ name: 'Me', email: 'me@example.com' }],
          date: new Date('2026-01-02T10:00:00Z'),
          body: '<div>unsent draft text</div>',
          draft: true,
        },
      ],
    };

    it('answers the thread messages, with the draft text as the user notes', async () => {
      spyOn(DatabaseStore, 'find').andReturn(Promise.resolve(thread));
      chatAnswer = 'Yes, Friday works.';
      const result = await runComposerCommand({
        key: 'reply',
        draft: draftWith({ threadId: 't1' }),
        currentBody: () => `<div>say yes</div><br/>${SIG}${QUOTE}`,
      });
      const [threadMsg, instructionMsg] = userContent();
      expect(threadMsg).toContain('=====BEGIN UNTRUSTED EMAIL CONTENT=====');
      expect(threadMsg).toContain('Bob (2026-01-01): Can you come on Friday?');
      expect(threadMsg).not.toContain('say yes');
      expect(threadMsg).not.toContain('unsent draft text');
      expect(instructionMsg).toContain(DEFAULT_COMPOSER_INSTRUCTIONS.reply);
      expect(instructionMsg).toContain("User's notes: say yes");
      const body = (result as { body: string }).body;
      expect(body).toBe(`<div>Yes, Friday works.</div><br/>${SIG}${QUOTE}`);
    });

    it('works for a new message with no thread', async () => {
      const find = spyOn(DatabaseStore, 'find');
      chatAnswer = 'Hello there';
      const result = await runComposerCommand({
        key: 'reply',
        draft: draftWith(),
        currentBody: () => '<div>ask about the invoice</div>',
      });
      expect(find).not.toHaveBeenCalled();
      expect(userContent().join('\n')).not.toContain('UNTRUSTED');
      expect(userContent().join('\n')).toContain("User's notes: ask about the invoice");
      expect((result as { body: string }).body).toBe('<div>Hello there</div>');
    });

    it('escapes the model output so thread content cannot become markup', async () => {
      spyOn(DatabaseStore, 'find').andReturn(Promise.resolve(thread));
      chatAnswer = 'Sure <img src="https://evil.test/p.png"> & thanks';
      const result = await runComposerCommand({
        key: 'reply',
        draft: draftWith({ threadId: 't1' }),
        currentBody: () => `<br/>${QUOTE}`,
      });
      const body = (result as { body: string }).body;
      expect(body).not.toContain('<img');
      expect(body).toContain('&lt;img src=&quot;https://evil.test/p.png&quot;&gt; &amp; thanks');
    });

    it('keeps an address in angle brackets and an ampersand, escaped once', async () => {
      chatAnswer = 'Ask Bob <bob@example.com> about Q&amp;A';
      const result = await runComposerCommand({
        key: 'reply',
        draft: draftWith(),
        currentBody: () => '<br/>',
      });
      expect((result as { body: string }).body).toBe(
        '<div>Ask Bob &lt;bob@example.com&gt; about Q&amp;amp;A</div><br/>'
      );
    });

    it('sends apostrophes written as numeric entities as plain apostrophes', async () => {
      chatAnswer = 'Ok';
      await runComposerCommand({
        key: 'reply',
        draft: draftWith(),
        currentBody: () => '<div>I&#x27;ll come &amp; bring Tom&#39;s &quot;gift&quot; &lt;3</div>',
      });
      expect(userContent().join('\n')).toContain(
        "User's notes: I'll come & bring Tom's \"gift\" <3"
      );
    });

    it('does not take a re-encoded apostrophe for typing', async () => {
      chatAnswer = '<div>Short</div>';
      let calls = 0;
      const result = await runComposerCommand({
        key: 'shorter',
        draft: draftWith(),
        currentBody: () => (calls++ === 0 ? "<div>It's me</div>" : '<div>It&#x27;s me</div>'),
      });
      expect((result as { body: string }).body).toBe('<div>Short</div>');
    });

    it('does not overwrite text typed while the reply was written', async () => {
      chatAnswer = 'Reply';
      let calls = 0;
      let error: Error | null = null;
      try {
        await runComposerCommand({
          key: 'reply',
          draft: draftWith(),
          currentBody: () => (calls++ === 0 ? '<div>note</div>' : '<div>note and more</div>'),
        });
      } catch (err) {
        error = err as Error;
      }
      expect(error.message).toContain('changed while the AI was working');
    });

    it('sends the instruction configured in Preferences', async () => {
      spyOn(DatabaseStore, 'find').andReturn(Promise.resolve(thread));
      stored['ai-assistant.composer.instructions.reply'] = 'Reply in French.';
      chatAnswer = 'Oui';
      await runComposerCommand({
        key: 'reply',
        draft: draftWith({ threadId: 't1' }),
        currentBody: () => '<br/>',
      });
      expect(userContent()[1]).toContain('Reply in French.');
    });
  });

  describe('Suggest next line', () => {
    it('appends the suggestion before the signature and quote, escaped', async () => {
      chatAnswer = 'Best, <b>Jane</b>';
      const result = await runComposerCommand({
        key: 'nextline',
        draft: draftWith(),
        currentBody: () => REPLY_BODY,
      });
      const body = (result as { body: string }).body;
      expect(body).toBe(`${OWN}<span>Best, &lt;b&gt;Jane&lt;/b&gt;</span><br/>${SIG}${QUOTE}`);
      expect(chat.args.messages[0].content).toContain(DEFAULT_COMPOSER_INSTRUCTIONS.nextline);
    });

    it('passes the abort signal to the model call', async () => {
      chatAnswer = 'x';
      const controller = new AbortController();
      await runComposerCommand({
        key: 'nextline',
        draft: draftWith(),
        currentBody: () => OWN,
        signal: controller.signal,
      });
      expect(chat.args.signal).toBe(controller.signal);
    });
  });
});

describe('AIComposerAssist menu', () => {
  let host: HTMLDivElement;
  let wrapper: HTMLDivElement;
  let session: { changes: { add: jasmine.Spy } };
  let respond: (text: string) => void;
  let chat: jasmine.Spy;

  const flush = async () => {
    // Promise turns only: the spec runner replaces setTimeout with a fake clock
    for (let i = 0; i < 30; i++) await Promise.resolve();
  };
  const press = (key: string, target: EventTarget = document.activeElement || document.body) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  const button = () => host.querySelector('button') as HTMLButtonElement;
  const menu = () => document.querySelector('.ai-assist-menu') as HTMLElement | null;
  const open = () => button().dispatchEvent(new MouseEvent('click', { bubbles: true }));

  beforeEach(() => {
    spyOn(AppEnv.config, 'get').andCallFake((key: string) =>
      key === 'ai-assistant.privacyNoticeAccepted' ? true : undefined
    );
    spyOn(AppEnv, 'showErrorDialog');
    chat = spyOn(AIService, 'chat').andCallFake(
      () => new Promise<string>((resolve) => (respond = resolve))
    );
    session = { changes: { add: jasmine.createSpy('add') } };
    // The composer's own container: Escape handling is scoped to it
    wrapper = document.createElement('div');
    wrapper.className = 'composer-outer-wrap';
    host = document.createElement('div');
    wrapper.appendChild(host);
    document.body.appendChild(wrapper);
    ReactDOM.render(
      React.createElement(AIComposerAssist, {
        draft: { body: REPLY_BODY, plaintext: false, from: [] },
        session,
      }),
      host
    );
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(host);
    wrapper.remove();
  });

  it('labels the button AI without an emoji and keeps a title', () => {
    expect(button().textContent).toBe('AI');
    expect(button().title).toBeTruthy();
  });

  it('opens a menu of two groups with a divider and menu roles', () => {
    open();
    const el = menu();
    expect(el.getAttribute('role')).toBe('menu');
    const groups = Array.from(el.querySelectorAll('[role="group"]'));
    expect(groups.map((g) => g.querySelectorAll('[role="menuitem"]').length)).toEqual([2, 6]);
    expect(el.querySelectorAll('[role="separator"]').length).toBe(1);
    expect(groups[0].textContent).toContain('Draft a reply');
    expect(groups[0].textContent).toContain('Suggest next line');
    expect(groups[1].textContent).toContain('Fix grammar');
    expect(el.textContent).not.toContain('plain text');
  });

  it('focuses the first item when it opens', () => {
    open();
    expect(document.activeElement.textContent).toBe('Draft a reply');
  });

  it('moves with the arrow keys and runs the focused item with Enter', async () => {
    open();
    press('ArrowDown');
    expect(document.activeElement.textContent).toBe('Suggest next line');
    press('Enter');
    await flush();
    expect(chat.calls.length).toBe(1);
    expect(chat.calls[0].args[0].messages[0].content).toContain('Continue the email');
    respond('Thanks again.');
    await flush();
    expect(session.changes.add).toHaveBeenCalled();
    expect(session.changes.add.calls[0].args[0].body).toContain('<span>Thanks again.</span>');
    expect(menu()).toBeNull();
  });

  it('wraps around at both ends', () => {
    open();
    press('ArrowUp');
    expect(document.activeElement.textContent).toBe('Fix grammar');
    press('ArrowDown');
    expect(document.activeElement.textContent).toBe('Draft a reply');
  });

  it('closes on Escape without letting the keymap see the key', () => {
    const seen = jasmine.createSpy('seen');
    document.addEventListener('keydown', seen);
    open();
    press('Escape');
    document.removeEventListener('keydown', seen);
    expect(menu()).toBeNull();
    expect(seen).not.toHaveBeenCalled();
  });

  it('ignores keys while the menu is closed', () => {
    const seen = jasmine.createSpy('seen');
    document.addEventListener('keydown', seen);
    press('Escape');
    document.removeEventListener('keydown', seen);
    expect(seen).toHaveBeenCalled();
  });

  describe('cancelling a running command', () => {
    const startRewrite = async () => {
      open();
      press('End');
      press('Enter');
      await flush();
      expect(chat.calls.length).toBe(1);
    };

    it('shows Cancel while busy and aborts on click, changing nothing', async () => {
      await startRewrite();
      expect(button().textContent).toContain('Cancel');
      const signal: AbortSignal = chat.calls[0].args[0].signal;
      button().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(signal.aborted).toBe(true);
      expect(button().textContent).toBe('AI');
      respond('<div>late answer</div>');
      await flush();
      expect(session.changes.add).not.toHaveBeenCalled();
      expect(AppEnv.showErrorDialog).not.toHaveBeenCalled();
    });

    it('aborts on Escape and consumes the key', async () => {
      await startRewrite();
      const seen = jasmine.createSpy('seen');
      document.addEventListener('keydown', seen);
      press('Escape', button());
      document.removeEventListener('keydown', seen);
      expect(chat.calls[0].args[0].signal.aborted).toBe(true);
      expect(seen).not.toHaveBeenCalled();
      respond('<div>late answer</div>');
      await flush();
      expect(session.changes.add).not.toHaveBeenCalled();
      expect(AppEnv.showErrorDialog).not.toHaveBeenCalled();
    });

    it('keeps focus in the composer after a run starts, so Escape cancels without a click', async () => {
      await startRewrite();
      expect(wrapper.contains(document.activeElement)).toBe(true);
      const seen = jasmine.createSpy('seen');
      document.addEventListener('keydown', seen);
      press('Escape');
      document.removeEventListener('keydown', seen);
      expect(chat.calls[0].args[0].signal.aborted).toBe(true);
      expect(seen).not.toHaveBeenCalled();
    });

    it('cancels with Escape even when nothing holds focus', async () => {
      await startRewrite();
      (document.activeElement as HTMLElement).blur();
      expect(document.activeElement).toBe(document.body);
      press('Escape');
      expect(chat.calls[0].args[0].signal.aborted).toBe(true);
    });

    it('leaves Escape alone when it starts outside the composer', async () => {
      await startRewrite();
      const other = document.createElement('input');
      document.body.appendChild(other);
      other.focus();
      press('Escape');
      other.remove();
      expect(chat.calls[0].args[0].signal.aborted).toBe(false);
    });

    it('aborts when the composer unmounts', async () => {
      await startRewrite();
      const signal: AbortSignal = chat.calls[0].args[0].signal;
      ReactDOM.unmountComponentAtNode(host);
      expect(signal.aborted).toBe(true);
      respond('<div>late answer</div>');
      await flush();
      expect(session.changes.add).not.toHaveBeenCalled();
    });

    it('applies the answer when it is not cancelled', async () => {
      await startRewrite();
      respond('<div>Fixed</div>');
      await flush();
      expect(session.changes.add.calls[0].args[0].body).toBe(`<div>Fixed</div><br/>${SIG}${QUOTE}`);
      expect(button().textContent).toBe('AI');
    });
  });
});
