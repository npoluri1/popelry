import { getTranslations } from 'next-intl/server';

import { initialsFor, languageLabel, skillLabel, type ExpertSeed } from '@/lib/experts';
import { formatMoney, type Market } from '@/lib/market';
import { ChatIcon, PhoneIcon, ShieldCheckIcon, StarIcon, VideoIcon } from './icons';

export type AvatarTone = 'a' | 'b' | 'c' | 'd' | 'e' | 'f';

/**
 * Expert card.
 *
 * Every field is rendered from data, including the trust breakdown. The rating,
 * the session count and the repeat rate sit at the same visual weight on
 * purpose: a single star rating is the easiest number on a marketplace to game,
 * and the FSD's answer is a composite score where the components are visible
 * rather than a single opaque figure (FSD 6.9).
 *
 * The three action controls are links to the ask card rather than dead buttons.
 * Chat, audio and video are Stage 4 and Stage 6; until then the only honest
 * thing to do with them is route the customer into the intake flow that works,
 * and say so in the accessible name and the tooltip.
 */
export async function ExpertCard({
  expert,
  market,
  tone,
}: {
  expert: ExpertSeed;
  market: Market;
  tone: AvatarTone;
}) {
  const t = await getTranslations('expert');
  const tb = await getTranslations('booking');

  const rate = formatMoney(expert.rates[market.code], market);
  const repeatPercent = Math.round(expert.repeatRate * 100);
  const responsePercent = Math.round(expert.trust.responseRate * 100);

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
        <a className="btn btn--ghost" href="#ask" title={t('startsWithIntake')}>
          <ChatIcon size={15} />
          {tb('chat')}
        </a>
        <a className="btn btn--ghost" href="#ask" title={t('startsWithIntake')}>
          <PhoneIcon size={15} />
          {tb('audio')}
        </a>
        <a className="btn btn--ghost" href="#ask" title={t('startsWithIntake')}>
          <VideoIcon size={15} />
          {tb('video')}
        </a>
      </div>
    </article>
  );
}
