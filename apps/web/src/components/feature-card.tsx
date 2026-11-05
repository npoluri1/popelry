import Link from 'next/link';
import type { Feature, Market } from '@/lib/features';
import type { Locale } from '@/i18n/routing';
import { ArrowRightIcon } from '@/components/icons';

const ICON_MAP: Record<string, string> = {
  bolt: '⚡',
  users: '👥',
  sparkle: '✨',
  book: '📖',
  heart: '❤️',
  wallet: '💳',
  tool: '🔧',
  help: '🆘',
  settings: '⚙️',
  document: '📄',
  mail: '✉️',
  question: '❓',
  currency: '💰',
  mic: '🎙️',
  chart: '📊',
  magnify: '🔍',
  link: '🔗',
  arrow: '➡️',
  chat: '💬',
  phone: '📞',
  video: '📹',
  group: '👥',
  clock: '⏰',
  gift: '🎁',
  calendar: '📅',
  refresh: '🔄',
  star: '⭐',
  rss: '📡',
  message: '💬',
  quote: '💬',
  flag: '🏁',
  trophy: '🏆',
  plus: '➕',
  list: '📋',
  share: '🔗',
  tag: '🏷️',
  person: '👤',
  repeat: '🔁',
  camera: '📷',
  food: '🍽️',
  party: '🎉',
  palette: '🎨',
  edit: '✏️',
  briefcase: '💼',
  warning: '⚠️',
  money: '💰',
  shield: '🛡️',
  download: '📥',
  trash: '🗑️',
  bell: '🔔',
  window: '🪟',
  key: '🔑',
  code: '💻',
};

interface Props {
  feature: Feature;
  locale: Locale;
}

const PRICING_LABEL: Record<Feature['pricing'], string> = {
  free: 'Free',
  paid: 'Paid',
  freemium: 'Freemium',
};

export function FeatureCard({ feature, locale }: Props) {
  return (
    <article className="feature-card">
      <div className="feature-card__icon" data-icon={feature.icon ?? 'bolt'}>
        <span className="feature-card__icon-inner">{ICON_MAP[feature.icon ?? 'bolt'] ?? '✦'}</span>
      </div>
      <div className="feature-card__body">
        <div className="feature-card__top">
          <span className="feature-card__pricing" data-pricing={feature.pricing}>
            {PRICING_LABEL[feature.pricing]}
          </span>
          {feature.pricePerMarket && (
            <span className="feature-card__price">
              {feature.pricePerMarket?.[findMarket()] ?? '-'}
            </span>
          )}
        </div>
        <h3 className="feature-card__title">{feature.key.replace(/_/g, ' ')}</h3>
        <p className="feature-card__hook">{feature.hook}</p>
        <p className="feature-card__desc">{feature.description}</p>
        <ul className="feature-card__gets">
          {feature.gets.slice(0, 3).map((g) => (
            <li key={g} className="feature-card__get">
              {g}
            </li>
          ))}
        </ul>
      </div>
      <div className="feature-card__footer">
        <span className="feature-card__see-more">
          {feature.gets.length > 3 ? `+${(feature.gets.length - 3)} more` : 'Learn more'}
        </span>
        <ArrowRightIcon size={16} className="feature-card__arrow" />
      </div>
    </article>
  );
}

/** Show a representative market price. In production this would be the user's market. */
function findMarket(): Market {
  return 'IN';
}
