const { and, asc, eq, gte, lte } = require('drizzle-orm');
const { SIX_DIGITS_ABOVE_PAISE, buildReturn, returnPeriod } = require('./gstr1');
const { entries, entryItems, parties, payments, products, settings } = require('./schema');

const DAY_MS = 86400000;
const AGE_ENDS = [0, 30, 60, 90];
const AMOUNTS = ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise'];
const ANSWERS = 'gstAnswers';

const sumOf = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const numberOf = ({ billNo, id }) => billNo || `#${id}`;
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY_MS;

// Split line by line, so that every total by bill, rate or HSN code adds up to the same tax.
const taxParts = ({ taxPaise, interstate }) =>
  interstate ? { cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise } : { cgstPaise: Math.floor(taxPaise / 2), sgstPaise: Math.ceil(taxPaise / 2), igstPaise: 0 };

function addUp(rows, keys, amounts) {
  const groups = Map.groupBy(rows, (row) => JSON.stringify(keys.map((key) => row[key])));
  return [...groups.values()].map((group) => ({
    ...Object.fromEntries(keys.map((key) => [key, group[0][key]])),
    ...Object.fromEntries(amounts.map((key) => [key, sumOf(group, key)])),
  }));
}

function monthsBetween({ from, to }) {
  const months = [];
  for (let [year, month] = from.split('-').map(Number); ; month += 1) {
    if (month > 12) [year, month] = [year + 1, 1];
    const name = `${year}-${String(month).padStart(2, '0')}`;
    if (name > to.slice(0, 7)) return months;
    months.push(name);
  }
}

// Bills whose numbers differ only in the last digits form a series. A gap belongs to the date of the bill after it, and
// without one to the end of its financial year. So it never moves into a second GST return once the first was made.
function numberSeries(rows, remembered = {}) {
  const read = ({ billNo, billYear, ...row }) => {
    const [, prefix, digits] = /^(.*?)(\d{1,9})$/.exec(billNo) ?? [null, billNo, ''];
    return { ...row, billNo, billYear, prefix, digits, number: Number(digits) };
  };
  const groups = Map.groupBy(rows.map(read), ({ billYear, prefix, digits }) => JSON.stringify([billYear, prefix, Boolean(digits)]));
  return [...groups.values()].map((group) => {
    const bills = group.sort((a, b) => a.number - b.number || a.id - b.id);
    const [{ prefix, billYear, digits }] = bills;
    const nameOf = (number, like) => prefix + String(number).padStart(like.digits.length, '0');
    const gapBetween = (before, next, date, like) => {
      const count = next - before - 1;
      if (!digits || count < 1) return null;
      return { billYear, prefix, date, count, first: nameOf(before + 1, like), last: nameOf(next - 1, like) };
    };
    // The numbers that the app gives start at 1, and the last one stays remembered when its bill is deleted.
    const isOwn = prefix === `${billYear}/`;
    const nextNumber = isOwn ? Number(remembered[`lastBillNo:${billYear}`] ?? 0) + 1 : 0;
    const yearEnd = `20${billYear.slice(-2)}-03-31`;
    return bills.map((bill, index) => {
      const next = bills[index + 1];
      return {
        ...bill,
        gapBefore: index === 0 && isOwn ? gapBetween(0, bill.number, bill.date, bill) : null,
        gap: gapBetween(bill.number, next?.number ?? nextNumber, next?.date ?? yearEnd, bill),
      };
    });
  });
}

const gapsIn = (series, { from, to }) => series.flatMap((bills) => bills.flatMap(({ gapBefore, gap }) => [gapBefore, gap])).filter((gap) => gap && gap.date >= from && gap.date <= to);

function partyLedgers(movements, { from }) {
  return [...Map.groupBy(movements, (row) => row.partyId)]
    .map(([id, rows]) => {
      const openingPaise = sumOf(rows.filter((row) => row.date < from), 'amountPaise');
      let running = openingPaise;
      const lines = rows
        .filter((row) => row.date >= from)
        .sort((a, b) => a.date.localeCompare(b.date) || a.entryId - b.entryId || (a.kind === 'payment') - (b.kind === 'payment'))
        .map(({ date, kind, entryId, number, method, amountPaise }) => ({
          date,
          kind,
          entryId,
          number,
          method,
          debitPaise: Math.max(amountPaise, 0),
          creditPaise: Math.max(-amountPaise, 0),
          balancePaise: (running += amountPaise),
        }));
      return { id, party: rows[0].party, openingPaise, debitPaise: sumOf(lines, 'debitPaise'), creditPaise: sumOf(lines, 'creditPaise'), closingPaise: running, lines };
    })
    .filter(({ openingPaise, lines }) => openingPaise || lines.length)
    .sort((a, b) => a.party.localeCompare(b.party, 'en', { sensitivity: 'base' }) || a.id - b.id);
}

