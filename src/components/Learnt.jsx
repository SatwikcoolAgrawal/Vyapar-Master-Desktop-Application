import { useState } from 'react';
import { useApi } from '../lib/useApi';
import { ModelDownload, useModel } from './BuiltinModel';
import { useToast } from './Toast';
import { Button, Card, ConfirmModal, Loadable } from './ui';
import { useAction } from './useAction';

const MEANINGS = {
  owed: () => 'asks who owes money',
  entries: () => 'asks about sales and purchases',
  top: () => 'asks which is the most or least',
  payments: () => 'asks about money received or paid',
  gst: () => 'asks about GST',
  draft: ({ type }) => `makes a ${type} bill`,
  record_payment: ({ direction }) => `records money ${direction}`,
  bill_task: ({ action }) => ({ send: 'sends a bill', remind: 'sends a reminder', pdf: 'saves a bill as PDF', change: 'changes a bill', delete: 'deletes a bill' })[action],
  add_party: () => 'adds a party',
  add_product: () => 'adds a product',
  help: () => 'asks how to use the app',
};
const MESSAGES = { sale: 'Your wording for sale bills', purchase: 'Your wording for purchase orders', reminder: 'Your wording for payment reminders' };

function meaningOf(text) {
  try {
    const request = JSON.parse(text);
    return MEANINGS[request.intent]?.(request) ?? 'something else';
  } catch {
    return 'something that can no longer be read';
  }
}

function Group({ title, rows, busy, onDelete }) {
  if (!rows.length) return null;
  return (
    <section aria-label={title} className="mt-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="mt-1 max-h-64 divide-y divide-rule overflow-y-auto border-y border-rule">
        {rows.map(({ kind, id, label, detail }) => (
          <li key={id} className="flex items-center gap-3 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="break-words">{label}</p>
              <p className="whitespace-pre-wrap break-words text-ink-soft">{detail}</p>
            </div>
            <Button variant="ghost" disabled={busy} aria-label={`Delete ${label}`} onClick={() => onDelete({ kind, id })}>
              Delete
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function List({ learnt: { requests, requestCount, names, messages }, onChange }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const remove = useAction(async (item) => {
    await window.UserAPI.learning.remove(item);
    onChange();
  }, toast.error);
  const forget = useAction(async () => {
    await window.UserAPI.learning.forget();
    setConfirming(false);
    toast.success('Everything it had learnt is forgotten');
    onChange();
  }, toast.error);

  if (!requestCount && !names.length && !messages.length) return <p className="mt-3 text-sm text-ink-soft">Nothing yet. It learns when you save a card, pick a name, or change a WhatsApp message.</p>;
  const shared = { busy: remove.busy, onDelete: remove.run };
  return (
    <>
      <Group {...shared} title="Names" rows={names.map(({ id, words, name }) => ({ kind: 'name', id, label: `“${words}” means ${name}` }))} />
      <Group {...shared} title="Messages" rows={messages.map(({ id, kind, template }) => ({ kind: 'message', id, label: MESSAGES[kind], detail: template.replace(/\{(\w+)\}/g, '[$1]') }))} />
      <Group {...shared} title="Requests" rows={requests.map(({ id, words, request }) => ({ kind: 'request', id, label: `“${words}”`, detail: meaningOf(request) }))} />
      {requestCount > requests.length && (
        <p className="mt-1 text-xs text-ink-faint">
          Showing the newest {requests.length} of {requestCount}.
        </p>
      )}
      <Button variant="secondary" className="mt-4" onClick={() => setConfirming(true)}>
        Forget everything
      </Button>
      {confirming && (
        <ConfirmModal
          title="Forget everything it has learnt?"
          message="Your bills, payments, parties and products are not changed."
          confirmLabel={forget.busy ? 'Forgetting…' : 'Forget everything'}
          busy={forget.busy}
          onConfirm={forget.run}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  );
}

export default function Learnt({ settings }) {
  const toast = useToast();
  const [learning, setLearning] = useState(settings.learning);
  const list = useApi(() => window.UserAPI.learning.list());
  const model = useModel();
  const choose = useAction(async (value) => {
    const next = await window.UserAPI.settings.save({ learning: value });
    setLearning(next.learning);
  }, toast.error);
  const extra = model.data?.state === 'ready' ? model.data.learning : null;

  return (
    <Card title="What the assistant has learnt">
      <label className="flex min-h-10 items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-ink" disabled={choose.busy} checked={learning !== 'off'} onChange={(event) => choose.run(event.target.checked ? 'on' : 'off')} />
        Learn from what I do
      </label>
      <p className="text-sm text-ink-soft">It stays on this computer, inside your ledger file and its backups.</p>
      {learning !== 'off' && ['missing', 'downloading'].includes(extra?.state) && (
        <div className="mt-3">
          <p className="mb-2 text-sm">To learn from your requests as well as names and messages, it needs one more download.</p>
          <ModelDownload model={extra} onChange={model.reload} label="Download it" />
        </div>
      )}
      <Loadable request={list}>{(learnt) => <List learnt={learnt} onChange={list.reload} />}</Loadable>
    </Card>
  );
}
