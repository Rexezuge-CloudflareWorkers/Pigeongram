import type { Chat, ForumTopic, Message } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type {
  CreateTopicResult,
  DeleteTopicHistoryResult,
  EditTopicResult,
  ReorderPinnedTopicsResult,
  SetGeneralTopicHiddenResult,
  SetTopicClosedResult,
  SetTopicPinnedResult,
  TopicDto,
} from '../rpc-types';
import { canManageTopics } from './dto-chat';
import { EngineError } from './errors';
import { log } from './log';
import { requireBoolean, requirePeerId, requireTopicId } from './params';
import { toTopicDto } from './rpc-topics';
import type { PartialMethodTable } from './rpc-methods';

/**
The forum-topic writes: create, rename, close, pin, reorder the pinned
block, delete a topic's history, and show or hide the General topic.

Every write re-checks `canManageTopics` on the resolved chat before
Telegram is touched, like the member and invite-link writes beside it.
None echoes an update: Telegram's own service messages carry these
changes, and the SPA refetches its list on them. `toggleForum` (turning
the whole forum on or off) is deliberately not exposed.
*/

/**
Telegram's topic icon colours: the six RGB palette values mtcute names
`ForumTopic.COLOR_*` (blue, yellow, purple, green, pink, red), carried
verbatim on the wire as `icon_color` and expected verbatim by
`createForumTopic`. A colour is fixed at creation: mtcute's edit takes a
custom-emoji icon only, so no edit carries one.
*/
const TOPIC_ICON_COLORS: ReadonlySet<number> = new Set([7_322_096, 16_766_590, 13_338_331, 9_367_192, 16_749_490, 16_478_047]);

/**
The longest topic title Telegram accepts.
*/
const TOPIC_TITLE_MAX = 128;

/**
How many pinned topics one reorder may name.
*/
const PINNED_ORDER_MAX = 100;

/**
Creates a topic and answers with it read back. mtcute's create answers the
service message, not the topic, so the fresh topic is read by id; a read
that comes back empty (the topic raced away) falls back to a minimal DTO
built from what the call itself knows.
*/
export async function createTopic(client: TelegramClient, params: Record<string, unknown>): Promise<CreateTopicResult> {
  const chatId = await requireManageableTopics(client, params);
  const title = requireTopicTitle(params.title);
  const iconColor = optionalTopicIconColor(params.iconColor);
  log.info('topic.create', { chatId });
  const created = await client.createForumTopic({ chatId, title, ...(iconColor !== undefined && { icon: iconColor }) });
  const topicId = createdTopicId(created);
  const fresh = await readTopicById(client, chatId, topicId);
  return { topic: fresh === null ? minimalTopicDto(topicId, title, iconColor ?? null, created) : toTopicDto(fresh) };
}

/**
Renames a topic and answers with it read back, like the create.
*/
export async function editTopic(client: TelegramClient, params: Record<string, unknown>): Promise<EditTopicResult> {
  const chatId = await requireManageableTopics(client, params);
  const topicId = requireTopicId(params.topicId);
  const title = requireTopicTitle(params.title);
  log.info('topic.edit', { chatId, topicId });
  const edited = await client.editForumTopic({ chatId, topicId, title });
  const fresh = await readTopicById(client, chatId, topicId);
  return { topic: fresh === null ? minimalTopicDto(topicId, title, null, edited) : toTopicDto(fresh) };
}

/**
Closes or reopens a topic. Closing the General topic is not special-cased
here: Telegram refuses it and that refusal stands.
*/
export async function setTopicClosed(client: TelegramClient, params: Record<string, unknown>): Promise<SetTopicClosedResult> {
  const chatId = await requireManageableTopics(client, params);
  const topicId = requireTopicId(params.topicId);
  const closed = requireBoolean(params.closed, 'closed');
  log.info('topic.set_closed', { chatId, topicId, closed });
  await client.toggleForumTopicClosed({ chatId, topicId, closed });
  return { ok: true };
}

/**
Pins or unpins a topic in the pinned block.
*/
export async function setTopicPinned(client: TelegramClient, params: Record<string, unknown>): Promise<SetTopicPinnedResult> {
  const chatId = await requireManageableTopics(client, params);
  const topicId = requireTopicId(params.topicId);
  const pinned = requireBoolean(params.pinned, 'pinned');
  log.info('topic.set_pinned', { chatId, topicId, pinned });
  await client.toggleForumTopicPinned({ chatId, topicId, pinned });
  return { ok: true };
}

/**
Orders the pinned topics. The order is the full pinned sequence the caller
settled; mtcute's `force` (unpinning whatever the order omits) stays off.
*/
export async function reorderPinnedTopics(client: TelegramClient, params: Record<string, unknown>): Promise<ReorderPinnedTopicsResult> {
  const chatId = await requireManageableTopics(client, params);
  const order = requirePinnedOrder(params.topicIds);
  log.info('topic.reorder_pinned', { chatId, count: order.length });
  await client.reorderPinnedForumTopics({ chatId, order });
  return { ok: true };
}

/**
Deletes a topic and all its history.
*/
export async function deleteTopicHistory(client: TelegramClient, params: Record<string, unknown>): Promise<DeleteTopicHistoryResult> {
  const chatId = await requireManageableTopics(client, params);
  const topicId = requireTopicId(params.topicId);
  log.info('topic.delete_history', { chatId, topicId });
  await client.deleteForumTopicHistory(chatId, topicId);
  return { ok: true };
}

