const { STATES, isGstin } = require('./bill.mjs');

// The file follows "GSTR1 - Save GSTR1 data" v4.1 on developer.gst.gov.in. From this month it has two HSN tables and must list the bill numbers.
const FIRST_DAY = '2025-05-01';
const LARGE_SALE_ABOVE_PAISE = 1e7;
const SIX_DIGITS_ABOVE_PAISE = 5e9;
const BILL_NUMBER = /^(?=.{1,16}$)[/\-0]*[a-zA-Z0-9/-]*[a-zA-Z1-9]+[a-zA-Z0-9/-]*$/;

// The official unit codes, with the ways people write them.
const UNITS = {
  BAG: ['Bags', 'bag'], BAL: ['Bale', 'bales'], BDL: ['Bundles', 'bundle'], BKL: ['Buckles', 'buckle'], BOU: ['Billion of units'], BOX: ['Box', 'boxes'], BTL: ['Bottles', 'bottle'],
  BUN: ['Bunches', 'bunch'], CAN: ['Cans'], CBM: ['Cubic metres', 'cubic meters', 'cum'], CCM: ['Cubic centimetres', 'cubic centimeters'], CMS: ['Centimetres', 'centimeters', 'cm'], CTN: ['Cartons', 'carton'],
  DOZ: ['Dozens', 'dozen'], DRM: ['Drums', 'drum'], GGK: ['Great gross'], GMS: ['Grams', 'gram', 'grammes', 'gm', 'g'], GRS: ['Gross'], GYD: ['Gross yards'],
  KGS: ['Kilograms', 'kilogram', 'kilo', 'kilos', 'kg'], KLR: ['Kilolitres', 'kilolitre', 'kl'], KME: ['Kilometres', 'kilometre', 'kilometers', 'km'], LTR: ['Litres', 'litre', 'liter', 'liters', 'ltrs', 'l'],
  MLT: ['Millilitres', 'millilitre', 'milliliters', 'ml'], MTR: ['Metres', 'metre', 'meter', 'meters', 'mtrs', 'm'], MTS: ['Metric ton', 'metric tons', 'mt'], NOS: ['Numbers', 'number', 'no'], PAC: ['Packs', 'pack', 'packet', 'packets', 'pkt'],
  PCS: ['Pieces', 'piece', 'pc'], PRS: ['Pairs', 'pair'], QTL: ['Quintal', 'quintals'], ROL: ['Rolls', 'roll'], SET: ['Sets'], SQF: ['Square feet', 'sq ft', 'sqft'], SQM: ['Square metres', 'square meters', 'sq m', 'sqmt'],
  SQY: ['Square yards', 'sq yd'], TBS: ['Tablets', 'tablet'], TGM: ['Ten gross'], THD: ['Thousands', 'thousand'], TON: ['Tonnes', 'tonne', 'ton', 'tons'], TUB: ['Tubes', 'tube'], UGS: ['US gallons'], UNT: ['Units', 'unit'],
  YDS: ['Yards', 'yard'], OTH: ['Others'],
};
const LITRES = 'LTR';
const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const UNIT_CODES = new Map(Object.entries(UNITS).flatMap(([code, names]) => [code, ...names].map((name) => [plain(name), code])));

const UNIT_OPTIONS = Object.entries(UNITS).map(([code, [name]]) => [code, `${name} (${code})`]);
const ZERO_OPTIONS = [['nil_amt', 'Nil rated: the GST rate is 0%'], ['expt_amt', 'Exempt from GST'], ['ngsup_amt', 'Outside GST, such as petrol or alcohol']];
const GAP_OPTIONS = [['cancelled', 'Given to a bill that was cancelled or deleted'], ['unused', 'Never used']];
const START_OPTIONS = [GAP_OPTIONS[0], ['unused', 'Never used in this app']];
const MANY_GAPS = 3;
const SERIES_OPTIONS = [['unused', 'None. The numbers follow the date or skip on purpose.'], ['each', 'Yes. Ask me about each missing number.']];
const EARLY_OPTIONS = [['left_out', 'I was not registered for GST on these dates. Leave them out.']];
const IFF_OPTIONS = [['all_in', 'No. Put all bills in the file.'], ['iff_sent', 'Yes. Leave those bills out of the invoice list.']];
const ANSWERS = [...UNIT_OPTIONS, ...ZERO_OPTIONS, ...GAP_OPTIONS, ...SERIES_OPTIONS, ...EARLY_OPTIONS, ...IFF_OPTIONS].map(([value]) => value);

