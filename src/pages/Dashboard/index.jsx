import { Link } from 'react-router-dom';
import EntryTable from '../../components/EntryTable';
import SalesPurchasesChart, { fillPeriods } from '../../components/SalesPurchasesChart';
import { Card, LinkButton, Loadable, PageTitle, Stat, StatGrid } from '../../components/ui';
import { formatDate, formatMoney, localDate } from '../../lib/format';
import { useApi } from '../../lib/useApi';
import Spread from './Spread';

const RECENT_COLUMNS = ['bill', 'date', 'party', 'total'];
const PENDING_COLUMNS = ['bill', 'type', 'party', 'product', 'due', 'status', 'balance'];

const Quiet = ({ children }) => <p className="py-2 text-sm text-ink-soft">{children}</p>;

function EntriesCard({ title, rows, columns, filter, emptyMessage, className }) {
  const viewAll = (
    <Link to="/history" state={filter} aria-label={`View all: ${title}`} className="text-sm text-ink-soft underline underline-offset-4 hover:text-ink">
      View all
    </Link>
  );
  return (
    <Card title={title} action={rows.length > 0 && viewAll} className={className}>
      {rows.length ? <EntryTable label={title} rows={rows} columns={columns} /> : <Quiet>{emptyMessage}</Quiet>}
    </Card>
  );
}

function FirstEntry() {
  return (
    <section className="pt-6">
      <h2 className="text-xl font-semibold">Write the first line</h2>
      <p className="mt-1 max-w-lg text-sm text-ink-soft">
        Record a sale or a purchase, and this page fills in with who owes you and whom you owe. You can add the party and the product as you go.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <LinkButton to="/form">Record first entry</LinkButton>
        <LinkButton to="/user" variant="secondary">
          Set up business profile
        </LinkButton>
      </div>
    </section>
  );
}

function Activity({ report: { month, series, overdueCount, recentSales, recentPurchases, pending } }) {
  return (
    <div className="pt-8">
      <StatGrid>
        <Stat label="Sales this month" value={formatMoney(month.salePaise)} tone="text-in" />
        <Stat label="Purchases this month" value={formatMoney(month.purchasePaise)} tone="text-out" />
        <Stat label="Overdue bills" value={overdueCount} tone={overdueCount ? 'text-warn' : 'text-ink'} hint="Past their due date" />
      </StatGrid>
      <div className="grid gap-x-10 gap-y-4 [&>*]:min-w-0 xl:grid-cols-2">
        <EntriesCard
          title="Pending bills"
          rows={pending}
          columns={PENDING_COLUMNS}
          filter={{ status: 'pending' }}
          emptyMessage="Every bill is fully paid."
          className="xl:col-span-2"
        />
        <Card title="This month, day by day" className="xl:col-span-2">
          {series.length ? <SalesPurchasesChart rows={fillPeriods(series, month, 10)} /> : <Quiet>No entries this month yet.</Quiet>}
        </Card>
        <EntriesCard title="Recent sales" rows={recentSales} columns={RECENT_COLUMNS} filter={{ type: 'sale' }} emptyMessage="No sales recorded yet." />
        <EntriesCard
          title="Recent purchases"
          rows={recentPurchases}
          columns={RECENT_COLUMNS}
          filter={{ type: 'purchase' }}
          emptyMessage="No purchases recorded yet."
        />
      </div>
    </div>
  );
}

async function loadDashboard() {
  const [report, parties] = await Promise.all([window.UserAPI.reports.dashboard(), window.UserAPI.parties.list()]);
  return { report, parties };
}

export default function Dashboard() {
  const request = useApi(loadDashboard);
  const title = <PageTitle title="Dashboard" description={formatDate(localDate())} />;
  return (
    <>
      {!request.data && <div className="mb-6">{title}</div>}
      <Loadable request={request}>
        {({ report, parties }) => {
          const isNew = !report.recentSales.length && !report.recentPurchases.length;
          return (
            <>
              <Spread receivablePaise={report.receivablePaise} payablePaise={report.payablePaise} parties={parties} isNew={isNew} title={title} action={<LinkButton to="/form">New entry</LinkButton>} />
              {isNew ? <FirstEntry /> : <Activity report={report} />}
            </>
          );
        }}
      </Loadable>
    </>
  );
}
