import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  APP_LAUNCH_TIMEOUT_MS,
  commentWebLink,
  findLinkedChat,
  forwardOriginLink,
  forwardOriginTarget,
  isExternalWebLink,
  launchTelegramApp,
  linkTarget,
  markedChatId,
  messageWebLink,
  miniAppDeepLink,
  parseTelegramLink,
  targetAppLink,
  usernameAppLink,
} from '../../apps/web/src/links';
import type { ChatDto, DialogDto, MessageForwardDto } from '../../apps/web/src/types';

function chat(id: number, username: string | null): ChatDto {
  return {
    id,
    kind: 'user',
    title: `chat ${String(id)}`,
    username,
    photo: null,
    canSendMessages: true,
    canDeleteMessages: true,
    canPinMessages: true,
    canLeave: false,
    canBlock: false,
    canSetAutoDelete: false,
    canEditProfile: false,
    presence: null,
  };
}

/**
A peer of any kind, for the address builders that care about the kind.
*/
function peer(id: number, username: string | null, kind: ChatDto['kind'] = 'channel'): ChatDto {
  return {
    id,
    kind,
    title: `chat ${String(id)}`,
    username,
    photo: null,
    canSendMessages: true,
    canDeleteMessages: true,
    canPinMessages: true,
    canLeave: false,
    canBlock: false,
    canSetAutoDelete: false,
    canEditProfile: false,
    presence: null,
  };
}

/**
A forward header with every field defaulted, for the target and link builders.
*/
function forward(overrides: Partial<MessageForwardDto>): MessageForwardDto {
  return {
    senderId: null,
    senderName: null,
    senderUsername: null,
    date: 0,
    fromChatId: null,
    fromMessageId: null,
    signature: null,
    ...overrides,
  };
}

