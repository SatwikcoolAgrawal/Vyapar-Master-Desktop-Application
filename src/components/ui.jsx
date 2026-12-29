import { useEffect, useId, useRef } from 'react';
import { LuArrowDownLeft, LuArrowUpRight, LuCheck, LuChevronDown, LuCircle, LuClockAlert, LuContrast } from 'react-icons/lu';
import { Link } from 'react-router-dom';

const VARIANTS = {
  primary: 'border border-ink bg-ink text-paper hover:bg-ink-soft',
  secondary: 'border border-rule-strong bg-field text-ink hover:border-ink hover:bg-wash',
  danger: 'border border-warn bg-warn text-paper hover:bg-ink',
  ghost: 'text-ink-soft hover:bg-wash hover:text-ink',
};

const CONTROL =
  'control min-h-10 w-full rounded border border-rule-strong bg-field px-3 py-2 text-sm text-ink placeholder:text-ink-faint hover:border-ink disabled:border-rule disabled:bg-wash disabled:text-ink-faint';

const BUTTON =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded min-h-10 px-4 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50';

export function Button({ variant = 'primary', className = '', type = 'button', ...props }) {
  return <button type={type} className={`${BUTTON} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function LinkButton({ variant = 'primary', className = '', ...props }) {
  return <Link className={`${BUTTON} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function PageTitle({ title, description }) {
  return (
    <div className="min-w-0">
      <h1 className="break-words text-2xl font-semibold">{title}</h1>
      {description && <p className="mt-0.5 text-sm text-ink-soft">{description}</p>}
    </div>
  );
}

export function PageHeader({ title, description, children }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <PageTitle title={title} description={description} />
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Card({ title, action, className = '', children }) {
  return (
    <section className={`border-t border-ink pb-6 pt-3 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({ label, hint, as: Control = 'input', className = '', children, ...props }) {
  const id = useId();
  const isSelect = Control === 'select';
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-ink-soft">
        {label}
        {props.required && <span className="text-warn"> *</span>}
      </label>
      <div className="relative">
        <Control id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={`${CONTROL} ${isSelect ? 'appearance-none truncate !pr-9' : ''}`} {...props}>
          {children}
        </Control>
        {isSelect && <LuChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-3 text-ink-soft" />}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-ink-faint">
          {hint}
        </p>
      )}
    </div>
  );
}

// Scrolling over a focused number input would otherwise change the amount silently.
const blurOnWheel = (event) => event.currentTarget.blur();

export function NumberField(props) {
  return <Field type="number" inputMode="decimal" min="0" step="0.01" onWheel={blurOnWheel} {...props} />;
}

export function Modal({ title, busy = false, full = false, actions, onClose, children }) {
  const dialog = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const opener = document.activeElement;
    dialog.current.showModal();
    return () => opener.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      // Chromium closes a dialog on repeated Esc presses even when its cancel event is refused, which would hide the result.
      closedby={busy ? 'none' : 'closerequest'}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      onClose={onClose}
      className={`rounded border-t-4 border-ink bg-paper text-ink backdrop:bg-ink/60 ${
        full ? 'mb-2 mt-[calc(var(--titlebar-height)+0.5rem)] flex h-[calc(100%-var(--titlebar-height)-1rem)] max-h-none w-[calc(100%-1rem)] max-w-none flex-col p-4' : 'w-[calc(100%-3rem)] max-w-lg p-6'
      }`}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 id={titleId} className="min-w-0 text-xl font-semibold">
          {title}
        </h2>
        {actions}
      </div>
      {children}
    </dialog>
  );
}

export function ConfirmModal({ title, message, confirmLabel = 'Delete', busy, onConfirm, onClose }) {
  return (
    <Modal title={title} busy={busy} onClose={onClose}>
      <p className="text-sm text-ink-soft">{message}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" disabled={busy} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

const STATUS = {
  paid: { label: 'Paid', Icon: LuCheck, className: 'text-ink-faint' },
  partial: { label: 'Part paid', Icon: LuContrast, className: 'text-ink-soft' },
  unpaid: { label: 'Not paid', Icon: LuCircle, className: 'text-ink-soft' },
  overdue: { label: 'Late', Icon: LuClockAlert, className: 'font-semibold text-warn' },
};

function IconLabel({ label, Icon, className }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap align-bottom ${className}`}>
      <Icon size={14} aria-hidden="true" className="shrink-0" />
      {label}
    </span>
  );
}

export const StatusBadge = ({ status }) => <IconLabel {...STATUS[status]} />;

const TYPES = {
  sale: { label: 'Sale', Icon: LuArrowDownLeft, className: 'font-medium text-in' },
  purchase: { label: 'Purchase', Icon: LuArrowUpRight, className: 'font-medium text-out' },
  received: { label: 'Payment received', Icon: LuArrowDownLeft, className: 'font-medium text-in' },
  made: { label: 'Payment made', Icon: LuArrowUpRight, className: 'font-medium text-out' },
};

export const TypeLabel = ({ type }) => <IconLabel {...TYPES[type]} />;

export function Stat({ label, value, hint, tone = 'text-ink', className = '' }) {
  return (
    <div className={`border-t border-ink pt-2 ${className}`}>
      <dt className="text-xs text-ink-soft">{label}</dt>
      <dd className={`mt-0.5 break-words text-xl font-semibold tabular-nums ${tone}`}>{value}</dd>
      {hint && <dd className="text-xs text-ink-faint">{hint}</dd>}
    </div>
  );
}

export function StatGrid({ children }) {
  return <dl className="mb-8 grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-x-6 gap-y-5">{children}</dl>;
}

export function Table({ label, columns, children }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="relative overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-rule-strong text-xs text-ink-soft">
            {columns.map(({ key, label: heading, numeric, hidden }) => (
              <th key={key} scope="col" className={`whitespace-nowrap px-3 pb-1.5 font-medium first:pl-0 last:pr-0 ${numeric ? 'text-right' : ''}`}>
                {hidden ? <span className="sr-only">{heading}</span> : heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">{children}</tbody>
      </table>
    </div>
  );
}

export function Cell({ numeric, className = '', children }) {
  return <td className={`px-3 py-2.5 first:pl-0 last:pr-0 ${numeric ? 'whitespace-nowrap text-right tabular-nums' : ''} ${className}`}>{children}</td>;
}

export function EmptyState({ title, message, children }) {
  return (
    <div className="py-8">
      <p className="text-lg font-semibold">{title}</p>
      {message && <p className="mt-1 max-w-md text-sm text-ink-soft">{message}</p>}
      {children && <div className="mt-4 flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <EmptyState title="This could not be loaded" message={error.message}>
      <Button variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </EmptyState>
  );
}

export function Loading() {
  return (
    <p role="status" className="py-8 text-sm text-ink-faint">
      Loading…
    </p>
  );
}

export function Loadable({ request: { data, error, reload }, children }) {
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (data === null) return <Loading />;
  return children(data);
}

export function FormError({ error }) {
  if (!error) return null;
  return (
    <p role="alert" className="border-l-2 border-warn bg-warn-wash px-3 py-2 text-sm text-warn">
      {error.message}
    </p>
  );
}
