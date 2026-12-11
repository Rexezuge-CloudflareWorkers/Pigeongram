import type { TelegramClient } from '@mtcute/core/client.js';
import { SearchFilters } from '@mtcute/core';
import type { Message } from '@mtcute/core';

/**
The history-window reads behind `getHistory`: a chat's window, one forum
topic's window, and the completion of a window's oldest album.

Split out of `rpc-messages.ts` so that module stays under the god-file cap
once the topic read joined it; the rules are the same ones that module
documents — an anchored jump lands the post mid-page, and the oldest album
of a window is completed so its grid never renders a partial row at the
top edge.
*/

/**
How many messages of context a jump window reads on the newer side of the
linked post, at most: the rest of the page is the post and its older messages.
Half a page lands the post mid-window; the cap keeps a larger read from
spending more than twenty-five messages of context.
*/
const JUMP_CONTEXT = 25;

export interface WindowRequest {
  limit: number;
  offsetId?: number;
  offsetDate?: number;
  addOffset: number;
  /**
  The message the window has to hold, when the reader jumped to one.
  */
  anchorId?: number;
}

/**
Reads one window of a chat.

With an anchor, the window is read *around* that message: the post lands
mid-page with its newer context beside it. When the first read missed it —
a deleted post, or one past the end of the history — the page that ends at
it is read instead, which still lands the reader right next to it. That
fallback used to cost the SPA a second round trip.
*/
export async function readWindow(client: TelegramClient, chatId: number, request: WindowRequest): Promise<Message[]> {
  if (request.anchorId !== undefined) {
    const skip = request.addOffset === 0 ? -Math.min(JUMP_CONTEXT, Math.floor(request.limit / 2)) : request.addOffset;
    const around = await client.getHistory(chatId, {
      limit: request.limit,
      offset: { id: request.anchorId, date: 0 },
      addOffset: skip,
    });
    if (around.some((message) => message.id === request.anchorId)) return around;
    return client.getHistory(chatId, { limit: request.limit, offset: { id: request.anchorId + 1, date: 0 } });
  }
  return client.getHistory(chatId, {
    limit: request.limit,
    ...(request.offsetId !== undefined && { offset: { id: request.offsetId, date: request.offsetDate ?? 0 } }),
    ...(request.addOffset !== 0 && { addOffset: request.addOffset }),
  });
}

/**
Reads one window of one forum topic, with `readWindow`'s semantics.

Topic history is not a history read: `messages.getHistory` has no thread
filter, so the window comes from a thread-filtered `messages.search` —
mtcute's `searchMessages` with the topic as `threadId` (`topMsgId`) and an
empty query — which answers newest-first with the last message's id as its
cursor, exactly the shape {@link readWindow} works with. `offsetDate`
therefore has no meaning here (a search offset carries no date) and is
ignored; `offsetId`, `addOffset` and `anchorId` keep their meanings inside
the topic.

Unverified live, until a real forum account settles both: Telegram
accepting the empty-query search with `topMsgId`, and `addOffset` skipping
inside a topic thread. The anchor fallback (the page that ends at the
missed post) rides on the same assumption.
*/
export async function readTopicWindow(
  client: TelegramClient,
  chatId: number,
  request: WindowRequest & { topicId: number },
): Promise<Message[]> {
  const search = (params: { limit: number; offset?: number; addOffset?: number }) =>
    client.searchMessages({
      chatId,
      query: '',
      threadId: request.topicId,
      filter: SearchFilters.Empty,
      ...params,
    });
  if (request.anchorId !== undefined) {
    const skip = request.addOffset === 0 ? -Math.min(JUMP_CONTEXT, Math.floor(request.limit / 2)) : request.addOffset;
    const around = await search({ limit: request.limit, offset: request.anchorId, addOffset: skip });
    if (around.some((message) => message.id === request.anchorId)) return around;
    return search({ limit: request.limit, offset: request.anchorId + 1 });
  }
  return search({
    limit: request.limit,
    ...(request.offsetId !== undefined && { offset: request.offsetId }),
    ...(request.addOffset !== 0 && { addOffset: request.addOffset }),
  });
}

/**
Completes the oldest album of a history window.

mtcute answers a page newest-first, so its oldest message can sit in the middle
of an album whose older members were not in the page. An album caps at ten
messages, so one extra fetch of nine settles the window's top edge and the SPA
never renders a partial grid there. Inside a topic (`topicId` given) the
completion read is the same thread-filtered search the window came from,
offset at the oldest message's id; a search offset carries no date, so the
history read's date cursor drops away there.
*/
export async function completeOldestAlbum(
  client: TelegramClient,
  chatId: number,
  page: readonly Message[],
  topicId?: number,
): Promise<Message[]> {
  const messages = [...page];
  let oldest: Message | undefined;
  for (const message of page) {
    if (!oldest || message.id < oldest.id) oldest = message;
  }
  const groupedId = oldest?.groupedId?.toString();
  if (!oldest || groupedId === undefined) return messages;
  const older =
    topicId === undefined
      ? await client.getHistory(chatId, {
          limit: 9,
          offset: { id: oldest.id, date: Math.floor(oldest.date.getTime() / 1000) },
        })
      : await client.searchMessages({
          chatId,
          query: '',
          threadId: topicId,
          filter: SearchFilters.Empty,
          limit: 9,
          offset: oldest.id,
        });
  for (const message of older) {
    if (message.groupedId?.toString() !== groupedId) break;
    messages.push(message);
  }
  return messages;
}
