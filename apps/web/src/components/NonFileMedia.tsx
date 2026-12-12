import { useTranslation } from 'react-i18next';
import { formatTime, mediaPreview } from '../format';
import { i18n } from '../i18n';
import { formatServiceMoney, formatServiceStars } from '../service-format';
import { useStoryOpenHandler } from '../story-open';
import { useTelegramLinkHandler } from '../telegram-links';
import type { MessageMediaDto } from '../types';
import { Icon } from './Icon';
import type { IconName } from './Icon';

/**
Telegram's non-file media, rendered read-only.

A geo point, a shared contact, a dice roll, a game or invoice card, a to-do
list, a paid-media price or a carried story arrives as data in the DTO, not
as bytes `/user/file` could stream. The engine already parsed and resolved
everything (the story's peer included); this card only lays it out. Nothing
here is sent, paid for, played or completed — those affordances stay with
Telegram's own apps, reachable through the card's link, exactly like the
labelled unsupported card and the read-only widget.

A payload the DTO did not carry (a paint cached against an older worker,
say) renders nothing rather than a card with a heading and no body; the
next fresh read replaces the range.
*/

function coordinates(latitude: number, longitude: number): string {
  const format = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 6 });
  return `${format.format(latitude)}, ${format.format(longitude)}`;
}

function mapLink(latitude: number, longitude: number): string {
  return `https://www.openstreetmap.org/?mlat=${String(latitude)}&mlon=${String(longitude)}#map=16/${String(latitude)}/${String(longitude)}`;
}

function Card({ icon, title, footer, children }: { icon: IconName; title: string; footer: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-xl bg-surface-container p-3">
      <span className="mt-0.5 shrink-0 text-on-surface-variant" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <div className="min-w-0 text-sm">
        <p className="font-medium text-on-surface">{title}</p>
        {children}
        {footer}
      </div>
    </div>
  );
}

/**
The map behind a geo point: an external web link (OpenStreetMap), so it
asks for confirmation through the same link router as a message-body
link before it opens.
*/
function OpenMapLink({ latitude, longitude }: { latitude: number; longitude: number }) {
  const { t } = useTranslation();
  const handleLink = useTelegramLinkHandler();
  const href = mapLink(latitude, longitude);
  return (
    <a
      className="mt-1.5 inline-flex items-center gap-1 font-medium text-primary hover:underline"
      href={href}
      target="_blank"
      rel="noreferrer"
      onClick={(event) => {
        if (handleLink?.(href)) event.preventDefault();
      }}
    >
      {t('media.openMap', 'Open Map')}
      <Icon name="open-in-new" size={14} />
    </a>
  );
}

function OpenInTelegramLink({ link }: { link: string | null }) {
  const { t } = useTranslation();
  if (link === null) return null;
  return (
    <a
      className="mt-1.5 inline-flex items-center gap-1 font-medium text-primary hover:underline"
      href={link}
      target="_blank"
      rel="noreferrer"
    >
      {t('thread.openInTelegram', 'Open In Telegram')}
      <Icon name="open-in-new" size={14} />
    </a>
  );
}

