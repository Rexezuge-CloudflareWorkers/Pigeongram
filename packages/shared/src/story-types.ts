/**
The stories half of the RPC contract, split from `rpc-types.ts` so that
module stays under the god-file cap. `rpc-types.ts` re-exports it, so the
method union and its parameters and results still come from one place.

Dates are unix milliseconds, like the rest of the bridge; the `getStories`
offset below is Telegram's own opaque pagination string and round-trips
verbatim.
*/

import type { ChatDto, MessageEntityDto, PeerId } from './types';

/**
Story visibility, in the bridge's own words.
*/
export type StoryVisibility = 'public' | 'contacts' | 'selected_contacts' | 'close_friends';

/**
A story's media file. `mediaId` is the opaque id the engine's story-media
registry minted for the file — the browser never carries a file reference —
and `durationMs` is null for a photo.
*/
export interface StoryMediaDto {
  kind: 'photo' | 'video';
  mediaId: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
}

/**
One story as the bridge carries it. `date` is when it was posted and
`expireAt` when it disappears (null when Telegram sent no expiry), both in
unix milliseconds.
*/
export interface StoryDto {
  id: number;
  date: number;
  expireAt: number | null;
  caption: string | null;
  entities: MessageEntityDto[];
  media: StoryMediaDto;
  visibility: StoryVisibility;
  isMine: boolean;
  isPinned: boolean;
  isContentProtected: boolean;
}

/**
One peer and its stories. The peer is resolved engine-side like every peer
on the bridge, and `maxReadId` is the id of the peer's last read story.
*/
export interface PeerStoriesDto {
  peer: ChatDto;
  maxReadId: number;
  stories: StoryDto[];
}

/**
Reads one page of every peer's active stories. A read, so it may ride a
batch. `archived` reads the hidden/archived peers' stories instead.
*/
export interface GetStoriesParams {
  offset?: string;
  archived?: boolean;
}

export interface GetStoriesResult {
  peerStories: PeerStoriesDto[];
  nextOffset: string | null;
  total: number;
}

/**
Reads one peer's stories. A read, so it may ride a batch. `storyId` names
one story to hydrate when the peer's list does not carry it.
*/
export interface GetPeerStoriesParams {
  chatId: PeerId;
  storyId?: number;
}

export interface GetPeerStoriesResult {
  peerStories: PeerStoriesDto;
}

/**
Marks a peer's stories read up to and including `maxId`. A write, so it
stays off the batch whitelist like `readHistory`; the engine answers the
ids Telegram reports as now read, and there is no echo event in v1 —
Telegram's own `updateReadStories` is not mapped, so the SPA folds its own
answer.
*/
export interface MarkStoriesReadParams {
  chatId: PeerId;
  maxId: number;
}

export interface MarkStoriesReadResult {
  chatId: PeerId;
  maxId: number;
  ids: number[];
}
