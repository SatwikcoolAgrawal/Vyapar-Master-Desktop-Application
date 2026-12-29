import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { createAnswers } from '../electron/answers';
import { correct } from '../electron/requests';
import { openLedger } from '../models';
import { newEntry } from '../models/validation';
import { seed } from '../scripts/assistant-eval/ledger.mjs';

const NOW = new Date('2026-12-29T10:00:00');
const DEFAULTS = {
  draft: { type: 'sale', loading: 0, date: '', due: '', delivery: '', notes: '' },
  record_payment: { direction: 'received', party: '', bill: '', amount: 0, full: false, date: '' },
  bill_task: { bill: '', party: '' },
  add_party: { phone: '', address: '', gstin: '' },
  add_product: { unit: '', rate: 0, gst: 0 },
};
let directory;
let ledger;
let before;

const everything = () => JSON.stringify([ledger.listParties(), ledger.listProducts(), ledger.listEntries({ limit: 200 })]);
const run = (intent, values, question, said) => createAnswers(ledger)({ intent, ...DEFAULTS[intent], ...values }, { question, said, now: NOW });
const partyNamed = (name) => ledger.listParties().find((party) => party.name === name);
const item = (product, quantity, rate = 0) => ({ product, quantity, rate });

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'vanikkosh-'));
  ledger = openLedger(path.join(directory, 'test.sqlite3'));
  seed(ledger);
  before = everything();
});

afterEach(() => {
  ledger.close();
  rmSync(directory, { recursive: true });
});

test('a bill card shows what will be saved, and only the click saves it', () => {
  const question = 'sold 2 cement at 400 and 5 tiles to ram traders yesterday, loading 50, due 15 January, deliver to Rohini';
  const { card, reply } = run('draft', { party: 'ram traders', items: [item('cement', 2, 400), item('tiles', 5)], loading: 50, date: 'yesterday', due: '15 January', delivery: 'Rohini' }, question);
  expect(card).toMatchObject({
    kind: 'bill',
    amounts: [80000, 325000],
    taxPaise: 59222,
    taxName: 'CGST and SGST',
    similar: { party: [], items: [[], []] },
    draft: {
      type: 'sale',
      partyId: partyNamed('Ram Traders').id,
      partyName: 'Ram Traders',
      items: [
        { productName: 'Cement', unit: 'bag', quantity: 2, unitPricePaise: 40000, gstRateBp: 0 },
        { productName: 'Tiles', unit: 'box', quantity: 5, unitPricePaise: 65000, gstRateBp: 1800 },
      ],
      loadingChargePaise: 5000,
      orderDate: '2026-12-28',
      dueDate: '2027-01-15',
      deliveryLocation: 'Rohini',
      notes: '',
      totalPaise: 469222,
    },
  });
  expect(reply).toBe('Bill for Ram Traders, ₹4,692.22. Check it and click Save bill.');
  expect(everything()).toBe(before);
  const saved = ledger.createEntry(newEntry.parse(card.draft));
  expect(saved).toMatchObject({ partyName: 'Ram Traders', totalPaise: 469222, taxPaise: 59222, dueDate: '2027-01-15' });
});

test('a party in another state is charged IGST on the card and on the saved bill', () => {
  const { card } = run('draft', { party: 'Suresh Patel', items: [item('tiles', 1)] }, 'sold 1 tiles to Suresh Patel');
  expect(card).toMatchObject({ taxName: 'IGST', taxPaise: 11700, draft: { totalPaise: 76700 } });
  expect(ledger.createEntry(newEntry.parse(card.draft))).toMatchObject({ interstate: true, totalPaise: 76700 });
});

test('a similar name is offered before a new party is made', () => {
  const { card, reply } = run('draft', { party: 'Ram Kumar', items: [item('cement', 2)] }, 'Sold 2 cement to Ram Kumar');
  expect(card.draft).not.toHaveProperty('partyId');
  expect(card.similar.party).toEqual([{ id: partyNamed('Ram').id, name: 'Ram' }]);
  expect(reply).toBe('Almost ready. Please answer the question on the bill.');
  const chosen = ledger.previewEntry(newEntry.parse({ ...card.draft, partyId: card.similar.party[0].id }));
  expect(chosen.draft.partyName).toBe('Ram');
});

