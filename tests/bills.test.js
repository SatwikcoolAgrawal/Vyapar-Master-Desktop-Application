import { expect, test, vi } from 'vitest';
import { amountInWords, billHtml, fileNameOf } from '../electron/bills';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, session: {} }));

const business = { businessName: 'Shree Stores', businessAddress: '14 Main Road', businessPhone: '98290 12345' };
const sale = {
  id: 5, type: 'sale', partyName: 'Ram Traders', partyPhone: '98765 43210', partyAddress: 'Ajmer', productName: 'Feruza', unit: 'kg', quantity: 2.5,
  unitPricePaise: 10010, loadingChargePaise: 500, totalPaise: 25525, paidPaise: 5525, balancePaise: 20000, orderDate: '2026-01-10', dueDate: '2026-01-20',
  dispatchDate: '2026-01-11', deliveryLocation: 'Plot 22', contactName: 'Suresh', contactPhone: '98280 11223', notes: 'Bad payer',
  payments: [{ id: 1, paidOn: '2026-01-12', method: 'upi', amountPaise: 5525, note: 'Private remark' }],
};
const body = (html) => html.slice(html.indexOf('<body>'));

test.each([
  [0, 'Rupees zero only'],
  [50, 'Rupees zero and fifty paise only'],
  [100, 'Rupees one only'],
  [11500, 'Rupees one hundred fifteen only'],
  [9999900, 'Rupees ninety-nine thousand nine hundred ninety-nine only'],
  [10000000, 'Rupees one lakh only'],
  [12345678090, 'Rupees twelve crore thirty-four lakh fifty-six thousand seven hundred eighty and ninety paise only'],
  [1234567890, 'Rupees one crore twenty-three lakh forty-five thousand six hundred seventy-eight and ninety paise only'],
  [100000000000000, 'Rupees one lakh crore only'],
])('%i paise in words', (paise, words) => {
  expect(amountInWords(paise)).toBe(words);
});

test('a sale is a bill with every figure, and private notes stay out', () => {
  const html = billHtml(sale, business);
  for (const part of [
    'Shree Stores', '14 Main Road', 'Bill to', 'Ram Traders', 'Ajmer', 'Plot 22', 'Contact: Suresh', '10 Jan 2026', '11 Jan 2026', '20 Jan 2026', 'Feruza', '2.5 kg',
    '₹100.10', '₹250.25', '₹5.00', '₹255.25', 'two hundred fifty-five and twenty-five paise', 'Payments received', '12 Jan 2026', 'UPI', '₹55.25', '₹200.00',
  ]) {
    expect(html).toContain(part);
  }
  expect(html).not.toMatch(/Bad payer|Private remark|tax invoice/i);
  expect(fileNameOf(sale)).toBe('Bill-5.pdf');
});

test('a purchase is an order to the supplier', () => {
  const purchase = { ...sale, type: 'purchase' };
  const html = billHtml(purchase, business);
  expect(html).toContain('<strong>Purchase order</strong>');
  expect(html).toContain('Supplier');
  expect(html).toContain('Payments made');
  expect(html).not.toContain('Bill to');
  expect(fileNameOf(purchase)).toBe('Purchase-order-5.pdf');
});

test('text from the ledger and settings cannot become markup', () => {
  const attack = '<img src=x onerror="a()">\'&';
  const fields = ['partyName', 'partyPhone', 'partyAddress', 'productName', 'unit', 'deliveryLocation', 'contactName', 'contactPhone'];
  const hostile = { ...sale, ...Object.fromEntries(fields.map((key) => [key, attack])), payments: [{ ...sale.payments[0], method: attack }] };
  const html = billHtml(hostile, { businessName: attack, businessAddress: attack, businessPhone: attack });
  expect(html).not.toContain('<img');
  expect(body(html).match(/&lt;img/g)).toHaveLength(fields.length + 4);
  expect(html).toContain('&quot;a()&quot;&gt;&#39;&amp;');
});

test('missing details leave no empty labels', () => {
  const bare = {
    ...sale, partyPhone: '', partyAddress: '', dueDate: null, dispatchDate: null, deliveryLocation: '', contactName: '', contactPhone: '', payments: [], paidPaise: 0, balancePaise: 25525,
  };
  const html = body(billHtml(bare, { businessName: '', businessAddress: '', businessPhone: '' }));
  expect(html).not.toMatch(/Phone|Deliver to|Contact|Dispatch|Payment due|Payments|<h1>|<p><\/p>|undefined|null/);
  expect(body(billHtml({ ...sale, balancePaise: 0 }, business))).toContain('Paid in full');
});
