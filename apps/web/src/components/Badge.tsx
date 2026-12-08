/**
The app's badge, in the Material 3 shape: a pill with `primary`
fill and `on-primary` text in `label-medium` tabular numerals. Sits
outside bubbles (chat-list unread counts), so the legacy bubble-tree
badges keep their own chrome.
*/

export function Badge({ count, label, className = '' }: { count?: number; label?: string; className?: string }) {
  const text = label ?? (count === undefined ? null : count > 999 ? '999+' : String(count));
  if (text === null) return null;
  return (
    <span
      // Keyed by the count so each change replays the pop instead of snapping.
      key={text}
      data-badge="unread"
      className={`anim-badge-pop inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-label-md font-bold text-on-primary tabular-nums${className ? ` ${className}` : ''}`}
    >
      {text}
    </span>
  );
}
