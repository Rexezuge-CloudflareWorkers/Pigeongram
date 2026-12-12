import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatDto, GetStoriesResult, PeerStoriesDto, StoryDto } from '../../apps/web/src/types';

/**
The stories tray and its controller: the ring a peer's read watermark
earns, a press handed to the shell, the first page on mount with the pages
after it merged in, and a mark-read folded back into the ring. A failed
first read degrades silently — the controller keeps the error, the tray
renders nothing.
*/

const api = vi.hoisted(() => ({
  fetchStories: vi.fn(),
  fetchPeerStories: vi.fn(),
  avatarUrl: vi.fn(() => '/user/avatar'),
}));
vi.mock('../../apps/web/src/api', () => api);

const { StoriesTray } = await import('../../apps/web/src/components/StoriesTray');
const { useStories } = await import('../../apps/web/src/useStories');
const { useShellStories } = await import('../../apps/web/src/useShellStories');
const { applyStoriesRead, mergeStoriesPage, storyPeerUnseen } = await import('../../apps/web/src/state/stories');

function chat(id: number, title: string): ChatDto {
  return {
    id,
    kind: 'user',
    title,
    username: null,
    photo: null,
    canSendMessages: true,
    canDeleteMessages: true,
    canPinMessages: true,
    canLeave: false,
    canBlock: false,
    canSetAutoDelete: false,
    canEditProfile: false,
    presence: null,
  };
}

function story(id: number): StoryDto {
  return {
    id,
    date: 1_700_000_000_000,
    expireAt: null,
    caption: null,
    entities: [],
    media: { kind: 'photo', mediaId: `media-${id}`, width: null, height: null, durationMs: null },
    visibility: 'public',
    isMine: false,
    isPinned: false,
    isContentProtected: false,
  };
}

function peerStories(id: number, title: string, maxReadId: number, storyIds: number[]): PeerStoriesDto {
  return { peer: chat(id, title), maxReadId, stories: storyIds.map(story) };
}

function pageOf(peers: PeerStoriesDto[], nextOffset: string | null = null): GetStoriesResult {
  return { peerStories: peers, nextOffset, total: peers.length };
}

/**
The tray fed by its own controller, the way the shell composes them.
*/
function TrayWithController({ onOpen }: { onOpen: (peer: PeerStoriesDto) => void }) {
  const stories = useStories();
  return <StoriesTray peers={stories.peers} onOpen={onOpen} />;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchStories.mockResolvedValue(pageOf([]));
});

afterEach(cleanup);

describe('storyPeerUnseen', () => {
  it('sees a story above the watermark as unseen', () => {
    expect(storyPeerUnseen(peerStories(1, 'Ada', 5, [6, 7]))).toBe(true);
  });

  it('reads a watermark at the newest story as seen', () => {
    expect(storyPeerUnseen(peerStories(1, 'Ada', 7, [6, 7]))).toBe(false);
    expect(storyPeerUnseen(peerStories(1, 'Ada', 9, [6, 7]))).toBe(false);
    expect(storyPeerUnseen(peerStories(1, 'Ada', 0, []))).toBe(false);
  });
});

describe('applyStoriesRead', () => {
  it('raises the watermark to the highest of the current value, maxId and the named ids', () => {
    const peers = [peerStories(1, 'Ada', 5, [6, 7, 8]), peerStories(2, 'Bob', 3, [4])];

    const next = applyStoriesRead(peers, 1, 7, [6]);

    expect(next[0]?.maxReadId).toBe(7);
    expect(next[1]).toBe(peers[1]);
    expect(peers[0]?.maxReadId).toBe(5);
    // An id the answer named past the reached maxId still counts.
    expect(applyStoriesRead(peers, 1, 6, [8])[0]?.maxReadId).toBe(8);
  });

  it('leaves the list itself alone for an unknown peer or a fold that raises nothing', () => {
    const peers = [peerStories(1, 'Ada', 7, [7])];

    expect(applyStoriesRead(peers, 99, 7, [7])).toBe(peers);
    expect(applyStoriesRead(peers, 1, 5, [6])).toBe(peers);
    expect(applyStoriesRead(peers, 1, 7, [])).toBe(peers);
  });
});

