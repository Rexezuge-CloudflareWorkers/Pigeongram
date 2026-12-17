import type { TelegramClient } from '@mtcute/core/client.js';
import type { BatchableRpcMethod, RpcMethod } from '../rpc-types';
import type { CallRegistry } from './call-registry';
import { callRpcMethods } from './call-rpc';
import { parseBatchCalls } from './params';
import { authorizationRpcMethods } from './authorizations';
import { inviteLinkRpcMethods } from './invite-links';
import { dialogsRpcMethods } from './rpc-dialogs';
import { draftsRpcMethods } from './rpc-drafts';
import { dispatchBatch } from './rpc-batch';
import { messagesRpcMethods } from './rpc-messages';
import { pollsRpcMethods } from './rpc-polls';
import { privacyRpcMethods } from './privacy';
import { scheduledRpcMethods } from './rpc-scheduled';
import { searchRpcMethods } from './rpc-search';
import type { StickerRegistry } from './sticker-registry';
import { stickerRpcMethods } from './stickers';
import { storiesRpcMethods } from './stories';
import type { StoryMediaRegistry } from './story-media-registry';
import { topicsRpcMethods } from './rpc-topics';
import { topicWriteRpcMethods } from './rpc-topic-writes';
import type { UnreadAlbumLedger } from './unread-albums';

/**
What one bridge method is, and how to run it.

The read-only flag is the batch whitelist: a batch runs its calls
concurrently, so a write would have no defined completion order. The table
below is the one place that classification lives — the dispatcher, the
batch parser and the calls half all read it here.
*/
export interface MethodSpec {
  readOnly: boolean;
  run(context: DispatchContext, params: Record<string, unknown>): Promise<unknown>;
}

/**
Everything a method may touch. The batch's own dispatch is supplied by the
dispatcher, so a nested method goes through exactly the same path as a
top-level one.
*/
export interface DispatchContext {
  client: TelegramClient;
  albums: UnreadAlbumLedger;
  calls: CallRegistry;
  stickers: StickerRegistry;
  storyMedia: StoryMediaRegistry;
  dispatch: (method: string, params: unknown) => Promise<unknown>;
  /**
  The session's blocked-chat memory: the dialog read overlays it (a basic
  user object carries no blocked flag) and seeds it once per session from
  `contacts.getBlocked`.
  */
  blocked: BlockedTracker;
}

/**
The blocked half of the driver's session memory, as the RPC surface needs it.
*/
export interface BlockedTracker {
  isBlocked(chatId: number): boolean;
  needsBlockedSeed(): boolean;
  seedBlocked(ids: readonly number[]): void;
}

export type MethodTable<M extends RpcMethod = RpcMethod> = { readonly [K in M]: MethodSpec };
export type PartialMethodTable<M extends RpcMethod = RpcMethod> = Partial<MethodTable<M>>;

/**
The bridge's method surface, one entry per contract method.

The mapped type is deliberate: adding a method to `RpcMethod` is a compile
error until it is classified here, and the calls surface is no longer a
parallel switch with a `null` "not a call" answer — every `call.*` method is
an ordinary entry with `readOnly: false`.
*/
export const RPC_METHODS = {
  ...authorizationRpcMethods,
  ...callRpcMethods,
  ...dialogsRpcMethods,
  ...draftsRpcMethods,
  ...inviteLinkRpcMethods,
  ...messagesRpcMethods,
  ...pollsRpcMethods,
  ...privacyRpcMethods,
  ...scheduledRpcMethods,
  ...searchRpcMethods,
  ...stickerRpcMethods,
  ...storiesRpcMethods,
  ...topicsRpcMethods,
  ...topicWriteRpcMethods,

  batch: {
    // A batch is a read of many reads; the batch parser refuses every write
    // before one reaches this entry.
    readOnly: false,
    run: async (context, params) => dispatchBatch(context.client, parseBatchCalls(params.calls, BATCHABLE_METHOD_SET), context.dispatch),
  },
} as const satisfies MethodTable;

/**
The methods a batch may carry, derived from the classified surface.

The union is a type-level filter over the table, so a method that is marked
read-only is batchable by construction; the check below proves the derived
set still equals the contract's `BatchableRpcMethod` in both directions.
*/
type ReadOnlyRpcMethod = {
  [M in RpcMethod]: (typeof RPC_METHODS)[M]['readOnly'] extends true ? M : never;
}[RpcMethod];

type SameUnion<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

const _batchableMatchesContract: SameUnion<ReadOnlyRpcMethod, BatchableRpcMethod> = true;

export const BATCHABLE_METHODS: readonly BatchableRpcMethod[] = (Object.keys(RPC_METHODS) as RpcMethod[]).filter(
  (method): method is BatchableRpcMethod => RPC_METHODS[method].readOnly,
);

const BATCHABLE_METHOD_SET: ReadonlySet<string> = new Set(BATCHABLE_METHODS);
