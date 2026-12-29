import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import PaymentModal from '../components/PaymentModal';
import { Button, Card, Cell, EmptyState, LinkButton, Loadable, PageHeader, Stat, StatGrid, Table, TypeLabel } from '../components/ui';
import { formatDate, formatMoney } from '../lib/format';
import { useApi } from '../lib/useApi';

const COLUMNS = [
  { key: 'date', label: 'Date' },
  { key: 'bill', label: 'Bill' },
  { key: 'details', label: 'Details' },
  { key: 'debit', label: 'You gave', numeric: true },
  { key: 'credit', label: 'You got', numeric: true },
  { key: 'balance', label: 'Balance', numeric: true },
  { key: 'side', label: 'To get or give', hidden: true },
];

const PAYMENT_METHODS = { cash: 'Cash', upi: 'UPI', bank: 'Bank', cheque: 'Cheque', other: 'Other' };

const standing = (paise) => {
  if (paise === 0) return 'Settled';
  return paise > 0 ? 'You will get' : 'You will give';
};

const RULED = 'border-l border-rule';
const CLOSING = 'border-b-[3px] [border-bottom-style:double] border-b-ink pt-3 font-semibold';

const sumOf = (lines, sign) => lines.reduce((sum, { amountPaise }) => (amountPaise * sign > 0 ? sum + Math.abs(amountPaise) : sum), 0);

const sideOf = (paise) => {
  if (paise === 0) return '';
  return paise > 0 ? 'to get' : 'to give';
};

function BalanceCells({ paise, className }) {
  return (
    <>
      <Cell numeric className={`${RULED} ${className}`}>
        {formatMoney(Math.abs(paise))}
      </Cell>
      <Cell className={`w-16 whitespace-nowrap !pl-0 text-xs text-ink-soft ${className}`}>{sideOf(paise)}</Cell>
    </>
  );
}

function LineDetails({ line: { kind, amountPaise, description } }) {
  const paymentType = amountPaise < 0 ? 'received' : 'made';
  return (
    <>
      <TypeLabel type={kind === 'payment' ? paymentType : kind} />{' '}
      <span className="text-ink-soft">{kind === 'payment' ? (PAYMENT_METHODS[description] ?? description) : description}</span>
    </>
  );
}

function Statement({ party, lines, onChange }) {
  const [paying, setPaying] = useState(false);
  const balancePaise = party.receivablePaise - party.payablePaise;
  return (
    <>
      <PageHeader title={party.name} description={[party.phone, party.address, party.gstin && `GSTIN ${party.gstin}`].filter(Boolean).join(' · ')}>
        <LinkButton to="/parties" variant="secondary">
          Back to parties
        </LinkButton>
        {(party.receivablePaise > 0 || party.payablePaise > 0) && (
          <Button variant="secondary" onClick={() => setPaying(true)}>
            Record payment
          </Button>
        )}
        <LinkButton to="/form" state={{ start: { partyId: String(party.id) } }}>
          New bill
        </LinkButton>
      </PageHeader>
      <StatGrid>
        <Stat label="You will get" value={formatMoney(party.receivablePaise)} tone="text-in" />
        <Stat label="You will give" value={formatMoney(party.payablePaise)} tone="text-out" />
        <Stat label="In total" value={formatMoney(Math.abs(balancePaise))} hint={standing(balancePaise)} />
      </StatGrid>
      <Card title="Statement">
        {lines.length ? (
          <>
            <p className="mb-4 text-sm text-ink-soft">You gave: goods you sold and money you paid. You got: goods you bought and money you received.</p>
            <Table label="Statement" columns={COLUMNS}>
              {lines.map((line, index) => (
                <tr key={index}>
                  <Cell className="whitespace-nowrap">{formatDate(line.date)}</Cell>
                  <Cell>
                    <Link to={`/form/${line.entryId}`} aria-label={`Open bill ${line.label}`} className="whitespace-nowrap font-medium tabular-nums underline-offset-4 hover:underline">
                      {line.label}
                    </Link>
                  </Cell>
                  <Cell className="min-w-60 break-words">
                    <LineDetails line={line} />
                  </Cell>
                  <Cell numeric className={RULED}>
                    {line.amountPaise > 0 && formatMoney(line.amountPaise)}
                  </Cell>
                  <Cell numeric className={RULED}>
                    {line.amountPaise < 0 && formatMoney(-line.amountPaise)}
                  </Cell>
                  <BalanceCells paise={line.balancePaise} className="font-medium" />
                </tr>
              ))}
              <tr className="border-t !border-ink">
                <td colSpan={3} className="py-2.5 pt-3 font-semibold">
                  Balance now
                </td>
                <Cell numeric className={`${RULED} ${CLOSING}`}>
                  {formatMoney(sumOf(lines, 1))}
                </Cell>
                <Cell numeric className={`${RULED} ${CLOSING}`}>
                  {formatMoney(sumOf(lines, -1))}
                </Cell>
                <BalanceCells paise={lines.at(-1).balancePaise} className={CLOSING} />
              </tr>
            </Table>
          </>
        ) : (
          <EmptyState title="No bills with this party yet">
            <LinkButton to="/form" state={{ start: { partyId: String(party.id) } }}>
              New bill
            </LinkButton>
          </EmptyState>
        )}
      </Card>
      {paying && (
        <PaymentModal
          parties={[party]}
          type={party.receivablePaise > 0 ? 'sale' : 'purchase'}
          partyId={party.id}
          onClose={() => setPaying(false)}
          onSaved={() => {
            setPaying(false);
            onChange();
          }}
        />
      )}
    </>
  );
}

export default function PartyStatement() {
  const { id } = useParams();
  const request = useApi(() => window.UserAPI.parties.statement(Number(id)), [id]);
  return <Loadable request={request}>{(statement) => <Statement {...statement} onChange={request.reload} />}</Loadable>;
}
