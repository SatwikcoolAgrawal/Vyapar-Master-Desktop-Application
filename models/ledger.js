const { and, asc, desc, eq, gte, lte, or, sql } = require('drizzle-orm');
const { lineTotalPaise } = require('./money');
const { entries, parties, payments, products, settings } = require('./schema');

// Drizzle drops table names in single-table selects, which would rebind entries.id to payments.id here.
const paid = sql.raw('coalesce((select sum(payments.amount_paise) from payments where payments.entry_id = entries.id), 0)');
const balance = sql`(entries.total_paise - ${paid})`;
const total = (type, amount) => sql`coalesce(sum(case when ${entries.type} = ${type} then ${amount} else 0 end), 0)`;

const today = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const isOverdue = () => and(sql`${balance} > 0`, sql`${entries.dueDate} < ${today()}`);

const statusFilters = {
  paid: () => sql`${balance} <= 0`,
  unpaid: () => and(sql`${paid} = 0`, sql`${balance} > 0`),
  partial: () => and(sql`${paid} > 0`, sql`${balance} > 0`),
  pending: () => sql`${balance} > 0`,
  overdue: isOverdue,
};

const statusOf = (row) => {
  if (row.balancePaise <= 0) return 'paid';
  if (row.dueDate && row.dueDate < today()) return 'overdue';
  return row.paidPaise > 0 ? 'partial' : 'unpaid';
};

const escapeLike = (value) => value.replace(/[\\%_]/g, '\\$&');

function translateConstraint(error, messages) {
  const code = error.code ?? error.cause?.code ?? '';
  const kind = Object.keys(messages).find((key) => code.startsWith(`SQLITE_CONSTRAINT_${key}`));
  return kind ? new Error(messages[kind], { cause: error }) : error;
}

