import type { PeerId, PeerStoriesDto } from '../types';

/**
The stories tray's folds: which peers still hold an unseen story, a read
answer raising one peer's watermark, and one page merging into the peers
already shown.

Memory-only, like the typing map beside this module: the tray is a live
read, not a paint, so nothing here is persisted and no fold rides the
cached chat-list snapshots. Every fold returns the list itself when it
changes nothing, and an untouched peer keeps its identity, so a tray
re-render after one peer's read does not rebuild the others.
*/

/**
Whether a peer still has a story past its read watermark: any story id
above `maxReadId`. A peer whose newest story is the watermark itself —
`maxReadId` equal to the newest id — has been seen.
*/
export function storyPeerUnseen(peer: PeerStoriesDto): boolean {
  return peer.stories.some((story) => story.id > peer.maxReadId);
}

/**
Raises one peer's read watermark to the highest of its current value, the
`maxId` the reader reached, and every id the read answer named. An unknown
peer, or a fold that raises nothing — a stale answer arriving behind a
later one — returns the list itself.
*/
export function applyStoriesRead(peers: PeerStoriesDto[], chatId: PeerId, maxId: number, ids: readonly number[]): PeerStoriesDto[] {
  const index = peers.findIndex((peer) => peer.peer.id === chatId);
  if (index === -1) return peers;
  const peer = peers[index];
  let raised = Math.max(peer.maxReadId, maxId);
  for (const id of ids) raised = Math.max(raised, id);
  if (raised === peer.maxReadId) return peers;
  const next = peers.slice();
  next[index] = { ...peer, maxReadId: raised };
  return next;
}

/**
Merges one fetched page into the peers already held: an incoming peer
replaces the held entry for the same peer in place — the fresh stories and
watermark win — and a peer not yet held appends in page order. A page
holding nothing new, neither a replacement nor an append, returns the
list itself.
*/
export function mergeStoriesPage(existing: PeerStoriesDto[], incoming: readonly PeerStoriesDto[]): PeerStoriesDto[] {
  if (incoming.length === 0) return existing;
  const next = existing.slice();
  const positions = new Map(next.map((peer, index) => [peer.peer.id, index] as const));
  let changed = false;
  for (const peer of incoming) {
    const position = positions.get(peer.peer.id);
    if (position === undefined) {
      positions.set(peer.peer.id, next.length);
      next.push(peer);
      changed = true;
    } else if (next[position] !== peer) {
      next[position] = peer;
      changed = true;
    }
  }
  return changed ? next : existing;
}
