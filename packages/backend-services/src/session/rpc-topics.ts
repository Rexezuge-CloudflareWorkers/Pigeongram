import type { ForumTopic } from '@mtcute/core';
import { getMarkedPeerId } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type { GetTopicsResult, TopicDto, TopicOffset } from '../rpc-types';
import { toDialogMessageDto } from './dto';
import { EngineError } from './errors';
import { clampInt, optionalInt, optionalText, requirePeerId } from './params';
import type { PartialMethodTable } from './rpc-methods';

/**
The forum-topic half of the bridge: one page of a forum supergroup's topics.

The chat is resolved server-side first, like the member and invite-link
reads: a chat that resolves and is plainly not a forum (and not an
incomplete `min` peer, whose flags cannot be trusted) is a 404 here rather
than a Telegram refusal after the fact. A chat that does not resolve at all
proceeds anyway and lets Telegram answer — the peer healer may still know
it by the time the topic call resolves it.

Units, settled against mtcute 0.32.9's source: `ForumTopic.date` is a JS
`Date` built from the raw creation seconds (`raw.date * 1000`), so the DTO
carries milliseconds; the pagination offset mtcute hands back and expects
(`GetForumTopicsOffset`) speaks the raw **seconds** (`last.raw.date`, or
the last message's), so `TopicOffset.date` and the `offsetDate` parameter
stay in seconds and round-trip verbatim.

mtcute's own docs for the two read getters are swapped (each describes the
other's field), so the read watermarks come from the raw fields:
`readInboxMaxId` is the last *incoming* message read — `lastReadInboxId`
here — whatever the getter docs claim.
*/

/**
Telegram answers at most 100 topics a call; the bridge clamps to that.
*/
const TOPIC_LIMIT_MAX = 100;
const TOPIC_LIMIT_DEFAULT = 100;

/**
One topic as the bridge carries it.

`lastMessage` is mtcute's throwing getter: it throws when the response did
not carry the topic's top message (an empty topic above all), and the
topic still lists — with a null preview — rather than failing the page.
The creator resolves the same guarded way: a peer the response's index no
longer knows keeps its marked id off the raw peer when that still reads,
and no name.
*/
export function toTopicDto(topic: ForumTopic): TopicDto {
  let lastMessage: TopicDto['lastMessage'] = null;
  try {
    lastMessage = toDialogMessageDto(topic.lastMessage);
  } catch {
    lastMessage = null;
  }
  let creatorId: TopicDto['creatorId'] = null;
  let creatorName: string | null = null;
  try {
    const creator = topic.creator;
    creatorId = creator?.id ?? null;
    creatorName = creator?.displayName ?? null;
  } catch {
    try {
      creatorId = getMarkedPeerId(topic.raw.fromId);
    } catch {
      creatorId = null;
    }
  }
  let draftText: string | null = null;
  try {
    const text = topic.draftMessage?.text ?? null;
    draftText = text !== null && text.length > 0 ? text : null;
  } catch {
    draftText = null;
  }
  return {
    id: topic.raw.id,
    title: topic.raw.title ?? '',
    // The raw flags, not the getters: mtcute types them boolean but an
    // absent flag reads back undefined at runtime.
    iconColor: topic.raw.iconColor ?? null,
    isClosed: topic.raw.closed === true,
    isPinned: topic.raw.pinned === true,
    // Only meaningful for the General topic (id 1), but carried from the
    // raw flag wherever Telegram sent one.
    isGeneralHidden: topic.raw.hidden === true,
    creatorId,
    creatorName,
    date: topic.date.getTime(),
    lastMessage,
    lastReadInboxId: topic.raw.readInboxMaxId ?? 0,
    unreadCount: topic.raw.unreadCount ?? 0,
    unreadMentionsCount: topic.raw.unreadMentionsCount ?? 0,
    draftText,
  };
}

/**
Reads one page of a forum supergroup's topics.
*/
export async function readTopics(client: TelegramClient, params: Record<string, unknown>): Promise<GetTopicsResult> {
  const chatId = requirePeerId(params.chatId);
  const limit = clampInt(params.limit, 1, TOPIC_LIMIT_MAX, TOPIC_LIMIT_DEFAULT);
  const query = optionalText(params.query, 256, 'query');
  const offsetDate = optionalInt(params.offsetDate);
  const offsetId = optionalInt(params.offsetId);
  const offsetTopic = optionalInt(params.offsetTopic);
  await requireForumChat(client, chatId);
  const offset =
    offsetDate === undefined && offsetId === undefined && offsetTopic === undefined
      ? undefined
      : { date: offsetDate ?? 0, id: offsetId ?? 0, topic: offsetTopic ?? 0 };
  const page = await client.getForumTopics(chatId, {
    ...(query !== undefined && { query }),
    ...(offset !== undefined && { offset }),
    limit,
  });
  return {
    topics: [...page].map(toTopicDto),
    count: page.total,
    nextOffset: nextTopicOffset(page),
  };
}

/**
The forum gate, before Telegram is touched with the topic call: a chat that
resolves to a full non-forum peer is a 404. An unresolved chat, a `min`
peer and a forum supergroup all proceed — Telegram (through the peer
healer) stays the backstop for the rest.
*/
async function requireForumChat(client: TelegramClient, chatId: number): Promise<void> {
  const chat = await client.getChat(chatId).catch(() => null);
  if (chat !== null && !chat.isMin && !chat.isForum) {
    throw new EngineError('Chat is not a forum supergroup', 404);
  }
}

/**
The cursor the next page starts after, from the page's last topic.

mtcute already computes it — prefer its own next offset whenever the page
carries one, because only it saw whether Telegram ordered the page by
creation date. The fallback mirrors mtcute's other ordering (the last
topic's last-message date, in raw seconds) and guards its throwing
`lastMessage` getter: a topic whose top message the response did not carry
falls back to its own creation date. An empty page has no cursor.
*/
function nextTopicOffset(page: readonly ForumTopic[] & { next?: TopicOffset }): TopicOffset | null {
  const last = page.at(-1);
  if (last === undefined) return null;
  if (page.next !== undefined) return { date: page.next.date, id: page.next.id, topic: page.next.topic };
  let date = last.raw.date;
  try {
    date = last.lastMessage.raw.date;
  } catch {
    date = last.raw.date;
  }
  return { date, id: last.raw.topMessage, topic: last.raw.id };
}

/**
The topic read's place in the bridge table. Batch-whitelisted like the
member and invite-link reads beside it; the writes live in
`rpc-topic-writes.ts`, under the god-file cap.
*/
export const topicsRpcMethods = {
  getTopics: {
    readOnly: true,
    run: async (context, params) => readTopics(context.client, params),
  },
} as const satisfies PartialMethodTable;
