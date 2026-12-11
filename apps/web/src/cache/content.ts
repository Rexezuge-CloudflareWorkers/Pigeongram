import type { ChatThread } from '../thread-state';
import type { BotCommandDto, ChatDto, MessageDto, PeerId, StickerSetDto } from '../types';
import { cacheAll } from './db';
import { isCommentsSnapshot, isMessageList, isMessageWindow, isPinnedSnapshot, isStickerSet } from './policy';
import { forget, read, readDialogs, write, writeDialogs } from './store';
import { threadMessageLimit } from './settings';

/**
The projections beyond the original chat list, window, profile and sticker
library: older pages, post comments, pinned lists, the scheduled queue, full
sticker packs and the address book. All of them are paints. Every read goes
through the same TTL, kind switch and size cap as the original four.
*/

export interface MessageWindow {
  chatId: PeerId;
  /**
  The loaded message the page was fetched from; its store key.
  */
  anchorId: number;
  messages: MessageDto[];
  hasMoreOlder: boolean;
}

export interface CommentsSnapshot {
  chatId: PeerId;
  postId: number;
  comments: MessageDto[];
  count: number;
  nextOffset: { id: number; date: number } | null;
  discussionChatId: PeerId | null;
  discussionMessageId: number | null;
  commands: BotCommandDto[];
}

export interface PinnedSnapshot {
  chatId: PeerId;
  /**
  The forum topic the list belongs to, when it was read above General.
  Absent (and `1`) is the whole chat's list, matching the engine's read.
  */
  topicId?: number | null;
  messages: MessageDto[];
  nextOffsetId: number | null;
}

function pageKey(chatId: PeerId, oldestId: number): string {
  return `${chatId}:${oldestId}`;
}

function commentsKey(chatId: PeerId, postId: number): string {
  return `${chatId}:${postId}`;
}

function packKey(set: Pick<StickerSetDto, 'id' | 'accessHash'>): string {
  return `${set.id}:${set.accessHash}`;
}

function trim<T extends MessageDto>(messages: readonly T[]): T[] {
  return messages.slice(-threadMessageLimit());
}

export const readPage = (chatId: PeerId, oldestId: number): Promise<MessageWindow | null> =>
  read<MessageWindow>('pages', pageKey(chatId, oldestId), isMessageWindow);

export async function writePage(window: MessageWindow): Promise<void> {
  await write('pages', pageKey(window.chatId, window.anchorId), { ...window, messages: trim(window.messages) }, isMessageWindow);
}

export const readComments = (chatId: PeerId, postId: number): Promise<CommentsSnapshot | null> =>
  read<CommentsSnapshot>('comments', commentsKey(chatId, postId), isCommentsSnapshot);

export async function writeComments(snapshot: CommentsSnapshot): Promise<void> {
  await write(
    'comments',
    commentsKey(snapshot.chatId, snapshot.postId),
    { ...snapshot, comments: trim(snapshot.comments) },
    isCommentsSnapshot,
  );
}

/**
The pinned list's store key: above General each topic keeps its own list
(`chatId:topicId`), beside the whole chat's plain key. General and a plain
chat share the one whole-chat key, exactly as the engine's unfiltered pinned
search reads them, so a snapshot written before topics existed stays the
whole chat's paint.
*/
function pinnedKey(chatId: PeerId, topicId?: number | null): string {
  return topicId !== undefined && topicId !== null && topicId > 1 ? `${chatId}:${topicId}` : String(chatId);
}

export const readPinned = (chatId: PeerId, topicId?: number | null): Promise<PinnedSnapshot | null> =>
  read<PinnedSnapshot>('pinned', pinnedKey(chatId, topicId), isPinnedSnapshot);

export const writePinned = (snapshot: PinnedSnapshot): Promise<void> =>
  write('pinned', pinnedKey(snapshot.chatId, snapshot.topicId), { ...snapshot, messages: trim(snapshot.messages) }, isPinnedSnapshot);

export const readScheduled = (chatId: PeerId): Promise<MessageDto[] | null> =>
  read<MessageDto[]>('scheduled', String(chatId), isMessageList);

export const writeScheduled = (chatId: PeerId, messages: readonly MessageDto[]): Promise<void> =>
  write('scheduled', String(chatId), trim(messages), isMessageList);

export const readPack = (set: Pick<StickerSetDto, 'id' | 'accessHash'>): Promise<StickerSetDto | null> =>
  read<StickerSetDto>('packs', packKey(set), isStickerSet);

