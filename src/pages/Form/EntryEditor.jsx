import { useId, useState } from 'react';
import { FaWhatsapp } from 'react-icons/fa';
import { LuFileDown } from 'react-icons/lu';
import { useLocation, useNavigate } from 'react-router-dom';
import { learnSaved, savedBill, updateMessage } from '../../components/assistant/chat';
import DeleteModal from '../../components/DeleteModal';
import Money from '../../components/Money';
import { useToast } from '../../components/Toast';
import UnsavedGuard from '../../components/UnsavedGuard';
import { Button, LinkButton, PageHeader, StatusBadge } from '../../components/ui';
import { useAction } from '../../components/useAction';
import { shortcutLabel, useShortcut } from '../../components/useShortcut';
import { formatMoney } from '../../lib/format';
import EntryFields from './EntryFields';
import Payments from './Payments';
import WhatsappModal from './WhatsappModal';
import { missingDetails, stateTaxName } from '../../../models/bill.mjs';
import { fieldsOf, fieldsOfDraft, isChanged, newFields, toInput, totalsOf } from './fields';

function SaveBar({ formId, type, totals: { taxPaise, totalPaise, interstate }, stateTax, note, disabled, isNew }) {
  return (
    <div className="sticky bottom-[calc(var(--gutter)*-1)] flex flex-wrap items-center justify-between gap-3 border-t-[3px] border-double border-ink bg-paper py-4">
      <p>
        <span className="block text-xs text-ink-soft">Total</span>
        <output aria-label="Total" className={`block text-2xl font-semibold ${type === 'sale' ? 'text-in' : 'text-out'}`}>
          <Money paise={totalPaise} />
        </output>
        {taxPaise > 0 && (
          <span className="block text-xs text-ink-soft">
            Includes {formatMoney(taxPaise)} GST ({interstate ? 'IGST' : `CGST and ${stateTax}`})
          </span>
        )}
      </p>
      <div className="flex items-center gap-4">
        <span className="text-sm text-ink-soft">{note}</span>
        <Button type="submit" form={formId} disabled={disabled}>
          {isNew ? 'Save bill' : 'Save changes'}
        </Button>
      </div>
    </div>
  );
}

function BillNotice({ entry, disabled, onRefresh }) {
  const missing = missingDetails(entry);
  if (!missing.length && !entry.outdated) return null;
  return (
    <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 border-l-2 border-warn bg-warn-wash px-3 py-2 text-sm text-warn">
      <div className="min-w-0 flex-1 break-words">
        {missing.length > 0 && <p>To be a complete tax invoice, this bill still needs {new Intl.ListFormat('en-IN').format(missing)}.</p>}
        {entry.outdated && <p>The party, your business details or an HSN code has changed since this bill was made. The bill keeps its old details.</p>}
      </div>
      {entry.outdated && (
        <Button variant="secondary" disabled={disabled} onClick={() => onRefresh()}>
          Use current details
        </Button>
      )}
    </div>
  );
}

