const { billTotals } = require('../models/bill.mjs');
const { entry } = require('../models/validation');
const { day } = require('./bills');
const { isoDate, readDate, resolvePeriod } = require('./periods');

const MAX_ROWS = 10;
const MAX_LIMIT = 50;
const MAX_NAMES = 5;
const PAGE = 1000;
const STATUS_FILTERS = { paid: 'paid', not_paid: 'pending', partly_paid: 'partial', overdue: 'overdue' };

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const quantities = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const money = (paise) => rupees.format(paise / 100);
const toPaise = (value) => Math.round(value * 100);
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);

const words = (text) => (text.toLowerCase().replaceAll('&', ' and ').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ');
const findNamed = (rows, name) => rows.find((row) => words(row.name) === words(name));
const contains = (longer, shorter) => Boolean(words(shorter)) && ` ${words(longer)} `.includes(` ${words(shorter)} `);
const startsInside = (row, name) => Boolean(words(name)) && ` ${words(row.name)}`.includes(` ${words(name)}`);

// How many letters differ, so a typing mistake can be told from another name.
function distance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length];
}

const isTypo = (row, name) => {
  const wanted = words(name);
  const allowed = wanted.length > 7 ? 2 : 1;
  return wanted.length > 3 && [words(row.name), ...words(row.name).split(' ')].some((part) => distance(part, wanted) <= allowed);
};
// Only for suggestions: "Ram Kumar" and a saved "Ram" can be two different people.
const closeTo = (rows, name) => rows.filter((row) => startsInside(row, name) || contains(name, row.name) || isTypo(row, name));
const namesOf = (rows) => rows.slice(0, MAX_NAMES).map((row) => row.name).join(', ');

// "10 bags of cement" means the saved product Cement, but "white cement" is another product.
function findProduct(rows, name) {
  const matches = rows.filter((row) => {
    const unit = words(row.unit).split(' ');
    const rest = ` ${words(name)} `.replace(` ${words(row.name)} `, ' ').split(' ').filter(Boolean);
    return contains(name, row.name) && rest.every((word) => word === 'of' || /^\d+$/.test(word) || unit.includes(word) || unit.includes(word.replace(/e?s$/, '')));
  });
  return findNamed(rows, name) ?? (matches.length === 1 ? matches[0] : undefined);
}

const NUMBER_WORDS = { one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4, five: 5, paanch: 5, panch: 5, six: 6, chhe: 6, seven: 7, saat: 7, eight: 8, aath: 8, nine: 9, nau: 9, ten: 10, das: 10, twelve: 12, barah: 12, fifteen: 15, twenty: 20, bees: 20, fifty: 50, pachas: 50, hundred: 100, sau: 100 };
// "5k" and "2 lakh" count as the full number too.
const readNumbers = (text) =>
  [...text.toLowerCase().matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k|hazaa?r|thousand|lakh|lac)?(?![a-z])/g)].flatMap(([, digits, scale]) => {
    const number = Number(digits.replaceAll(',', ''));
    return scale ? [number, number * (/^la/.test(scale) ? 100000 : 1000)] : [number];
  });

const HINGLISH = /(?<![a-z])(hai|hain|tha|thi|kitn[aei]|kya|kaun|kis|kisk[aeio]|kisne|kab|se|ka|ki|ke|ko|ne|maine|mujhe|hum|humne|aur|pichhle|pichle|is|aaj|kal|bech[aei]|bikri|khari(?:da|di|de)|lena|dena|baaki|baki|udhaar|udhar|liya|di[ye]a|batao|dikhao|mahin[ae]|hafte|saal|nahi|sabse|zyada|jyada|kam|sab|wala|wale|paisa|paise|rupaye|karo|kar|do)(?![a-z])/gi;
const ENGLISH_TOO = new Set(['is', 'do', 'ne', 'se', 'ke', 'ka', 'ki', 'ko', 'hum', 'kar', 'sab', 'kam', 'diya']);

// One clear Hindi word is enough, while short words such as "is" and "do" also belong to English.
const isHinglish = (text) => /\p{Script=Devanagari}/u.test(text) || [...text.matchAll(HINGLISH)].some(([word]) => !ENGLISH_TOO.has(word.toLowerCase()));