test('a mistyped product without a price takes the price of the one that is chosen', () => {
  const { card } = run('draft', { party: 'Ram', items: [item('cemnt', 2)] }, 'Sold 2 cemnt to Ram');
  expect(card.draft.items[0]).toMatchObject({ productName: 'cemnt', unitPricePaise: 0 });
  const [option] = card.similar.items[0];
  expect(option.name).toBe('Cement');
  const { draft } = ledger.previewEntry(newEntry.parse({ ...card.draft, items: [{ ...card.draft.items[0], productId: option.id }] }));
  expect(draft).toMatchObject({ totalPaise: 80000, items: [{ productName: 'Cement', unit: 'bag', unitPricePaise: 40000 }] });
});

test('a new party, its new product and the bill are saved together, or none of them', () => {
  const { card } = run('draft', { party: 'Imran Ali', items: [item('Marble', 4, 90)] }, 'sold 4 box Marble to Imran Ali at 90');
  expect(card.draft.items[0]).toMatchObject({ productName: 'Marble', unit: 'box' });
  const draft = newEntry.parse(card.draft);
  expect(() => ledger.createEntry({ ...draft, totalPaise: 1 })).toThrow('The total is not the one you saw');
  expect(() => ledger.createEntry({ ...draft, items: [...draft.items, { ...draft.items[0], productId: 9999 }] })).toThrow('that exist');
  expect(everything()).toBe(before);
  expect(ledger.createEntry(draft)).toMatchObject({ partyName: 'Imran Ali', totalPaise: 36000 });
  expect(ledger.listProducts().find(({ name }) => name === 'Marble')).toMatchObject({ unit: 'box', unitPricePaise: 9000 });
  expect(() => ledger.createEntry(draft)).toThrow('A party with this name already exists');
});

test('a bill leaves out what the user did not say, and asks for one missing thing', () => {
  const items = [item('cement', 2, 999)];
  const { card } = run('draft', { party: 'Ram', items, loading: 70, due: '5 days', delivery: 'Mumbai', notes: 'urgent' }, 'sold 2 cement to Ram');
  expect(card.draft).toMatchObject({ items: [{ unitPricePaise: 40000 }], loadingChargePaise: 0, dueDate: null, deliveryLocation: '', notes: '' });
  expect(run('draft', { party: 'Ram', items: [item('cement', 2)] }, 'kal Ram ko 2 cement becha').card.draft.orderDate).toBe('2026-12-28');
  const missing = [
    [{ party: 'Ram', items: [item('Marble', 2)] }, 'What is the price of one unit of Marble?'],
    [{ party: '', items }, 'Whom did you sell to?'],
    [{ party: 'Ramesh Kumar', items }, 'Whom did you sell to?'],
    [{ party: 'Ram', items: [item('Cement', 12)] }, 'How much Cement?'],
    [{ party: 'Ram', items, date: 'tomorrow' }, 'The date cannot be in the future.'],
  ];
  for (const [values, expected] of missing) expect(run('draft', values, 'sold 2 to Ram')).toEqual({ reply: expected, asked: true });
});

test('a payment goes on the oldest open bills, and saving it adds up', () => {
  const { card, reply } = run('record_payment', { party: 'Verma', amount: 10000 }, 'Verma paid 10000 by gpay');
  expect(card).toMatchObject({
    partyName: 'Verma & Sons',
    duePaise: 1360200,
    parts: [{ label: '26-27/3', amountPaise: 900000 }, { label: '26-27/14', amountPaise: 100000 }],
    payment: { type: 'sale', amountPaise: 1000000, method: 'upi', paidOn: '2026-12-29' },
  });
  expect(reply).toBe('₹10,000.00 received from Verma & Sons. Check it and click Save payment.');
  expect(everything()).toBe(before);
  ledger.settle(card.payment);
  expect(partyNamed('Verma & Sons').receivablePaise).toBe(360200);
});

test('more than what is due offers the balance', () => {
  const { card, reply } = run('record_payment', { party: 'Ram Traders', amount: 50000 }, 'Ram Traders paid 50000');
  expect(reply).toBe('You wrote ₹50,000.00, but only ₹16,000.00 is due. ₹16,000.00 received from Ram Traders. Check it and click Save payment. Advances cannot be saved yet. Make the bill first, then add the money.');
  expect(card.payment.amountPaise).toBe(1600000);
});

