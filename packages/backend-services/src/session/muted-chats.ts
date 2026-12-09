import type { UpdateEvent } from '../types';
import { timedMuteUntil } from './mute';

/**
The muted and blocked chats of one session, by marked id: the push
notifier's memory of which chats must not notify.

Memory-only by design — the free-tier write budget has no room for a table
the chat list already answers. Seeded from every `getDialogs` read (direct
or batched) and folded from each `muted`/`blocked` event, so it self-heals
on the first list read after a restart; a wake that replays missed messages
before any list read can still notify a muted or blocked chat once. That is
the documented cold-start gap. Split out of `driver.ts` to keep that module
under the god-file cap; the driver owns the one instance and asks it through
`isMuted`/`isBlocked`.
*/
export class MutedChats {
  /**
  Muted chats by marked id, mapped to their timed expiry in unix seconds —
  or null for a permanent mute. The expiry is what lets a timed mute lapse
  on its own: Telegram sends no update when it passes, so the memory reads
  the clock instead.
  */
  readonly #muted = new Map<number, number | null>();
  readonly #blocked = new Set<number>();
  #blockedSeeded = false;

  /**
  Whether the chat is muted as far as this session knows. An unknown chat
  reads as unmuted, and a timed mute whose expiry has passed reads as
  unmuted too (and is forgotten on the spot).
  */
  isMuted(chatId: number): boolean {
    if (!this.#muted.has(chatId)) return false;
    const muteUntil = this.#muted.get(chatId);
    if (muteUntil === null || muteUntil === undefined || muteUntil > Math.floor(Date.now() / 1000)) return true;
    this.#muted.delete(chatId);
    return false;
  }

  /**
  Whether the chat is blocked as far as this session knows. An unknown chat
  reads as unblocked.
  */
  isBlocked(chatId: number): boolean {
    return this.#blocked.has(chatId);
  }

  /**
  Whether the blocked set still needs its one authoritative seed from
  `contacts.getBlocked`. A session that has seeded never asks again; a
  sign-out forgets the seed with everything else.
  */
  needsBlockedSeed(): boolean {
    return !this.#blockedSeeded;
  }

  /**
  Replaces the blocked set with the account's blocked list as Telegram
  answered it: the one read that knows about blocks made on other devices.
  */
  seedBlocked(ids: readonly number[]): void {
    this.#blocked.clear();
    for (const id of ids) this.#blocked.add(id);
    this.#blockedSeeded = true;
  }

  /**
  Folds one mapped update into the memory. Only a `muted` or `blocked` event
  changes anything; every other event (and `null`) is ignored.
  */
  fold(event: UpdateEvent | null): void {
    if (event?.type === 'muted') {
      if (event.muted) {
        this.#muted.set(event.chatId, timedMuteUntil(event.muteUntil));
      } else {
        this.#muted.delete(event.chatId);
      }
      return;
    }
    if (event?.type === 'blocked') {
      if (event.blocked) {
        this.#blocked.add(event.chatId);
      } else {
        this.#blocked.delete(event.chatId);
      }
    }
  }

  /**
  Refreshes the memory from a dialog read's result. The boot read rides a
  `batch`, so both the direct `getDialogs` result and a batch outcome's
  `result` are read; anything else is ignored. The parse is defensive
  because the driver's `rpc` returns `unknown` by design.
  */
  seed(method: string, result: unknown): void {
    const lists: unknown[] = [];
    if (method === 'getDialogs' || method === 'getProfile') {
      lists.push(result);
    } else if (method === 'batch' && isRecord(result) && Array.isArray(result.results)) {
      for (const outcome of result.results) {
        if (isRecord(outcome)) lists.push(outcome.result);
      }
    }
    for (const list of lists) {
      if (!isRecord(list)) continue;
      // A profile read carries the full peer's own blocked flag, which is
      // fresher than the seed: fold it in the same pass.
      if (isRecord(list.profile) && typeof list.profile.id === 'number' && typeof list.profile.blocked === 'boolean') {
        if (list.profile.blocked) {
          this.#blocked.add(list.profile.id);
        } else {
          this.#blocked.delete(list.profile.id);
        }
      }
      if (!Array.isArray(list.dialogs)) continue;
      for (const dialog of list.dialogs) {
        if (!isRecord(dialog) || !isRecord(dialog.chat) || typeof dialog.chat.id !== 'number') continue;
        if (dialog.muted === true) {
          this.#muted.set(dialog.chat.id, timedMuteUntil(typeof dialog.muteUntil === 'number' ? dialog.muteUntil : undefined));
        } else {
          this.#muted.delete(dialog.chat.id);
        }
        if (dialog.chat.blocked === true) {
          this.#blocked.add(dialog.chat.id);
        } else {
          this.#blocked.delete(dialog.chat.id);
        }
      }
    }
  }

  /**
  Forgets every chat: the account signed out, and its ids mean nothing to
  whoever signs in next.
  */
  clear(): void {
    this.#muted.clear();
    this.#blocked.clear();
    this.#blockedSeeded = false;
  }
}

/**
Whether a bridge result fragment is a plain record worth reading fields
from.
*/
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