// A problem the user can solve by asking again. It is shown as the reply.
class Unclear extends Error {}

function createAnswers({ listParties, listProducts, listEntries, getEntry }) {
  // In pages, because one query can only name about 32,000 bills.
  function allEntries(filter) {
    const found = [];
    for (;;) {
      const { rows, count } = listEntries({ ...filter, limit: PAGE, offset: found.length });
      found.push(...rows);
      if (!rows.length || found.length >= count) return found;
    }
  }

  function answer(request, { question, said = question, now = new Date() }) {
    const hindi = isHinglish(question);
    const say = (english, hinglish) => (hindi ? hinglish : english);
    const today = isoDate(now);

    // Returns the saved row and a note that says which name was used when it is not the one typed.
    function find(rows, name, kinds) {
      if (!name) return {};
      const partial = rows.filter((row) => startsInside(row, name));
      const row = findNamed(rows, name) ?? findProductIn(rows, name, kinds) ?? (partial.length === 1 ? partial[0] : undefined);
      if (row) return { row };
      const close = closeTo(rows, name);
      const typos = close.filter((item) => isTypo(item, name));
      if (!partial.length && typos.length === 1 && close.length === 1) {
        return { row: typos[0], note: say(`No ${kinds} is saved as “${name}”. This is for ${typos[0].name}, the closest name.\n`, `“${name}” naam se kuch save nahi hai. Yeh ${typos[0].name} ka hisaab hai, jo sabse milta naam hai.\n`) };
      }
      if (partial.length > 1) throw new Unclear(say(`Which ${kinds} do you mean: ${namesOf(partial)}?`, `Kaun sa naam: ${namesOf(partial)}?`));
      throw new Unclear(
        close.length
          ? say(`No ${kinds} is saved as “${name}”. Similar names: ${namesOf(close)}. Which one do you mean?`, `“${name}” naam se kuch save nahi hai. Milte naam: ${namesOf(close)}. Kaun sa?`)
          : say(`No ${kinds} is saved as “${name}”. Check the spelling.`, `“${name}” naam se kuch save nahi hai. Spelling dekh lijiye.`),
      );
    }
    const findProductIn = (rows, name, kinds) => (kinds === 'product' ? findProduct(rows, name) : undefined);
    const findParty = (name) => find(listParties(), name, 'party');

    function readPeriod(period) {
      const range = resolvePeriod(period, now);
      if (!range) throw new Unclear(say('I could not read the dates in your question. Write them like 5 December or last month.', 'Tareekh samajh nahi aayi. Aise likhiye: 5 December, ya pichle mahine.'));
      const { from, to } = range;
      let label = '';
      if (from && from === to) label = day(from);
      else if (from) label = `${day(from)} to ${day(to)}`;
      else if (to) label = `up to ${day(to)}`;
      return { range, label };
    }

    const list = (title, rows, all = rows.length) => [{ title: all > rows.length ? `${title} (${rows.length} of ${all})` : title, rows }];
    const cap = (limit) => Math.min(limit || MAX_ROWS, MAX_LIMIT);

    function owedByOne({ row, note = '' }, direction) {
      const { name, receivablePaise: get, payablePaise: give } = row;
      const toGet = get ? say(`${name} owes you ${money(get)}.`, `${name} se ${money(get)} lena hai.`) : say(`${name} owes you nothing.`, `${name} se kuch lena nahi hai.`);
      const toGive = give ? say(`You owe ${name} ${money(give)}.`, `${name} ko ${money(give)} dena hai.`) : say(`You owe ${name} nothing.`, `${name} ko kuch dena nahi hai.`);
      // The other side is always named when there is an amount, so a misread direction cannot hide it.
      const lines = direction === 'i_owe_them' ? [toGive, get > 0 && toGet] : [toGet, (give > 0 || direction === 'both') && toGive];
      return { reply: note + lines.filter(Boolean).join(' ') };
    }

    function owedByAll(direction, order, limit) {
      const [field, title] = direction === 'they_owe_me' ? ['receivablePaise', say('You will get', 'Lena hai')] : ['payablePaise', say('You will give', 'Dena hai')];
      const rows = listParties().filter((row) => row[field] > 0).sort((a, b) => (order === 'least' ? a[field] - b[field] : b[field] - a[field]));
      const total = money(sum(rows, field));
      const theyOwe = direction === 'they_owe_me';
      if (!rows.length) return { reply: theyOwe ? say('Nobody owes you anything.', 'Kisi se kuch lena nahi hai.') : say('You owe nobody anything.', 'Kisi ko kuch dena nahi hai.'), facts: [] };
      const [first] = rows;
      const all = theyOwe
        ? say(`${rows.length === 1 ? '1 party owes' : `${rows.length} parties owe`} you ${total} in total.`, `${rows.length} party se kul ${total} lena hai.`)
        : say(`You owe ${total} in total to ${rows.length === 1 ? '1 party' : `${rows.length} parties`}.`, `${rows.length} party ko kul ${total} dena hai.`);
      const top = theyOwe
        ? say(`${first.name} owes you the ${order}, ${money(first[field])}.`, `Sabse ${order === 'least' ? 'kam' : 'zyada'} ${first.name} se lena hai, ${money(first[field])}.`)
        : say(`You owe ${first.name} the ${order}, ${money(first[field])}.`, `Sabse ${order === 'least' ? 'kam' : 'zyada'} ${first.name} ko dena hai, ${money(first[field])}.`);
      const shown = rows.slice(0, cap(limit === 1 ? 0 : limit));
      return { reply: limit === 1 || order === 'least' ? `${top} ${all}` : all, facts: list(title, shown.map((row) => [row.name, money(row[field])]), rows.length) };
    }

    function owed({ direction, party, order, limit }) {
      const found = findParty(party);
      if (found.row) return owedByOne(found, direction);
      const sides = (direction === 'both' ? ['they_owe_me', 'i_owe_them'] : [direction]).map((side) => owedByAll(side, order, limit));
      return { reply: sides.map(({ reply }) => reply).join('\n'), facts: sides.flatMap(({ facts }) => facts) };
    }

    // With its share of loading and its GST, so that all products together add up to the bill.
    const itemPaise = ({ taxablePaise, taxPaise }) => taxablePaise + taxPaise;
    const TYPE_NAMES = { sale: say('Sales', 'Bikri'), purchase: say('Purchases', 'Kharid'), any: say('Sales and purchases', 'Bikri aur kharid') };
    const STATUS_NAMES = {
      any: '',
      paid: say('fully paid', 'poora paid'),
      not_paid: say('not fully paid', 'baaki'),
      partly_paid: say('partly paid', 'thoda paid'),
      overdue: say('overdue', 'due date nikal gayi'),
    };
    // A search for one product is about its lines only, not about the rest of the bill.
    const amountOf = ({ linePaise, totalPaise }) => linePaise ?? totalPaise;
    const ORDERS = {
      newest: () => 0,
      oldest: (a, b) => a.orderDate.localeCompare(b.orderDate) || a.id - b.id,
      largest: (a, b) => amountOf(b) - amountOf(a),
      smallest: (a, b) => amountOf(a) - amountOf(b),
    };
    const ORDER_NAMES = { newest: say('latest first', 'naye pehle'), oldest: say('oldest first', 'purane pehle'), largest: say('largest first', 'bade pehle'), smallest: say('smallest first', 'chhote pehle') };

    function entries({ type, status, party, product, period, order, limit }, both = false) {
      const foundParty = findParty(party);
      const foundProduct = find(listProducts(), product, 'product');
      const { range, label } = readPeriod(period);
      const filter = { ...range, partyId: foundParty.row?.id, status: STATUS_FILTERS[status] };
      const matching = (wanted) => {
        const rows = allEntries({ ...filter, type: wanted === 'any' ? undefined : wanted, search: foundProduct.row?.name });
        if (!foundProduct.row) return rows;
        // One bill can hold several products, so only the lines of this one count.
        return rows.flatMap((row) => {
          const lines = row.items.filter(({ productId }) => productId === foundProduct.row.id);
          return lines.length ? [{ ...row, quantity: sum(lines, 'quantity'), linePaise: lines.reduce((total, line) => total + itemPaise(line), 0) }] : [];
        });
      };
      const all = matching(type).sort(ORDERS[order]);
      // "The last 3 bills" is about those three, so the totals are too.
      const rows = limit ? all.slice(0, cap(limit)) : all;
      const only = rows.length < all.length && `${rows.length} ${say('of', '/')} ${all.length}, ${ORDER_NAMES[order]}`;
      const about = [foundParty.row?.name, foundProduct.row?.name, STATUS_NAMES[status], label, only].filter(Boolean).join(', ');
      const scope = about ? `${TYPE_NAMES[type]}, ${about}` : TYPE_NAMES[type];
      const note = [foundParty.note, foundProduct.note].filter(Boolean).join('');
      const otherType = { sale: 'purchase', purchase: 'sale' }[type];
      // Shown as well for a named party, because "bought" is easy to take for the wrong side.
      const others = !both && otherType && (foundParty.row || !rows.length) && matching(otherType).length ? entries({ type: otherType, status, party, product, period, order, limit }, true) : {};
      const withOthers = (reply, facts = []) => ({ reply: [reply, others.reply].filter(Boolean).join('\n'), facts: [...facts, ...(others.facts ?? [])] });
      if (!rows.length) return withOthers(`${note}${scope}: ${say('none.', 'kuch nahi.')}`);
      const ofType = (wanted) => rows.filter((row) => row.type === wanted);
      const describe = (wanted) => {
        const some = ofType(wanted);
        if (!some.length) return '';
        const quantity = foundProduct.row ? `${quantities.format(sum(some, 'quantity'))} ${foundProduct.row.unit}, ` : '';
        const due = sum(some, 'balancePaise');
        const left = due > 0 && !foundProduct.row ? (wanted === 'sale' ? say(`, ${money(due)} still to come`, `, ${money(due)} lena baaki`) : say(`, ${money(due)} still to pay`, `, ${money(due)} dena baaki`)) : '';
        return `${type === 'any' ? `${TYPE_NAMES[wanted]} ` : ''}${quantity}${money(some.reduce((total, row) => total + amountOf(row), 0))} ${say(`in ${some.length === 1 ? '1 bill' : `${some.length} bills`}`, `(${some.length} bill)`)}${left}`;
      };
      const showsBalance = !['any', 'paid'].includes(status);
      const row = (item) => [
        [item.label, !foundParty.row && item.partyName, item.productName, day(item.orderDate)].filter(Boolean).join(', '),
        showsBalance ? `${money(item.balancePaise)} ${say('left', 'baaki')}` : money(amountOf(item)),
      ];
      const shown = rows.slice(0, cap(limit));
      return withOthers(
        `${note}${scope}: ${[describe('sale'), describe('purchase')].filter(Boolean).join('; ')}.`,
        list(`${TYPE_NAMES[type]}, ${ORDER_NAMES[order]}`, shown.map(row), rows.length),
      );
    }

    function bill({ number }) {
      // The model sometimes drops the front of a number, and then another bill would be opened.
      const typed = [...said.matchAll(/[0-9A-Za-z/#-]+/g)].map(([part]) => part).findLast((part) => part.toLowerCase().endsWith(number.toLowerCase())) ?? number;
      const short = typed.replace(/^(bill|number|no|-)+(?=[#\d])/i, '');
      const digits = /\d+$/.exec(short)?.[0];
      const candidates = allEntries({ search: digits ?? short });
      const numbered = (wanted) => candidates.filter(({ label, billNo }) => [label, billNo].some((saved) => saved.toLowerCase() === wanted.toLowerCase()));
      const isShort = /^#?\d+$/.test(short);
      const found = [
        numbered(typed),
        // A plain "7" can be the end of 26-27/7 as well as #7.
        isShort && !short.startsWith('#') ? candidates.filter(({ label, billNo }) => [label, billNo].some((saved) => saved.replace(/^.*\D/, '') === digits)) : numbered(short),
        isShort ? candidates.filter(({ label }) => label.endsWith(`/${digits}`)) : [],
      ].find((rows) => rows.length) ?? [];
      const nameOf = ({ type, partyName }) => (type === 'sale' ? say(`sale to ${partyName}`, `${partyName} ko bikri`) : say(`purchase from ${partyName}`, `${partyName} se kharid`));
      if (!found.length) throw new Unclear(say(`There is no bill ${typed}.`, `${typed} number ka koi bill nahi hai.`));
      if (found.length > 1) {
        const rows = found.slice(0, MAX_ROWS).map((row) => [`${row.label}, ${nameOf(row)}, ${day(row.orderDate)}`, money(row.totalPaise)]);
        return { reply: say(`${found.length} bills have the number ${digits}. Ask with the full number.`, `${digits} number ke ${found.length} bill hain. Poora number likhiye.`), facts: list('Bills', rows, found.length) };
      }
      const [row] = found;
      const left = row.balancePaise > 0 ? say(`${money(row.balancePaise)} is not paid yet.`, `${money(row.balancePaise)} baaki hai.`) : say('It is fully paid.', 'Poora paid hai.');
      const rows = row.items.map((item) => [`${item.productName}, ${quantities.format(item.quantity)} ${item.unit}`, money(item.amountPaise)]);
      if (row.loadingChargePaise) rows.push(['Loading', money(row.loadingChargePaise)]);
      if (row.taxPaise) rows.push(['GST', money(row.taxPaise)]);
      rows.push([say('Total', 'Kul'), money(row.totalPaise)], ['Paid', money(row.paidPaise)]);
      if (row.dueDate) rows.push(['Due date', day(row.dueDate)]);
      return { reply: `${row.label}, ${nameOf(row)}, ${day(row.orderDate)}, ${money(row.totalPaise)}. ${left}`, facts: list(row.label, rows) };
    }

    function top({ type, by, party, product, period, order, limit }) {
      const foundParty = findParty(party);
      const foundProduct = find(listProducts(), product, 'product');
      const { range, label } = readPeriod(period);
      const groups = new Map();
      const add = (key, amount) => groups.set(key, (groups.get(key) ?? 0) + amount);
      for (const row of allEntries({ ...range, type, partyId: foundParty.row?.id })) {
        const items = row.items.filter(({ productId }) => !foundProduct.row || productId === foundProduct.row.id);
        const month = monthName.format(new Date(`${row.orderDate}T00:00:00Z`));
        for (const item of items) add({ party: row.partyName, month, product: item.productName }[by], itemPaise(item));
      }
      const what = {
        party: type === 'sale' ? say('customers by sales', 'grahak, bikri se') : say('suppliers by purchases', 'supplier, kharid se'),
        product: type === 'sale' ? say('products by sales', 'product, bikri se') : say('products by purchases', 'product, kharid se'),
        month: type === 'sale' ? say('months by sales', 'mahine, bikri se') : say('months by purchases', 'mahine, kharid se'),
      }[by];
      const scope = `${order === 'most' ? say('Top', 'Sabse zyada:') : say('Lowest', 'Sabse kam:')} ${what}${[foundParty.row?.name, foundProduct.row?.name, label].filter(Boolean).map((part) => `, ${part}`).join('')}`;
      const note = [foundParty.note, foundProduct.note].filter(Boolean).join('');
      const rows = [...groups].sort((a, b) => (order === 'most' ? b[1] - a[1] : a[1] - b[1]));
      if (!rows.length) return { reply: `${note}${scope}: ${say('none.', 'kuch nahi.')}` };
      const shown = rows.slice(0, cap(limit === 1 ? 0 : limit)).map(([name, amount]) => [name, money(amount)]);
      return { reply: `${note}${scope}: ${rows[0][0]}, ${money(rows[0][1])}.`, facts: list(scope, shown, rows.length) };
    }

    function payments({ direction, party, period }) {
      const found = findParty(party);
      const { range, label } = readPeriod(period);
      const rows = allEntries({ partyId: found.row?.id })
        .filter(({ paidPaise }) => paidPaise)
        .flatMap(({ id, type, partyName, label: bill }) => getEntry(id).payments.map((payment) => ({ ...payment, type, partyName, bill })))
        .filter(({ paidOn }) => (!range.from || paidOn >= range.from) && (!range.to || paidOn <= range.to))
        .sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.id - a.id);
      const sides = [
        direction !== 'paid' && [say('Payments received', 'Paisa mila'), rows.filter((row) => row.type === 'sale')],
        direction !== 'received' && [say('Payments you made', 'Paisa diya'), rows.filter((row) => row.type === 'purchase')],
      ].filter(Boolean);
      const about = [found.row?.name, label].filter(Boolean).map((part) => `, ${part}`).join('');
      return {
        reply: (found.note ?? '') + sides.map(([title, some]) => `${title}${about}: ${some.length ? `${money(sum(some, 'amountPaise'))} (${some.length})` : say('none', 'kuch nahi')}.`).join('\n'),
        facts: sides.filter(([, some]) => some.length).flatMap(([title, some]) => list(title, some.slice(0, MAX_ROWS).map((row) => [[!found.row && row.partyName, row.bill, day(row.paidOn)].filter(Boolean).join(', '), money(row.amountPaise)]), some.length)),
      };
    }

    function gst({ type, party, period }) {
      const found = findParty(party);
      const { range, label } = readPeriod(period);
      const bills = allEntries({ ...range, partyId: found.row?.id });
      const about = [found.row?.name, label].filter(Boolean).map((part) => `, ${part}`).join('');
      const sides = [
        ['sale', say('GST on sales', 'Bikri par GST')],
        ['purchase', say('GST on purchases', 'Kharid par GST')],
      ]
        .filter(([side]) => type === 'any' || type === side)
        .map(([side, title]) => {
          const rows = bills.filter((row) => row.type === side);
          const igst = sum(rows.filter((row) => row.interstate), 'taxPaise');
          const local = sum(rows, 'taxPaise') - igst;
          return { title: title + about, total: igst + local, rows: [['IGST', money(igst)], ['CGST', money(local / 2)], ['SGST', money(local / 2)]] };
        });
      return { reply: (found.note ?? '') + sides.map(({ title, total }) => `${title}: ${money(total)}.`).join('\n'), facts: sides.filter(({ total }) => total).map(({ title, rows }) => ({ title, rows })) };
    }

    function draftItem({ product, quantity, rate }, products) {
      if (!product) throw new Unclear(say('Which product is it for?', 'Kaun sa product?'));
      if (!saidNumber(quantity)) throw new Unclear(say(`How much ${product}?`, `${product} kitna?`));
      const found = findProduct(products, product);
      // "10 bags for 4000" is a price for all of them, which a model may already have divided.
      const known = numbersSaid.has(rate) || numbersSaid.has(Number((rate * quantity).toFixed(2)));
      const unitPricePaise = rate && known ? toPaise(rate) : found?.unitPricePaise;
      if (!unitPricePaise) throw new Unclear(say(`What is the price of one ${found?.unit ?? 'unit'} of ${found?.name ?? product}?`, `${found?.name ?? product} ka rate kya hai?`));
      return { ...(found && { productId: found.id, unit: found.unit }), productName: found?.name ?? product, quantity, unitPricePaise, gstRateBp: found?.gstRateBp ?? 0 };
    }

    function draftDate(text, ahead) {
      if (!text) return null;
      const read = readDate(text, { ahead, now });
      if (!read) throw new Unclear(say(`I could not read the date “${text}”. Write it like 5 December.`, `“${text}” tareekh samajh nahi aayi. Aise likhiye: 5 December.`));
      return ahead ? read.to : read.from;
    }

    // Drops what the model filled in by itself. Every number and every other word must come from the user.
    const numbersSaid = new Set([...readNumbers(said), ...words(said).split(' ').map((word) => NUMBER_WORDS[word])]);
    const spoken = ` ${words(said)} `;
    const isSaid = (text) => words(text).split(' ').every((word) => spoken.includes(` ${word} `));
    const saidNumber = (value) => (numbersSaid.has(value) ? value : 0);
    const saidDate = (text) => {
      const numbers = readNumbers(text);
      return (numbers.length ? numbers.every((number) => numbersSaid.has(number)) : isSaid(text) || readDate(text, { now })) ? text : '';
    };

    function draft({ type, party, items, loading, date, due, delivery, notes }) {
      if (!isSaid(party)) throw new Unclear(type === 'sale' ? say('Whom did you sell to?', 'Kisko becha?') : say('Whom did you buy from?', 'Kisse kharida?'));
      // A model that leaves out "kal" would date the bill today.
      const forgotten = !date && !due ? /\b(yesterday|kal|parson?)\b/i.exec(question)?.[0] : '';
      const orderDate = draftDate(saidDate(date || forgotten || ''), false) ?? today;
      if (orderDate > today) throw new Unclear(say('The date of a sale or purchase cannot be in the future.', 'Bikri ya kharid ki tareekh aage ki nahi ho sakti.'));
      const parties = listParties();
      const products = listProducts();
      // Only the exact name, because a similar name can be another person.
      const saved = findNamed(parties, party);
      const drafted = items.map((item) => draftItem(item, products));
      const hasGst = drafted.some((item) => item.gstRateBp);
      // The form knows the rates and the states, so it adds the GST.
      const lines = drafted.map(({ gstRateBp, ...item }) => item);
      const prepared = {
        type,
        ...(saved && { partyId: saved.id }),
        partyName: saved?.name ?? party,
        items: lines,
        loadingChargePaise: toPaise(saidNumber(loading)),
        orderDate,
        dueDate: draftDate(saidDate(due), true),
        deliveryLocation: isSaid(delivery) ? delivery : '',
        notes: isSaid(notes) ? notes : '',
      };
      checkDraft(prepared);
      const missing = [!saved && party, ...lines.filter((line) => !line.productId).map((line) => line.productName)].filter(Boolean);
      const similar = [...(saved ? [] : closeTo(parties, party)), ...lines.filter((line) => !line.productId).flatMap((line) => closeTo(products, line.productName))];
      const total = money(billTotals({ ...prepared, items: lines.map((line) => ({ ...line, gstRateBp: 0 })) }).totalPaise) + (hasGst ? say(' before GST', ', GST alag') : '');
      return {
        draft: prepared,
        reply: [
          type === 'sale' ? say(`Draft of a sale to ${prepared.partyName}, ${total}. It is not saved until you check it and save it.`, `${prepared.partyName} ko bikri ka draft, ${total}. Dekh kar save kijiye, abhi save nahi hua.`) : say(`Draft of a purchase from ${prepared.partyName}, ${total}. It is not saved until you check it and save it.`, `${prepared.partyName} se kharid ka draft, ${total}. Dekh kar save kijiye, abhi save nahi hua.`),
          missing.length && say(`Not saved in your ledger yet: ${missing.join(', ')}.`, `Ledger mein abhi nahi hai: ${missing.join(', ')}.`),
          similar.length && say(`Similar names you have: ${namesOf(similar)}.`, `Milte naam: ${namesOf(similar)}.`),
        ].filter(Boolean).join(' '),
      };
    }

    const OTHER = {
      not_in_ledger: say(
        'I can only answer from this ledger: sales, purchases, payments, who owes whom, and bills. I can also draft a sale or purchase.',
        'Main sirf is ledger se bata sakta hoon: bikri, kharid, payment, lena dena aur bill. Bikri ya kharid ka draft bhi bana sakta hoon.',
      ),
      change_or_send: say(
        'I cannot save, change, delete or send anything. I can draft a sale or purchase for you to check and save. For the rest, open the entry in the app.',
        'Main kuch save, change, delete ya send nahi kar sakta. Bikri ya kharid ka draft bana sakta hoon, save aap karenge. Baaki ke liye app mein entry kholiye.',
      ),
      unclear: say('I did not understand. Try, for example: “Who owes me money?” or “Sales last month”.', 'Samajh nahi aaya. Aise puchhiye: “Kisse paisa lena hai?” ya “Pichle mahine ki bikri”.'),
    };

    const RUN = { owed, entries, bill, top, payments, gst, draft, other: ({ reason }) => ({ reply: OTHER[reason] }) };
    try {
      const { facts, ...rest } = RUN[request.intent](request);
      return { ...rest, ...(facts?.length && { facts }) };
    } catch (error) {
      if (error instanceof Unclear) return { reply: error.message, asked: true };
      throw error;
    }
  }

  return answer;
}

// Placeholder ids let the save schema check a draft whose party or product does not exist yet.
function checkDraft({ partyId = 1, items, ...values }) {
  const checked = entry.safeParse({ ...values, partyId, items: items.map(({ productId = 1, quantity, unitPricePaise }) => ({ productId, quantity, unitPricePaise })) });
  if (!checked.success) throw new Unclear(checked.error.issues[0].message);
}

module.exports = { createAnswers };
