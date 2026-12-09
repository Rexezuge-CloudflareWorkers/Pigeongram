import type { Dialog, Message, MessageMedia, Peer, Poll, ReactionCount, User } from '@mtcute/core';
import { encodeBase64 } from './base64';
import { documentDimensions } from './dto-document';
import { toNonFileMediaDto } from './dto-media';
import { toMessageEntityDto } from './dto-entity';
import { richPreviewText, toRichMessage } from './dto-rich';
import { widgetFromRawMedia } from './dto-widget';
import { toServiceActionDto } from './dto-service';
import { serviceFallbackText } from './service-fallback';
import { toMessageMarkupDto, toMessageReplyKeyboardDto } from './markup';
import { photoVersion, toChatDto } from './dto-chat';
import { draftFromRaw } from './draft';
import { timedMuteUntil } from './mute';
import { toMessageWebPageDto } from './web-page';
import { videoQualities } from './dto-video';
import type {
  DialogDto,
  DialogMessageDto,
  MeDto,
  MessageCommentsDto,
  MessageDto,
  MessageForwardDto,
  MessageMediaDto,
  MessagePollDto,
  MessageReactionDto,
  MessageReplyDto,
} from '../types';

export { chatKind, photoVersion, toChatDto } from './dto-chat';

/**
Converts mtcute's high-level objects into the bridge's JSON DTOs.
*/

export function toMeDto(user: User): MeDto {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName ?? null,
    username: user.username ?? null,
    phone: user.raw.phone ?? null,
    photo: photoVersion(user),
  };
}

/**
Maps mtcute's reaction aggregates onto the wire shape. Custom emoji carry
their document id as a decimal string (a `Long` has no JSON representation).
*/
export function toMessageReactionDtos(reactions: readonly ReactionCount[]): MessageReactionDto[] {
  return reactions.map((reaction) => {
    const emoji = reaction.emoji;
    return {
      emoji: typeof emoji === 'string' ? emoji : null,
      customEmojiId: typeof emoji === 'string' ? null : emoji.toString(),
      count: reaction.count,
      chosen: reaction.order !== null,
    };
  });
}

/**
Maps mtcute's reply header onto the wire shape.

A same-chat header carries only the replied-to message id, so the SPA
resolves sender and snippet from the thread it already has (and the engine
fills them in for originals outside the page it read); cross-chat headers
carry sender/date/media instead.
*/
function toMessageReplyDto(message: Message): MessageReplyDto | null {
  const reply = message.replyToMessage;
  if (!reply) return null;
  const sender = reply.sender;
  // The getter is typed non-null but returns null whenever the header has no
  // media (which is the common case for same-chat replies).
  const media = reply.media;
  return {
    origin: reply.origin,
    messageId: reply.id,
    chatId: reply.chat?.id ?? null,
    senderName: sender?.displayName ?? null,
    // Only a resolved original can tell; the header itself never says.
    outgoing: false,
    date: reply.date?.getTime() ?? null,
    text: reply.quoteText,
    entities: reply.quoteEntities.map(toMessageEntityDto),
    mediaKind: media ? (toMessageMediaDto(media, { dateMs: reply.date?.getTime() ?? null })?.kind ?? null) : null,
    // The getter is typed `boolean` but passes the raw optional flag through.
    quote: reply.isQuote ?? false,
  };
}

/**
Maps the `replies` header of a channel post onto the wire shape: the flag and
count the UI renders, plus the linked discussion group the thread lives in.
*/
function toMessageCommentsDto(message: Message): MessageCommentsDto | null {
  const replies = message.replies;
  if (!replies) return null;
  return {
    hasComments: replies.hasComments,
    count: replies.count,
    discussionChatId: replies.discussion,
  };
}

/**
Maps mtcute's forward header onto the wire shape.

The origin may be a user, the channel whose post was forwarded, or a hidden
sender whose name rides in `fromName` instead of an id; saved-messages
forwards additionally name the original chat and message.
*/
function toMessageForwardDto(message: Message): MessageForwardDto | null {
  const forward = message.forward;
  if (!forward) return null;
  // `sender` is typed `PeerSender`, but the getter throws when a header
  // carries neither `fromId` nor `fromName`; the date alone is still worth
  // showing, so a malformed header keeps the forward without a name.
  let sender: { id?: number; displayName?: string; username?: string | null } | null = null;
  try {
    sender = forward.sender;
  } catch {
    // Fall through with a null sender.
  }
  return {
    senderId: typeof sender?.id === 'number' ? sender.id : null,
    senderName: sender?.displayName ?? null,
    senderUsername: sender?.username ?? null,
    date: forward.date.getTime(),
    fromChatId: forward.fromChat()?.id ?? null,
    // mtcute's getter only reads `savedFromMsgId`; a direct channel forward
    // carries the original id in `channelPost` instead.
    fromMessageId: forward.raw.channelPost ?? forward.fromMessageId,
    signature: forward.signature,
  };
}

