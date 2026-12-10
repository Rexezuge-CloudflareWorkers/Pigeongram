import { useState } from 'react';
import type { RecordedVoice } from './recorder';
import type { UploadRequest } from './upload';
import { useVoiceRecorder } from './useVoiceRecorder';

/**
The composer's microphone wiring, split out of `Composer.tsx` so that file
stays under the god-file cap: the recorder state, its inline error, and
the finished recording's queueing. A voice note rides the file path
exactly as an attachment does — the caption is the draft, the reply
target is the open reply, and the outbox owns progress and retries — with
the kind forced to `voice` and the measured duration along for the
bubble.
*/

interface UseComposerVoiceOptions {
  draft: string;
  replyTargetId?: number;
  queueUpload: (request: UploadRequest) => void;
}

export function useComposerVoice({ draft, replyTargetId, queueUpload }: UseComposerVoiceOptions) {
  const [recordingError, setRecordingError] = useState<string | null>(null);

  function sendVoice(recorded: RecordedVoice): void {
    setRecordingError(null);
    queueUpload({
      files: [recorded.file],
      caption: draft.trim(),
      ...(replyTargetId !== undefined && { replyTo: replyTargetId }),
      grouped: false,
      sendAsFile: false,
      kind: 'voice',
      duration: recorded.duration,
    });
  }

  const voice = useVoiceRecorder({ onRecorded: sendVoice, onError: setRecordingError });
  return { voice, recordingError, setRecordingError };
}
