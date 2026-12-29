import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../components/Toast';
import { Button, Card, Cell, EmptyState, Field, LinkButton, Loadable, PageHeader, Stat, Table } from '../components/ui';
import { useAction } from '../components/useAction';
import { formatDate, formatMoney, localDate } from '../lib/format';
import { useApi } from '../lib/useApi';

const monthYear = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });
const shortMonth = new Intl.DateTimeFormat('en-IN', { month: 'short' });
const YEARS_BACK = 10;

const span = (year, month, months) => ({ from: localDate(new Date(year, month, 1)), to: localDate(new Date(year, month + months, 0)) });

// The financial year starts in April, and its quarters with it.
const KINDS = {
  month: { label: 'Month', months: 1, name: (start) => monthYear.format(start) },
  quarter: { label: 'Quarter', months: 3, name: (start, end) => `${shortMonth.format(start)} to ${shortMonth.format(end)} ${end.getFullYear()}` },
  year: { label: 'Financial year', months: 12, name: (start, end) => `April ${start.getFullYear()} to March ${end.getFullYear()}` },
};

export function periodsOf(kind, now = new Date()) {
  const { months, name } = KINDS[kind];
  const sinceApril = (now.getMonth() + 9) % 12;
  const first = now.getMonth() - (sinceApril % months);
  return Array.from({ length: (YEARS_BACK * 12) / months }, (_, index) => {
    const start = new Date(now.getFullYear(), first - index * months, 1);
    const end = new Date(start.getFullYear(), start.getMonth() + months - 1, 1);
    return { label: name(start, end), ...span(start.getFullYear(), start.getMonth(), months) };
  });
}

const SHOWN = {
  money: (value) => formatMoney(value),
  date: (value) => formatDate(value),
  number: (value) => value.toLocaleString('en-IN', { maximumFractionDigits: 3 }),
};
const isAmount = ({ type }) => type === 'money' || type === 'number';

