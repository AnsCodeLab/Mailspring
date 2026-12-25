import { CategoryStore, Message } from 'mailspring-exports';
import AutoloadImagesStore from '../lib/autoload-images-store';

describe('AutoloadImagesStore.shouldBlockImagesIn', function () {
  const spamFolder = { id: 'spam-folder' };

  function messageWith(folders: { [id: string]: unknown } | undefined) {
    return Object.assign(Object.create(Message.prototype), {
      accountId: 'a1',
      id: 'm1',
      folders,
      body: '<img src="https://example.com/x.png">',
      fromContact: () => ({ email: 'sender@example.com' }),
    }) as Message;
  }

  beforeEach(function () {
    spyOn(AppEnv.config, 'get').andCallFake((key: string) =>
      key === 'core.reading.autoloadImages' ? true : undefined
    );
  });

  it('does not throw for a message whose folders are not resolved yet', function () {
    spyOn(CategoryStore, 'getSpamCategory').andReturn(spamFolder as never);
    expect(AutoloadImagesStore.shouldBlockImagesIn(messageWith(undefined))).toBe(false);
  });

  it('does not throw when there is no spam folder and the message has no folders', function () {
    spyOn(CategoryStore, 'getSpamCategory').andReturn(undefined);
    expect(AutoloadImagesStore.shouldBlockImagesIn(messageWith(undefined))).toBe(false);
  });

  it('still blocks images for a message in the spam folder', function () {
    spyOn(CategoryStore, 'getSpamCategory').andReturn(spamFolder as never);
    expect(AutoloadImagesStore.shouldBlockImagesIn(messageWith({ [spamFolder.id]: {} }))).toBe(
      true
    );
  });
});