describe('parseTelegramLink', () => {
  it('reads a public username, however the host is spelled', () => {
    const expected = {
      chat: { username: 'durov' },
      invite: null,
      stickerSet: null,
      postId: null,
      topicId: null,
      commentId: null,
      deepLink: 'tg://resolve?domain=durov',
      webUrl: 'https://t.me/durov',
    };
    expect(parseTelegramLink('https://t.me/Durov')).toEqual(expected);
    expect(parseTelegramLink('https://www.telegram.me/durov')).toEqual(expected);
    expect(parseTelegramLink('https://telegram.dog/durov')).toEqual(expected);
    expect(parseTelegramLink('  https://t.me/durov  ')).toEqual(expected);
  });

  it('reads a post and its comment', () => {
    expect(parseTelegramLink('https://t.me/durov/42?comment=7')).toEqual({
      chat: { username: 'durov' },
      invite: null,
      stickerSet: null,
      postId: 42,
      topicId: null,
      commentId: 7,
      deepLink: 'tg://resolve?domain=durov&post=42&comment=7',
      webUrl: 'https://t.me/durov/42?comment=7',
    });
    // A comment only ever attaches to a post.
    expect(parseTelegramLink('https://t.me/durov?comment=7')?.commentId).toBeNull();
  });

  it('reads two numeric segments as a forum topic and its post', () => {
    expect(parseTelegramLink('https://t.me/c/1234567890/10/42')).toEqual({
      chat: { internalId: 1_234_567_890 },
      invite: null,
      stickerSet: null,
      postId: 42,
      topicId: 10,
      commentId: null,
      deepLink: 'tg://privatepost?channel=1234567890&post=42&topic=10',
      webUrl: null,
    });
    expect(parseTelegramLink('https://t.me/durov/10/42?comment=7')).toEqual({
      chat: { username: 'durov' },
      invite: null,
      stickerSet: null,
      postId: 42,
      topicId: 10,
      commentId: 7,
      deepLink: 'tg://resolve?domain=durov&post=42&topic=10&comment=7',
      webUrl: 'https://t.me/durov/10/42?comment=7',
    });
    expect(parseTelegramLink('https://t.me/s/durov/10/42')?.topicId).toBe(10);
    // A lone numeric segment stays the post, with no topic named.
    expect(parseTelegramLink('https://t.me/durov/42')?.topicId).toBeNull();
    expect(parseTelegramLink('https://t.me/c/1234567890/42')?.topicId).toBeNull();
  });

  it('reads the topic param on tg:// forms and rejects a broken pair', () => {
    expect(parseTelegramLink('tg://resolve?domain=durov&topic=10&post=42')).toEqual(parseTelegramLink('https://t.me/durov/10/42'));
    expect(parseTelegramLink('tg://privatepost?channel=1234567890&topic=10&post=42')).toEqual(
      parseTelegramLink('https://t.me/c/1234567890/10/42'),
    );
    expect(parseTelegramLink('https://t.me/c/1234567890/10/nope')).toBeNull();
    expect(parseTelegramLink('https://t.me/durov/10/nope')).toBeNull();
  });

  it('reads the channel-preview path as the channel itself', () => {
    expect(parseTelegramLink('https://t.me/s/durov')?.chat).toEqual({ username: 'durov' });
    expect(parseTelegramLink('https://t.me/s/durov/42')?.postId).toBe(42);
  });

  it('reads a private channel by its raw id, with no https fallback', () => {
    expect(parseTelegramLink('https://t.me/c/1234567890/55')).toEqual({
      chat: { internalId: 1_234_567_890 },
      invite: null,
      stickerSet: null,
      postId: 55,
      topicId: null,
      commentId: null,
      deepLink: 'tg://privatepost?channel=1234567890&post=55',
      webUrl: null,
    });
    expect(parseTelegramLink('https://t.me/c/1234567890')?.postId).toBeNull();
  });

  it('reads invite links, which name no chat but carry the hash', () => {
    expect(parseTelegramLink('https://t.me/+AbCd-123')).toEqual({
      chat: null,
      invite: 'AbCd-123',
      stickerSet: null,
      postId: null,
      topicId: null,
      commentId: null,
      deepLink: 'tg://join?invite=AbCd-123',
      webUrl: 'https://t.me/+AbCd-123',
    });
    expect(parseTelegramLink('https://t.me/joinchat/AbCd-123')).toEqual(parseTelegramLink('https://t.me/+AbCd-123'));
    expect(parseTelegramLink('https://t.me/+AbCd-123?join=1')?.invite).toBe('AbCd-123');
    expect(parseTelegramLink('tg://join?invite=abc')?.invite).toBe('abc');
    expect(parseTelegramLink('https://t.me/addstickers/UtyaDuck')).toEqual({
      chat: null,
      invite: null,
      stickerSet: 'UtyaDuck',
      postId: null,
      topicId: null,
      commentId: null,
      deepLink: 'tg://addstickers?set=UtyaDuck',
      webUrl: 'https://t.me/addstickers/UtyaDuck',
    });
  });

  it('leaves an invite without a usable hash to the browser', () => {
    expect(parseTelegramLink('https://t.me/+')).toBeNull();
    expect(parseTelegramLink('https://t.me/joinchat/')).toBeNull();
    expect(parseTelegramLink('https://t.me/+not%20a%20hash')).toBeNull();
  });

  it('normalizes the tg:// forms to the same targets', () => {
    expect(parseTelegramLink('tg://resolve?domain=durov&post=5')).toEqual(parseTelegramLink('https://t.me/durov/5'));
    expect(parseTelegramLink('tg://privatepost?channel=1234567890&post=7')).toEqual(parseTelegramLink('https://t.me/c/1234567890/7'));
    expect(parseTelegramLink('tg://join?invite=abc')?.deepLink).toBe('tg://join?invite=abc');
    expect(parseTelegramLink('tg://addstickers?set=x')?.webUrl).toBe('https://t.me/addstickers/x');
  });

  it('passes an unknown tg:// operation through for the app to sort out', () => {
    expect(parseTelegramLink('tg://settings')).toEqual({
      chat: null,
      invite: null,
      stickerSet: null,
      postId: null,
      topicId: null,
      commentId: null,
      deepLink: 'tg://settings',
      webUrl: null,
    });
  });

  it('leaves anything that is not a Telegram link to the browser', () => {
    for (const url of [
      'https://example.com/durov',
      'https://t.me/share/url?url=https%3A%2F%2Fexample.com',
      'https://t.me/proxy?server=x',
      'https://t.me/c/not-a-number',
      'https://t.me/durov/not-a-post',
      'mailto:a@b.co',
      'javascript:alert(1)',
      'tg-not-a-link',
      't.me/durov',
      '',
    ]) {
      expect(parseTelegramLink(url), url).toBeNull();
    }
  });
});

describe('isExternalWebLink', () => {
  it('claims HTTP(S) links outside the Telegram hosts', () => {
    for (const url of [
      'https://example.com/page',
      'http://sub.example.co.uk/a?b=c',
      '  https://EXAMPLE.com/page  ',
      'https://www.openstreetmap.org/?mlat=1&mlon=2',
      'https://t.me.evil.example/durov',
    ]) {
      expect(isExternalWebLink(url), url).toBe(true);
    }
  });

  it('leaves Telegram hosts, other schemes and same-origin links alone', () => {
    for (const url of [
      'https://t.me/durov',
      'https://www.telegram.me/durov',
      'https://telegram.dog/durov/42',
      'tg://resolve?domain=durov',
      'mailto:a@b.co',
      'tel:+123456',
      'javascript:alert(1)',
      '/user/file?documentId=1',
      'not a url',
      '',
    ]) {
      expect(isExternalWebLink(url), url).toBe(false);
    }
  });
});

