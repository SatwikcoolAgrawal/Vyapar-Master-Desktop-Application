import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAction } from '../components/useAction';
import { Button, Card, EmptyState, Field, LinkButton, Loadable, PageHeader, TypeLabel } from '../components/ui';
import { formatDate, formatMoney, lineTotalPaise } from '../lib/format';
import { useApi } from '../lib/useApi';

const EXAMPLES = ['Who owes me the most?', 'Which bills are overdue?', 'What did I sell this month?', 'Draft a sale of 10 kg to a customer'];

// The assistant accepts 30 messages; an odd number keeps a question first and last.
const MAX_MESSAGES = 29;
const MAX_LENGTH = 4000;

const toRequest = (messages) => messages.slice(-MAX_MESSAGES).map(({ role, content }) => ({ role, content: content.slice(0, MAX_LENGTH) }));

function dataNotice({ aiUrl, aiModel }) {
  const { hostname, host } = new URL(aiUrl);
  const isLocal = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(hostname);
  // Ollama passes "-cloud" models on to its own servers even though the address is local.
  if (isLocal && /[:-]cloud$/.test(aiModel)) return `${aiModel} is a cloud model, so your questions and the ledger entries needed to answer them leave this computer.`;
  if (isLocal) return `Your questions and ledger data go only to ${aiModel} on this computer.`;
  return `Your questions and the ledger entries needed to answer them are sent to ${aiModel} at ${host}.`;
}

function SetupHelp() {
  return (
    <Card>
      <EmptyState
        title="The assistant is not set up yet"
        message="It answers questions about your ledger using an open-source model. Install Ollama, run “ollama pull qwen3:4b”, then add the address http://localhost:11434/v1 and the model qwen3:4b in Settings."
      >
        <LinkButton to="/settings">Open Settings</LinkButton>
      </EmptyState>
    </Card>
  );
}

function DraftCard({ draft }) {
  const navigate = useNavigate();
  const total = lineTotalPaise(draft.quantity, draft.unitPricePaise) + draft.loadingChargePaise;
  const rows = [
    ['Type', <TypeLabel key="type" type={draft.type} />],
    ['Party', draft.partyId ? draft.partyName : `${draft.partyName} (not in your parties yet)`],
    ['Product', draft.productId ? draft.productName : `${draft.productName} (not in your products yet)`],
    ['Quantity', [draft.quantity.toLocaleString('en-IN', { maximumFractionDigits: 3 }), draft.unit].filter(Boolean).join(' ')],
    ['Rate', formatMoney(draft.unitPricePaise)],
    ['Loading', formatMoney(draft.loadingChargePaise)],
    ['Total', formatMoney(total)],
    ['Order date', formatDate(draft.orderDate)],
    ['Due date', formatDate(draft.dueDate)],
    ['Delivery', draft.deliveryLocation],
    ['Notes', draft.notes],
  ].filter(([, value]) => value);

  return (
    <section aria-label="Draft entry" className="mt-3 rounded-lg border border-slate-300 bg-slate-50 p-3">
      <h3 className="text-sm font-semibold">Draft, not saved</h3>
      <dl className="my-3 grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-slate-600">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <Button onClick={() => navigate('/form', { state: { draft } })}>Review and save</Button>
    </section>
  );
}

function Message({ role, content, draft }) {
  const mine = role === 'user';
  return (
    <li className={mine ? 'flex justify-end' : ''}>
      <div className={mine ? 'max-w-[80%] rounded-lg bg-teal-50 px-3 py-2' : 'max-w-[90%] px-1'}>
        <span className="sr-only">{mine ? 'You' : 'Assistant'}</span>
        <p className="whitespace-pre-wrap break-words text-sm">{content}</p>
        {draft && <DraftCard draft={draft} />}
      </div>
    </li>
  );
}

function Chat() {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const end = useRef(null);

  const answer = useAction(async (history) => {
    const { reply, draft } = await window.UserAPI.assistant.ask({ messages: toRequest(history) });
    setMessages([...history, { role: 'assistant', content: reply, draft }]);
  });

  const send = (text) => {
    const content = text.trim();
    if (!content || answer.busy) return;
    // A question that failed is replaced, so the model is not sent it twice.
    const history = [...(messages.at(-1)?.role === 'user' ? messages.slice(0, -1) : messages), { role: 'user', content }];
    setMessages(history);
    setQuestion('');
    answer.run(history);
  };

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, answer.busy, answer.error]);

  return (
    <Card className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto" role="log" aria-label="Conversation" tabIndex={0}>
        {messages.length === 0 && (
          <EmptyState title="Ask about your ledger" message="It can look up entries, balances and totals, and prepare a draft entry. It cannot save, change or send anything.">
            <div className="flex flex-wrap justify-center gap-2">
              {EXAMPLES.map((example) => (
                <Button key={example} variant="secondary" onClick={() => send(example)}>
                  {example}
                </Button>
              ))}
            </div>
          </EmptyState>
        )}
        <ul className="space-y-4">
          {messages.map((message, index) => (
            <Message key={index} {...message} />
          ))}
        </ul>
        {answer.busy && (
          <p role="status" className="mt-4 px-1 text-sm text-slate-500">
            Working on it… a model on this computer can take a minute.
          </p>
        )}
        {answer.error && (
          <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
            <p className="min-w-0 break-words">{answer.error.message}</p>
            <Button variant="secondary" onClick={() => answer.run(messages)}>
              Try again
            </Button>
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="mt-3 flex items-end gap-2 border-t border-slate-200 pt-3"
        onSubmit={(event) => {
          event.preventDefault();
          send(question);
        }}
      >
        <Field label="Your question" className="flex-1" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={MAX_LENGTH} autoComplete="off" />
        <Button type="submit" disabled={answer.busy || !question.trim()}>
          Ask
        </Button>
      </form>
      <p className="mt-2 text-xs text-slate-500">Models make mistakes. Check important figures in the ledger.</p>
    </Card>
  );
}

export default function Assistant() {
  const request = useApi(() => window.UserAPI.settings.get());

  return (
    <div className="flex h-full max-w-3xl flex-col">
      <Loadable request={request}>
        {(settings) => {
          const ready = settings.aiUrl && settings.aiModel;
          return (
            <>
              <PageHeader title="Assistant" description={ready ? dataNotice(settings) : 'Ask questions about your ledger'} />
              {ready ? <Chat /> : <SetupHelp />}
            </>
          );
        }}
      </Loadable>
    </div>
  );
}
