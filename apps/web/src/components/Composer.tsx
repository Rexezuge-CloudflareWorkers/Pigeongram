import { useTranslation } from 'react-i18next';
import { useRef, useState } from 'react';
import { readClipboard } from '../clipboard';
import type { ActiveReplyKeyboard } from '../reply-keyboard';
import type { BotCommandDto, MessageDto, MessageReplyKeyboardButtonDto, PollDraft, StickerDto } from '../types';
import type { UploadRequest } from '../upload';
import { useComposerCommands } from '../useComposerCommands';
import { useDraftSync } from '../useDraftSync';
import { useEditDraft } from '../useEditDraft';
import { useComposerPicker } from '../useComposerPicker';
import { useComposerPoll } from '../useComposerPoll';
import { useComposerVoice } from '../useComposerVoice';
import { ComposerActions } from './ComposerActions';
import { Icon } from './Icon';
import { InlineError } from './InlineError';
import { Presence } from './Presence';
import { ComposerEdit, ComposerReply } from './ReplyQuote';
import { ReplyKeyboard } from './ReplyKeyboard';
import { SendButton } from './SendButton';
import { StickerPicker } from './StickerPicker';
import { UploadDialog } from './UploadDialog';
import { VoiceRecordingStrip } from './VoiceRecordingStrip';

/**
The message box shared by the thread and the comments view: draft, attach,
voice messages, reply banner and bot command menu. Sends are optimistic:
submitting clears the box and refocuses it immediately, while the outbox owns
the bridge round trip, progress and retries. The caller still owns the reply
target and clears it as soon as the send is enqueued.
*/

interface ComposerProps {
  placeholder: string;
  /**
  The message being edited, or null when the composer is composing a new
  message. Telegram edits one message at a time, so the target is a single DTO;
  while it is set the composer pre-fills its text and submits the edit instead
  of a send.
  */
  editTarget?: MessageDto | null;
  /**
  The message being replied to, or null when the composer is not replying.
  */
  replyTarget: MessageDto | null;
  /**
  The slash-command menu for the open chat; empty hides it.
  */
  botCommands?: readonly BotCommandDto[];
  replyKeyboard?: ActiveReplyKeyboard | null;
  onCancelReply: () => void;
  /**
  Saves the edited message's text. The draft is kept until this resolves, so a
  refused edit loses nothing; the caller clears the target, and the composer
  clears its draft with it.
  */
  onSaveEdit?: (text: string) => Promise<void>;
  onCancelEdit?: () => void;
  onSend: (text: string, replyTo?: number) => Promise<void>;
  onSchedule?: (text: string, scheduleDate: number, replyTo?: number) => Promise<void>;
  onAttach: (request: UploadRequest) => Promise<void>;
  /**
  Sends a sticker from the picker. The composer supplies the open reply
  target; the picker supplies the pack identity for the engine's fallback.
  Absent means this composer offers no sticker tab (the comments screen posts
  into a discussion group through a narrower path).
  */
  onSendSticker?: (sticker: StickerDto, set: { id: string; accessHash: string } | null, replyTo?: number) => Promise<void>;
  /**
  Creates a poll from the attach menu's dialog, with the open reply target.
  Absent means this composer offers no poll creation (a private chat, where
  a user account cannot poll, or a preview).
  */
  onCreatePoll?: (draft: PollDraft, replyTo?: number) => Promise<void>;
  onPressReplyKeyboard?: (button: MessageReplyKeyboardButtonDto, replyTo?: number) => void;
  /**
  The draft Telegram holds for this composer, restored into the box on
  mount. The composer is remounted per chat (and per post, in comments),
  so the seed cannot leak into the next thread.
  */
  initialText?: string;
  /**
  Keeps the server draft in step with the box: debounced while typing,
  flushed on unmount, deleted when the box empties. Absent means this
  composer holds no server draft (a preview, an edit).
  */
  onDraftSync?: (text: string, replyToId?: number) => void;
}

