import { useState } from 'react';
import DeleteModal from '../components/DeleteModal';
import ProductModal from '../components/ProductModal';
import RowActions from '../components/RowActions';
import { Button, Card, Cell, EmptyState, Field, Loadable, PageHeader, Table } from '../components/ui';
import { formatMoney } from '../lib/format';
import { useApi } from '../lib/useApi';

const COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'unit', label: 'Unit' },
  { key: 'hsn', label: 'HSN' },
  { key: 'gst', label: 'GST', numeric: true },
  { key: 'rate', label: 'Rate per unit', numeric: true },
  { key: 'actions', label: 'Actions', hidden: true },
];

function ProductTable({ products, onEdit, onDelete }) {
  return (
    <Table label="Products" columns={COLUMNS}>
      {products.map((product) => (
        <tr key={product.id} className="hover:bg-wash">
          <Cell className="min-w-40 break-words font-medium">{product.name}</Cell>
          <Cell>{product.unit}</Cell>
          <Cell className="tabular-nums">{product.hsn || '–'}</Cell>
          <Cell numeric>{product.gstRateBp ? `${product.gstRateBp / 100}%` : '–'}</Cell>
          <Cell numeric>{formatMoney(product.unitPricePaise)}</Cell>
          <Cell>
            <RowActions name={product.name} onEdit={() => onEdit(product)} onDelete={() => onDelete(product)} />
          </Cell>
        </tr>
      ))}
    </Table>
  );
}

export default function Products() {
  const request = useApi(() => window.UserAPI.products.list());
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const closeAndReload = () => {
    setEditing(null);
    setDeleting(null);
    request.reload();
  };

  return (
    <>
      <PageHeader title="Products" description="What you sell and buy. A new rate changes only new bills.">
        <Button onClick={() => setEditing({})}>Add product</Button>
      </PageHeader>
      <Loadable request={request}>
        {(products) => {
          const shown = products.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()));
          if (!products.length) {
            return (
              <Card>
                <EmptyState title="No products yet" message="Add a product once, and its rate fills in on every new bill.">
                  <Button onClick={() => setEditing({})}>Add product</Button>
                </EmptyState>
              </Card>
            );
          }
          return (
            <Card>
              <Field label="Search" type="search" placeholder="Product name" className="mb-5 max-w-xs" value={search} onChange={(event) => setSearch(event.target.value)} />
              {shown.length ? <ProductTable products={shown} onEdit={setEditing} onDelete={setDeleting} /> : <EmptyState title="No products match" />}
            </Card>
          );
        }}
      </Loadable>
      {editing && <ProductModal product={editing.id ? editing : undefined} onSaved={closeAndReload} onClose={() => setEditing(null)} />}
      {deleting && (
        <DeleteModal
          title={`Delete ${deleting.name}?`}
          message="A product can only be deleted when no bill uses it. This cannot be undone."
          remove={() => window.UserAPI.products.remove(deleting.id)}
          onDeleted={closeAndReload}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}
