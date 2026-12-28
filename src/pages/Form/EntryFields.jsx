import { useState } from 'react';
import { LuPlus } from 'react-icons/lu';
import PartyModal from '../../components/PartyModal';
import ProductModal from '../../components/ProductModal';
import { Button, Card, Field, NumberField, TypeLabel } from '../../components/ui';
import { toPaise, toRupees } from '../../lib/format';

const TYPES = {
  sale: { hint: 'Money comes in', checked: 'peer-checked:border-in peer-checked:bg-in-wash' },
  purchase: { hint: 'Money goes out', checked: 'peer-checked:border-out peer-checked:bg-out-wash' },
};

function TypeToggle({ value, onChange, autoFocus }) {
  return (
    <fieldset>
      <legend className="sr-only">Type</legend>
      <div className="grid grid-cols-2 gap-3">
        {Object.entries(TYPES).map(([type, { hint, checked }]) => (
          <label key={type} className="relative cursor-pointer">
            <input
              type="radio"
              name="type"
              value={type}
              autoFocus={autoFocus && value === type}
              checked={value === type}
              onChange={() => onChange(type)}
              className="peer sr-only"
            />
            <span className={`block rounded border border-rule-strong bg-field px-4 py-2.5 text-sm hover:border-ink peer-focus:outline peer-focus:outline-2 peer-focus:outline-offset-1 peer-focus:outline-ink peer-focus:ring-[6px] peer-focus:ring-thread ${checked}`}>
              <TypeLabel type={type} />
              <span className="block text-xs text-ink-soft">{hint}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function MissingRecord({ kind, name, onAdd }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-l-2 border-warn bg-warn-wash px-3 py-2 text-sm text-warn">
      <p className="min-w-0 break-words">
        The draft names the {kind} “{name}”, which is not saved yet. Add it, or choose another {kind} below.
      </p>
      <Button variant="secondary" onClick={onAdd}>
        Add this {kind}
      </Button>
    </div>
  );
}

function RecordSelect({ label, records, onAdd, ...props }) {
  return (
    <div className="flex items-end gap-2">
      <Field label={label} as="select" required className="min-w-0 flex-1" {...props}>
        <option value="">Choose…</option>
        {records.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Field>
      <Button variant="secondary" className="!px-3" aria-label={`Add new ${label.toLowerCase()}`} title={`Add new ${label.toLowerCase()}`} onClick={onAdd}>
        <LuPlus aria-hidden="true" />
      </Button>
    </div>
  );
}

export default function EntryFields({ formId, fields, onChange, onSubmit, partyList, productList, draft, autoFocus }) {
  const [parties, setParties] = useState(partyList);
  const [products, setProducts] = useState(productList);
  const [adding, setAdding] = useState(null);
  const product = products.find(({ id }) => String(id) === fields.productId);
  const bind = (name) => ({ value: fields[name], onChange: (event) => onChange({ [name]: event.target.value }) });

  const chooseProduct = (chosen) => {
    if (!chosen) return onChange({ productId: '' });
    // The rate in an assistant draft came from the user, so the first product choice must not replace it.
    const keepRate = draft && !draft.productId && !fields.productId;
    return onChange({ productId: String(chosen.id), ...(!keepRate && { rate: toRupees(chosen.unitPricePaise) }) });
  };

  return (
    <>
      <form id={formId} onSubmit={onSubmit} className="space-y-2">
        <Card title="What was traded" className="space-y-5">
          <TypeToggle autoFocus={autoFocus} value={fields.type} onChange={(type) => onChange({ type })} />
          {draft && !fields.partyId && (
            <MissingRecord kind="party" name={draft.partyName} onAdd={() => setAdding({ kind: 'party', defaults: { name: draft.partyName } })} />
          )}
          {draft && !fields.productId && (
            <MissingRecord
              kind="product"
              name={draft.productName}
              onAdd={() => setAdding({ kind: 'product', defaults: { name: draft.productName, unit: draft.unit, unitPricePaise: toPaise(fields.rate) } })}
            />
          )}
          <div className="grid gap-x-6 gap-y-5 lg:grid-cols-[3fr_2fr]">
            <RecordSelect label="Party" records={parties} onAdd={() => setAdding({ kind: 'party' })} {...bind('partyId')} />
            <RecordSelect
              label="Product"
              records={products}
              onAdd={() => setAdding({ kind: 'product' })}
              value={fields.productId}
              onChange={(event) => chooseProduct(products.find(({ id }) => String(id) === event.target.value))}
            />
          </div>
          <div className="grid grid-cols-3 items-end gap-4">
            <NumberField label={product ? `Quantity (${product.unit})` : 'Quantity'} required step="any" {...bind('quantity')} />
            <NumberField label="Rate (₹)" required {...bind('rate')} />
            <NumberField label="Loading charge (₹)" {...bind('loadingCharge')} />
          </div>
        </Card>
        <Card title="Dates and delivery" className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <Field label="Order date" type="date" required {...bind('orderDate')} />
            <Field label="Due date" type="date" min={fields.orderDate} {...bind('dueDate')} />
            <Field label="Dispatch date" type="date" {...bind('dispatchDate')} />
          </div>
          <Field label="Delivery location" maxLength={300} {...bind('deliveryLocation')} />
          <div className="grid grid-cols-2 gap-4">
            <Field label="Contact name" maxLength={120} {...bind('contactName')} />
            <Field label="Contact phone" type="tel" maxLength={20} {...bind('contactPhone')} />
          </div>
          <Field label="Notes" as="textarea" rows={2} maxLength={1000} {...bind('notes')} />
        </Card>
      </form>
      {adding?.kind === 'party' && (
        <PartyModal
          defaults={adding.defaults}
          onClose={() => setAdding(null)}
          onSaved={(party) => {
            setParties([...parties, party]);
            onChange({ partyId: String(party.id) });
            setAdding(null);
          }}
        />
      )}
      {adding?.kind === 'product' && (
        <ProductModal
          defaults={adding.defaults}
          onClose={() => setAdding(null)}
          onSaved={(saved) => {
            setProducts([...products, saved]);
            chooseProduct(saved);
            setAdding(null);
          }}
        />
      )}
    </>
  );
}
