import type { GetPeerStoriesResult, GetStoriesParams, GetStoriesResult, MarkStoriesReadResult, PeerId } from '../types';
import { rpc } from './request';

/**
The stories half of the bridge client: one page of every peer's active
stories, one peer's stories (with a single story named for hydration), and
the write that marks a peer's stories read up to an id.
*/

/**
Reads one page of every peer's active stories. `offset` is Telegram's own
pagination string, passed back verbatim; `archived` reads the hidden peers'
stories instead.
*/
export const fetchStories = (params: GetStoriesParams = {}): Promise<GetStoriesResult> => rpc('getStories', { ...params });

/**
Reads one peer's stories. `storyId` names one story to hydrate when the
peer's list does not carry it.
*/
export const fetchPeerStories = (chatId: PeerId, storyId?: number): Promise<GetPeerStoriesResult> =>
  rpc('getPeerStories', { chatId, ...(storyId !== undefined && { storyId }) });

/**
Marks a peer's stories read up to and including `maxId`, answering the ids
Telegram reports as now read. Answer-first like every write here: the SPA
folds its own answer, because no echo event is mapped in v1.
*/
export const markStoriesRead = (chatId: PeerId, maxId: number): Promise<MarkStoriesReadResult> => rpc('markStoriesRead', { chatId, maxId });

/**
The bytes URL of a story's media, by the opaque id the engine minted for it:
`/user/file` resolves the document from its own registry, so no chat or
message id rides along. `thumb` asks for the thumbnail variant, the same
convention `stickerUrl` uses for a picker cell.
*/
export function storyMediaUrl(mediaId: string, thumb = false): string {
  const params = new URLSearchParams({ storyMediaId: mediaId });
  if (thumb) params.set('thumb', '1');
  return `/user/file?${params.toString()}`;
}