// Unpaid amounts on the last day, by the days since the due date, or since the bill date when there is no due date.
function owedOn(day, bills, receipts) {
  const paid = Map.groupBy(receipts, (row) => row.entryId);
  const paidOf = (id) => sumOf(paid.get(id) ?? [], 'amountPaise');
  const billIds = new Set(bills.map((bill) => bill.id));
  const rows = new Map();
  const rowOf = ({ type, partyId, party }) => {
    const key = `${type}:${partyId}`;
    if (!rows.has(key)) rows.set(key, { type, partyId, party, agesPaise: [0, 0, 0, 0, 0], advancePaise: 0 });
    return rows.get(key);
  };
  for (const bill of bills) {
    const age = daysBetween(bill.dueDate ?? bill.date, day);
    const bucket = AGE_ENDS.findIndex((end) => age <= end);
    rowOf(bill).agesPaise[bucket < 0 ? AGE_ENDS.length : bucket] += bill.totalPaise - paidOf(bill.id);
  }
  // Money for a bill that is dated after this day.
  for (const receipt of receipts) if (!billIds.has(receipt.entryId)) rowOf(receipt).advancePaise -= receipt.amountPaise;
  return [...rows.values()]
    .map((item) => ({ ...item, totalPaise: item.agesPaise.reduce((total, paise) => total + paise, item.advancePaise) }))
    .filter(({ agesPaise, advancePaise }) => advancePaise || agesPaise.some(Boolean))
    .sort((a, b) => b.totalPaise - a.totalPaise || a.partyId - b.partyId);
}

