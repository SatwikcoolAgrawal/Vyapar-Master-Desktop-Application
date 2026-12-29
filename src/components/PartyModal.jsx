import { STATES } from '../../models/bill.mjs';
import RecordModal from './RecordModal';
import { Field } from './ui';

export default function PartyModal({ party, defaults, onSaved, onClose }) {
  return (
    <RecordModal
      title={party ? 'Edit party' : 'New party'}
      save={(values) => window.UserAPI.parties.save(party ? { ...values, id: party.id } : values)}
      onSaved={onSaved}
      onClose={onClose}
    >
      <Field label="Name" name="name" required maxLength={120} defaultValue={(party ?? defaults)?.name} />
      <Field label="Phone" name="phone" type="tel" maxLength={20} defaultValue={party?.phone} hint="Used for WhatsApp messages" />
      <Field label="Address" name="address" as="textarea" rows={2} maxLength={300} defaultValue={party?.address} />
      <div className="grid grid-cols-2 gap-4">
        <Field label="GSTIN" name="gstin" maxLength={15} className="[&_input]:uppercase" defaultValue={party?.gstin} hint="Leave blank if not registered" />
        <Field label="State" name="state" as="select" defaultValue={party?.state} hint="Taken from the GSTIN when there is one">
          <option value="">Same as yours</option>
          {Object.entries(STATES)
            .sort(([, a], [, b]) => a.localeCompare(b))
            .map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
        </Field>
      </div>
    </RecordModal>
  );
}
