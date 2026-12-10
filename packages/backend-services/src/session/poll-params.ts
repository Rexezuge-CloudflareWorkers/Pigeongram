import { EngineError } from './errors';
import { optionalBoolean, optionalInt, optionalText } from './params';

/**
Validation for the poll-creation bridge method: the question, its answers
and the quiz half, bounded by Telegram's own lengths. Split out of
params.ts to keep that module under the god-file cap, with the same shape
as profile-params.ts — the poll dialog is a form the reader fills in by
hand, and a malformed form must fail here rather than at Telegram.
*/

/**
Telegram's bounds for a user account's poll: the question is 1–255
characters and each answer 1–100, with 2–10 answers (bots get a longer
question; this bridge only ever sends as the user).
*/
const POLL_QUESTION_MAX = 255;
const POLL_ANSWER_MAX = 100;
const POLL_ANSWERS_MIN = 2;
const POLL_ANSWERS_MAX = 10;
const QUIZ_SOLUTION_MAX = 200;

/**
One poll, validated: what the send asks Telegram for, in the client's own
words. `correctIndex` is present only for a quiz.
*/
export interface SendPollSpec {
  question: string;
  answers: string[];
  multiple: boolean;
  quiz: boolean;
  correctIndex?: number;
  solution?: string;
}

function requirePollText(value: unknown, max: number, name: string): string {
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
The poll's answers: 2–10 trimmed texts, none blank, none repeated — a
repeated answer would render as two identical choices the reader cannot
tell apart, and Telegram refuses it anyway.
*/
function requirePollAnswers(value: unknown): string[] {
  if (!Array.isArray(value)) {
    throw new EngineError('answers must be an array of answer texts', 400);
  }
  if (value.length < POLL_ANSWERS_MIN || value.length > POLL_ANSWERS_MAX) {
    throw new EngineError(`answers must hold between ${POLL_ANSWERS_MIN} and ${POLL_ANSWERS_MAX} entries`, 400);
  }
  const answers = value.map((entry, index) => requirePollText(entry, POLL_ANSWER_MAX, `answers[${index}]`));
  if (new Set(answers).size !== answers.length) {
    throw new EngineError('answers must not repeat an answer text', 400);
  }
  return answers;
}

/**
The whole `sendPoll` form: question and answers always, the multiple flag
for a plain poll, and for a quiz exactly one correct answer plus an
optional explanation. A correct index on a plain poll, or a missing one on
a quiz, is a contradiction the bridge refuses rather than guesses at.
*/
export function parseSendPollSpec(params: Record<string, unknown>): SendPollSpec {
  const question = requirePollText(params.question, POLL_QUESTION_MAX, 'question');
  const answers = requirePollAnswers(params.answers);
  const quiz = optionalBoolean(params.quiz, 'quiz') ?? false;
  const correctIndex = optionalInt(params.correctIndex);
  if (quiz) {
    if (correctIndex === undefined) {
      throw new EngineError('correctIndex is required for a quiz', 400);
    }
    if (correctIndex >= answers.length) {
      throw new EngineError('correctIndex must name one of the answers', 400);
    }
  } else if (correctIndex !== undefined) {
    throw new EngineError('correctIndex is only for a quiz', 400);
  }
  const solution = quiz ? optionalText(params.solution, QUIZ_SOLUTION_MAX, 'solution') : undefined;
  if (!quiz && params.solution !== undefined && params.solution !== null) {
    throw new EngineError('solution is only for a quiz', 400);
  }
  return {
    question,
    answers,
    // A quiz always takes exactly one vote; the flag would contradict it.
    multiple: quiz ? false : (optionalBoolean(params.multiple, 'multiple') ?? false),
    quiz,
    ...(correctIndex !== undefined && { correctIndex }),
    ...(solution !== undefined && { solution }),
  };
}