const rupees = (paise) => paise / 100;
const portalDate = (date) => date.split('-').reverse().join('-');
const sumOf = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
const lastDayOf = (year, month) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
const listed = (names) => (names.length > 5 ? `${names.slice(0, 5).join(', ')} and ${names.length - 5} more` : names.join(', '));

function returnPeriod({ from, to }, { scheme }, today) {
  const [year, month] = from.split('-').map(Number);
  const isMonth = from.endsWith('-01') && to === lastDayOf(year, month);
  const isQuarter = from.endsWith('-01') && month % 3 === 1 && to === lastDayOf(year, month + 2);
  if (scheme === 'composition') return { unavailable: 'A business in the composition scheme does not file this return.' };
  if (!isMonth && !isQuarter) return { unavailable: 'Choose one month or one quarter to make the file for the GST portal.' };
  if (to < FIRST_DAY) return { unavailable: 'The file can be made for May 2025 and later. The GST portal used another format before that.' };
  if (to >= today) return { unavailable: 'This period is not over yet. Make the file after its last day, when all bills are in.' };
  return { period: `${to.slice(5, 7)}${to.slice(0, 4)}` };
}

// One row for each stretch of numbers without a break. Cancelled numbers count inside a stretch.
function documentRows(series, isIncluded, gapAnswer) {
  const rows = [];
  for (const bills of series) {
    let row = null;
    const close = () => row && rows.push(row);
    for (const [index, bill] of bills.entries()) {
      const before = bills[index - 1];
      const gapBefore = before ? before.gap : bill.gapBefore;
      const cancelledBefore = gapBefore && gapAnswer(gapBefore) === 'cancelled' ? gapBefore : null;
      const isLast = index === bills.length - 1;
      const cancelledAfter = isLast && bill.gap && gapAnswer(bill.gap) === 'cancelled' ? bill.gap : null;
      if (!isIncluded(bill)) {
        close();
        // The last bill is from an earlier month, but the numbers after it belong to this return.
        row = cancelledAfter && { from: cancelledAfter.first, to: cancelledAfter.last, totnum: 0, cancel: cancelledAfter.count, net_issue: 0 };
        continue;
      }
      const follows = row && (bill.number === before.number + 1 || cancelledBefore);
      if (!follows) {
        close();
        row = { from: cancelledBefore?.first ?? bill.billNo, to: '', totnum: 0, cancel: 0, net_issue: 0 };
      }
      row.cancel += cancelledBefore?.count ?? 0;
      row.net_issue += 1;
      row.to = bill.billNo;
      if (cancelledAfter) {
        row.cancel += cancelledAfter.count;
        row.to = cancelledAfter.last;
      }
    }
    close();
  }
  return rows.map((row, index) => ({ num: index + 1, ...row, totnum: row.cancel + row.net_issue }));
}

