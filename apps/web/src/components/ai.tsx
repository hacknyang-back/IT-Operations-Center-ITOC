import {
  type AiReason,
  type AiVerdict,
  type CheckedItem,
  type CheckedSkill,
  type PcState,
  WINDOWS_CHECK_ITEMS,
  type WindowsFacts,
} from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { Phone, Unplug } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { aiContextQuery } from '@/lib/ai';
import { Facts } from './panel';

const TONE: Record<PcState, string> = {
  OK: 'ok',
  CAUTION: 'warn',
  DANGER: 'err',
  UNKNOWN: 'warn',
  STALE: '',
  NONE: '',
};

export function StateBadge({ state }: { state: PcState }) {
  const { t } = useTranslation('enums');
  return <span className={`hn-badge ${TONE[state]}`}>{t(`pcState.${state}`)}</span>;
}

/** 이미 실행했거나 이상한 일이 생긴 사람이 가장 먼저 볼 것. 점검보다 위에 둔다. */
export function Emergency() {
  const { t } = useTranslation('ai');
  const { data } = useQuery(aiContextQuery);
  return (
    <section className="hn-guard err mb-4 grid gap-2" aria-label={t('emergency.title')}>
      <h2 className="m-0 text-lg font-bold">{t('emergency.title')}</h2>
      <ol className="m-0 grid list-none gap-1.5 p-0 text-base">
        <li className="flex items-start gap-2">
          <Unplug className="hn-i mt-0.5" aria-hidden />
          <span>
            <b>{t('emergency.unplug')}</b> {t('emergency.unplugHow')}
          </span>
        </li>
        <li className="flex items-start gap-2">
          <Phone className="hn-i mt-0.5" aria-hidden />
          <span>
            <b>{t('emergency.call')}</b>{' '}
            {data?.helpPhone && (
              <b className="font-mono" translate="no" data-testid="help-phone">
                {data.helpPhone}
              </b>
            )}
          </span>
        </li>
      </ol>
      <p className="text-sm">{t('emergency.keep')}</p>
    </section>
  );
}

function Reasons({ reasons, nothing }: { reasons: readonly AiReason[]; nothing?: string }) {
  const { t } = useTranslation('enums');
  const { t: ta } = useTranslation('ai');
  if (reasons.length === 0)
    return <span className="text-fg-2">{nothing ?? ta('result.nothing')}</span>;
  return (
    <ul className="m-0 list-none p-0">
      {reasons.map((r) => (
        <li key={r}>{t(`aiReason.${r}`)}</li>
      ))}
    </ul>
  );
}

/** 점검 결과 표. 직원 화면과 IT팀 화면이 같은 것을 본다. */
export function CheckResult({
  verdict,
  items,
  skills,
  windows,
}: {
  verdict: AiVerdict;
  items: readonly CheckedItem[];
  skills: readonly CheckedSkill[];
  windows: WindowsFacts | null;
}) {
  const { t } = useTranslation('ai');
  const basics = items.filter((i) => WINDOWS_CHECK_ITEMS.some((w) => w === i.item));
  return (
    <div className="grid gap-4">
      <p className={`hn-guard ${TONE[verdict]}`}>{t(`result.meaning.${verdict}`)}</p>
      {basics.length > 0 && <h3 className="m-0 text-base font-bold">{t('result.ai')}</h3>}
      <Items items={items.filter((i) => !basics.includes(i))} skills={skills} />
      {skills.length > 0 && <SkillTable skills={skills} />}
      {basics.length > 0 && (
        <>
          <h3 className="m-0 text-base font-bold">{t('result.windows')}</h3>
          <Items items={basics} />
          {windows && <Basics facts={windows} />}
        </>
      )}
    </div>
  );
}

