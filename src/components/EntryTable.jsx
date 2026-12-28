import { Link } from 'react-router-dom';
import { formatDate, formatMoney, formatQuantity } from '../lib/format';
import { Cell, StatusBadge, Table, TypeLabel } from './ui';

const COLUMNS = {
  bill: {
    label: 'Bill',
    render: ({ id }) => (
      <Link to={`/form/${id}`} aria-label={`Open bill ${id}`} className="font-medium text-teal-800 after:absolute after:inset-0">
        #{id}
      </Link>
    ),
  },
  date: { label: 'Date', className: 'whitespace-nowrap', render: ({ orderDate }) => formatDate(orderDate) },
  type: { label: 'Type', render: ({ type }) => <TypeLabel type={type} /> },
  party: { label: 'Party', className: 'min-w-24 break-words', render: ({ partyName }) => partyName },
  product: {
    label: 'Product',
    className: 'min-w-24 break-words',
    render: ({ productName, quantity, unit }) => (
      <>
        {productName}
        <span className="block text-xs text-slate-500">{formatQuantity(quantity, unit)}</span>
      </>
    ),
  },
  due: { label: 'Due', className: 'whitespace-nowrap', render: ({ dueDate }) => formatDate(dueDate) },
  total: { label: 'Total', numeric: true, render: ({ totalPaise }) => formatMoney(totalPaise) },
  balance: { label: 'Balance', numeric: true, render: ({ balancePaise }) => formatMoney(balancePaise) },
  status: { label: 'Status', render: ({ status }) => <StatusBadge status={status} /> },
};

export default function EntryTable({ label, rows, columns }) {
  const shown = columns.map((key) => ({ key, ...COLUMNS[key] }));
  return (
    <Table label={label} columns={shown}>
      {rows.map((row) => (
        <tr key={row.id} className="relative hover:bg-slate-50">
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
