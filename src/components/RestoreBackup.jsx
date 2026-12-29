import { useState } from 'react';
import PasswordField from './PasswordField';
import { useToast } from './Toast';
import { Button, FormError, Modal } from './ui';
import { useAction } from './useAction';

export default function RestoreBackup({ disabled, variant = 'secondary' }) {
  const toast = useToast();
  const [chosen, setChosen] = useState(null);
  const [password, setPassword] = useState('');
  const close = () => {
    setChosen(null);
    setPassword('');
    restore.reset();
  };
  const choose = useAction(async () => {
    const file = await window.UserAPI.files.chooseBackup();
    if (file.chosen) setChosen(file);
  }, toast.error);
  const restore = useAction(async () => {
    await window.UserAPI.files.restore({ password });
    close();
  });

  return (
    <>
      <Button variant={variant} disabled={disabled || choose.busy} onClick={choose.run}>
        Restore from backup
      </Button>
      {chosen && (
        <Modal title="Restore from this backup?" busy={restore.busy} onClose={close}>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              restore.run();
            }}
          >
            <p className="break-words text-sm font-medium">{chosen.name}</p>
            <p className="text-sm text-ink-soft">
              This backup replaces the current ledger, and the app restarts. Bills and payments added after the backup was made will no longer be in the ledger.
            </p>
            {chosen.needsPassword && <PasswordField label="Password of this backup" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} />}
            <FormError error={restore.error} />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={restore.busy} onClick={close}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" disabled={restore.busy}>
                {restore.busy ? 'Restoring…' : 'Restore'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
