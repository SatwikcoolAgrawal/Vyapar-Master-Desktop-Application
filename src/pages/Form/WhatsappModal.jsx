import { useId, useState } from 'react';
import { useToast } from '../../components/Toast';
import { Button, Field, FormError, LinkButton, Loadable, Loading, Modal } from '../../components/ui';
import { useAction } from '../../components/useAction';
import { useApi } from '../../lib/useApi';
import { whatsappProblem } from '../../lib/whatsapp';

function Choice({ label, hint, checked, disabled, onChange, children }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 h-5 w-5 shrink-0 accent-ink"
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

const PASTE = navigator.userAgent.includes('Mac') ? '⌘ V' : 'Ctrl + V';

function FinishInWhatsapp({ partyName, opened, again, onClose }) {
  const { run, busy, error } = useAction(() => window.UserAPI.whatsapp.showPdf());
  return (
    <Modal key="finish" title="Now press Send in WhatsApp" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p className="text-ink-soft">WhatsApp opens at the chat with {partyName}. Nothing is sent until you press Send there.</p>
        <ol className="list-decimal space-y-2 pl-5">
          <li>{opened.textFilled ? 'Read the message and press Send.' : `Click the message box, press ${PASTE} to paste the message, and press Send.`}</li>
          {opened.pdf === 'copied' && <li>Press {PASTE} in the same chat to add the PDF, and press Send again.</li>}
          {opened.pdf === 'saved' && <li>Click Show PDF below, drag the file into the chat, and press Send again.</li>}
        </ol>
        {!opened.hasApp && (
          <p className="border-l-2 border-rule-strong bg-wash px-3 py-2 text-ink-soft">
            WhatsApp is not installed on this computer, so your browser opens. Choose WhatsApp Web there. The first time, scan the code it shows with WhatsApp on your phone, under Linked devices.
          </p>
        )}
        <FormError error={error ?? again.error} />
        <div className="flex flex-wrap justify-end gap-2">
          {opened.pdf && (
            <Button variant="secondary" disabled={busy} onClick={run}>
              Show PDF
            </Button>
          )}
          <Button variant="secondary" disabled={again.busy} onClick={again.run}>
            Open WhatsApp again
          </Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}

export default function WhatsappModal({ entry, firstKind = 'bill', onClose }) {
  const toast = useToast();
  const [kind, setKind] = useState(firstKind);
  const [edited, setEdited] = useState(null);
  const [attachBill, setAttachBill] = useState(true);
  const [askReply, setAskReply] = useState(true);
  const [warning, setWarning] = useState(null);
  const [opened, setOpened] = useState(null);
  const problem = useApi(() => whatsappProblem(entry));
  const preview = useApi(() => window.UserAPI.whatsapp.preview({ entryId: entry.id, kind }), [kind]);
  const text = edited ?? preview.data?.text ?? '';
  const ready = !preview.loading && !preview.error && text.trim();

  const direct = preview.data?.direct;

  const action = useAction(async () => {
    if (direct) {
      setOpened(await window.UserAPI.whatsapp.open({ entryId: entry.id, kind, text, attachBill }));
      return;
    }
    const sent = await window.UserAPI.whatsapp.send({ entryId: entry.id, kind, text, attachBill, askReply });
    if (sent.warning) {
      setWarning(sent.warning);
      return;
    }
    toast.success('Sent on WhatsApp');
    onClose();
  });

  const { run, busy, error } = action;

  if (opened) return <FinishInWhatsapp partyName={entry.partyName} opened={opened} again={action} onClose={onClose} />;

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

  if (problem.loading || problem.data) {
    return (
      <Modal key="problem" title="Send on WhatsApp" onClose={onClose}>
        {problem.loading ? (
          <Loading />
        ) : (
          <div className="space-y-4">
            <p className="text-sm">{problem.data.text}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
              <LinkButton to={problem.data.to}>{problem.data.action}</LinkButton>
            </div>
          </div>
        )}
      </Modal>
    );
  }

  return (
    <Modal title="Send on WhatsApp" busy={busy} onClose={onClose}>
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
          {({ to, fileName, poll, yours }) => (
            <>
              <p className="break-words text-sm text-ink-soft">
                To <span className="font-medium text-ink">{entry.partyName}</span> <span className="whitespace-nowrap tabular-nums">({to})</span>
              </p>
              <Field
                label="Message"
                as="textarea"
                // All of it is in view when it has words that were written to someone else.
                rows={text === yours ? 16 : 9}
                maxLength={1000}
                hint="Words between *stars* appear in bold"
                disabled={preview.loading || busy}
                value={text}
                onChange={(event) => setEdited(event.target.value)}
              />
              {yours && (
                <div className="space-y-2 text-sm text-ink-soft">
                  <Button variant="secondary" disabled={preview.loading || busy} onClick={() => setEdited(text === yours ? null : yours)}>
                    {text === yours ? 'Use the standard text' : 'Use my last wording'}
                  </Button>
                  {text === yours && <p>Read it before you send. It has the words you wrote to another customer.</p>}
                </div>
              )}
              <Choice label={entry.type === 'sale' ? 'Attach PDF bill' : 'Attach PDF order'} hint={fileName} checked={attachBill} disabled={busy} onChange={setAttachBill} />
              {!direct && (
                <Choice
                  label="Ask for a one-tap reply"
                  hint="Answers appear in WhatsApp on your phone. This app does not read replies."
                  checked={askReply}
                  disabled={busy}
                  onChange={setAskReply}
                >
                  <PollPreview poll={poll} />
                </Choice>
              )}
            </>
          )}
        </Loadable>
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={busy || !ready} onClick={run}>
            {direct ? (busy ? 'Opening…' : 'Open WhatsApp') : busy ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
