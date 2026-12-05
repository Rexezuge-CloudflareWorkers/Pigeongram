import type { ChatDto, MessageDto } from './types';

/**
Who a message is shown as coming from, in the thread's own vocabulary.

The pinned banner and the pinned list name a sender in a one-line preview; an
outgoing message is the reader, and an incoming one falls back to the chat's
title when Telegram names no sender (a channel post, a service message).
*/
export function senderOf(message: MessageDto, chat: ChatDto, you: string): string {
  if (message.outgoing) return you;
  return message.senderName ?? chat.title;
}
