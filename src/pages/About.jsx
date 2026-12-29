import { Card, Loadable, PageHeader } from '../components/ui';
import { useApi } from '../lib/useApi';

const FEATURES = [
  'Record sales and purchases, with due dates, dispatch details and part payments.',
  'See what each party owes you and what you owe them, with a running statement.',
  'Compare sales and purchases over time, and find your top products and parties.',
  'Ask the built-in assistant about your ledger, and let it draft entries for you to check.',
  'Send bills and payment reminders on WhatsApp, once you connect it in Settings.',
];

export default function About() {
  const request = useApi(() => window.UserAPI.app.info());
  return (
    <div className="max-w-2xl">
      <PageHeader title="About" description="A desktop ledger for small trading businesses" />
      <Card title="Version">
        <Loadable request={request}>{({ version }) => <p className="text-sm tabular-nums">Vyapar Master {version}</p>}</Loadable>
      </Card>
      <Card title="What it does">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-ink-soft">
          {FEATURES.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
      </Card>
      <Card title="Where your data lives">
        <div className="space-y-2 text-sm text-ink-soft">
          <p>Your ledger is a database file on this computer, in your user account&apos;s application data folder. The app has no cloud account.</p>
          <p>Data leaves this computer only when you send a WhatsApp message, or if you choose another server for the assistant in Settings.</p>
          <p>The app asks GitHub for new versions, without sending anything about you. You can turn this off in Settings.</p>
          <p>Because the ledger is on one computer, back it up regularly and keep a copy somewhere else.</p>
        </div>
      </Card>
    </div>
  );
}
