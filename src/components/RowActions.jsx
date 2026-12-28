import { LuPencil, LuTrash2 } from 'react-icons/lu';
import { Button } from './ui';

export default function RowActions({ name, onEdit, onDelete }) {
  return (
    <div className="relative flex justify-end gap-1">
      <Button variant="ghost" className="!px-2" aria-label={`Edit ${name}`} title="Edit" onClick={onEdit}>
        <LuPencil aria-hidden="true" />
      </Button>
      <Button variant="ghost" className="!px-2" aria-label={`Delete ${name}`} title="Delete" onClick={onDelete}>
        <LuTrash2 aria-hidden="true" />
      </Button>
    </div>
  );
}
