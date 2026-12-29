import { useToast } from './Toast';
import { Button, FormError, Modal } from './ui';
import { useAction } from './useAction';

export default function RecordModal({ title, save, onSaved, onClose, children }) {
  const toast = useToast();
  const { run, busy, error } = useAction(async (values) => {
    const saved = await save(values);
    toast.success('Saved');
    onSaved(saved);
  });

  const submit = (event) => {
    event.preventDefault();
    run(Object.fromEntries(new FormData(event.currentTarget)));
  };

  return (
    <Modal title={title} busy={busy} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {children}
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}
