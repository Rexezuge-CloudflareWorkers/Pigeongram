/**
The forum-topic half of the RPC contract, split from `rpc-types.ts` so that
module stays under the god-file cap. `rpc-types.ts` re-exports it, so the
method union and its parameters and results still come from one place.

A forum topic is a thread inside a forum supergroup, named by the id of the
message that opened it (Telegram's `topMsgId`): `1` is the General topic
every forum supergroup carries, and anything above it is a named topic's
opening message. The topic list is a read, so `getTopics` may ride a batch.
*/

import type { DialogMessageDto, PeerId } from './types';

/**
One forum topic as the bridge carries it. `date` is the topic's creation
time in unix milliseconds — the bridge's clock everywhere else — while the
pagination cursor below stays in the seconds Telegram's own offset speaks.
*/
export interface TopicDto {
  /**
  The topic's id: the id of its opening (`topic_created`) message, or `1`
  for the General topic.
  */
  id: number;
  title: string;
  /**
  The fallback icon colour, one of Telegram's topic colour constants, or
  null when the topic carries a custom-emoji icon instead.
  */
  iconColor: number | null;
  /**
  Whether nobody may post in the topic until it is reopened.
  */
  isClosed: boolean;
  /**
  Whether the topic sits in the pinned block at the top of the list.
  */
  isPinned: boolean;
  /**
  Whether the General topic (`id` 1) is hidden. Only meaningful there; from
  the raw flag wherever Telegram sent one. Optional because a cached paint
  from before topic management existed carries no field.
  */
  isGeneralHidden?: boolean;
  /**
  Marked id of whoever created the topic, or null when Telegram did not
  name one (or the creator no longer resolves).
  */
  creatorId: PeerId | null;
  /**
  The creator's display name, or null when they do not resolve.
  */
  creatorName: string | null;
  /**
  When the topic was created, in unix milliseconds.
  */
  date: number;
  /**
  The topic's latest message, in the chat list's trimmed shape, or null
  when Telegram sent no top message for it (an empty topic, or one whose
  top message the response did not carry).
  */
  lastMessage: DialogMessageDto | null;
  /**
  Id of the last incoming message in this topic the account has read.
  */
  lastReadInboxId: number;
  /**
  Number of unread messages in the topic.
  */
  unreadCount: number;
  /**
  Number of unread mentions of the account in the topic.
  */
  unreadMentionsCount: number;
  /**
  The unsent draft held in this topic, or null when there is none.
  */
  draftText: string | null;
}

/**
Reads one page of a forum supergroup's topics. A read, so it may ride a
batch. The three offset fields are one cursor: pass back the previous
page's `nextOffset` verbatim. `offsetDate` is unix **seconds** — the unit
Telegram's `messages.getForumTopics` offset speaks, like `getHistory`'s
`offsetDate` — not the milliseconds `TopicDto.date` carries.
*/
export interface GetTopicsParams {
  chatId: PeerId;
  /**
  Page size, 1..100; the engine clamps and defaults it to 100.
  */
  limit?: number;
  /**
  Telegram-side topic search; absent reads the unfiltered page.
  */
  query?: string;
  /**
  Cursor date, in unix seconds; `0` (the default) starts at the top.
  */
  offsetDate?: number;
  /**
  Cursor top-message id; `0` (the default) starts at the top.
  */
  offsetId?: number;
  /**
  Cursor topic id; `0` (the default) starts at the top.
  */
  offsetTopic?: number;
}

/**
The cursor the next page of topics starts after: the last topic of the
page just read, in Telegram's own triple. `date` is unix seconds (see
{@link GetTopicsParams}); `id` is that topic's top-message id and `topic`
its topic id.
*/
export interface TopicOffset {
  date: number;
  id: number;
  topic: number;
}

/**
One page of topics, the full count Telegram reports, and the cursor the
next page starts at (null when the page was empty — the list is then
exhausted; a non-empty page always names its last topic as the cursor).
*/
export interface GetTopicsResult {
  topics: TopicDto[];
  count: number;
  nextOffset: TopicOffset | null;
}

/**
Creates a forum topic. A write, so it never rides a batch. `iconColor` is
one of Telegram's topic colour constants; a custom-emoji icon is out of
scope, and a colour cannot be changed after creation.
*/
export interface CreateTopicParams {
  chatId: PeerId;
  title: string;
  iconColor?: number;
}

export interface CreateTopicResult {
  topic: TopicDto;
}

/**
Renames a forum topic. Title only: closing and pinning are their own
writes below, and the icon colour is fixed at creation.
*/
export interface EditTopicParams {
  chatId: PeerId;
  topicId: number;
  title: string;
}

export interface EditTopicResult {
  topic: TopicDto;
}

/**
Closes or reopens a topic (`closed` names the state asked for, so a retry
is a set rather than a toggle). The engine does not special-case the
General topic here; Telegram refuses closing it and that refusal stands.
*/
export interface SetTopicClosedParams {
  chatId: PeerId;
  topicId: number;
  closed: boolean;
}

export interface SetTopicClosedResult {
  ok: true;
}

/**
Pins or unpins a topic in the list's pinned block.
*/
export interface SetTopicPinnedParams {
  chatId: PeerId;
  topicId: number;
  pinned: boolean;
}

export interface SetTopicPinnedResult {
  ok: true;
}

/**
Orders the pinned topics: `topicIds` is the full pinned order, first
pinned topic first.
*/
export interface ReorderPinnedTopicsParams {
  chatId: PeerId;
  topicIds: number[];
}

export interface ReorderPinnedTopicsResult {
  ok: true;
}

/**
Deletes a topic and all its history.
*/
export interface DeleteTopicHistoryParams {
  chatId: PeerId;
  topicId: number;
}

export interface DeleteTopicHistoryResult {
  ok: true;
}

/**
Shows or hides the General topic.
*/
export interface SetGeneralTopicHiddenParams {
  chatId: PeerId;
  hidden: boolean;
}

export interface SetGeneralTopicHiddenResult {
  ok: true;
}