export function NonFileMedia({ media, link = null }: { media: MessageMediaDto; link?: string | null }) {
  const { t } = useTranslation();
  const openStory = useStoryOpenHandler();
  switch (media.kind) {
    case 'location': {
      const { location } = media;
      if (!location) return null;
      return (
        <div data-nonfile-media={media.kind}>
          <Card
            icon="location"
            title={mediaPreview(media.kind)}
            footer={<OpenMapLink latitude={location.latitude} longitude={location.longitude} />}
          >
            <p className="text-on-surface-variant">{coordinates(location.latitude, location.longitude)}</p>
            {location.radius === null ? null : (
              <p className="text-on-surface-variant">
                {t('media.locationRadius', 'Accuracy Radius {{radius, number}} M', { radius: location.radius })}
              </p>
            )}
          </Card>
        </div>
      );
    }
    case 'live_location': {
      const { liveLocation } = media;
      if (!liveLocation) return null;
      return (
        <div data-nonfile-media={media.kind}>
          <Card
            icon="location"
            title={mediaPreview(media.kind)}
            footer={<OpenMapLink latitude={liveLocation.latitude} longitude={liveLocation.longitude} />}
          >
            <p className="text-on-surface-variant">{coordinates(liveLocation.latitude, liveLocation.longitude)}</p>
            {liveLocation.expiresAt === null ? null : (
              <p className="text-on-surface-variant">
                {t('media.liveUntil', 'Live Until {{time}}', { time: formatTime(liveLocation.expiresAt) })}
              </p>
            )}
          </Card>
        </div>
      );
    }
    case 'venue': {
      const { venue } = media;
      if (!venue) return null;
      return (
        <div data-nonfile-media={media.kind}>
          <Card icon="location" title={venue.title} footer={<OpenMapLink latitude={venue.latitude} longitude={venue.longitude} />}>
            <p className="text-on-surface-variant">{venue.address}</p>
            <p className="text-on-surface-variant">{coordinates(venue.latitude, venue.longitude)}</p>
          </Card>
        </div>
      );
    }
    case 'contact': {
      const { contact } = media;
      if (!contact) return null;
      const name = `${contact.firstName} ${contact.lastName}`.trim();
      return (
        <div data-nonfile-media={media.kind}>
          <Card icon="person" title={name === '' ? mediaPreview(media.kind) : name} footer={null}>
            <p className="text-on-surface-variant">{contact.phoneNumber}</p>
          </Card>
        </div>
      );
    }
    case 'dice': {
      const { dice } = media;
      if (!dice) return null;
      return (
        <div data-nonfile-media={media.kind}>
          <Card icon="emoji" title={mediaPreview(media.kind)} footer={null}>
            <p className="flex items-center gap-2">
              <span className="text-3xl" aria-hidden="true">
                {dice.emoji}
              </span>
              <span className="text-xl font-medium text-on-surface">{dice.value}</span>
            </p>
          </Card>
        </div>
      );
    }
    case 'game': {
      const { game } = media;
      if (!game) return null;
      return (
        <div data-nonfile-media={media.kind}>
          <Card icon="emoji" title={game.title} footer={<OpenInTelegramLink link={link} />}>
            <p className="text-on-surface-variant">{game.description}</p>
          </Card>
        </div>
      );
    }
    case 'invoice': {
      const { invoice } = media;
      if (!invoice) return null;
      return (
        <div data-nonfile-media={media.kind}>
          <Card icon="document" title={invoice.title} footer={<OpenInTelegramLink link={link} />}>
            <p className="text-on-surface-variant">{invoice.description}</p>
            <p className="font-medium text-on-surface">{formatServiceMoney(invoice.amount, invoice.currency)}</p>
            {invoice.test ? <p className="text-on-surface-variant">{t('media.testInvoice', 'Test Invoice')}</p> : null}
          </Card>
        </div>
      );
    }
    case 'todo': {
      const { todo } = media;
      if (!todo) return null;
      return (
        <div data-nonfile-media={media.kind}>
          <Card icon="check" title={todo.title} footer={null}>
            <ul className="mt-1 flex flex-col gap-1">
              {todo.items.map((item) => (
                <li key={item.id} className="flex items-center gap-2">
                  <span
                    className="flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-outline-variant"
                    aria-hidden="true"
                  >
                    {item.completed ? <Icon name="check" size={12} /> : null}
                  </span>
                  <span className={item.completed ? 'text-on-surface-variant line-through' : 'text-on-surface'}>{item.text}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      );
    }
    case 'paid': {
      const { paid } = media;
      if (!paid) return null;
      return (
        <div data-nonfile-media={media.kind}>
          <Card icon="star" title={mediaPreview(media.kind)} footer={<OpenInTelegramLink link={link} />}>
            <p className="text-on-surface-variant">
              {t('media.starsAmount', '{{stars}} Stars', { stars: formatServiceStars(paid.stars) })}
            </p>
          </Card>
        </div>
      );
    }
    case 'story': {
      const { story } = media;
      if (!story) return null;
      const body = (
        <>
          <p className="text-on-surface-variant">{story.peer.title}</p>
          {story.mention ? <p className="text-on-surface-variant">{t('media.storyMention', 'You Were Mentioned In This Story')}</p> : null}
        </>
      );
      // With a shell to open the story in, the card is the ask: a button
      // naming the peer, handing the carried story to the shell, which
      // hydrates and opens it. Nested interactive content would be
      // invalid inside it, so the Telegram link stays with the labelled
      // card alone.
      if (openStory !== null) {
        return (
          <div data-nonfile-media={media.kind}>
            <button
              type="button"
              className="block w-full rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              aria-label={t('a11y.viewStories', 'View stories from {{name}}', { name: story.peer.title })}
              onClick={() => openStory(story.peer.id, story.storyId)}
            >
              <Card icon="image" title={mediaPreview(media.kind)} footer={null}>
                {body}
              </Card>
            </button>
          </div>
        );
      }
      return (
        <div data-nonfile-media={media.kind}>
          <Card icon="image" title={mediaPreview(media.kind)} footer={<OpenInTelegramLink link={link} />}>
            {body}
          </Card>
        </div>
      );
    }
    default: {
      return null;
    }
  }
}
