// @vitest-environment jsdom
import { configure, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { fillPeriods } from '../src/components/SalesPurchasesChart';
import { addReply, useChat } from '../src/components/assistant/chat';
import { ToastProvider } from '../src/components/Toast';
import { DEFAULT_DESIGN } from '../models/design.mjs';
import { TOPICS } from '../models/help.mjs';
import { periodsOf } from '../src/pages/Accounts';
import { routes } from '../src/routes';

// A busy computer can need more than the usual second.
configure({ asyncUtilTimeout: 4000 });
vi.mock('react-apexcharts', () => ({ default: () => null }));
// jsdom cannot draw pictures.
vi.mock('../src/lib/logo', () => ({ toLogo: async (picture) => picture }));

const party = { id: 3, name: 'Ram Traders', phone: '9876543210', address: '', receivablePaise: 0, payablePaise: 0, entryCount: 1 };
const product = { id: 4, name: 'Feruza', unit: 'kg', unitPricePaise: 1250, hsn: '', gstRateBp: 500 };
const entry = {
  id: 5,
  type: 'sale',
  partyId: 3,
  partyName: 'Ram Traders',
  partyPhone: '9876543210',
  billNo: '',
  label: '#5',
  supplyState: '',
  issued: { partyGstin: '', businessGstin: '', businessState: '', gstScheme: 'regular' },
  outdated: false,
  productName: 'Feruza',
  items: [{ productId: 4, productName: 'Feruza', unit: 'kg', hsn: '', quantity: 2, unitPricePaise: 1250, gstRateBp: 0, amountPaise: 2500, taxablePaise: 2500, taxPaise: 0 }],
  interstate: false,
  taxPaise: 0,
  loadingChargePaise: 0,
  totalPaise: 2500,
  paidPaise: 1000,
  balancePaise: 1500,
  status: 'partial',
  orderDate: '2026-01-10',
  dueDate: null,
  dispatchDate: null,
  deliveryLocation: '',
  contactName: '',
  contactPhone: '',
  notes: '',
  payments: [{ id: 9, entryId: 5, amountPaise: 1000, paidOn: '2026-01-11', method: 'upi', note: '' }],
};

const accountsView = (values) => ({
  basis: 'Made only from the bills and payments in VanikKosh.',
  summary: { salePaise: 11800, saleCount: 1, purchasePaise: 0, purchaseCount: 0, receivedPaise: 0, paidPaise: 0, receivablePaise: 11800, payablePaise: 0 },
  parts: [{ name: 'Sales register', columns: [{ title: 'Date', type: 'date' }, { title: 'Customer' }, { title: 'Total', type: 'money' }], rows: [['2026-04-02', 'Ram <b>', 11800], { cells: ['', 'Total', 11800], bold: true }], count: 60 }],
  gstReturn: null,
  ...values,
});

const emptyApi = () => ({
  parties: { list: vi.fn(async () => []), statement: vi.fn(async () => ({ party, lines: [] })), save: vi.fn(), remove: vi.fn() },
  products: { list: vi.fn(async () => []), save: vi.fn(), remove: vi.fn() },
  entries: {
    list: vi.fn(async () => ({ rows: [], count: 0, salePaise: 0, purchasePaise: 0, receivablePaise: 0, payablePaise: 0 })),
    get: vi.fn(async () => entry),
    save: vi.fn(async () => entry),
    remove: vi.fn(async () => true),
  },
  payments: { add: vi.fn(async () => entry), settle: vi.fn(async () => [{ entryId: 5, label: '#5', amountPaise: 50000 }]), remove: vi.fn(async () => entry) },
  reports: {
    dashboard: vi.fn(async () => ({
      month: { from: '2026-01-01', to: '2026-01-10', salePaise: 0, purchasePaise: 0, count: 0 },
      receivablePaise: 0,
      payablePaise: 0,
      overdueCount: 0,
      series: [],
      recentSales: [],
      recentPurchases: [],
      pending: [],
    })),
    analytics: vi.fn(async () => ({ totals: { salePaise: 0, purchasePaise: 0, count: 0 }, monthly: [], topProducts: [], topParties: [], gst: [] })),
  },
  design: {
    get: vi.fn(async () => ({ design: DEFAULT_DESIGN, logo: '' })),
    save: vi.fn(async (look) => look),
    preview: vi.fn(async () => '<p>Sample</p>'),
    chooseLogo: vi.fn(async () => ({ picture: 'data:image/png;base64,AAAA' })),
    saveSample: vi.fn(async () => ({ saved: false })),
    suggest: vi.fn(),
  },
  bills: { save: vi.fn(async () => ({ saved: false })) },
  files: {
    exportCsv: vi.fn(async () => ({ saved: false })),
    ...Object.fromEntries(['backup', 'databaseCopy', 'exportExcel', 'saveTemplate', 'exportTally'].map((name) => [name, vi.fn(async () => ({ saved: false }))])),
    chooseBackup: vi.fn(async () => ({ chosen: true, name: 'a.vmbackup', needsPassword: true })),
    chooseImport: vi.fn(async () => ({ chosen: false })),
    restore: vi.fn(),
  },
  accounts: {
    view: vi.fn(async ({ to }) => accountsView({ period: { to } })),
    savePdf: vi.fn(async () => ({ saved: true, path: '/tmp/a.pdf' })),
    saveExcel: vi.fn(async () => ({ saved: false })),
    saveReturn: vi.fn(async () => ({ saved: false })),
    answer: vi.fn(async () => true),
  },
  settings: {
    get: vi.fn(async () => ({
      businessName: '',
      businessPhone: '',
      businessAddress: '',
      businessGstin: '',
      businessState: '',
      gstScheme: 'regular',
      upiId: '',
      bankName: '',
      bankAccount: '',
      bankIfsc: '',
      setup: '',
      countryCode: '91',
      whatsappUrl: '',
      whatsappSession: 'default',
      aiUrl: '',
      aiModel: '',
      hasWhatsappApiKey: false,
      hasAiApiKey: false,
    })),
    save: vi.fn(async () => ({})),
  },
  model: { status: vi.fn(async () => ({ state: 'missing', totalBytes: 2e9, receivedBytes: 0 })) },
  whatsapp: { status: vi.fn(async () => ({ configured: true, status: 'WORKING', message: '' })), preview: vi.fn(async () => preview), send: vi.fn(async () => ({})), isLinked: vi.fn(async () => false) },
  assistant: { ask: vi.fn() },
  updates: { status: vi.fn(async () => ({ state: 'none' })), install: vi.fn(async () => {}), openPage: vi.fn(async () => {}) },
  app: { info: vi.fn(async () => ({ name: 'vanikkosh', version: '1.0.1' })), report: vi.fn(async () => {}) },
});

const preview = {
  to: '919876543210',
  text: 'Bill No. 5',
  fileName: 'Bill-5.pdf',
  poll: { name: 'Bill No. 5: did you receive it?', options: ['Received, thank you', 'Query about this bill', 'Please call me'] },
};

const open = (path) =>
  render(
    <ToastProvider>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </ToastProvider>,
  );

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  window.UserAPI = emptyApi();
  // jsdom has no layout, so nothing in it changes size.
  window.ResizeObserver ??= class {
    constructor(changed) {
      this.observe = changed;
    }
    disconnect() {}
  };
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function showModal() {
    this.open = true;
  };
});

