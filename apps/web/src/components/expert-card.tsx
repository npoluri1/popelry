import { getTranslations } from 'next-intl/server';

import { initialsFor, languageLabel, skillLabel, type ExpertSeed } from '@/lib/experts';
import { formatMoney, type Market } from '@/lib/market';
import { ChatIcon, PhoneIcon, ShieldCheckIcon, StarIcon, VideoIcon } from './icons';
import { routing, type Locale } from '@/i18n/routing';

export type AvatarTone = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

type ConsultationType = 'CHAT' | 'AUDIO' | 'VIDEO';

/** The three live-action controls all lead to the same booking panel, with the mode preselected. */
const LIVE_CONTROLS: Readonly<{
  key: ConsultationType;
  icon: React.ComponentType<{ size: number }>;
  translationKey: string;
}>[] = [
  { key: 'CHAT', icon: ChatIcon, translationKey: 'chat' },
  { key: 'AUDIO', icon: PhoneIcon, translationKey: 'audio' },
  { key: 'VIDEO', icon: VideoIcon, translationKey: 'video' },
];

/**
 * Expert card.
 *
 * Every field is rendered from data, including the trust breakdown. The rating,
 * the session count and the repeat rate sit at the same visual weight on
 * purpose: a single star rating is the easiest number on a marketplace to game,
 * and the FSD's answer is a composite score where the components are visible
 * rather than a single opaque figure (FSD 6.9).
 *
 * The three action controls start a consult with the relevant mode already
 * selected. The card is a browse surface, not a checkout, so the customer is
 * routed to the expert profile where the booking panel asks for duration,
 * price confirmation and the actual booking. The mode hint is enough to remove
 * the dead-click problem without turning the card into a paywall.
 */
export async function ExpertCard({
  expert,
  market,
  tone,
  locale,
}: {
  expert: ExpertSeed;
  market: Market;
  tone: AvatarTone;
  locale: Locale;
}) {
  const t = await getTranslations('expert');
  const tb = await getTranslations('booking');

  const rate = formatMoney(expert.rates[market.code], market);
  const repeatPercent = Math.round(expert.repeatRate * 100);
  const responsePercent = Math.round(expert.trust.responseRate * 100);

  const profileHref = `/${locale}/experts/${expert.id}`;

  return (
    <article className="expert-card">
      <div className="expert-card__top">
        <div className={`avatar avatar--${tone}`} aria-hidden="true">
          {initialsFor(expert)}
          <span
            className={`avatar__dot${expert.availableNow ? ' avatar__dot--on' : ''}`}
          />
        </div>

        <div>
          <h3 className="expert-card__name">
            {expert.name}
            {expert.trust.identityVerified && (
              <span
                className="verification-badge verification-badge--verified"
                title={t('identityVerified')}
              >
                <ShieldCheckIcon size={14} />
                <span className="visually-hidden">{t('verified')}</span>
              </span>
            )}
          </h3>
          <p className="expert-card__headline">{expert.headline}</p>
          <p className="expert-card__row" style={{ marginTop: 'var(--space-1)' }}>
            {expert.availableNow ? (
              <span className="pill">
                <span className="status-dot" aria-hidden="true" />
                {t('availableNow')}
              </span>
            ) : (
              <span className="pill">
                <span className="status-dot status-dot--off" aria-hidden="true" />
                {t('bookAhead')}
              </span>
            )}
          </p>
        </div>
      </div>

      <div className="expert-card__row">
        {expert.skills.slice(0, 3).map((skill) => (
          <span className="chip chip--brand" key={skill}>
            {skillLabel(skill)}
          </span>
        ))}
      </div>

      <p className="expert-card__row" style={{ color: 'var(--text-muted)', fontSize: 'var(--text-xs)' }}>
        {expert.languages.map(languageLabel).join(' · ')}
      </p>

      <div className="expert-card__stats">
        <div>
          <div className="stat__value" style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <StarIcon size={13} />
            {expert.rating.toFixed(2)}
          </div>
          <div className="stat__label">{t('ratingLabel')}</div>
        </div>
        <div>
          <div className="stat__value">{expert.sessions}</div>
          <div className="stat__label">{t('completedSessions')}</div>
        </div>
        <div>
          <div className="stat__value">{repeatPercent}%</div>
          <div className="stat__label">{t('repeatCustomers')}</div>
        </div>
      </div>

      <div className="expert-card__row" style={{ justifyContent: 'space-between' }}>
        <span className="expert-card__price">
          <strong>{rate}</strong>
          {t('perMinute')}
        </span>
        <span className="pill" title={t('responseRate')}>
          {t('responseRate')} {responsePercent}%
        </span>
      </div>

      <div className="expert-card__actions">
        {LIVE_CONTROLS.map(({ key, icon: Icon, translationKey }) => (
          <a
            key={key}
            className="btn btn--ghost"
            href={`${profileHref}?consultation=${key}`}
            title={tb('chatHint')}
          >
            <Icon size={15} />
            {tb(translationKey)}
          </a>
        ))}
      </div>
    </article>
  );
}
