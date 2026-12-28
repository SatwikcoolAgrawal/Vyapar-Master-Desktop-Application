import { useEffect, useId, useRef } from 'react';
import { LuArrowDownLeft, LuArrowUpRight } from 'react-icons/lu';
import { Link } from 'react-router-dom';

const VARIANTS = {
  primary: 'bg-teal-700 text-white hover:bg-teal-800',
  secondary: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
  danger: 'bg-rose-700 text-white hover:bg-rose-800',
  ghost: 'text-slate-600 hover:bg-slate-200',
};

const CONTROL =
  'min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100 disabled:text-slate-500';

const BUTTON =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50';

export function Button({ variant = 'primary', className = '', type = 'button', ...props }) {
  return <button type={type} className={`${BUTTON} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function LinkButton({ variant = 'primary', className = '', ...props }) {
  return <Link className={`${BUTTON} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function PageHeader({ title, description, children }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-600">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export function Card({ title, action, className = '', children }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-4 ${className}`}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-700">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({ label, hint, as: Control = 'input', className = '', children, ...props }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700">
        {label}
        {props.required && <span className="text-rose-700"> *</span>}
      </label>
      <Control id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={CONTROL} {...props}>
        {children}
      </Control>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-slate-500">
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

export function Modal({ title, onClose, children }) {
  const dialog = useRef(null);
  const titleId = useId();

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
      className="w-full max-w-lg rounded-xl p-5 shadow-xl backdrop:bg-slate-900/50"
    >
      <h2 id={titleId} className="mb-4 text-lg font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  );
}

export function ConfirmModal({ title, message, confirmLabel = 'Delete', busy, onConfirm, onClose }) {
  return (
    <Modal title={title} onClose={onClose}>
      <p className="text-sm text-slate-600">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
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
  paid: 'bg-emerald-100 text-emerald-800',
  partial: 'bg-amber-100 text-amber-900',
  unpaid: 'bg-slate-200 text-slate-700',
  overdue: 'bg-rose-100 text-rose-800',
};

export function StatusBadge({ status }) {
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium capitalize ${STATUS[status]}`}>{status}</span>;
}

const TYPES = {
  sale: { label: 'Sale', Icon: LuArrowUpRight, className: 'text-teal-800' },
  purchase: { label: 'Purchase', Icon: LuArrowDownLeft, className: 'text-amber-800' },
};

export function TypeLabel({ type }) {
  const { label, Icon, className } = TYPES[type];
  return (
    <span className={`inline-flex items-center gap-1 align-bottom font-medium ${className}`}>
      <Icon aria-hidden="true" />
      {label}
    </span>
  );
}

export function Stat({ label, value, hint, className = '' }) {
  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-4 ${className}`}>
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="mt-1 break-words text-lg font-semibold tabular-nums">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-slate-500">{hint}</dd>}
    </div>
  );
}

export function StatGrid({ children }) {
  return <dl className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3">{children}</dl>;
}

export function Table({ label, columns, children }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="relative overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-600">
            {columns.map(({ key, label: heading, numeric, hidden }) => (
              <th key={key} scope="col" className={`whitespace-nowrap px-3 py-2 font-medium ${numeric ? 'text-right' : ''}`}>
                {hidden ? <span className="sr-only">{heading}</span> : heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

export function Cell({ numeric, className = '', children }) {
  return <td className={`px-3 py-2 ${numeric ? 'whitespace-nowrap text-right tabular-nums' : ''} ${className}`}>{children}</td>;
}

export function EmptyState({ title, message, children }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="font-medium text-slate-800">{title}</p>
      {message && <p className="mx-auto mt-1 max-w-sm text-sm text-slate-600">{message}</p>}
      {children && <div className="mt-4 flex justify-center gap-2">{children}</div>}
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
    <p role="status" className="py-10 text-center text-sm text-slate-500">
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
    <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
      {error.message}
    </p>
  );
}