afterEach(cleanup);

test('a double click saves one entry, with rupees converted to paise', async () => {
  window.UserAPI.parties.list.mockResolvedValue([party]);
  window.UserAPI.products.list.mockResolvedValue([product]);
  open('/form');

  await screen.findByLabelText(/^Customer/);
  type(/^Customer/, '3');
  fireEvent.change(screen.getByLabelText(/^Product/, { selector: 'select' }), { target: { value: '4' } });
  expect(screen.getByLabelText(/^Rate/).value).toBe('12.5');
  type(/^Quantity \(kg\)/, '2.5');
  type(/^Rate/, '19.99');
  type(/^Loading charge/, '10.1');
  type(/^Bill date/, '2026-01-10');
  expect(screen.getByRole('status', { name: 'Total' }).textContent).toBe('₹60.08');

  const save = screen.getByRole('button', { name: 'Save bill' });
  fireEvent.click(save);
  fireEvent.click(save);

  await screen.findByRole('heading', { name: 'Bill #5' });
  expect(window.UserAPI.entries.save).toHaveBeenCalledTimes(1);
  expect(window.UserAPI.entries.save).toHaveBeenCalledWith({
    type: 'sale',
    partyId: 3,
    billNo: '',
    supplyState: '',
    items: [{ productId: 4, quantity: 2.5, unitPricePaise: 1999, gstRateBp: 0 }],
    loadingChargePaise: 1010,
    orderDate: '2026-01-10',
    dueDate: null,
    dispatchDate: null,
    deliveryLocation: '',
    contactName: '',
    contactPhone: '',
    notes: '',
  });
});

test('adding a party inline selects it and keeps what was typed', async () => {
  window.UserAPI.parties.save.mockResolvedValue({ id: 8, name: 'Sita Stores', phone: '', address: '' });
  open('/form');
  await screen.findByLabelText(/^Customer/);
  type('Notes', 'Fragile');
  fireEvent.click(screen.getByRole('button', { name: 'Add new customer' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText(/^Name/), { target: { value: 'Sita Stores' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));

  await waitFor(() => expect(screen.getByLabelText(/^Customer/).value).toBe('8'));
  expect(window.UserAPI.parties.save).toHaveBeenCalledWith({ name: 'Sita Stores', phone: '', address: '', gstin: '', state: '' });
  expect(screen.getByLabelText('Notes').value).toBe('Fragile');
});

test('opening a new entry from a saved bill clears the form', async () => {
  window.UserAPI.parties.list.mockResolvedValue([party]);
  window.UserAPI.products.list.mockResolvedValue([product]);
  open('/form/5');
  await screen.findByRole('heading', { name: 'Bill #5' });
  expect(screen.getByLabelText(/^Quantity/).value).toBe('2');
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'New bill' }));
  await screen.findByRole('heading', { name: 'New bill' });
  expect(screen.getByLabelText(/^Quantity/).value).toBe('');
});

test('an assistant draft fills a new entry, keeps its rate and is not saved', async () => {
  window.UserAPI.parties.save.mockResolvedValue({ id: 8, name: 'Sita Stores', phone: '', address: '' });
  window.UserAPI.products.list.mockResolvedValue([product]);
  const draft = {
    type: 'purchase',
    partyName: 'Sita Stores',
    items: [{ productId: 4, productName: 'Feruza', unit: 'kg', quantity: 3, unitPricePaise: 9900 }, { productName: 'Cement', quantity: 1, unitPricePaise: 40000 }],
    loadingChargePaise: 0,
    orderDate: '2026-01-10',
    dueDate: null,
    dispatchDate: null,
    deliveryLocation: '',
    contactName: '',
    contactPhone: '',
    notes: 'Urgent',
  };
  open({ pathname: '/form', state: { draft } });

  expect((await screen.findAllByLabelText(/^Rate/)).map((field) => field.value)).toEqual(['99', '400']);
  expect(screen.getAllByLabelText(/^Product/, { selector: 'select' }).map((field) => field.value)).toEqual(['4', '']);
  expect(screen.getByLabelText(/^Supplier(?!’)/).value).toBe('');
  expect(screen.getByRole('radio', { name: /^Purchase/ }).checked).toBe(true);
  expect(screen.getAllByRole('button', { name: 'Add this product' })).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Add this party' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText(/^Name/).value).toBe('Sita Stores');
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByLabelText(/^Supplier(?!’)/).value).toBe('8'));
  expect(screen.queryByRole('button', { name: 'Add this party' })).toBeNull();
  expect(screen.getAllByLabelText(/^Rate/)[0].value).toBe('99');
  expect(window.UserAPI.entries.save).not.toHaveBeenCalled();

  fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'New bill' }));
  await waitFor(() => expect(screen.getByLabelText('Notes').value).toBe(''));
});