test('marking a bill as paid takes its whole balance and its own side', () => {
  expect(run('record_payment', { bill: '26-27/11', full: true }, 'mark bill 26-27/11 as paid').card).toMatchObject({ partyName: 'Mohan Lal', payment: { type: 'sale', amountPaise: 500000 } });
  expect(run('record_payment', { bill: '#7', full: true }, 'mark bill #7 as paid').card).toMatchObject({ partyName: 'Sita Stores', payment: { type: 'purchase', amountPaise: 1200000 } });
  expect(run('record_payment', { bill: '#1', full: true }, 'mark bill #1 as paid').reply).toBe('Bill #1 is already fully paid.');
  expect(run('record_payment', { bill: '26-27/11', party: 'Ram', full: true }, 'mark bill 26-27/11 of Ram as paid').reply).toBe('Bill 26-27/11 is for Mohan Lal, not Ram.');
});

test('a payment asks when the party, amount or side is not clear', () => {
  expect(run('record_payment', { party: 'Ram Traders' }, 'Ram Traders ne paise diye').reply).toBe('Ram Traders ne kitna diya? ₹16,000.00 baaki hai.');
  expect(run('record_payment', { party: 'Ram Traders', full: true }, 'Ram Traders paid me')).not.toHaveProperty('card');
  expect(run('record_payment', { party: 'Ram Traders', amount: 700 }, 'Ram Traders paid 500')).not.toHaveProperty('card');
  expect(run('record_payment', { amount: 500 }, 'got 500').reply).toBe('Who paid you?');
  const which = run('record_payment', { party: 'Suresh', amount: 500 }, 'Suresh paid 500');
  expect(which).toMatchObject({ reply: 'Which Suresh do you mean?', asked: true });
  expect(which.choices.map(({ label, result }) => [label, result.card.partyName])).toEqual([['Suresh Agarwal', 'Suresh Agarwal'], ['Suresh Patel', 'Suresh Patel']]);
  const typo = run('record_payment', { party: 'Mohan Lall', amount: 500 }, 'Mohan Lall paid 500');
  expect(typo).toMatchObject({ reply: 'No party is saved as “Mohan Lall”. Did you mean one of these?', choices: [{ label: 'Mohan Lal' }] });
  expect(typo).not.toHaveProperty('card');
  const wrongSide = run('record_payment', { party: 'Krishna Steel', amount: 500 }, 'Krishna Steel 500');
  expect(wrongSide.reply).toContain('You owe Krishna Steel ₹15,000.00. Is this what you meant?');
  expect(wrongSide.choices).toMatchObject([{ label: 'I paid Krishna Steel', result: { card: { payment: { type: 'purchase', amountPaise: 50000 } } } }]);
  const bothSides = run('record_payment', { party: 'Mohan Lal', amount: 500 }, 'Mohan Lal 500');
  expect(bothSides).toMatchObject({ card: { payment: { type: 'sale' } }, choices: [{ label: 'I paid Mohan Lal', result: { card: { payment: { type: 'purchase' } } } }] });
});

test('sending, reminding, printing and changing need one certain bill', () => {
  expect(run('bill_task', { action: 'send', bill: '26-27/12' }, 'send bill 26-27/12')).toMatchObject({ card: { kind: 'task', action: 'send', bill: { label: '26-27/12', partyName: 'Ramesh Kumar', hasPhone: false } } });
  expect(run('bill_task', { action: 'pdf', bill: 'last' }, 'print the last bill').card.bill.label).toBe('#21');
  expect(run('bill_task', { action: 'pdf', bill: 'last', party: 'Ram Traders' }, 'last bill of Ram Traders pdf').card.bill.label).toBe('26-27/7');
  const which = run('bill_task', { action: 'remind', party: 'Verma' }, 'remind Verma');
  expect(which.reply).toBe('Which bill do you mean?');
  expect(which.choices.map(({ result }) => result.card.bill.label)).toEqual(['26-27/14', '26-27/3']);
  expect(run('bill_task', { action: 'remind', party: 'Anita Hardware' }, 'remind Anita Hardware').reply).toBe('Anita Hardware owes you nothing, so there is nothing to remind about.');
  expect(run('bill_task', { action: 'remind', bill: '#7' }, 'remind bill #7')).toMatchObject({ asked: true, reply: expect.stringContaining('is a purchase') });
  expect(run('bill_task', { action: 'remind', bill: '26-27/2' }, 'remind bill 26-27/2')).toMatchObject({ asked: true, reply: expect.stringContaining('nothing is due') });
  expect(run('bill_task', { action: 'send', bill: '99' }, 'send bill 99').reply).toBe('There is no bill 99.');
  expect(run('bill_task', { action: 'delete', bill: '26-27/12' }, 'delete bill 26-27/12').reply).toBe('I do not delete bills. Open bill 26-27/12, Ramesh Kumar, and click Delete at the top.');
  expect(everything()).toBe(before);
});

