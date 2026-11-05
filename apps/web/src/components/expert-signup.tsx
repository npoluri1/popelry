'use client';

import { useCallback, useState } from 'react';
import { useTranslations } from 'next-intl';

import {
  ONBOARDING_STEPS,
  type OnboardingProgress,
  type OnboardingStep,
} from '@/lib/onboarding-contract';

/**
 * The expert application funnel — Stage 10.
 *
 * ## What this replaced
 *
 * A stub that advanced a local `useState` counter and imported an icon library that is not in
 * `package.json`. It created no application, called no endpoint, and broke `tsc`. Four steps of
 * theatre.
 *
 * ## The shape of the thing
 *
 * State is server state. The backend answers every write with the whole `Progress`, and this
 * component re-renders from that answer rather than from what it hoped the write would do — so a
 * step the server rejected cannot leave the form looking finished.
 *
 * The four step payloads below mirror `ExpertOnboardingService.validate` field for field. That
 * duplication is real and it is on purpose: the server is the authority, and it re-checks
 * everything. The client checks too only so a person finds out about a blank headline without a
 * round trip. Where the two could disagree, the server wins — which is why every save is a `POST`
 * that the backend can refuse.
 */
export function ExpertSignup({
  enabled,
  initial,
}: {
  enabled: boolean;
  initial: OnboardingProgress | null;
}) {
  const t = useTranslations('signup');

  const [progress, setProgress] = useState<OnboardingProgress | null>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field: string; reason: string } | null>(null);

  const submit = useCallback(async () => {
    setSaving(true);
    setError(null);
    setFieldError(null);

    try {
      const response = await fetch('/api/onboarding/expert/submit', { method: 'POST' });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        setError(readMessage(payload, t('submitError')));
        setFieldError(readField(payload));
        return;
      }
      setProgress(payload as OnboardingProgress);
    } catch {
      setError(t('submitError'));
    } finally {
      setSaving(false);
    }
  }, [t]);

  if (!enabled) {
    return (
      <div className="card">
        <p role="status">{t('disabledNotice')}</p>
      </div>
    );
  }

  if (progress?.submitted) {
    return (
      <div className="card">
        <h2>{t('submittedTitle')}</h2>
        <p className="lede">{t('submittedLead')}</p>
        {progress.expertId ? (
          <p>
            {t('reference')}: <code>{progress.expertId}</code>
          </p>
        ) : null}
      </div>
    );
  }

  const step = progress?.currentStep ?? 'PROFILE';
  const done = progress?.completedSteps.length ?? 0;

  return (
    <div style={{ display: 'grid', gap: 'var(--space-6)', marginTop: 'var(--space-8)' }}>
      <nav aria-label={t('progressLabel')}>
        <ol className="steps">
          {ONBOARDING_STEPS.map((name, index) => {
            const complete = (progress?.completedSteps ?? []).includes(name);
            const current = name === step;
            return (
              <li
                key={name}
                aria-current={current ? 'step' : undefined}
                className={complete ? 'steps__item steps__item--done' : 'steps__item'}
              >
                <span className="steps__index">{index + 1}</span>
                <span className="steps__label">{t(`steps.${lower(name)}`)}</span>
              </li>
            );
          })}
        </ol>
        <p className="lede">
          {t('progress', { done, total: ONBOARDING_STEPS.length })}
        </p>
      </nav>

      <section className="card" key={step}>
        <h2>{t(`steps.${lower(step)}`)}</h2>
        {step === 'PROFILE' ? (
          <ProfileStep
            initial={progress?.data}
            onSaved={setProgress}
            onError={(message, problem) => {
              setError(message);
              setFieldError(problem);
            }}
            saving={saving}
            setSaving={setSaving}
          />
        ) : null}
        {step === 'CREDENTIALS' ? (
          <CredentialsStep
            initial={progress?.data}
            onSaved={setProgress}
            onError={(message, problem) => {
              setError(message);
              setFieldError(problem);
            }}
            saving={saving}
            setSaving={setSaving}
          />
        ) : null}
        {step === 'SERVICES' ? (
          <ServicesStep
            initial={progress?.data}
            onSaved={setProgress}
            onError={(message, problem) => {
              setError(message);
              setFieldError(problem);
            }}
            saving={saving}
            setSaving={setSaving}
          />
        ) : null}
        {step === 'AVAILABILITY' ? (
          <AvailabilityStep
            initial={progress?.data}
            onSaved={setProgress}
            onError={(message, problem) => {
              setError(message);
              setFieldError(problem);
            }}
            saving={saving}
            setSaving={setSaving}
          />
        ) : null}

        {/*
          Submit is offered only once every step is saved. The backend refuses a partial
          application anyway; hiding the button means the refusal is never something a person has
          to read.
        */}
        {done === ONBOARDING_STEPS.length ? (
          <p>
            <button className="btn btn--primary" onClick={submit} disabled={saving} type="button">
              {saving ? t('submitting') : t('submit')}
            </button>
          </p>
        ) : null}
      </section>

      {error ? (
        <p className="booking-panel__error" role="alert">
          {error}
          {fieldError?.reason ? ` (${fieldError.field}: ${fieldError.reason})` : ''}
        </p>
      ) : null}
    </div>
  );
}