describe('miniAppDeepLink', () => {
  it('turns a Main Mini App link into the resolve deep link', () => {
    expect(miniAppDeepLink('https://t.me/BotFather?startapp=abc&mode=compact')).toBe(
      'tg://resolve?domain=botfather&startapp=abc&mode=compact',
    );
    expect(miniAppDeepLink('https://t.me/BotFather?startapp')).toBe('tg://resolve?domain=botfather&startapp');
  });

  it('turns a direct Mini App link into the resolve deep link', () => {
    expect(miniAppDeepLink('https://t.me/BotFather/create')).toBe('tg://resolve?domain=botfather&appname=create');
    expect(miniAppDeepLink('https://t.me/BotFather/create?startapp=abc')).toBe('tg://resolve?domain=botfather&appname=create&startapp=abc');
  });

  it('leaves ordinary chat, post and non-Telegram links alone', () => {
    expect(miniAppDeepLink('https://t.me/durov')).toBeNull();
    expect(miniAppDeepLink('https://t.me/BotFather/123')).toBeNull();
    expect(miniAppDeepLink('https://t.me/share/url?url=https%3A%2F%2Fexample.com')).toBeNull();
    expect(miniAppDeepLink('https://example.com/BotFather?startapp=abc')).toBeNull();
    expect(miniAppDeepLink('not a link')).toBeNull();
  });
});

describe('findLinkedChat', () => {
  const dialogs: DialogDto[] = [
    {
      chat: chat(2, 'Bob'),
      lastMessage: null,
      unread: 0,
      readInboxMaxId: 0,
      readOutboxMaxId: 0,
      pinned: false,
      muted: false,
      archived: false,
      autoDeletePeriodSeconds: null,
    },
    {
      chat: chat(markedChatId(1_234_567_890), null),
      lastMessage: null,
      unread: 0,
      readInboxMaxId: 0,
      readOutboxMaxId: 0,
      pinned: false,
      muted: false,
      archived: false,
      autoDeletePeriodSeconds: null,
    },
    {
      chat: chat(4, null),
      lastMessage: null,
      unread: 0,
      readInboxMaxId: 0,
      readOutboxMaxId: 0,
      pinned: false,
      muted: false,
      archived: false,
      autoDeletePeriodSeconds: null,
    },
  ];

  it('matches a username case-insensitively', () => {
    expect(findLinkedChat(dialogs, { username: 'bob' })).toBe(dialogs[0].chat);
    expect(findLinkedChat(dialogs, { username: 'nobody' })).toBeNull();
  });

  it('matches a private-channel id through its marked form', () => {
    expect(linkTarget({ internalId: 1_234_567_890 })).toEqual({ chatId: -1_001_234_567_890 });
    expect(findLinkedChat(dialogs, linkTarget({ internalId: 1_234_567_890 }))).toBe(dialogs[1].chat);
    expect(findLinkedChat(dialogs, linkTarget({ internalId: 42 }))).toBeNull();
  });
});

describe('forwardOriginTarget', () => {
  it('prefers the durable username', () => {
    expect(forwardOriginTarget(forward({ senderId: 42, senderUsername: 'carol' }))).toEqual({ username: 'carol' });
  });

  it('falls back to the sender id, then the source chat', () => {
    expect(forwardOriginTarget(forward({ senderId: 42 }))).toEqual({ chatId: 42 });
    expect(forwardOriginTarget(forward({ fromChatId: markedChatId(7) }))).toEqual({ chatId: markedChatId(7) });
  });

  it('has no target for a hidden forward', () => {
    expect(forwardOriginTarget(forward({ senderName: 'Anonymous' }))).toBeNull();
  });
});

describe('targetAppLink', () => {
  it('uses a public username with its web fallback', () => {
    expect(targetAppLink({ username: 'durov' })).toEqual({
      deepLink: 'tg://resolve?domain=durov',
      webUrl: 'https://t.me/durov',
    });
  });

  it('addresses a person and a private channel by id', () => {
    expect(targetAppLink({ chatId: 42 })).toEqual({ deepLink: 'tg://user?id=42', webUrl: null });
    expect(targetAppLink({ chatId: markedChatId(1_234_567_890) })).toEqual({
      deepLink: 'tg://privatepost?channel=1234567890',
      webUrl: null,
    });
  });

  it('has no address for a basic group', () => {
    expect(targetAppLink({ chatId: -42 })).toBeNull();
  });
});

