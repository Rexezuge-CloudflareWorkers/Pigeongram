import type { UpdateEvent } from '../types';

/**
The echo builders for the writes whose Telegram call answers a bare boolean
(or an update set mtcute may swallow into a quiet pts step): the state change
reaches the account's other tabs only if the engine broadcasts the event the
call implies itself. Split from `updates.ts` so the raw-update mapping keeps
its own module under the god-file cap; `echoEvent` there dispatches here.
*/

/**
The `muted` event a successful `setMuted` RPC implies.

`account.updateNotifySettings` answers a bare boolean, so the state change
reaches other tabs only if the engine broadcasts it itself — the raw update
may also arrive, and folding it twice by chat id is free.
*/
export function mutedEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, muted } = result as { chatId?: unknown; muted?: unknown };
  if (typeof chatId !== 'number' || typeof muted !== 'boolean') return null;
  return { type: 'muted', chatId, muted };
}

/**
The `auto_delete` event a successful `setAutoDelete` RPC implies.

`messages.setHistoryTTL` answers with an update set, but whether mtcute
dispatches the `updatePeerHistoryTTL` inside it to the raw-update listener
depends on the quiet-pts path the call takes, so the engine does not leave
it to chance: it broadcasts the state change itself. The tab that asked
folds it a second time, and folding by chat id twice is free.
*/
export function autoDeleteEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, periodSeconds, autoDelete } = result as { chatId?: unknown; periodSeconds?: unknown; autoDelete?: unknown };
  if (typeof chatId !== 'number' || typeof periodSeconds !== 'number' || autoDelete !== true) return null;
  return { type: 'auto_delete', chatId, periodSeconds };
}

/**
The `draft` event a successful `saveDraft` implies.

Telegram answers the save with a bare boolean and may turn its own update
into a quiet pts step, so the draft's new state reaches the account's other
tabs — and the tab that asked, whose list preview the save should move at
once — only if the engine broadcasts it itself. Folding it twice by chat id
is free, exactly like the mute echo above.
*/
export function draftEvent(result: unknown): UpdateEvent | null {
  if (typeof result !== 'object' || result === null) return null;
  const { chatId, text, replyToMsgId } = result as { chatId?: unknown; text?: unknown; replyToMsgId?: unknown };
  if (typeof chatId !== 'number') return null;
  if (text !== null && typeof text !== 'string') return null;
  if (replyToMsgId !== null && typeof replyToMsgId !== 'number') return null;
  return { type: 'draft', chatId, text: text, replyToMsgId: replyToMsgId, date: Date.now() };
}
