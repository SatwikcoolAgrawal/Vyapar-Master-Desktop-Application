import { useState } from 'react';
import { LuTrash2 } from 'react-icons/lu';
import DeleteModal from '../../components/DeleteModal';
import { useToast } from '../../components/Toast';
import { Button, Card, Cell, Field, NumberField, Table } from '../../components/ui';
import { useAction } from '../../components/useAction';
import { formatDate, formatMoney, localDate, toPaise, toRupees } from '../../lib/format';

const METHODS = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', other: 'Other' };
const COLUMNS = [
  { key: 'date', label: 'Date' },
  { key: 'method', label: 'Method' },
  { key: 'amount', label: 'Amount', numeric: true },
  { key: 'actions', label: 'Actions', hidden: true },
];

function PaymentForm({ entry, onAdded }) {
  const toast = useToast();
  const { run, busy } = useAction(async (payment) => {
    const updated = await window.UserAPI.payments.add(payment);
    toast.success('Payment added');
    onAdded(updated);
  }, toast.error);

  const submit = (event) => {
    event.preventDefault();
    const { amount, ...rest } = Object.fromEntries(new FormData(event.currentTarget));
    run({ ...rest, entryId: entry.id, amountPaise: toPaise(amount) });
  };

  const balance = toRupees(entry.balancePaise);
  return (
    <form onSubmit={submit} className="mt-4 space-y-3 border-t border-slate-200 pt-4">
      <h3 className="text-sm font-semibold text-slate-700">{entry.type === 'sale' ? 'Record payment received' : 'Record payment made'}</h3>
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Amount (₹)" name="amount" required min="0.01" max={balance} defaultValue={balance} />
        <Field label="Date" name="paidOn" type="date" required defaultValue={localDate()} />
        <Field label="Method" name="method" as="select">
          {Object.entries(METHODS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Field>
        <Field label="Note" name="note" maxLength={300} />
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          Add payment
        </Button>
      </div>
    </form>
  );
}

function PaymentList({ payments, onRemove }) {
  return (
    <Table label="Payments" columns={COLUMNS}>
      {payments.map((payment) => (
        <tr key={payment.id}>
          <Cell className="whitespace-nowrap">{formatDate(payment.paidOn)}</Cell>
          <Cell className="break-words">
            {METHODS[payment.method]}
            {payment.note && <span className="block text-xs text-slate-500">{payment.note}</span>}
          </Cell>
          <Cell numeric>{formatMoney(payment.amountPaise)}</Cell>
          <Cell numeric>
            <Button
              variant="ghost"
              className="!px-2"
              aria-label={`Remove payment of ${formatMoney(payment.amountPaise)} on ${formatDate(payment.paidOn)}`}
              title="Remove"
              onClick={() => onRemove(payment)}
            >
              <LuTrash2 aria-hidden="true" />
            </Button>
          </Cell>
        </tr>
      ))}
    </Table>
  );
}

export default function Payments({ entry, onChange }) {
  const [removing, setRemoving] = useState(null);
  return (
    <Card title="Payments">
      <dl className="mb-3 grid grid-cols-3 gap-3 text-sm">
        {[
          ['Total', entry.totalPaise],
          ['Paid', entry.paidPaise],
          ['Balance', entry.balancePaise],
        ].map(([label, paise]) => (
          <div key={label}>
            <dt className="text-slate-600">{label}</dt>
            <dd className="break-words font-semibold tabular-nums">{formatMoney(paise)}</dd>
          </div>
        ))}
      </dl>
      {entry.payments.length ? (
        <PaymentList payments={entry.payments} onRemove={setRemoving} />
      ) : (
        <p className="text-sm text-slate-600">No payments recorded yet.</p>
      )}
      {entry.balancePaise > 0 && <PaymentForm key={`${entry.payments.length}-${entry.balancePaise}`} entry={entry} onAdded={onChange} />}
      {removing && (
        <DeleteModal
          title="Remove this payment?"
          message={`${formatMoney(removing.amountPaise)} paid on ${formatDate(removing.paidOn)} will be added back to the balance.`}
          remove={() => window.UserAPI.payments.remove(removing.id)}
          onDeleted={(updated) => {
            setRemoving(null);
            onChange(updated);
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </Card>
  );
}
