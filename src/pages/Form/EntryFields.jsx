import { useState } from 'react';
import PartyModal from '../../components/PartyModal';
import ProductModal from '../../components/ProductModal';
import { Button, Card, Field, NumberField, TypeLabel } from '../../components/ui';
import { toPaise, toRupees } from '../../lib/format';

function TypeToggle({ value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium text-slate-700">Type</legend>
      <div className="inline-flex gap-1 rounded-lg bg-slate-100 p-1">
        {['sale', 'purchase'].map((type) => (
          <label key={type} className="relative cursor-pointer">
            <input type="radio" name="type" value={type} checked={value === type} onChange={() => onChange(type)} className="peer sr-only" />
            <span className="block rounded-md border border-transparent px-4 py-1.5 text-sm peer-checked:border-slate-300 peer-checked:bg-white peer-focus-visible:ring-2 peer-focus-visible:ring-teal-500">
              <TypeLabel type={type} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function MissingRecord({ kind, name, onAdd }) {
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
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
      <Button variant="secondary" aria-label={`Add new ${label.toLowerCase()}`} onClick={onAdd}>
        Add new
      </Button>
    </div>
  );
}

export default function EntryFields({ formId, fields, onChange, onSubmit, partyList, productList, draft }) {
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
      <form id={formId} onSubmit={onSubmit} className="space-y-4">
        <Card className="space-y-4">
          <TypeToggle value={fields.type} onChange={(type) => onChange({ type })} />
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
          <div className="grid gap-4 lg:grid-cols-2">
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
        <Card title="Dates and delivery" className="space-y-4">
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
