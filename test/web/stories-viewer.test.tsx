import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatDto, GetPeerStoriesResult, MessageMediaDto, PeerStoriesDto, StoryDto } from '../../apps/web/src/types';

/**
The stories viewer and the carried-story card that opens it: dwell and
segment/arrow navigation, dismissal by Escape, scrim and the close
button, the mark-read flushed on close for the furthest active story
reached — never for the account's own stories, an expired pinned one, or
a peer already read to that watermark — a video playing through to its
ending, a media failure shown in the viewer, and a message's story card
handing its peer and story to the shell (or keeping its labelled card
where no shell provides the opener).
*/

const api = vi.hoisted(() => ({
  fetchStories: vi.fn(),
  fetchPeerStories: vi.fn(),
  markStoriesRead: vi.fn(),
  storyMediaUrl: vi.fn((mediaId: string, thumb = false): string => {
    const params = new URLSearchParams({ storyMediaId: mediaId });
    if (thumb) params.set('thumb', '1');
    return `/user/file?${params.toString()}`;
  }),
  avatarUrl: vi.fn(() => '/user/avatar'),
}));
vi.mock('../../apps/web/src/api', () => api);

const { StoriesViewer } = await import('../../apps/web/src/components/StoriesViewer');
const { NonFileMedia } = await import('../../apps/web/src/components/NonFileMedia');
const { StoryOpenProvider } = await import('../../apps/web/src/story-open');
const { useShellStories } = await import('../../apps/web/src/useShellStories');
const { storyMediaUrl: realStoryMediaUrl } = await import('../../apps/web/src/api/stories');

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

function story(id: number, overrides: Partial<StoryDto> = {}): StoryDto {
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
    ...overrides,
  };
}

function videoStory(id: number, durationMs: number | null = 8000): StoryDto {
  return story(id, { media: { kind: 'video', mediaId: `video-${id}`, width: 720, height: 1280, durationMs } });
}

function peerStories(stories: StoryDto[], maxReadId = 0, peer: ChatDto = chat(2, 'Bob')): PeerStoriesDto {
  return { peer, maxReadId, stories };
}

function renderViewer(peer: PeerStoriesDto, options: { startStoryId?: number } = {}) {
  const onClose = vi.fn();
  const onRead = vi.fn();
  api.markStoriesRead.mockResolvedValue({ chatId: peer.peer.id, maxId: 0, ids: [] });
  const rendered = render(<StoriesViewer peerStories={peer} startStoryId={options.startStoryId} onClose={onClose} onRead={onRead} />);
  return { ...rendered, onClose, onRead };
}