test('the dashboard spread lists the largest balances on each side and opens a statement', async () => {
  const other = { ...party, id: 6, name: 'Gupta & Sons', receivablePaise: 900000, payablePaise: 50000 };
  window.UserAPI.parties.list.mockResolvedValue([{ ...party, receivablePaise: 250000 }, other]);
  open('/dashboard');
  const get = within(await screen.findByRole('region', { name: 'You will get' }));
  const give = within(screen.getByRole('region', { name: 'You will give' }));
  expect(get.getAllByRole('link').map((link) => link.textContent)).toEqual(['Gupta & Sons', 'Ram Traders']);
  expect(give.getAllByRole('link').map((link) => link.textContent)).toEqual(['Gupta & Sons']);
  fireEvent.click(get.getByRole('link', { name: 'Ram Traders' }));
  await waitFor(() => expect(window.UserAPI.parties.statement).toHaveBeenCalledWith(3));
});

test('Ctrl+S saves the entry and Ctrl+N opens a new one', async () => {
  window.UserAPI.parties.list.mockResolvedValue([party]);
  window.UserAPI.products.list.mockResolvedValue([product]);
  open('/form/5');
  await screen.findByRole('heading', { name: 'Bill #5' });
  type(/^Quantity/, '7');
  fireEvent.keyDown(window, { key: 's', ctrlKey: true });
  await waitFor(() => expect(window.UserAPI.entries.save).toHaveBeenCalledWith(expect.objectContaining({ id: 5, items: [expect.objectContaining({ quantity: 7 })] })));
  await screen.findByText('Bill #5 saved');
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
  await screen.findByRole('heading', { name: 'New bill' });
});

