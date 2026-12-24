import {
  isOpen,
  type TicketPriority,
  type TicketStatus,
  type TicketTransition,
} from '@itoc/shared';
import { Check } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDateTime, formatShort } from '@/lib/format';

export type Transition = { to: TicketStatus; requires: TicketTransition['requires'] | null };

const STATUS_CLASS: Record<TicketStatus, string> = {
  NEW: 'warn',
  ASSIGNED: '',
  IN_PROGRESS: 'brand',
  ON_HOLD: 'warn',
  RESOLVED: 'ok',
  CLOSED: '',
  CANCELED: '',
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  const { t } = useTranslation('enums');
  return <span className={`hn-badge ${STATUS_CLASS[status]}`}>{t(`status.${status}`)}</span>;
}

const PRIORITY_CLASS: Record<TicketPriority, string> = { P1: 'err', P2: 'warn', P3: '', P4: '' };

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  const { t } = useTranslation('enums');
  return (
    <span className={`hn-badge ${PRIORITY_CLASS[priority]}`}>{t(`priority.${priority}`)}</span>
  );
}

/** 안 읽은 수. 없으면 아무것도 그리지 않는다. */
export function Unread({ count }: { count: number }) {
  const { t } = useTranslation('tickets');
  if (count === 0) return null;
  return (
    <span className="itoc-count">
      <span aria-hidden>{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{t('unread', { count })}</span>
    </span>
  );
}

export const isOverdue = (t: { status: TicketStatus; dueAt: Date | null }) =>
  isOpen(t.status) && t.dueAt !== null && t.dueAt < new Date();

/** 목표 시각. 미완료인데 지났으면 '지연'을 글자로도 표시한다. */
export function Due({ ticket }: { ticket: { status: TicketStatus; dueAt: Date | null } }) {
  const { t } = useTranslation('tickets');
  if (!ticket.dueAt) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Time value={ticket.dueAt} />
      {isOverdue(ticket) && <span className="hn-badge err">{t('overdue')}</span>}
    </span>
  );
}

export function Time({ value }: { value: Date }) {
  return (
    <time
      dateTime={value.toISOString()}
      title={formatDateTime(value)}
      className="whitespace-nowrap tabular-nums"
    >
      {formatShort(value)}
    </time>
  );
}

const STEPS = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const;

/** 택배 조회처럼 지금 어느 단계인지 보여 준다. */
export function Steps({ status, label }: { status: TicketStatus; label: string }) {
  const { t } = useTranslation('enums');
  if (status === 'CANCELED') return <StatusBadge status={status} />;
  const current = STEPS.indexOf(status === 'ON_HOLD' ? 'IN_PROGRESS' : status);
  return (
    <ol className="itoc-steps" aria-label={label}>
      {STEPS.map((step, i) => {
        const done = i < current || status === 'CLOSED';
        return (
          <li
            key={step}
            data-state={done ? 'done' : i === current ? 'current' : 'todo'}
            aria-current={i === current ? 'step' : undefined}
          >
            <span className="mark" aria-hidden>
              {done ? <Check size={16} strokeWidth={3} /> : i + 1}
            </span>
            {t(`status.${i === current ? status : step}`)}
          </li>
        );
      })}
    </ol>
  );
}