function shownImageSrc(): string | null {
  return document.querySelector<HTMLImageElement>('img[src*="storyMediaId"]')?.getAttribute('src') ?? null;
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchStories.mockResolvedValue({ peerStories: [], nextOffset: null, total: 0 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('storyMediaUrl', () => {
  it('names the media by its minted id, with the thumbnail variant on request', () => {
    expect(realStoryMediaUrl('m 1')).toBe('/user/file?storyMediaId=m+1');
    expect(realStoryMediaUrl('m 1', true)).toBe('/user/file?storyMediaId=m+1&thumb=1');
    expect(realStoryMediaUrl('m 1', false)).toBe('/user/file?storyMediaId=m+1');
  });
});

describe('StoriesViewer', () => {
  it('opens on the first story with its caption, date and segments', () => {
    renderViewer(peerStories([story(1, { caption: 'Hello Story' }), story(2), story(3)]));

    expect(screen.getByRole('dialog', { name: 'Bob' })).toBeDefined();
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-1');
    expect(screen.getByText('Hello Story')).toBeDefined();
    expect(screen.getAllByRole('button', { name: /Go to story/ })).toHaveLength(3);
    expect(document.querySelector('[data-story-segment="current"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-story-segment="future"]')).toHaveLength(2);
  });

  it('opens on the named story when startStoryId selects it', () => {
    renderViewer(peerStories([story(1), story(2), story(3)]), { startStoryId: 2 });

    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');
    expect(document.querySelector('[data-story-segment="past"]')).not.toBeNull();
  });

  it('advances a photo after its dwell, and closes past the last one', () => {
    vi.useFakeTimers();
    const { onClose } = renderViewer(peerStories([story(1), story(2)]));

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('holds the dwell while Space pauses, and resumes on the second press', () => {
    vi.useFakeTimers();
    renderViewer(peerStories([story(1), story(2)]));

    fireEvent.keyDown(document, { key: ' ' });
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-1');

    fireEvent.keyDown(document, { key: ' ' });
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');
  });

  it('holds the dwell while the pointer is held on the media', () => {
    vi.useFakeTimers();
    renderViewer(peerStories([story(1), story(2)]));
    const media = document.querySelector('[data-story-media="true"]');
    expect(media).not.toBeNull();

    fireEvent.pointerDown(media!);
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-1');

    fireEvent.pointerUp(media!);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');
  });

  it('moves by segment click and the arrow keys in both directions', () => {
    renderViewer(peerStories([story(1), story(2), story(3)]));

    fireEvent.click(screen.getByRole('button', { name: 'Go to story 3' }));
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-3');

    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-3');

    fireEvent.click(screen.getByRole('button', { name: 'Previous story' }));
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');

    fireEvent.click(screen.getByRole('button', { name: 'Next story' }));
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-3');
  });

  it('closes on Escape, a scrim press, and the close button', () => {
    const first = renderViewer(peerStories([story(1)]));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(first.onClose).toHaveBeenCalledOnce();
    first.unmount();

    const second = renderViewer(peerStories([story(1)]));
    fireEvent.click(document.querySelector('.dialog-scrim')!);
    expect(second.onClose).toHaveBeenCalledOnce();
    second.unmount();

    const third = renderViewer(peerStories([story(1)]));
    fireEvent.click(screen.getByRole('button', { name: 'Close stories' }));
    expect(third.onClose).toHaveBeenCalledOnce();
  });

  it('restores focus to the opener on close', () => {
    const opener = document.createElement('button');
    opener.textContent = 'Opener';
    // eslint-disable-next-line unicorn/prefer-dom-node-append -- the Workers `Element.append` overload the test project's types merge in accepts no nodes, so `appendChild` is the form both projects type-check.
    document.body.appendChild(opener);
    opener.focus();
    const { unmount } = renderViewer(peerStories([story(1)]));

    expect(document.activeElement).not.toBe(opener);
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('marks the furthest story read once when advancing then closing, folding the answer', async () => {
    const { onRead } = renderViewer(peerStories([story(1), story(2), story(3)]));
    api.markStoriesRead.mockResolvedValue({ chatId: 2, maxId: 2, ids: [1, 2] });

    fireEvent.click(screen.getByRole('button', { name: 'Next story' }));
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');
    expect(api.markStoriesRead).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Close stories' }));
    expect(api.markStoriesRead).toHaveBeenCalledOnce();
    expect(api.markStoriesRead).toHaveBeenCalledWith(2, 2);
    await waitFor(() => expect(onRead).toHaveBeenCalledWith(2, 2, [1, 2]));
  });

  it('marks the first story read when closed immediately', () => {
    renderViewer(peerStories([story(1), story(2)]));

    fireEvent.click(screen.getByRole('button', { name: 'Close stories' }));

    expect(api.markStoriesRead).toHaveBeenCalledOnce();
    expect(api.markStoriesRead).toHaveBeenCalledWith(2, 1);
  });

  it('never marks the account’s own stories read', () => {
    renderViewer(peerStories([story(1, { isMine: true }), story(2, { isMine: true })]));

    fireEvent.click(screen.getByRole('button', { name: 'Next story' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close stories' }));

    expect(api.markStoriesRead).not.toHaveBeenCalled();
  });

  it('does not mark a peer already read to the viewed story', () => {
    renderViewer(peerStories([story(1), story(2)], 2));

    fireEvent.click(screen.getByRole('button', { name: 'Close stories' }));

    expect(api.markStoriesRead).not.toHaveBeenCalled();
  });

  it('does not mark a pinned-but-expired story read', () => {
    renderViewer(peerStories([story(1, { isPinned: true, expireAt: Date.now() - 1000 })]));

    fireEvent.click(screen.getByRole('button', { name: 'Close stories' }));

    expect(api.markStoriesRead).not.toHaveBeenCalled();
  });

  it('shows the unavailable block when the media fails, and keeps navigation', () => {
    renderViewer(peerStories([story(1), story(2)]));
    const image = document.querySelector<HTMLImageElement>('img[src*="storyMediaId"]');
    expect(image).not.toBeNull();

    fireEvent.error(image!);

    expect(screen.getByText('Story Unavailable')).toBeDefined();
    expect(shownImageSrc()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Next story' }));
    expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');
    expect(screen.queryByText('Story Unavailable')).toBeNull();
  });

  it('plays a video story from its media URL and advances on its ending', () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    try {
      renderViewer(peerStories([videoStory(1), story(2)]));
      const video = document.querySelector<HTMLVideoElement>('video');
      expect(video).not.toBeNull();
      expect(video!.getAttribute('src')).toBe('/user/file?storyMediaId=video-1');
      expect(video!.autoplay).toBe(true);

      fireEvent.ended(video!);

      expect(document.querySelector('video')).toBeNull();
      expect(shownImageSrc()).toBe('/user/file?storyMediaId=media-2');
    } finally {
      play.mockRestore();
      pause.mockRestore();
    }
  });

  it('renders the unavailable block for a peer with no stories', () => {
    const { onClose } = renderViewer(peerStories([]));

    expect(screen.getByText('Story Unavailable')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Close stories' }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(api.markStoriesRead).not.toHaveBeenCalled();
  });
});

describe('a carried story in a message', () => {
  const storyMedia: MessageMediaDto = {
    kind: 'story',
    fileName: null,
    mime: null,
    size: null,
    width: null,
    height: null,
    duration: null,
    story: { peer: chat(2, 'Bob'), storyId: 42, mention: true },
  };

  it('opens the peer at the carried story when the shell provides an opener', () => {
    const onOpenStory = vi.fn((): Promise<void> => Promise.resolve());
    render(
      <StoryOpenProvider onOpenStory={onOpenStory}>
        <NonFileMedia media={storyMedia} link="https://t.me/c/2/10" />
      </StoryOpenProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'View stories from Bob' }));

    expect(onOpenStory).toHaveBeenCalledOnce();
    expect(onOpenStory).toHaveBeenCalledWith(2, 42);
  });

  it('keeps the labelled card where no shell provides an opener', () => {
    const { container } = render(<NonFileMedia media={storyMedia} link="https://t.me/c/2/10" />);

    expect(screen.queryByRole('button', { name: 'View stories from Bob' })).toBeNull();
    expect(container.textContent).toContain('Bob');
    expect(container.textContent).toContain('You Were Mentioned In This Story');
    expect(container.querySelector('a[href="https://t.me/c/2/10"]')?.textContent).toContain('Open In Telegram');
  });
});

describe('useShellStories openStory', () => {
  it('hydrates the named story and opens the slot on the answer', async () => {
    const ada = peerStories([story(6)], 5, chat(1, 'Ada'));
    api.fetchPeerStories.mockResolvedValue({ peerStories: ada } satisfies GetPeerStoriesResult);
    const { result } = renderHook(() => useShellStories());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.openStory(1, 6);
    });

    expect(api.fetchPeerStories).toHaveBeenCalledWith(1, 6);
    expect(result.current.openingStory).toEqual({ peer: ada, storyId: 6 });
  });

  it('propagates a failed hydration and leaves the slot closed', async () => {
    api.fetchPeerStories.mockRejectedValue(new Error('upstream'));
    const { result } = renderHook(() => useShellStories());
    await waitFor(() => expect(result.current.loading).toBe(false));

    await expect(result.current.openStory(1, 6)).rejects.toThrow('upstream');
    expect(result.current.openingStory).toBeNull();
  });
});
