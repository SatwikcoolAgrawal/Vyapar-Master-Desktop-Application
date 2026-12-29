import { useState } from 'react';
import { formatMoney, localDate, toPaise, toRupees } from '../lib/format';
import { useToast } from './Toast';
import { Button, Field, FormError, Modal, NumberField } from './ui';
import { useAction } from './useAction';

export const METHODS = { cash: 'Cash', upi: 'UPI', bank: 'Bank transfer', cheque: 'Cheque', other: 'Other' };

const SIDES = {
  sale: { title: 'Money received', who: 'Who paid you?', due: 'receivablePaise', none: 'Nobody has to pay you right now. Every sale is fully paid. For an advance, make the bill first.', done: 'received from' },
  purchase: { title: 'Money paid', who: 'Whom did you pay?', due: 'payablePaise', none: 'You do not have to pay anybody right now. Every purchase is fully paid. For an advance, make the bill first.', done: 'paid to' },
};

export default function PaymentModal({ parties, type: firstType, partyId: firstParty, onSaved, onClose }) {
  const toast = useToast();
  const [type, setType] = useState(firstType);
  const { title, who, due, none, done } = SIDES[type];
  const open = parties.filter((party) => party[due] > 0);
  const [partyId, setPartyId] = useState(String(firstParty ?? ''));
  const party = open.find(({ id }) => String(id) === partyId);

  const { run, busy, error } = useAction(async ({ amount, ...values }) => {
    const amountPaise = toPaise(amount);
    const parts = await window.UserAPI.payments.settle({ ...values, type, partyId: party.id, amountPaise });
    toast.success(`${formatMoney(amountPaise)} ${done} ${party.name}, for bill ${parts.map(({ label }) => label).join(', ')}`);
    onSaved();
  });

  const submit = (event) => {
    event.preventDefault();
    run(Object.fromEntries(new FormData(event.currentTarget)));
  };

  return (
    <Modal title={title} busy={busy} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {firstParty && parties[0].receivablePaise > 0 && parties[0].payablePaise > 0 && (
          <Field label="What happened?" as="select" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="sale">They paid me</option>
            <option value="purchase">I paid them</option>
          </Field>
        )}
        {open.length ? (
          <>
            {!firstParty && (
              <Field label={who} as="select" required value={partyId} onChange={(event) => setPartyId(event.target.value)}>
                <option value="">Choose…</option>
                {open.map(({ id, name, [due]: paise }) => (
                  <option key={id} value={id}>
                    {name} ({formatMoney(paise)} due)
                  </option>
                ))}
              </Field>
            )}
            <div className="grid grid-cols-2 items-start gap-4">
              <NumberField
                key={`${type} ${partyId}`}
                label="Amount (₹)"
                name="amount"
                required
                min="0.01"
                max={party && toRupees(party[due])}
                defaultValue={party && toRupees(party[due])}
                hint={party ? `${formatMoney(party[due])} is due` : undefined}
              />
              <Field label="Date" name="paidOn" type="date" required defaultValue={localDate()} />
              <Field label="How was it paid?" name="method" as="select">
                {Object.entries(METHODS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Field>
              <Field label="Note" name="note" maxLength={300} />
            </div>
            <p className="text-sm text-ink-soft">The oldest unpaid bill is paid first. To pay one certain bill, open that bill.</p>
          </>
        ) : (
          <p className="text-sm">{none}</p>
        )}
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {open.length ? 'Cancel' : 'Close'}
          </Button>
          {open.length > 0 && (
            <Button type="submit" disabled={busy}>
              Save
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
