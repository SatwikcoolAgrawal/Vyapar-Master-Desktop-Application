import { useToast } from './Toast';
import { ConfirmModal } from './ui';
import { useAction } from './useAction';

export default function DeleteModal({ title, message, remove, onDeleted, onClose }) {
  const toast = useToast();
  const { run, busy } = useAction(
    async () => {
      const result = await remove();
      toast.success('Deleted');
      onDeleted(result);
    },
    (error) => {
      toast.error(error);
      onClose();
    },
  );
  return <ConfirmModal title={title} message={message} busy={busy} onConfirm={run} onClose={onClose} />;
}
