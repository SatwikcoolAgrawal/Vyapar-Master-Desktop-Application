const { day } = require('./bills');
const { closeTo, findNamed, findProduct, isTypo, learntRow, namesOf, startsInside } = require('./names');
const { isoDate, resolvePeriod } = require('./periods');
const { Unclear, billCard, createTasks } = require('./tasks');

const MAX_ROWS = 10;
const MAX_LIMIT = 50;
const PAGE = 1000;
const STATUS_FILTERS = { paid: 'paid', not_paid: 'pending', partly_paid: 'partial', overdue: 'overdue' };

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const quantities = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const money = (paise) => rupees.format(paise / 100);
const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);

const HINGLISH = /(?<![a-z])(hai|hain|tha|thi|kitn[aei]|kya|kaun|kis|kisk[aeio]|kisne|kab|se|ka|ki|ke|ko|ne|maine|mujhe|hum|humne|aur|pichhle|pichle|is|aaj|kal|bech[aei]|bikri|khari(?:da|di|de)|lena|dena|baaki|baki|udhaar|udhar|liya|di[ye]a|batao|dikhao|mahin[ae]|hafte|saal|nahi|sabse|zyada|jyada|kam|sab|wala|wale|paisa|paise|rupaye|karo|kar|do|diye|mil[ae]|ise|isk[aio]|usk[aio]|bhej(?:o|a|e|do|na)?|bana(?:o|do)?|nikal(?:o|do)?|jod(?:o|do)?|gay[ae]|kaise)(?![a-z])/gi;
const ENGLISH_TOO = new Set(['is', 'do', 'ne', 'se', 'ke', 'ka', 'ki', 'ko', 'hum', 'kar', 'sab', 'kam', 'diya', 'mila', 'bana', 'gaya']);

// One clear Hindi word is enough. Names and English words such as "diya" and "is" look like Hindi, so it takes two of them, without "is" and "do".
function isHinglish(text) {
  if (/\p{Script=Devanagari}/u.test(text)) return true;
  const found = new Set([...text.matchAll(HINGLISH)].map(([word]) => word.toLowerCase()));
  return [...found].some((word) => !ENGLISH_TOO.has(word)) || [...found].filter((word) => word !== 'is' && word !== 'do').length > 1;
}

function createAnswers(ledger) {
  const { listParties, listProducts, listEntries, getEntry } = ledger;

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
    const isLearning = ledger.getSettings().learning !== 'off';
    const learntNames = (kind) => (isLearning ? ledger.learnt.names(kind) : []);

    // Returns the saved row and a note that says which name was used when it is not the one typed.
    function find(rows, name, kinds) {
      if (!name) return {};
      const partial = rows.filter((row) => startsInside(row, name));
      const saved = findNamed(rows, name) ?? findProductIn(rows, name, kinds);
      const learnt = !saved && learntRow(rows, name, learntNames(kinds));
      if (learnt) return { row: learnt, note: say(`“${name}” is taken as ${learnt.name}, as you picked before.\n`, `“${name}” ko ${learnt.name} mana gaya hai, jaisa aapne pehle chuna tha.\n`) };
      const row = saved ?? (partial.length === 1 ? partial[0] : undefined);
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

    function findBills(number, partyId) {
      if (/^last$/i.test(number)) return { typed: number, found: allEntries({ partyId }).sort((a, b) => b.id - a.id).slice(0, 1) };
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
      return { typed, found };
    }

    function bill({ number }) {
      const { typed, found } = findBills(number || 'last');
      const nameOf = ({ type, partyName }) => (type === 'sale' ? say(`sale to ${partyName}`, `${partyName} ko bikri`) : say(`purchase from ${partyName}`, `${partyName} se kharid`));
      if (!found.length) throw new Unclear(say(`There is no bill ${typed}.`, `${typed} number ka koi bill nahi hai.`));
      if (found.length > 1) {
        const rows = found.slice(0, MAX_ROWS).map((row) => [`${row.label}, ${nameOf(row)}, ${day(row.orderDate)}`, money(row.totalPaise)]);
        return { reply: say(`${found.length} bills have the number ${typed}. Ask with the full number.`, `${typed} number ke ${found.length} bill hain. Poora number likhiye.`), facts: list('Bills', rows, found.length) };
      }
      const [row] = found;
      const left = row.balancePaise > 0 ? say(`${money(row.balancePaise)} is not paid yet.`, `${money(row.balancePaise)} baaki hai.`) : say('It is fully paid.', 'Poora paid hai.');
      const rows = row.items.map((item) => [`${item.productName}, ${quantities.format(item.quantity)} ${item.unit}`, money(item.amountPaise)]);
      if (row.loadingChargePaise) rows.push(['Loading', money(row.loadingChargePaise)]);
      if (row.taxPaise) rows.push(['GST', money(row.taxPaise)]);
      rows.push([say('Total', 'Kul'), money(row.totalPaise)], ['Paid', money(row.paidPaise)]);
      if (row.dueDate) rows.push(['Pay by', day(row.dueDate)]);
      return { reply: `${row.label}, ${nameOf(row)}, ${day(row.orderDate)}, ${money(row.totalPaise)}. ${left}`, facts: list(row.label, rows), card: billCard('open', row) };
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

    const OTHER = {
      not_in_ledger: say(
        'I can only answer from this ledger: sales, purchases, payments, who owes whom, and bills. I can also make a bill, record a payment, or add a party or product.',
        'Main sirf is ledger se bata sakta hoon: bikri, kharid, payment, lena dena aur bill. Main bill bana sakta hoon, payment likh sakta hoon, aur party ya product jod sakta hoon.',
      ),
      change_or_send: say(
        'I cannot do that. I can make a bill, record a payment, send a bill or reminder on WhatsApp, save a PDF, or add a party or product.',
        'Yeh main nahi kar sakta. Main bill bana sakta hoon, payment likh sakta hoon, WhatsApp par bill ya yaad dilane ka message bhej sakta hoon, PDF bana sakta hoon, aur party ya product jod sakta hoon.',
      ),
      unclear: say('I did not understand. Try, for example: “Who owes me money?” or “Sales last month”.', 'Samajh nahi aaya. Aise puchhiye: “Kisse paisa lena hai?” ya “Pichle mahine ki bikri”.'),
    };

    const tasks = createTasks(ledger, { question, said, now, say, findBills, allEntries, learntNames });
    const RUN = { owed, entries, bill, top, payments, gst, ...tasks, other: ({ reason }) => ({ reply: OTHER[reason] }) };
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

module.exports = { createAnswers };