export default function EntryEditor({ partyList, productList, business: profile, entry: loaded, draft, start }) {
  const formId = useId();
  const toast = useToast();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [entry, setEntry] = useState(loaded);
  const [blank] = useState(() => ({ ...newFields(), ...start }));
  const [parties, setParties] = useState(partyList);
  const [products, setProducts] = useState(productList);
  const [fields, setFields] = useState(() => {
    if (loaded) return fieldsOf(loaded);
    return draft ? fieldsOfDraft(draft, { parties, products, business: profile }) : blank;
  });
  const sameDeal = entry && entry.type === fields.type && String(entry.partyId) === fields.partyId;
  const business = sameDeal ? entry.issued : profile;
  const records = { parties, products, business };
  const [created, setCreated] = useState(false);
  const [unsavedPayment, setUnsavedPayment] = useState(false);
  const [dialog, setDialog] = useState(null);
  const unsaved = isChanged(fields, entry ? fieldsOf(entry) : blank);
  const changed = Boolean(entry) && unsaved;
  const saved = Boolean(entry) && !changed;

  const { run: save, busy } = useAction(async () => {
    const saved = await window.UserAPI.entries.save({ ...toInput(fields), ...(entry && { id: entry.id }) });
    toast.success(`Bill ${saved.label} saved`);
    if (entry) {
      setEntry(saved);
      setFields(fieldsOf(saved));
    } else {
      // Stays locked until the saved bill opens, so another click cannot create a second entry.
      setCreated(true);
      // The card in the chat then shows this bill as saved, so it cannot be saved from there again.
      if (state?.messageId) {
        learnSaved(state.messageId, saved);
        updateMessage(state.messageId, savedBill(saved));
      }
      navigate(`/form/${saved.id}`, { replace: true, state: { isNew: true } });
    }
  }, toast.error);

  const { run: refresh, busy: refreshing } = useAction(async () => {
    const updated = await window.UserAPI.entries.save({ ...toInput(fieldsOf(entry)), id: entry.id, refreshDetails: true });
    setEntry(updated);
    setFields(fieldsOf(updated));
    toast.success(`Bill ${updated.label} now has the current details`);
  }, toast.error);

  const { run: savePdf, busy: savingPdf } = useAction(async () => {
    const { saved, path } = await window.UserAPI.bills.save(entry.id);
    if (saved) toast.success(`Saved to ${path}`);
  }, toast.error);

  const submit = (event) => {
    event.preventDefault();
    if (!created) save();
  };

  useShortcut('s', () => {
    if (!saved) document.getElementById(formId).requestSubmit();
  });

  return (
    <>
      <PageHeader
        title={entry ? `Bill ${entry.label}` : 'New bill'}
        description={entry ? <StatusBadge status={entry.status} /> : 'For goods you sold or bought'}
      >
        {entry && (
          <>
            <Button variant="secondary" disabled={changed} title={changed ? 'Save your changes first' : undefined} onClick={() => setDialog('whatsapp')}>
              <FaWhatsapp aria-hidden="true" />
              Send on WhatsApp
            </Button>
            <Button variant="secondary" disabled={changed || savingPdf} title={changed ? 'Save your changes first' : undefined} onClick={() => savePdf()}>
              <LuFileDown aria-hidden="true" />
              Save as PDF
            </Button>
            <Button variant="secondary" onClick={() => setDialog('delete')}>
              Delete
            </Button>
          </>
        )}
      </PageHeader>
      {entry && state?.isNew && (
        <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 border-l-2 border-in bg-in-wash px-3 py-2 text-sm">
          <p className="min-w-0 flex-1">The bill is saved. You can now send it on WhatsApp, save it as a PDF, or record a payment.</p>
          <LinkButton variant="secondary" to="/form">
            Make another bill
          </LinkButton>
        </div>
      )}
      {entry && <BillNotice entry={entry} disabled={changed || refreshing} onRefresh={refresh} />}
      <div className={entry ? 'flex flex-wrap items-start gap-x-10 gap-y-4 [&>:first-child]:flex-[3_1_28rem] [&>:last-child]:flex-[2_1_22rem] [&>*]:min-w-0' : undefined}>
        <div>
          <EntryFields
            formId={formId}
            fields={fields}
            setFields={setFields}
            onSubmit={submit}
            records={records}
            onPartySaved={(party) => setParties([...parties, party])}
            onProductSaved={(product) => setProducts([...products, product])}
            draft={draft}
            autoFocus={!entry}
          />
          <SaveBar
            formId={formId}
            type={fields.type}
            totals={totalsOf(fields, records)}
            stateTax={stateTaxName(business.businessState)}
            note={saved ? 'All changes saved' : `${shortcutLabel('s')} to save`}
            disabled={busy || created || saved}
            isNew={!entry}
          />
        </div>
        {entry && <Payments entry={entry} onChange={setEntry} onUnsaved={setUnsavedPayment} />}
      </div>
      <UnsavedGuard when={unsaved || unsavedPayment} />
      {dialog === 'whatsapp' && <WhatsappModal entry={entry} onClose={() => setDialog(null)} />}
      {dialog === 'delete' && (
        <DeleteModal
          title={`Delete bill ${entry.label}?`}
          message={`The bill and all payments recorded on it will be deleted. This cannot be undone.${entry.type === 'sale' && entry.billNo ? ' Its bill number will not be used again.' : ''}`}
          remove={() => window.UserAPI.entries.remove(entry.id)}
          onDeleted={() => navigate('/history', { replace: true })}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
