import { Link, useParams } from 'react-router-dom';
import { Card, Cell, EmptyState, LinkButton, Loadable, PageHeader, Stat, StatGrid, Table, TypeLabel } from '../components/ui';
import { formatDate, formatMoney } from '../lib/format';
import { useApi } from '../lib/useApi';

const COLUMNS = [
  { key: 'date', label: 'Date' },
  { key: 'bill', label: 'Bill' },
  { key: 'details', label: 'Details' },
  { key: 'debit', label: 'Debit', numeric: true },
  { key: 'credit', label: 'Credit', numeric: true },
  { key: 'balance', label: 'Balance', numeric: true },
];

const PAYMENT_METHODS = { cash: 'Cash', upi: 'UPI', bank: 'Bank', cheque: 'Cheque', other: 'Other' };

const standing = (paise) => {
  if (paise === 0) return 'Settled';
  return paise > 0 ? 'They owe you' : 'You owe them';
};

function LineDetails({ line }) {
  if (line.kind !== 'payment') {
    return (
      <>
        <TypeLabel type={line.kind} /> <span className="text-slate-600">{line.description}</span>
      </>
    );
  }
  return (
    <>
      <span className="font-medium">{line.amountPaise < 0 ? 'Payment received' : 'Payment made'}</span>{' '}
      <span className="text-slate-600">{PAYMENT_METHODS[line.description] ?? line.description}</span>
    </>
  );
}

function Statement({ party, lines }) {
  const balancePaise = party.receivablePaise - party.payablePaise;
  return (
    <>
      <PageHeader title={party.name} description={[party.phone, party.address].filter(Boolean).join(' · ')}>
        <LinkButton to="/parties" variant="secondary">
          All parties
        </LinkButton>
      </PageHeader>
      <StatGrid>
        <Stat label="They owe you" value={formatMoney(party.receivablePaise)} />
        <Stat label="You owe them" value={formatMoney(party.payablePaise)} />
        <Stat label="Net balance" value={formatMoney(balancePaise)} hint={standing(balancePaise)} />
      </StatGrid>
      <Card title="Statement">
        {lines.length ? (
          <>
            <p className="mb-2 text-sm text-slate-600">A positive balance means they owe you. A negative balance means you owe them.</p>
            <Table label="Statement" columns={COLUMNS}>
              {lines.map((line, index) => (
                <tr key={index}>
                  <Cell className="whitespace-nowrap">{formatDate(line.date)}</Cell>
                  <Cell>
                    <Link to={`/form/${line.entryId}`} aria-label={`Open bill ${line.entryId}`} className="font-medium text-teal-800 hover:underline">
                      #{line.entryId}
                    </Link>
                  </Cell>
                  <Cell className="min-w-44 break-words">
                    <LineDetails line={line} />
                  </Cell>
                  <Cell numeric>{line.amountPaise > 0 && formatMoney(line.amountPaise)}</Cell>
                  <Cell numeric>{line.amountPaise < 0 && formatMoney(-line.amountPaise)}</Cell>
                  <Cell numeric className="font-medium">
                    {formatMoney(line.balancePaise)}
                  </Cell>
                </tr>
              ))}
            </Table>
          </>
        ) : (
          <EmptyState title="No entries with this party yet">
            <LinkButton to="/form">New entry</LinkButton>
          </EmptyState>
        )}
      </Card>
    </>
  );
}

export default function PartyStatement() {
  const { id } = useParams();
  const request = useApi(() => window.UserAPI.parties.statement(Number(id)), [id]);
  return <Loadable request={request}>{(statement) => <Statement {...statement} />}</Loadable>;
}
