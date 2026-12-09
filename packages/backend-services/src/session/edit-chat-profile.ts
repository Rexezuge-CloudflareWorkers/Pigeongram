import type { TelegramClient } from '@mtcute/core/client.js';
import { setChatDescription, setChatTitle } from '@mtcute/core/methods.js';
import { EngineError } from './errors';
import { log } from './log';

/**
A group or channel profile edit: its title and description.

The peer is resolved server-side — the bridge's rule for every peer — and
refused unless it is a chat: a person's name is their own to edit, never a
chat setting this client applies to them. The capability flag
(`ChatDto.canEditProfile`) already gated the affordance in the SPA;
Telegram's `change_info` right is the backstop and its refusal surfaces as
an access error through the shared mapping.

Title and description are two Telegram calls (`messages.editChatTitle`,
`messages.editChatAbout` behind mtcute's helpers). They run in order on
one bridge call because the settings form edits them together; if the
second is refused the first has landed, the error propagates, and the SPA
re-reads the profile to re-seed itself from the truth rather than from
what it asked for.
*/
export interface ChatProfileFields {
  title?: string;
  about?: string;
}

/**
The part of the edit that landed: what was sent (already trimmed by the
parameter validation), with `about: null` when the description was cleared
or not part of the change.
*/
export interface AppliedChatProfile {
  title?: string;
  about?: string | null;
}

export async function updateChatProfile(client: TelegramClient, chatId: number, fields: ChatProfileFields): Promise<AppliedChatProfile> {
  const peer = await client.resolvePeer(chatId);
  if (peer._ !== 'inputPeerChannel' && peer._ !== 'inputPeerChat' && peer._ !== 'inputPeerChannelFromMessage') {
    throw new EngineError('Only a group or channel has an editable profile', 400);
  }
  log.info('chat_profile.update', { chatId, title: fields.title !== undefined, about: fields.about !== undefined });
  if (fields.title !== undefined) {
    await setChatTitle(client, peer, fields.title);
  }
  if (fields.about !== undefined) {
    await setChatDescription(client, peer, fields.about);
  }
  return {
    ...(fields.title !== undefined && { title: fields.title }),
    // An empty description was sent as a clear; report it as `null` so the
    // echo and the result say "no description" rather than "".
    ...(fields.about !== undefined && { about: fields.about === '' ? null : fields.about }),
  };
}
