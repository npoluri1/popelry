'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  MAX_ANSWER_CHARS,
  answerQuestion,
  answeredPairs,
  clearAnswer,
  isClarifyComplete,
  nextUnanswered,
  shouldResubmit,
  unansweredCount,
  type ClarifyDraft,
} from '@/lib/clarify';
import { SparkleIcon } from './icons';

/**
 * The clarification loop.
 *
 * `POST /v1/intake` has always returned `clarifying_questions` and the ask form
 * has always rendered them as a bullet list and stopped. The questions were
 * visible and unanswerable, which is the worst of both: the screen tells the
 * customer the platform needs more information and then gives them no way to
 * provide it. So they leave, or they rewrite the whole description by hand.
 *
 * This panel closes that loop. Answers are folded into the next request's text by
 * `clarifyContext` and the same endpoint is called again, so the server sees a
 * fuller description of the same problem, re-runs the same safety checks over it,
 * and re-ranks. No contract change, no new endpoint, and — the property that makes
 * it safe — an emergency on round one is still an emergency on round two, because
 * the request that reaches the safety pipeline is the one that always went
 * through it.
 *
 * ## Why the panel collapses when it is done
 *
 * Once every question is answered the panel is replaced by the resubmit button.
 * Leaving three answered questions on screen next to a new result invites the
 * customer to re-answer questions the server has already consumed, and the second
 * round would then carry the same answers again.
 */
export function ClarifyPanel({
  draft,
  onDraftChange,
  onResubmit,
  pending,
}: {
  draft: ClarifyDraft;
  onDraftChange: (draft: ClarifyDraft) => void;
  /** Sends `clarifyContext(original, draft)`. Parent owns the network call. */
  onResubmit: () => void;
  pending: boolean;
}) {
  const t = useTranslations('clarify');

  if (draft.questions.length === 0) return null;

  const remaining = unansweredCount(draft);
  const complete = isClarifyComplete(draft);

  return (
    <section className="clarify" aria-labelledby="clarify-heading">
      <div className="section__head" style={{ marginBottom: 'var(--space-3)' }}>
        <h3 className="section__title" id="clarify-heading" style={{ fontSize: 'var(--text-lg)' }}>
          {complete ? t('done') : t('title', { count: remaining })}
        </h3>
        {!complete && <p className="muted clarify__why">{t('why')}</p>}
      </div>

      <ol className="clarify__list">
        {draft.questions.map((question, index) => (
          <ClarifyQuestionRow
            key={question.q}
            index={index}
            question={question}
            draft={draft}
            onDraftChange={onDraftChange}
          />
        ))}
      </ol>

      {answeredPairs(draft).length > 0 && (
        <details className="clarify__summary">
          <summary>{t('sent', { count: answeredPairs(draft).length })}</summary>
          <dl>
            {answeredPairs(draft).map((pair) => (
              <div key={pair.q}>
                <dt>{pair.q}</dt>
                <dd>{pair.a}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      <div className="clarify__footer">
        <button
          className="btn btn--primary"
          type="button"
          onClick={onResubmit}
          // Refused while nothing is answered, so the button cannot be used to
          // re-send the original request and get the identical result for a
          // matching call, a model call and a rate-limit slot.
          disabled={pending || !shouldResubmit(draft)}
        >
          <SparkleIcon size={14} />
          {pending ? t('resubmitting') : t('resubmit')}
        </button>
        {!complete && <p className="muted clarify__hint">{t('hint')}</p>}
      </div>
    </section>
  );
}

function ClarifyQuestionRow({
  index,
  question,
  draft,
  onDraftChange,
}: {
  index: number;
  question: { q: string; type: string; options: readonly string[] };
  draft: ClarifyDraft;
  onDraftChange: (draft: ClarifyDraft) => void;
}) {
  const t = useTranslations('clarify');
  const answer = draft.answers[question.q] ?? '';
  const answered = answer.trim().length > 0;
  const isNext = nextUnanswered(draft)?.q === question.q;

  return (
    <li className={`clarify__item${answered ? ' clarify__item--answered' : ''}`}>
      <div className="clarify__q">
        <span className="clarify__index" aria-hidden="true">
          {index + 1}
        </span>
        <label htmlFor={`clarify-${index}`}>
          {question.q}
          {isNext && !answered && (
            <span className="pill clarify__next">
              <span className="status-dot" aria-hidden="true" />
              {t('next')}
            </span>
          )}
        </label>
      </div>

      {/* Options are rendered when the server sent them, and are not a substitute
          for the text field. A choice list would cap the answer at what the model
          guessed the options should be, and the whole point of asking is to learn
          something the platform did not already know. */}
      {question.options.length > 0 && (
        <div className="clarify__options">
          {question.options.map((option) => (
            <button
              key={option}
              type="button"
              className={`chip${answer === option ? ' chip--brand' : ''}`}
              aria-pressed={answer === option}
              onClick={() => onDraftChange(answerQuestion(draft, question.q, option))}
            >
              {option}
            </button>
          ))}
        </div>
      )}

      <input
        id={`clarify-${index}`}
        className="clarify__input"
        value={answer}
        maxLength={MAX_ANSWER_CHARS}
        onChange={(event) => {
          const next = event.target.value;
          // An emptied box deletes the answer rather than storing an empty one, so
          // the completion invariant still holds and the customer can start over.
          onDraftChange(
            next.trim().length === 0
              ? clearAnswer(draft, question.q)
              : answerQuestion(draft, question.q, next),
          );
        }}
        placeholder={t('placeholder')}
        autoComplete="off"
      />
    </li>
  );
}
