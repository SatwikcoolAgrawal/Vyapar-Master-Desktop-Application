import { Card, LinkButton, Loadable, PageHeader } from '../components/ui';
import { TOPICS } from '../../models/help.mjs';
import { useApi } from '../lib/useApi';

export default function Help() {
  const request = useApi(() => window.UserAPI.app.info());
  return (
    <div className="max-w-2xl">
      <PageHeader title="Help" description="Click what you want to do. You can also ask the assistant in your own words.">
        <LinkButton to="/assistant" variant="secondary">
          Ask the assistant
        </LinkButton>
      </PageHeader>
      <Card title="How do I…">
        <ul className="divide-y divide-rule border-y border-rule">
          {Object.entries(TOPICS).map(([key, { title, steps, to, action }]) => (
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
      </Card>
      <Card title="Where your data is kept">
        <div className="space-y-2 text-sm text-ink-soft">
          <p>Your ledger is a file on this computer. There is no online account, so nobody else can see it.</p>
          <p>Something leaves this computer only when you send a WhatsApp message, or when you choose another server for the assistant in Settings.</p>
          <p>If this computer breaks, only a backup can bring your ledger back. Keep one on a pen drive or another computer.</p>
        </div>
      </Card>
      <Card title="About this app">
        <Loadable request={request}>{({ version }) => <p className="text-sm tabular-nums">Vyapar Master {version}</p>}</Loadable>
      </Card>
    </div>
  );
}