export function Composer({
  placeholder,
  editTarget = null,
  replyTarget,
  botCommands,
  replyKeyboard,
  onCancelReply,
  onSaveEdit,
  onCancelEdit,
  onSend,
  onSchedule,
  onAttach,
  onSendSticker,
  onCreatePoll,
  onPressReplyKeyboard,
  initialText = '',
  onDraftSync,
}: ComposerProps) {
  const { t } = useTranslation();
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(() => initialText);
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null);
  const { openPoll, pollDialog } = useComposerPoll({
    ...(onCreatePoll !== undefined && { onCreatePoll }),
    ...(replyTarget !== null && { replyTargetId: replyTarget.id }),
    onCancelReply,
    returnFocus: () => textareaRef.current?.focus(),
  });
  const [replyKeyboardCollapsed, setReplyKeyboardCollapsed] = useState(true);
  const sendText = (text: string, at?: number): void => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const replyTo = replyTarget?.id;
    setMenuOpen(false);
    setDraft('');
    textareaRef.current?.focus();
    // The outbox owns failures: its pending bubble keeps the text, so restoring
    // the draft here would duplicate it. A scheduled send's failure is a toast.
    void Promise.resolve(at === undefined ? onSend(trimmed, replyTo) : onSchedule?.(trimmed, at, replyTo)).catch(() => {});
  };

  const picker = useComposerPicker({
    textareaRef,
    draft,
    setDraft,
    ...(replyTarget !== null && { replyTargetId: replyTarget.id }),
    ...(onSendSticker !== undefined && { onSendSticker }),
    beforeSend: () => setMenuOpen(false),
  });

  const commands = useComposerCommands({
    commands: botCommands ?? [],
    draft,
    setDraft,
    editTarget,
    formRef,
    textareaRef,
    onSend: sendText,
  });
  const { setMenuOpen } = commands;

  useEditDraft(editTarget, setDraft, setMenuOpen, textareaRef);

  // The server draft follows the box while composing; an edit owns the box
  // instead, so syncing pauses for it (see useDraftSync).
  useDraftSync({
    enabled: onDraftSync !== undefined && editTarget === null,
    text: draft,
    replyToId: replyTarget?.id,
    initialText,
    onSync: onDraftSync ?? (() => {}),
  });

  const emptyDraft = draft.trim().length === 0;
  // With nothing typed and nothing being edited, the send button is the
  // microphone the official clients show: pressing it starts a voice message.
  const canRecord = editTarget === null && emptyDraft;

  const submit = (): void => {
    if (editTarget !== null) {
      const trimmed = draft.trim();
      if (!trimmed) return;
      setMenuOpen(false);
      // The draft stays until the caller clears the target: a refused edit
      // must not cost the reader their text.
      void Promise.resolve(onSaveEdit?.(trimmed)).catch(() => {});
      return;
    }
    sendText(draft);
  };

  /**
  Queues one upload — an attachment or a voice note — with the box's text as
  its caption, Telegram-style; the pending row keeps the caption if the
  upload fails. Clearing the box and refocusing is the shared tail.
  */
  const queueUpload = (request: UploadRequest): void => {
    setMenuOpen(false);
    setDraft('');
    textareaRef.current?.focus();
    void Promise.resolve(onAttach(request)).catch(() => {});
  };

  const attach = (files: File[], grouped: boolean, sendAsFile: boolean): void => {
    if (files.length === 0) return;
    setPendingFiles(null);
    queueUpload({ files, caption: draft.trim(), replyTo: replyTarget?.id, grouped, sendAsFile });
  };

  const { voice, recordingError, setRecordingError } = useComposerVoice({
    draft,
    ...(replyTarget !== null && { replyTargetId: replyTarget.id }),
    queueUpload,
  });

  return (
    <>
      {replyKeyboard && !replyKeyboardCollapsed && onPressReplyKeyboard ? (
        <ReplyKeyboard
          keyboard={replyKeyboard}
          onPress={(button) => onPressReplyKeyboard(button, replyTarget?.id)}
          {...(onCreatePoll !== undefined && editTarget === null && { onRequestPoll: openPoll })}
        />
      ) : null}
      <form
        ref={formRef}
        className="composer"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onPaste={(event) => {
          // A paste is an upload the user never made explicit with the file
          // picker: the browser hands over whatever the source app put on the
          // clipboard. Only a clipboard without text is taken over — a cell
          // copied from a spreadsheet arrives as text *and* an image of the
          // cell, and there the text is what was meant to be pasted.
          const { files, text } = readClipboard(event.clipboardData);
          if (files.length === 0 || text.trim().length > 0) return;
          event.preventDefault();
          setPendingFiles(files);
        }}
      >
        {editTarget === null ? (
          replyTarget ? (
            <ComposerReply key={replyTarget.id} message={replyTarget} onCancel={onCancelReply} />
          ) : null
        ) : (
          <ComposerEdit key={editTarget.id} message={editTarget} onCancel={() => onCancelEdit?.()} />
        )}
        <input
          ref={fileRef}
          type="file"
          multiple
          className="attach-input"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length > 0) setPendingFiles(files);
          }}
        />
        {recordingError === null ? null : (
          <InlineError message={recordingError} onDismiss={() => setRecordingError(null)} className="composer-error rounded-lg" />
        )}
        {voice.state === 'idle' ? (
          <>
            <ComposerActions
              commands={commands}
              showCommands={(botCommands?.length ?? 0) > 0 && editTarget === null}
              showSticker={onSendSticker !== undefined}
              showAttach={editTarget === null}
              pickerOpen={picker.open}
              onTogglePicker={picker.toggle}
              onAttach={() => fileRef.current?.click()}
              {...(onCreatePoll !== undefined && { onCreatePoll: openPoll })}
            />
            <textarea
              ref={textareaRef}
              value={draft}
              rows={1}
              placeholder={editTarget === null ? placeholder : t('composer.editPlaceholder', 'Edit Message')}
              aria-autocomplete="list"
              aria-expanded={commands.showMenu}
              aria-controls={commands.showMenu ? commands.listId : undefined}
              aria-activedescendant={commands.showMenu ? `${commands.listId}-${commands.active}` : undefined}
              onChange={(event) => commands.changeDraft(event.target.value)}
              onKeyDown={(event) => {
                if (commands.showMenu) {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    commands.moveActive(1);
                    return;
                  }
                  if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    commands.moveActive(-1);
                    return;
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setMenuOpen(false);
                    return;
                  }
                  if (event.key === 'Tab') {
                    const command = commands.matches[commands.active];
                    if (command) {
                      event.preventDefault();
                      commands.complete(command);
                    }
                    return;
                  }
                  if (event.key === 'Enter' && !event.shiftKey) {
                    // Selection is the action: the highlighted command is sent,
                    // and an exactly typed command wins over the highlight.
                    const command =
                      commands.matches.find((candidate) => draft === `/${candidate.command}`) ?? commands.matches[commands.active];
                    if (command) {
                      event.preventDefault();
                      commands.pick(command);
                      return;
                    }
                  }
                }
                if (event.key === 'Escape' && editTarget !== null) {
                  event.preventDefault();
                  onCancelEdit?.();
                  return;
                }
                if (event.key === 'Escape' && replyTarget) {
                  event.preventDefault();
                  onCancelReply();
                  return;
                }
                if (event.key !== 'Enter' || event.shiftKey) {
                  return;
                }

                event.preventDefault();
                submit();
              }}
            />
            {replyKeyboard ? (
              <button
                type="button"
                className="slash"
                data-icon-only
                aria-label={
                  replyKeyboardCollapsed
                    ? t('composer.botKeyboardShow', 'Show Bot Keyboard')
                    : t('composer.botKeyboardHide', 'Hide Bot Keyboard')
                }
                title={
                  replyKeyboardCollapsed
                    ? t('composer.botKeyboardShow', 'Show Bot Keyboard')
                    : t('composer.botKeyboardHide', 'Hide Bot Keyboard')
                }
                aria-expanded={!replyKeyboardCollapsed}
                onClick={() => setReplyKeyboardCollapsed((collapsed) => !collapsed)}
              >
                <Icon name={replyKeyboardCollapsed ? 'keyboard-arrow-up' : 'expand-more'} size={18} />
              </button>
            ) : null}
            <SendButton
              canRecord={canRecord}
              editing={editTarget !== null}
              disabled={editTarget !== null && emptyDraft}
              scheduleEnabled={editTarget === null && onSchedule !== undefined && !emptyDraft}
              onStartRecording={() => {
                setRecordingError(null);
                voice.start();
              }}
              onScheduleDate={(at) => sendText(draft, at)}
            />
          </>
        ) : (
          <VoiceRecordingStrip state={voice.state} seconds={voice.seconds} onCancel={voice.cancel} onStop={voice.stop} />
        )}
        <Presence visible={picker.open}>
          {picker.open && onSendSticker !== undefined ? (
            <StickerPicker
              stickersEnabled={editTarget === null}
              onClose={picker.close}
              onPickEmoji={picker.insertEmoji}
              onSendSticker={picker.sendSticker}
            />
          ) : null}
        </Presence>
      </form>
      <Presence visible={pendingFiles !== null}>
        {pendingFiles ? <UploadDialog initialFiles={pendingFiles} onCancel={() => setPendingFiles(null)} onSend={attach} /> : null}
      </Presence>
      {pollDialog}
    </>
  );
}