/** PC가 보낸 날짜와 이름. 못 본 것은 비워 두지 않고 "확인 불가"로 적는다. */
function Basics({ facts }: { facts: WindowsFacts }) {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const antivirus = facts.antivirus && te(`antivirus.${facts.antivirus}`);
  const rows: [string, ReactNode][] = [
    [
      t('result.antivirus'),
      antivirus ? [antivirus, facts.antivirusName].filter(Boolean).join(' · ') : t('result.unseen'),
    ],
    [t('result.updatedOn'), facts.updatedOn ?? t('result.unseen')],
  ];
  if (facts.antivirus === 'DEFENDER')
    rows.push([t('result.signatureOn'), facts.signatureOn ?? t('result.unseen')]);
  if (facts.detections.length > 0)
    rows.push([
      t('result.found'),
      <span key="d" translate="no" className="break-all">
        {facts.detections.map((d) => `${d.on} ${d.name}`).join(', ')}
      </span>,
    ]);
  return (
    <>
      <Facts items={rows} />
      {facts.startup.length > 0 && (
        <div className="hn-table-wrap">
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('result.program')}</th>
                <th scope="col">{t('result.signature')}</th>
              </tr>
            </thead>
            <tbody>
              {facts.startup.map((s, n) => (
                // 같은 이름이 여러 곳에 등록될 수 있다. 순서는 바뀌지 않는다.
                <tr key={`${n}-${s.name}`}>
                  <td className="break-all font-semibold" translate="no">
                    {s.name}
                  </td>
                  <td data-label={t('result.signature')}>{te(`signature.${s.signature}`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-sm text-fg-2">{t('result.startupNote')}</p>
    </>
  );
}

function Items({
  items,
  skills = [],
}: {
  items: readonly CheckedItem[];
  skills?: readonly CheckedSkill[];
}) {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  return (
    <div className="hn-table-wrap">
      <table className="hn-table stack">
        <thead>
          <tr>
            <th scope="col">{t('result.item')}</th>
            <th scope="col">{t('result.verdict')}</th>
            <th scope="col">{t('result.count')}</th>
            <th scope="col">{t('result.reason')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.item}>
              <td className="font-semibold">{te(`aiItem.${i.item}`)}</td>
              <td data-label={t('result.verdict')}>
                <StateBadge state={i.verdict} />
              </td>
              <td data-label={t('result.count')}>{i.count}</td>
              <td data-label={t('result.reason')}>
                <Reasons
                  reasons={i.reasons}
                  // 승인한 스킬에서 찾은 것은 판정에 넣지 않을 뿐, 찾지 못한 것이 아니다.
                  nothing={
                    i.item === 'SKILLS' && skills.some((s) => s.reasons.length > 0)
                      ? t('result.onlyApproved')
                      : undefined
                  }
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SkillTable({ skills }: { skills: readonly CheckedSkill[] }) {
  const { t } = useTranslation('ai');
  return (
    <div className="hn-table-wrap">
      <table className="hn-table stack">
        <thead>
          <tr>
            <th scope="col">{t('result.skill')}</th>
            <th scope="col">{t('result.verdict')}</th>
            <th scope="col">{t('result.reason')}</th>
            <th scope="col">{t('result.hash')}</th>
          </tr>
        </thead>
        <tbody>
          {skills.map((s, n) => (
            // 이름과 해시가 같은 스킬이 두 폴더에 있을 수 있다. 순서는 바뀌지 않는다.
            <tr key={`${n}-${s.name}`}>
              <td className="break-all font-semibold" translate="no">
                {s.name}
              </td>
              <td data-label={t('result.verdict')}>
                {s.approved && s.verdict === 'OK' ? (
                  <span className="hn-badge ok">{t('result.approved')}</span>
                ) : (
                  <StateBadge state={s.verdict} />
                )}
              </td>
              <td data-label={t('result.reason')}>
                <Reasons reasons={s.reasons} />
              </td>
              <td
                data-label={t('result.hash')}
                className="font-mono text-xs"
                translate="no"
                title={s.hash ?? undefined}
              >
                {s.hash?.slice(0, 12) ?? '-'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
