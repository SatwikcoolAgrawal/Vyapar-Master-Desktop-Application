const { and, asc, desc, eq, gte, inArray, lte, or, sql } = require('drizzle-orm');
const { billLabel, billTotals, canChargeGst, financialYear, isInterstate, stateTaxName } = require('./bill.mjs');
const { entries, entryItems, parties, payments, products, settings } = require('./schema');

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

const productLabel = ([first, ...more]) => (more.length ? `${first.productName} + ${more.length} more` : (first?.productName ?? ''));

const escapeLike = (value) => value.replace(/[\\%_]/g, '\\$&');

function translateConstraint(error, messages) {
  const code = error.code ?? error.cause?.code ?? '';
  const kind = Object.keys(messages).find((key) => code.startsWith(`SQLITE_CONSTRAINT_${key}`));
  return kind ? new Error(messages[kind], { cause: error }) : error;
}

const PARTY_EXISTS = 'A party with this name already exists';

function createLedger(db, learnt) {
  const entryColumns = {
    id: entries.id,
    type: entries.type,
    partyId: entries.partyId,
    partyName: parties.name,
    partyPhone: parties.phone,
    partyAddress: parties.address,
    supplyState: entries.supplyState,
    issued: entries.issued,
    billNo: entries.billNo,
    interstate: entries.interstate,
    loadingChargePaise: entries.loadingChargePaise,
    taxPaise: entries.taxPaise,
    totalPaise: entries.totalPaise,
    orderDate: entries.orderDate,
    dueDate: entries.dueDate,
    dispatchDate: entries.dispatchDate,
    deliveryLocation: entries.deliveryLocation,
    contactName: entries.contactName,
    contactPhone: entries.contactPhone,
    notes: entries.notes,
    createdAt: entries.createdAt,
    paidPaise: sql`${paid}`.mapWith(Number).as('paid_paise'),
    balancePaise: balance.mapWith(Number).as('balance_paise'),
  };

  const selectEntries = () => db.select(entryColumns).from(entries).innerJoin(parties, eq(entries.partyId, parties.id));

  function itemsByEntry(where) {
    const rows = db
      .select({
        entryId: entryItems.entryId,
        productId: entryItems.productId,
        productName: products.name,
        unit: products.unit,
        hsn: entryItems.hsn,
        productHsn: products.hsn,
        quantity: entryItems.quantity,
        unitPricePaise: entryItems.unitPricePaise,
        gstRateBp: entryItems.gstRateBp,
        amountPaise: entryItems.amountPaise,
        taxablePaise: entryItems.taxablePaise,
        taxPaise: entryItems.taxPaise,
      })
      .from(entryItems)
      .innerJoin(products, eq(entryItems.productId, products.id))
      .innerJoin(entries, eq(entryItems.entryId, entries.id))
      .where(where)
      .orderBy(asc(entryItems.id))
      .all();
    const items = Map.groupBy(rows, (row) => row.entryId);
    return (id) => (items.get(id) ?? []).map(({ entryId, productHsn, ...item }) => ({ ...item, ...(!item.hsn && productHsn && { newHsn: productHsn }) }));
  }

  const describe = (row, items) => ({ ...row, label: billLabel(row), items, productName: productLabel(items), status: statusOf(row) });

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

  // "Sunil Shah" and "sunil shah" would be two accounts for one person.
  function saveNamed(table, input, message) {
    const rows = db.select({ id: table.id, name: table.name }).from(table).all();
    const isNewName = rows.find(({ id }) => id === input.id)?.name !== input.name;
    if (isNewName && rows.some(({ id, name }) => id !== input.id && name.toLowerCase() === input.name.toLowerCase())) throw new Error(message);
    const row = save(table, input, { UNIQUE: message });
    if (isNewName) learnt.forgetNamesLike(table === parties ? 'party' : 'product', row.name, row.id);
    return row;
  }

  function remove(table, id, message) {
    try {
      const row = db.delete(table).where(eq(table.id, id)).returning().get();
      if (row?.name) learnt.forgetMentions(row.name);
      return Boolean(row);
    } catch (error) {
      throw translateConstraint(error, { FOREIGNKEY: message, TRIGGER: message });
    }
  }

  function currentDetails(party) {
    const { businessName = '', businessAddress = '', businessPhone = '', businessGstin = '', businessState = '', gstScheme = 'regular' } = getSettings();
    return { partyName: party.name, partyAddress: party.address, partyGstin: party.gstin, businessName, businessAddress, businessPhone, businessGstin, businessState, gstScheme };
  }

  function getEntry(id) {
    const row = selectEntries().where(eq(entries.id, id)).get();
    if (!row) throw new Error('This bill no longer exists');
    const history = db.select().from(payments).where(eq(payments.entryId, id)).orderBy(asc(payments.paidOn), asc(payments.id)).all();
    const items = itemsByEntry(eq(entries.id, id))(id);
    const now = currentDetails(db.select().from(parties).where(eq(parties.id, row.partyId)).get());
    const outdated = row.type === 'sale' && (Object.keys(now).some((key) => now[key] !== row.issued[key]) || items.some((item) => item.newHsn));
    return { ...describe(row, items), outdated, payments: history };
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
            sql`exists (select 1 from entry_items join products on products.id = entry_items.product_id where entry_items.entry_id = entries.id and products.name like ${pattern} escape '\\')`,
            sql`${entries.billNo} like ${pattern} escape '\\'`,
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
      .where(where)
      .get();
    const itemsOf = itemsByEntry(inArray(entries.id, rows.map((row) => row.id)));
    return { rows: rows.map((row) => describe(row, itemsOf(row.id))), ...summary };
  }

  const lastNumberKey = (year) => `lastBillNo:${year}`;
  const runningNumber = (billNo, year) => (billNo.startsWith(`${year}/`) && /^\d{1,9}$/.test(billNo.slice(year.length + 1)) ? Number(billNo.slice(year.length + 1)) : 0);

  // The highest number is remembered, because the party may already have a bill that was deleted here.
  function nextBillNo(year) {
    const used = db.select({ billNo: entries.billNo }).from(entries).where(and(eq(entries.type, 'sale'), eq(entries.billYear, year))).all();
    const highest = used.reduce((max, { billNo }) => Math.max(max, runningNumber(billNo, year)), Number(getSettings()[lastNumberKey(year)] ?? 0));
    return `${year}/${highest + 1}`;
  }

  function rememberBillNo(billNo, year) {
    const number = runningNumber(billNo, year);
    if (number > Number(getSettings()[lastNumberKey(year)] ?? 0)) saveSettings({ [lastNumberKey(year)]: String(number) });
  }

  function priceOf({ type, items, loadingChargePaise, supplyState }, party, issued) {
    const state = supplyState || party.state || issued.businessState;
    const interstate = isInterstate(issued.businessState, state);
    return { supplyState: state, interstate, ...billTotals({ items, loadingChargePaise, interstate }) };
  }

  function saveEntry({ items, refreshDetails = false, ...input }) {
    return db.transaction(() => {
      const party = db.select().from(parties).where(eq(parties.id, input.partyId)).get();
      const chosen = new Map(db.select().from(products).where(inArray(products.id, items.map((item) => item.productId))).all().map((row) => [row.id, row]));
      if (!party || items.some((item) => !chosen.has(item.productId))) throw new Error('Choose a party and a product that exist');
      const current = input.id && getEntry(input.id);
      const sameDeal = current && current.type === input.type && current.partyId === input.partyId;
      const issued = sameDeal && !refreshDetails ? current.issued : currentDetails(party);
      const { supplyState, interstate, lines, taxPaise, totalPaise } = priceOf({ ...input, items }, party, issued);
      if (input.type === 'sale' && !canChargeGst(issued) && items.some((item) => item.gstRateBp)) {
        throw new Error(
          issued.businessGstin ? 'A business in the composition scheme cannot charge GST on a sale' : 'Add your GSTIN in Business details before you charge GST on a sale',
        );
      }
      if (current) {
        if (current.paidPaise > totalPaise) throw new Error('The new total is less than what has already been paid');
        if (current.paidPaise > 0 && !sameDeal) {
          throw new Error('This bill has payments. Remove them before changing the party or switching between sale and purchase.');
        }
      }
      // A purchase holds the supplier's number, so it never becomes our own number or the other way round.
      let billNo = current && current.type !== input.type && input.billNo === current.billNo ? '' : input.billNo;
      // An old bill without a number stays that way, because the party may already have it as "#12".
      if (!billNo && input.type === 'sale') billNo = current?.type === 'sale' ? current.billNo : nextBillNo(financialYear(input.orderDate));
      // A running number belongs to the year written in it, even when the bill has another date.
      const billYear = /^(\d\d-\d\d)\/\d+$/.exec(billNo)?.[1] ?? financialYear(input.orderDate);
      const values = { ...input, billNo, billYear, supplyState, issued, interstate, taxPaise, totalPaise };
      const row = save(entries, values, { UNIQUE: `Another sale already has the bill number ${billNo}` });
      if (input.type === 'sale') rememberBillNo(billNo, billYear);
      db.delete(entryItems).where(eq(entryItems.entryId, row.id)).run();
      const rows = items.map(({ productId, quantity, unitPricePaise, gstRateBp }, index) => {
        const { hsn } = (!refreshDetails && current?.items.find((item) => item.productId === productId)) || {};
        return { entryId: row.id, productId, quantity, unitPricePaise, gstRateBp, hsn: hsn || chosen.get(productId).hsn, ...lines[index] };
      });
      db.insert(entryItems).values(rows).run();
      return getEntry(row.id);
    });
  }

  // What createEntry would save, with the usual GST rates. Nothing is written.
  function previewEntry({ totalPaise: _, ...input }) {
    const party = input.partyId ? db.select().from(parties).where(eq(parties.id, input.partyId)).get() : { name: input.partyName, address: '', gstin: '', state: '' };
    if (!party) throw new Error('This party no longer exists');
    const issued = currentDetails(party);
    // Only a registered seller charges GST: the business on a sale, the party on a purchase.
    const chargesGst = input.type === 'sale' ? canChargeGst(issued) : Boolean(party.gstin);
    const saved = new Map(db.select().from(products).all().map((row) => [row.id, row]));
    const items = input.items.map((item) => {
      const found = saved.get(item.productId);
      if (item.productId && !found) throw new Error('This product no longer exists');
      return {
        ...item,
        productName: found?.name ?? item.productName,
        unit: found?.unit ?? item.unit,
        unitPricePaise: item.unitPricePaise || (found?.unitPricePaise ?? 0),
        gstRateBp: (chargesGst && found?.gstRateBp) || 0,
      };
    });
    const { interstate, lines, taxPaise, totalPaise } = priceOf({ ...input, items }, party, issued);
    // What this party paid the last time, when that is neither the saved rate nor the one on the card.
    const lastRates = items.map(({ productId, unitPricePaise }) => {
      const last = input.partyId && productId && lastRate(input.type, input.partyId, productId);
      return last && last !== saved.get(productId).unitPricePaise && last !== unitPricePaise ? last : null;
    });
    return { draft: { ...input, partyName: party.name, items, totalPaise }, amounts: lines.map((line) => line.amountPaise), taxPaise, taxName: interstate ? 'IGST' : `CGST and ${stateTaxName(issued.businessState)}`, lastRates };
  }

  const lastRate = (type, partyId, productId) =>
    db
      .select({ unitPricePaise: entryItems.unitPricePaise })
      .from(entryItems)
      .innerJoin(entries, eq(entryItems.entryId, entries.id))
      .where(and(eq(entries.type, type), eq(entries.partyId, partyId), eq(entryItems.productId, productId)))
      .orderBy(desc(entries.orderDate), desc(entries.id), desc(entryItems.id))
      .limit(1)
      .get()?.unitPricePaise;

  // Adds the party and the products that are new, and saves the bill. All of it is saved or nothing.
  function createEntry({ partyId, partyName, items, totalPaise, ...input }) {
    return db.transaction(() => {
      const party = partyId ?? saveNamed(parties, { name: partyName }, PARTY_EXISTS).id;
      const added = new Map();
      const productOf = ({ productId, productName, unit, unitPricePaise }) => {
        const key = productName.toLowerCase();
        if (!productId && !added.has(key)) added.set(key, saveProduct({ name: productName, unit, unitPricePaise }).id);
        return productId ?? added.get(key);
      };
      const lines = items.map((item) => ({ productId: productOf(item), quantity: item.quantity, unitPricePaise: item.unitPricePaise, gstRateBp: item.gstRateBp }));
      const entry = saveEntry({ ...input, billNo: '', partyId: party, items: lines });
      if (entry.totalPaise !== totalPaise) throw new Error('The total is not the one you saw, because something was changed since. Ask for the bill again.');
      return entry;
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

  // The oldest bills are paid first, unless one bill is named.
  function splitPayment({ partyId, type, entryId, amountPaise }) {
    const open = selectEntries()
      .where(and(eq(entries.partyId, partyId), eq(entries.type, type), entryId && eq(entries.id, entryId), statusFilters.pending()))
      .orderBy(asc(entries.orderDate), asc(entries.id))
      .all();
    let left = amountPaise;
    const parts = [];
    for (const row of open) {
      if (!left) break;
      const part = Math.min(left, row.balancePaise);
      parts.push({ entryId: row.id, label: billLabel(row), amountPaise: part });
      left -= part;
    }
    if (left) throw new Error('The amount is more than what is due');
    return parts;
  }

  function settle({ paidOn, method, note, ...input }) {
    return db.transaction(() => {
      const parts = splitPayment(input);
      db.insert(payments).values(parts.map(({ entryId, amountPaise }) => ({ entryId, amountPaise, paidOn, method, note }))).run();
      return parts;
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
    if (current && current.unit !== input.unit && db.select({ id: entryItems.id }).from(entryItems).where(eq(entryItems.productId, input.id)).limit(1).get()) {
      throw new Error('This product is used in bills, so its unit cannot change. Add a new product instead.');
    }
    return saveNamed(products, input, 'A product with this name already exists');
  }

  const listParties = () =>
    db
      .select({
        id: parties.id,
        name: parties.name,
        phone: parties.phone,
        address: parties.address,
        gstin: parties.gstin,
        state: parties.state,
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
    const itemsOf = itemsByEntry(eq(entries.partyId, id));
    const rows = db
      .select({ id: entries.id, date: entries.orderDate, type: entries.type, billNo: entries.billNo, totalPaise: entries.totalPaise })
      .from(entries)
      .where(eq(entries.partyId, id))
      .all();
    const labels = new Map(rows.map((row) => [row.id, billLabel(row)]));
    const bills = rows.map((row) => ({
      date: row.date,
      entryId: row.id,
      kind: row.type,
      description: productLabel(itemsOf(row.id)),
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
      .map((line) => ({ ...line, label: labels.get(line.entryId), balancePaise: (running += line.amountPaise) }));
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

  const salesBetween = ({ from, to }) => and(eq(entries.type, 'sale'), gte(entries.orderDate, from), lte(entries.orderDate, to));

  const topParties = (range) =>
    db
      .select({ id: parties.id, name: parties.name, totalPaise: sql`sum(${entries.totalPaise})`.mapWith(Number) })
      .from(entries)
      .innerJoin(parties, eq(entries.partyId, parties.id))
      .where(salesBetween(range))
      .groupBy(parties.id)
      .orderBy(desc(sql`sum(${entries.totalPaise})`))
      .limit(5)
      .all();

  // With its share of loading and its GST, so that all products together add up to the sales total.
  const productSales = sql`sum(${entryItems.taxablePaise} + ${entryItems.taxPaise})`;
  const topProducts = (range) =>
    db
      .select({ id: products.id, name: products.name, totalPaise: productSales.mapWith(Number) })
      .from(entryItems)
      .innerJoin(entries, eq(entryItems.entryId, entries.id))
      .innerJoin(products, eq(entryItems.productId, products.id))
      .where(salesBetween(range))
      .groupBy(products.id)
      .orderBy(desc(productSales))
      .limit(5)
      .all();

  const gstBetween = ({ from, to }) => {
    const tax = (interstate) => sql`coalesce(sum(case when ${entries.interstate} = ${interstate} then ${entryItems.taxPaise} else 0 end), 0)`.mapWith(Number);
    return db
      .select({
        type: entries.type,
        gstRateBp: entryItems.gstRateBp,
        taxablePaise: sql`sum(${entryItems.taxablePaise})`.mapWith(Number),
        igstPaise: tax(1),
        // Half of this is CGST and the other half SGST.
        localTaxPaise: tax(0),
      })
      .from(entryItems)
      .innerJoin(entries, eq(entryItems.entryId, entries.id))
      .where(and(gte(entries.orderDate, from), lte(entries.orderDate, to)))
      .groupBy(entries.type, entryItems.gstRateBp)
      .orderBy(asc(entries.type), asc(entryItems.gstRateBp))
      .all();
  };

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
    topProducts: topProducts(range),
    topParties: topParties(range),
    gst: gstBetween(range),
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
    saveParty: (input) => saveNamed(parties, input, PARTY_EXISTS),
    removeParty: (id) => remove(parties, id, 'This party has bills, so it cannot be deleted'),
    listProducts: () => db.select().from(products).orderBy(asc(sql`lower(${products.name})`)).all(),
    saveProduct,
    removeProduct: (id) => remove(products, id, 'This product is used in bills, so it cannot be deleted'),
    listEntries,
    getEntry,
    saveEntry,
    removeEntry: (id) => remove(entries, id, ''),
    addPayment,
    listPayments: () => db.select().from(payments).orderBy(asc(payments.paidOn), asc(payments.id)).all(),
    previewEntry,
    createEntry,
    splitPayment,
    settle,
    removePayment,
    dashboard,
    analytics,
    getSettings,
    saveSettings,
  };
}

module.exports = { createLedger };
