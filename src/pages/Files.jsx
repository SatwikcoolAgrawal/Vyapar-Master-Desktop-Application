import { useState } from 'react';
import PasswordField from '../components/PasswordField';
import RestoreBackup from '../components/RestoreBackup';
import { useToast } from '../components/Toast';
import { Button, Card, Cell, Field, FormError, PageHeader, Table } from '../components/ui';
import { useAction } from '../components/useAction';

function useSave(method, message) {
  const toast = useToast();
  return useAction(async (input) => {
    const { saved, path } = await window.UserAPI.files[method](input);
    if (saved) toast.success(`${message} saved to ${path}`);
  }, toast.error);
}

function ProtectedBackup() {
  const toast = useToast();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const backup = useAction(async () => {
    const { saved, path } = await window.UserAPI.files.backup({ password, repeat });
    if (!saved) return;
    setPassword('');
    setRepeat('');
    toast.success(`Backup saved and checked: ${path}`);
  });

  return (
    <Card title="Protected backup">
      <p className="mb-3 text-sm text-ink-soft">
        The best way to keep your data safe, or to move it to another computer. One file with your whole ledger that only your password opens. Keep it on a pen drive or another computer, and make a new one every week. Saved API keys and server addresses are left out.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          backup.run();
        }}
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] items-start gap-4">
          <PasswordField label="Password" minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} hint="At least 10 characters" />
          <PasswordField label="Password again" minLength={10} value={repeat} onChange={(event) => setRepeat(event.target.value)} />
        </div>
        <p className="my-3 border-l-2 border-warn bg-warn-wash px-3 py-2 text-sm text-warn">
          Write the password down and keep it safe. If you forget it, nobody can recover it or open the backup.
        </p>
        <FormError error={backup.error} />
        <Button type="submit" className="mt-3" disabled={backup.busy}>
          {backup.busy ? 'Saving and checking…' : 'Save protected backup'}
        </Button>
      </form>
    </Card>
  );
}

const COLUMNS = [
  { key: 'sheet', label: 'Sheet' },
  { key: 'row', label: 'Row', numeric: true },
  { key: 'column', label: 'Column' },
  { key: 'text', label: 'What' },
];

function Rows({ title, count, rows, open }) {
  if (!count) return null;
  return (
    <details open={open} className="border-t border-rule pt-2">
      <summary className="cursor-pointer text-sm font-medium">
        {title} ({count})
      </summary>
      <div className="mt-2 max-h-80 overflow-y-auto">
        <Table label={title} columns={rows.some((row) => row.column) ? COLUMNS : COLUMNS.filter(({ key }) => key !== 'column')}>
          {rows.map((row, index) => (
            <tr key={index}>
              <Cell>{row.sheet}</Cell>
              <Cell numeric>{row.row}</Cell>
              {rows.some((other) => other.column) && <Cell>{row.column}</Cell>}
              <Cell className="break-words">{row.message ?? (row.why ? `${row.what}: ${row.why}` : row.what)}</Cell>
            </tr>
          ))}
        </Table>
      </div>
      {count > rows.length && <p className="mt-1 text-xs text-ink-faint">and {count - rows.length} more</p>}
    </details>
  );
}

