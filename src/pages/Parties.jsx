import { useState } from 'react';
import { Link } from 'react-router-dom';
import DeleteModal from '../components/DeleteModal';
import PartyModal from '../components/PartyModal';
import RowActions from '../components/RowActions';
import { Button, Card, Cell, EmptyState, Field, Loadable, PageHeader, Table } from '../components/ui';
import { formatMoney } from '../lib/format';
import { useApi } from '../lib/useApi';

const COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'phone', label: 'Phone' },
  { key: 'receivable', label: 'You will get', numeric: true },
  { key: 'payable', label: 'You will give', numeric: true },
  { key: 'entries', label: 'Bills', numeric: true },
  { key: 'actions', label: 'Actions', hidden: true },
];

const matches = (party, search) => `${party.name} ${party.phone} ${party.address}`.toLowerCase().includes(search.trim().toLowerCase());

function PartyTable({ parties, onEdit, onDelete }) {
  return (
    <Table label="Parties" columns={COLUMNS}>
      {parties.map((party) => (
        <tr key={party.id} className="relative group hover:bg-wash">
          <Cell className="min-w-40 break-words">
            <Link to={`/parties/${party.id}`} className="font-medium underline-offset-4 after:absolute after:inset-0 group-hover:underline">
              {party.name}
            </Link>
          </Cell>
          <Cell className="whitespace-nowrap">{party.phone || '–'}</Cell>
          <Cell numeric className={party.receivablePaise ? 'text-in' : 'text-ink-faint'}>
            {formatMoney(party.receivablePaise)}
          </Cell>
          <Cell numeric className={party.payablePaise ? 'text-out' : 'text-ink-faint'}>
            {formatMoney(party.payablePaise)}
          </Cell>
          <Cell numeric>{party.entryCount}</Cell>
          <Cell>
            <RowActions name={party.name} onEdit={() => onEdit(party)} onDelete={() => onDelete(party)} />
          </Cell>
        </tr>
      ))}
    </Table>
  );
}

export default function Parties() {
  const request = useApi(() => window.UserAPI.parties.list());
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
      <PageHeader title="Parties" description="Your customers and suppliers. Click a name to see all bills and payments.">
        <Button onClick={() => setEditing({})}>Add party</Button>
      </PageHeader>
      <Loadable request={request}>
        {(parties) => {
          const shown = parties.filter((party) => matches(party, search));
          if (!parties.length) {
            return (
              <Card>
                <EmptyState title="No parties yet" message="Add the people and businesses you sell to or buy from.">
                  <Button onClick={() => setEditing({})}>Add party</Button>
                </EmptyState>
              </Card>
            );
          }
          return (
            <Card>
              <Field label="Search" type="search" placeholder="Name, phone or address" className="mb-5 max-w-xs" value={search} onChange={(event) => setSearch(event.target.value)} />
              {shown.length ? <PartyTable parties={shown} onEdit={setEditing} onDelete={setDeleting} /> : <EmptyState title="No parties match" />}
            </Card>
          );
        }}
      </Loadable>
      {editing && <PartyModal party={editing.id ? editing : undefined} onSaved={closeAndReload} onClose={() => setEditing(null)} />}
      {deleting && (
        <DeleteModal
          title={`Delete ${deleting.name}?`}
          message="A party can only be deleted when it has no bills. This cannot be undone."
          remove={() => window.UserAPI.parties.remove(deleting.id)}
          onDeleted={closeAndReload}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}
