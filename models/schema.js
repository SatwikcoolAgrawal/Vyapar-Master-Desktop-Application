const { sql } = require('drizzle-orm');
const { blob, check, index, integer, real, sqliteTable, text, uniqueIndex } = require('drizzle-orm/sqlite-core');

// Money is stored as whole paise so sums never drift the way REAL rupees do.
const id = () => integer('id').primaryKey({ autoIncrement: true });
const createdAt = () => text('created_at').notNull().default(sql`(datetime('now'))`);

const parties = sqliteTable('parties', {
  id: id(),
  name: text('name').notNull().unique(),
  phone: text('phone').notNull().default(''),
  address: text('address').notNull().default(''),
  gstin: text('gstin').notNull().default(''),
  state: text('state').notNull().default(''),
  createdAt: createdAt(),
});

const products = sqliteTable('products', {
  id: id(),
  name: text('name').notNull().unique(),
  unit: text('unit').notNull().default('pcs'),
  unitPricePaise: integer('unit_price_paise').notNull().default(0),
  hsn: text('hsn').notNull().default(''),
  gstRateBp: integer('gst_rate_bp').notNull().default(0),
  createdAt: createdAt(),
});

const entries = sqliteTable(
  'entries',
  {
    id: id(),
    type: text('type', { enum: ['sale', 'purchase'] }).notNull(),
    partyId: integer('party_id').notNull().references(() => parties.id, { onDelete: 'restrict' }),
    billNo: text('bill_no').notNull().default(''),
    billYear: text('bill_year').notNull().default(''),
    // The state a sale goes to, or the state a purchase comes from.
    supplyState: text('supply_state').notNull().default(''),
    // Names, addresses and GSTINs as they were when the bill was made, so a later change never rewrites it.
    issued: text('issued', { mode: 'json' }).notNull().default({}),
    interstate: integer('interstate', { mode: 'boolean' }).notNull().default(false),
    loadingChargePaise: integer('loading_charge_paise').notNull().default(0),
    taxPaise: integer('tax_paise').notNull().default(0),
    totalPaise: integer('total_paise').notNull(),
    orderDate: text('order_date').notNull(),
    dueDate: text('due_date'),
    dispatchDate: text('dispatch_date'),
    deliveryLocation: text('delivery_location').notNull().default(''),
    contactName: text('contact_name').notNull().default(''),
    contactPhone: text('contact_phone').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: createdAt(),
  },
  (table) => [
    index('entries_order_date_idx').on(table.orderDate),
    index('entries_party_idx').on(table.partyId),
    uniqueIndex('entries_sale_bill_no_idx').on(table.billYear, table.billNo).where(sql`type = 'sale' and bill_no <> ''`),
    check('entries_type_check', sql`${table.type} in ('sale', 'purchase')`),
  ],
);

// HSN code and GST rate are copied from the product, so a later change never rewrites an old bill.
const entryItems = sqliteTable(
  'entry_items',
  {
    id: id(),
    entryId: integer('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
    productId: integer('product_id').notNull().references(() => products.id, { onDelete: 'restrict' }),
    quantity: real('quantity').notNull(),
    unitPricePaise: integer('unit_price_paise').notNull(),
    hsn: text('hsn').notNull().default(''),
    gstRateBp: integer('gst_rate_bp').notNull().default(0),
    amountPaise: integer('amount_paise').notNull(),
    taxablePaise: integer('taxable_paise').notNull(),
    taxPaise: integer('tax_paise').notNull().default(0),
  },
  (table) => [
    index('entry_items_entry_idx').on(table.entryId),
    index('entry_items_product_idx').on(table.productId),
    check('entry_items_quantity_check', sql`${table.quantity} > 0`),
  ],
);

const payments = sqliteTable(
  'payments',
  {
    id: id(),
    entryId: integer('entry_id').notNull().references(() => entries.id, { onDelete: 'cascade' }),
    amountPaise: integer('amount_paise').notNull(),
    paidOn: text('paid_on').notNull(),
    method: text('method').notNull().default('cash'),
    note: text('note').notNull().default(''),
    createdAt: createdAt(),
  },
  (table) => [
    index('payments_entry_idx').on(table.entryId),
    check('payments_amount_check', sql`${table.amountPaise} > 0`),
  ],
);

const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// Words of the owner and the request that was right for them. The vector is made from the words and can be made again.
const learntRequests = sqliteTable(
  'learnt_requests',
  {
    id: id(),
    words: text('words').notNull().unique(),
    request: text('request').notNull(),
    vector: blob('vector', { mode: 'buffer' }),
    usedAt: text('used_at').notNull().default(sql`(datetime('now'))`),
  },
  (table) => [index('learnt_requests_used_idx').on(table.usedAt)],
);

const learntNames = sqliteTable(
  'learnt_names',
  {
    id: id(),
    words: text('words').notNull(),
    partyId: integer('party_id').references(() => parties.id, { onDelete: 'cascade' }),
    productId: integer('product_id').references(() => products.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('learnt_names_party_idx').on(table.words).where(sql`party_id is not null`),
    uniqueIndex('learnt_names_product_idx').on(table.words).where(sql`product_id is not null`),
    check('learnt_names_one_check', sql`(${table.partyId} is null) <> (${table.productId} is null)`),
  ],
);

// The owner's own wording of a message, with places such as {name} to fill.
const learntMessages = sqliteTable('learnt_messages', {
  id: id(),
  kind: text('kind', { enum: ['sale', 'purchase', 'reminder'] }).notNull().unique(),
  template: text('template').notNull(),
  facts: text('facts').notNull(),
});

module.exports = { parties, products, entries, entryItems, payments, settings, learntRequests, learntNames, learntMessages };