test('a new party or product is checked against the words and the ledger', () => {
  const said = 'add Sharma Traders 98765 43210 GSTIN 27AAPFU0939F1ZV';
  expect(run('add_party', { name: 'Sharma Traders', phone: '98765 43210', address: 'Mumbai', gstin: '27AAPFU0939F1ZV' }, said).card).toEqual({
    kind: 'party',
    party: { name: 'Sharma Traders', phone: '98765 43210', address: '', gstin: '27AAPFU0939F1ZV', state: '27' },
  });
  expect(run('add_party', { name: 'Sharma', gstin: '27AAPFU0939F1ZX' }, 'add Sharma 27AAPFU0939F1ZX').reply).toBe('This GSTIN is not valid. Check it for a typing mistake.');
  expect(run('add_party', { name: 'Ram' }, 'add Ram')).toMatchObject({ reply: expect.stringContaining('already in your parties'), card: { kind: 'link' } });
  expect(run('add_product', { name: 'Nails', unit: 'kilo', rate: 80, gst: 18 }, 'add Nails 80 per kilo gst 18').card).toEqual({ kind: 'product', product: { name: 'Nails', unit: 'kg', unitPricePaise: 8000, hsn: '', gstRateBp: 1800 } });
  expect(run('add_product', { name: 'Nails', unit: 'kg' }, 'add Nails in kg').reply).toBe('What is the price of one kg of Nails?');
  expect(run('add_product', { name: 'Nails', rate: 80, gst: 17 }, 'add Nails 80 gst 17').reply).toContain('17% is not a GST rate');
});

test('a product or number that is not on the bill is pointed out', () => {
  const lost = run('draft', { party: 'Verma', items: [item('sand', 2, 30), item('paint', 5, 95)] }, 'Sold 2 ton sand, 30 rods at 95 and 5 litre paint to Verma');
  expect(lost).toEqual({ reply: expect.stringMatching(/^I did not get the whole bill\./), asked: true });
  const { reply } = run('draft', { party: 'Ram', items: [item('cement', 10, 400)] }, 'Sold 10 cement for 4k to Ram, he paid 1500');
  expect(reply).toBe('Bill for Ram, ₹4,000.00. Check it and click Save bill. I did not use this number: 1500. The payment is not on this bill. After you save, click Add payment.');
});

const fixed = (intent, values, question, previous) => correct({ intent, ...DEFAULTS[intent], ...values }, question, previous);

test('the words next to a name decide who paid', () => {
  const direction = (question, wrong) => fixed('record_payment', { party: 'Mohan Lal', direction: wrong }, question).direction;
  expect(direction('Mohan Lal ko 2500 diye', 'received')).toBe('paid');
  expect(direction('Mohan Lal ne 2500 diye', 'paid')).toBe('received');
  expect(direction('Mohan Lal se 2500 mile', 'paid')).toBe('received');
  expect(direction('paid Mohan Lal 2500', 'received')).toBe('paid');
  expect(correct({ intent: 'payments', party: 'Ram Traders', direction: 'paid' }, 'Ram Traders ne kitna paisa diya').direction).toBe('received');
  expect(direction('Mohan Lal ka udhaar chuka diya humne', 'received')).toBe('paid');
  expect(direction('maine Mohan Lal se 2500 liye', 'paid')).toBe('received');
  expect(direction('Mohan Lal ko mujhe 2500 dena tha, de diya', 'received')).toBe('received');
});

