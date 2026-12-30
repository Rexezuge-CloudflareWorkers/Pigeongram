import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { CallOverlay } from '../components/CallOverlay';
import { Presence } from '../components/Presence';
import { useUpdatesSocket } from '../hooks';
import { onNativeCallEnd, setNativeCallState, useNativeShell } from '../native-shell';
import { useDocumentVisible } from '../useDocumentVisible';
import { useLatest } from '../useLatest';
import type { ChatDto, ClientSocketMessage, UpdateEvent } from '../types';
import { useCalls } from './controller';

/**
The calls' half of the app shell.

The call controller needs the updates socket — its signalling rides that
socket — and the socket's handler needs the controller, because a call
arrives as an ordinary bridge event. The two are joined here so neither has
to know about the other, and so the app shell keeps only a couple of lines
for a feature that is not the app's main business.

The overlay is returned rather than rendered: it belongs to the app's tree,
and it is a portal, so it lands on `document.body` either way.
*/
interface CallHostOptions {
  /**
  Whether the account is signed in: the socket only attaches then.
  */
  enabled: boolean;
  /**
  The app's own update handler.
  */
  onUpdate: (update: UpdateEvent) => void;
  /**
  Called when the socket reconnects and the app should read the state it
  may have missed. The first socket after a sign-in is the boot's own
  connection, and the app has just read everything it needs — so the
  callback is only made for a socket that dropped.
  */
  onResync: () => void | Promise<void>;
  /**
  The chat a call belongs to, for the overlay's name and picture.
  */
  findChat: (chatId: number) => ChatDto | null;
  /**
  Reports a failure that has no overlay to show it on — a call that could
  not even be started, for instance.
  */
  onError: (failure: unknown) => void;
}

/**
What the app shell gets from the calls.
*/
interface CallHost {
  /**
  Whether the updates socket is attached.
  */
  connected: boolean;
  /**
  Starts a call to a chat.
  */
  startCall: (chatId: number) => void;
  /**
  Whether a call is up. The thread header disables its call button then:
  the controller refuses a second call anyway, but the button says so
  before the tap.
  */
  callActive: boolean;
  /**
  The overlay, or nothing when no call is up.
  */
  overlay: ReactNode;
}

export function useCallHost({ enabled, onUpdate, onResync, findChat, onError }: CallHostOptions): CallHost {
  /**
  The socket's send function, behind a ref: the controller needs it before
  the socket exists, and the socket needs the controller.
  */
  const sendRef = useRef<(message: ClientSocketMessage) => void>(() => {});
  const send = useCallback((message: ClientSocketMessage): void => {
    sendRef.current(message);
  }, []);

  const calls = useCalls(send, onError);
  const handleCallUpdate = calls.handleUpdate;
  const native = useNativeShell();
  const browserVisible = useDocumentVisible();
  const foreground = native.connected ? native.visible : browserVisible;
  // Backgrounded native tabs close the updates socket so the engine stops
  // treating the browser as live and can notify; a live call keeps it open
  // for its signalling.
  const socketEnabled = enabled && (foreground || calls.view !== null);
  const callChatTitle = calls.view === null ? null : (findChat(calls.view.chatId)?.title ?? null);

  useEffect(() => {
    const view = calls.view;
    if (view === null || view.phase === 'ended') {
      setNativeCallState({ active: false });
      return;
    }
    setNativeCallState({
      active: true,
      chatId: view.chatId,
      title: callChatTitle ?? '',
      muted: view.muted,
    });
  }, [calls.view, callChatTitle, native.connected, native.capabilities.calls]);

  useEffect(() => () => setNativeCallState({ active: false }), []);
  useEffect(() => onNativeCallEnd(calls.hangUp), [calls.hangUp]);

  /**
  The app's handler, behind a ref: the socket's handler is created once,
  when the socket attaches, and must always see the latest one.
  */
  const updateRef = useLatest(onUpdate);
  const resyncRef = useLatest(onResync);

  const handleUpdate = useCallback(
    (update: UpdateEvent): void => {
      updateRef.current(update);
      handleCallUpdate(update);
    },
    [handleCallUpdate],
  );

  const { connected, send: socketSend } = useUpdatesSocket(
    socketEnabled,
    handleUpdate,
    (resync) => {
      // The first socket after a sign-in is the boot's own connection: the app
      // has just read everything it needs, and only a dropped connection means
      // the state may be stale.
      if (resync) void resyncRef.current();
    },
    onError,
  );

  useLayoutEffect(() => {
    sendRef.current = socketSend;
  }, [socketSend]);

  const dismiss = useCallback(() => {
    if (calls.view === null) return;
    calls.dismiss();
  }, [calls.dismiss, calls.view]);

  const overlay = (
    <Presence visible={calls.view !== null}>
      {calls.view ? (
        <CallOverlay
          view={calls.view}
          chat={findChat(calls.view.chatId)}
          remoteStream={calls.remoteStream}
          onAccept={calls.accept}
          onDecline={calls.decline}
          onHangUp={calls.hangUp}
          onToggleMute={calls.toggleMute}
          onDismiss={dismiss}
        />
      ) : null}
    </Presence>
  );

  return { connected, startCall: calls.startCall, callActive: calls.view !== null, overlay };
}
