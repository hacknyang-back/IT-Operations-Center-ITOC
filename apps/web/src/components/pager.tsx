import { useTranslation } from 'react-i18next';

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation();
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <nav className="hn-table-foot" aria-label={t('pager.label')}>
      <span role="status">{t('pager.range', { total, from: Math.min(from, total), to })}</span>
      <span className="spacer" />
      <button
        type="button"
        className="hn-btn sm"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        {t('pager.prev')}
      </button>
      <button
        type="button"
        className="hn-btn sm"
        disabled={to >= total}
        onClick={() => onPage(page + 1)}
      >
        {t('pager.next')}
      </button>
    </nav>
  );
}
