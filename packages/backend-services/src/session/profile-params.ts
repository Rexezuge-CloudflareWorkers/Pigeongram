import { CHAT_DESCRIPTION_MAX_LENGTH, CHAT_TITLE_MAX_LENGTH, PROFILE_BIO_MAX_LENGTH, PROFILE_NAME_MAX_LENGTH } from '@pigeongram/shared';
import { EngineError } from './errors';

/**
Validation for the profile-editing bridge methods: the account's name, bio
and username, and a chat's title and description. Split out of params.ts
to keep that module under the god-file cap; the rules are the same shape —
trim, bound by Telegram's own lengths, present-only fields — because every
one of these edits is a form the reader fills in by hand.
*/

/**
Telegram's username grammar: 5–32 characters, letters, digits and
underscores, starting with a letter. The bridge refuses anything outside it
before the call, so a malformed handle fails as a validation answer here
rather than as Telegram's own refusal after a round trip.
*/
const USERNAME_PATTERN = /^[A-Z]\w{4,31}$/i;

/**
The username a profile edit sets: `null` (or an empty string, which the
settings form sends for a cleared field) removes it. Anything else must
already be a valid handle — the bridge does not repair one by guessing.
*/
export function requireUsername(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !USERNAME_PATTERN.test(value)) {
    throw new EngineError('username must be 5 to 32 characters: letters, digits and underscores, starting with a letter', 400);
  }
  return value;
}

/**
A name or title that has to stay: trimmed, non-empty, and within Telegram's
own length bound for the field. The trimmed value is what is sent, so the
bridge and Telegram agree on the text that was stored.
*/
export function requireProfileText(value: unknown, max: number, name: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EngineError(`${name} must be a non-empty string`, 400);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new EngineError(`${name} must be at most ${max} characters`, 400);
  }
  return trimmed;
}

/**
Like {@link requireProfileText}, but an empty string is meaningful — it
clears the field (a last name, a bio, a description) — and absence stays
absence so the caller can tell "not part of this edit" from "clear it".
*/
export function optionalProfileText(value: unknown, max: number, name: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new EngineError(`${name} must be a string`, 400);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) {
    throw new EngineError(`${name} must be at most ${max} characters`, 400);
  }
  return trimmed;
}

/**
The fields of the account's own name-and-bio edit, each validated against
Telegram's bound and present only when the caller sent it.
*/
export function parseMyProfileFields(params: Record<string, unknown>): { firstName?: string; lastName?: string; about?: string } {
  const firstName = params.firstName === undefined ? undefined : requireProfileText(params.firstName, PROFILE_NAME_MAX_LENGTH, 'firstName');
  const lastName = optionalProfileText(params.lastName, PROFILE_NAME_MAX_LENGTH, 'lastName');
  const about = optionalProfileText(params.about, PROFILE_BIO_MAX_LENGTH, 'about');
  if (firstName === undefined && lastName === undefined && about === undefined) {
    throw new EngineError('at least one of firstName, lastName or about is required', 400);
  }
  return {
    ...(firstName !== undefined && { firstName }),
    ...(lastName !== undefined && { lastName }),
    ...(about !== undefined && { about }),
  };
}

/**
The fields of a chat profile edit: a title that must stay non-empty when
sent, and a description that an empty string clears.
*/
export function parseChatProfileFields(params: Record<string, unknown>): { title?: string; about?: string } {
  const title = params.title === undefined ? undefined : requireProfileText(params.title, CHAT_TITLE_MAX_LENGTH, 'title');
  const about = optionalProfileText(params.about, CHAT_DESCRIPTION_MAX_LENGTH, 'about');
  if (title === undefined && about === undefined) {
    throw new EngineError('at least one of title or about is required', 400);
  }
  return {
    ...(title !== undefined && { title }),
    ...(about !== undefined && { about }),
  };
}