test('goods that a party took are a sale, and goods that we took are a purchase', () => {
  const type = (question, wrong) => fixed('draft', { party: 'Mohan Lal', type: wrong, items: [] }, question).type;
  expect(type('Mohan Lal took 4 bags cement', 'purchase')).toBe('sale');
  expect(type('mohan lal ne 7 bag cement uthaya dukan se', 'purchase')).toBe('sale');
  expect(type('Mohan Lal 4 bag le gaye', 'purchase')).toBe('sale');
  expect(type('maine Mohan Lal se 4 bag liya', 'purchase')).toBe('purchase');
  expect(type('took 4 bags from Mohan Lal', 'purchase')).toBe('purchase');
  expect(type('Mohan Lal se 4 bag kharida', 'purchase')).toBe('purchase');
});

test('a bill number is copied from the question, and "last" must have been said', () => {
  const bill = (question, model, previous) => fixed('bill_task', { action: 'send', bill: model }, question, previous).bill;
  expect(bill('26-27/6 ka pdf nikal do', 'last')).toBe('26-27/6');
  expect(bill('26-27/7 bill bhejo', '26-7')).toBe('26-27/7');
  expect(bill('Print Anita bill', 'last')).toBe('');
  expect(fixed('record_payment', { bill: '26-27/11', date: '26-27/11' }, '26-27/11 ka paisa mil gaya')).toMatchObject({ bill: '26-27/11', date: '' });
  expect(bill('send the last bill', 'last')).toBe('last');
  expect(bill('ise bhej do', 'last')).toBe('last');
  expect(bill('whatsapp karo', 'last', { intent: 'bill', number: 'last' })).toBe('last');
  const draft = { intent: 'draft', party: 'Ram' };
  expect(bill('isko abhi whatsapp kar do', 'last', draft)).toBe('not saved');
  expect(bill('whatsapp kar do', '', draft)).toBe('not saved');
  expect(bill('send the last bill', 'last', draft)).toBe('last');
  expect(bill('send bill 12', '12', draft)).toBe('12');
  expect(run('bill_task', { action: 'send', bill: 'not saved' }, 'send it')).toEqual({ reply: expect.stringMatching(/^Save the bill above first\./), asked: true });
});

test('a bare answer goes with the task that asked for it', () => {
  const sale = { intent: 'draft', ...DEFAULTS.draft, party: '', items: [item('cement', 10, 400)] };
  expect(fixed('add_party', { name: 'Ramesh Kumar' }, 'ramesh kumar', sale)).toMatchObject({ intent: 'draft', party: 'Ramesh Kumar', items: sale.items });
  expect(fixed('add_party', { name: 'Ramesh Kumar' }, 'add party ramesh kumar', sale).intent).toBe('add_party');
  const paid = { intent: 'record_payment', ...DEFAULTS.record_payment, direction: 'paid', party: 'Krishna Steel' };
  expect(fixed('record_payment', { party: 'Krishna Steel', amount: 4500 }, '4500', paid)).toMatchObject({ direction: 'paid', amount: 4500 });
  expect(fixed('record_payment', { amount: 4000 }, '4000 cash', { intent: 'payments', party: 'Ram' })).toMatchObject({ party: 'Ram' });
});

test('help gives short steps and a button to the page', () => {
  expect(run('help', { topic: 'design' }, 'how do I add my logo')).toMatchObject({ reply: expect.stringMatching(/^Add your logo or change how bills look:\n1\. /), card: { kind: 'link', to: '/bill-design', label: 'Open Bill design' } });
  expect(run('help', { topic: 'backup' }, 'backup kaise lete hai').reply).toContain('Save protected backup dabaiye');
});

test('Hindi is answered in Hindi, and English with a Hindi-looking name in English', () => {
  const reply = (question) => run('bill_task', { action: 'send', bill: 'not saved' }, question).reply;
  for (const question of ['isko whatsapp kar do', 'Suresh ne 500 diya', 'bill bhejo']) expect(reply(question)).toMatch(/^Pehle/);
  for (const question of ['send it to Diya', 'What is due, and what do I do', 'send the bill']) expect(reply(question)).toMatch(/^Save/);
});

