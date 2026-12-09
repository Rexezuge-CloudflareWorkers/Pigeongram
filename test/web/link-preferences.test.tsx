import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { LinkPreferencesProvider, useConfirmExternalLinks, useLinkPreferences } from '../../apps/web/src/link-preferences';
import { useExternalLinkPrompt } from '../../apps/web/src/useExternalLinkPrompt';
import { ExternalLinkDialog } from '../../apps/web/src/components/ExternalLinkDialog';

const STORAGE_KEY = 'pigeongram-link-preferences';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useLinkPreferences', () => {
  it('asks by default and persists the reader\u2019s choice', () => {
    const { result, rerender } = renderHook(() => useLinkPreferences());
    expect(result.current.confirmExternalLinks).toBe(true);

    act(() => result.current.setConfirmExternalLinks(false));
    expect(result.current.confirmExternalLinks).toBe(false);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')).toEqual({ confirmExternalLinks: false });

    rerender();
    const restored = renderHook(() => useLinkPreferences());
    expect(restored.result.current.confirmExternalLinks).toBe(false);
  });

  it('falls back to asking when storage holds garbage', () => {
    localStorage.setItem(STORAGE_KEY, 'not json');
    const { result } = renderHook(() => useLinkPreferences());
    expect(result.current.confirmExternalLinks).toBe(true);
  });
});

function promptHook(confirmExternalLinks: boolean) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <LinkPreferencesProvider value={{ confirmExternalLinks, setConfirmExternalLinks: () => {} }}>{children}</LinkPreferencesProvider>
  );
  return renderHook(() => useExternalLinkPrompt(), { wrapper });
}

describe('useExternalLinkPrompt', () => {
  it('claims an external link and opens it only on confirm', () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const { result } = promptHook(true);

    let claimed = false;
    act(() => {
      claimed = result.current.prompt('https://example.com/page');
    });
    expect(claimed).toBe(true);
    expect(result.current.pendingUrl).toBe('https://example.com/page');
    expect(open).not.toHaveBeenCalled();

    act(() => result.current.confirm());
    expect(open).toHaveBeenCalledWith('https://example.com/page', '_blank', 'noopener,noreferrer');
    expect(result.current.pendingUrl).toBeNull();
  });

  it('dismisses without opening', () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    const { result } = promptHook(true);

    act(() => {
      result.current.prompt('https://example.com/page');
    });
    act(() => result.current.dismiss());
    expect(result.current.pendingUrl).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('claims nothing when confirmation is off or the link is exempt', () => {
    const off = promptHook(false);
    let claimedOff = true;
    act(() => {
      claimedOff = off.result.current.prompt('https://example.com/page');
    });
    expect(claimedOff).toBe(false);
    expect(off.result.current.pendingUrl).toBeNull();

    const on = promptHook(true);
    for (const url of ['https://t.me/durov', 'tg://resolve?domain=durov', 'mailto:a@b.co', '/user/file?x=1']) {
      let claimed = true;
      act(() => {
        claimed = on.result.current.prompt(url);
      });
      expect(claimed, url).toBe(false);
    }
    expect(on.result.current.pendingUrl).toBeNull();
  });

  it('reads the provider-less default as asking', () => {
    const { result } = renderHook(() => useConfirmExternalLinks());
    expect(result.current).toBe(true);
  });
});

describe('ExternalLinkDialog', () => {
  it('shows the destination and runs only the chosen action', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ExternalLinkDialog url="https://example.com/page" onConfirm={onConfirm} onCancel={onCancel} />);

    expect(screen.getByText('Open This Link?')).toBeTruthy();
    // A plain substring query keeps the URL out of a regex: the dialog text
    // surrounds it with the rest of the confirmation sentence.
    expect(screen.getByText('https://example.com/page', { exact: false })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open Link' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('renders nothing without a pending URL', () => {
    const { container } = render(<ExternalLinkDialog url={null} onConfirm={() => {}} onCancel={() => {}} />);
    expect(container.firstChild).toBeNull();
  });
});
