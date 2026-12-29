const { z } = require('zod');
const { billTotals, GST_RATES_BP, isGstin, STATES } = require('./bill.mjs');

const id = z.number().int().positive();
const text = (max) => z.string().trim().max(max).default('');
const name = (label) => z.string().trim().min(1, `${label} is required`).max(120);
const phone = z
  .string()
  .trim()
  .max(20)
  .regex(/^(\+?[\d\s-]{7,})?$/, 'Enter a valid phone number')
  .default('');
const paise = z.number().int().min(0).max(1e13);
const date = z.iso.date('Enter a valid date');
// A date box turns a typed year of 26 into 0026, which would hide the entry from every report.
const recordDate = date.refine((value) => value >= '2000-01-01' && value < '2100-01-01', 'Check the year in the date');
const optionalDate = recordDate.nullish().transform((value) => value ?? null);

const gstin = z
  .string()
  .trim()
  .toUpperCase()
  .refine((value) => !value || isGstin(value), 'This GSTIN is not valid. Check it for a typing mistake.')
  .default('');

const state = z.enum(['', ...Object.keys(STATES)]).default('');

const party = z
  .object({ id: id.optional(), name: name('Party name'), phone, address: text(300), gstin, state })
  .transform((value) => (value.gstin ? { ...value, state: value.gstin.slice(0, 2) } : value));

const gstRateBp = z.number().refine((value) => GST_RATES_BP.includes(value), 'Choose a GST rate from the list').default(0);

const product = z.object({
  id: id.optional(),
  name: name('Product name'),
  unit: z.string().trim().min(1).max(20).default('pcs'),
  unitPricePaise: paise,
  hsn: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})?$/, 'An HSN code has 4, 6 or 8 digits').default(''),
  gstRateBp,
});

const entryItem = z.object({
  productId: id,
  quantity: z.number().positive('Quantity must be more than zero').max(1e9),
  unitPricePaise: paise,
  gstRateBp,
});

const dueAfterOrder = [
  (value) => !value.dueDate || value.dueDate >= value.orderDate,
  { message: 'Due date cannot be before the order date', path: ['dueDate'] },
];

const entry = z
  .object({
    id: id.optional(),
    type: z.enum(['sale', 'purchase']),
    partyId: id,
    billNo: z.string().trim().regex(/^(?=.*[A-Za-z0-9]|$)[A-Za-z0-9/-]{0,16}$/, 'A bill number has up to 16 letters, digits, / or -').default(''),
    supplyState: state,
    refreshDetails: z.boolean().default(false),
    items: z.array(entryItem).min(1, 'Add at least one product').max(100),
    loadingChargePaise: paise.default(0),
    orderDate: recordDate,
    dueDate: optionalDate,
    dispatchDate: optionalDate,
    deliveryLocation: text(300),
    contactName: text(120),
    contactPhone: phone,
    notes: text(1000),
  })
  .refine(...dueAfterOrder)
  .refine((value) => billTotals(value).totalPaise <= 1e14, { message: 'Amount is too large', path: ['items'] });

// A bill from the assistant, whose party and products may not be saved yet. They are then added with it.
const newEntry = z
  .strictObject({
    type: z.enum(['sale', 'purchase']),
    partyId: id.optional(),
    partyName: name('Party name'),
    items: z
      .array(z.strictObject({ ...entryItem.shape, productId: id.optional(), productName: name('Product name'), unit: product.shape.unit }))
      .min(1, 'Add at least one product')
      .max(100),
    loadingChargePaise: paise.default(0),
    orderDate: recordDate,
    dueDate: optionalDate,
    deliveryLocation: text(300),
    notes: text(1000),
    // What the owner saw before saving.
    totalPaise: paise.optional(),
  })
  .refine(...dueAfterOrder);

const payment = z.object({
  entryId: id,
  amountPaise: paise.min(1, 'Amount must be more than zero'),
  paidOn: recordDate,
  method: z.enum(['cash', 'upi', 'bank', 'cheque', 'other']).default('cash'),
  note: text(300),
});

// A payment for a party, which the ledger divides over its open bills.
const settlement = payment.extend({ partyId: id, type: z.enum(['sale', 'purchase']), entryId: id.optional() });

const entryFilter = z
  .object({
    search: text(120),
    type: z.enum(['sale', 'purchase']).optional(),
    status: z.enum(['paid', 'partial', 'unpaid', 'overdue', 'pending']).optional(),
    partyId: id.optional(),
    from: date.optional(),
    to: date.optional(),
    limit: z.number().int().min(1).max(200).default(50),
    offset: z.number().int().min(0).default(0),
  })
  .prefault({});

const range = z.object({ from: date, to: date });
const period = z.strictObject({ from: recordDate, to: recordDate }).refine(({ from, to }) => from <= to, 'The period ends before it starts');

// Longer messages are not kept, because an example that long would crowd the question out.
const MAX_LEARNT_WORDS = 300;
const learntWords = z.string().transform((value) => value.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(4000));

// What the window reports after the owner clicked a button on an answer.
const learnt = z.strictObject({
  words: learntWords,
  wrong: learntWords.optional(),
  request: z.string().max(4000),
  // The card as it was saved, with what the owner changed on it.
  saved: z
    .discriminatedUnion('kind', [
      z.object({
        kind: z.literal('bill'),
        type: z.enum(['sale', 'purchase']),
        items: z.array(z.object({ productName: name('Product name'), quantity: z.number().positive().max(1e9), unitPricePaise: paise })).min(1).max(100),
        loadingChargePaise: paise.default(0),
      }),
      z.object({ kind: z.literal('payment'), type: z.enum(['sale', 'purchase']), amountPaise: paise }),
    ])
    .optional(),
  picked: z.array(z.object({ kind: z.enum(['party', 'product']), words: z.string().trim().min(1).max(120), id })).max(20).optional(),
});

const learntItem = z.object({ kind: z.enum(['request', 'name', 'message']), id });

module.exports = { MAX_LEARNT_WORDS, learnt, learntItem, learntWords, z, id, gstin, state, party, product, entry, newEntry, payment, settlement, entryFilter, period, range };
