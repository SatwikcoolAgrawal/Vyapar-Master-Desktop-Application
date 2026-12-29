import { useEffect, useId } from 'react';
import { useApi } from '../lib/useApi';
import { Button, FormError } from './ui';
import { useAction } from './useAction';

export const formatSize = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.round(bytes / 1e6)} MB`);

export function useModel() {
  const request = useApi(() => window.UserAPI.model.status());
  const { data, reload } = request;
  const downloading = data?.state === 'downloading' || data?.learning?.state === 'downloading';

  useEffect(() => {
    if (!downloading) return undefined;
    const timer = setInterval(reload, 1000);
    return () => clearInterval(timer);
  }, [downloading, reload]);

  return request;
}

function DownloadProgress({ model, onCancelled }) {
  const id = useId();
  const cancel = useAction(async () => {
    await window.UserAPI.model.cancel();
    onCancelled();
  });
  const received = Math.min(model.receivedBytes, model.totalBytes);
  const checking = received === model.totalBytes;

  return (
    <div className="max-w-md space-y-3">
      <label htmlFor={id} className="block text-sm font-medium">
        {checking ? 'Checking the download…' : 'Downloading…'}
      </label>
      <progress
        id={id}
        className="block h-2 w-full appearance-none overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-rule [&::-webkit-progress-value]:bg-ink"
        max={model.totalBytes}
        value={received}
      />
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm tabular-nums text-ink-soft">
          {formatSize(received)} of {formatSize(model.totalBytes)}
        </p>
        <Button variant="secondary" disabled={cancel.busy} onClick={cancel.run}>
          Cancel
        </Button>
      </div>
      <p className="text-xs text-ink-faint">You can keep using the rest of the app. If you close it, you can continue the download from here next time.</p>
      <FormError error={cancel.error} />
    </div>
  );
}

export function ModelDownload({ model, onChange, label = 'Download the assistant' }) {
  const download = useAction(async () => {
    await window.UserAPI.model.download();
    onChange();
  });
  if (model.state === 'downloading') return <DownloadProgress model={model} onCancelled={onChange} />;

  const remaining = formatSize(model.totalBytes - model.receivedBytes);
  return (
    <div className="space-y-3">
      <FormError error={download.error ?? (model.error && { message: model.error })} />
      <Button disabled={download.busy} onClick={download.run}>
        {model.receivedBytes ? `Continue download (${remaining} left)` : `${label} (${remaining})`}
      </Button>
    </div>
  );
}
