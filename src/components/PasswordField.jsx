import { useState } from 'react';
import { Button, Field } from './ui';

export default function PasswordField({ label, ...props }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex items-start gap-2">
      <Field label={label} type={shown ? 'text' : 'password'} maxLength={200} autoComplete="off" spellCheck={false} required className="min-w-0 flex-1" {...props} />
      <div>
        {/* As high as the label beside it, in every text size. */}
        <span aria-hidden="true" className="mb-1 block text-xs">
          &nbsp;
        </span>
        <Button variant="secondary" aria-pressed={shown} aria-label={`Show ${label.toLowerCase()}`} onClick={() => setShown(!shown)}>
          Show
        </Button>
      </div>
    </div>
  );
}
