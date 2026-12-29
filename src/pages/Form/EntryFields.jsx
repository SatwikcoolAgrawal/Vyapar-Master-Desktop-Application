import { useRef, useState } from 'react';
import { LuPlus, LuTrash2 } from 'react-icons/lu';
import { canChargeGst, GST_RATES_BP, lineTotalPaise, STATES } from '../../../models/bill.mjs';
import PartyModal from '../../components/PartyModal';
import StateOptions from '../../components/StateOptions';
import ProductModal from '../../components/ProductModal';
import { Button, Card, Field, NumberField, TypeLabel } from '../../components/ui';
import { formatMoney, toPaise, toRupees } from '../../lib/format';
import { byId, changeTrade, newLine, usualGstRate } from './fields';

const TYPES = {
  sale: { hint: 'You sold goods', checked: 'peer-checked:border-in peer-checked:bg-in-wash' },
  purchase: { hint: 'You bought goods', checked: 'peer-checked:border-out peer-checked:bg-out-wash' },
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
      <Button variant="secondary" aria-label={`Add new ${label.toLowerCase()}`} onClick={onAdd}>
        <LuPlus aria-hidden="true" />
        New
      </Button>
    </div>
  );
}

const percent = (rateBp) => `${rateBp / 100}%`;

function Line({ line, number, product, products, amountPaise, showGst, isOnly, onChange, onChoose, onAdd, onRemove }) {
  const bind = (name) => ({ value: line[name], onChange: (event) => onChange({ [name]: event.target.value }) });
  return (
    <li className="py-4 first:pt-0">
      <fieldset className="space-y-3">
        <legend className="sr-only">Product {number}</legend>
      {line.draftName && !line.productId && (
        <MissingRecord kind="product" name={line.draftName} onAdd={() => onAdd({ name: line.draftName, unit: line.unit, unitPricePaise: toPaise(line.rate) })} />
      )}
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <RecordSelect
            label="Product"
            records={products}
            autoFocus={number > 1 && !line.productId}
            onAdd={() => onAdd()}
            value={line.productId}
            onChange={(event) => onChoose(byId(products, event.target.value))}
          />
        </div>
        {!isOnly && (
          <Button variant="ghost" className="!px-3" aria-label={`Remove ${product?.name ?? `product ${number}`}`} title="Remove" onClick={onRemove}>
            <LuTrash2 aria-hidden="true" />
          </Button>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] items-end gap-4">
        <NumberField label={product ? `Quantity (${product.unit})` : 'Quantity'} required step="any" {...bind('quantity')} />
        <NumberField label="Rate (₹)" required {...bind('rate')} />
        {showGst && (
          <Field label="GST" as="select" value={line.gstRate} onChange={(event) => onChange({ gstRate: event.target.value, gstPicked: true })}>
            {GST_RATES_BP.map((rateBp) => (
              <option key={rateBp} value={rateBp}>
                {percent(rateBp)}
              </option>
            ))}
          </Field>
        )}
        <p className="text-right text-sm">
          <span className="block text-xs text-ink-soft">{showGst ? 'Amount before GST' : 'Amount'}</span>
          <span className="block py-2 font-medium tabular-nums">{formatMoney(amountPaise)}</span>
        </p>
      </div>
      </fieldset>
    </li>
  );
}

export default function EntryFields({ formId, fields, setFields, onSubmit, records, onPartySaved, onProductSaved, draft, autoFocus }) {
  const { parties, products, business } = records;
  const addButton = useRef(null);
  const party = byId(parties, fields.partyId);
  const [adding, setAdding] = useState(null);
  const change = (values) => setFields((current) => ({ ...current, ...values }));
  const bind = (name) => ({ value: fields[name], onChange: (event) => change({ [name]: event.target.value }) });
  const changeLine = (index, values) => setFields((current) => ({ ...current, lines: current.lines.map((line, at) => (at === index ? { ...line, ...values } : line)) }));
  const isSale = fields.type === 'sale';
  const [hasMore] = useState(() => ['dispatchDate', 'deliveryLocation', 'supplyState', 'contactName', 'contactPhone', 'notes'].some((name) => fields[name]));
  const showGst = !isSale || canChargeGst(business);

  const chooseProduct = (index, chosen, known = records) => {
    if (!chosen) return changeLine(index, { productId: '' });
    const productId = String(chosen.id);
    const { draftName, productId: before } = fields.lines[index];
    // The rate in an assistant draft came from the user, so the first product choice must not replace it.
    const keepRate = draftName && !before;
    return changeLine(index, { productId, gstRate: usualGstRate(fields, productId, known), gstPicked: false, ...(!keepRate && { rate: toRupees(chosen.unitPricePaise) }) });
  };

  return (
    <>
      <form id={formId} onSubmit={onSubmit} className="space-y-2">
        <Card title={isSale ? 'What did you sell?' : 'What did you buy?'} className="space-y-5">
          <TypeToggle autoFocus={autoFocus} value={fields.type} onChange={(type) => setFields((current) => changeTrade(current, { type }, records))} />
          {draft && !fields.partyId && (
            <MissingRecord kind="party" name={draft.partyName} onAdd={() => setAdding({ kind: 'party', defaults: { name: draft.partyName } })} />
          )}
          <div className="grid gap-x-6 gap-y-5 lg:grid-cols-[3fr_2fr]">
            <RecordSelect
              label={isSale ? 'Customer' : 'Supplier'}
              records={parties}
              onAdd={() => setAdding({ kind: 'party' })}
              value={fields.partyId}
              onChange={(event) => setFields((current) => changeTrade(current, { partyId: event.target.value }, records))}
            />
            <Field
              label={isSale ? 'Bill number' : 'Supplier’s bill number'}
              maxLength={16}
              pattern="[A-Za-z0-9\/\-]*"
              title="Letters, digits, / or -"
              placeholder={isSale ? 'Filled in for you' : ''}
              {...bind('billNo')}
            />
          </div>
          <ul aria-label="Products" className="divide-y divide-rule border-t border-rule pt-4">
            {fields.lines.map((line, index) => (
              <Line
                key={index}
                line={line}
                product={byId(products, line.productId)}
                products={products}
                amountPaise={lineTotalPaise(Number(line.quantity), toPaise(line.rate))}
                showGst={showGst || line.gstRate !== '0'}
                number={index + 1}
                isOnly={fields.lines.length === 1}
                onChange={(values) => changeLine(index, values)}
                onChoose={(chosen) => chooseProduct(index, chosen)}
                onAdd={(defaults) => setAdding({ kind: 'product', index, defaults })}
                onRemove={() => {
                  change({ lines: fields.lines.filter((_line, at) => at !== index) });
                  addButton.current.focus();
                }}
              />
            ))}
          </ul>
          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-rule pt-4">
            <Button ref={addButton} variant="secondary" disabled={fields.lines.length >= 100} onClick={() => change({ lines: [...fields.lines, newLine()] })}>
              <LuPlus aria-hidden="true" />
              Add another product
            </Button>
            <NumberField label="Loading charge (₹)" className="w-40" {...bind('loadingCharge')} />
          </div>
        </Card>
        <Card title="Dates">
          <div className="grid grid-cols-2 gap-4">
            <Field label="Bill date" type="date" required {...bind('orderDate')} />
            <Field label="Pay by" type="date" min={fields.orderDate} hint="Leave empty if there is no last date" {...bind('dueDate')} />
          </div>
        </Card>
        {/* A closed part cannot show what is wrong in it, so it opens first. */}
        <details open={hasMore} onInvalidCapture={(event) => (event.currentTarget.open = true)} className="border-t border-ink pb-6 pt-3">
          <summary className="cursor-pointer text-lg font-semibold">
            Delivery and notes <span className="text-sm font-normal text-ink-soft">(if you need them)</span>
          </summary>
          <div className="mt-4 space-y-5">
          <Field label="Sent on" type="date" className="max-w-60" {...bind('dispatchDate')} />
          <Field label="Delivery address" maxLength={300} {...bind('deliveryLocation')} />
          {showGst && (
            <Field
              label={isSale ? 'Place of supply' : 'Supplier’s state'}
              as="select"
              hint={isSale ? 'The state the goods are delivered to. Another state means IGST.' : 'Another state than yours means IGST.'}
              {...bind('supplyState')}
            >
              <option value="">{STATES[party?.state] ? `The party’s state, ${STATES[party.state]}` : 'Your own state'}</option>
              <StateOptions />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-4">
            <Field label="Contact name" maxLength={120} {...bind('contactName')} />
            <Field label="Contact phone" type="tel" maxLength={20} {...bind('contactPhone')} />
          </div>
          <Field label="Notes" as="textarea" rows={2} maxLength={1000} hint="Only you see these. They are not on the bill." {...bind('notes')} />
          </div>
        </details>
      </form>
      {adding?.kind === 'party' && (
        <PartyModal
          defaults={adding.defaults}
          onClose={() => setAdding(null)}
          onSaved={(party) => {
            onPartySaved(party);
            setFields((current) => changeTrade(current, { partyId: String(party.id) }, { ...records, parties: [...parties, party] }));
            setAdding(null);
          }}
        />
      )}
      {adding?.kind === 'product' && (
        <ProductModal
          defaults={adding.defaults}
          onClose={() => setAdding(null)}
          onSaved={(product) => {
            onProductSaved(product);
            chooseProduct(adding.index, product, { ...records, products: [...products, product] });
            setAdding(null);
          }}
        />
      )}
    </>
  );
}
