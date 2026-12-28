import { Suspense, lazy, useMemo } from 'react';
import { formatDate, formatMoney, formatMoneyShort } from '../lib/format';
import { Cell, Loading, Table } from './ui';

const Chart = lazy(() => import('react-apexcharts'));

const DAY_MS = 86400000;
const HEIGHT = 280;
const COLORS = ['#0d9488', '#b45309'];
const COLUMNS = [
  { key: 'period', label: 'Period' },
  { key: 'sales', label: 'Sales', numeric: true },
  { key: 'purchases', label: 'Purchases', numeric: true },
];

const months = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const shortMonths = new Intl.DateTimeFormat('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const isDay = (period) => period.length === 10;
const monthStart = (period) => new Date(`${period}-01T00:00:00Z`);
const fullLabel = (period) => (isDay(period) ? formatDate(period) : months.format(monthStart(period)));
const axisLabel = (period) => (isDay(period) ? String(Number(period.slice(8))) : shortMonths.format(monthStart(period)));

// Reports skip days and months without entries, which would hide the gaps on the axis.
export function fillPeriods(series, { from, to }, periodLength) {
  const known = new Map(series.map((row) => [row.period, row]));
  const periods = new Set();
  for (let day = Date.parse(from); day <= Date.parse(to); day += DAY_MS) {
    periods.add(new Date(day).toISOString().slice(0, periodLength));
  }
  return [...periods].map((period) => known.get(period) ?? { period, salePaise: 0, purchasePaise: 0 });
}

const chartOptions = (rows) => ({
  chart: { toolbar: { show: false }, zoom: { enabled: false }, animations: { enabled: false }, fontFamily: 'inherit', foreColor: '#475569' },
  colors: COLORS,
  plotOptions: { bar: { columnWidth: `${Math.min(70, rows.length * 8)}%`, borderRadius: 2, borderRadiusApplication: 'end' } },
  // Purchases are outlined rather than solid, so the two are not told apart by colour alone.
  fill: { opacity: [1, 0.25] },
  stroke: { show: true, width: 1.5, colors: COLORS },
  dataLabels: { enabled: false },
  legend: { position: 'top', horizontalAlign: 'left' },
  grid: { borderColor: '#e2e8f0' },
  xaxis: {
    categories: rows.map(({ period }) => axisLabel(period)),
    labels: { rotate: 0, hideOverlappingLabels: true },
    axisTicks: { show: false },
  },
  yaxis: { labels: { formatter: (rupees) => formatMoneyShort(rupees * 100) } },
  tooltip: {
    shared: true,
    intersect: false,
    x: { formatter: (_value, { dataPointIndex }) => fullLabel(rows[dataPointIndex].period) },
    y: { formatter: (rupees) => formatMoney(rupees * 100) },
  },
});

// An outlined bar of zero height still draws its outline, so empty periods are left out.
const toBar = (paise) => (paise ? paise / 100 : null);

export default function SalesPurchasesChart({ rows }) {
  const options = useMemo(() => chartOptions(rows), [rows]);
  const series = useMemo(
    () => [
      { name: 'Sales', data: rows.map(({ salePaise }) => toBar(salePaise)) },
      { name: 'Purchases', data: rows.map(({ purchasePaise }) => toBar(purchasePaise)) },
    ],
    [rows],
  );

  return (
    <>
      <div role="img" aria-label="Bar chart of sales and purchases. The same figures are in the table below." style={{ minHeight: HEIGHT }}>
        <Suspense fallback={<Loading />}>
          <Chart type="bar" height={HEIGHT} options={options} series={series} />
        </Suspense>
      </div>
      <details className="mt-2 text-sm">
        <summary className="w-fit cursor-pointer rounded text-slate-600 hover:text-slate-900">Show as table</summary>
        <Table label="Sales and purchases by period" columns={COLUMNS}>
          {rows.map(({ period, salePaise, purchasePaise }) => (
            <tr key={period}>
              <Cell>{fullLabel(period)}</Cell>
              <Cell numeric>{formatMoney(salePaise)}</Cell>
              <Cell numeric>{formatMoney(purchasePaise)}</Cell>
            </tr>
          ))}
        </Table>
      </details>
    </>
  );
}
