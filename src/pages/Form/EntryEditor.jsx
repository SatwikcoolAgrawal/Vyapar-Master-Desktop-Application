import { useId, useState } from 'react';
import { FaWhatsapp } from 'react-icons/fa';
import { useNavigate } from 'react-router-dom';
import DeleteModal from '../../components/DeleteModal';
import { useToast } from '../../components/Toast';
import { Button, Card, LinkButton, PageHeader, StatusBadge } from '../../components/ui';
import { useAction } from '../../components/useAction';
import { formatMoney } from '../../lib/format';
import EntryFields from './EntryFields';
import Payments from './Payments';
import WhatsappModal from './WhatsappModal';
import { fieldsOf, isChanged, newFields, toInput, totalOf } from './fields';

function SaveBar({ formId, fields, changed, disabled, isNew }) {
  return (
    <Card className="sticky -bottom-6 mt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>
          <span className="text-sm text-slate-600">Total </span>
          <output className="text-xl font-semibold tabular-nums">{formatMoney(totalOf(fields))}</output>
        </p>
        <div className="flex items-center gap-3">
          {changed && <span className="text-sm text-slate-600">Unsaved changes</span>}
          <Button type="submit" form={formId} disabled={disabled}>
            {isNew ? 'Save entry' : 'Save changes'}
          </Button>
        </div>
      </div>
    </Card>
  );
}

export default function EntryEditor({ partyList, productList, entry: loaded, draft }) {
  const formId = useId();
  const toast = useToast();
  const navigate = useNavigate();
  const [entry, setEntry] = useState(loaded);
  const [fields, setFields] = useState(() => (loaded || draft ? fieldsOf(loaded ?? draft) : newFields()));
  const [created, setCreated] = useState(false);
  const [dialog, setDialog] = useState(null);
  const changed = Boolean(entry) && isChanged(fields, entry);

  const { run: save, busy } = useAction(async () => {
    const saved = await window.UserAPI.entries.save({ ...toInput(fields), ...(entry && { id: entry.id }) });
    toast.success(`Bill #${saved.id} saved`);
    if (entry) {
      setEntry(saved);
      setFields(fieldsOf(saved));
    } else {
      // Stays locked until the saved bill opens, so another click cannot create a second entry.
      setCreated(true);
      navigate(`/form/${saved.id}`, { replace: true });
    }
  }, toast.error);

  const submit = (event) => {
    event.preventDefault();
    if (!created) save();
  };

  return (
    <>
      <PageHeader
        title={entry ? `Bill #${entry.id}` : 'New entry'}
        description={entry ? <StatusBadge status={entry.status} /> : 'Record a sale or a purchase'}
      >
        {entry && (
          <>
            <Button variant="secondary" disabled={changed} title={changed ? 'Save your changes first' : undefined} onClick={() => setDialog('whatsapp')}>
              <FaWhatsapp aria-hidden="true" />
              WhatsApp
            </Button>
            <Button variant="secondary" onClick={() => setDialog('delete')}>
              Delete
            </Button>
            <LinkButton to="/form" variant="secondary">
              New entry
            </LinkButton>
          </>
        )}
      </PageHeader>
      <div className={entry ? 'grid items-start gap-4 [&>*]:min-w-0 xl:grid-cols-[3fr_2fr]' : 'max-w-4xl'}>
        <div>
          <EntryFields
            formId={formId}
            fields={fields}
            onChange={(change) => setFields((current) => ({ ...current, ...change }))}
            onSubmit={submit}
            partyList={partyList}
            productList={productList}
            draft={draft}
          />
          <SaveBar formId={formId} fields={fields} changed={changed} disabled={busy || created} isNew={!entry} />
        </div>
        {entry && <Payments entry={entry} onChange={setEntry} />}
      </div>
      {dialog === 'whatsapp' && <WhatsappModal entry={entry} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && (
        <DeleteModal
          title={`Delete bill #${entry.id}?`}
          message="The entry and all payments recorded on it will be deleted. This cannot be undone."
          remove={() => window.UserAPI.entries.remove(entry.id)}
          onDeleted={() => navigate('/history')}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