/**
Shows or hides the General topic.
*/
export async function setGeneralTopicHidden(client: TelegramClient, params: Record<string, unknown>): Promise<SetGeneralTopicHiddenResult> {
  const chatId = await requireManageableTopics(client, params);
  const hidden = requireBoolean(params.hidden, 'hidden');
  log.info('topic.set_general_hidden', { chatId, hidden });
  await client.toggleGeneralTopicHidden({ chatId, hidden });
  return { ok: true };
}

/**
The write gate, before any parameter past the chat id is trusted: the chat
must resolve, and the account must be allowed to manage its topics. A chat
Telegram no longer offers is a 404; one it may not manage is a 403 — the
members' and invite-links' shape exactly.
*/
async function requireManageableTopics(client: TelegramClient, params: Record<string, unknown>): Promise<number> {
  const chatId = requirePeerId(params.chatId);
  const chat: Chat = await client.getChat(chatId).catch(() => {
    throw new EngineError('Chat not found', 404);
  });
  if (!canManageTopics(chat)) {
    throw new EngineError("The account may not manage this chat's topics", 403);
  }
  return chatId;
}

/**
A topic title: required, trimmed, and at most Telegram's own length. The
trimmed form is what is sent and answered.
*/
function requireTopicTitle(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EngineError('title must be a non-empty string', 400);
  }
  const title = value.trim();
  if (title.length === 0) {
    throw new EngineError('title must be a non-empty string', 400);
  }
  if (title.length > TOPIC_TITLE_MAX) {
    throw new EngineError(`title must be at most ${TOPIC_TITLE_MAX} characters`, 400);
  }
  return title;
}

/**
A topic icon colour: absent for none, else one of the bridge's constants.
*/
function optionalTopicIconColor(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || !TOPIC_ICON_COLORS.has(value)) {
    throw new EngineError('iconColor must be one of the topic icon colours', 400);
  }
  return value;
}

/**
The pinned order a reorder names: at least one positive topic id, repeats
dropped keeping the first occurrence, and at most the cap once de-duplicated.
*/
function requirePinnedOrder(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new EngineError('topicIds must be a non-empty array of topic ids', 400);
  }
  const order: number[] = [];
  for (const entry of value) {
    if (typeof entry !== 'number' || !Number.isSafeInteger(entry) || entry < 1) {
      throw new EngineError('topicIds must hold positive forum topic ids', 400);
    }
    if (!order.includes(entry)) order.push(entry);
  }
  if (order.length > PINNED_ORDER_MAX) {
    throw new EngineError(`topicIds must hold at most ${PINNED_ORDER_MAX} topic ids`, 400);
  }
  return order;
}

/**
The id of the topic a create's service message opened. The canonical topic
id rides the reply thread when mtcute names one (a bot's own message id
space differs); for a user account the service message is the topic's
opening message and its own id is the topic id.
*/
function createdTopicId(message: Message): number {
  try {
    const threadId = message.replyToMessage?.threadId;
    if (threadId !== null && threadId !== undefined && threadId >= 1) return threadId;
  } catch {
    // Fall through to the service message's own id.
  }
  return message.id;
}

/**
Reads one topic back by id, or null when Telegram no longer answers it (or
the read itself failed): the write already happened, so a lost read-back is
a minimal answer, never an error.
*/
async function readTopicById(client: TelegramClient, chatId: number, topicId: number): Promise<ForumTopic | null> {
  try {
    const [topic = null] = await client.getForumTopicsById(chatId, [topicId]);
    return topic;
  } catch {
    return null;
  }
}

/**
The topic a create or edit answers when the read-back found nothing: what
the write itself settled (id, title, colour, the service message's date),
with every read-only field at its empty value.
*/
function minimalTopicDto(id: number, title: string, iconColor: number | null, serviceMessage: Message): TopicDto {
  let date = Date.now();
  try {
    date = serviceMessage.date.getTime();
  } catch {
    // Keep the call's own clock.
  }
  return {
    id,
    title,
    iconColor,
    isClosed: false,
    isPinned: false,
    isGeneralHidden: false,
    creatorId: null,
    creatorName: null,
    date,
    lastMessage: null,
    lastReadInboxId: 0,
    unreadCount: 0,
    unreadMentionsCount: 0,
    draftText: null,
  };
}

/**
The topic writes' place in the bridge table. All seven are writes, so
none may ride a batch.
*/
export const topicWriteRpcMethods = {
  createTopic: {
    readOnly: false,
    run: async (context, params) => createTopic(context.client, params),
  },

  editTopic: {
    readOnly: false,
    run: async (context, params) => editTopic(context.client, params),
  },

  setTopicClosed: {
    readOnly: false,
    run: async (context, params) => setTopicClosed(context.client, params),
  },

  setTopicPinned: {
    readOnly: false,
    run: async (context, params) => setTopicPinned(context.client, params),
  },

  reorderPinnedTopics: {
    readOnly: false,
    run: async (context, params) => reorderPinnedTopics(context.client, params),
  },

  deleteTopicHistory: {
    readOnly: false,
    run: async (context, params) => deleteTopicHistory(context.client, params),
  },

  setGeneralTopicHidden: {
    readOnly: false,
    run: async (context, params) => setGeneralTopicHidden(context.client, params),
  },
} as const satisfies PartialMethodTable;
