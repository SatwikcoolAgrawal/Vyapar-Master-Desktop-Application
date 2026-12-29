// @vitest-environment jsdom
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ToastProvider } from '../src/components/Toast';
import { clearChat } from '../src/components/assistant/chat';
import { routes } from '../src/routes';

// A busy computer can need more than the usual second.
configure({ asyncUtilTimeout: 4000 });
vi.mock('react-apexcharts', () => ({ default: () => null }));

const MISSING = { state: 'missing', name: 'Qwen3.5 4B', receivedBytes: 0, totalBytes: 2590430368 };
let settings;
let model;

const open = (path) =>
  render(
    <ToastProvider>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
    </ToastProvider>,
  );

beforeEach(() => {
  clearChat();
  settings = { aiProvider: 'builtin', aiUrl: '', aiModel: '', whatsappUrl: '', whatsappSession: 'default', hasWhatsappApiKey: false, hasAiApiKey: false };
  model = MISSING;
  window.UserAPI = {
    settings: { get: vi.fn(async () => settings), save: vi.fn(async (input) => (settings = { ...settings, ...input })) },
    app: { info: vi.fn(async () => ({ name: 'vyapar-master', version: '1.0.0' })) },
    assistant: { prepare: vi.fn(async () => {}), ask: vi.fn(async () => ({ reply: '1 party owes you ₹100.00 in total.', facts: [{ title: 'You will get', rows: [['Ram Traders', '₹100.00']] }], request: '{"intent":"owed"}' })) },
    model: {
      status: vi.fn(async () => model),
      download: vi.fn(async () => (model = { ...MISSING, state: 'downloading', receivedBytes: 1295215184 })),
      cancel: vi.fn(async () => (model = MISSING)),
      remove: vi.fn(async () => (model = MISSING)),
    },
  };
  // jsdom has no scrolling and no modal dialogs.
  HTMLElement.prototype.scrollIntoView ??= () => {};
  HTMLDialogElement.prototype.showModal ??= function showModal() {
    this.open = true;
  };
});

afterEach(cleanup);

test('the assistant is set up with one download that can be cancelled', async () => {
  open('/assistant');
  fireEvent.click(await screen.findByRole('button', { name: 'Download the assistant (2.59 GB)' }));
  const progress = await screen.findByRole('progressbar', { name: 'Downloading…' });
  expect(progress.value / progress.max).toBeCloseTo(0.5);
  expect(screen.getByText('1.30 GB of 2.59 GB')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('button', { name: 'Download the assistant (2.59 GB)' })).toBeTruthy();
});

test('the chat opens by itself when the download finishes', async () => {
  model = { ...MISSING, state: 'downloading', receivedBytes: 1000 };
  open('/assistant');
  await screen.findByRole('progressbar');
  model = { ...MISSING, state: 'ready', receivedBytes: MISSING.totalBytes };
  fireEvent.click(await screen.findByRole('button', { name: 'Who owes me money?' }, { timeout: 3000 }));
  expect(await screen.findByText('1 party owes you ₹100.00 in total.')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'From your ledger' })).getByText('₹100.00')).toBeTruthy();
  expect(screen.getByText(/stay on this computer\.$/)).toBeTruthy();
});

