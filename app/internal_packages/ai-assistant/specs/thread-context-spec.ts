import { loadThreadMessages } from '../lib/thread-context';

describe('loadThreadMessages', () => {
  const message = (body: string, draft: boolean) => ({
    from: [{ name: 'Bob', email: 'bob@example.com' }],
    date: new Date('2026-01-01T10:00:00Z'),
    body,
    draft,
    files: [],
  });
  const thread = {
    messages: async () => [
      message('<div>received</div>', false),
      message('<div>unsent</div>', true),
    ],
  };

  it('includes drafts by default, as the chat panel needs them', async () => {
    const msgs = await loadThreadMessages(thread);
    expect(msgs.map((m) => m.text)).toEqual(['received', 'unsent']);
  });

  it('leaves drafts out when asked', async () => {
    const msgs = await loadThreadMessages(thread, { excludeDrafts: true });
    expect(msgs.map((m) => m.text)).toEqual(['received']);
  });

  it('returns nothing without a thread', async () => {
    expect(await loadThreadMessages(null, { excludeDrafts: true })).toEqual([]);
  });
});
