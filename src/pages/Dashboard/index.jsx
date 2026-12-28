import { Link } from 'react-router-dom';
import EntryTable from '../../components/EntryTable';
import SalesPurchasesChart, { fillPeriods } from '../../components/SalesPurchasesChart';
import { Card, EmptyState, LinkButton, Loadable, PageHeader, Stat, StatGrid } from '../../components/ui';
import { formatMoney } from '../../lib/format';
import { useApi } from '../../lib/useApi';

const RECENT_COLUMNS = ['bill', 'date', 'party', 'total', 'status'];
const PENDING_COLUMNS = ['bill', 'type', 'party', 'product', 'due', 'balance', 'status'];

function EntriesCard({ title, rows, columns, filter, emptyMessage }) {
  const viewAll = (
    <Link to="/history" state={filter} aria-label={`View all: ${title}`} className="text-sm font-medium text-teal-800 hover:underline">
      View all
    </Link>
  );
  return (
    <Card title={title} action={rows.length > 0 && viewAll}>
      {rows.length ? <EntryTable label={title} rows={rows} columns={columns} /> : <p className="py-6 text-center text-sm text-slate-600">{emptyMessage}</p>}
    </Card>
  );
}

function FirstRun() {
  return (
    <Card>
      <EmptyState
        title="Your ledger is empty"
        message="Record your first sale or purchase. You can add the party and the product while you fill in the entry."
      >
        <LinkButton to="/form">Record first entry</LinkButton>
        <LinkButton to="/user" variant="secondary">
          Set up business profile
        </LinkButton>
      </EmptyState>
    </Card>
  );
}

function Overview({ report }) {
  const { month, series, receivablePaise, payablePaise, overdueCount, recentSales, recentPurchases, pending } = report;
  return (
    <>
      <StatGrid>
        <Stat label="Sales this month" value={formatMoney(month.salePaise)} />
        <Stat label="Purchases this month" value={formatMoney(month.purchasePaise)} />
        <Stat label="Amount to receive" value={formatMoney(receivablePaise)} hint="Unpaid on sales" />
        <Stat label="Amount to pay" value={formatMoney(payablePaise)} hint="Unpaid on purchases" />
        <Stat label="Overdue bills" value={overdueCount} hint="Past their due date" />
      </StatGrid>
      <div className="grid gap-4 [&>*]:min-w-0 xl:grid-cols-2">
        <Card title="Sales and purchases this month, by day" className="xl:col-span-2">
          {series.length ? (
            <SalesPurchasesChart rows={fillPeriods(series, month, 10)} />
          ) : (
            <p className="py-6 text-center text-sm text-slate-600">No entries this month yet.</p>
          )}
        </Card>
        <EntriesCard title="Recent sales" rows={recentSales} columns={RECENT_COLUMNS} filter={{ type: 'sale' }} emptyMessage="No sales recorded yet." />
        <EntriesCard
          title="Recent purchases"
          rows={recentPurchases}
          columns={RECENT_COLUMNS}
          filter={{ type: 'purchase' }}
          emptyMessage="No purchases recorded yet."
        />
        <div className="xl:col-span-2">
          <EntriesCard title="Pending bills" rows={pending} columns={PENDING_COLUMNS} filter={{ status: 'pending' }} emptyMessage="Every bill is fully paid." />
        </div>
      </div>
    </>
  );
}

export default function Dashboard() {
  const request = useApi(() => window.UserAPI.reports.dashboard());
  return (
    <>
      <PageHeader title="Dashboard" description="How the business stands today">
        <LinkButton to="/form">New entry</LinkButton>
      </PageHeader>
      <Loadable request={request}>
        {(report) => (report.recentSales.length || report.recentPurchases.length ? <Overview report={report} /> : <FirstRun />)}
      </Loadable>
    </>
  );
}
