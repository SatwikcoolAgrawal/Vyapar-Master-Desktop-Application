// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ToastProvider } from '../src/components/Toast';
import { routes } from '../src/routes';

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
  settings = { aiProvider: 'builtin', aiUrl: '', aiModel: '', whatsappUrl: '', whatsappSession: 'default', hasWhatsappApiKey: false, hasAiApiKey: false };
  model = MISSING;
  window.UserAPI = {
    settings: { get: vi.fn(async () => settings), save: vi.fn(async (input) => (settings = { ...settings, ...input })) },
    app: { info: vi.fn(async () => ({ name: 'vyapar-master', version: '1.0.0' })) },
    assistant: { ask: vi.fn(async () => ({ reply: '1 party owes you ₹100.00 in total.', facts: [{ title: 'You will get', rows: [['Ram Traders', '₹100.00']] }], request: '{"intent":"owed"}' })) },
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
  fireEvent.click(await screen.findByRole('button', { name: 'Who owes me the most?' }, { timeout: 3000 }));
  expect(await screen.findByText('1 party owes you ₹100.00 in total.')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'From your ledger' })).getByText('₹100.00')).toBeTruthy();
  expect(screen.getByText(/do not leave it/)).toBeTruthy();
});

test('a follow-up sends back the request instead of the answer, and a draft shows every product', async () => {
  model = { ...MISSING, state: 'ready' };
  open('/assistant');
  fireEvent.click(await screen.findByRole('button', { name: 'Who owes me the most?' }));
  await screen.findByText('1 party owes you ₹100.00 in total.');
  const items = [{ productId: 1, productName: 'Cement', unit: 'bag', quantity: 2, unitPricePaise: 40000 }, { productName: 'Marble', quantity: 5, unitPricePaise: 9000 }];
  const draft = { type: 'sale', partyName: 'Ram Kumar', items, loadingChargePaise: 0, orderDate: '2026-12-29', dueDate: null, deliveryLocation: '', notes: '' };
  window.UserAPI.assistant.ask.mockResolvedValueOnce({ reply: 'Draft of a sale', draft, request: '{}' });
  fireEvent.change(screen.getByLabelText('Your question'), { target: { value: 'Sold to Ram Kumar' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  const card = within(await screen.findByRole('region', { name: 'Draft entry' }));
  expect(card.getByText('Ram Kumar (not in your parties yet)')).toBeTruthy();
  expect(card.getByText('Cement, 2 bag at ₹400.00')).toBeTruthy();
  expect(card.getByText('Marble (not in your products yet), 5 at ₹90.00')).toBeTruthy();
  expect(window.UserAPI.assistant.ask).toHaveBeenLastCalledWith({
    messages: [{ role: 'user', content: 'Who owes me the most?' }, { role: 'assistant', content: '{"intent":"owed"}' }, { role: 'user', content: 'Sold to Ram Kumar' }],
  });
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
