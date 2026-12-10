import { chatThreadKey } from '../thread-state';
import type { PeerId } from '../types';

/**
Live typing state: who is composing where, held only in memory.

The map is keyed by chat-and-topic (`chatThreadKey(chatId, topicId)`: a
plain chat is `:0`, General `:1`, a named topic its own), then by the typing
peer's marked id, so several members of one group can compose at once and
each one's cancel or expiry removes only their own entry. An entry lives six
seconds — Telegram marks the update valid for that long and the peer's
client renews it while it lasts — so every renewal re-enters here and
extends its own entry, and the timer in `useTypingIndicators` prunes what
nobody renewed. A chat's own message from that peer clears the entry at
once: they stopped composing by composing.

Nothing here is persisted and nothing rides a DTO: unlike presence, which the
dialog read carries, typing exists only as a live update, so it never enters
the cached chat-list snapshots. The folds return the same map when nothing
changed, so a renewal out of step with the entries it refreshes is free
beside the renders it does cause.
*/

/**
How long one typing update stays true without a renewal, in milliseconds:
Telegram's own validity window for the update.
*/
export const TYPING_VALID_MS = 6000;

interface TypingEntry {
  userId: PeerId;
  /**
  The typing peer's display name as the engine resolved it; null for an
  anonymous group admin.
  */
  userTitle: string | null;
  action: 'typing' | 'recording';
  expiresAt: number;
}

/**
What a surface renders while a peer composes: the action and, for a group,
whose. Expiry is the controller's business, not the label's.
*/
export interface TypingIndicator {
  action: 'typing' | 'recording';
  userTitle: string | null;
}

export type TypingMap = ReadonlyMap<string, ReadonlyMap<PeerId, TypingEntry>>;

export const EMPTY_TYPING: TypingMap = new Map();

/**
The typing change one bridge event carries.
*/
export interface TypingChange {
  chatId: PeerId;
  userId: PeerId;
  userTitle: string | null;
  action: 'typing' | 'recording' | 'cancel';
  /**
  The forum topic the peer composes in (`1` is General); absent/null is the
  plain chat — an event from before topic typing existed reads that way.
  */
  topicId?: number | null;
}

/**
Folds one typing event into the map at `now`. A cancel (or the last entry's
cancel) removes rather than records, and an unchanged renewal — same peer,
same action, same name, already covered past the new expiry — returns the map
itself.
*/
export function applyTyping(map: TypingMap, change: TypingChange, now: number): TypingMap {
  const key = chatThreadKey(change.chatId, change.topicId ?? null);
  if (change.action === 'cancel') return clearTyping(map, key, change.userId);
  const expiresAt = now + TYPING_VALID_MS;
  const chat = map.get(key);
  const existing = chat?.get(change.userId);
  if (existing && existing.action === change.action && existing.userTitle === change.userTitle && existing.expiresAt >= expiresAt) {
    return map;
  }
  const nextChat = new Map(chat);
  nextChat.set(change.userId, { userId: change.userId, userTitle: change.userTitle, action: change.action, expiresAt });
  const next = new Map(map);
  next.set(key, nextChat);
  return next;
}

/**
Removes one peer's entry under one chat-and-topic key — or, without a user,
that key's whole entry set. Returns the map itself when there was nothing
to remove.
*/
export function clearTyping(map: TypingMap, key: string, userId?: PeerId): TypingMap {
  const chat = map.get(key);
  if (!chat) return map;
  if (userId === undefined) {
    const next = new Map(map);
    next.delete(key);
    return next;
  }
  if (!chat.has(userId)) return map;
  const nextChat = new Map(chat);
  nextChat.delete(userId);
  const next = new Map(map);
  if (nextChat.size === 0) next.delete(key);
  else next.set(key, nextChat);
  return next;
}

/**
Removes every entry of a chat, in every topic (a chat left or deleted keeps
no composing ghosts anywhere in it). Returns the map itself when there was
nothing to remove.
*/
export function clearTypingForChat(map: TypingMap, chatId: PeerId): TypingMap {
  const prefix = `${chatId}:`;
  let next: Map<string, ReadonlyMap<PeerId, TypingEntry>> | null = null;
  for (const key of map.keys()) {
    if (!key.startsWith(prefix)) continue;
    if (next === null) next = new Map(map);
    next.delete(key);
  }
  return next ?? map;
}

/**
Drops every entry `now` has passed, and the chats left empty by it. Returns
the map itself when nothing had expired.
*/
export function pruneExpiredTyping(map: TypingMap, now: number): TypingMap {
  let next: Map<string, ReadonlyMap<PeerId, TypingEntry>> | null = null;
  for (const [key, chat] of map) {
    for (const [userId, entry] of chat) {
      if (entry.expiresAt > now) continue;
      if (next === null) next = new Map(map);
      const kept = new Map(next.get(key) ?? chat);
      kept.delete(userId);
      if (kept.size === 0) next.delete(key);
      else next.set(key, kept);
    }
  }
  return next ?? map;
}

/**
The instant the next entry expires, or null when nobody is composing: the
one timer the controller arms.
*/
export function nextTypingExpiry(map: TypingMap): number | null {
  let earliest: number | null = null;
  for (const chat of map.values()) {
    for (const entry of chat.values()) {
      if (earliest === null || entry.expiresAt < earliest) earliest = entry.expiresAt;
    }
  }
  return earliest;
}

/**
What a surface currently shows: the first live entry in insertion order —
the peer who has been composing longest — or null when nobody is. Expired
entries are the timer's to prune, but a read past their expiry is not live
either, so they are skipped here as well.

With a `topicId` given (including null for a plain chat) only that
chat-and-topic's entries count — the thread header's read, so typing in
another topic never shows here. Without one, every topic of the chat
counts — the chat-list row's read, where composing anywhere in the chat is
the chat's state.
*/
export function typingForChat(map: TypingMap, chatId: PeerId, now: number, topicId?: number | null): TypingIndicator | null {
  if (topicId !== undefined) {
    const chat = map.get(chatThreadKey(chatId, topicId));
    if (!chat) return null;
    for (const entry of chat.values()) {
      if (entry.expiresAt > now) return { action: entry.action, userTitle: entry.userTitle };
    }
    return null;
  }
  const prefix = `${chatId}:`;
  for (const [key, chat] of map) {
    if (!key.startsWith(prefix)) continue;
    for (const entry of chat.values()) {
      if (entry.expiresAt > now) return { action: entry.action, userTitle: entry.userTitle };
    }
  }
  return null;
}
