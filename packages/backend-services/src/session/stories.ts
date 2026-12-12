import type { PeerStories, Story } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type {
  GetPeerStoriesResult,
  GetStoriesResult,
  MarkStoriesReadResult,
  PeerStoriesDto,
  StoryDto,
  StoryVisibility,
} from '../rpc-types';
import { toChatDto } from './dto-chat';
import { toMessageEntityDto } from './dto-entity';
import { EngineError } from './errors';
import { optionalBoolean, optionalText, requirePeerId } from './params';
import type { PartialMethodTable } from './rpc-methods';
import type { StoryMediaRegistry } from './story-media-registry';

/**
The stories half of the bridge: every peer's active stories, one peer's
stories with an optional single-story hydration, and marking a peer's
stories read.

A story's media is registered in {@link StoryMediaRegistry} and crosses the
bridge as the minted id, like a sticker document; the bytes stream through
`/user/file` (see `media.ts`). Caption entities reuse the message-text
mapper: mtcute's story entities are `MessageEntity`s.
*/

/**
How long a pagination offset may be. Telegram's offset is opaque but short;
the bound only keeps a malformed bridge call out of mtcute.
*/
const MAX_OFFSET_LENGTH = 1024;

/**
One story as the bridge carries it. Dates leave in the milliseconds the
bridge uses everywhere else; an absent raw flag passes through mtcute's
boolean getters as undefined, so each flag defaults to false.
*/
export function toStoryDto(story: Story, registry: StoryMediaRegistry): StoryDto {
  const media = story.media;
  const expireAt = story.expireDate?.getTime();
  return {
    id: story.id,
    date: story.date.getTime(),
    expireAt: expireAt !== undefined && Number.isFinite(expireAt) ? expireAt : null,
    caption: story.caption,
    entities: story.entities.map(toMessageEntityDto),
    media: {
      kind: media.type === 'video' ? 'video' : 'photo',
      mediaId: registry.register(media),
      width: media.width ?? null,
      height: media.height ?? null,
      durationMs: media.type === 'video' ? media.duration * 1000 : null,
    },
    visibility: storyVisibility(story),
    isMine: story.isMy ?? false,
    isPinned: story.isPinned ?? false,
    isContentProtected: story.isContentProtected ?? false,
  };
}

/**
One peer and its stories. The peer is resolved engine-side like every peer
on the bridge.
*/
export function toPeerStoriesDto(peerStories: PeerStories, registry: StoryMediaRegistry): PeerStoriesDto {
  return {
    peer: toChatDto(peerStories.peer),
    maxReadId: peerStories.maxReadId,
    stories: peerStories.stories.map((story) => toStoryDto(story, registry)),
  };
}

/**
mtcute's visibility getter throws for a story that carries no visibility
flag; such a story is visible to everyone — the public default.
*/
function storyVisibility(story: Story): StoryVisibility {
  try {
    return story.visibility;
  } catch {
    return 'public';
  }
}

/**
One page of every peer's stories. `offset` is Telegram's own pagination
string and round-trips verbatim; `nextOffset` is null once the last page
has been read.
*/
export async function getStories(
  client: TelegramClient,
  params: Record<string, unknown>,
  registry: StoryMediaRegistry,
): Promise<GetStoriesResult> {
  const offset = optionalText(params.offset, MAX_OFFSET_LENGTH, 'offset');
  const archived = optionalBoolean(params.archived, 'archived');
  const page = await client.getAllStories({
    ...(offset !== undefined && { offset }),
    ...(archived !== undefined && { archived }),
  });
  return {
    peerStories: page.peerStories.map((peerStories) => toPeerStoriesDto(peerStories, registry)),
    nextOffset: page.hasMore ? page.next : null,
    total: page.total,
  };
}

/**
One peer's stories. When `storyId` names a story the peer's list does not
carry — a short (carried) story above all — it is hydrated by id and
prepended; a story Telegram still does not know simply stays absent, and
what was read is returned as it stands.
*/
export async function getPeerStories(
  client: TelegramClient,
  params: Record<string, unknown>,
  registry: StoryMediaRegistry,
): Promise<GetPeerStoriesResult> {
  const chatId = requirePeerId(params.chatId);
  const storyId = optionalStoryId(params.storyId);
  const peerStories = toPeerStoriesDto(await client.getPeerStories(chatId), registry);
  if (storyId !== undefined && peerStories.stories.every((story) => story.id !== storyId)) {
    const found = await client.getStoriesById(chatId, storyId);
    const hydrated = found.filter((story) => story.id === storyId).map((story) => toStoryDto(story, registry));
    peerStories.stories.unshift(...hydrated);
  }
  return { peerStories };
}

/**
Marks a peer's stories read up to and including `maxId`, answering the ids
Telegram reports as now read. Answer-first like every write here: no echo
event (Telegram's own `updateReadStories` is not mapped in v1), so the SPA
folds its own answer.
*/
export async function markStoriesRead(client: TelegramClient, params: Record<string, unknown>): Promise<MarkStoriesReadResult> {
  const chatId = requirePeerId(params.chatId);
  const maxId = requireStoryId(params.maxId, 'maxId');
  const ids = await client.readStories(chatId, maxId);
  return { chatId, maxId, ids };
}

/**
A story id the caller named, or `undefined` when none was named: a positive
Telegram story id, like every other id here.
*/
function optionalStoryId(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  return requireStoryId(value, 'storyId');
}

/**
A story id the caller must name: a positive Telegram story id, like every
other id here.
*/
function requireStoryId(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new EngineError(`${field} must be a positive Telegram story id`, 400);
  }
  return value;
}

/**
The stories methods' place in the bridge table: the two reads may ride a
batch, while `markStoriesRead` is a write — it moves the read watermark —
so it stays out, like `readHistory`.
*/
export const storiesRpcMethods = {
  getStories: {
    readOnly: true,
    run: async (context, params) => getStories(context.client, params, context.storyMedia),
  },

  getPeerStories: {
    readOnly: true,
    run: async (context, params) => getPeerStories(context.client, params, context.storyMedia),
  },

  markStoriesRead: {
    readOnly: false,
    run: async (context, params) => markStoriesRead(context.client, params),
  },
} as const satisfies PartialMethodTable;
