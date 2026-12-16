import type { DailyCount } from '@itoc/shared';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const SERIES = [
  ['received', 'var(--hn-chart-1)'],
  ['completed', 'var(--hn-chart-2)'],
] as const;

/** 날짜별 접수·완료. 숫자는 아래 표에서 근거 목록으로 이어진다. */
export function TrendChart({
  data,
  filters = {},
}: {
  data: DailyCount[];
  /** 보고서에서 고른 담당자·부서·유형 */
  filters?: object;
}) {
  const { t } = useTranslation('reports');
  const tick = { fill: 'var(--hn-text-2)', fontSize: 12 };
  return (
    <div className="grid gap-2">
      <div className="h-56" aria-hidden>
        <ResponsiveContainer>
          {/* 같은 값이 아래 표에 있어 낭독기에서는 숨기고, 초점도 받지 않게 한다. */}
          <LineChart
            data={data}
            margin={{ top: 8, right: 12, bottom: 0, left: 0 }}
            accessibilityLayer={false}
          >
            <CartesianGrid vertical={false} stroke="var(--hn-chart-grid)" />
            <XAxis
              dataKey="day"
              tickFormatter={(day: string) => day.slice(5).replace('-', '/')}
              tick={tick}
              tickLine={false}
              axisLine={{ stroke: 'var(--hn-chart-grid)' }}
              minTickGap={24}
            />
            <YAxis width={32} allowDecimals={false} tick={tick} tickLine={false} axisLine={false} />
            <Tooltip
              itemSorter={() => 0}
              cursor={{ stroke: 'var(--hn-line-strong)' }}
              contentStyle={{
                background: 'var(--hn-bg-panel)',
                border: '1px solid var(--hn-line-strong)',
                borderRadius: 'var(--hn-r-btn)',
                fontSize: 12,
              }}
              labelStyle={{ color: 'var(--hn-text)', fontWeight: 600 }}
              itemStyle={{ color: 'var(--hn-text)' }}
            />
            <Legend
              verticalAlign="top"
              align="right"
              iconType="plainline"
              itemSorter={null}
              formatter={(name: string) => <span className="text-xs text-fg">{name}</span>}
            />
            {SERIES.map(([key, color]) => (
              <Line
                key={key}
                dataKey={key}
                name={t(`metric.${key}`, { ns: 'enums' })}
                stroke={color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                dot={data.length <= 14 ? { r: 4, fill: color, strokeWidth: 0 } : false}
                activeDot={{ r: 5, stroke: 'var(--hn-bg-panel)', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer">{t('chart.table')}</summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="hn-table">
            <thead>
              <tr>
                <th scope="col">{t('report.day', { ns: 'enums' })}</th>
                <th scope="col">{t('metric.received', { ns: 'enums' })}</th>
                <th scope="col">{t('metric.completed', { ns: 'enums' })}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.day}>
                  <th scope="row" className="font-normal tabular-nums">
                    {d.day}
                  </th>
                  <td className="tabular-nums">
                    {d.received > 0 ? (
                      <Link
                        to="/tickets"
                        search={{ ...filters, createdFrom: d.day, createdTo: d.day }}
                        className="text-brand-text"
                      >
                        {d.received}
                      </Link>
                    ) : (
                      0
                    )}
                  </td>
                  <td className="tabular-nums">
                    {d.completed > 0 ? (
                      <Link
                        to="/tickets"
                        search={{ ...filters, resolvedFrom: d.day, resolvedTo: d.day }}
                        className="text-brand-text"
                      >
                        {d.completed}
                      </Link>
                    ) : (
                      0
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
