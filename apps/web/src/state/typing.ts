import type { PeerId } from '../types';

/**
Live typing state: who is composing where, held only in memory.

The map is keyed by marked chat id, then by the typing peer's marked id, so
several members of one group can compose at once and each one's cancel or
expiry removes only their own entry. An entry lives six seconds — Telegram
marks the update valid for that long and the peer's client renews it while it
lasts — so every renewal re-enters here and extends its own entry, and the
timer in `useTypingIndicators` prunes what nobody renewed. A chat's own
message from that peer clears the entry at once: they stopped composing by
composing.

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
export const TYPING_VALID_MS = 6_000;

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

export type TypingMap = ReadonlyMap<PeerId, ReadonlyMap<PeerId, TypingEntry>>;

export const EMPTY_TYPING: TypingMap = new Map();

/**
The typing change one bridge event carries.
 */
export interface TypingChange {
  chatId: PeerId;
  userId: PeerId;
  userTitle: string | null;
  action: 'typing' | 'recording' | 'cancel';
}

/**
Folds one typing event into the map at `now`. A cancel (or the last entry's
cancel) removes rather than records, and an unchanged renewal — same peer,
same action, same name, already covered past the new expiry — returns the map
itself.
 */
export function applyTyping(map: TypingMap, change: TypingChange, now: number): TypingMap {
  if (change.action === 'cancel') return clearTyping(map, change.chatId, change.userId);
  const expiresAt = now + TYPING_VALID_MS;
  const chat = map.get(change.chatId);
  const existing = chat?.get(change.userId);
  if (existing && existing.action === change.action && existing.userTitle === change.userTitle && existing.expiresAt >= expiresAt) {
    return map;
  }
  const nextChat = new Map(chat);
  nextChat.set(change.userId, { userId: change.userId, userTitle: change.userTitle, action: change.action, expiresAt });
  const next = new Map(map);
  next.set(change.chatId, nextChat);
  return next;
}

/**
Removes one peer's entry in one chat — or, without a user, the chat's whole
entry set (a chat left or deleted keeps no composing ghosts). Returns the map
itself when there was nothing to remove.
 */
export function clearTyping(map: TypingMap, chatId: PeerId, userId?: PeerId): TypingMap {
  const chat = map.get(chatId);
  if (!chat) return map;
  if (userId === undefined) {
    const next = new Map(map);
    next.delete(chatId);
    return next;
  }
  if (!chat.has(userId)) return map;
  const nextChat = new Map(chat);
  nextChat.delete(userId);
  const next = new Map(map);
  if (nextChat.size === 0) next.delete(chatId);
  else next.set(chatId, nextChat);
  return next;
}

/**
Drops every entry `now` has passed, and the chats left empty by it. Returns
the map itself when nothing had expired.
 */
export function pruneExpiredTyping(map: TypingMap, now: number): TypingMap {
  let next: Map<PeerId, ReadonlyMap<PeerId, TypingEntry>> | null = null;
  for (const [chatId, chat] of map) {
    for (const [userId, entry] of chat) {
      if (entry.expiresAt > now) continue;
      if (next === null) next = new Map(map);
      const kept = new Map(next.get(chatId) ?? chat);
      kept.delete(userId);
      if (kept.size === 0) next.delete(chatId);
      else next.set(chatId, kept);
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
What a chat currently shows: the first live entry in insertion order — the
peer who has been composing longest — or null when nobody is. Expired
entries are the timer's to prune, but a read past their expiry is not live
either, so they are skipped here as well.
 */
export function typingForChat(map: TypingMap, chatId: PeerId, now: number): TypingIndicator | null {
  const chat = map.get(chatId);
  if (!chat) return null;
  for (const entry of chat.values()) {
    if (entry.expiresAt > now) return { action: entry.action, userTitle: entry.userTitle };
  }
  return null;
}
