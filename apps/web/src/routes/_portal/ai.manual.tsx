import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Code, User } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Emergency } from '@/components/ai';
import { Facts, Panel } from '@/components/panel';
import { aiContextQuery } from '@/lib/ai';

export const Route = createFileRoute('/_portal/ai/manual')({ component: Manual });

/** 회사 매뉴얼 원문의 순서와 줄 수. 글은 i18n의 ai.manual에 있다. */
const RULES = [
  { key: 'allowed', staff: 3, dev: 3 },
  { key: 'ask', staff: 3, dev: 4 },
  { key: 'never', staff: 3, dev: 4 },
] as const;
const DONE = [
  { key: 'installed', lines: 3 },
  { key: 'ran', lines: 4 },
  { key: 'leaked', lines: 3 },
] as const;

function Manual() {
  const { t } = useTranslation('ai');
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow">
            <Link to="/ai" className="text-brand-text">
              {t('home.title')}
            </Link>
          </p>
          <h1 className="hn-h1">{t('manual.title')}</h1>
        </div>
      </div>
      <Emergency />
      <div className="mb-4">
        <Facts
          items={(['target', 'account', 'owner', 'since'] as const).map(
            (k) => [t(`manual.facts.${k}`), t(`manual.facts.${k}Value`)] as const,
          )}
        />
      </div>
      <div className="grid gap-4">
        {RULES.map(({ key, staff, dev }) => (
          <Panel key={key} title={t(`manual.${key}.title`)}>
            <div className="grid gap-4 md:grid-cols-2">
              <Group
                icon={<User className="hn-i" aria-hidden />}
                title={key === 'allowed' ? t('manual.allowed.staffTitle') : t('manual.staff')}
              >
                <Lines of={`${key}.staff`} count={staff} />
              </Group>
              <Group icon={<Code className="hn-i" aria-hidden />} title={t('manual.dev')}>
                <Lines of={`${key}.dev`} count={dev} />
              </Group>
            </div>
            {key === 'ask' && <p className="hn-guard mt-4 text-sm">{t('manual.ask.note')}</p>}
          </Panel>
        ))}
        <Panel title={t('manual.done.title')}>
          <Facts
            items={[
              [t('manual.done.who'), t('manual.done.whoValue')],
              [t('manual.done.how'), <HelpPhone key="phone" />],
            ]}
          />
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {DONE.map(({ key, lines }) => (
              <Group key={key} title={t(`manual.done.${key}Title`)}>
                <Lines of={`done.${key}`} count={lines} />
              </Group>
            ))}
          </div>
        </Panel>
        <Panel title={t('manual.unsure.title')}>
          <Lines of="unsure.list" count={3} />
        </Panel>
      </div>
      <h2 className="mt-6 mb-3 text-lg font-bold">{t('manual.more')}</h2>
      <div className="grid gap-4">
        <Panel title={t('manual.command.title')}>
          <Lines of="command" count={3} />
        </Panel>
        <Panel title={t('manual.check.title')}>
          <Lines of="check" count={3} />
          <p className="hn-guard mt-3 text-sm">{t('manual.check.note')}</p>
        </Panel>
      </div>
    </>
  );
}

function Group({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      <h3 className="m-0 mb-2 flex items-center gap-2 text-base font-bold">
        {icon}
        {title}
      </h3>
      {children}
    </div>
  );
}

function Lines({ of, count }: { of: string; count: number }) {
  const { t } = useTranslation('ai');
  return (
    <ul className="m-0 grid list-disc gap-1.5 pl-5">
      {[...'abcd'].slice(0, count).map((l) => (
        <li key={l}>{t(`manual.${of}.${l}` as 'manual.command.a')}</li>
      ))}
    </ul>
  );
}

/** "계정 관리"에 적은 IT팀 전화번호. 비어 있는 것과 불러오지 못한 것을 다르게 말한다. */
function HelpPhone() {
  const { t } = useTranslation('ai');
  const { data, isError } = useQuery(aiContextQuery);
  if (!data) return isError ? t('manual.done.phoneFailed') : '…';
  if (!data.helpPhone) return t('manual.done.phoneUnset');
  return (
    <b className="font-mono" translate="no" data-testid="manual-phone">
      {data.helpPhone}
    </b>
  );
}