export function toMessageDto(message: Message): MessageDto {
  // `sender` is typed as `Peer`, but service messages from anonymous admins
  // carry a sender without an id; guard at runtime instead of trusting the
  // nominal type. `photoVersion` catches the other unusable senders (min
  // users, missing access hashes) and degrades to the initials fallback.
  const sender = message.sender as Peer | null;
  const senderName = sender?.displayName ?? null;
  const media = message.media;
  const serviceAction = message.isService ? toServiceActionDto(message, senderName) : null;
  return {
    id: message.id,
    chatId: message.chat.id,
    groupedId: message.groupedId?.toString() ?? null,
    senderId: sender === null ? 0 : sender.id,
    senderName,
    senderPhoto: sender === null ? null : photoVersion(sender),
    outgoing: message.isOutgoing,
    date: message.date.getTime(),
    pinned: message.isPinned ?? false,
    // Telegram bumps `edit_date` when reactions change but sets `edit_hide` so
    // the message must still show as unedited. mtcute exposes that as
    // `hideEditMark`; the SPA renders its marker from `editDate` alone.
    editDate: message.hideEditMark ? null : (message.editDate?.getTime() ?? null),
    text: message.isService && serviceAction !== null ? serviceFallbackText(serviceAction, message, senderName) : message.text,
    serviceAction,
    entities: message.entities.map(toMessageEntityDto),
    rich: toRichMessage(message),
    reactions: toMessageReactionDtos(message.reactions?.reactions ?? []),
    service: message.isService,
    media:
      toMessageMediaDto(media, { qualities: true, dateMs: message.date.getTime() }) ??
      unsupportedMediaDto(message) ??
      widgetFromRawMedia(message),
    webPage: toMessageWebPageDto(media),
    poll: media?.type === 'poll' ? toPollDto(media) : null,
    markup: toMessageMarkupDto(message),
    replyKeyboard: toMessageReplyKeyboardDto(message),
    reply: toMessageReplyDto(message),
    forward: toMessageForwardDto(message),
    views: message.views,
    comments: toMessageCommentsDto(message),
  };
}

function toMessageMediaDto(media: MessageMedia, options: { qualities?: boolean; dateMs?: number | null } = {}): MessageMediaDto | null {
  if (!media) return null;
  switch (media.type) {
    case 'photo': {
      return {
        kind: 'photo',
        fileName: null,
        mime: null,
        size: media.fileSize ?? null,
        width: media.width,
        height: media.height,
        duration: null,
      };
    }
    case 'video': {
      const dto: MessageMediaDto = {
        kind: media.isAnimation ? 'animation' : 'video',
        fileName: media.fileName,
        mime: media.mimeType,
        size: media.raw.size,
        width: media.width,
        height: media.height,
        duration: media.duration,
      };
      if (options.qualities && !media.isAnimation) {
        const qualities = videoQualities(media);
        if (qualities.length >= 2) dto.qualities = qualities;
      }
      return dto;
    }
    case 'audio':
    case 'voice': {
      return {
        kind: media.type,
        fileName: media.fileName,
        mime: media.mimeType,
        size: media.raw.size,
        width: null,
        height: null,
        duration: media.duration,
      };
    }
    case 'sticker': {
      // Dimensions reserve the bubble (mtcute defaults to 512×512); the emoji previews it.
      return {
        kind: 'sticker',
        fileName: media.fileName,
        mime: media.mimeType,
        size: media.raw.size,
        width: media.width,
        height: media.height,
        duration: null,
        ...(media.emoji && { emoji: media.emoji }),
      };
    }
    case 'document': {
      return {
        kind: 'document',
        fileName: media.fileName,
        mime: media.mimeType,
        size: media.raw.size,
        ...documentDimensions(media),
        duration: null,
      };
    }
    case 'widget': {
      // The HTML is a zlib stream inside the message, not a file the engine
      // could serve: ship the compressed bytes and let the browser inflate
      // them. A 32 KB document per message in JSON is not acceptable.
      return {
        kind: 'widget',
        fileName: null,
        mime: null,
        size: null,
        width: media.width,
        height: media.height,
        duration: null,
        widget: {
          payload: encodeBase64(media.payload),
          width: media.width,
          height: media.height,
          // The TL getters pass the optional flags through; a widget sent
          // without them must still cross as plain false, not undefined.
          isCopy: media.isCopy ?? false,
          canQuery: media.canQuery ?? false,
          canQueryInBackground: media.canQueryInBackground ?? false,
          widgetId: media.id?.toString() ?? null,
          publicData: media.publicData ?? null,
          chatData: media.chatData ?? null,
          publicDataHash: media.publicDataHash?.toString() ?? null,
        },
      };
    }
    default: {
      // Geo points, contacts, dice, games and the other non-file media ride
      // their own payload DTOs (`dto-media.ts`); polls ride beside `media`
      // through `toPollDto`, and link previews through `toMessageWebPageDto`.
      return toNonFileMediaDto(media, options.dateMs ?? null);
    }
  }
}

