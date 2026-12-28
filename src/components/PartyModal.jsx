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
    </RecordModal>
  );
}