const bill = (question, values) => run('draft', { party: 'Mohan Lal', items: [item('cement', 10, 400)], ...values }, question);

test('a payment or a discount inside a bill sentence is pointed out, even when its number is on the bill', () => {
  expect(bill('Sold 10 bags cement to Mohan Lal at 400, he paid 4000').reply).toContain('The payment is not on this bill.');
  expect(bill('Mohan Lal ko 10 cement 400 mein diya aur 4000 de diye').reply).toContain('Payment is bill mein nahi hai.');
  expect(bill('Sold 10 bags cement to Mohan Lal at 400, 10% discount').reply).toContain('The discount is not on this bill.');
  expect(bill('Sold 10 bags cement to Mohan Lal at 400').reply).toMatch(/click Save bill\.$/);
  expect(bill('Mohan Lal ko 10 bag cement diye 400 mein').reply).toMatch(/Save bill dabaiye\.$/);
});

test('a price that includes GST is not taxed in silence', () => {
  const { reply } = run('draft', { party: 'Mohan Lal', items: [item('tiles', 5, 500)] }, 'Sold 5 tiles to Mohan Lal at 500 including GST');
  expect(reply).toContain('GST is added on top of the price you gave.');
});

test('another unit than the saved one is asked about', () => {
  expect(() => bill('sold 10 kg cement to Mohan Lal at 400')).not.toThrow();
  expect(bill('sold 10 kg cement to Mohan Lal at 400')).toEqual({ reply: 'Cement is saved in bag, not kg. How many bag is it?', asked: true });
  expect(bill('sold 10 bags of cement to Mohan Lal at 400').card.kind).toBe('bill');
});

test('returned goods do not become a purchase', () => {
  expect(bill('Mohan Lal returned 10 bags cement at 400', { type: 'purchase' }).card).toBeUndefined();
});

test('"kal" about the payment does not move the date of the bill', () => {
  const { card } = bill('Mohan Lal ko 10 cement 400 mein diya, kal paise dega', { date: 'kal', due: 'kal' });
  expect(card.draft).toMatchObject({ orderDate: '2026-12-29', dueDate: '2026-12-30' });
});

test('a payment uses the method of its own sentence and names what it leaves out', () => {
  const said = 'Ram Traders paid 500 by UPI\nMohan Lal paid 300 cash';
  const pay = (question, values, all = question) => run('record_payment', values, question, all);
  expect(pay('Mohan Lal paid 300', { party: 'Mohan Lal', amount: 300 }, said).card?.payment.method).toBe('cash');
  expect(pay('Ram Traders paid 500 by UPI', { party: 'Ram Traders', amount: 500 }).card.payment.method).toBe('upi');
  expect(pay('500', { party: 'Ram Traders', amount: 500 }, 'Ram Traders paid by UPI\n500').card.payment.method).toBe('upi');
  expect(pay('Ram Traders paid 500 and Mohan Lal paid 700', { party: 'Ram Traders', amount: 500 }).reply).toContain('I did not use this number: 700.');
});

test('money for the start of a longer name is not taken for that party without asking', () => {
  ledger.saveParty({ name: 'Rajesh Kumar' });
  const { card, choices } = run('record_payment', { party: 'Raj', amount: 100 }, 'Raj paid 100');
  expect(card).toBeUndefined();
  expect(choices.map(({ label }) => label)).toContain('Rajesh Kumar');
});

test('plain words for giving and getting money decide the direction', () => {
  const direction = (question) => correct({ intent: 'record_payment', party: 'Mohan Lal', direction: 'neither' }, question).direction;
  expect(direction('I gave 6000 cash to Mohan Lal for the sand')).toBe('paid');
  expect(direction('we have paid 500 to Mohan Lal')).toBe('paid');
  expect(direction('received 500 from Mohan Lal')).toBe('received');
  expect(direction('Mohan Lal paid 500 to me')).toBe('received');
});

test('a price that the model put in the notes is pointed out', () => {
  const { reply } = run('draft', { type: 'purchase', party: 'Mohan Lal', items: [item('cement', 80)], notes: '365 wala' }, 'Mohan Lal se 80 bori cement liya 365 wala');
  expect(reply).toContain('365');
});
