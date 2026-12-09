import { User } from '@mtcute/core';
import type { TelegramClient } from '@mtcute/core/client.js';
import type { MeDto } from '../types';
import type { PhoneLoginCallbacks } from './driver-types';
import { toMeDto } from './dto';
import { rpcErrorText } from './rpc-errors';

/**
The phone-number sign-in: `auth.sendCode`, then the operator's code, with
the 2FA leg folded in exactly the way the QR path handles it. The code loop
is deliberate — a mistyped code keeps the flow alive instead of ending it.

Split out of `driver.ts` to keep that module under the god-file cap; the
driver owns the client and delegates here.
*/
export async function signInByPhone(client: TelegramClient, callbacks: PhoneLoginCallbacks): Promise<MeDto> {
  const sent = await client.sendCode({ phone: callbacks.phone, abortSignal: callbacks.abortSignal });
  // `sendCode` answers with the user directly when the session turned out to
  // be authorized server-side in the meantime (`auth.sentCodeSuccess`).
  if (sent instanceof User) return toMeDto(sent);
  callbacks.onCodeSent(sent.type);
  for (;;) {
    const code = await callbacks.waitForCode();
    try {
      const user = await client.signIn({
        phone: callbacks.phone,
        phoneCodeHash: sent.phoneCodeHash,
        phoneCode: code,
        abortSignal: callbacks.abortSignal,
      });
      return toMeDto(user);
    } catch (error) {
      const text = rpcErrorText(error);
      if (text === 'PHONE_CODE_INVALID') {
        callbacks.onInvalidCode();
        continue;
      }
      if (text === 'SESSION_PASSWORD_NEEDED') {
        return await signInWithPassword(client, callbacks);
      }
      throw error;
    }
  }
}

/**
The 2FA leg of the phone path: ask until the password checks out, looping
only on a mistyped one.
*/
async function signInWithPassword(client: TelegramClient, callbacks: PhoneLoginCallbacks): Promise<MeDto> {
  for (;;) {
    const password = await callbacks.waitForPassword();
    try {
      return toMeDto(await client.checkPassword({ password, abortSignal: callbacks.abortSignal }));
    } catch (error) {
      // A mistyped password is the one refusal worth another prompt.
      if (rpcErrorText(error) !== 'PASSWORD_HASH_INVALID') throw error;
      callbacks.onInvalidPassword();
    }
  }
}