describe('mergeStoriesPage', () => {
  it('replaces a held peer in place and appends the rest in page order', () => {
    const ada = peerStories(1, 'Ada', 5, [6]);
    const bob = peerStories(2, 'Bob', 3, [4]);
    const freshAda = peerStories(1, 'Ada', 6, [6, 7]);
    const cid = peerStories(3, 'Cid', 0, [1]);

    const next = mergeStoriesPage([ada, bob], [freshAda, cid]);

    expect(next.map((peer) => peer.peer.id)).toEqual([1, 2, 3]);
    expect(next[0]).toBe(freshAda);
    expect(next[1]).toBe(bob);
    expect(next[2]).toBe(cid);
  });

  it('dedupes within the incoming page, the later entry winning', () => {
    const first = peerStories(1, 'Ada', 5, [6]);
    const later = peerStories(1, 'Ada', 6, [6, 7]);

    expect(mergeStoriesPage([], [first, later])).toEqual([later]);
  });

  it('returns the list itself for an empty page', () => {
    const peers = [peerStories(1, 'Ada', 5, [6])];

    expect(mergeStoriesPage(peers, [])).toBe(peers);
  });
});

describe('StoriesTray', () => {
  it('renders one ringed entry per peer, accent while unseen and muted once seen', () => {
    const unseen = peerStories(1, 'Ada Lovelace', 5, [6, 7]);
    const seen = peerStories(2, 'Bob Smith', 7, [6, 7]);
    render(<StoriesTray peers={[unseen, seen]} onOpen={() => {}} />);

    expect(screen.getByRole('region', { name: 'Stories' })).toBeDefined();
    expect(screen.getByText('Ada Lovelace')).toBeDefined();
    expect(screen.getByText('Bob Smith')).toBeDefined();

    const unseenRing = document.querySelector('[data-story-ring="unseen"]');
    const seenRing = document.querySelector('[data-story-ring="seen"]');
    expect(unseenRing?.className).toContain('ring-accent');
    expect(seenRing?.className).toContain('ring-line');
    expect(seenRing?.className).not.toContain('ring-accent');
    expect(screen.getByRole('button', { name: 'View stories from Ada Lovelace' }).dataset.storyUnseen).toBe('true');
    expect(screen.getByRole('button', { name: 'View stories from Bob Smith' }).dataset.storyUnseen).toBe('false');
  });

  it('hands the pressed peer to the shell', () => {
    const ada = peerStories(1, 'Ada Lovelace', 5, [6]);
    const onOpen = vi.fn();
    render(<StoriesTray peers={[ada]} onOpen={onOpen} />);

    fireEvent.click(screen.getByRole('button', { name: 'View stories from Ada Lovelace' }));

    expect(onOpen).toHaveBeenCalledWith(ada);
  });

  it('renders nothing when there are no stories', () => {
    const { container } = render(<StoriesTray peers={[]} onOpen={() => {}} />);

    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole('region', { name: 'Stories' })).toBeNull();
  });

  it('renders nothing when the controller read failed', async () => {
    api.fetchStories.mockRejectedValue(new Error('upstream'));
    const { container } = render(<TrayWithController onOpen={() => {}} />);

    await waitFor(() => expect(api.fetchStories).toHaveBeenCalledOnce());

    expect(container.firstChild).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('useStories', () => {
  it('reads the first page on mount', async () => {
    const ada = peerStories(1, 'Ada', 5, [6]);
    api.fetchStories.mockResolvedValue(pageOf([ada], 'page-2'));
    const { result } = renderHook(() => useStories());

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.peers).toEqual([ada]));

    expect(result.current.loading).toBe(false);
    expect(result.current.nextOffset).toBe('page-2');
    expect(result.current.error).toBeNull();
    expect(api.fetchStories).toHaveBeenCalledOnce();
    expect(api.fetchStories).toHaveBeenCalledWith();
  });

  it('merges the next page in, a fresh entry replacing the held one', async () => {
    const ada = peerStories(1, 'Ada', 5, [6]);
    const bob = peerStories(2, 'Bob', 3, [4]);
    const freshAda = peerStories(1, 'Ada', 6, [6, 7]);
    const cid = peerStories(3, 'Cid', 0, [1]);
    api.fetchStories.mockResolvedValueOnce(pageOf([ada, bob], 'page-2')).mockResolvedValueOnce(pageOf([freshAda, cid]));
    const { result } = renderHook(() => useStories());
    await waitFor(() => expect(result.current.peers).toEqual([ada, bob]));

    act(() => result.current.loadMore());

    await waitFor(() => expect(result.current.peers.map((peer) => peer.peer.id)).toEqual([1, 2, 3]));
    expect(result.current.peers[0]).toBe(freshAda);
    expect(result.current.nextOffset).toBeNull();
    expect(api.fetchStories).toHaveBeenLastCalledWith({ offset: 'page-2' });
  });

  it('does not read another page when the list is exhausted', async () => {
    api.fetchStories.mockResolvedValue(pageOf([peerStories(1, 'Ada', 5, [6])]));
    const { result } = renderHook(() => useStories());
    await waitFor(() => expect(result.current.peers).toHaveLength(1));

    act(() => result.current.loadMore());

    expect(api.fetchStories).toHaveBeenCalledOnce();
  });

  it('replaces the list on refresh', async () => {
    api.fetchStories
      .mockResolvedValueOnce(pageOf([peerStories(1, 'Ada', 5, [6])]))
      .mockResolvedValueOnce(pageOf([peerStories(2, 'Bob', 3, [4])]));
    const { result } = renderHook(() => useStories());
    await waitFor(() => expect(result.current.peers.map((peer) => peer.peer.id)).toEqual([1]));

    act(() => result.current.refresh());

    await waitFor(() => expect(result.current.peers.map((peer) => peer.peer.id)).toEqual([2]));
    expect(api.fetchStories).toHaveBeenCalledTimes(2);
  });

  it('folds a mark-read answer into the watermark without a re-read', async () => {
    const ada = peerStories(1, 'Ada', 5, [6, 7]);
    const bob = peerStories(2, 'Bob', 3, [4]);
    api.fetchStories.mockResolvedValue(pageOf([ada, bob]));
    const { result } = renderHook(() => useStories());
    await waitFor(() => expect(result.current.peers).toHaveLength(2));
    expect(storyPeerUnseen(result.current.peers[0]!)).toBe(true);

    act(() => result.current.foldRead(1, 6, [6, 7]));

    expect(result.current.peers[0]?.maxReadId).toBe(7);
    expect(storyPeerUnseen(result.current.peers[0]!)).toBe(false);
    expect(result.current.peers[1]).toBe(bob);
    expect(api.fetchStories).toHaveBeenCalledOnce();
  });

  it('keeps a failed first read in state with an empty list, and never toasts', async () => {
    api.fetchStories.mockRejectedValue(new Error('upstream'));
    const { result } = renderHook(() => useStories());

    await waitFor(() => expect(result.current.error).toBe('upstream'));

    expect(result.current.peers).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.nextOffset).toBeNull();
  });

  it('drops a first-page answer that lands behind a refresh', async () => {
    let resolveFirst: (value: GetStoriesResult) => void = () => {};
    const fresh = peerStories(2, 'Bob', 3, [4]);
    api.fetchStories
      .mockImplementationOnce(
        () =>
          new Promise<GetStoriesResult>((done) => {
            resolveFirst = done;
          }),
      )
      .mockResolvedValueOnce(pageOf([fresh]));
    const { result } = renderHook(() => useStories());

    act(() => result.current.refresh());
    await waitFor(() => expect(result.current.peers).toEqual([fresh]));

    await act(async () => {
      resolveFirst(pageOf([peerStories(1, 'Ada', 5, [6])]));
    });

    expect(result.current.peers).toEqual([fresh]);
  });
});

describe('useShellStories', () => {
  it('holds the opened peer on the slot the viewer mounts on', async () => {
    const ada = peerStories(1, 'Ada', 5, [6]);
    api.fetchStories.mockResolvedValue(pageOf([ada]));
    const { result } = renderHook(() => useShellStories());
    await waitFor(() => expect(result.current.peers).toEqual([ada]));
    expect(result.current.openingStory).toBeNull();

    act(() => result.current.setOpeningStory({ peer: ada }));
    expect(result.current.openingStory).toEqual({ peer: ada });

    act(() => result.current.setOpeningStory(null));
    expect(result.current.openingStory).toBeNull();
  });
});
