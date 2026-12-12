import type { ChatDto } from './types';

/**
The bridge shapes of Telegram's non-file message media.

These payloads are data, not downloadable files: a geo point, a shared
contact, a dice roll, a game card, an invoice, a to-do list, paid media or a
forwarded story. The engine maps mtcute's parsed media onto these shapes and
the SPA renders each as a read-only card — nothing here is sent back, paid
for, or played in this client, and `/user/file` never serves them (the
`widget` kind is the same arrangement, with its payload on
{@link WidgetMediaDto}).

Money and prices are decimal strings in their smallest unit (a `Long` has no
JSON form), matching the service-action amounts.
*/

/**
A point on the map. `radius` is the sender's accuracy radius in metres, or
null when Telegram sent none rather than a zero.
*/
export interface LocationMediaDto {
  latitude: number;
  longitude: number;
  radius: number | null;
}

/**
A live location: one point of it, as of the message's own edit state.
`expiresAt` is Unix milliseconds (the message date plus `period`), or null
when the mapping had no message date to count from.
*/
export interface LiveLocationMediaDto {
  latitude: number;
  longitude: number;
  radius: number | null;
  /**
  Heading in degrees (1-360), or null when the sender sent none.
  */
  heading: number | null;
  /**
  Validity period in seconds, as sent.
  */
  period: number;
  expiresAt: number | null;
}

/**
A named place: where it is, what it is called and its postal address.
*/
export interface VenueMediaDto {
  title: string;
  address: string;
  latitude: number;
  longitude: number;
}

/**
A shared phone contact card. `userId` is deliberately not carried: the card
renders read-only, so the contact's Telegram identity has no use here.
*/
export interface ContactMediaDto {
  phoneNumber: string;
  firstName: string;
  lastName: string;
}

/**
A dice roll (or dart, basketball, football, bowling, slots): the emoji that
was rolled and its interactive value. Slots decode their packed parts
client-side if ever needed; the stored `value` is Telegram's own.
*/
export interface DiceMediaDto {
  emoji: string;
  value: number;
}

/**
A game message's catalogue card. The game itself launches in Telegram's own
apps; this client only ever shows the title and description.
*/
export interface GameMediaDto {
  title: string;
  description: string;
  shortName: string;
}

/**
An invoice's product card. `amount` is in the currency's smallest units as a
decimal string; `test` marks a test-mode invoice. Paying happens in
Telegram's own apps — the buy button stays unsupported here.
*/
export interface InvoiceMediaDto {
  title: string;
  description: string;
  currency: string;
  amount: string;
  test: boolean;
}

/**
One to-do item. Title text carries no entities in this pass: the card shows
plain text, completed items struck through.
*/
export interface TodoItemDto {
  id: number;
  text: string;
  completed: boolean;
}

/**
A to-do list message: its title and items at the state they were sent.
Completing items is a write this pass does not make.
*/
export interface TodoMediaDto {
  title: string;
  items: TodoItemDto[];
}

/**
Paid media's price card. `stars` is the whole-stars price as a decimal
string; `paid` says whether this account already paid for the content (the
content itself is not carried either way).
*/
export interface PaidMediaDto {
  stars: string;
  paid: boolean;
}

/**
A story carried inside a message (a forward or a mention). The peer is
resolved server-side like every peer on the bridge; the story's own media
is not carried here — a story's file rides `StoryMediaDto` in the stories
contract (`story-types.ts`).
*/
export interface CarriedStoryMediaDto {
  peer: ChatDto;
  storyId: number;
  mention: boolean;
}
