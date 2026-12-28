import { toPaise, toRupees } from '../lib/format';
import RecordModal from './RecordModal';
import { Field, NumberField } from './ui';

export default function ProductModal({ product, defaults, onSaved, onClose }) {
  const initial = product ?? defaults;
  const save = ({ rate, ...values }) =>
    window.UserAPI.products.save({ ...values, unitPricePaise: toPaise(rate), ...(product && { id: product.id }) });

  return (
    <RecordModal title={product ? 'Edit product' : 'New product'} save={save} onSaved={onSaved} onClose={onClose}>
      <Field label="Name" name="name" required maxLength={120} defaultValue={initial?.name} />
      <div className="grid grid-cols-2 gap-4">
        <Field label="Unit" name="unit" required maxLength={20} defaultValue={initial?.unit ?? 'pcs'} hint="For example pcs, kg, bag" />
        <NumberField label="Rate per unit (₹)" name="rate" required defaultValue={initial && toRupees(initial.unitPricePaise)} />
      </div>
    </RecordModal>
  );
}