test('a follow-up sends back the request instead of the answer', async () => {
  model = { ...MISSING, state: 'ready' };
  open('/assistant');
  fireEvent.click(await screen.findByRole('button', { name: 'Who owes me money?' }));
  await screen.findByText('1 party owes you ₹100.00 in total.');
  fireEvent.change(screen.getByLabelText('Your question or task'), { target: { value: 'And whom do I owe?' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  await waitFor(() => expect(window.UserAPI.assistant.ask).toHaveBeenCalledTimes(2));
  expect(window.UserAPI.assistant.ask).toHaveBeenLastCalledWith({
    messages: [{ role: 'user', content: 'Who owes me money?' }, { role: 'assistant', content: '{"intent":"owed"}' }, { role: 'user', content: 'And whom do I owe?' }],
  });
  fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
  expect(screen.queryByText('1 party owes you ₹100.00 in total.')).toBeNull();
});

const DRAFT = { type: 'sale', partyName: 'Ram Kumar', items: [{ productId: 1, productName: 'Cement', unit: 'bag', quantity: 2, unitPricePaise: 40000, gstRateBp: 0 }], loadingChargePaise: 0, orderDate: '2026-12-29', dueDate: null, deliveryLocation: '', notes: '', totalPaise: 80000 };
const BILL = { kind: 'bill', draft: DRAFT, amounts: [80000], taxPaise: 0, taxName: 'IGST', similar: { party: [], items: [[]] } };
const SAVED = { id: 9, label: '26-27/15', type: 'sale', partyId: 4, partyName: 'Ram Kumar', partyPhone: '', orderDate: '2026-12-29', totalPaise: 80000, balancePaise: 80000 };

async function askFor(result, start = '/assistant') {
  model = { ...MISSING, state: 'ready' };
  window.UserAPI.assistant.ask.mockResolvedValue({ request: '{"intent":"draft"}', reply: 'Here it is', ...result });
  const router = createMemoryRouter(routes, { initialEntries: [start] });
  render(
    <ToastProvider>
      <RouterProvider router={router} />
    </ToastProvider>,
  );
  fireEvent.change(await screen.findByLabelText('Your question or task'), { target: { value: 'Do it' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  await screen.findByText('Here it is');
  return router;
}

test('a bill is saved once from the chat, also after a double click and a second visit', async () => {
  let finish;
  window.UserAPI.entries = { create: vi.fn(() => new Promise((resolve) => (finish = () => resolve(SAVED)))), preview: vi.fn() };
  const router = await askFor({ card: BILL });
  expect(screen.getByText('Ram Kumar is new and will be added.')).toBeTruthy();
  expect(window.UserAPI.entries.create).not.toHaveBeenCalled();
  const save = screen.getByRole('button', { name: 'Save bill' });
  fireEvent.click(save);
  fireEvent.click(save);
  await router.navigate('/help');
  await router.navigate('/assistant');
  expect((await screen.findByRole('button', { name: 'Saving…' })).disabled).toBe(true);
  finish();
  const card = within(await screen.findByRole('region', { name: 'Bill 26-27/15' }));
  expect(card.getByText(/^Bill 26-27\/15 saved\./)).toBeTruthy();
  expect(card.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Send on WhatsApp', 'Save as PDF', 'Add payment']);
  expect(card.getByRole('link', { name: 'Open bill' }).getAttribute('href')).toBe('/form/9');
  await waitFor(() => expect(document.activeElement.textContent).toContain('Bill 26-27/15 saved'));
  await router.navigate('/help');
  await router.navigate('/assistant');
  expect(await screen.findByText(/^Bill 26-27\/15 saved\./)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save bill' })).toBeNull();
  expect(window.UserAPI.entries.create).toHaveBeenCalledTimes(1);
  expect(window.UserAPI.entries.create).toHaveBeenCalledWith(DRAFT);
});

test('a similar party is asked about before the bill can be saved', async () => {
  window.UserAPI.entries = { create: vi.fn(), preview: vi.fn(async (draft) => ({ ...BILL, draft })) };
  await askFor({ card: { ...BILL, similar: { party: [{ id: 3, name: 'Ram' }], items: [[]] } } });
  expect(screen.getByText('Ram Kumar is not in your parties yet. Did you mean:')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save bill' })).toBeNull();
  expect(screen.getByRole('button', { name: 'No, Ram Kumar is new' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Ram' }));
  expect(await screen.findByRole('button', { name: 'Save bill' })).toBeTruthy();
  expect(window.UserAPI.entries.preview).toHaveBeenCalledWith({ ...DRAFT, partyId: 3, partyName: 'Ram' });
  expect(screen.queryByText(/is new and will be added/)).toBeNull();
});

test('a bill that is changed on the form cannot be saved from the chat as well', async () => {
  window.UserAPI.entries = { create: vi.fn() };
  window.UserAPI.parties = { list: vi.fn(async () => []) };
  window.UserAPI.products = { list: vi.fn(async () => []) };
  const router = await askFor({ card: BILL });
  fireEvent.click(screen.getByRole('button', { name: 'Change something' }));
  expect(router.state.location).toMatchObject({ pathname: '/form', state: { draft: DRAFT } });
  await router.navigate('/assistant');
  fireEvent.click(within(await screen.findByRole('dialog').catch(() => document.body)).queryByRole('button', { name: /Leave/ }) ?? document.body);
  expect(await screen.findByRole('button', { name: 'Open it again' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Save bill' })).toBeNull();
});

const PAYMENT = { partyId: 4, type: 'sale', amountPaise: 100000, paidOn: '2026-12-29', method: 'cash', note: '' };
const PARTS = [{ entryId: 1, label: '26-27/4', amountPaise: 90000 }, { entryId: 2, label: '26-27/14', amountPaise: 10000 }];

test('a payment shows its split, and a split that changed is shown again before it is saved', async () => {
  const changed = [{ entryId: 2, label: '26-27/14', amountPaise: 100000 }];
  window.UserAPI.payments = { split: vi.fn(async () => changed).mockResolvedValueOnce(PARTS), settle: vi.fn(async () => changed) };
  await askFor({ card: { kind: 'payment', payment: PAYMENT, partyName: 'Verma & Sons', duePaise: 150000, parts: PARTS } });
  expect(screen.getByText('For bill 26-27/4')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('How was it paid?'), { target: { value: 'upi' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save payment' }));
  expect((await screen.findByRole('alert')).textContent).toContain('The bills have changed');
  expect(screen.queryByText('For bill 26-27/4')).toBeNull();
  expect(window.UserAPI.payments.settle).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save payment' }));
  expect(await screen.findByText(/^Payment saved\./)).toBeTruthy();
  expect(window.UserAPI.payments.settle).toHaveBeenCalledTimes(1);
  expect(window.UserAPI.payments.settle).toHaveBeenCalledWith({ ...PAYMENT, method: 'upi' });
});

test('the amount on a payment card can be changed, and a wrong one cannot be saved', async () => {
  const split = vi.fn(async ({ amountPaise }) => {
    if (amountPaise > 150000) throw new Error('The amount is more than what is due');
    return [{ entryId: 1, label: '26-27/4', amountPaise }];
  });
  window.UserAPI.payments = { split, settle: vi.fn(async ({ amountPaise }) => [{ entryId: 1, label: '26-27/4', amountPaise }]) };
  await askFor({ card: { kind: 'payment', payment: PAYMENT, partyName: 'Verma & Sons', duePaise: 150000, parts: PARTS } });
  const save = () => screen.getByRole('button', { name: 'Save payment' });
  fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '9000' } });
  expect((await screen.findByRole('alert')).textContent).toContain('more than what is due');
  expect(save().disabled).toBe(true);
  fireEvent.change(screen.getByLabelText(/^Amount/), { target: { value: '200' } });
  expect(await screen.findByText('₹200.00')).toBeTruthy();
  await waitFor(() => expect(save().disabled).toBe(false));
  fireEvent.click(save());
  expect(await screen.findByText(/^Payment saved\. ₹200\.00/)).toBeTruthy();
  expect(window.UserAPI.payments.settle).toHaveBeenCalledWith({ ...PAYMENT, amountPaise: 20000 });
});

test('a choice replaces the question with its card', async () => {
  await askFor({ asked: true, choices: [{ label: 'Suresh Patel', result: { reply: 'Two hundred', card: { kind: 'payment', payment: PAYMENT, partyName: 'Suresh Patel', duePaise: 150000, parts: PARTS } } }] });
  expect(screen.queryByRole('button', { name: 'Save payment' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Suresh Patel' }));
  expect(await screen.findByRole('button', { name: 'Save payment' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Suresh Patel' })).toBeNull();
});

test('WhatsApp without a phone number says where to fix it, and needs no connection', async () => {
  let phone = '';
  window.UserAPI.entries = { get: vi.fn(async () => ({ ...SAVED, partyPhone: phone })) };
  window.UserAPI.whatsapp = { status: vi.fn(async () => ({ configured: false, status: null, message: '' })), preview: vi.fn(async () => ({ to: '+919876543210', direct: true, text: 'Hello', fileName: 'Bill-1.pdf', poll: { name: '', options: [] } })) };
  await askFor({ card: { kind: 'task', action: 'send', bill: SAVED } });
  fireEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Ram Kumar has no phone number');
  expect(screen.getByRole('button', { name: 'Open Ram Kumar' })).toBeTruthy();
  phone = '9876543210';
  fireEvent.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
  expect(await screen.findByRole('button', { name: 'Open WhatsApp' })).toBeTruthy();
});

test('a question from Home is asked once, and waits in the box while the assistant is missing', async () => {
  const home = { pathname: '/assistant', state: { question: 'Who owes me?' } };
  open(home);
  expect(await screen.findByText(/Your question is kept/)).toBeTruthy();
  expect(window.UserAPI.assistant.ask).not.toHaveBeenCalled();
  cleanup();
  clearChat();
  model = { ...MISSING, state: 'ready' };
  const router = createMemoryRouter(routes, { initialEntries: ['/help', { ...home, key: 'visit' }] });
  render(
    <StrictMode>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </StrictMode>,
  );
  await screen.findByText('1 party owes you ₹100.00 in total.');
  await router.navigate(-1);
  await router.navigate(1);
  await screen.findByText('1 party owes you ₹100.00 in total.');
  expect(window.UserAPI.assistant.ask).toHaveBeenCalledTimes(1);
});

test('a failed download says why and can continue', async () => {
  model = { ...MISSING, receivedBytes: 1590430368, error: 'The download failed.' };
  open('/assistant');
  expect((await screen.findByRole('alert')).textContent).toBe('The download failed.');
  expect(screen.getByRole('button', { name: 'Continue download (1.00 GB left)' })).toBeTruthy();
});

test('a computer that cannot run the engine is offered another server', async () => {
  model = { ...MISSING, state: 'unsupported', error: 'The built-in assistant cannot run on this computer.' };
  open('/assistant');
  expect(await screen.findByText('The built-in assistant cannot run on this computer.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Choose another server' }).getAttribute('href')).toBe('/settings');
});

test('with another server the page says where the data goes', async () => {
  settings = { ...settings, aiProvider: 'server', aiUrl: 'https://ai.example.com/v1', aiModel: 'big' };
  open('/assistant');
  expect(await screen.findByText('Your questions, with the names you type, are sent to big at ai.example.com. Your ledger is not.')).toBeTruthy();
  expect(window.UserAPI.model.status).not.toHaveBeenCalled();
});

test('settings switch between the built-in model and another server', async () => {
  open('/settings');
  expect((await screen.findByRole('radio', { name: 'Built in' })).checked).toBe(true);
  fireEvent.click(screen.getByRole('radio', { name: 'Another server' }));
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Another server' }).checked).toBe(true));
  expect(window.UserAPI.settings.save).toHaveBeenCalledWith({ aiProvider: 'server' });
  expect(screen.getByLabelText('AI server address').closest('[hidden]')).toBeNull();
});

test('removing the model is confirmed and cannot be interrupted', async () => {
  let finish;
  model = { ...MISSING, state: 'ready' };
  window.UserAPI.model.remove.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve((model = MISSING)))));
  open('/settings');
  fireEvent.click(await screen.findByRole('button', { name: 'Remove model' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Removing…' }).disabled).toBe(true));
  expect(dialog.getAttribute('closedby')).toBe('none');
  finish();
  expect(await screen.findByRole('button', { name: 'Download the assistant (2.59 GB)' })).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('leaving settings with unsaved text asks first', async () => {
  open('/settings');
  const address = await screen.findByLabelText('WAHA address');
  fireEvent.change(address, { target: { value: 'http://localhost:3000' } });
  fireEvent.click(screen.getByRole('link', { name: 'Parties' }));
  expect(await screen.findByText('Leave without saving?')).toBeTruthy();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByLabelText('WAHA address').value).toBe('http://localhost:3000');
});

test('words marked wrong are linked to the next answer only when the owner says so', async () => {
  const learning = { remember: vi.fn(async () => true), reject: vi.fn(async () => {}), forgetName: vi.fn(async () => {}) };
  window.UserAPI.learning = learning;
  window.UserAPI.assistant.ask = vi.fn(async () => ({ reply: 'Ram owes you ₹100.00.', facts: [], request: '{"intent":"owed"}', learns: true }));
  model = { ...MISSING, state: 'ready' };
  open('/assistant');
  const askWords = async (words, count) => {
    fireEvent.change(await screen.findByLabelText('Your question or task'), { target: { value: words } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(screen.getAllByText('Ram owes you ₹100.00.')).toHaveLength(count));
  };
  await askWords('Ram ka galla', 1);
  fireEvent.click(screen.getByRole('button', { name: 'Not right' }));
  await askWords('Ram se kitna lena hai', 2);
  fireEvent.click(screen.getByRole('button', { name: 'That is right' }));
  expect(learning.remember).toHaveBeenCalledTimes(1);
  expect(learning.remember.mock.calls[0][0]).not.toHaveProperty('wrong');
  fireEvent.click(await screen.findByRole('button', { name: 'Yes, remember it' }));
  expect(learning.remember).toHaveBeenLastCalledWith(expect.objectContaining({ words: 'Ram se kitna lena hai', wrong: 'Ram ka galla' }));
  expect(screen.queryByRole('button', { name: 'Yes, remember it' })).toBeNull();
});
