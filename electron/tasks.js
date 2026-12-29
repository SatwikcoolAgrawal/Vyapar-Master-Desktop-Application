const { GST_RATES_BP } = require('../models/bill.mjs');
const { TOPICS } = require('../models/help.mjs');
const { newEntry, party: partyInput, product: productInput } = require('../models/validation');
const { day, money } = require('./bills');
const { closeTo, contains, findNamed, findProduct, learntRow, namedIn, numberMeanings, readNumbers, startsInside, words } = require('./names');
const { isoDate, readDate } = require('./periods');
const { NEWEST, UNSAVED } = require('./requests');

const MAX_CHOICES = 5;
const toPaise = (value) => Math.round(value * 100);
const only = ({ id, name }) => ({ id, name });

// Read from the words and not by the model, because there are only a few ways to say it.
const METHOD_WORDS = {
  cash: /\b(cash|naq?k?ad)\b/i,
  upi: /\b(upi|g ?pay|google ?pay|phone ?pe|paytm|bhim)\b/i,
  cheque: /\b(cheque|chq|check (se|number)|by check)\b/i,
  bank: /\b(bank|neft|rtgs|imps)\b/i,
};
const UNITS = { bag: /^(bags?|bori|boriya?n?|katt[ae])$/, box: /^(box|boxes|peti)$/, kg: /^(kgs?|kilos?)$/, litre: /^(litres?|liters?|ltr)$/, ton: /^(tons?|tonnes?)$/, pcs: /^(pcs?|pieces?|nag)$/, m: /^(met(re|er)s?|mtr)$/, dozen: /^(dozens?|darjan)$/, g: /^(g|gms?|grams?)$/, quintal: /^(quintals?|qtl|kuntal)$/, ml: /^(ml|millilit(re|er)s?)$/, packet: /^(packets?|pkt)$/ };
const unitNamed = (text) => Object.keys(UNITS).find((unit) => UNITS[unit].test(text));
// "10 bag diye" is goods, so "diye" counts only right after an amount.
const PAID = /(?<!not )\b(paid|payments?|received|advance|jama|cash|upi|paytm|g ?pay|phone ?pe)\b|(\d|sau|hazaa?r)\s*(rs|rupa?ye|rupee)?\s*(de )?(diye|mile)\b/i;
const DISCOUNT = /\b(discount|chh?(oo|u)t)\b|%\s*off\b/i;
const GST_INCLUDED = /\b(incl(uding|usive|uded)?\.? (of )?(all )?(gst|tax)|(gst|tax) (included|inclusive|ke saa?th|sahit|mila ?kar))\b/i;
const RETURNED = /\b(returned|returns?|wapas|wapis|lauta\w*)\b/i;
const KAL = /\b(yesterday|tomorrow|kal|parson?)\b/gi;
const ALL_OF_IT = /\b(full|fully|all|whole|entire|clear(ed)?|settled?|mark|balance|poor[aei]|pur[aei]|sab|saar[aei]|sar[aei]|baaki|baki|chukt[aeiu]?|chuka|khatam|hisaa?b)\b/i;

// The steps are in models/help.mjs. This says the same for a question in Hindi.
const HELP_IN_HINDI = {
  sale: 'New bill kholiye, party aur product chuniye, quantity likhiye, phir Save bill dabaiye.',
  payment: 'Home par Money received ya Money paid dabaiye, party chuniye, rakam likhiye aur Save dabaiye.',
  owed: 'Home par dikhta hai kitna lena hai aur kitna dena hai. Naam dabane par uska poora hisaab khulta hai.',
  send: 'Bill kholiye aur Send on WhatsApp dabaiye. Message padhkar Send dabaiye. Pehli baar phone se code scan kijiye.',
  pdf: 'Bill kholiye aur Save as PDF dabaiye. Us file ko print kar sakte hain.',
  wrong_payment: 'Bill kholiye. Payments ke neeche galat payment ke saamne kachre ke dibbe ka nishaan dabaiye, phir Delete dabaiye.',
  change: 'Bills se bill kholiye, galti theek kijiye aur Save changes dabaiye. Hatane ke liye upar Delete dabaiye.',
  party: 'Parties kholiye, Add party dabaiye, naam aur phone likhiye aur Save dabaiye.',
  product: 'Products kholiye aur Add product dabaiye, ya product ke saamne Edit. Rate likhiye aur Save dabaiye.',
  gst: 'Business details mein GSTIN likhiye. Phir har product mein GST rate aur HSN code bhariye.',
  business: 'Business details kholiye, naam, pata, UPI ID ya bank details badliye aur Save details dabaiye.',
  design: 'Bill design kholiye, template, rang aur logo chuniye aur Save design dabaiye.',
  reports: 'Reports kholiye aur upar samay chuniye. Wahan bikri, product aur GST dikhte hain.',
  learning: 'Settings mein What the assistant has learnt dekhiye. Ek line hatayiye ya Forget everything dabaiye. Seekhna band karne ke liye Learn from what I do band kijiye.',
  accounts: 'Accounts kholiye aur mahina, quarter ya saal chuniye. Save as PDF ya Save as Excel dabaiye aur file apne accountant ko dijiye. GST portal ke liye Save GST return file dabaiye.',
  backup: 'Backup and files kholiye, Save protected backup dabaiye aur password yaad rakhiye. File pen drive par rakhiye. Wapas laane ke liye Restore from backup dabaiye.',
  text_size: 'Settings mein Text size ke neeche bada size chuniye.',
  updates: 'Naya version aane par app khud batata hai. Settings mein Updates dekhiye.',
};