type StepProps = {
  initial: Record<string, unknown> | undefined;
  onSaved: (progress: OnboardingProgress) => void;
  onError: (
    message: string,
    problem: { field: string; reason: string } | null,
  ) => void;
  saving: boolean;
  setSaving: (value: boolean) => void;
};

/**
 * The one place a step is written.
 *
 * Every step funnels through this, so "how a step is saved" is decided once rather than four
 * times: POST, and adopt whatever the server says the state now is.
 */
async function persist(
  step: OnboardingStep,
  data: Record<string, unknown>,
  props: StepProps,
  fallbackMessage: string,
) {
  props.setSaving(true);
  try {
    const response = await fetch('/api/onboarding/expert', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ step, data }),
    });
    const payload = await response.json().catch(() => null);

    if (!response.ok) {
      props.onError(readMessage(payload, fallbackMessage), readField(payload));
      return;
    }
    props.onSaved(payload as OnboardingProgress);
  } catch {
    props.onError(fallbackMessage, null);
  } finally {
    props.setSaving(false);
  }
}

function ProfileStep(props: StepProps) {
  const t = useTranslations('signup');
  const data = props.initial ?? {};

  const [displayName, setDisplayName] = useState(string(data['display_name']));
  const [headline, setHeadline] = useState(string(data['headline']));
  const [years, setYears] = useState(string(data['experience_years']));
  const [bio, setBio] = useState(string(data['bio']));
  const [portfolio, setPortfolio] = useState(string(data['portfolio_url']));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void persist(
          'PROFILE',
          {
            display_name: displayName.trim(),
            headline: headline.trim(),
            experience_years: years.trim() === '' ? 0 : Number(years),
            ...(bio.trim() ? { bio: bio.trim() } : {}),
            ...(portfolio.trim() ? { portfolio_url: portfolio.trim() } : {}),
          },
          props,
          t('saveError'),
        );
      }}
    >
      <Field label={t('fields.displayName')} htmlFor="display_name">
        <input
          id="display_name"
          name="display_name"
          maxLength={120}
          required
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
        />
      </Field>

      <Field label={t('fields.headline')} htmlFor="headline">
        <input
          id="headline"
          name="headline"
          maxLength={200}
          required
          value={headline}
          onChange={(event) => setHeadline(event.target.value)}
        />
      </Field>

      <Field label={t('fields.experienceYears')} htmlFor="experience_years" hint={t('hints.years')}>
        <input
          id="experience_years"
          name="experience_years"
          type="number"
          min={0}
          max={60}
          value={years}
          onChange={(event) => setYears(event.target.value)}
        />
      </Field>

      <Field label={t('fields.bio')} htmlFor="bio" hint={t('hints.bio')}>
        <textarea
          id="bio"
          name="bio"
          rows={3}
          maxLength={500}
          value={bio}
          onChange={(event) => setBio(event.target.value)}
        />
      </Field>

      <Field
        label={t('fields.portfolioUrl')}
        htmlFor="portfolio_url"
        hint={t('hints.portfolioUrl')}
      >
        <input
          id="portfolio_url"
          name="portfolio_url"
          type="url"
          maxLength={300}
          placeholder="https://"
          value={portfolio}
          onChange={(event) => setPortfolio(event.target.value)}
        />
      </Field>

      <SaveButton saving={props.saving} label={t('save')} pending={t('saving')} />
    </form>
  );
}