function createLedger(db) {
  const entryColumns = {
    id: entries.id,
    type: entries.type,
    partyId: entries.partyId,
    partyName: parties.name,
    partyPhone: parties.phone,
    partyAddress: parties.address,
    productId: entries.productId,
    productName: products.name,
    unit: products.unit,
    quantity: entries.quantity,
    unitPricePaise: entries.unitPricePaise,
    loadingChargePaise: entries.loadingChargePaise,
    totalPaise: entries.totalPaise,
    orderDate: entries.orderDate,
    dueDate: entries.dueDate,
    dispatchDate: entries.dispatchDate,
    deliveryLocation: entries.deliveryLocation,
    contactName: entries.contactName,
    contactPhone: entries.contactPhone,
    notes: entries.notes,
    paidPaise: sql`${paid}`.mapWith(Number).as('paid_paise'),
    balancePaise: balance.mapWith(Number).as('balance_paise'),
  };

  const selectEntries = () =>
    db
      .select(entryColumns)
      .from(entries)
      .innerJoin(parties, eq(entries.partyId, parties.id))
      .innerJoin(products, eq(entries.productId, products.id));

  const withStatus = (row) => ({ ...row, status: statusOf(row) });

  function save(table, { id, ...values }, messages) {
    try {
      const row = id
        ? db.update(table).set(values).where(eq(table.id, id)).returning().get()
        : db.insert(table).values(values).returning().get();
      if (!row) throw new Error('This record no longer exists');
      return row;
    } catch (error) {
      throw translateConstraint(error, messages);
    }
  }

  function remove(table, id, message) {
    try {
      return db.delete(table).where(eq(table.id, id)).run().changes > 0;
    } catch (error) {
      throw translateConstraint(error, { FOREIGNKEY: message, TRIGGER: message });
    }
  }

  function getEntry(id) {
    const row = selectEntries().where(eq(entries.id, id)).get();
    if (!row) throw new Error('This entry no longer exists');
    const history = db.select().from(payments).where(eq(payments.entryId, id)).orderBy(asc(payments.paidOn), asc(payments.id)).all();
    return { ...withStatus(row), payments: history };
  }

  function listEntries({ search = '', type, status, partyId, from, to, limit = 50, offset = 0 } = {}) {
    const pattern = `%${escapeLike(search)}%`;
    const where = and(
      type && eq(entries.type, type),
      partyId && eq(entries.partyId, partyId),
      from && gte(entries.orderDate, from),
      to && lte(entries.orderDate, to),
      status && statusFilters[status](),
      search
        ? or(
            sql`${parties.name} like ${pattern} escape '\\'`,
            sql`${products.name} like ${pattern} escape '\\'`,
            sql`${entries.notes} like ${pattern} escape '\\'`,
            sql`cast(${entries.id} as text) = ${search.replace(/^#/, '')}`,
          )
        : undefined,
    );
    const rows = selectEntries().where(where).orderBy(desc(entries.orderDate), desc(entries.id)).limit(limit).offset(offset).all();
    const summary = db
      .select({
        count: sql`count(*)`.mapWith(Number),
        salePaise: total('sale', entries.totalPaise).mapWith(Number),
        purchasePaise: total('purchase', entries.totalPaise).mapWith(Number),
        receivablePaise: total('sale', balance).mapWith(Number),
        payablePaise: total('purchase', balance).mapWith(Number),
      })
      .from(entries)
      .innerJoin(parties, eq(entries.partyId, parties.id))
      .innerJoin(products, eq(entries.productId, products.id))
      .where(where)
      .get();
    return { rows: rows.map(withStatus), ...summary };
  }

  function saveEntry(input) {
    const totalPaise = lineTotalPaise(input.quantity, input.unitPricePaise) + input.loadingChargePaise;
    return db.transaction((tx) => {
      if (input.id) {
        const { paidPaise } = tx
          .select({ paidPaise: sql`coalesce(sum(${payments.amountPaise}), 0)`.mapWith(Number) })
          .from(payments)
          .where(eq(payments.entryId, input.id))
          .get();
        if (paidPaise > totalPaise) throw new Error('The new total is less than what has already been paid');
        const current = getEntry(input.id);
        if (paidPaise > 0 && (current.type !== input.type || current.partyId !== input.partyId)) {
          throw new Error('This bill has payments. Remove them before changing the party or switching between sale and purchase.');
        }
      }
      const row = save(entries, { ...input, totalPaise }, { FOREIGNKEY: 'Choose a party and a product that exist' });
      return getEntry(row.id);
    });
  }

  function addPayment(input) {
    return db.transaction(() => {
      const entry = getEntry(input.entryId);
      if (input.amountPaise > entry.balancePaise) throw new Error('Payment is more than the balance due');
      db.insert(payments).values(input).run();
      return getEntry(input.entryId);
    });
  }

  function removePayment(id) {
    const row = db.delete(payments).where(eq(payments.id, id)).returning().get();
    if (!row) throw new Error('This payment no longer exists');
    return getEntry(row.entryId);
  }

  function saveProduct(input) {
    const current = input.id && db.select().from(products).where(eq(products.id, input.id)).get();
    // Bills show the unit of their product, so changing it would rewrite the quantity on every old bill.
    if (current && current.unit !== input.unit && db.select({ id: entries.id }).from(entries).where(eq(entries.productId, input.id)).limit(1).get()) {
      throw new Error('This product is used in entries, so its unit cannot change. Add a new product instead.');
    }
    return save(products, input, { UNIQUE: 'A product with this name already exists' });
  }

  const listParties = () =>
    db
      .select({
        id: parties.id,
        name: parties.name,
        phone: parties.phone,
        address: parties.address,
        receivablePaise: total('sale', balance).mapWith(Number),
        payablePaise: total('purchase', balance).mapWith(Number),
        entryCount: sql`count(${entries.id})`.mapWith(Number),
      })
      .from(parties)
      .leftJoin(entries, eq(entries.partyId, parties.id))
      .groupBy(parties.id)
      .orderBy(asc(sql`lower(${parties.name})`))
      .all();

  function partyStatement(id) {
    const party = listParties().find((row) => row.id === id);
    if (!party) throw new Error('This party no longer exists');
    const bills = db
      .select({
        date: entries.orderDate,
        entryId: entries.id,
        type: entries.type,
        productName: products.name,
        totalPaise: entries.totalPaise,
      })
      .from(entries)
      .innerJoin(products, eq(entries.productId, products.id))
      .where(eq(entries.partyId, id))
      .all()
      .map((row) => ({
        date: row.date,
        entryId: row.entryId,
        kind: row.type,
        description: row.productName,
        amountPaise: row.type === 'sale' ? row.totalPaise : -row.totalPaise,
      }));
    const receipts = db
      .select({ date: payments.paidOn, entryId: entries.id, type: entries.type, method: payments.method, amountPaise: payments.amountPaise })
      .from(payments)
      .innerJoin(entries, eq(payments.entryId, entries.id))
      .where(eq(entries.partyId, id))
      .all()
      .map((row) => ({
        date: row.date,
        entryId: row.entryId,
        kind: 'payment',
        description: row.method,
        amountPaise: row.type === 'sale' ? -row.amountPaise : row.amountPaise,
      }));
    let running = 0;
    const lines = [...bills, ...receipts]
      .sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId || (a.kind === 'payment') - (b.kind === 'payment'))
      .map((line) => ({ ...line, balancePaise: (running += line.amountPaise) }));
    return { party, lines };
  }

  const totalsBetween = ({ from, to }) =>
    db
      .select({
        salePaise: total('sale', entries.totalPaise).mapWith(Number),
        purchasePaise: total('purchase', entries.totalPaise).mapWith(Number),
        count: sql`count(*)`.mapWith(Number),
      })
      .from(entries)
      .where(and(gte(entries.orderDate, from), lte(entries.orderDate, to)))
      .get();

  const seriesBetween = ({ from, to }, bucketLength) => {
    const bucket = sql`substr(${entries.orderDate}, 1, ${sql.raw(String(bucketLength))})`;
    return db
      .select({
        period: bucket.mapWith(String).as('period'),
        salePaise: total('sale', entries.totalPaise).mapWith(Number),
        purchasePaise: total('purchase', entries.totalPaise).mapWith(Number),
      })
      .from(entries)
      .where(and(gte(entries.orderDate, from), lte(entries.orderDate, to)))
      .groupBy(bucket)
      .orderBy(asc(bucket))
      .all();
  };

  const topSales = ({ from, to }, table, foreignKey) =>
    db
      .select({
        id: table.id,
        name: table.name,
        totalPaise: sql`sum(${entries.totalPaise})`.mapWith(Number),
      })
      .from(entries)
      .innerJoin(table, eq(foreignKey, table.id))
      .where(and(eq(entries.type, 'sale'), gte(entries.orderDate, from), lte(entries.orderDate, to)))
      .groupBy(table.id)
      .orderBy(desc(sql`sum(${entries.totalPaise})`))
      .limit(5)
      .all();

  function dashboard() {
    const to = today();
    const from = `${to.slice(0, 7)}-01`;
    const outstanding = db
      .select({
        receivablePaise: total('sale', balance).mapWith(Number),
        payablePaise: total('purchase', balance).mapWith(Number),
        overdueCount: sql`coalesce(sum(case when ${isOverdue()} then 1 else 0 end), 0)`.mapWith(Number),
      })
      .from(entries)
      .get();
    return {
      month: { from, to, ...totalsBetween({ from, to }) },
      ...outstanding,
      series: seriesBetween({ from, to }, 10),
      recentSales: listEntries({ type: 'sale', limit: 5 }).rows,
      recentPurchases: listEntries({ type: 'purchase', limit: 5 }).rows,
      pending: listEntries({ status: 'pending', limit: 5 }).rows,
    };
  }

  const analytics = (range) => ({
    totals: totalsBetween(range),
    monthly: seriesBetween(range, 7),
    topProducts: topSales(range, products, entries.productId),
    topParties: topSales(range, parties, entries.partyId),
  });

  const getSettings = () => Object.fromEntries(db.select().from(settings).all().map((row) => [row.key, row.value]));

  function saveSettings(values) {
    db.transaction((tx) => {
      for (const [key, value] of Object.entries(values)) {
        tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
      }
    });
  }

  return {
    listParties,
    partyStatement,
    saveParty: (input) => save(parties, input, { UNIQUE: 'A party with this name already exists' }),
    removeParty: (id) => remove(parties, id, 'This party has entries, so it cannot be deleted'),
    listProducts: () => db.select().from(products).orderBy(asc(sql`lower(${products.name})`)).all(),
    saveProduct,
    removeProduct: (id) => remove(products, id, 'This product is used in entries, so it cannot be deleted'),
    listEntries,
    getEntry,
    saveEntry,
    removeEntry: (id) => remove(entries, id, ''),
    addPayment,
    removePayment,
    dashboard,
    analytics,
    getSettings,
    saveSettings,
  };
}

module.exports = { createLedger };
