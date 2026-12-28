import { useState } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Field, FormError, Loadable, Modal } from '../../components/ui';
import { useAction } from '../../components/useAction';
import { useApi } from '../../lib/useApi';

export default function WhatsappModal({ entry, onClose }) {
  const toast = useToast();
  const [kind, setKind] = useState('bill');
  const [edited, setEdited] = useState(null);
  const preview = useApi(() => window.UserAPI.whatsapp.preview({ entryId: entry.id, kind }), [kind]);
  const text = edited ?? preview.data?.text ?? '';
  const ready = !preview.loading && !preview.error && text.trim();

  const { run, busy, error } = useAction(async () => {
    await window.UserAPI.whatsapp.send({ entryId: entry.id, text });
    toast.success('WhatsApp message sent');
    onClose();
  }, toast.error);

  // Closing cannot stop a message that is on its way, and reopening would offer to send it twice.
  const close = () => !busy && onClose();

  return (
    <Modal title="Send on WhatsApp" onClose={close}>
      <div className="space-y-4">
        <Field
          label="Message type"
          as="select"
          disabled={busy}
          value={kind}
          onChange={(event) => {
            setKind(event.target.value);
            setEdited(null);
          }}
        >
          <option value="bill">Bill details</option>
          {entry.type === 'sale' && entry.balancePaise > 0 && <option value="reminder">Payment reminder</option>}
        </Field>
        <Loadable request={preview}>
          {({ to }) => (
            <>
              <p className="text-sm text-slate-600">
                To <span className="font-medium text-slate-900">{entry.partyName}</span> <span className="tabular-nums">({to})</span>
              </p>
              <Field
                label="Message"
                as="textarea"
                rows={9}
                maxLength={4000}
                disabled={preview.loading || busy}
                value={text}
                onChange={(event) => setEdited(event.target.value)}
              />
            </>
          )}
        </Loadable>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button disabled={busy || !ready} onClick={run}>
            {busy ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
