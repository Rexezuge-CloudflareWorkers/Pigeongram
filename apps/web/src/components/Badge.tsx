/**
The app's badge, in the Material 3 shape: a pill with `primary`
fill and `on-primary` text in `label-medium` tabular numerals. Sits
outside bubbles (chat-list unread counts), so the legacy bubble-tree
badges keep their own chrome.
*/

export function Badge({
  count,
  label,
  muted = false,
  className = '',
}: {
  count?: number;
  label?: string;
  /**
  A muted chat's count, in the surface colours instead of the accent: the
  number still reports the unread messages, but it no longer asks for
  attention.
  */
  muted?: boolean;
  className?: string;
}) {
  const text = label ?? (count === undefined ? null : count > 999 ? '999+' : String(count));
  if (text === null) return null;
  const palette = muted ? 'bg-surface-container-high text-muted' : 'bg-primary text-on-primary';
  return (
    <span
      // Keyed by the count so each change replays the pop instead of snapping.
      key={text}
      data-badge="unread"
      data-muted={muted || undefined}
      className={`anim-badge-pop inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-label-md font-bold tabular-nums ${palette}${className ? ` ${className}` : ''}`}
    >
      {text}
    </span>
  );
}
