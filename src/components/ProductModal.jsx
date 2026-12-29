import { GST_RATES_BP } from '../../models/bill.mjs';
import { toPaise, toRupees } from '../lib/format';
import RecordModal from './RecordModal';
import { Field, NumberField } from './ui';

export default function ProductModal({ product, defaults, onSaved, onClose }) {
  const initial = product ?? defaults;
  const save = ({ rate, gstRate, ...values }) =>
    window.UserAPI.products.save({ ...values, unitPricePaise: toPaise(rate), gstRateBp: Number(gstRate), ...(product && { id: product.id }) });

  return (
    <RecordModal title={product ? 'Edit product' : 'New product'} save={save} onSaved={onSaved} onClose={onClose}>
      <Field label="Name" name="name" required maxLength={120} defaultValue={initial?.name} />
      <div className="grid grid-cols-2 gap-4">
        <Field label="Unit" name="unit" required maxLength={20} defaultValue={initial?.unit ?? 'pcs'} hint="For example pcs, kg, bag" />
        <NumberField label="Rate per unit (₹)" name="rate" required defaultValue={initial && toRupees(initial.unitPricePaise)} />
        <Field label="HSN code" name="hsn" inputMode="numeric" pattern="\d{4}|\d{6}|\d{8}" title="4, 6 or 8 digits" defaultValue={initial?.hsn} hint="Printed on tax invoices" />
        <Field label="GST rate" name="gstRate" as="select" defaultValue={initial?.gstRateBp ?? 0} hint="The rate above is without GST">
          {GST_RATES_BP.map((rateBp) => (
            <option key={rateBp} value={rateBp}>
              {rateBp / 100}%
            </option>
          ))}
        </Field>
      </div>
    </RecordModal>
  );
}
