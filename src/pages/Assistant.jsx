import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ModelDownload, formatSize, useModel } from '../components/BuiltinModel';
import { Button, Card, EmptyState, Field, FormError, LinkButton, Loadable, PageHeader, TypeLabel } from '../components/ui';
import { useAction } from '../components/useAction';
import { formatDate, formatMoney, formatQuantity } from '../lib/format';
import { useApi } from '../lib/useApi';

const EXAMPLES = ['Who owes me the most?', 'Which bills are overdue?', 'What did I sell this month?', 'Draft a sale of 10 kg to a customer'];

// The assistant accepts 30 messages; an odd number keeps a question first and last.
const MAX_MESSAGES = 29;
const MAX_LENGTH = 4000;

// The model gets back the request it made, not the answer, so ledger data never reaches it.
const toRequest = (messages) => messages.slice(-MAX_MESSAGES).map(({ role, content, request }) => ({ role, content: (request ?? content).slice(0, MAX_LENGTH) }));

function serverNotice({ aiUrl, aiModel }) {
  const { hostname, host } = new URL(aiUrl);
  const isLocal = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(hostname);
  // Ollama passes "-cloud" models on to its own servers even though the address is local.
  if (isLocal && /[:-]cloud$/.test(aiModel)) return `${aiModel} is a cloud model, so your questions leave this computer. Your ledger does not.`;
  if (isLocal) return `Your questions go only to ${aiModel} on this computer.`;
  return `Your questions, with the names you type, are sent to ${aiModel} at ${host}. Your ledger is not.`;
}

function DraftCard({ draft }) {
  const navigate = useNavigate();
  const rows = [
    ['Type', <TypeLabel key="type" type={draft.type} />],
    ['Party', draft.partyId ? draft.partyName : `${draft.partyName} (not in your parties yet)`],
    ...draft.items.map(({ productId, productName, quantity, unit = '', unitPricePaise }, index) => [
      draft.items.length > 1 ? `Product ${index + 1}` : 'Product',
      `${productName}${productId ? '' : ' (not in your products yet)'}, ${formatQuantity(quantity, unit).trim()} at ${formatMoney(unitPricePaise)}`,
    ]),
    ['Loading', draft.loadingChargePaise > 0 && formatMoney(draft.loadingChargePaise)],
    ['Order date', formatDate(draft.orderDate)],
    ['Due date', draft.dueDate && formatDate(draft.dueDate)],
    ['Delivery', draft.deliveryLocation],
    ['Notes', draft.notes],
  ].filter(([, value]) => value);

  return (
    <section aria-label="Draft entry" className="mt-3 rounded border border-rule-strong bg-field p-4">
      <h3 className="text-sm font-semibold">Draft, not saved</h3>
      <dl className="my-3 grid grid-cols-[6rem_1fr] gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <Button onClick={() => navigate('/form', { state: { draft } })}>Review and save</Button>
    </section>
  );
}

function LedgerFacts({ facts }) {
  return (
    <section aria-label="From your ledger" className="mt-3 border-l-[3px] border-thread pl-3 text-sm">
      {facts.map(({ title, rows }, index) => (
        <div key={index} className="mt-2 first:mt-0">
          <p className="break-words font-medium">{title}</p>
          <dl className="mt-1 grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1">
            {rows.map(([label, value], row) => (
              <div key={row} className="contents">
                <dt className="min-w-0 break-words text-ink-soft">{label}</dt>
                <dd className="text-right tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}

function Message({ role, content, draft, facts }) {
  const mine = role === 'user';
  return (
    <li className={mine ? 'flex justify-end' : ''}>
      <div className={mine ? 'max-w-[80%] rounded bg-wash px-3 py-2' : 'max-w-[90%]'}>
        <span className="sr-only">{mine ? 'You' : 'Assistant'}</span>
        <p className="whitespace-pre-wrap break-words text-sm">{content}</p>
        {draft && <DraftCard draft={draft} />}
        {facts && <LedgerFacts facts={facts} />}
      </div>
    </li>
  );
}

function Chat() {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState('');
  const end = useRef(null);

  const answer = useAction(async (history) => {
    const { reply, draft, facts, request } = await window.UserAPI.assistant.ask({ messages: toRequest(history) });
    setMessages([...history, { role: 'assistant', content: reply, draft, facts, request }]);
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
            {EXAMPLES.map((example) => (
              <Button key={example} variant="secondary" onClick={() => send(example)}>
                {example}
              </Button>
            ))}
          </EmptyState>
        )}
        <ul className="space-y-4">
          {messages.map((message, index) => (
            <Message key={index} {...message} />
          ))}
        </ul>
        {answer.busy && (
          <p role="status" className="mt-4 text-sm text-ink-faint">
            Working on it… The first answer can take a few minutes on an older computer.
          </p>
        )}
        {answer.error && (
          <div className="mt-4 space-y-3">
            <FormError error={answer.error} />
            <Button variant="secondary" onClick={() => answer.run(messages)}>
              Try again
            </Button>
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="mt-3 flex items-end gap-2 border-t border-rule pt-3"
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
      <p className="mt-2 text-xs text-ink-faint">The figures come straight from your entries, but the assistant can misread a question. Check that the answer is about what you asked.</p>
    </Card>
  );
}

function BuiltinAssistant() {
  const request = useModel();
  return (
    <Loadable request={request}>
      {(model) => {
        if (model.state === 'ready') {
          return (
            <>
              <PageHeader title="Assistant" description="Runs on this computer. Your questions and ledger data do not leave it." />
              <Chat />
            </>
          );
        }
        if (model.state === 'unsupported') {
          return (
            <>
              <PageHeader title="Assistant" />
              <Card>
                <EmptyState title={model.error} message="The rest of the app works as usual. You can still use the assistant through another AI server.">
                  <LinkButton to="/settings">Choose another server</LinkButton>
                </EmptyState>
              </Card>
            </>
          );
        }
        return (
          <>
            <PageHeader title="Assistant" description="Ask questions about your ledger, and draft entries by typing them" />
            <Card title="Set up once">
              <p className="mb-4 max-w-xl text-sm text-ink-soft">
                The assistant needs one download of {formatSize(model.totalBytes)}. After that it works without internet, and your questions and ledger data stay on this computer. There is
                nothing else to install and no account to make.
              </p>
              <ModelDownload model={model} onChange={request.reload} />
            </Card>
          </>
        );
      }}
    </Loadable>
  );
}

function ServerAssistant({ settings }) {
  if (settings.aiUrl && settings.aiModel) {
    return (
      <>
        <PageHeader title="Assistant" description={serverNotice(settings)} />
        <Chat />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Assistant" description="Ask questions about your ledger" />
      <Card>
        <EmptyState title="The AI server is not set up yet" message="Settings is set to use another AI server, but its address or model is missing. Add them, or go back to the built-in assistant.">
          <LinkButton to="/settings">Open Settings</LinkButton>
        </EmptyState>
      </Card>
    </>
  );
}

export default function Assistant() {
  const request = useApi(() => window.UserAPI.settings.get());

  return (
    <div className="flex h-full max-w-3xl flex-col">
      <Loadable request={request}>{(settings) => (settings.aiProvider === 'server' ? <ServerAssistant settings={settings} /> : <BuiltinAssistant />)}</Loadable>
    </div>
  );
}
