import type { Poll } from '@mtcute/core';
import type { MessagePollDto } from '../types';

/**
Maps mtcute's poll media onto the wire shape.

`voters`/`correct` are only carried when Telegram sent results with the poll:
a quiz before this account answers, or a poll that hides its results until the
close, arrives without them, and mtcute's getters would quietly answer zero
and false for that case.

Split out of `dto.ts` to keep that module under the god-file cap; `dto.ts`
re-exports it, so callers keep importing from there.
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