describe('messageWebLink', () => {
  it('links a public channel post by its username', () => {
    expect(messageWebLink(peer(-1_000_000_000_020, 'announce'), 7)).toBe('https://t.me/announce/7');
  });

  it('links a private supergroup post through its raw id', () => {
    expect(messageWebLink(peer(-1_000_000_000_030, null, 'supergroup'), 42)).toBe('https://t.me/c/30/42');
  });

  it('has no message link for a user chat or a basic group', () => {
    expect(messageWebLink(chat(2, 'bob'), 10)).toBeNull();
    expect(messageWebLink(peer(-3, 'team', 'group'), 10)).toBeNull();
  });
});

describe('commentWebLink', () => {
  it('names the discussion message in the query', () => {
    expect(commentWebLink(peer(-1_000_000_000_020, 'announce'), 7, 11)).toBe('https://t.me/announce/7?comment=11');
  });

  it('is null when the channel has no message link', () => {
    expect(commentWebLink(chat(2, 'bob'), 7, 11)).toBeNull();
  });
});

describe('forwardOriginLink', () => {
  it('prefers a public username, which has a web fallback too', () => {
    expect(forwardOriginLink(forward({ senderId: 42, senderUsername: 'carol' }))).toEqual({
      chat: { username: 'carol' },
      invite: null,
      stickerSet: null,
      postId: null,
      topicId: null,
      commentId: null,
      deepLink: 'tg://resolve?domain=carol',
      webUrl: 'https://t.me/carol',
    });
  });

  it('addresses a user without a username by id', () => {
    expect(forwardOriginLink(forward({ senderId: 42 }))).toMatchObject({
      deepLink: 'tg://user?id=42',
      webUrl: null,
    });
  });

  it('addresses a private channel through its marked id', () => {
    const id = markedChatId(1_234_567_890);
    expect(forwardOriginLink(forward({ senderId: id }))).toMatchObject({
      deepLink: 'tg://privatepost?channel=1234567890',
      webUrl: null,
    });
  });

  it('falls back to the saved-messages source chat', () => {
    expect(forwardOriginLink(forward({ senderId: null, fromChatId: markedChatId(7) }))).toMatchObject({
      deepLink: 'tg://privatepost?channel=7',
    });
  });

  it('returns null for a hidden sender or a basic group', () => {
    expect(forwardOriginLink(forward({ senderId: null, senderName: 'Anonymous' }))).toBeNull();
    expect(forwardOriginLink(forward({ senderId: -42 }))).toBeNull();
  });
});

describe('usernameAppLink', () => {
  it('names the app and the browser address of a public chat', () => {
    expect(usernameAppLink('durov')).toEqual({
      deepLink: 'tg://resolve?domain=durov',
      webUrl: 'https://t.me/durov',
    });
  });
});

describe('launchTelegramApp', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const frame of document.querySelectorAll('iframe')) frame.remove();
  });

  it('loads the deep link in a hidden frame and reaches for the web only after the wait', () => {
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    vi.useFakeTimers();

    launchTelegramApp('tg://resolve?domain=durov', 'https://t.me/durov');
    const frame = document.querySelector('iframe');
    expect(frame?.hidden).toBe(true);
    expect(frame?.getAttribute('src')).toBe('tg://resolve?domain=durov');
    expect(open).not.toHaveBeenCalled();

    vi.advanceTimersByTime(APP_LAUNCH_TIMEOUT_MS);
    expect(open).toHaveBeenCalledWith('https://t.me/durov', '_blank', 'noopener,noreferrer');
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('cancels the fallback once the app takes the tab over', () => {
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    vi.useFakeTimers();

    launchTelegramApp('tg://resolve?domain=durov', 'https://t.me/durov');
    globalThis.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(APP_LAUNCH_TIMEOUT_MS * 2);
    expect(open).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('cancels the fallback when the tab is hidden', () => {
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    vi.useFakeTimers();

    launchTelegramApp('tg://resolve?domain=durov', 'https://t.me/durov');
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    vi.advanceTimersByTime(APP_LAUNCH_TIMEOUT_MS * 2);

    expect(open).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('opens no fallback for a link that has none', () => {
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    vi.useFakeTimers();

    launchTelegramApp('tg://privatepost?channel=1&post=2', null);
    vi.advanceTimersByTime(APP_LAUNCH_TIMEOUT_MS);
    expect(open).not.toHaveBeenCalled();
  });
});