function ExcelCard() {
  const toast = useToast();
  const [checked, setChecked] = useState(null);
  const exportAll = useSave('exportExcel', 'Excel file');
  const template = useSave('saveTemplate', 'Template');
  const choose = useAction(async () => {
    setChecked(null);
    const result = await window.UserAPI.files.chooseImport();
    if (result.chosen) setChecked(result);
  });
  const save = useAction(async () => {
    const { count } = await window.UserAPI.files.importExcel();
    setChecked(null);
    toast.success(`Added ${count} ${count === 1 ? 'record' : 'records'} from the Excel file`);
  });
  const ready = checked && !checked.problemCount && checked.addedCount > 0;

  return (
    <Card title="Excel">
      <p className="mb-3 text-sm text-ink-soft">All your customers, suppliers, products, bills and payments in one Excel file. This file has no password.</p>
      <Button variant="secondary" disabled={exportAll.busy} onClick={() => exportAll.run()}>
        {exportAll.busy ? 'Saving…' : 'Export to Excel'}
      </Button>
      <h3 className="mb-1 mt-5 font-semibold">Add records from Excel</h3>
      <p className="mb-3 text-sm text-ink-soft">
        To bring in old records, save the empty template, fill it, and choose it here. You see what will be added before anything is saved, and records already in the ledger are skipped.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={template.busy} onClick={() => template.run()}>
          Save empty template
        </Button>
        <Button variant="secondary" disabled={choose.busy || save.busy} onClick={choose.run}>
          {choose.busy ? 'Checking…' : 'Import from Excel'}
        </Button>
      </div>
      <div className="mt-3 space-y-3" aria-live="polite">
        <FormError error={choose.error ?? save.error} />
        {checked && (
          <>
            <p className="break-words text-sm font-medium">
              {checked.name}: {checked.addedCount} to add, {checked.skippedCount} skipped, {checked.problemCount} {checked.problemCount === 1 ? 'problem' : 'problems'}.
            </p>
            {checked.problemCount > 0 && <p className="text-sm text-warn">Nothing is saved while there is a problem. Correct these in the file and choose it again.</p>}
            <Rows title="Problems" count={checked.problemCount} rows={checked.problems} open />
            <Rows title="Will be added" count={checked.addedCount} rows={checked.added} open={ready} />
            <Rows title="Skipped" count={checked.skippedCount} rows={checked.skipped} />
            <div className="flex flex-wrap gap-2">
              {ready && (
                <Button disabled={save.busy} onClick={save.run}>
                  {save.busy ? 'Saving…' : 'Add to ledger'}
                </Button>
              )}
              <Button variant="ghost" disabled={save.busy} onClick={() => setChecked(null)}>
                Close
              </Button>
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

// The Indian financial year starts in April.
function thisFinancialYear() {
  const now = new Date();
  const year = now.getFullYear() - (now.getMonth() < 3 ? 1 : 0);
  return { from: `${year}-04-01`, to: `${year + 1}-03-31` };
}

function TallyCard() {
  const [period, setPeriod] = useState(thisFinancialYear);
  const save = useSave('exportTally', 'Tally file');
  const change = (key) => (event) => setPeriod({ ...period, [key]: event.target.value });

  return (
    <Card title="Tally">
      <p className="mb-3 text-sm text-ink-soft">One file for your accountant with ledgers and Sales, Purchase, Receipt and Payment vouchers. Stock items, and what was still owed before the first date, are not included. This file has no password.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.run(period);
        }}
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-4">
          <Field label="From" type="date" required value={period.from} onChange={change('from')} />
          <Field label="To" type="date" required min={period.from} value={period.to} onChange={change('to')} />
        </div>
        <Button type="submit" variant="secondary" className="mt-3" disabled={save.busy}>
          {save.busy ? 'Saving…' : 'Save Tally file'}
        </Button>
      </form>
      <details className="mt-4 border-t border-rule pt-3 text-sm text-ink-soft">
        <summary className="cursor-pointer font-medium text-ink">How to bring it into TallyPrime</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Ask your accountant to back up the Tally company first, and to try the file on a copy.</li>
          <li>Press Alt+O (Import), choose Masters and pick this file.</li>
          <li>Press Alt+O again, choose Transactions and pick the same file.</li>
          <li>Import a period only once. Before you import it again, set “Overwrite voucher when a voucher with same GUID exists” to Yes, or vouchers may be doubled.</li>
          <li>Check the totals, and set the GST type of the tax ledgers if Tally asks for it.</li>
        </ol>
      </details>
    </Card>
  );
}

function DatabaseCard() {
  const save = useSave('databaseCopy', 'Database file');
  return (
    <Card title="Database file for other programs">
      <p className="mb-3 text-sm text-ink-soft">
        Your whole ledger as a plain SQLite file, without API keys and without what the assistant has learnt. <strong className="text-warn">It is not protected:</strong> anyone who gets it can read your customers, bills and bank details.
      </p>
      <Button variant="secondary" disabled={save.busy} onClick={() => save.run()}>
        {save.busy ? 'Saving…' : 'Save database file'}
      </Button>
    </Card>
  );
}

export default function Files() {
  return (
    <>
      <PageHeader title="Backup and files" description="Keep your data safe, and use it in other apps. These files go only where you save them." />
      <ProtectedBackup />
      <div className="halves">
        <div className="space-y-4">
          <Card title="Restore a backup">
            <p className="mb-3 text-sm text-ink-soft">
              Replaces this ledger with a backup, for example on a new computer. The ledger you have now is copied first, and you are asked before anything changes.
            </p>
            <RestoreBackup />
          </Card>
          <TallyCard />
        </div>
        <div className="space-y-4">
          <ExcelCard />
          <DatabaseCard />
        </div>
      </div>
    </>
  );
}
