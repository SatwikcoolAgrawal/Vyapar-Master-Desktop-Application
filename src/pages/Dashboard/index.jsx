import { useState } from 'react';
import { LuArrowDownLeft, LuArrowUpRight, LuCheck, LuFilePlus2 } from 'react-icons/lu';
import { Link, useNavigate } from 'react-router-dom';
import EntryTable from '../../components/EntryTable';
import PaymentModal from '../../components/PaymentModal';
import SalesPurchasesChart, { fillPeriods } from '../../components/SalesPurchasesChart';
import { Button, Card, Field, LinkButton, Loadable, PageTitle, Stat, StatGrid } from '../../components/ui';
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

const ACTIONS = [
  { label: 'New sale', hint: 'You sold goods', Icon: LuFilePlus2, tone: 'text-in', to: '/form', state: { start: { type: 'sale' } } },
  { label: 'New purchase', hint: 'You bought goods', Icon: LuFilePlus2, tone: 'text-out', to: '/form', state: { start: { type: 'purchase' } } },
  { label: 'Money received', hint: 'A customer paid you', Icon: LuArrowDownLeft, tone: 'text-in', pay: 'sale' },
  { label: 'Money paid', hint: 'You paid a supplier', Icon: LuArrowUpRight, tone: 'text-out', pay: 'purchase' },
];

const ACTION = 'flex min-h-16 w-full items-center gap-3 rounded border border-rule-strong bg-field px-3 py-2.5 text-left text-sm hover:border-ink hover:bg-wash';

function QuickActions({ onPay }) {
  return (
    <ul aria-label="What do you want to do?" className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(10.5rem,1fr))] gap-3">
      {ACTIONS.map(({ label, hint, Icon, tone, to, state, pay }) => {
        const content = (
          <>
            <Icon size={22} aria-hidden="true" className={`shrink-0 ${tone}`} />
            <span className="min-w-0">
              <span className="block font-semibold">{label}</span>
              <span className="block text-xs text-ink-soft">{hint}</span>
            </span>
          </>
        );
        return (
          <li key={label}>
            {to ? (
              <Link to={to} state={state} className={ACTION}>
                {content}
              </Link>
            ) : (
              <button type="button" onClick={() => onPay(pay)} className={ACTION}>
                {content}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function AskBox() {
  const navigate = useNavigate();
  return (
    <form
      className="mt-4 flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const question = new FormData(event.currentTarget).get('question').trim();
        navigate('/assistant', { state: question ? { question } : undefined });
      }}
    >
      <Field label="Or tell the assistant what you need" name="question" className="min-w-0 flex-1" maxLength={4000} autoComplete="off" placeholder="For example: Make a bill for Ram, 10 bags of cement" />
      <Button type="submit" variant="secondary">
        Ask
      </Button>
    </form>
  );
}

function FirstSteps({ hasName, hasProducts }) {
  const steps = [
    { title: 'Tell us about your business', text: 'Your name, address and GSTIN go on your bills.', to: '/user', action: 'Add details', done: hasName },
    { title: 'Add what you sell', text: 'Name, unit and rate. You can also add products while making a bill.', to: '/products', action: 'Add products', done: hasProducts },
    { title: 'Make your first bill', text: 'This page then shows who has to pay you, and whom you have to pay.', to: '/form', action: 'Make a bill' },
  ];
  const next = steps.findIndex(({ done }) => !done);
  return (
    <section className="pt-6">
      <h2 className="text-xl font-semibold">Start in three steps</h2>
      <ol className="mt-3 divide-y divide-rule border-y border-rule">
        {steps.map(({ title, text, to, action, done }, index) => (
          <li key={title} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
            <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${done ? 'border-in bg-in-wash text-in' : 'border-ink'}`}>
              {done ? <LuCheck /> : index + 1}
            </span>
            <div className="min-w-48 flex-1">
              <h3 className="font-semibold">
                {title}
                {done && <span className="sr-only"> (done)</span>}
              </h3>
              <p className="text-sm text-ink-soft">{text}</p>
            </div>
            {!done && (
              <LinkButton to={to} variant={index === next ? 'primary' : 'secondary'}>
                {action}
              </LinkButton>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Activity({ report: { month, series, overdueCount, recentSales, recentPurchases, pending } }) {
  return (
    <div className="pt-8">
      <StatGrid>
        <Stat label="Sales this month" value={formatMoney(month.salePaise)} tone="text-in" />
        <Stat label="Purchases this month" value={formatMoney(month.purchasePaise)} tone="text-out" />
        <Stat label="Late bills" value={overdueCount} tone={overdueCount ? 'text-warn' : 'text-ink'} hint="Not paid by their last date" />
      </StatGrid>
      <div className="grid gap-x-10 gap-y-4 [&>*]:min-w-0 xl:grid-cols-2">
        <EntriesCard
          title="Bills not fully paid"
          rows={pending}
          columns={PENDING_COLUMNS}
          filter={{ status: 'pending' }}
          emptyMessage="Every bill is fully paid."
          className="xl:col-span-2"
        />
        <Card title="This month, day by day" className="xl:col-span-2">
          {series.length ? <SalesPurchasesChart rows={fillPeriods(series, month, 10)} /> : <Quiet>No bills this month yet.</Quiet>}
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
  const { reports, parties, products, settings } = window.UserAPI;
  const [report, partyList, productList, { businessName }] = await Promise.all([reports.dashboard(), parties.list(), products.list(), settings.get()]);
  return { report, parties: partyList, hasName: Boolean(businessName), hasProducts: productList.length > 0 };
}

export default function Dashboard() {
  const request = useApi(loadDashboard);
  const [paying, setPaying] = useState(null);
  return (
    <>
      <PageTitle title="Home" description={formatDate(localDate())} />
      <QuickActions onPay={setPaying} />
      <AskBox />
      <Loadable request={request}>
        {({ report, parties, hasName, hasProducts }) => {
          const isNew = !report.recentSales.length && !report.recentPurchases.length;
          return (
            <>
              {isNew && <FirstSteps hasName={hasName} hasProducts={hasProducts} />}
              <Spread receivablePaise={report.receivablePaise} payablePaise={report.payablePaise} parties={parties} isNew={isNew} />
              {!isNew && <Activity report={report} />}
              {paying && (
                <PaymentModal
                  parties={parties}
                  type={paying}
                  onClose={() => setPaying(null)}
                  onSaved={() => {
                    setPaying(null);
                    request.reload();
                  }}
                />
              )}
            </>
          );
        }}
      </Loadable>
    </>
  );
}
