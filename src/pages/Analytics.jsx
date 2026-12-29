import { useState } from 'react';
import SalesPurchasesChart, { fillPeriods } from '../components/SalesPurchasesChart';
import { Card, Cell, EmptyState, Field, LinkButton, Loadable, PageHeader, Stat, StatGrid, Table } from '../components/ui';
import { formatDate, formatMoney, localDate } from '../lib/format';
import { useApi } from '../lib/useApi';

const lastMonths = (count) => (now) => ({ from: localDate(new Date(now.getFullYear(), now.getMonth() - count + 1, 1)), to: localDate(now) });

// The Indian financial year runs from April to March.
const financialYearStart = (now) => (now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1);

const PRESETS = {
  month: { label: 'This month', range: lastMonths(1) },
  quarter: { label: 'Last 3 months', range: lastMonths(3) },
  half: { label: 'Last 6 months', range: lastMonths(6) },
  year: { label: 'Last 12 months', range: lastMonths(12) },
  thisFy: { label: 'This financial year', range: (now) => ({ from: `${financialYearStart(now)}-04-01`, to: localDate(now) }) },
  lastFy: {
    label: 'Last financial year',
    range: (now) => ({ from: `${financialYearStart(now) - 1}-04-01`, to: `${financialYearStart(now)}-03-31` }),
  },
};

async function loadReport(preset) {
  const range = PRESETS[preset].range(new Date());
  return { range, ...(await window.UserAPI.reports.analytics(range)) };
}

const rankColumns = (nameLabel) => [
  { key: 'name', label: nameLabel },
  { key: 'sales', label: 'Sales', numeric: true },
  { key: 'share', label: 'Share of sales', numeric: true },
];

function RankCard({ title, nameLabel, rows, salePaise }) {
  return (
    <Card title={title}>
      {rows.length ? (
        <Table label={title} columns={rankColumns(nameLabel)}>
          {rows.map(({ id, name, totalPaise }) => (
            <tr key={id}>
              <Cell className="min-w-32 break-words">{name}</Cell>
              <Cell numeric>{formatMoney(totalPaise)}</Cell>
              <Cell numeric>{salePaise ? `${((totalPaise / salePaise) * 100).toFixed(1)}%` : '–'}</Cell>
            </tr>
          ))}
        </Table>
      ) : (
        <p className="py-2 text-sm text-ink-soft">No sales in this period.</p>
      )}
    </Card>
  );
}

const GST_COLUMNS = [
  { key: 'rate', label: 'Rate' },
  { key: 'taxable', label: 'Taxable value', numeric: true },
  { key: 'cgst', label: 'CGST', numeric: true },
  { key: 'sgst', label: 'SGST or UTGST', numeric: true },
  { key: 'igst', label: 'IGST', numeric: true },
];

function GstCard({ title, rows }) {
  const total = (key) => rows.reduce((sum, row) => sum + row[key], 0);
  const amounts = ({ taxablePaise, localTaxPaise, igstPaise }) => [taxablePaise, localTaxPaise / 2, localTaxPaise / 2, igstPaise];
  return (
    <Card title={title}>
      {rows.length ? (
        <Table label={title} columns={GST_COLUMNS}>
          {rows.map((row) => (
            <tr key={row.gstRateBp}>
              <Cell>{row.gstRateBp / 100}%</Cell>
              {amounts(row).map((paise, index) => (
                <Cell key={index} numeric>
                  {formatMoney(paise)}
                </Cell>
              ))}
            </tr>
          ))}
          <tr className="border-t !border-ink font-semibold">
            <Cell>Total</Cell>
            {amounts({ taxablePaise: total('taxablePaise'), localTaxPaise: total('localTaxPaise'), igstPaise: total('igstPaise') }).map((paise, index) => (
              <Cell key={index} numeric>
                {formatMoney(paise)}
              </Cell>
            ))}
          </tr>
        </Table>
      ) : (
        <p className="py-2 text-sm text-ink-soft">Nothing in this period.</p>
      )}
    </Card>
  );
}

function Report({ report: { range, totals, monthly, topProducts, topParties, gst } }) {
  const hasGst = gst.some(({ gstRateBp }) => gstRateBp > 0);
  if (!totals.count) {
    return (
      <Card>
        <EmptyState title="No bills in this period" message="Choose a longer period, or make a bill.">
          <LinkButton to="/form">New bill</LinkButton>
        </EmptyState>
      </Card>
    );
  }
  return (
    <>
      <StatGrid>
        <Stat label="Sales" value={formatMoney(totals.salePaise)} tone="text-in" />
        <Stat label="Purchases" value={formatMoney(totals.purchasePaise)} tone="text-out" />
        <Stat label="Sales minus purchases" value={formatMoney(totals.salePaise - totals.purchasePaise)} hint="Not profit: stock and expenses are not counted" />
        <Stat label="Bills" value={totals.count.toLocaleString('en-IN')} />
      </StatGrid>
      <div className="grid gap-x-10 gap-y-4 [&>*]:min-w-0 xl:grid-cols-2">
        <Card title="Sales and purchases by month" className="xl:col-span-2">
          <SalesPurchasesChart rows={fillPeriods(monthly, range, 7)} />
        </Card>
        <RankCard title="Products you sold the most" nameLabel="Product" rows={topProducts} salePaise={totals.salePaise} />
        <RankCard title="Customers who bought the most" nameLabel="Customer" rows={topParties} salePaise={totals.salePaise} />
        {hasGst && <GstCard title="GST on sales" rows={gst.filter(({ type }) => type === 'sale')} />}
        {hasGst && <GstCard title="GST on purchases" rows={gst.filter(({ type }) => type === 'purchase')} />}
      </div>
    </>
  );
}

export default function Analytics() {
  const [preset, setPreset] = useState('half');
  const request = useApi(() => loadReport(preset), [preset]);
  const range = request.data?.range;
  return (
    <>
      <PageHeader title="Reports" description={range ? `${formatDate(range.from)} to ${formatDate(range.to)}` : 'Sales and purchases over time'}>
        <Field label="Period" as="select" className="w-52" value={preset} onChange={(event) => setPreset(event.target.value)}>
          {Object.entries(PRESETS).map(([key, { label }]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Field>
      </PageHeader>
      <div aria-busy={request.loading}>
        <Loadable request={request}>{(report) => <Report report={report} />}</Loadable>
      </div>
    </>
  );
}
