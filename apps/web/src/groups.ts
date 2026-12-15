import type { DialogMessageDto, MessageDto } from './types';

/**
Album grouping for display.

Telegram delivers one album as several real messages that share a `groupedId`.
The UI renders them as one bubble, but every message stays addressable:
reactions, read receipts and replies all remain per message. Kept pure so the
split can be reasoned about (and tested) without rendering anything.
*/

/**
Splits an id-sorted thread into display groups: each group is one album's
consecutive messages, or a singleton for everything else. Consecutive runs
(rather than a lookup by group id) also join an album back together when a
paging window arrives in two halves.
*/
export function groupMessages(messages: readonly MessageDto[]): MessageDto[][] {
  const groups: MessageDto[][] = [];
  for (const message of messages) {
    const group = groups.at(-1);
    const groupedId = message.groupedId;
    // A missing `groupedId` (a cached SPA against the previous worker) must not
    // glue unrelated messages together: only a real string joins a group.
    if (group && typeof groupedId === 'string' && group.at(-1)?.groupedId === groupedId) {
      group.push(message);
    } else {
      groups.push([message]);
    }
  }
  return groups;
}

/**
The album's caption, following Telegram's rule for photo albums: exactly one
member carrying text makes that the caption (senders normally put it on the
first item). Two or more are per-file captions — for visual albums Telegram
hides them all, so this returns null.
*/
export function albumCaption(group: readonly MessageDto[]): MessageDto | null {
  const captioned = group.filter((message) => message.text.length > 0);
  return captioned.length === 1 ? captioned[0] : null;
}

/**
The caption the media viewer shows for the item on screen: the album's shared
caption when exactly one member carries text (senders put it on the first item,
so every other item would otherwise show none), else the current item's own
per-file caption when two or more members are captioned.
*/
export function viewerCaption(group: readonly MessageDto[], currentId: number): MessageDto | null {
  const shared = albumCaption(group);
  if (shared !== null) return shared;
  const current = group.find((message) => message.id === currentId);
  return current !== undefined && current.text.length > 0 ? current : null;
}

/**
Whether an album renders as a media grid rather than stacked file rows: every
item is a photo, video or GIF-style animation.
*/
export function isVisualAlbum(group: readonly MessageDto[]): boolean {
  return group.every(
    (message) =>
      message.media !== null && (message.media.kind === 'photo' || message.media.kind === 'video' || message.media.kind === 'animation'),
  );
}

/**
Selector for the bubble that renders a message. Album members share one
element, so a jump to any member has to resolve to its group.
*/
export function messageRowSelector(messageId: number): string {
  return `[data-message-ids~="${CSS.escape(String(messageId))}"]`;
}

/**
Whether a message continues the album the chat list already counted.

Telegram delivers an album's members one by one, and the badge counts the
album once. The chat list's last message is the album's newest member, so a
message sharing its `groupedId` belongs to the album the badge counts — even
when the browser attached halfway through it.
*/
export function continuesAlbum(message: MessageDto, last: DialogMessageDto | null): boolean {
  return message.groupedId !== null && last !== null && last.groupedId === message.groupedId;
}

/**
How many unread messages a set of messages stands for: an album counts once,
however many of its members the set holds.
*/
export function countUnreadGroups(messages: readonly MessageDto[]): number {
  const albums = new Set<string>();
  let plain = 0;
  for (const message of messages) {
    if (message.groupedId === null) {
      plain += 1;
      continue;
    }
    albums.add(message.groupedId);
  }
  return plain + albums.size;
}

/**
How many unread messages the incoming messages between two watermarks stand
for. The account's own messages are not unread, so they count for nothing.
*/
export function countUnreadGroupsBetween(messages: readonly MessageDto[], fromId: number, toId: number): number {
  return countUnreadGroups(messages.filter((message) => !message.outgoing && message.id > fromId && message.id <= toId));
}
