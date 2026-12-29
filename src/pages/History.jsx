import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import EntryTable from '../components/EntryTable';
import { useToast } from '../components/Toast';
import { Button, Card, EmptyState, Field, LinkButton, Loadable, PageHeader, Stat, StatGrid } from '../components/ui';
import { useAction } from '../components/useAction';
import { formatMoney } from '../lib/format';
import { useApi } from '../lib/useApi';

const PAGE_SIZE = 25;
const SEARCH_DELAY_MS = 250;
const NO_FILTERS = { search: '', type: '', status: '', from: '', to: '' };
const COLUMNS = ['bill', 'date', 'type', 'party', 'product', 'due', 'status', 'total', 'balance'];

const withoutBlanks = (filters) => Object.fromEntries(Object.entries(filters).filter(([, value]) => value));

function useDebounced(value, delay) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}

function Filters({ filters, onChange }) {
  const bind = (name) => ({ value: filters[name], onChange: (event) => onChange({ ...filters, [name]: event.target.value }) });
  return (
    <div role="search" className="mb-8 grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] items-end gap-x-3 gap-y-4">
      <Field label="Search" type="search" maxLength={120} placeholder="Party, product, note or bill no." className="col-span-full lg:col-span-2" {...bind('search')} />
      <Field label="Type" as="select" {...bind('type')}>
        <option value="">All</option>
        <option value="sale">Sale</option>
        <option value="purchase">Purchase</option>
      </Field>
      <Field label="Status" as="select" {...bind('status')}>
        <option value="">All</option>
        <option value="pending">Not fully paid</option>
        <option value="unpaid">Not paid at all</option>
        <option value="partial">Part paid</option>
        <option value="overdue">Late</option>
        <option value="paid">Paid</option>
      </Field>
      <Field label="From" type="date" max={filters.to || undefined} {...bind('from')} />
      <Field label="To" type="date" min={filters.from || undefined} {...bind('to')} />
      {Object.values(filters).some(Boolean) && (
        <Button variant="secondary" onClick={() => onChange(NO_FILTERS)}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

function Pager({ page, count, onPage }) {
  const first = page * PAGE_SIZE + 1;
  const last = Math.min(count, first + PAGE_SIZE - 1);
  return (
    <nav aria-label="Pages" className="mt-3 flex items-center justify-between gap-3 text-sm text-ink-soft">
      <p role="status" className="tabular-nums">
        {first}–{last} of {count}
      </p>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page === 0} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="secondary" disabled={last >= count} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  );
}

function Results({ result, page, onPage, filtered }) {
  if (!result.count) {
    return (
      <Card>
        {filtered ? (
          <EmptyState title="No bills match" message="Change what you searched for, or clear it, to see more." />
        ) : (
          <EmptyState title="No bills yet" message="The bills you make will be listed here.">
            <LinkButton to="/form">New bill</LinkButton>
          </EmptyState>
        )}
      </Card>
    );
  }
  return (
    <>
      <StatGrid>
        <Stat label="Sales" value={formatMoney(result.salePaise)} tone="text-in" />
        <Stat label="Purchases" value={formatMoney(result.purchasePaise)} tone="text-out" />
        <Stat label="You will get" value={formatMoney(result.receivablePaise)} tone="text-in" hint="Unpaid on these sales" />
        <Stat label="You will give" value={formatMoney(result.payablePaise)} tone="text-out" hint="Unpaid on these purchases" />
      </StatGrid>
      <Card>
        <EntryTable label="Bills" rows={result.rows} columns={COLUMNS} />
        <Pager page={page} count={result.count} onPage={onPage} />
      </Card>
    </>
  );
}

export default function History() {
  const toast = useToast();
  const { state: linkedFilters } = useLocation();
  const [{ filters, page }, setView] = useState({ filters: { ...NO_FILTERS, ...linkedFilters }, page: 0 });
  const search = useDebounced(filters.search, SEARCH_DELAY_MS);
  const filter = withoutBlanks({ ...filters, search });
  const request = useApi(
    () => window.UserAPI.entries.list({ ...filter, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
    [search, filters.type, filters.status, filters.from, filters.to, page],
  );
  const exporting = useAction(async () => {
    const { saved, path, count } = await window.UserAPI.files.exportCsv(withoutBlanks(filters));
    if (saved) toast.success(`Saved ${count} bills to ${path}`);
  }, toast.error);

  return (
    <>
      <PageHeader title="Bills" description="All your sales and purchases. Click a bill to open it.">
        <Button variant="secondary" disabled={exporting.busy || !request.data?.count} onClick={exporting.run}>
          Save for Excel
        </Button>
        <LinkButton to="/form">New bill</LinkButton>
      </PageHeader>
      <Filters filters={filters} onChange={(next) => setView({ filters: next, page: 0 })} />
      <div aria-busy={request.loading}>
        <Loadable request={request}>
          {(result) => (
            <Results
              result={result}
              page={page}
              onPage={(next) => setView({ filters, page: next })}
              filtered={Object.keys(filter).length > 0}
            />
          )}
        </Loadable>
      </div>
    </>
  );
}