// A problem the user can solve by asking again. It is shown as the reply.
class Unclear extends Error {}

const billCard = (action, { id, label, type, partyId, partyName, partyPhone, orderDate, totalPaise, balancePaise }) => ({
  kind: 'task',
  action,
  bill: { id, label, type, partyId, partyName, hasPhone: Boolean(partyPhone), orderDate, totalPaise, balancePaise },
});

function checked(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) throw new Unclear(result.error.issues[0].message);
  return result.data;
}

// Works out what the owner wants done and returns a card for it. Only a click on that card saves or sends anything.
function createTasks({ listParties, listProducts, previewEntry, splitPayment }, { question, said, now, say, findBills, allEntries, learntNames }) {
  const today = isoDate(now);
  const NO_ADVANCE = say(' Advances cannot be saved yet. Make the bill first, then add the money.', ' Advance abhi save nahi hota. Pehle bill banaiye, phir paisa jodiye.');

  // The numbers of the question that are not on the card, so nothing is left out in silence.
  const unusedNumbers = (used) => numberMeanings(question).filter((meanings) => !meanings.some((number) => used.has(number))).map((meanings) => meanings.at(-1));

  // Drops what the model filled in by itself. Every number and every other word must come from the user.
  const numbersSaid = new Set(readNumbers(said));
  const spoken = ` ${words(said)} `;
  const isSaid = (text) => words(text).split(' ').every((word) => spoken.includes(` ${word} `));
  const saidNumber = (value) => (numbersSaid.has(value) ? value : 0);
  const saidDate = (text) => {
    const numbers = readNumbers(text);
    return (numbers.length ? numbers.every((number) => numbersSaid.has(number)) : isSaid(text) || readDate(text, { now })) ? text : '';
  };

  function readDay(text, ahead) {
    if (!text) return null;
    const read = readDate(text, { ahead, now });
    if (!read) throw new Unclear(say(`I could not read the date “${text}”. Write it like 5 December.`, `“${text}” tareekh samajh nahi aayi. Aise likhiye: 5 December.`));
    return ahead ? read.to : read.from;
  }

  // The day something happened. A model that leaves out "kal" would date it today.
  function pastDay(date, isComplete = false) {
    const forgotten = date || isComplete ? '' : (/\b(yesterday|kal|parson?)\b/i.exec(question)?.[0] ?? '');
    const read = readDay(saidDate(date || forgotten), false) ?? today;
    if (read > today) throw new Unclear(say('The date cannot be in the future.', 'Tareekh aage ki nahi ho sakti.'));
    return read;
  }

  const choice = (label, make) => {
    try {
      return { label, result: make() };
    } catch (error) {
      if (error instanceof Unclear) return { label, result: { reply: error.message, asked: true } };
      throw error;
    }
  };

  // Shown on the card, so the owner sees that a word was understood from an earlier pick.
  const noted = (result, means) => (result.card && means.length ? { ...result, card: { ...result.card, means } } : result);

  // Money must not go to a party that is only spelled alike, so the owner picks one.
  function withParty(name, make) {
    const rows = listParties();
    const partial = rows.filter((row) => startsInside(row, name));
    const saved = findNamed(rows, name);
    const learnt = !saved && learntRow(rows, name, learntNames('party'));
    if (learnt) return noted(make(learnt), [{ kind: 'party', words: name, name: learnt.name }]);
    const row = saved ?? (partial.length === 1 && contains(partial[0].name, name) ? partial[0] : undefined);
    if (row) return make(row);
    const close = partial.length ? partial : closeTo(rows, name);
    if (!close.length) throw new Unclear(say(`No party is saved as “${name}”. Check the spelling.`, `“${name}” naam se koi party save nahi hai. Spelling dekh lijiye.`));
    return {
      reply: partial.length > 1
        ? say(`Which ${name} do you mean?`, `Kaun sa ${name}?`)
        : say(`No party is saved as “${name}”. Did you mean one of these?`, `“${name}” naam se koi party save nahi hai. Kya inme se koi hai?`),
      asked: true,
      // Saving a card that came from a pick teaches what these words mean.
      choices: close.slice(0, MAX_CHOICES).map((party) =>
        choice(party.name, () => {
          const result = make(party);
          return result.card ? { ...result, card: { ...result.card, picked: [{ kind: 'party', words: name, id: party.id }] } } : result;
        }),
      ),
    };
  }

  function oneBill(number, name) {
    const { typed, found } = findBills(number, name ? findNamed(listParties(), name)?.id : undefined);
    if (!found.length) throw new Unclear(/^last$/i.test(number) ? say('There is no bill yet.', 'Abhi koi bill nahi hai.') : say(`There is no bill ${typed}.`, `${typed} number ka koi bill nahi hai.`));
    return found;
  }

  const describeBill = (row) => `${row.label}, ${row.partyName}, ${day(row.orderDate)}, ${money(row.totalPaise)}`;
  const whichBill = (rows, make) => ({
    reply: say('Which bill do you mean?', 'Kaun sa bill?'),
    asked: true,
    choices: rows.slice(0, MAX_CHOICES).map((row) => choice(describeBill(row), () => make(row))),
  });

  // The unit written after the quantity. With the same quantity twice, the one next to the product.
  function saidUnit(quantity, product) {
    const matches = [...said.matchAll(new RegExp(`(?<![\\d.])${String(quantity).replace('.', '\\.')}\\s*([a-z]+)(?:\\s+(?:of\\s+)?([\\p{L}\\p{N}]+))?`, 'giu'))];
    const match = matches.length === 1 ? matches[0] : matches.find(([, , next]) => next && words(product).startsWith(words(next)));
    return match && unitNamed(match[1].toLowerCase());
  }

  function draftItem({ product, quantity, rate }, products) {
    if (!product) throw new Unclear(say('Which product is it for?', 'Kaun sa product?'));
    if (!saidNumber(quantity)) throw new Unclear(say(`How much ${product}?`, `${product} kitna?`));
    const exact = findProduct(products, product);
    const learnt = !exact && learntRow(products, product, learntNames('product'));
    const found = exact ?? (learnt || undefined);
    const inUnit = saidUnit(quantity, product);
    if (found && inUnit && inUnit !== (unitNamed(found.unit.toLowerCase()) ?? found.unit)) {
      throw new Unclear(say(`${found.name} is saved in ${found.unit}, not ${inUnit}. How many ${found.unit} is it?`, `${found.name} ${found.unit} mein save hai, ${inUnit} mein nahi. Kitna ${found.unit} hai?`));
    }
    const similar = found ? [] : closeTo(products, product).slice(0, MAX_CHOICES).map(only);
    // "10 bags for 4000" is a price for all of them, which a model may already have divided.
    const known = numbersSaid.has(rate) || numbersSaid.has(Number((rate * quantity).toFixed(2)));
    const unitPricePaise = (rate && known ? toPaise(rate) : found?.unitPricePaise) ?? 0;
    // With a similar product the owner first says if it is that one, which may already have a price.
    if (!unitPricePaise && !similar.length) throw new Unclear(say(`What is the price of one ${found?.unit ?? 'unit'} of ${found?.name ?? product}?`, `${found?.name ?? product} ka rate kya hai?`));
    const unit = found?.unit ?? inUnit ?? 'pcs';
    return { similar, means: learnt ? { kind: 'product', words: product, name: learnt.name } : null, item: { ...(found && { productId: found.id }), productName: found?.name ?? product, unit, quantity, unitPricePaise, gstRateBp: 0 } };
  }

  function draft({ type, party, items, loading, date, due, delivery, notes }) {
    if (!party || !isSaid(party)) throw new Unclear(type === 'sale' ? say('Whom did you sell to?', 'Kisko becha?') : say('Whom did you buy from?', 'Kisse kharida?'));
    if (RETURNED.test(question)) throw new Unclear(say('Returned goods cannot be saved from here. Open the bill, lower the quantity and click Save changes.', 'Wapas aaya maal yahan se save nahi hota. Bill kholiye, quantity kam kijiye aur Save changes dabaiye.'));
    // "Diya, kal paise dega": the only "kal" is the day of the payment, not of the bill.
    const isDueOnly = due && question.match(KAL)?.length === 1 && due.match(KAL);
    const orderDate = pastDay(isDueOnly ? '' : date, Boolean(due));
    const parties = listParties();
    const products = listProducts();
    // Only the exact name, because a similar name can be another person.
    const exact = findNamed(parties, party);
    const learnt = !exact && learntRow(parties, party, learntNames('party'));
    const saved = exact ?? (learnt || undefined);
    const drafted = items.map((item) => draftItem(item, products));
    // A model can lose a product in a long sentence and give its numbers to another one.
    // Words that mean another product are not a mention of the product inside them.
    const taken = drafted.flatMap(({ means }) => (means ? [{ name: means.words }] : []));
    const lost = namedIn([...products, ...taken], question).filter(({ id }) => id && drafted.every(({ item, similar }) => item.productId !== id && !similar.length));
    if (lost.length) throw new Unclear(say(`I did not get the whole bill. Write it like this: 2 ${products[0].name} at 400, 5 ${lost[0].name} at 90.`, `Poora bill samajh nahi aaya. Aise likhiye: 2 ${products[0].name} 400 mein, 5 ${lost[0].name} 90 mein.`));
    const input = checked(newEntry, {
      type,
      ...(saved && { partyId: saved.id }),
      partyName: saved?.name ?? party,
      items: drafted.map(({ item }) => item),
      loadingChargePaise: toPaise(saidNumber(loading)),
      orderDate,
      dueDate: readDay(saidDate(due), true),
      deliveryLocation: isSaid(delivery) ? delivery : '',
      notes: /\bnotes?\b/i.test(said) && isSaid(notes) ? notes : '',
    });
    const used = new Set([
      ...items.flatMap(({ quantity, rate }) => [quantity, rate, Number((quantity * rate).toFixed(2))]),
      loading,
      ...readNumbers([party, date, due, input.deliveryLocation, input.notes, ...drafted.map(({ item }, index) => (item.productId || items[index].rate ? item.productName : ''))].join(' ')),
    ]);
    const similar = { party: saved ? [] : closeTo(parties, party).slice(0, MAX_CHOICES).map(only), items: drafted.map((line) => line.similar) };
    const means = [learnt && { kind: 'party', words: party, name: learnt.name }, ...drafted.map((line) => line.means)].filter(Boolean);
    const card = { kind: 'bill', ...previewEntry(input), similar, ...(means.length && { means }) };
    const unused = unusedNumbers(used);
    // The wrong side is the worst mistake of a model, and the past bills of the party show it.
    const past = saved ? allEntries({ partyId: saved.id }) : [];
    const isOtherSide = past.length > 0 && past.every((row) => row.type !== type);
    const warning = [
      unused.length && say(`I did not use this number: ${unused.join(', ')}.`, `Yeh number bill mein nahi hai: ${unused.join(', ')}.`),
      isOtherSide && (type === 'sale' ? say(`Until now you only bought from ${saved.name}.`, `Ab tak aapne ${saved.name} se sirf kharida hai.`) : say(`Until now you only sold to ${saved.name}.`, `Ab tak aapne ${saved.name} ko sirf becha hai.`)),
      PAID.test(question) && say('The payment is not on this bill. After you save, click Add payment.', 'Payment is bill mein nahi hai. Save karke Add payment dabaiye.'),
      DISCOUNT.test(question) && say('The discount is not on this bill. Give me the lower price instead.', 'Discount is bill mein nahi hai. Kam kiya hua rate likhiye.'),
      GST_INCLUDED.test(question) && card.taxPaise > 0 && say('GST is added on top of the price you gave.', 'GST aapke rate ke upar joda gaya hai.'),
    ].filter(Boolean).map((line) => ` ${line}`).join('');
    const { partyName, totalPaise } = card.draft;
    if (similar.party.length || similar.items.some((names) => names.length)) {
      return { card, reply: say('Almost ready. Please answer the question on the bill.', 'Bill lagbhag taiyaar hai. Bill par likhe sawaal ka jawab dijiye.') + warning };
    }
    return {
      card,
      reply:
        (type === 'sale'
          ? say(`Bill for ${partyName}, ${money(totalPaise)}. Check it and click Save bill.`, `${partyName} ka bill, ${money(totalPaise)}. Dekh kar Save bill dabaiye.`)
          : say(`Purchase from ${partyName}, ${money(totalPaise)}. Check it and click Save bill.`, `${partyName} se kharid, ${money(totalPaise)}. Dekh kar Save bill dabaiye.`)) + warning,
    };
  }

  function recordPayment({ direction, party, bill, amount, full, date }) {
    const paidOn = pastDay(date);
    const methodIn = (text) => Object.keys(METHOD_WORDS).find((name) => METHOD_WORDS[name].test(text));
    // An answer such as "Ram" or "500" belongs to the question before it. A whole new payment does not.
    const isWhole = Boolean(party) && ` ${words(question)} `.includes(` ${words(party)} `) && readNumbers(question).includes(amount);
    const method = methodIn(question) ?? (isWhole ? undefined : methodIn(said)) ?? 'cash';
    const givenPaise = toPaise(saidNumber(amount));

    const make = (type, { id: partyId, name, receivablePaise, payablePaise }, row, canSwap = true) => {
      const received = type === 'sale';
      const [due, otherDue] = received ? [receivablePaise, payablePaise] : [payablePaise, receivablePaise];
      const duePaise = row ? row.balancePaise : due;
      if (row && !duePaise) throw new Unclear(say(`Bill ${row.label} is already fully paid.`, `Bill ${row.label} poora paid hai.`));
      // With money due the other way, a turned around sentence is one click away from the right card.
      const swapped = canSwap && !row && otherDue > 0 && {
        choices: [choice(received ? say(`I paid ${name}`, `Maine ${name} ko diya`) : say(`${name} paid me`, `${name} ne mujhe diya`), () => make(received ? 'purchase' : 'sale', { id: partyId, name, receivablePaise, payablePaise }, undefined, false))],
      };
      if (!duePaise) {
        const reply = received ? say(`${name} owes you nothing, so there is no bill to put this money on.`, `${name} se kuch lena nahi hai, isliye yeh paisa kisi bill par nahi likh sakte.`) : say(`You owe ${name} nothing, so there is no bill to put this money on.`, `${name} ko kuch dena nahi hai, isliye yeh paisa kisi bill par nahi likh sakte.`);
        if (!swapped) throw new Unclear(reply + NO_ADVANCE);
        const other = received ? say(` You owe ${name} ${money(otherDue)}. Is this what you meant?`, ` ${name} ko ${money(otherDue)} dena hai. Kya aap yeh kehna chahte the?`) : say(` ${name} owes you ${money(otherDue)}. Is this what you meant?`, ` ${name} se ${money(otherDue)} lena hai. Kya aap yeh kehna chahte the?`);
        return { reply: reply + other, asked: true, ...swapped };
      }
      if (!givenPaise && !(full && (row || ALL_OF_IT.test(said)))) {
        throw new Unclear(received ? say(`How much did ${name} pay? ${money(duePaise)} is due.`, `${name} ne kitna diya? ${money(duePaise)} baaki hai.`) : say(`How much did you pay ${name}? ${money(duePaise)} is due.`, `${name} ko kitna diya? ${money(duePaise)} baaki hai.`));
      }
      const amountPaise = Math.min(givenPaise || duePaise, duePaise);
      const payment = { partyId, type, ...(row && { entryId: row.id }), amountPaise, paidOn, method, note: '' };
      const what = received ? say(`${money(amountPaise)} received from ${name}.`, `${name} se ${money(amountPaise)} mila.`) : say(`${money(amountPaise)} paid to ${name}.`, `${name} ko ${money(amountPaise)} diya.`);
      const tooMuch = givenPaise > duePaise ? say(`You wrote ${money(givenPaise)}, but only ${money(duePaise)} is due. `, `Aapne ${money(givenPaise)} likha, par sirf ${money(duePaise)} baaki hai. `) : '';
      const unused = unusedNumbers(new Set([amount, ...readNumbers([party, name, date, bill, row?.label].join(' '))]));
      const warning = (unused.length ? say(` I did not use this number: ${unused.join(', ')}. Tell me one payment at a time.`, ` Yeh number payment mein nahi hai: ${unused.join(', ')}. Ek baar mein ek payment bataiye.`) : '') + (tooMuch && NO_ADVANCE);
      return {
        reply: tooMuch + what + say(' Check it and click Save payment.', ' Dekh kar Save payment dabaiye.') + warning,
        card: { kind: 'payment', payment, partyName: name, duePaise, parts: splitPayment(payment) },
        ...swapped,
      };
    };

    if (bill) {
      const forBill = (row) => {
        if (party && !words(row.partyName).includes(words(party))) throw new Unclear(say(`Bill ${row.label} is for ${row.partyName}, not ${party}.`, `Bill ${row.label} ${row.partyName} ka hai, ${party} ka nahi.`));
        return make(row.type, listParties().find(({ id }) => id === row.partyId), row);
      };
      const found = oneBill(bill, party);
      return found.length > 1 ? whichBill(found, forBill) : forBill(found[0]);
    }
    if (!party || !isSaid(party)) throw new Unclear(direction === 'received' ? say('Who paid you?', 'Kisne paisa diya?') : say('Whom did you pay?', 'Kisko paisa diya?'));
    return withParty(party, (row) => make(direction === 'received' ? 'sale' : 'purchase', row));
  }

  function billTask({ action, bill, party }) {
    if (bill === UNSAVED) throw new Unclear(say('Save the bill above first. Then use the buttons under it. For another bill, write its number.', 'Pehle upar wala bill save kijiye. Phir uske neeche ke button dabaiye. Doosre bill ke liye uska number likhiye.'));
    const make = (row) => {
      const name = `${row.label}, ${row.partyName}`;
      if (action === 'remind') {
        if (row.type !== 'sale') throw new Unclear(say(`Bill ${name} is a purchase. You have to pay it, so there is nobody to remind.`, `Bill ${name} kharid ka hai. Yeh aapko dena hai.`));
        if (!row.balancePaise) throw new Unclear(say(`Bill ${name} is fully paid, so nothing is due.`, `Bill ${name} poora paid hai, kuch baaki nahi.`));
      }
      const replies = {
        send: say(`Bill ${name}. Click Send on WhatsApp to read the message first.`, `Bill ${name}. Send on WhatsApp dabaiye, message pehle dikhega.`),
        remind: say(`${row.partyName} has to pay ${money(row.balancePaise)} for bill ${row.label}. Click Send reminder to read the message first.`, `${row.partyName} ko bill ${row.label} ka ${money(row.balancePaise)} dena hai. Send reminder dabaiye, message pehle dikhega.`),
        pdf: say(`Bill ${name}. Click Save as PDF. You can print that file.`, `Bill ${name}. Save as PDF dabaiye. Us file ko print kar sakte hain.`),
        change: say(`Bill ${name}. Open it, change what is wrong and click Save changes.`, `Bill ${name}. Ise kholiye, galti theek kijiye aur Save changes dabaiye.`),
        delete: say(`I do not delete bills. Open bill ${name}, and click Delete at the top.`, `Main bill delete nahi karta. Bill ${name} kholiye aur upar Delete dabaiye.`),
      };
      return { reply: replies[action], card: billCard(action, row) };
    };
    const select = (rows, none) => {
      if (!rows.length) throw new Unclear(none);
      return rows.length === 1 ? make(rows[0]) : whichBill(rows, make);
    };

    if (bill && !(party && /^last$/i.test(bill))) {
      return select(oneBill(bill, party).map((row) => {
        if (party && !words(row.partyName).includes(words(party))) throw new Unclear(say(`Bill ${row.label} is for ${row.partyName}, not ${party}.`, `Bill ${row.label} ${row.partyName} ka hai, ${party} ka nahi.`));
        return row;
      }));
    }
    if (!party || !isSaid(party)) throw new Unclear(say('Which bill? Write its number or the name of the party.', 'Kaun sa bill? Bill number ya party ka naam likhiye.'));
    return withParty(party, ({ id, name }) => {
      const rows = allEntries({ partyId: id, ...(action === 'remind' && { type: 'sale', status: 'pending' }) });
      const newest = bill || NEWEST.test(question);
      return select(newest ? rows.slice(0, 1) : rows, action === 'remind' ? say(`${name} owes you nothing, so there is nothing to remind about.`, `${name} se kuch lena nahi hai.`) : say(`There is no bill for ${name}.`, `${name} ka koi bill nahi hai.`));
    });
  }

  function addParty({ name, phone, address, gstin }) {
    if (!name || !isSaid(name)) throw new Unclear(say('What is the name of the party?', 'Party ka naam kya hai?'));
    const parties = listParties();
    const saved = findNamed(parties, name);
    if (saved) return { reply: say(`${saved.name} is already in your parties. You can change the details there.`, `${saved.name} pehle se hai. Details wahan badal sakte hain.`), asked: true, card: { kind: 'link', to: '/parties', label: 'Open Parties' } };
    const digits = said.replace(/\D/g, '');
    const typed = said.toUpperCase().replace(/\s/g, '');
    const party = checked(partyInput, {
      name,
      phone: phone && digits.includes(phone.replace(/\D/g, '')) ? phone : '',
      address: isSaid(address) ? address : '',
      gstin: gstin && typed.includes(gstin.toUpperCase().replace(/\s/g, '')) ? gstin.replace(/\s/g, '') : '',
    });
    const similar = closeTo(parties, name).slice(0, MAX_CHOICES).map((row) => row.name).join(', ');
    return {
      reply: say(`New party ${party.name}. Check it and click Save party.`, `Nayi party ${party.name}. Dekh kar Save party dabaiye.`) + (similar && say(` You already have: ${similar}.`, ` Pehle se hai: ${similar}.`)),
      card: { kind: 'party', party },
    };
  }

  function addProduct({ name, unit, rate, gst }) {
    if (!name || !isSaid(name)) throw new Unclear(say('What is the name of the product?', 'Product ka naam kya hai?'));
    const products = listProducts();
    const saved = findNamed(products, name);
    if (saved) return { reply: say(`${saved.name} is already in your products, at ${money(saved.unitPricePaise)} for one ${saved.unit}. You can change it there.`, `${saved.name} pehle se hai, ek ${saved.unit} ${money(saved.unitPricePaise)}. Wahan badal sakte hain.`), asked: true, card: { kind: 'link', to: '/products', label: 'Open Products' } };
    if (!saidNumber(rate)) throw new Unclear(say(`What is the price of one ${unitNamed(unit.toLowerCase()) ?? 'unit'} of ${name}?`, `${name} ka rate kya hai?`));
    const gstRateBp = Math.round(saidNumber(gst) * 100);
    if (!GST_RATES_BP.includes(gstRateBp)) throw new Unclear(say(`${gst}% is not a GST rate. Use one of these: ${GST_RATES_BP.map((bp) => bp / 100).join(', ')}.`, `${gst}% GST rate nahi hota. Inme se likhiye: ${GST_RATES_BP.map((bp) => bp / 100).join(', ')}.`));
    const product = checked(productInput, { name, unit: unitNamed(unit.toLowerCase()) ?? (unit && isSaid(unit) ? unit : 'pcs'), unitPricePaise: toPaise(rate), gstRateBp });
    const similar = closeTo(products, name).slice(0, MAX_CHOICES).map((row) => row.name).join(', ');
    return {
      reply: say(`New product ${product.name}. Check it and click Save product.`, `Naya product ${product.name}. Dekh kar Save product dabaiye.`) + (similar && say(` You already have: ${similar}.`, ` Pehle se hai: ${similar}.`)),
      card: { kind: 'product', product },
    };
  }

  function help({ topic }) {
    const { title, steps, to, action } = TOPICS[topic];
    const inHindi = say('', HELP_IN_HINDI[topic]);
    return { reply: inHindi || `${title}:\n${steps.map((step, index) => `${index + 1}. ${step}`).join('\n')}`, card: { kind: 'link', to, label: action } };
  }

  return { draft, record_payment: recordPayment, bill_task: billTask, add_party: addParty, add_product: addProduct, help };
}

module.exports = { Unclear, billCard, createTasks };