function createAccounts(db) {
  const readSettings = () => Object.fromEntries(db.select().from(settings).all().map(({ key, value }) => [key, value]));

  const businessOf = ({ businessName = '', businessAddress = '', businessGstin = '', businessState = '', gstScheme = 'regular' }) => ({
    name: businessName,
    address: businessAddress,
    gstin: businessGstin,
    state: businessState,
    scheme: gstScheme,
  });

  const billsUntil = (to) =>
    db
      .select({
        id: entries.id,
        type: entries.type,
        partyId: entries.partyId,
        party: parties.name,
        partyGstinNow: parties.gstin,
        issued: entries.issued,
        billNo: entries.billNo,
        supplyState: entries.supplyState,
        interstate: entries.interstate,
        date: entries.orderDate,
        dueDate: entries.dueDate,
        loadingPaise: entries.loadingChargePaise,
        totalPaise: entries.totalPaise,
      })
      .from(entries)
      .innerJoin(parties, eq(entries.partyId, parties.id))
      .where(lte(entries.orderDate, to))
      .orderBy(asc(entries.orderDate), asc(entries.id))
      .all();

  const paymentsUntil = (to) =>
    db
      .select({
        date: payments.paidOn,
        type: entries.type,
        entryId: entries.id,
        billNo: entries.billNo,
        partyId: entries.partyId,
        party: parties.name,
        method: payments.method,
        note: payments.note,
        amountPaise: payments.amountPaise,
      })
      .from(payments)
      .innerJoin(entries, eq(payments.entryId, entries.id))
      .innerJoin(parties, eq(entries.partyId, parties.id))
      .where(lte(payments.paidOn, to))
      .orderBy(asc(payments.paidOn), asc(payments.id))
      .all()
      .map(({ billNo, ...row }) => ({ ...row, number: numberOf({ billNo, id: row.entryId }) }));

  const linesBetween = ({ from, to }) =>
    db
      .select({
        entryId: entries.id,
        type: entries.type,
        issued: entries.issued,
        interstate: entries.interstate,
        productId: products.id,
        product: products.name,
        unit: products.unit,
        hsn: entryItems.hsn,
        productHsn: products.hsn,
        gstRateBp: entryItems.gstRateBp,
        quantity: entryItems.quantity,
        taxablePaise: entryItems.taxablePaise,
        taxPaise: entryItems.taxPaise,
      })
      .from(entryItems)
      .innerJoin(entries, eq(entryItems.entryId, entries.id))
      .innerJoin(products, eq(entryItems.productId, products.id))
      .where(and(gte(entries.orderDate, from), lte(entries.orderDate, to)))
      .orderBy(asc(entries.orderDate), asc(entryItems.id))
      .all()
      .map(({ issued, ...line }) => ({
        ...line,
        ...taxParts(line),
        hasGstin: Boolean(issued.partyGstin),
        // A code that was added or made longer after the bill still describes the same goods.
        hsn: line.productHsn.startsWith(line.hsn) ? line.productHsn : line.hsn,
      }));

  const seriesOfSales = (stored) => {
    const rows = db
      .select({ id: entries.id, billNo: entries.billNo, billYear: entries.billYear, date: entries.orderDate })
      .from(entries)
      .where(eq(entries.type, 'sale'))
      .all();
    return numberSeries(rows.filter(({ billNo }) => billNo), stored);
  };

  function registerOf(bills, lines) {
    const linesOf = Map.groupBy(lines, (line) => line.entryId);
    return bills.map(({ id, type, date, billNo, issued, party, supplyState, interstate, loadingPaise, totalPaise }) => ({
      id,
      type,
      date,
      number: numberOf({ billNo, id }),
      party: issued.partyName || party,
      gstin: issued.partyGstin ?? '',
      supplyState,
      interstate,
      ...Object.fromEntries(AMOUNTS.map((key) => [key, sumOf(linesOf.get(id) ?? [], key)])),
      loadingPaise,
      totalPaise,
    }));
  }

  // Everything is as it stood on the last day, so later bills and payments do not count.
  function between(range) {
    const { from, to } = range;
    const stored = readSettings();
    const business = businessOf(stored);
    const allBills = billsUntil(to);
    const allPayments = paymentsUntil(to);
    const bills = allBills.filter((bill) => bill.date >= from);
    const receipts = allPayments.filter((row) => row.date >= from);
    const lines = linesBetween(range);
    const register = registerOf(bills, lines);
    const movements = [
      ...allBills.map(({ id, type, date, partyId, party, billNo, totalPaise }) => ({
        partyId, party, date, kind: type, entryId: id, number: numberOf({ billNo, id }), amountPaise: type === 'sale' ? totalPaise : -totalPaise,
      })),
      ...allPayments.map(({ type, amountPaise, ...row }) => ({ ...row, kind: 'payment', amountPaise: type === 'sale' ? -amountPaise : amountPaise })),
    ];
    const inMonth = (rows, type, month, key) => sumOf(rows.filter((row) => row.type === type && row.date.startsWith(month)), key);
    return {
      period: range,
      business,
      hasGst: Boolean(business.gstin) || bills.some(({ type, issued }) => type === 'sale' && issued.businessGstin),
      sales: register.filter(({ type }) => type === 'sale'),
      purchases: register.filter(({ type }) => type === 'purchase'),
      payments: receipts,
      ledgers: partyLedgers(movements, range),
      gstByRate: addUp(lines, ['type', 'hasGstin', 'gstRateBp'], AMOUNTS).sort((a, b) => b.hasGstin - a.hasGstin || a.gstRateBp - b.gstRateBp),
      gstByHsn: addUp(lines, ['type', 'hasGstin', 'hsn', 'unit', 'gstRateBp'], ['quantity', ...AMOUNTS])
        // Adding fractions leaves noise such as 0.30000000000000004.
        .map((row) => ({ ...row, quantity: Number(row.quantity.toPrecision(12)) }))
        .sort((a, b) => b.hasGstin - a.hasGstin || a.hsn.localeCompare(b.hsn) || a.gstRateBp - b.gstRateBp),
      owed: owedOn(to, allBills, allPayments),
      months: monthsBetween(range).map((month) => ({
        month,
        salePaise: inMonth(bills, 'sale', month, 'totalPaise'),
        purchasePaise: inMonth(bills, 'purchase', month, 'totalPaise'),
        receivedPaise: inMonth(receipts, 'sale', month, 'amountPaise'),
        paidPaise: inMonth(receipts, 'purchase', month, 'amountPaise'),
      })),
      missingNumbers: gapsIn(seriesOfSales(stored), range),
    };
  }

  // A restored file may hold anything here, and without answers the questions are asked again.
  function answersOf(stored) {
    try {
      return Object(JSON.parse(stored[ANSWERS] ?? '{}'));
    } catch {
      return {};
    }
  }

  // The sales return for the GST portal, or what has to be put right first. Null for a shop without a GSTIN.
  function gstReturn(range, today) {
    const stored = readSettings();
    const business = businessOf(stored);
    if (!business.gstin) return null;
    const { unavailable, period } = returnPeriod(range, business, today);
    if (unavailable) return { unavailable };
    const bills = billsUntil(range.to).filter(({ type, date }) => type === 'sale' && date >= range.from);
    if (!bills.length) return { unavailable: 'There are no sales in this period. File a nil return on the GST portal.' };
    const series = seriesOfSales(stored);
    const year = Number(range.from.slice(0, 4)) - (range.from.slice(5, 7) < '04' ? 1 : 0);
    const lastYearLines = linesBetween({ from: `${year - 1}-04-01`, to: `${year}-03-31` }).filter(({ type }) => type === 'sale');
    return buildReturn({
      period,
      range,
      business,
      bills,
      lines: linesBetween(range).filter(({ type }) => type === 'sale'),
      series,
      gaps: gapsIn(series, range),
      answers: answersOf(stored),
      hsnDigits: sumOf(lastYearLines, 'taxablePaise') > SIX_DIGITS_ABOVE_PAISE ? 6 : 4,
    });
  }

  function answer({ key, value }) {
    const answers = JSON.stringify({ ...answersOf(readSettings()), [key]: value });
    db.insert(settings).values({ key: ANSWERS, value: answers }).onConflictDoUpdate({ target: settings.key, set: { value: answers } }).run();
  }

  return { between, gstReturn, answer };
}

module.exports = { createAccounts, numberSeries };