function Part({ part: { name, note, columns, rows, count } }) {
  return (
    <details className="border-b border-rule">
      <summary className="cursor-pointer py-3 font-medium hover:bg-wash">{name}</summary>
      <div className="pb-6">
        {note && <p className="mb-3 text-sm text-ink-soft">{note}</p>}
        {rows.length ? (
          <Table label={name} columns={columns.map((column) => ({ key: column.title, label: column.title, numeric: isAmount(column) }))}>
            {rows.map((row, index) => (
              <tr key={index} className={row.bold ? 'font-semibold' : ''}>
                {(row.cells ?? row).map((value, column) => (
                  <Cell key={column} numeric={isAmount(columns[column])} className={columns[column].type ? 'whitespace-nowrap' : 'max-w-64 break-words'}>
                    {value === '' ? '' : (SHOWN[columns[column].type]?.(value) ?? value)}
                  </Cell>
                ))}
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-sm text-ink-soft">Nothing in this period.</p>
        )}
        {count > rows.length && (
          <p className="mt-3 text-sm text-ink-soft">
            These are the first {rows.length} of {count.toLocaleString('en-IN')} lines. The PDF and the Excel file have all of them.
          </p>
        )}
      </div>
    </details>
  );
}

function Question({ question: { key, text, options, answer, links }, onAnswer }) {
  return (
    <li className="py-3">
      <Field label={text} as="select" className="max-w-xl" value={answer} onChange={(event) => onAnswer({ key, value: event.target.value })}>
        <option value="" disabled>
          Choose an answer
        </option>
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Field>
      {links.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {links.map(({ label, to }) => (
            <Link key={to} to={to} aria-label={`Open bill ${label}`} className="font-medium underline underline-offset-4">
              {label}
            </Link>
          ))}
        </p>
      )}
    </li>
  );
}

const FIGURES = [
  { key: 'label', label: 'In the file' },
  { key: 'bills', label: 'Bills', numeric: true },
  { key: 'taxable', label: 'Taxable value', numeric: true },
  { key: 'tax', label: 'GST', numeric: true },
];

function GstReturn({ gstReturn: { unavailable, problems, questions, notes, figures, ready }, busy, onSave, onAnswer }) {
  if (unavailable) {
    return (
      <Card title="GST return file (GSTR-1)">
        <p className="text-sm text-ink-soft">{unavailable}</p>
      </Card>
    );
  }
  return (
    <Card title="GST return file (GSTR-1)">
      <p className="mb-4 text-sm text-ink-soft">
        A file with the sales of this period for the GST portal. Choose a quarter if you file every three months, and a month if you file every month. Show the file to your accountant before you file it.
      </p>
      {problems.length > 0 && (
        <>
          <h3 className="font-semibold text-warn">Put these right first</h3>
          <ul className="mb-4 divide-y divide-rule">
            {problems.map(({ text, label, to }, index) => (
              <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5 text-sm">
                <span className="min-w-0 flex-1 basis-72 break-words">{text}</span>
                {to && (
                  <Link to={to} className="font-medium underline underline-offset-4">
                    Open {label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {questions.length > 0 && (
        <>
          <h3 className="font-semibold">Answer these for the GST portal</h3>
          <ul className="mb-4 divide-y divide-rule">
            {questions.map((question) => (
              <Question key={question.key} question={question} onAnswer={onAnswer} />
            ))}
          </ul>
        </>
      )}
      {figures.length > 0 && (
        <Table label="In the GST return file" columns={FIGURES}>
          {figures.map(({ label, bills, taxablePaise, taxPaise }) => (
            <tr key={label}>
              <Cell>{label}</Cell>
              <Cell numeric>{bills.toLocaleString('en-IN')}</Cell>
              <Cell numeric>{formatMoney(taxablePaise)}</Cell>
              <Cell numeric>{formatMoney(taxPaise)}</Cell>
            </tr>
          ))}
        </Table>
      )}
      <ul className="my-4 list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
      <Button disabled={!ready || busy} onClick={onSave}>
        Save GST return file
      </Button>
      {!ready && <p className="mt-2 text-sm text-ink-soft">You can save the file when everything above is done.</p>}
    </Card>
  );
}

const bills = (count) => `${count.toLocaleString('en-IN')} ${count === 1 ? 'bill' : 'bills'}`;

function Overview({ view: { period, basis, summary, parts } }) {
  const lastDay = formatDate(period.to);
  return (
    <>
      <p className="mb-6 border-l-2 border-ink bg-wash px-3 py-2 text-sm">{basis}</p>
      <dl className="mb-8 grid grid-cols-[repeat(auto-fit,minmax(max(10rem,30%),1fr))] gap-x-6 gap-y-5">
        <Stat label="Sales" value={formatMoney(summary.salePaise)} hint={bills(summary.saleCount)} tone="text-in" />
        <Stat label="Purchases" value={formatMoney(summary.purchasePaise)} hint={bills(summary.purchaseCount)} tone="text-out" />
        <Stat label="Money received" value={formatMoney(summary.receivedPaise)} tone="text-in" />
        <Stat label="Money paid" value={formatMoney(summary.paidPaise)} tone="text-out" />
        <Stat label="Customers owe you" value={formatMoney(summary.receivablePaise)} hint={`On ${lastDay}`} />
        <Stat label="You owe suppliers" value={formatMoney(summary.payablePaise)} hint={`On ${lastDay}`} />
      </dl>
      <Card title="What is in the accounts">
        {parts.map((part) => (
          <Part key={part.name} part={part} />
        ))}
      </Card>
    </>
  );
}

const isEmpty = ({ summary }) => Object.values(summary).every((value) => value === 0);

export default function Accounts() {
  const toast = useToast();
  const [kind, setKind] = useState('year');
  const [from, setFrom] = useState(() => periodsOf('year')[0].from);
  const options = periodsOf(kind);
  const range = options.find((option) => option.from === from);
  const input = { from: range.from, to: range.to };
  const request = useApi(() => window.UserAPI.accounts.view(input), [kind, from]);
  const save = useAction(async (method) => {
    const { saved, path } = await window.UserAPI.accounts[method](input);
    if (saved) toast.success(`Saved to ${path}`);
  }, toast.error);
  const answer = useAction(async (value) => {
    await window.UserAPI.accounts.answer(value);
    await request.reload();
  }, toast.error);
  const canSave = request.data && !request.loading && !save.busy;

  return (
    <>
      <PageHeader title="Accounts" description="For your accountant, GST and income tax">
        <Button variant="secondary" disabled={!canSave} onClick={() => save.run('savePdf')}>
          Save as PDF
        </Button>
        <Button variant="secondary" disabled={!canSave} onClick={() => save.run('saveExcel')}>
          Save as Excel
        </Button>
      </PageHeader>
      <div className="mb-6 flex flex-wrap gap-4">
        <Field
          label="Accounts for a"
          as="select"
          className="w-44"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value);
            setFrom(periodsOf(event.target.value)[0].from);
          }}
        >
          {Object.entries(KINDS).map(([key, { label }]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </Field>
        <Field label={KINDS[kind].label} as="select" className="w-64" value={from} onChange={(event) => setFrom(event.target.value)}>
          {options.map((option) => (
            <option key={option.from} value={option.from}>
              {option.label}
            </option>
          ))}
        </Field>
      </div>
      <div aria-busy={request.loading}>
        <Loadable request={request}>
          {(view) =>
            isEmpty(view) ? (
              <Card>
                <EmptyState title="No bills or payments in this period" message="Choose another period, or make a bill.">
                  <LinkButton to="/form">New bill</LinkButton>
                </EmptyState>
              </Card>
            ) : (
              <>
                <Overview view={view} />
                {view.gstReturn && <GstReturn gstReturn={view.gstReturn} busy={save.busy || request.loading} onSave={() => save.run('saveReturn')} onAnswer={answer.run} />}
              </>
            )
          }
        </Loadable>
      </div>
    </>
  );
}
