import { useEffect, useState } from 'react';
import { useApi } from '../lib/useApi';
import { Button } from './ui';
import { useAction } from './useAction';

const POLL_MS = 60000;

const ACTIONS = {
  ready: { text: 'is ready to install', label: 'Restart to update', busyLabel: 'Restarting…', run: () => window.UserAPI.updates.install() },
  available: { text: 'is available', label: 'Open the download page', busyLabel: 'Opening…', run: () => window.UserAPI.updates.openPage() },
};

export default function UpdateNotice() {
  const { data: update, reload } = useApi(() => window.UserAPI.updates.status());
  const [hidden, setHidden] = useState(false);
  const action = ACTIONS[update?.state];
  const start = useAction(() => action.run());

  useEffect(() => {
    const timer = setInterval(reload, POLL_MS);
    return () => clearInterval(timer);
  }, [reload]);

  if (!action || hidden) return null;
  const problem = start.error?.message ?? update.error;
  return (
    <section aria-label="Update" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded bg-paper px-[var(--gutter)] py-2">
      <div className="text-sm">
        <p role="status">
          Version {update.version} {action.text}.
        </p>
        {problem && (
          <p role="alert" className="text-warn">
            {problem}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {update.error && (
          <Button variant="secondary" onClick={() => window.UserAPI.updates.openPage()}>
            Open the download page
          </Button>
        )}
        <Button disabled={start.busy} onClick={start.run}>
          {start.busy ? action.busyLabel : action.label}
        </Button>
        <Button variant="ghost" onClick={() => setHidden(true)}>
          Later
        </Button>
      </div>
    </section>
  );
}
