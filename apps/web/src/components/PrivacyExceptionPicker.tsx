import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { searchContacts } from '../api';
import { failureText } from '../failure';
import type { ChatDto, PeerId } from '../types';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { InlineError } from './InlineError';
import { Spinner } from './Spinner';
import { TextField } from './TextField';

/**
The exception picker's people search: the address book before the
reader types, Telegram's own search once they do — the new-message
picker's two reads, over the same `searchContacts` call. It is an
inline panel inside the privacy dialog, not a dialog of its own: the
draft it feeds lives in the dialog, and tapping a person appends them
to the list being edited and leaves the panel open for the next one.
Only people are offered — groups and channels are filtered out of
every answer, because a privacy exception names a user.

A search failure is an `InlineError` in the panel, never a toast: the
dialog stays on screen, and the reader's half-typed query is the thing
they need to retry. Every read takes a ticket, so a slower answer for
an older query cannot describe the query that replaced it.
*/

const DEBOUNCE_MS = 300;

interface PrivacyExceptionPickerProps {
  /**
  The ids already excepted in either direction. A person in either list
  renders marked and disabled: an exception belongs to one list only.
  */
  takenIds: ReadonlySet<PeerId>;
  onPick: (person: ChatDto) => void;
  onClose: () => void;
}

interface PeopleAnswer {
  people: ChatDto[];
  error: string | null;
}

interface SearchAnswer extends PeopleAnswer {
  /**
  The trimmed query the answer belongs to.
  */
  key: string;
}

function peopleOnly(people: readonly ChatDto[]): ChatDto[] {
  return people.filter((person) => person.kind === 'user' || person.kind === 'bot');
}

export function PrivacyExceptionPicker({ takenIds, onPick, onClose }: PrivacyExceptionPickerProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [contacts, setContacts] = useState<PeopleAnswer | null>(null);
  const [answer, setAnswer] = useState<SearchAnswer | null>(null);
  const [contactsRetry, setContactsRetry] = useState(0);
  const [searchRetry, setSearchRetry] = useState(0);
  const contactsSequence = useRef(0);
  const searchSequence = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  useEffect(() => {
    const ticket = ++contactsSequence.current;
    void searchContacts()
      .then((result) => {
        if (ticket !== contactsSequence.current) return;
        setContacts({ people: peopleOnly(result.people), error: null });
      })
      .catch((failure: unknown) => {
        if (ticket !== contactsSequence.current) return;
        setContacts({ people: [], error: failureText(failure) });
      });
  }, [contactsRetry]);

  const needle = query.trim();
  const searching = needle.length > 0;

  useEffect(() => {
    if (needle.length === 0) return;
    const searched = needle;
    const ticket = ++searchSequence.current;
    const timer = setTimeout(() => {
      void searchContacts({ query: searched, limit: 20 })
        .then((result) => {
          if (ticket !== searchSequence.current) return;
          setAnswer({ key: searched, people: peopleOnly(result.people), error: null });
        })
        .catch((failure: unknown) => {
          if (ticket !== searchSequence.current) return;
          setAnswer({ key: searched, people: [], error: failureText(failure) });
        });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [needle, searchRetry]);

  const current: SearchAnswer | null = searching && answer !== null && answer.key === needle ? answer : null;
  const loading = searching ? current === null : contacts === null;
  const error = searching ? (current?.error ?? null) : (contacts?.error ?? null);
  const people = searching ? (current?.people ?? []) : (contacts?.people ?? []);

  const retry = (): void => {
    if (searching) {
      setAnswer(null);
      setSearchRetry((count) => count + 1);
    } else {
      setContacts(null);
      setContactsRetry((count) => count + 1);
    }
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-2">
      <div className="flex items-center gap-1">
        <TextField
          ref={searchRef}
          type="search"
          value={query}
          placeholder={t('privacy.searchPeople', 'Search People')}
          aria-label={t('a11y.searchPeople', 'Search people')}
          className="min-w-0 flex-1"
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          type="button"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-panel-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          aria-label={t('a11y.closePeoplePicker', 'Close people picker')}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {loading ? <Spinner label={t('privacy.loadingPeople', 'Loading People…')} /> : null}
      {!loading && error !== null && (
        <InlineError
          message={t('privacy.searchFailed', 'People Could Not Be Loaded.')}
          onRetry={retry}
          retryLabel={t('members.retry', 'Retry')}
          className="rounded-lg"
        />
      )}
      {!loading && error === null && people.length === 0 && (
        <p className="px-2 py-3 text-sm text-muted">{t('privacy.noPeopleFound', 'No People Found.')}</p>
      )}
      {!loading && error === null && people.length > 0 && (
        <ul className="m-0 flex max-h-52 list-none flex-col overflow-y-auto p-0">
          {people.map((person) => {
            const taken = takenIds.has(person.id);
            return (
              <li key={person.id}>
                <button
                  type="button"
                  disabled={taken}
                  aria-label={taken ? t('a11y.alreadyAddedPerson', '{{name}} already added', { name: person.title }) : undefined}
                  className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    taken ? 'text-muted' : 'hover:bg-panel-2'
                  }`}
                  onClick={() => onPick(person)}
                >
                  <Avatar chatId={person.id} photo={person.photo} title={person.title} kind={person.kind} small />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{person.title}</span>
                    {person.username === null ? null : <span className="truncate text-xs text-muted">@{person.username}</span>}
                  </span>
                  {taken ? <Icon name="check" size={18} className="shrink-0 text-primary" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
