const { z } = require('zod');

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

const party = z.object({ id: id.optional(), name: name('Party name'), phone, address: text(300) });

const product = z.object({
  id: id.optional(),
  name: name('Product name'),
  unit: z.string().trim().min(1).max(20).default('pcs'),
  unitPricePaise: paise,
});

const entry = z
  .object({
    id: id.optional(),
    type: z.enum(['sale', 'purchase']),
    partyId: id,
    productId: id,
    quantity: z.number().positive('Quantity must be more than zero').max(1e9),
    unitPricePaise: paise,
    loadingChargePaise: paise.default(0),
    orderDate: recordDate,
    dueDate: optionalDate,
    dispatchDate: optionalDate,
    deliveryLocation: text(300),
    contactName: text(120),
    contactPhone: phone,
    notes: text(1000),
  })
  .refine((value) => !value.dueDate || value.dueDate >= value.orderDate, {
    message: 'Due date cannot be before the order date',
    path: ['dueDate'],
  })
  .refine((value) => Number.isSafeInteger(Math.round(value.quantity * value.unitPricePaise)), {
    message: 'Amount is too large',
    path: ['quantity'],
  });

const payment = z.object({
  entryId: id,
  amountPaise: paise.min(1, 'Amount must be more than zero'),
  paidOn: recordDate,
  method: z.enum(['cash', 'upi', 'bank', 'cheque', 'other']).default('cash'),
  note: text(300),
});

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

module.exports = { z, id, party, product, entry, payment, entryFilter, range };
