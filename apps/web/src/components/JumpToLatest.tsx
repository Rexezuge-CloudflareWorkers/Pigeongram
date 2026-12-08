import { JumpToLatestButton } from './Fab';
import { Presence } from './Presence';

/**
The floating control that catches a reader up: scroll to the newest message
and mark the chat read. It sits at the bottom edge of the thread's scroll
area, so it stays reachable while the reader is anywhere in the history.

The view owns when it is offered (scrolled away or behind a backlog) and what
the jump does; this component only paints the control and owns its placement.
`Presence` holds it for the exit beat once the view stops offering it, so it
leaves the way it arrived instead of vanishing.
*/

interface JumpToLatestProps {
  /**
  Whether there is somewhere to jump: the loaded window is behind the newest
  message, or the reader has left the bottom.
  */
  visible: boolean;
  /**
  A newer page is already on its way; a second jump would only queue behind
  it.
  */
  busy: boolean;
  onJump: () => void;
}

export function JumpToLatest({ visible, busy, onJump }: JumpToLatestProps) {
  return <Presence visible={visible}>{visible ? <JumpToLatestIndicator busy={busy} onJump={onJump} /> : null}</Presence>;
}

function JumpToLatestIndicator({ busy, onJump, exiting = false }: { busy: boolean; onJump: () => void; exiting?: boolean }) {
  return (
    <span className="absolute bottom-3 right-3 z-10">
      <JumpToLatestButton onClick={onJump} disabled={busy} busy={busy} exiting={exiting} />
    </span>
  );
}
