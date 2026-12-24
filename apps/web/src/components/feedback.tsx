import { type Feedback, isOpen, type TicketDetail } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { HandHelping, Lock } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { apiSend } from '@/lib/api';
import { useDraft } from '@/lib/drafts';
import { agentsQuery } from '@/lib/tickets';
import { Field, FormError } from './form';
import { NAME, Panel } from './panel';
import { Time } from './ticket-bits';

/** 담당자가 동료에게 묻고, 동료는 그 자리에서 답한다. 직원 화면에는 이 자료가 아예 가지 않는다. */
export function FeedbackPanel({
  ticket,
  userId,
  closed,
}: {
  ticket: TicketDetail;
  userId: number;
  closed: boolean;
}) {
  const { t } = useTranslation('feedback');
  const canAsk = isOpen(ticket.status) && ticket.assigneeId === userId;
  return (
    <Panel
      title={t('title')}
      icon={HandHelping}
      meta={
        <span className="itoc-memo-tag">
          <Lock className="hn-i sm" aria-hidden />
          {t('private')}
        </span>
      }
    >
      <div className="grid gap-4">
        {ticket.feedback.length === 0 && (
          <p className="text-sm text-fg-2">{canAsk ? t('emptyAsk') : t('empty')}</p>
        )}
        {ticket.feedback.map((f) => (
          <FeedbackItem key={f.id} feedback={f} userId={userId} closed={closed} />
        ))}
        {canAsk && <Ask ticket={ticket} userId={userId} />}
      </div>
    </Panel>
  );
}

/** 질문과 답 한 묶음. 내게 온 것이면 바로 답하고, 내가 물은 것이면 답이 오기 전까지 거둘 수 있다. */
export function FeedbackItem({
  feedback: f,
  userId,
  closed,
}: {
  feedback: Feedback;
  userId: number;
  closed: boolean;
}) {
  const { t } = useTranslation('feedback');
  const withdraw = useMutation({ mutationFn: () => apiSend('DELETE', `/api/feedback/${f.id}`) });
  const waiting = f.answer === null;
  return (
    <article className="grid gap-2 border-l-2 border-line-strong pl-3">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-2">
        <span>
          <Trans
            t={t}
            i18nKey="fromTo"
            values={{ from: f.askedByName, to: f.askedToName }}
            components={NAME}
          />
        </span>
        <Time value={f.createdAt} />
        {waiting && <span className={`hn-badge ${closed ? '' : 'warn'}`}>{t('waiting')}</span>}
        {waiting && !closed && f.askedBy === userId && (
          <button
            type="button"
            className="hn-btn ghost sm ml-auto"
            disabled={withdraw.isPending}
            onClick={() => withdraw.mutate()}
          >
            {t('withdraw')}
          </button>
        )}
      </p>
      <p className="whitespace-pre-wrap break-words" translate="no">
        {f.question}
      </p>
      <FormError error={withdraw.error} />
      {f.answer !== null && f.answeredAt && (
        <div className="rounded-md border border-line bg-surface p-3">
          <p className="flex flex-wrap gap-x-2 text-xs text-fg-2">
            <b translate="no">{f.askedToName}</b>
            <Time value={f.answeredAt} />
          </p>
          <p className="mt-1 whitespace-pre-wrap break-words" translate="no">
            {f.answer}
          </p>
        </div>
      )}
      {waiting && !closed && f.askedTo === userId && <Answer id={f.id} userId={userId} />}
    </article>
  );
}

function Answer({ id, userId }: { id: number; userId: number }) {
  const { t } = useTranslation('feedback');
  const [text, setText] = useDraft(`${userId}.feedback-${id}`);
  const save = useMutation({
    mutationFn: () => apiSend('POST', `/api/feedback/${id}/answer`, { answer: text }),
    onSuccess: () => setText(''),
  });
  return (
    <form
      className="grid gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label={t('answer')} hint={t('answerHint')}>
        {(control) => (
          <textarea
            {...control}
            className="hn-input"
            rows={2}
            maxLength={5000}
            required
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
          />
        )}
      </Field>
      <FormError error={save.error} />
      <button type="submit" className="hn-btn primary justify-self-end" disabled={save.isPending}>
        {t('answerSend')}
      </button>
    </form>
  );
}

function Ask({ ticket, userId }: { ticket: TicketDetail; userId: number }) {
  const { t } = useTranslation('feedback');
  const { data: agents = [] } = useQuery(agentsQuery);
  const [question, setQuestion] = useDraft(`${userId}.${ticket.id}.ask`);
  const ask = useMutation({
    mutationFn: (askedTo: number) =>
      apiSend('POST', `/api/tickets/${ticket.id}/feedback`, { askedTo, question }),
    onSuccess: () => setQuestion(''),
  });
  return (
    <form
      className="grid gap-3 border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        ask.mutate(Number(new FormData(e.currentTarget).get('askedTo')));
      }}
    >
      <Field label={t('askTo')} hint={ticket.isSensitive ? t('sensitiveHint') : undefined}>
        {(control) => (
          <select {...control} name="askedTo" className="hn-input" required defaultValue="">
            <option value="" disabled>
              {t('select', { ns: 'common' })}
            </option>
            {agents
              .filter((a) => a.id !== userId)
              .map((a) => (
                <option key={a.id} value={a.id} translate="no">
                  {a.name}
                </option>
              ))}
          </select>
        )}
      </Field>
      <Field label={t('question')} hint={t('questionHint')}>
        {(control) => (
          <textarea
            {...control}
            className="hn-input"
            rows={2}
            maxLength={2000}
            required
            value={question}
            onChange={(e) => setQuestion(e.currentTarget.value)}
          />
        )}
      </Field>
      <FormError error={ask.error} />
      <button type="submit" className="hn-btn justify-self-end" disabled={ask.isPending}>
        {t('ask')}
      </button>
    </form>
  );
}