function CredentialsStep(props: StepProps) {
  const t = useTranslations('signup');
  const data = props.initial ?? {};

  const [types, setTypes] = useState<string[]>(strings(data['verification_types']));

  const toggle = (value: string) =>
    setTypes((current) =>
      current.includes(value) ? current.filter((entry) => entry !== value) : [...current, value],
    );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        // At least one is required — the backend rejects an empty array, and the reviewer has
        // nothing to check without one.
        if (types.length === 0) {
          props.onError(t('needOneVerification'), { field: 'verification_types', reason: 'required' });
          return;
        }
        void persist('CREDENTIALS', { verification_types: types }, props, t('saveError'));
      }}
    >
      <fieldset>
        <legend>{t('fields.verificationTypes')}</legend>
        {['IDENTITY', 'QUALIFICATION', 'EXPERIENCE'].map((value) => (
          <label key={value} className="choice">
            <input
              type="checkbox"
              name="verification_types"
              value={value}
              checked={types.includes(value)}
              onChange={() => toggle(value)}
            />
            <span>{t(`verification.${lower(value)}`)}</span>
          </label>
        ))}
      </fieldset>

      <SaveButton saving={props.saving} label={t('save')} pending={t('saving')} />
    </form>
  );
}

function ServicesStep(props: StepProps) {
  const t = useTranslations('signup');
  const data = props.initial ?? {};

  const [model, setModel] = useState(string(data['pricing_model']) || 'PER_MINUTE');
  const [perMinute, setPerMinute] = useState(string(data['price_per_minute_minor']));
  const [fixed, setFixed] = useState(string(data['fixed_price_minor']));

  const needsPerMinute = model === 'PER_MINUTE' || model === 'BOTH';
  const needsFixed = model === 'FIXED' || model === 'BOTH';

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void persist(
          'SERVICES',
          {
            pricing_model: model,
            // Only the fields the chosen model uses are sent. Sending a stale price for the
            // other model would be a claim the applicant did not make.
            ...(needsPerMinute ? { price_per_minute_minor: minor(perMinute) } : {}),
            ...(needsFixed ? { fixed_price_minor: minor(fixed) } : {}),
          },
          props,
          t('saveError'),
        );
      }}
    >
      <Field label={t('fields.pricingModel')} htmlFor="pricing_model">
        <select
          id="pricing_model"
          name="pricing_model"
          value={model}
          onChange={(event) => setModel(event.target.value)}
        >
          <option value="PER_MINUTE">{t('pricing.perMinute')}</option>
          <option value="FIXED">{t('pricing.fixed')}</option>
          <option value="BOTH">{t('pricing.both')}</option>
        </select>
      </Field>

      {needsPerMinute ? (
        <Field
          label={t('fields.pricePerMinute')}
          htmlFor="price_per_minute_minor"
          hint={t('hints.minorUnits')}
        >
          <input
            id="price_per_minute_minor"
            name="price_per_minute_minor"
            type="number"
            min={0}
            step={1}
            value={perMinute}
            onChange={(event) => setPerMinute(event.target.value)}
          />
        </Field>
      ) : null}

      {needsFixed ? (
        <Field label={t('fields.fixedPrice')} htmlFor="fixed_price_minor" hint={t('hints.minorUnits')}>
          <input
            id="fixed_price_minor"
            name="fixed_price_minor"
            type="number"
            min={0}
            step={1}
            value={fixed}
            onChange={(event) => setFixed(event.target.value)}
          />
        </Field>
      ) : null}

      <SaveButton saving={props.saving} label={t('save')} pending={t('saving')} />
    </form>
  );
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

type Slot = { day_of_week: number; start_time: string; end_time: string; timezone: string };