/**
The media DTO for a payload this client's MTProto layer cannot read.

Telegram answers a message whose media type is newer than the layer the
client advertised with `messageMediaUnsupported` **and blanks the caption**,
so mtcute's high-level `media` is `null` and the message would reach the SPA
with nothing to render. The engine keeps it addressable instead: the DTO
names the kind `unsupported`, and the UI shows a labelled card with a link
to the post in Telegram rather than an empty bubble.

Since layer 233 a widget is its own media kind (mapped above), so this marker is
now a fallback for payloads newer than the client advertises.
*/
function unsupportedMediaDto(message: Message): MessageMediaDto | null {
  const raw = message.raw;
  if (raw._ !== 'message' || raw.media?._ !== 'messageMediaUnsupported') return null;
  return { kind: 'unsupported', fileName: null, mime: null, size: null, width: null, height: null, duration: null };
}

/**
Maps mtcute's poll media onto the wire shape.

`voters`/`correct` are only carried when Telegram sent results with the poll:
a quiz before this account answers, or a poll that hides its results until the
close, arrives without them, and mtcute's getters would quietly answer zero
and false for that case.
*/
export function toPollDto(poll: Poll): MessagePollDto {
  const results = poll.results;
  return {
    id: poll.id.toString(),
    question: poll.question,
    answers: poll.answers.map((answer) => ({
      text: answer.text,
      voters: results ? answer.voters : null,
      chosen: answer.chosen,
      // The TL flag only means anything for quizzes; a plain poll would
      // otherwise report every answer as not-correct.
      correct: results && poll.isQuiz ? answer.correct : null,
    })),
    totalVoters: results?.totalVoters ?? null,
    // The raw TL flags are optional and come through as `undefined`; the
    // getters' boolean signatures hide that, and the DTO wants a real boolean.
    closed: poll.raw.closed === true,
    quiz: poll.raw.quiz === true,
    multiple: poll.raw.multipleChoice === true,
    revotingDisabled: poll.raw.revotingDisabled === true,
    hideResultsUntilClose: poll.raw.hideResultsUntilClose === true,
    solution: poll.solution,
  };
}

/**
Maps a dialog onto the chat list's shape.

`unread` is Telegram's own count unless the caller corrects it: the badge
counts an album once, and the album ledger knows the surplus to subtract.
*/
export function toDialogDto(dialog: Dialog, unread: number = dialog.unreadCount): DialogDto {
  return {
    chat: toChatDto(dialog.peer),
    lastMessage: dialog.lastMessage ? toDialogMessageDto(dialog.lastMessage) : null,
    unread,
    // The raw fields are optional even though mtcute's getters are typed as
    // numbers; a dialog that never carried them has read nothing.
    readInboxMaxId: dialog.lastReadIngoing ?? 0,
    readOutboxMaxId: dialog.lastReadOutgoing ?? 0,
    pinned: dialog.isPinned,
    muted: dialog.isMuted === true,
    // The timed expiry behind the boolean, from the raw notify settings the
    // `isMuted` getter reads: the forever sentinel and a time already past
    // both normalise to null (permanent, or no longer muted).
    muteUntil: timedMuteUntil(dialog.raw?.notifySettings?.muteUntil),
    // The dialog read already carries the peer's draft; no second Telegram
    // call is spent on it.
    draft: dialog.draftMessage ? draftFromRaw(dialog.peer.id, dialog.draftMessage.raw) : null,
    // The archive is the peer folder with the id 1; every other chat is in
    // folder 0, so the flag says which list the chat belongs to.
    archived: dialog.isArchived,
    // The dialog's own history TTL, as the raw dialog carried it: null when
    // the flag was absent (never set explicitly, or a read that did not
    // carry it), which the SPA reads as "unknown" rather than "off".
    autoDeletePeriodSeconds: dialog.ttlPeriod ?? null,
  };
}

/**
The chat list's view of a dialog's last message: the preview, the
timestamp and the media or poll label, and nothing else.
*/
export function toDialogMessageDto(message: Message): DialogMessageDto {
  const media = message.media;
  const senderName = (message.sender as Peer | null)?.displayName ?? null;
  const serviceAction = message.isService ? toServiceActionDto(message, senderName) : null;
  return {
    id: message.id,
    date: message.date.getTime(),
    // A rich message has no `text`; flatten its blocks so the sidebar previews
    // the post instead of showing an empty row. A service message previews
    // its fallback label, with the DTO beside it for the localised rendering.
    text:
      serviceAction === null
        ? message.text.length > 0
          ? message.text
          : richPreviewText(message)
        : serviceFallbackText(serviceAction, message, senderName),
    serviceAction,
    // The `media` getter is typed non-null but answers `null` for a text-only
    // message and for a payload it could not read.
    media: toMessageMediaDto(media, { dateMs: message.date.getTime() }) ?? unsupportedMediaDto(message) ?? widgetFromRawMedia(message),
    poll: media?.type === 'poll' ? toPollDto(media) : null,
    outgoing: message.isOutgoing,
    service: message.isService,
    // The album this message belongs to, so the SPA can tell that a message
    // continues the album the chat list already counted once.
    groupedId: message.groupedId?.toString() ?? null,
  };
}
