import { expect, test, vi } from 'vitest';
import { amountInWords, billHtml, fileNameOf } from '../electron/bills';

vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, session: {} }));

const business = { businessName: 'Shree Stores', businessAddress: '14 Main Road', businessPhone: '98290 12345', businessGstin: '' };
const sale = {
  id: 5, type: 'sale', partyName: 'Ram Traders', partyPhone: '98765 43210', partyAddress: 'Ajmer', billNo: '', supplyState: '',
  issued: { ...business, partyName: 'Ram Traders', partyAddress: 'Ajmer', partyGstin: '', businessState: '', gstScheme: 'regular' },
  items: [{ productName: 'Feruza', unit: 'kg', hsn: '', quantity: 2.5, unitPricePaise: 10010, gstRateBp: 0, amountPaise: 25025, taxablePaise: 25525, taxPaise: 0 }],
  interstate: false, taxPaise: 0, loadingChargePaise: 500, totalPaise: 25525, paidPaise: 5525, balancePaise: 20000, orderDate: '2026-01-10', dueDate: '2026-01-20',
  dispatchDate: '2026-01-11', deliveryLocation: 'Plot 22', contactName: 'Suresh', contactPhone: '98280 11223', notes: 'Bad payer',
  payments: [{ id: 1, paidOn: '2026-01-12', method: 'upi', amountPaise: 5525, note: 'Private remark' }],
};
const body = (html) => html.slice(html.indexOf('<body '));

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
  expect(html).not.toMatch(/Bad payer|Private remark|tax invoice|GST|HSN|signatory/i);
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
  const fields = ['partyPhone', 'billNo', 'deliveryLocation', 'contactName', 'contactPhone'];
  const issued = Object.fromEntries(Object.keys(sale.issued).map((key) => [key, attack]));
  const items = [{ ...sale.items[0], productName: attack, unit: attack, hsn: attack }];
  const hostile = { ...sale, ...Object.fromEntries(fields.map((key) => [key, attack])), items, issued, payments: [{ ...sale.payments[0], method: attack }] };
  const html = billHtml(hostile, { businessName: attack, businessAddress: attack, businessPhone: attack, businessGstin: attack });
  expect(html).not.toContain('<img');
  expect(body(html).match(/&lt;img/g)).toHaveLength(fields.length + 12);
  expect(html).toContain('&quot;a()&quot;&gt;&#39;&amp;');
});

test('missing details leave no empty labels', () => {
  const bare = {
    ...sale, partyPhone: '', partyAddress: '', issued: { partyName: 'Ram Traders' }, dueDate: null, dispatchDate: null, deliveryLocation: '', contactName: '', contactPhone: '', payments: [], paidPaise: 0, balancePaise: 25525,
  };
  const html = body(billHtml(bare, { businessName: '', businessAddress: '', businessPhone: '', businessGstin: '' }));
  expect(html).not.toMatch(/Phone|Deliver to|Contact|Dispatch|Payment due|Payments|<h1>|<p><\/p>|undefined|null/);
  expect(body(billHtml({ ...sale, balancePaise: 0 }, business))).toContain('Paid in full');
});

const registered = { ...sale.issued, businessGstin: '08ABCDE1234F1Z7', businessState: '08' };
const taxed = {
  ...sale, billNo: '25-26/7', issued: { ...registered, partyGstin: '27AAPFU0939F1ZV' }, supplyState: '27', interstate: true, taxPaise: 15066, totalPaise: 106066, paidPaise: 0, balancePaise: 106066, payments: [], loadingChargePaise: 1000,
  items: [
    { productName: 'Cement', unit: 'bag', hsn: '2523', quantity: 2, unitPricePaise: 40000, gstRateBp: 1800, amountPaise: 80000, taxablePaise: 80889, taxPaise: 14560 },
    { productName: 'Bricks', unit: 'pcs', hsn: '6901', quantity: 10, unitPricePaise: 1000, gstRateBp: 500, amountPaise: 10000, taxablePaise: 10111, taxPaise: 506 },
  ],
};

test('a sale with GST is a tax invoice with every product, its HSN code and the tax by rate', () => {
  const html = billHtml(taxed, {});
  for (const part of [
    '<strong>Tax invoice</strong>No. 25-26/7', 'GSTIN: 08ABCDE1234F1Z7', 'GSTIN: 27AAPFU0939F1ZV', 'Place of supply: Maharashtra (27)', 'Cement<small>HSN 2523</small>',
    '10 pcs', '18%', '₹808.89', '₹145.60', '5%', '₹101.11', '₹5.06', '<dt>Amount</dt><dd>₹900.00</dd>', '<dt>IGST</dt><dd>₹150.66</dd>', 'reverse charge: No', 'For Shree Stores', 'Invoice date', 'Original for recipient',
  ]) {
    expect(html).toContain(part);
  }
  expect(html).not.toContain('CGST');
  expect(fileNameOf(taxed)).toBe('Tax-invoice-25-26-7.pdf');
  const local = billHtml({ ...taxed, interstate: false, supplyState: '08' }, {});
  expect(local).toContain('<dt>CGST</dt><dd>₹75.33</dd>');
  expect(local).toContain('<dt>SGST</dt><dd>₹75.33</dd>');
  expect(local).toContain('Place of supply: Rajasthan (08)');
});

test('a registered seller gives a bill of supply when nothing carries GST', () => {
  const exempt = { ...sale, issued: registered };
  expect(billHtml(exempt, {})).toContain('<strong>Bill of supply</strong>');
  expect(billHtml(exempt, {})).toContain('Authorised signatory');
  expect(billHtml(exempt, {})).not.toMatch(/reverse charge|Composition/);
  expect(fileNameOf(exempt)).toBe('Bill-of-supply-5.pdf');
  expect(billHtml({ ...exempt, type: 'purchase' }, {})).toContain('<strong>Purchase order</strong>');
  expect(billHtml({ ...exempt, issued: { ...registered, gstScheme: 'composition' } }, {})).toContain('Composition taxable person, not eligible to collect tax on supplies');
  const chandigarh = billHtml({ ...taxed, interstate: false, issued: { ...taxed.issued, businessState: '04' } }, {});
  expect(chandigarh).toContain('<dt>UTGST</dt>');
  expect(chandigarh).not.toContain('SGST<');
});

test('an old bill prints the details it was made with, not today\'s', () => {
  const html = billHtml({ ...taxed, partyName: 'New Name', partyAddress: 'New address' }, { ...business, businessName: 'Renamed', businessGstin: 'NEWGSTIN' });
  expect(html).toContain('Ram Traders');
  expect(html).not.toMatch(/New Name|New address|Renamed|NEWGSTIN/);
  // A bill from before registration must not turn into a bill of supply.
  expect(billHtml(sale, { ...business, businessGstin: 'NEWGSTIN' })).toContain('<strong>Bill</strong>');
});

test('only an unpaid sale shows how to pay', () => {
  const paying = { ...business, upiId: 'shree@bank', bankName: '<b>SBI</b>', bankAccount: '123456789012', bankIfsc: 'SBIN0001234' };
  const html = billHtml(sale, paying);
  expect(html).toContain('<p>UPI: shree@bank</p><p>&lt;b&gt;SBI&lt;/b&gt;, Account 123456789012, IFSC SBIN0001234</p>');
  for (const entry of [{ ...sale, type: 'purchase' }, { ...sale, balancePaise: 0 }]) expect(billHtml(entry, paying)).not.toContain('Pay to');
  expect(billHtml(sale, business)).not.toContain('Pay to');
});