export const writePack = (set: StickerSetDto): Promise<void> => write('packs', packKey(set), set, isStickerSet);

export const readContacts = (): Promise<ChatDto[] | null> => read<ChatDto[]>('contacts', 'contacts', isMessageList);

export const writeContacts = (contacts: readonly ChatDto[]): Promise<void> => write('contacts', 'contacts', contacts, isMessageList);

/**
Deletions, pins and the scheduled queue invalidate the affected projection
rather than trying to rewrite it from ids alone. The bridge read on the next
open is still the truth; these helpers only stop a stale paint.
*/
export async function dropComments(chatId: PeerId, postId: number): Promise<void> {
  await forget('comments', commentsKey(chatId, postId));
}

/**
Forgets every pinned list of a chat: the whole chat's and each topic's. A
pin anywhere in the chat changes the whole-chat list and its own topic's, so
neither paint may survive it.
*/
async function forgetPinnedForChat(chatId: PeerId): Promise<void> {
  const key = String(chatId);
  for (const record of await cacheAll('pinned')) {
    if (record.key === key || record.key.startsWith(`${key}:`)) await forget('pinned', record.key);
  }
}

export async function dropPinned(chatId: PeerId): Promise<void> {
  await forgetPinnedForChat(chatId);
}

export async function dropScheduled(chatId: PeerId): Promise<void> {
  await forget('scheduled', String(chatId));
}

/**
Removes deleted ids from the stored newest window and every stored older
page of one chat. An empty window is dropped: there is nothing left to
paint, and the next open reads the bridge.
*/
export async function dropDeletedMessages(chatId: PeerId, messageIds: readonly number[]): Promise<void> {
  if (messageIds.length === 0) return;
  const removed = new Set(messageIds);
  // Every topic window of the chat (and the legacy plain key) loses the ids:
  // a deleted message may sit in any of them, and a stale paint would
  // resurrect it in that topic.
  for (const record of await cacheAll('threads')) {
    if (record.key !== String(chatId) && !record.key.startsWith(`${chatId}:`)) continue;
    const value = record.value as ChatThread;
    if (!Array.isArray(value.messages)) continue;
    const messages = value.messages.filter((message) => !removed.has(message.id));
    if (messages.length === 0) await forget('threads', record.key);
    else await write('threads', record.key, { ...value, messages }, isThreadShape);
  }
  for (const record of await cacheAll('pages')) {
    if (!record.key.startsWith(`${chatId}:`)) continue;
    const window = record.value as MessageWindow;
    if (!Array.isArray(window.messages)) continue;
    const messages = window.messages.filter((message) => !removed.has(message.id));
    if (messages.length === 0) await forget('pages', record.key);
    else await write('pages', record.key, { ...window, messages }, isMessageWindow);
  }
}

/**
Drops every projection of a chat whose history was deleted. A stale thread
or contact would otherwise paint a conversation Telegram no longer has; the
bridge read on the next open is the authority. Media bytes are keyed by file
rather than by chat, so they stay under their own cap and freshness window.
*/
export async function dropChat(chatId: PeerId): Promise<void> {
  const key = String(chatId);
  await forgetPinnedForChat(chatId);
  for (const store of ['scheduled', 'profiles'] as const) {
    await forget(store, key);
  }
  // Thread windows are keyed per topic (`chat:topic`) plus the legacy plain
  // key: forget every one of this chat's, by prefix scan.
  for (const record of await cacheAll('threads')) {
    if (record.key === key || record.key.startsWith(`${key}:`)) await forget('threads', record.key);
  }
  for (const store of ['pages', 'comments'] as const) {
    for (const record of await cacheAll(store)) {
      if (record.key.startsWith(`${key}:`)) await forget(store, record.key);
    }
  }
  const snapshot = await readDialogs();
  if (snapshot !== null) {
    const dialogs = snapshot.dialogs.filter((dialog) => dialog.chat.id !== chatId);
    const archived = snapshot.archived.filter((dialog) => dialog.chat.id !== chatId);
    if (dialogs.length !== snapshot.dialogs.length || archived.length !== snapshot.archived.length) {
      await writeDialogs(dialogs, archived, snapshot.me);
    }
  }
  const contacts = await readContacts();
  if (contacts !== null) {
    await writeContacts(contacts.filter((contact) => contact.id !== chatId));
  }
}

function isThreadShape(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Array.isArray((value as { messages?: unknown }).messages);
}