function AvailabilityStep(props: StepProps) {
  const t = useTranslations('signup');
  const data = props.initial ?? {};

  const [slots, setSlots] = useState<Slot[]>(() => {
    const stored = parseSlots(data['slots']);
    // A brand-new applicant gets one pre-filled weekday slot rather than an empty form: it is
    // the shape most applicants want, and an empty array is rejected by the server anyway.
    return stored.length > 0
      ? stored
      : [{ day_of_week: 1, start_time: '09:00', end_time: '17:00', timezone: 'Asia/Kolkata' }];
  });

  const update = (index: number, patch: Partial<Slot>) =>
    setSlots((current) => current.map((slot, i) => (i === index ? { ...slot, ...patch } : slot)));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void persist('AVAILABILITY', { slots }, props, t('saveError'));
      }}
    >
      <fieldset>
        <legend>{t('fields.slots')}</legend>

        {slots.map((slot, index) => (
          <div key={index} className="slot">
            <Field label={t('fields.day')} htmlFor={`slot-day-${index}`}>
              <select
                id={`slot-day-${index}`}
                value={slot.day_of_week}
                onChange={(event) => update(index, { day_of_week: Number(event.target.value) })}
              >
                {WEEKDAYS.map((day, dayIndex) => (
                  <option key={day} value={dayIndex}>
                    {t(`weekdays.${day}`)}
                  </option>
                ))}
              </select>
            </Field>

            <Field label={t('fields.startTime')} htmlFor={`slot-start-${index}`}>
              <input
                id={`slot-start-${index}`}
                type="time"
                value={slot.start_time}
                onChange={(event) => update(index, { start_time: event.target.value })}
              />
            </Field>

            <Field label={t('fields.endTime')} htmlFor={`slot-end-${index}`}>
              <input
                id={`slot-end-${index}`}
                type="time"
                value={slot.end_time}
                onChange={(event) => update(index, { end_time: event.target.value })}
              />
            </Field>

            <Field label={t('fields.timezone')} htmlFor={`slot-tz-${index}`}>
              <input
                id={`slot-tz-${index}`}
                value={slot.timezone}
                onChange={(event) => update(index, { timezone: event.target.value })}
              />
            </Field>

            {slots.length > 1 ? (
              <button
                type="button"
                className="btn"
                onClick={() => setSlots((current) => current.filter((_, i) => i !== index))}
              >
                {t('removeSlot')}
              </button>
            ) : null}
          </div>
        ))}

        <button
          type="button"
          className="btn"
          onClick={() =>
            setSlots((current) => [
              ...current,
              { day_of_week: 1, start_time: '09:00', end_time: '17:00', timezone: 'Asia/Kolkata' },
            ])
          }
        >
          {t('addSlot')}
        </button>
      </fieldset>

      <SaveButton saving={props.saving} label={t('save')} pending={t('saving')} />
    </form>
  );
}

// ---------------------------------------------------------------------------- small pieces

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <p className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {hint ? <span className="field__hint">{hint}</span> : null}
    </p>
  );
}

function SaveButton({
  saving,
  label,
  pending,
}: {
  saving: boolean;
  label: string;
  pending: string;
}) {
  return (
    <p>
      <button className="btn btn--primary" type="submit" disabled={saving}>
        {saving ? pending : label}
      </button>
    </p>
  );
}

// ---------------------------------------------------------------------------- coercion

const lower = (value: string) => value.toLowerCase();

const string = (value: unknown): string => (typeof value === 'string' ? value : '');

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];

const parseSlots = (value: unknown): Slot[] =>
  Array.isArray(value)
    ? value.flatMap((entry) => {
        const row = entry as Record<string, unknown>;
        const day = row['day_of_week'];
        const start = row['start_time'];
        const end = row['end_time'];
        const zone = row['timezone'];
        if (typeof day !== 'number' || typeof start !== 'string') return [];
        return [
          {
            day_of_week: day,
            start_time: start,
            end_time: typeof end === 'string' ? end : '',
            timezone: typeof zone === 'string' ? zone : '',
          },
        ];
      })
    : [];

/**
 * Prices travel in minor units.
 *
 * An empty box becomes `0` rather than `null` or `NaN`: the field is `required` by the model that
 * shows it, and `NaN` would serialise to `null` and fail the server's `>= 0` check with a message
 * about a type rather than about a missing price.
 */
const minor = (value: string): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
};

function readMessage(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null) {
    const message = (payload as { error?: { message?: unknown } }).error?.message;
    if (typeof message === 'string' && message.length > 0) return message;
  }
  return fallback;
}

function readField(payload: unknown): { field: string; reason: string } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const details = (payload as { error?: { details?: unknown } }).error?.details;
  if (typeof details !== 'object' || details === null) return null;

  const { field, reason } = details as { field?: unknown; reason?: unknown };
  if (typeof field !== 'string' || typeof reason !== 'string') return null;
  return { field, reason };
}
