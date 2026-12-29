import { Button, Card, LinkButton, Loadable, PageHeader } from '../components/ui';
import { TOPICS } from '../../models/help.mjs';
import { useApi } from '../lib/useApi';

const TOPIC_LIST = Object.entries(TOPICS);
const MIDDLE = Math.ceil(TOPIC_LIST.length / 2);

function TopicList({ topics }) {
  return (
    <ul className="divide-y divide-rule border-b border-rule">
      {topics.map(([key, { title, steps, to, action }]) => (
        <li key={key}>
          <details name="topic">
            <summary className="cursor-pointer py-3 font-medium hover:bg-wash">{title}</summary>
            <ol className="list-decimal space-y-1.5 pb-3 pl-9 text-sm">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <LinkButton to={to} variant="secondary" className="mb-4 ml-4">
              {action}
            </LinkButton>
          </details>
        </li>
      ))}
    </ul>
  );
}

export default function Help() {
  const request = useApi(() => window.UserAPI.app.info());
  return (
    <>
      <PageHeader title="Help" description="Click what you want to do. You can also ask the assistant in your own words.">
        <LinkButton to="/assistant" variant="secondary">
          Ask the assistant
        </LinkButton>
      </PageHeader>
      <Card title="How do I…">
        <div className="halves !gap-y-0">
          <TopicList topics={TOPIC_LIST.slice(0, MIDDLE)} />
          <TopicList topics={TOPIC_LIST.slice(MIDDLE)} />
        </div>
      </Card>
      <div className="halves">
        <Card title="Where your data is kept">
          <div className="space-y-2 text-sm text-ink-soft">
            <p>Your ledger is a file on this computer. There is no online account, so nobody else can see it.</p>
            <p>Your data leaves this computer only when you open a customer's chat to send on WhatsApp, or when you choose another server for the assistant in Settings. The app also asks GitHub for new versions, and sends nothing about you. A copy from the Microsoft Store leaves that to the Store.</p>
            <p>If this computer breaks, only a backup can bring your ledger back. Make one on the Backup and files page and keep it on a pen drive or another computer.</p>
          </div>
        </Card>
        <Card title="About this app">
          <Loadable request={request}>{({ version }) => <p className="text-sm tabular-nums">VanikKosh {version}</p>}</Loadable>
          <p className="mb-3 mt-2 text-sm text-ink-soft">Tell us about a problem, or about a wrong or rude answer from the assistant. The page is public, so leave out customer names and amounts.</p>
          <Button variant="secondary" onClick={() => window.UserAPI.app.report()}>
            Report a problem
          </Button>
        </Card>
      </div>
    </>
  );
}