// Lists every reason why the portal would refuse the file. Nothing that is missing gets a value by itself.
function buildReturn({ period, range, business, bills, lines, series, gaps, answers, hsnDigits }) {
  const problems = [];
  const questions = [];
  const notes = [];
  const ask = (key, text, options, links = []) => {
    const answer = options.some(([value]) => value === answers[key]) ? answers[key] : '';
    questions.push({ key, text, options, answer, links });
    return answer;
  };
  const nameOf = ({ billNo, id }) => billNo || `#${id}`;
  const linkTo = (bill) => ({ label: nameOf(bill), to: `/form/${bill.id}` });
  const billProblem = (bill, text) => problems.push({ text: `Bill ${nameOf(bill)} ${text}`, ...linkTo(bill) });

  const early = bills.filter(({ issued }) => !issued.businessGstin);
  if (early.length) {
    const [which, each] = early.length === 1 ? ['One bill was', 'it'] : [`${early.length} bills were`, 'each one'];
    const text = `${which} made without your GSTIN. If you were already registered, open ${each} and click Use current details.`;
    ask(`unregistered:${early.at(-1).date}`, text, EARLY_OPTIONS, early.map(linkTo));
  }
  const included = bills.filter(({ issued }) => issued.businessGstin);

  const homeState = business.gstin.slice(0, 2);
  const seen = new Map();
  for (const bill of included) {
    const { issued, billNo, supplyState, interstate } = bill;
    if (issued.businessGstin !== business.gstin || issued.gstScheme === 'composition') billProblem(bill, 'has other GST details than Business details has now. Open it and click Use current details.');
    if (!billNo) billProblem(bill, 'has no bill number. Open it and type one.');
    else if (!BILL_NUMBER.test(billNo)) billProblem(bill, 'has a number that the GST portal does not accept. It needs a letter or a digit other than 0.');
    const same = billNo && seen.get(billNo.toLowerCase());
    if (same) billProblem(bill, `has the same number as bill ${same}. The GST portal does not see a difference between capital and small letters.`);
    seen.set(billNo.toLowerCase(), billNo);
    if (!STATES[supplyState]) billProblem(bill, 'has no place of supply. Open it and choose the state.');
    else if (interstate !== (supplyState !== homeState)) billProblem(bill, 'has the wrong kind of GST for its place of supply. Open it, check the state and save it again.');
    if (issued.partyGstin && !isGstin(issued.partyGstin)) billProblem(bill, 'has a customer GSTIN that is not valid. Correct it in Parties, then open the bill and click Use current details.');
    if (issued.partyGstin === business.gstin) billProblem(bill, 'is for a customer with your own GSTIN. Correct it in Parties, then open the bill and click Use current details.');
  }

  const isIncluded = new Set(included.map(({ id }) => id));
  const sold = lines.filter((line) => isIncluded.has(line.entryId));
  const linesOf = Map.groupBy(sold, (line) => line.entryId);
  const billOf = new Map(included.map((bill) => [bill.id, bill]));
  for (const id of new Set(sold.filter((line) => line.cgstPaise !== line.sgstPaise).map((line) => line.entryId))) {
    billProblem(billOf.get(id), 'has CGST and SGST that are not equal, and the GST portal refuses that. Open it and save it again.');
  }
  // The portal takes one line for each rate, and refuses lines without a value.
  const taxedByRate = (rows) =>
    [...Map.groupBy(rows.filter((line) => line.gstRateBp > 0), (line) => line.gstRateBp)].sort(([a], [b]) => a - b).filter(([, group]) => sumOf(group, 'taxablePaise') > 0);
  const amountsOf = (group, interstate) => ({
    txval: rupees(sumOf(group, 'taxablePaise')),
    ...(interstate ? { iamt: rupees(sumOf(group, 'igstPaise')) } : { camt: rupees(sumOf(group, 'cgstPaise')), samt: rupees(sumOf(group, 'sgstPaise')) }),
  });
  const itemsOf = ({ id, interstate }) => taxedByRate(linesOf.get(id) ?? []).map(([rateBp, group], index) => ({ num: index + 1, itm_det: { rt: rateBp / 100, ...amountsOf(group, interstate) } }));
  const invoiceOf = (bill) => ({ inum: bill.billNo, idt: portalDate(bill.date), val: rupees(bill.totalPaise) });
  const groupsOf = (rows, keyOf) => [...Map.groupBy(rows, keyOf)].sort(([a], [b]) => a.localeCompare(b));

  const taxed = included.filter((bill) => itemsOf(bill).length);
  const isLarge = ({ interstate, totalPaise }) => interstate && totalPaise > LARGE_SALE_ABOVE_PAISE;
  const registered = taxed.filter(({ issued }) => issued.partyGstin);
  const large = taxed.filter((bill) => !bill.issued.partyGstin && isLarge(bill));
  const small = taxed.filter((bill) => !bill.issued.partyGstin && !isLarge(bill));

  // Quarterly filers may send these bills early, and the portal refuses a bill that comes twice. All other tables stay for the whole quarter.
  const sentEarly = registered.filter(({ date }) => date.slice(0, 7) < range.to.slice(0, 7));
  const askEarly = () => ask(`iff:${period}`, 'Did you already send the bills of the first two months, for customers with a GSTIN, to the GST portal (IFF)?', IFF_OPTIONS);
  const listedBills = sentEarly.length && askEarly() === 'iff_sent' ? registered.filter((bill) => !sentEarly.includes(bill)) : registered;

  if (listedBills !== registered) notes.push(`${sentEarly.length === 1 ? 'One bill that you already sent is' : `${sentEarly.length} bills that you already sent are`} not in the invoice list. The HSN codes and bill numbers still count the whole quarter.`);

  const b2b = groupsOf(listedBills, ({ issued }) => issued.partyGstin).map(([ctin, group]) => ({
    ctin,
    inv: group.map((bill) => ({ ...invoiceOf(bill), pos: bill.supplyState, rchrg: 'N', inv_typ: 'R', itms: itemsOf(bill) })),
  }));
  const b2cl = groupsOf(large, ({ supplyState }) => supplyState).map(([pos, group]) => ({ pos, inv: group.map((bill) => ({ ...invoiceOf(bill), itms: itemsOf(bill) })) }));
  const b2cs = groupsOf(small, ({ supplyState }) => supplyState).flatMap(([pos, group]) =>
    taxedByRate(group.flatMap(({ id }) => linesOf.get(id))).map(([rateBp, rows]) => ({
      sply_ty: pos === homeState ? 'INTRA' : 'INTER',
      typ: 'OE',
      pos,
      rt: rateBp / 100,
      ...amountsOf(rows, pos !== homeState),
    })),
  );

  const untaxed = sold.filter((line) => line.gstRateBp === 0 && line.taxablePaise > 0);
  const kinds = new Map([...Map.groupBy(untaxed, (line) => line.productId)].map(([id, [{ product }]]) => [id, ask(`zero:${id}`, `${product} was sold without GST. Why?`, ZERO_OPTIONS)]));
  const nil = [...Map.groupBy(untaxed, ({ interstate, hasGstin }) => `${interstate ? 'INTR' : 'INTRA'}${hasGstin ? 'B2B' : 'B2C'}`)].map(([sply_ty, group]) => ({
    sply_ty,
    ...Object.fromEntries(ZERO_OPTIONS.map(([kind]) => [kind, rupees(sumOf(group.filter((line) => kinds.get(line.productId) === kind), 'taxablePaise'))])),
  }));

  const valued = sold.filter((line) => line.taxablePaise > 0);
  const shortCodes = (hasGstin) => valued.filter((line) => line.hasGstin === hasGstin && line.hsn.length < hsnDigits);
  const onePer = (rows, keyOf) => [...new Map(rows.map((line) => [keyOf(line), line])).values()];
  const [ofBill, ofProduct] = [true, false].map((isLongNow) => shortCodes(true).filter(({ productHsn }) => productHsn.length >= hsnDigits === isLongNow));
  for (const { product, hsn, entryId } of onePer(ofBill, (line) => `${line.entryId}:${line.productId}`)) {
    billProblem(billOf.get(entryId), `has the old HSN code ${hsn} for ${product}. Open it and click Use current details.`);
  }
  for (const { product, hsn } of onePer(ofProduct, (line) => line.productId)) {
    const text = hsn ? `${product} has an HSN code of ${hsn.length} digits. Your sales last year were above ₹5 crore, so it needs 6.` : `${product} has no HSN code. Type it in Products.`;
    problems.push({ text, label: 'Products', to: '/products' });
  }
  const withoutCode = onePer(shortCodes(false), (line) => line.productId);
  if (withoutCode.length) {
    notes.push(`The table of HSN codes for customers without a GSTIN is left out, because the code of ${listed(withoutCode.map(({ product }) => product))} is missing or too short. The GST portal shows a warning but accepts this.`);
  }
  // Services have no unit or quantity in this table.
  const isService = ({ hsn }) => hsn.startsWith('99');
  const coded = valued.filter(({ hasGstin }) => hasGstin || !withoutCode.length);
  const unitKey = ({ unit }) => unit.trim().toLowerCase();
  const unitCodes = new Map(
    [...Map.groupBy(coded.filter((line) => !isService(line)), unitKey)].map(([key, [{ unit }]]) => [
      key,
      UNIT_CODES.get(plain(unit)) ?? ask(`unit:${key}`, `The GST portal does not know the unit “${unit}”. Which of its units is it?`, UNIT_OPTIONS),
    ]),
  );
  const unitOf = (line) => (isService(line) ? 'NA' : unitCodes.get(unitKey(line)));
  if (coded.some((line) => unitOf(line) === LITRES)) notes.push('Litres are in the file as millilitres (MLT), because guides disagree on whether the GST portal takes litres.');
  // Millilitres keep the quantity exact, where kilolitres would lose it to rounding.
  const inPortalUnit = (line) => (unitOf(line) === LITRES ? { ...line, uqc: 'MLT', quantity: line.quantity * 1000 } : { ...line, uqc: unitOf(line) });
  const hsnTable = (rows) =>
    groupsOf(rows.map(inPortalUnit), (line) => JSON.stringify([line.hsn, line.uqc, line.gstRateBp])).map(([key, group], index) => {
      const [hsn_sc, uqc, rateBp] = JSON.parse(key);
      const qty = uqc === 'NA' ? 0 : Number(sumOf(group, 'quantity').toFixed(2));
      const taxes = { iamt: rupees(sumOf(group, 'igstPaise')), camt: rupees(sumOf(group, 'cgstPaise')), samt: rupees(sumOf(group, 'sgstPaise')) };
      return { num: index + 1, hsn_sc, uqc, qty, rt: rateBp / 100, txval: rupees(sumOf(group, 'taxablePaise')), ...taxes };
    });
  const [hsnB2b, hsnB2c] = [true, false].map((hasGstin) => hsnTable(coded.filter((line) => line.hasGstin === hasGstin)));

  const gapKey = ({ billYear, first, last }) => `gap:${billYear}:${first}:${last}`;
  // Numbers made from dates have a gap at nearly every bill, so one answer covers them all.
  const areUnused = new Set(
    [...Map.groupBy(gaps, ({ billYear, prefix }) => `series:${period}:${billYear}:${prefix}`)]
      .filter(([, group]) => group.length > MANY_GAPS)
      .filter(([key, group]) => {
        const text = `Bill numbers are missing at ${group.length} places between ${group[0].first} and ${group.at(-1).last}. Was any of these numbers given to a bill that was cancelled or deleted?`;
        return ask(key, text, SERIES_OPTIONS) !== 'each';
      })
      .flatMap(([, group]) => group),
  );
  const gapAnswers = new Map(
    gaps.map((gap) => {
      if (areUnused.has(gap)) return [gapKey(gap), 'unused'];
      const isStart = series.some(([{ gapBefore }]) => gapBefore && gapKey(gapBefore) === gapKey(gap));
      const text = gap.count === 1 ? `Bill number ${gap.first} is missing. What happened to it?` : `The ${gap.count} bill numbers ${gap.first} to ${gap.last} are missing. What happened to them?`;
      return [gapKey(gap), ask(gapKey(gap), text, isStart ? START_OPTIONS : GAP_OPTIONS)];
    }),
  );
  const docs = documentRows(series, ({ id }) => isIncluded.has(id), (gap) => gapAnswers.get(gapKey(gap)));

  const nowRegistered = included.filter(({ issued, partyGstinNow }) => !issued.partyGstin && partyGstinNow);
  if (nowRegistered.length) {
    notes.push(`The customer of ${listed(nowRegistered.map(nameOf))} has a GSTIN in Parties, but the bill was made without it. It counts as a sale to a customer without a GSTIN.`);
  }
  if (coded.some((line) => line.hsn.length < 6)) notes.push('HSN codes need 6 digits when your sales of last year were above ₹5 crore. The app can only check this for the bills in it.');
  notes.push('After you file this return, do not delete its bills. The app does not know which bill numbers the portal already has.');
  notes.push('Credit notes, exports, reverse charge, advances and sales through online marketplaces are not in the file, because the app does not record them. Add them on the GST portal.');

  const figure = (label, group, rows) => ({ label, bills: group.length, taxablePaise: sumOf(rows, 'taxablePaise'), taxPaise: sumOf(rows, 'taxPaise') });
  const taxedLines = (group) => group.flatMap(({ id }) => linesOf.get(id)).filter((line) => line.gstRateBp > 0);
  const figures = [
    figure('Customers with a GSTIN (B2B)', listedBills, taxedLines(listedBills)),
    figure('Other states, no GSTIN, above ₹1 lakh (B2C large)', large, taxedLines(large)),
    figure('Other customers without a GSTIN (B2C small)', small, taxedLines(small)),
    figure('Goods without GST', [...new Set(untaxed.map((line) => line.entryId))], untaxed),
  ].filter(({ bills: count }) => count);

  if (!included.length) problems.push({ text: 'No bills are left for this return. File a nil return on the GST portal.' });
  const ready = !problems.length && questions.every(({ answer }) => answer);
  const file = ready && {
    gstin: business.gstin,
    fp: period,
    ...(b2b.length && { b2b }),
    ...(b2cl.length && { b2cl }),
    ...(b2cs.length && { b2cs }),
    ...(nil.length && { nil: { inv: nil } }),
    ...((hsnB2b.length || hsnB2c.length) && { hsn: { ...(hsnB2b.length && { hsn_b2b: hsnB2b }), ...(hsnB2c.length && { hsn_b2c: hsnB2c }) } }),
    doc_issue: { doc_det: [{ doc_num: 1, docs }] },
  };
  return { problems, questions, notes, figures, file: file || null };
}

module.exports = { ANSWERS, SIX_DIGITS_ABOVE_PAISE, buildReturn, returnPeriod };
