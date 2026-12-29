import { useState } from 'react';
import { useToast } from './Toast';
import { Button, ConfirmModal } from './ui';
import { useAction } from './useAction';

export default function RestoreBackup({ disabled, variant = 'secondary' }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const restore = useAction(async () => {
    await window.UserAPI.files.restore();
    setConfirming(false);
  }, (error) => {
    setConfirming(false);
    toast.error(error);
  });

  return (
    <>
      <Button variant={variant} disabled={disabled || restore.busy} onClick={() => setConfirming(true)}>
        Restore from backup
      </Button>
      {confirming && (
        <ConfirmModal
          title="Restore from a backup?"
          message="The backup you choose replaces the current ledger, and the app restarts. Bills and payments added after that backup was made will no longer be in the ledger."
          confirmLabel={restore.busy ? 'Restoring…' : 'Choose backup'}
          busy={restore.busy}
          onConfirm={restore.run}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  );
}
