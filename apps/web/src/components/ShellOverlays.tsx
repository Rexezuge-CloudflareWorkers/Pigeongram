import type { SearchScope } from '../search';
import type { PendingInvite } from '../navigation-types';
import type { NativeShareController } from '../native-host';
import type { useShellStories } from '../useShellStories';
import type { ChatDto, DialogDto, MessageDto } from '../types';
import { ForwardPicker } from './ForwardPicker';
import { InviteDialog } from './InviteDialog';
import { NewChatDialog } from './NewChatDialog';
import { Presence } from './Presence';
import { SearchOverlay } from './SearchOverlay';
import { StoriesViewer } from './StoriesViewer';

interface ShellOverlaysProps {
  /**
  The open chat, which the search overlay offers as a scope.
  */
  chat: ChatDto | null;
  /**
  The open thread's forum topic, when the open chat is a topic thread: the
  search overlay's This Chat scope carries it above General.
  */
  topicId?: number | null;
  /**
  Every loaded dialog, the forward picker's destinations.
  */
  dialogs: readonly DialogDto[];
  /**
  The messages being forwarded, or null when the picker is closed.
  */
  forwardTarget: readonly MessageDto[] | null;
  onForward: (dialog: DialogDto, toTopicId?: number) => Promise<void>;
  onCloseForward: () => void;
  /**
  What the search overlay was opened for, or null when it is closed.
  */
  search: { scope: SearchScope; query?: string } | null;
  onOpenResult: (message: MessageDto, chat: ChatDto) => void;
  onCloseSearch: () => void;
  /**
  Whether the new-message picker is open, and what its choice and dismissal do.
  */
  newChat: boolean;
  onSelectNewChat: (chat: ChatDto) => void;
  onCloseNewChat: () => void;
  /**
  The private invite card, or null when none is open.
  */
  invite: PendingInvite | null;
  onJoinInvite: () => void;
  onCloseInvite: () => void;
  /**
  The shell's stories controller: its open slot mounts the viewer, and
  its `foldRead` takes each mark-read answer. Passed whole so the shell
  stays under the god-file cap (see `SignedInShell`).
  */
  stories: ReturnType<typeof useShellStories>;
  share: NativeShareController;
}

/**
The signed-in shell's page-level overlays, kept out of `SignedInShell` so that file
stays under the god-file cap. Every one of them closes through `Presence`, which
holds it for the exit beat after its state has already been cleared.
*/
export function ShellOverlays({
  chat,
  topicId,
  dialogs,
  forwardTarget,
  onForward,
  onCloseForward,
  search,
  onOpenResult,
  onCloseSearch,
  newChat,
  onSelectNewChat,
  onCloseNewChat,
  invite,
  onJoinInvite,
  onCloseInvite,
  stories,
  share,
}: ShellOverlaysProps) {
  return (
    <>
      <Presence visible={forwardTarget !== null}>
        {forwardTarget === null ? null : (
          <ForwardPicker messages={forwardTarget} dialogs={dialogs} onForward={onForward} onClose={onCloseForward} />
        )}
      </Presence>
      <Presence visible={search !== null}>
        {search === null ? null : (
          <SearchOverlay
            chat={chat}
            topicId={topicId}
            initialScope={search.scope}
            initialQuery={search.query}
            onOpenResult={onOpenResult}
            onClose={onCloseSearch}
          />
        )}
      </Presence>
      <Presence visible={newChat}>{newChat ? <NewChatDialog onSelect={onSelectNewChat} onClose={onCloseNewChat} /> : null}</Presence>
      <Presence visible={share.text !== null}>
        {share.text === null ? null : <NewChatDialog onSelect={share.select} onClose={share.close} />}
      </Presence>
      <Presence visible={invite !== null}>
        {invite === null ? null : (
          <InviteDialog
            preview={invite.preview}
            joining={invite.joining}
            requested={invite.requested}
            onJoin={onJoinInvite}
            onClose={onCloseInvite}
          />
        )}
      </Presence>
      <Presence visible={stories.openingStory !== null}>
        {stories.openingStory === null ? null : (
          <StoriesViewer
            peerStories={stories.openingStory.peer}
            startStoryId={stories.openingStory.storyId}
            onClose={() => stories.setOpeningStory(null)}
            onRead={stories.foldRead}
          />
        )}
      </Presence>
    </>
  );
}
