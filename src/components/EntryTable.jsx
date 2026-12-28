import { Link } from 'react-router-dom';
import { formatDate, formatMoney, formatQuantity } from '../lib/format';
import { Cell, StatusBadge, Table, TypeLabel } from './ui';

const COLUMNS = {
  bill: {
    label: 'Bill',
    render: ({ id }) => (
      <Link to={`/form/${id}`} aria-label={`Open bill ${id}`} className="font-medium tabular-nums underline-offset-4 after:absolute after:inset-0 group-hover:underline">
        #{id}
      </Link>
    ),
  },
  date: { label: 'Date', className: 'whitespace-nowrap', render: ({ orderDate }) => formatDate(orderDate) },
  type: { label: 'Type', render: ({ type }) => <TypeLabel type={type} /> },
  party: { label: 'Party', className: 'min-w-24 break-words', render: ({ partyName }) => partyName },
  product: {
    label: 'Product',
    className: 'min-w-40 break-words',
    render: ({ productName, quantity, unit }) => (
      <>
        {productName}
        <span className="block text-xs text-ink-faint">{formatQuantity(quantity, unit)}</span>
      </>
    ),
  },
  due: { label: 'Due', className: 'whitespace-nowrap', render: ({ dueDate }) => formatDate(dueDate) },
  total: { label: 'Total', numeric: true, render: ({ type, totalPaise }) => <span className={type === 'sale' ? 'text-in' : 'text-out'}>{formatMoney(totalPaise)}</span> },
  balance: { label: 'Balance', numeric: true, render: ({ balancePaise }) => <span className={balancePaise ? 'font-semibold' : 'text-ink-faint'}>{formatMoney(balancePaise)}</span> },
  status: { label: 'Status', render: ({ status }) => <StatusBadge status={status} /> },
};

export default function EntryTable({ label, rows, columns }) {
  const shown = columns.map((key) => ({ key, ...COLUMNS[key] }));
  return (
    <Table label={label} columns={shown}>
      {rows.map((row) => (
        <tr key={row.id} className="group relative hover:bg-wash">
          {shown.map(({ key, numeric, className, render }) => (
            <Cell key={key} numeric={numeric} className={className}>
              {render(row)}
            </Cell>
          ))}
        </tr>
      ))}
    </Table>
  );
}
