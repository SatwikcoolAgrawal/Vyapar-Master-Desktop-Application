import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import TaskMessage, { Feedback } from '../components/assistant/cards';
import { MAX_LENGTH, answerLast, clearChat, send, setQuestion, updateMessage, useChat } from '../components/assistant/chat';
import { ModelDownload, formatSize, useModel } from '../components/BuiltinModel';
import { Button, Card, EmptyState, Field, FormError, LinkButton, Loadable, PageHeader } from '../components/ui';
import { remoteServer } from '../lib/aiServer';
import { useApi } from '../lib/useApi';

const QUESTIONS = ['Who owes me money?', 'What did I sell this month?', 'How do I add my logo?'];
// One centred column, so a wide page has the same space on both sides of the chat.
const COLUMN = 'mx-auto w-full max-w-3xl';
// These go into the box first, because the names are only examples.
const TASKS = ['Sold 10 kg rice to Ram at 50', 'Ram paid 500 cash'];

function serverNotice(settings) {
  const server = remoteServer(settings);
  if (!server) return `Your questions go only to ${settings.aiModel} on this computer.`;
  return `Your questions, with the names you type, are sent to ${server}. Your ledger is not.`;
}

function LedgerFacts({ facts }) {
  return (
    <section aria-label="From your ledger" className="mt-3 border-l-[3px] border-thread pl-3 text-sm">
      {facts.map(({ title, rows }, index) => (
        <div key={index} className="mt-2 first:mt-0">
          <p className="break-words font-medium">{title}</p>
          <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-6 gap-y-1">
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

function Message(message) {
  const { id, role, content, facts, focus, done } = message;
  const mine = role === 'user';
  const box = useRef(null);
  useEffect(() => {
    if (!focus) return;
    box.current.focus();
    updateMessage(id, { focus: false });
  }, [id, focus]);
  return (
    <li className={mine ? 'flex justify-end' : ''}>
      <div ref={box} tabIndex={-1} className={mine ? 'max-w-[80%] rounded bg-wash px-3 py-2' : ''}>
        <span className="sr-only">{mine ? 'You' : 'Assistant'}</span>
        {!done && <p className="whitespace-pre-wrap break-words text-sm">{content}</p>}
        {!mine && <TaskMessage {...message} />}
        {facts && <LedgerFacts facts={facts} />}
        {!mine && <Feedback {...message} />}
      </div>
    </li>
  );
}

// A question typed on Home is asked once. Its visit is remembered, because going back opens the same one again.
const askedVisits = new Set();
function useQuestionFromHome(handle) {
  const { key, state } = useLocation();
  const navigate = useNavigate();
  const question = state?.question;
  useEffect(() => {
    if (!question || askedVisits.has(key)) return;
    askedVisits.add(key);
    handle(question);
    navigate('.', { replace: true, state: null });
  });
}

function ChatHeader({ description }) {
  const { messages } = useChat();
  return (
    <PageHeader title="Assistant" description={description}>
      {messages.length > 0 && (
        <Button variant="secondary" onClick={clearChat}>
          New chat
        </Button>
      )}
    </PageHeader>
  );
}

function Chat() {
  const { messages, question, busy, error } = useChat();
  const end = useRef(null);
  const input = useRef(null);
  useQuestionFromHome((text) => send(text) || setQuestion(text));

  useEffect(() => {
    // It only saves time. If it fails, the first question says why.
    window.UserAPI.assistant.prepare().catch(() => {});
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [messages.length, busy, error]);

  const fill = (example) => {
    setQuestion(example);
    input.current.querySelector('input').focus();
  };

  return (
    <Card className="flex min-h-0 flex-1 flex-col">
      {/* The space for the scrollbar is kept on both sides, so the chat stays in line with the box below it. */}
      <div className="relative -mx-2.5 min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable_both-edges]" role="log" aria-label="Conversation" tabIndex={0}>
        <div className={COLUMN}>
          {messages.length === 0 && (
            <>
              <EmptyState title="What do you want to do?" message="Write it the way you say it, in English or Hindi. Nothing is saved or sent until you click the button.">
                {QUESTIONS.map((example) => (
                  <Button key={example} variant="secondary" onClick={() => send(example)}>
                    {example}
                  </Button>
                ))}
              </EmptyState>
              <p className="text-sm text-ink-soft">To make a bill or record a payment, click an example and put in your own names and amounts:</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {TASKS.map((example) => (
                  <Button key={example} variant="secondary" onClick={() => fill(example)}>
                    {example}
                  </Button>
                ))}
              </div>
            </>
          )}
          <ul className="space-y-4">
            {messages.map((message) => (
              <Message key={message.id} {...message} />
            ))}
          </ul>
          {busy && (
            <p role="status" className="mt-4 text-sm text-ink-faint">
              Working on it… The first answer can take a few minutes on an older computer.
            </p>
          )}
          {error && (
            <div className="mt-4 space-y-3">
              <FormError error={error} />
              <Button variant="secondary" onClick={answerLast}>
                Try again
              </Button>
            </div>
          )}
          <div ref={end} />
        </div>
      </div>
      <form
        ref={input}
        className={`${COLUMN} mt-3 flex items-end gap-2 border-t border-rule pt-3`}
        onSubmit={(event) => {
          event.preventDefault();
          send(question);
        }}
      >
        <Field label="Your question or task" className="flex-1" value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={MAX_LENGTH} autoComplete="off" />
        <Button type="submit" disabled={busy || !question.trim()}>
          Ask
        </Button>
      </form>
      <p className={`${COLUMN} mt-2 text-xs text-ink-faint`}>It can misunderstand you, so check names and amounts before you save.</p>
    </Card>
  );
}

// The question typed on Home waits in the box until the assistant is downloaded.
function KeepQuestion() {
  const { question } = useChat();
  useQuestionFromHome(setQuestion);
  return question && <p className="mb-4 break-words text-sm">Your question is kept until the assistant is ready: “{question}”</p>;
}

const Notice = ({ children }) => (
  <Card>
    <div className={COLUMN}>{children}</div>
  </Card>
);

// For an owner who already has the first model.
function LearningOffer({ model, onChange }) {
  if (!['missing', 'downloading'].includes(model.learning?.state)) return null;
  return (
    <div className={`${COLUMN} mb-3 rounded border border-rule-strong p-3`}>
      <p className="mb-2 text-sm">With one more download, the assistant can learn from your earlier requests. It stays on this computer.</p>
      <ModelDownload model={model.learning} onChange={onChange} label="Download it" />
    </div>
  );
}

function BuiltinAssistant({ learns }) {
  const request = useModel();
  return (
    <Loadable request={request}>
      {(model) => {
        if (model.state === 'ready') {
          return (
            <>
              <ChatHeader description="Your questions and ledger stay on this computer." />
              {learns && <LearningOffer model={model} onChange={request.reload} />}
              <Chat />
            </>
          );
        }
        if (model.state === 'unsupported') {
          return (
            <>
              <PageHeader title="Assistant" />
              <Notice>
                <KeepQuestion />
                <EmptyState title={model.error} message="The rest of the app works as usual. You can still use the assistant through another AI server.">
                  <LinkButton to="/settings">Choose another server</LinkButton>
                </EmptyState>
              </Notice>
            </>
          );
        }
        return (
          <>
            <PageHeader title="Assistant" description="Tell it what you need: make a bill, record a payment, or ask about your ledger" />
            <Notice>
              <h2 className="mb-3 text-lg font-semibold">Set up once</h2>
              <KeepQuestion />
              <p className="mb-4 text-sm text-ink-soft">
                The assistant needs one download of {formatSize(model.totalBytes)}. After that it works without internet, and your questions and ledger data stay on this computer. There is
                nothing else to install and no account to make.
              </p>
              <ModelDownload model={model} onChange={request.reload} />
            </Notice>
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
        <ChatHeader description={serverNotice(settings)} />
        <Chat />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Assistant" description="Tell it what you need" />
      <Notice>
        <KeepQuestion />
        <EmptyState title="The AI server is not set up yet" message="Settings is set to use another AI server, but its address or model is missing. Add them, or go back to the built-in assistant.">
          <LinkButton to="/settings">Open Settings</LinkButton>
        </EmptyState>
      </Notice>
    </>
  );
}

export default function Assistant() {
  const request = useApi(() => window.UserAPI.settings.get());

  return (
    <div className="flex h-full flex-col">
      <Loadable request={request}>{(settings) => (settings.aiProvider === 'server' ? <ServerAssistant settings={settings} /> : <BuiltinAssistant learns={settings.learning !== 'off'} />)}</Loadable>
    </div>
  );
}
