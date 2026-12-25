import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChatTurn } from '../lib/chat-turn';

describe('ChatTurn', () => {
  const noop = () => {};

  it('renders an assistant reply without an avatar or decorative glyph', () => {
    const html = renderToStaticMarkup(<ChatTurn role="assistant">The answer is 42.</ChatTurn>);
    expect(html).toContain('class="ai-turn assistant"');
    expect(html).toContain('The answer is 42.');
    expect(html).not.toContain('ai-avatar');
    expect(html).not.toContain('✦');
    expect(html).not.toContain('✨');
  });

  it('renders a user message with the user role class and no avatar', () => {
    const html = renderToStaticMarkup(<ChatTurn role="user">Summarize this</ChatTurn>);
    expect(html).toContain('class="ai-turn user"');
    expect(html).not.toContain('ai-avatar');
  });

  it('puts copy, retry and draft actions below the bubble, not beside it', () => {
    const html = renderToStaticMarkup(
      <ChatTurn
        role="assistant"
        draftLabel="Use as draft reply"
        onDraft={noop}
        actions={[
          { kind: 'copy', title: 'Copy', onClick: noop },
          { kind: 'retry', title: 'Retry', onClick: noop },
        ]}
      >
        Reply
      </ChatTurn>
    );
    const bubbleEnd = html.indexOf('</div>', html.indexOf('ai-bubble'));
    expect(html.indexOf('ai-turn-footer')).toBeGreaterThan(bubbleEnd);
    expect(html.indexOf('ai-bubble-draft-btn')).toBeGreaterThan(html.indexOf('ai-turn-footer'));
    expect(html).toContain('title="Copy"');
    expect(html).toContain('title="Retry"');
    expect(html.match(/ai-turn-action-btn/g)).toHaveLength(2);
  });

  it('omits the footer when there is nothing to act on', () => {
    const html = renderToStaticMarkup(<ChatTurn role="assistant">Streaming…</ChatTurn>);
    expect(html).not.toContain('ai-turn-footer');
  });
});
