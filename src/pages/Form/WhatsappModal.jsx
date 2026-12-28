import { useEffect, useId, useState } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Field, FormError, Loadable, Modal } from '../../components/ui';
import { useAction } from '../../components/useAction';
import { useApi } from '../../lib/useApi';

function Choice({ label, hint, checked, disabled, onChange, children }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 h-5 w-5 shrink-0 accent-cover"
        aria-describedby={`${id}-hint`}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <div className="min-w-0 flex-1 text-sm">
        <label htmlFor={id} className="font-medium text-ink">
          {label}
        </label>
        <p id={`${id}-hint`} className="break-words text-xs text-ink-faint">
          {hint}
        </p>
        {checked && children}
      </div>
    </div>
  );
}

function PollPreview({ poll }) {
  return (
    <div className="mt-2 border border-rule bg-wash px-3 py-2">
      <p className="font-medium text-ink">{poll.name}</p>
      <ul className="mt-1.5 space-y-1.5">
        {poll.options.map((option) => (
          <li key={option} className="flex items-center gap-2 text-ink-soft">
            <span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 rounded-full border border-rule-strong bg-field" />
            {option}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function WhatsappModal({ entry, onClose }) {
  const toast = useToast();
  const [kind, setKind] = useState('bill');
  const [edited, setEdited] = useState(null);
  const [attachBill, setAttachBill] = useState(true);
  const [askReply, setAskReply] = useState(true);
  const [warning, setWarning] = useState(null);
  const preview = useApi(() => window.UserAPI.whatsapp.preview({ entryId: entry.id, kind }), [kind]);
  const text = edited ?? preview.data?.text ?? '';
  const ready = !preview.loading && !preview.error && text.trim();

  const { run, busy, error } = useAction(async () => {
    const sent = await window.UserAPI.whatsapp.send({ entryId: entry.id, kind, text, attachBill, askReply });
    if (sent.warning) {
      setWarning(sent.warning);
      return;
    }
    toast.success('Sent on WhatsApp');
    onClose();
  }, toast.error);

  // Closing cannot stop a message that is on its way, and reopening would offer to send it twice.
  const close = () => !busy && onClose();

  useEffect(() => {
    if (!busy) return undefined;
    // Chromium closes a dialog on repeated Esc presses even when its cancel event is refused, which would hide the result.
    const ignoreEscape = (event) => event.key === 'Escape' && event.preventDefault();
    window.addEventListener('keydown', ignoreEscape);
    return () => window.removeEventListener('keydown', ignoreEscape);
  }, [busy]);

  if (warning) {
    return (
      <Modal key="warning" title="Sent, but check the one-tap question" onClose={onClose}>
        <div className="space-y-4">
          <FormError error={{ message: warning }} />
          <div className="flex justify-end">
            <Button onClick={onClose}>Close</Button>
          </div>
        </div>
      </Modal>
    );
  }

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
          <option value="bill">{entry.type === 'sale' ? 'Bill' : 'Purchase order'}</option>
          {entry.type === 'sale' && entry.balancePaise > 0 && <option value="reminder">Payment reminder</option>}
        </Field>
        <Loadable request={preview}>
          {({ to, fileName, poll }) => (
            <>
              <p className="break-words text-sm text-ink-soft">
                To <span className="font-medium text-ink">{entry.partyName}</span> <span className="whitespace-nowrap tabular-nums">({to})</span>
              </p>
              <Field
                label="Message"
                as="textarea"
                rows={9}
                maxLength={1000}
                hint="Words between *stars* appear in bold"
                disabled={preview.loading || busy}
                value={text}
                onChange={(event) => setEdited(event.target.value)}
              />
              <Choice label={entry.type === 'sale' ? 'Attach PDF bill' : 'Attach PDF order'} hint={fileName} checked={attachBill} disabled={busy} onChange={setAttachBill} />
              <Choice
                label="Ask for a one-tap reply"
                hint="Answers appear in WhatsApp on your phone. This app does not read replies."
                checked={askReply}
                disabled={busy}
                onChange={setAskReply}
              >
                <PollPreview poll={poll} />
              </Choice>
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
