import { useTranslation } from 'react-i18next';
import { storyPeerUnseen } from '../state/stories';
import type { PeerStoriesDto } from '../types';
import { Avatar } from './Avatar';

/**
The stories tray: one ringed avatar per peer with active stories, in a
horizontal row above the chat list.

The ring is the peer's read state at a glance — the accent while any story
sits past its watermark, the muted line once every story has been seen —
resolved by `storyPeerUnseen` so the tray and the folds agree on what
"unseen" means. The tray renders nothing while it loads, when its read
failed, and when nobody has stories: no placeholder takes the space the
chat list would otherwise have. Opening a peer is the shell's business
(the viewer mounts on that slot in a later phase), so each entry only
hands its peer back.
*/

interface StoriesTrayProps {
  peers: PeerStoriesDto[];
  onOpen: (peer: PeerStoriesDto) => void;
}

export function StoriesTray({ peers, onOpen }: StoriesTrayProps) {
  const { t } = useTranslation();
  if (peers.length === 0) return null;
  return (
    <section aria-label={t('stories.tray', 'Stories')} className="shrink-0">
      <ul className="flex gap-1 overflow-x-auto px-3 py-3">
        {peers.map((peerStories) => {
          const peer = peerStories.peer;
          const unseen = storyPeerUnseen(peerStories);
          return (
            <li key={peer.id} className="w-[4.25rem] shrink-0">
              <button
                type="button"
                data-story-unseen={unseen ? 'true' : 'false'}
                onClick={() => onOpen(peerStories)}
                aria-label={t('a11y.viewStories', 'View stories from {{name}}', { name: peer.title })}
                className="flex w-full flex-col items-center gap-1.5 rounded-xl px-1 py-1 transition-colors hover:bg-panel-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span
                  aria-hidden="true"
                  data-story-ring={unseen ? 'unseen' : 'seen'}
                  className={`inline-flex rounded-full p-0.5 ring-2 ${unseen ? 'ring-accent' : 'ring-line'}`}
                >
                  <Avatar chatId={peer.id} photo={peer.photo} title={peer.title} kind={peer.kind} />
                </span>
                <span className="w-full truncate text-center text-xs text-on-surface">{peer.title}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