test('leaving a changed bill asks first, and staying keeps what was typed', async () => {
  open('/form/5');
  await screen.findByRole('heading', { name: 'Bill #5' });
  type(/^Notes/, 'call before delivery');
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(screen.getByLabelText(/^Notes/).value).toBe('call before delivery');

  fireEvent.click(screen.getByRole('link', { name: /^Home/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
  await waitFor(() => expect(window.UserAPI.reports.dashboard).toHaveBeenCalled());
});

test('a typed payment that is not added counts as unsaved, also for closing the window', async () => {
  const closing = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  open('/form/5');
  await screen.findByRole('heading', { name: 'Bill #5' });
  expect(closing()).toBe(false);
  type(/^Amount/, '5');
  expect(closing()).toBe(true);
  fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
  fireEvent.click(await screen.findByRole('button', { name: 'Leave' }));
  await screen.findByRole('heading', { name: 'New bill' });
  expect(closing()).toBe(false);
});

test('saving a bill keeps the payment amount being typed', async () => {
  window.UserAPI.parties.list.mockResolvedValue([party]);
  window.UserAPI.products.list.mockResolvedValue([product]);
  window.UserAPI.entries.save.mockResolvedValue({ ...entry, items: [{ ...entry.items[0], unitPricePaise: 2000 }], totalPaise: 4000, balancePaise: 3000 });
  open('/form/5');
  await screen.findByRole('heading', { name: 'Bill #5' });
  type(/^Rate/, '20');
  type(/^Amount/, '5');
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Bill #5 saved');
  expect(screen.getByLabelText(/^Amount/).value).toBe('5');
});

test('a payment defaults to the balance and is sent in paise', async () => {
  open('/form/5');
  expect((await screen.findByLabelText(/^Amount/)).value).toBe('15');
  type(/^Amount/, '4.35');
  fireEvent.click(screen.getByRole('button', { name: 'Add payment' }));
  await waitFor(() =>
    expect(window.UserAPI.payments.add).toHaveBeenCalledWith(expect.objectContaining({ entryId: 5, amountPaise: 435, method: 'cash', note: '' })),
  );
});

test('the last wording is only put in after a click, and says where it is from', async () => {
  window.UserAPI.whatsapp.preview = vi.fn(async () => ({ ...preview, yours: 'Namaste, Bill No. 5' }));
  open('/form/5');
  fireEvent.click(await screen.findByRole('button', { name: 'Send on WhatsApp' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Use my last wording' }));
  expect(screen.getByLabelText('Message').value).toBe('Namaste, Bill No. 5');
  expect(screen.getByText(/wrote to another customer/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Use the standard text' }));
  expect(screen.getByLabelText('Message').value).toBe('Bill No. 5');
});

test('a WhatsApp message is sent only after Send, with the edited text', async () => {
  open('/form/5');
  fireEvent.click(await screen.findByRole('button', { name: 'Send on WhatsApp' }));
  const message = await screen.findByLabelText('Message');
  await waitFor(() => expect(message.value).toBe('Bill No. 5'));
  type('Message', 'Namaste');
  expect(window.UserAPI.whatsapp.send).not.toHaveBeenCalled();
  const send = screen.getByRole('button', { name: 'Send' });
  fireEvent.click(send);
  fireEvent.click(send);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(window.UserAPI.whatsapp.send).toHaveBeenCalledTimes(1);
  expect(window.UserAPI.whatsapp.send).toHaveBeenCalledWith({ entryId: 5, kind: 'bill', text: 'Namaste', attachBill: true, askReply: true });
});

test('history filters and paging reach entries.list', async () => {
  const { list } = window.UserAPI.entries;
  list.mockResolvedValue({ rows: [entry], count: 60, salePaise: 700000, purchasePaise: 500000, receivablePaise: 300000, payablePaise: 200000 });
  open('/history');
  fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
  for (const amount of ['₹7,000.00', '₹5,000.00', '₹3,000.00', '₹2,000.00']) expect(screen.getByText(amount)).toBeTruthy();
  await waitFor(() => expect(list).toHaveBeenLastCalledWith({ limit: 25, offset: 25 }));

  type('Search', 'ram');
  type('Type', 'sale');
  type('Status', 'overdue');
  type('From', '2026-01-01');
  type('To', '2026-01-31');
  const filter = { search: 'ram', type: 'sale', status: 'overdue', from: '2026-01-01', to: '2026-01-31' };
  await waitFor(() => expect(list).toHaveBeenLastCalledWith({ ...filter, limit: 25, offset: 0 }));

  fireEvent.click(screen.getByRole('button', { name: 'Save for Excel' }));
  await waitFor(() => expect(window.UserAPI.files.exportCsv).toHaveBeenCalledWith(filter));
});

test('the business profile saves only its own keys', async () => {
  open('/user');
  await screen.findByLabelText('Business name');
  type('Business name', 'Agrawal Traders');
  fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
  await waitFor(() =>
    expect(window.UserAPI.settings.save).toHaveBeenCalledWith({
      businessName: 'Agrawal Traders',
      businessPhone: '',
      businessAddress: '',
      countryCode: '91',
      businessGstin: '',
      businessState: '',
      gstScheme: 'regular',
      upiId: '',
      bankName: '',
      bankAccount: '',
      bankIfsc: '',
    }),
  );
});

test('missing days appear as zero in the chart', () => {
  const sale = { period: '2026-02-28', salePaise: 100, purchasePaise: 0 };
  expect(fillPeriods([sale], { from: '2026-02-27', to: '2026-03-01' }, 10)).toEqual([
    { period: '2026-02-27', salePaise: 0, purchasePaise: 0 },
    sale,
    { period: '2026-03-01', salePaise: 0, purchasePaise: 0 },
  ]);
});

test.each([
  ['/dashboard', 'Home'],
  ['/form', 'New bill'],
  ['/form/5', 'Bill #5'],
  ['/history', 'Bills'],
  ['/parties', 'Parties'],
  ['/parties/3', 'Ram Traders'],
  ['/products', 'Products'],
  ['/analytics', 'Reports'],
  ['/user', 'Business details'],
  ['/help', 'Help'],
])('%s renders with empty data', async (path, heading) => {
  open(path);
  expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy();
  await waitFor(() => expect(screen.queryByText('Loading…')).toBeNull());
  expect(screen.queryByText('This could not be loaded')).toBeNull();
});

test.each(['/assistant', '/settings'])('%s renders without throwing', async (path) => {
  open(path);
  await waitFor(() => expect(screen.getByRole('main').textContent).not.toMatch(/^(Loading…)?$/));
});

test('a dialog cannot be dismissed while its message is being sent', async () => {
  let finish;
  window.UserAPI.whatsapp.send.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
  open('/form/5');
  fireEvent.click(await screen.findByRole('button', { name: 'Send on WhatsApp' }));
  await waitFor(() => expect(screen.getByLabelText('Message').value).toBe('Bill No. 5'));
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  const dialog = screen.getByRole('dialog');
  expect(dialog.getAttribute('closedby')).toBe('none');
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).not.toBeNull();
  finish({});
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('a bill with several products fills in GST from the seller, and a rate picked by hand stays', async () => {
  const cement = { ...product, id: 7, name: 'Cement', unit: 'bag', unitPricePaise: 40000, gstRateBp: 1800 };
  const outside = { ...party, id: 8, name: 'Surat Traders', gstin: '', state: '24' };
  window.UserAPI.parties.list.mockResolvedValue([party, outside]);
  window.UserAPI.products.list.mockResolvedValue([product, cement]);
  const settings = await window.UserAPI.settings.get();
  window.UserAPI.settings.get.mockResolvedValue({ ...settings, businessGstin: '08ABCDE1234F1Z7', businessState: '08' });
  open('/form');
  await screen.findByLabelText(/^Customer/);
  const change = (field, value) => fireEvent.change(field, { target: { value } });
  const all = (label) => screen.getAllByLabelText(label, { selector: 'select, input' });
  const total = () => screen.getByRole('status', { name: 'Total' });

  type(/^Customer/, '3');
  change(all(/^Product/)[0], '7');
  change(all(/^Quantity/)[0], '2');
  fireEvent.click(screen.getByRole('button', { name: 'Add another product' }));
  change(all(/^Product/)[1], '4');
  change(all(/^Quantity/)[1], '1');
  expect(all('GST').map((field) => field.value)).toEqual(['1800', '500']);
  expect(total().textContent).toBe('₹957.12');
  expect(total().parentElement.textContent).toContain('₹144.62 GST (CGST and SGST)');
  type(/^Customer/, '8');
  expect(total().parentElement.textContent).toContain('GST (IGST)');

  type(/^Place of supply/, '08');
  expect(total().parentElement.textContent).toContain('GST (CGST and SGST)');
  type(/^Bill number/, 'X-1');

  change(all('GST')[1], '0');
  fireEvent.click(screen.getByRole('radio', { name: /^Purchase/ }));
  expect(screen.getByLabelText(/bill number/).value).toBe('');
  expect(all('GST').map((field) => field.value)).toEqual(['0', '0']);
  fireEvent.click(screen.getByRole('radio', { name: /^Sale/ }));
  expect(all('GST').map((field) => field.value)).toEqual(['1800', '0']);
  change(all('GST')[1], '1200');
  fireEvent.click(screen.getByRole('radio', { name: /^Purchase/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove Cement' }));
  expect(document.activeElement.textContent).toBe('Add another product');
  expect(all(/^Product/).map((field) => field.value)).toEqual(['4']);
  fireEvent.click(screen.getByRole('button', { name: 'Save bill' }));
  await waitFor(() =>
    expect(window.UserAPI.entries.save).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'purchase', partyId: 8, items: [{ productId: 4, quantity: 1, unitPricePaise: 1250, gstRateBp: 1200 }] }),
    ),
  );
});

test('without a GSTIN a sale shows no GST, and a purchase does', async () => {
  window.UserAPI.products.list.mockResolvedValue([product]);
  open('/form');
  await screen.findByLabelText(/^Customer/);
  expect(screen.queryByLabelText('GST')).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: /^Purchase/ }));
  expect(screen.getByLabelText('GST').value).toBe('0');
});

test('a bill keeps its old details until the user asks for the current ones', async () => {
  const issued = { partyGstin: '27AAPFU0939F1ZV', businessGstin: '08ABCDE1234F1Z7', businessState: '08', gstScheme: 'regular' };
  const old = { ...entry, issued, supplyState: '27', taxPaise: 126, outdated: true, items: [{ ...entry.items[0], gstRateBp: 500 }] };
  window.UserAPI.parties.list.mockResolvedValue([{ ...party, state: '08' }]);
  window.UserAPI.products.list.mockResolvedValue([product]);
  window.UserAPI.entries.get.mockResolvedValue(old);
  window.UserAPI.entries.save.mockResolvedValue({ ...old, outdated: false });
  open('/form/5');
  expect(await screen.findByText(/still needs your business address, the party’s address and the HSN code of Feruza/)).toBeTruthy();
  expect(screen.getByRole('status', { name: 'Total' }).parentElement.textContent).toContain('GST (IGST)');
  expect(screen.getByText('All changes saved')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Use current details' }));
  await waitFor(() => expect(window.UserAPI.entries.save).toHaveBeenCalledWith(expect.objectContaining({ id: 5, refreshDetails: true })));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Use current details' })).toBeNull());
});

test('the first start sets up the business step by step, then opens the ledger', async () => {
  let saved = await window.UserAPI.settings.get();
  const { save } = window.UserAPI.settings;
  save.mockImplementation(async (input) => (saved = { ...saved, ...input }));
  open('/');
  await screen.findByRole('heading', { name: 'Set up your business' });
  type(/^Business name/, 'Agrawal Traders');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

  await screen.findByRole('heading', { name: 'Are you registered for GST?' });
  expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ businessName: 'Agrawal Traders', setup: 'started' }));
  expect(screen.queryByLabelText(/^GSTIN/)).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: /^Composition/ }));
  type(/^GSTIN/, 'bad');
  save.mockRejectedValueOnce(new Error('This GSTIN is not valid'));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByText('This GSTIN is not valid');
  expect(screen.getByLabelText(/^GSTIN/).value).toBe('bad');
  type(/^GSTIN/, '08ABCDE1234F1Z7');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

  await screen.findByRole('heading', { name: 'How do customers pay you?' });
  expect(save).toHaveBeenLastCalledWith({ businessGstin: '08ABCDE1234F1Z7', gstScheme: 'composition', setup: 'started' });
  type('UPI ID', 'shree@bank');
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('heading', { name: 'Your ledger is ready' });
  fireEvent.click(screen.getByRole('button', { name: 'Go to Home' }));
  await screen.findByRole('heading', { name: 'Home' });
  expect(save).toHaveBeenLastCalledWith({ setup: 'done' });
});

test.each([
  [{}, 'Set up your business'],
  [{ setup: 'started', businessName: 'Shree' }, 'Set up your business'],
  [{ setup: 'done' }, 'Home'],
  [{ businessName: 'Shree' }, 'Home'],
])('settings %o open on %s', async (change, heading) => {
  const settings = await window.UserAPI.settings.get();
  window.UserAPI.settings.get.mockResolvedValue({ ...settings, ...change });
  open('/');
  expect(await screen.findByRole('heading', { name: heading })).toBeTruthy();
});

test('an update is offered on every page, and only installed when asked', async () => {
  open('/parties');
  await screen.findByRole('heading', { name: 'Parties' });
  expect(screen.queryByRole('region', { name: 'Update' })).toBeNull();
  cleanup();

  window.UserAPI.updates.status.mockResolvedValue({ state: 'ready', version: '1.3.0' });
  open('/parties');
  const notice = await screen.findByRole('region', { name: 'Update' });
  expect(notice.textContent).toContain('Version 1.3.0 is ready to install.');
  expect(window.UserAPI.updates.install).not.toHaveBeenCalled();
  fireEvent.click(within(notice).getByRole('button', { name: 'Restart to update' }));
  await waitFor(() => expect(window.UserAPI.updates.install).toHaveBeenCalledTimes(1));
  fireEvent.click(within(notice).getByRole('button', { name: 'Later' }));
  expect(screen.queryByRole('region', { name: 'Update' })).toBeNull();
});

test('on a Mac the update notice opens the download page', async () => {
  window.UserAPI.updates.status.mockResolvedValue({ state: 'available', version: '1.3.0' });
  open('/parties');
  fireEvent.click(await screen.findByRole('button', { name: 'Open the download page' }));
  await waitFor(() => expect(window.UserAPI.updates.openPage).toHaveBeenCalledTimes(1));
  expect(window.UserAPI.updates.install).not.toHaveBeenCalled();
});

test('the update check can be turned off in Settings', async () => {
  window.UserAPI.settings.save.mockResolvedValue({ updateCheck: 'off' });
  open('/settings');
  const box = await screen.findByRole('checkbox', { name: 'Check for new versions' });
  expect(box.checked).toBe(true);
  fireEvent.click(box);
  await waitFor(() => expect(box.checked).toBe(false));
  expect(window.UserAPI.settings.save).toHaveBeenCalledWith({ updateCheck: 'off' });
});

test('a copy from the Microsoft Store leaves updates to the Store', async () => {
  window.UserAPI.updates.status.mockResolvedValue({ state: 'store' });
  open('/settings');
  expect(await screen.findByText('The Microsoft Store keeps this app up to date.')).toBeTruthy();
  expect(screen.queryByRole('checkbox', { name: 'Check for new versions' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Update' })).toBeNull();
});

test('a problem or a wrong answer can be reported from Help', async () => {
  open('/help');
  fireEvent.click(await screen.findByRole('button', { name: 'Report a problem' }));
  expect(window.UserAPI.app.report).toHaveBeenCalledTimes(1);
});

test('a bill design is changed by hand or by the assistant, shown at once, and saved only on request', async () => {
  const { design: api } = window.UserAPI;
  open('/bill-design');
  fireEvent.click(await screen.findByRole('button', { name: 'Bold' }));
  type('Footer', 'E&OE');
  fireEvent.click(screen.getByRole('button', { name: 'Choose logo' }));
  fireEvent.change(await screen.findByLabelText('Logo place'), { target: { value: 'right' } });
  fireEvent.click(screen.getByRole('button', { name: 'Move Signature up' }));
  expect(screen.getByRole('checkbox', { name: /^Totals/ }).disabled).toBe(true);
  await waitFor(() => expect(api.preview).toHaveBeenLastCalledWith({ logo: 'data:image/png;base64,AAAA', design: expect.objectContaining({ header: 'band', footer: 'E&OE', logoPlace: 'right' }) }));

  let answer;
  api.suggest.mockImplementation(({ design }) => new Promise((resolve) => (answer = () => resolve({ design: { ...design, accent: '#14532D' }, done: ['Colour: #14532D.'] }))));
  type(/^Change/, 'green');
  fireEvent.click(screen.getByRole('button', { name: 'Change the design' }));
  await waitFor(() => expect(answer).toBeDefined());
  expect(screen.getByLabelText('Footer').matches(':disabled')).toBe(true);
  expect(screen.getByRole('button', { name: 'Save design' }).disabled).toBe(true);
  answer();
  await screen.findByText('Colour: #14532D.');
  expect(screen.getByLabelText('Footer').matches(':disabled')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Undo these changes' }));
  expect(api.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save design' }));
  await screen.findByText(/Bill design saved/);
  const { design } = api.save.mock.calls[0][0];
  expect(design.accent).toBe('#0F4C5C');
  expect(design.sections.at(-2).id).toBe('signature');
});

test.each([
  [{ aiProvider: 'server', aiUrl: 'https://ai.example/v1', aiModel: 'big' }, 'big at ai.example'],
  [{ aiProvider: 'server', aiUrl: 'http://localhost:11434/v1', aiModel: 'big:cloud' }, 'the cloud model big:cloud'],
  [{ aiProvider: 'server', aiUrl: 'http://localhost:11434/v1', aiModel: 'small' }, null],
  [{ aiProvider: 'builtin', aiUrl: 'https://ai.example/v1', aiModel: 'big' }, null],
])('Bill design says when the bill texts leave this computer: %j', async (settings, server) => {
  window.UserAPI.settings.get.mockResolvedValue(settings);
  open('/bill-design');
  await screen.findByRole('button', { name: 'Bold' });
  if (server) expect(screen.getByText(/the texts and footer you wrote/).textContent).toContain(`are sent to ${server}.`);
  else expect(screen.queryByText(/the texts and footer you wrote/)).toBeNull();
});

test('money received is recorded from Home, for a party that has to pay', async () => {
  window.UserAPI.parties.list.mockResolvedValue([{ ...party, receivablePaise: 80050 }, { ...party, id: 8, name: 'Settled Stores' }]);
  open('/dashboard');
  fireEvent.click(await screen.findByRole('button', { name: /^Money received/ }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByRole('option', { name: /Settled Stores/ })).toBeNull();
  fireEvent.change(dialog.getByLabelText(/^Who paid you/), { target: { value: '3' } });
  expect(dialog.getByLabelText(/^Amount/).value).toBe('800.5');
  fireEvent.change(dialog.getByLabelText(/^Amount/), { target: { value: '500' } });
  fireEvent.change(dialog.getByLabelText(/^Date/), { target: { value: '2026-01-12' } });
  fireEvent.change(dialog.getByLabelText(/^How was it paid/), { target: { value: 'upi' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
  await screen.findByText(/₹500\.00 received from Ram Traders, for bill #5/);
  expect(window.UserAPI.payments.settle).toHaveBeenCalledWith({ type: 'sale', partyId: 3, amountPaise: 50000, paidOn: '2026-01-12', method: 'upi', note: '' });
  expect(window.UserAPI.reports.dashboard).toHaveBeenCalledTimes(2);
});

test('with nobody to pay, Money paid says so', async () => {
  open('/dashboard');
  fireEvent.click(await screen.findByRole('button', { name: /^Money paid/ }));
  expect(within(screen.getByRole('dialog')).getByText(/You do not have to pay anybody/)).toBeTruthy();
});

test('Home opens a purchase directly, and a new shop sees what to do next', async () => {
  window.UserAPI.products.list.mockResolvedValue([product]);
  open('/dashboard');
  expect(await screen.findByRole('link', { name: 'Add details' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Add products' })).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: /^New purchase/ }));
  expect((await screen.findByRole('radio', { name: /^Purchase/ })).checked).toBe(true);
});

test('a hidden part of the bill opens when something in it is wrong', async () => {
  open('/form');
  const address = await screen.findByLabelText('Delivery address');
  const details = address.closest('details');
  expect(details.open).toBe(false);
  fireEvent.invalid(address);
  expect(details.open).toBe(true);
});

test('every help topic opens a page of the app', async () => {
  const paths = routes[1].children.map(({ path }) => `/${path}`);
  for (const { steps, to } of Object.values(TOPICS)) {
    expect(paths).toContain(to);
    expect(steps.length).toBeLessThanOrEqual(3);
  }
});

test('a larger text size is used at once and saved', async () => {
  window.UserAPI.settings.save.mockResolvedValue({ textSize: 'large' });
  open('/settings');
  fireEvent.click(await screen.findByRole('radio', { name: 'Large' }));
  await waitFor(() => expect(document.documentElement.style.fontSize).toBe('112.5%'));
  expect(window.UserAPI.settings.save).toHaveBeenCalledWith({ textSize: 'large' });
});

test('a bill from the chat that is saved on the New bill page cannot be saved in the chat again', async () => {
  addReply({ content: 'Bill', card: { kind: 'bill' } });
  const { result } = renderHook(() => useChat());
  const { id } = result.current.messages.at(-1);
  window.UserAPI.parties.list.mockResolvedValue([party]);
  window.UserAPI.products.list.mockResolvedValue([product]);
  const draft = { type: 'sale', partyId: party.id, partyName: party.name, items: [{ productId: product.id, productName: product.name, quantity: 1, unitPricePaise: 100 }], orderDate: '2026-01-10' };
  open({ pathname: '/form', state: { draft, messageId: id } });
  fireEvent.click(await screen.findByRole('button', { name: 'Save bill' }));
  await waitFor(() => expect(result.current.messages.at(-1).done).toBeTruthy());
});

const inApp = (page) =>
  Object.assign(window.UserAPI.whatsapp, {
    status: vi.fn(async () => ({ configured: false, status: null, message: '' })),
    preview: vi.fn(async () => ({ ...preview, direct: true })),
    open: vi.fn(async () => {}),
    page: vi.fn(async () => page),
    deliver: vi.fn(async () => ({ sent: true })),
    place: vi.fn(async () => {}),
    addPdf: vi.fn(async () => ({ added: false })),
    link: vi.fn(async () => {}),
    isLinked: vi.fn(async () => false),
    unlink: vi.fn(async () => {}),
  });

const sendFromBill = async () => {
  open('/form/5');
  fireEvent.click(await screen.findByRole('button', { name: 'Send on WhatsApp' }));
  const message = await screen.findByLabelText('Message');
  await waitFor(() => expect(message.value).toBe('Bill No. 5'));
  type('Message', 'Namaste');
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
};

test('without a gateway, one click sends, and the page of WhatsApp is never shown', async () => {
  const whatsapp = inApp({ state: 'ready' });
  let finish;
  whatsapp.deliver.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
  await sendFromBill();
  expect(await screen.findByText(/^Sending…/)).toBeTruthy();
  await waitFor(() => expect(whatsapp.deliver).toHaveBeenCalled());
  const dialog = screen.getByRole('dialog');
  // Closed now, the owner would not know if the message went out.
  expect(dialog.getAttribute('closedby')).toBe('none');
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  finish({ sent: true });
  expect(await screen.findByText(/^Sent to .* on WhatsApp$/)).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(whatsapp.open.mock.calls).toEqual([[{ entryId: 5, kind: 'bill', text: 'Namaste', attachBill: true }]]);
  expect(whatsapp.deliver).toHaveBeenCalledOnce();
  expect(whatsapp.place.mock.calls).toEqual([[null]]);
  expect(whatsapp.send).not.toHaveBeenCalled();
});

test('when WhatsApp stops halfway, the chat is shown with what is left to do', async () => {
  const whatsapp = inApp({ state: 'ready' });
  whatsapp.deliver.mockResolvedValue({ sent: false, left: 'pdf' });
  await sendFromBill();
  expect((await screen.findByRole('alert')).textContent).toContain('The message is sent, but the PDF is not');
  expect(whatsapp.place).toHaveBeenLastCalledWith(expect.objectContaining({ width: expect.any(Number) }));
  fireEvent.click(screen.getByRole('button', { name: 'Add PDF' }));
  expect(await screen.findByText(/Drag the file into the chat/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  // Otherwise WhatsApp would stay on top of the page.
  expect(whatsapp.place).toHaveBeenLastCalledWith(null);
  expect(whatsapp.deliver).toHaveBeenCalledOnce();
});

test('the linking box closes by itself once the phone is linked, and never shows the chats', async () => {
  const whatsapp = inApp({ state: 'linking' });
  open('/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Link WhatsApp' }));
  expect(await screen.findByText(/^Linking your phone/)).toBeTruthy();
  whatsapp.page.mockResolvedValue({ state: 'ready' });
  whatsapp.isLinked.mockResolvedValue(true);
  expect(await screen.findByText('WhatsApp is linked')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByRole('button', { name: 'Unlink WhatsApp' })).toBeTruthy();
  expect(whatsapp.deliver).not.toHaveBeenCalled();
  expect(whatsapp.place.mock.calls).toEqual([[null]]);
});

test('WhatsApp is linked from Settings with a code, or on its own page for someone who cannot scan', async () => {
  const whatsapp = inApp({ state: 'code', code: 'data:image/png;base64,AAAA' });
  open('/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Link WhatsApp' }));
  expect((await screen.findByAltText(/Code to scan/)).src).toBe('data:image/png;base64,AAAA');
  expect(whatsapp.place).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'I cannot scan the code' }));
  await waitFor(() => expect(whatsapp.place).toHaveBeenCalled());
  expect(screen.queryByAltText(/Code to scan/)).toBeNull();
});

test('a WhatsApp gateway that does not work is said before a message is written', async () => {
  window.UserAPI.whatsapp.status.mockResolvedValue({ configured: true, status: 'STOPPED', message: 'The session is stopped.' });
  open('/form/5');
  fireEvent.click(await screen.findByRole('button', { name: 'Send on WhatsApp' }));
  expect(await screen.findByText(/The session is stopped/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open Settings' })).toBeTruthy();
  expect(screen.queryByLabelText('Message')).toBeNull();
});

test('the file buttons send nothing with the click, and a protected backup asks for its password', async () => {
  const { files } = window.UserAPI;
  open('/files');
  for (const [button, method] of [['Export to Excel', 'exportExcel'], ['Save empty template', 'saveTemplate'], ['Save database file', 'databaseCopy'], ['Import from Excel', 'chooseImport']]) {
    fireEvent.click(await screen.findByRole('button', { name: button }));
    // A click event passed on as the input cannot cross to the main process.
    await waitFor(() => expect(files[method]).toHaveBeenCalledOnce());
    expect(files[method].mock.calls[0].filter(Boolean)).toEqual([]);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Restore from backup' }));
  fireEvent.change(await screen.findByLabelText(/Password of this backup/, { selector: 'input' }), { target: { value: 'secret words' } });
  fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
  await waitFor(() => expect(files.restore).toHaveBeenCalledWith({ password: 'secret words' }));
});

test('the periods follow the financial year from April', () => {
  const january = new Date(2027, 0, 15);
  expect(periodsOf('year', january)[0]).toEqual({ label: 'April 2026 to March 2027', from: '2026-04-01', to: '2027-03-31' });
  expect(periodsOf('quarter', january).slice(0, 2)).toEqual([
    { label: 'Jan to Mar 2027', from: '2027-01-01', to: '2027-03-31' },
    { label: 'Oct to Dec 2026', from: '2026-10-01', to: '2026-12-31' },
  ]);
  expect(periodsOf('month', january)[11]).toEqual({ label: 'February 2026', from: '2026-02-01', to: '2026-02-28' });
  expect(periodsOf('month', new Date(2028, 1, 29))[0].to).toBe('2028-02-29');
  expect(periodsOf('year', new Date(2026, 3, 1))[0].from).toBe('2026-04-01');
  expect(periodsOf('year', new Date(2026, 2, 31))[0].from).toBe('2025-04-01');
});

test('accounts of a shop without GST show no GST return, and save for the chosen period', async () => {
  open('/accounts');
  expect(await screen.findByText(/first 2 of 60 lines/)).toBeTruthy();
  expect(screen.getByRole('cell', { name: 'Ram <b>', hidden: true })).toBeTruthy();
  expect(screen.queryByText(/GST return/)).toBeNull();
  type('Accounts for a', 'month');
  const { from, to } = periodsOf('month')[0];
  await waitFor(() => expect(window.UserAPI.accounts.view).toHaveBeenLastCalledWith({ from, to }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save as PDF' }).disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Save as PDF' }));
  expect(await screen.findByText('Saved to /tmp/a.pdf')).toBeTruthy();
  expect(window.UserAPI.accounts.savePdf).toHaveBeenCalledWith({ from, to });
});

test('the GST return can be saved only when nothing is open', async () => {
  const gstReturn = {
    problems: [{ text: 'Cement has no HSN code.', label: 'Products', to: '/products' }],
    questions: [{ key: 'unit:katta', text: 'Which unit is katta?', options: [['BAG', 'Bags']], answer: '', links: [] }],
    notes: ['Credit notes are not in the file.'],
    figures: [{ label: 'B2B', bills: 1, taxablePaise: 10000, taxPaise: 1800 }],
    ready: false,
  };
  window.UserAPI.accounts.view.mockResolvedValue(accountsView({ period: { to: '2026-04-30' }, gstReturn }));
  open('/accounts');
  expect((await screen.findByRole('link', { name: 'Open Products' })).getAttribute('href')).toContain('/products');
  expect(screen.getByRole('button', { name: 'Save GST return file' }).disabled).toBe(true);
  window.UserAPI.accounts.view.mockResolvedValue(accountsView({ period: { to: '2026-04-30' }, gstReturn: { ...gstReturn, problems: [], ready: true } }));
  type('Which unit is katta?', 'BAG');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save GST return file' }).disabled).toBe(false));
  expect(window.UserAPI.accounts.answer).toHaveBeenCalledWith({ key: 'unit:katta', value: 'BAG' });
  fireEvent.click(screen.getByRole('button', { name: 'Save GST return file' }));
  await waitFor(() => expect(window.UserAPI.accounts.saveReturn).toHaveBeenCalledOnce());
});
