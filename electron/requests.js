const { TOPICS } = require('../models/help.mjs');
const { readNumbers, words: plainWords } = require('./names');
const { z } = require('../models/validation');

const PERIODS = ['all', 'today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'this_quarter', 'last_quarter', 'this_year', 'last_year', 'this_financial_year', 'last_financial_year'];

const words = (max) => z.string().trim().max(max).transform((value) => value.replace(/\s+/g, ' '));
const name = words(120);
const date = words(30);
const count = z.number().int().min(0).max(50);
const number = z.number().min(0).max(1e9);
const tradeType = z.enum(['sale', 'purchase']);
const anyType = z.enum(['sale', 'purchase', 'any']);
const period = z.union([z.enum(PERIODS), z.strictObject({ in: date }), z.strictObject({ since: date }), z.strictObject({ from: date, to: date })]);

// "last" is the newest bill, so "send it" works without telling the model which bill was saved.
const billNumber = z.string().regex(/^[0-9A-Za-z/#-]{0,16}$/);

// Every field is required, so the model has to decide on each one instead of quietly leaving a filter out.
const request = z.discriminatedUnion('intent', [
  z.strictObject({ intent: z.literal('owed'), direction: z.enum(['they_owe_me', 'i_owe_them', 'both']), party: name, order: z.enum(['most', 'least']), limit: count }),
  z.strictObject({
    intent: z.literal('entries'),
    type: anyType,
    status: z.enum(['any', 'paid', 'not_paid', 'partly_paid', 'overdue']),
    party: name,
    product: name,
    period,
    order: z.enum(['newest', 'oldest', 'largest', 'smallest']),
    limit: count,
  }),
  z.strictObject({ intent: z.literal('bill'), number: billNumber }),
  z.strictObject({ intent: z.literal('top'), type: tradeType, by: z.enum(['party', 'product', 'month']), party: name, product: name, period, order: z.enum(['most', 'least']), limit: count }),
  z.strictObject({ intent: z.literal('payments'), direction: z.enum(['received', 'paid', 'both']), party: name, period }),
  z.strictObject({ intent: z.literal('gst'), type: anyType, party: name, period }),
  z.strictObject({
    intent: z.literal('draft'),
    type: tradeType,
    party: name,
    items: z.array(z.strictObject({ product: name, quantity: number, rate: number })).min(1).max(20),
    loading: number,
    date,
    due: date,
    delivery: words(120),
    notes: words(200),
  }),
  z.strictObject({ intent: z.literal('record_payment'), direction: z.enum(['received', 'paid']), party: name, bill: billNumber, amount: number, full: z.boolean(), date }),
  z.strictObject({ intent: z.literal('bill_task'), action: z.enum(['send', 'remind', 'pdf', 'change', 'delete']), bill: billNumber, party: name }),
  z.strictObject({ intent: z.literal('add_party'), name, phone: words(20), address: words(300), gstin: words(20) }),
  z.strictObject({ intent: z.literal('add_product'), name, unit: words(20), rate: number, gst: z.number().min(0).max(100) }),
  z.strictObject({ intent: z.literal('help'), topic: z.enum(Object.keys(TOPICS)) }),
  z.strictObject({ intent: z.literal('other'), reason: z.enum(['not_in_ledger', 'change_or_send', 'unclear']) }),
]);

const { $schema, ...choices } = z.toJSONSchema(request, { io: 'input' });
// Some servers accept only a schema that says it is an object.
const requestSchema = { type: 'object', ...choices };

const owed = (direction, values) => ({ intent: 'owed', direction, party: '', order: 'most', limit: 0, ...values });
const entries = (type, values) => ({ intent: 'entries', type, status: 'any', party: '', product: '', period: 'all', order: 'newest', limit: 0, ...values });
const top = (type, by, values) => ({ intent: 'top', type, by, party: '', product: '', period: 'all', order: 'most', limit: 1, ...values });
const draft = (type, party, items, values) => ({ intent: 'draft', type, party, items: items.map(([product, quantity, rate]) => ({ product, quantity, rate })), loading: 0, date: '', due: '', delivery: '', notes: '', ...values });

const pay = (direction, party, values) => ({ intent: 'record_payment', direction, party, bill: '', amount: 0, full: false, date: '', ...values });
const task = (action, values) => ({ intent: 'bill_task', action, bill: '', party: '', ...values });

const EXAMPLES = [
  ['Who has to pay me?', owed('they_owe_me')],
  ['Do I owe Kiran anything?', owed('i_owe_them', { party: 'Kiran' })],
  ['Does Kiran owe me anything?', owed('they_owe_me', { party: 'Kiran' })],
  ['Whom do I owe the most?', owed('i_owe_them', { limit: 1 })],
  ['Top 5 customers who owe me', owed('they_owe_me', { limit: 5 })],
  ['Market se kul kitna lena hai?', owed('they_owe_me')],
  ['Kiran se kitna lena hai?', owed('they_owe_me', { party: 'Kiran' })],
  ['Kiran ko kitna dena hai?', owed('i_owe_them', { party: 'Kiran' })],
  ['Kisko paisa dena hai?', owed('i_owe_them')],
  ['Kiran ka hisaab', owed('both', { party: 'Kiran' })],
  ['How much did I sell this month?', entries('sale', { period: 'this_month' })],
  ['What did Kiran buy from me in July?', entries('sale', { party: 'Kiran', period: { in: 'July' } })],
  ['How much wheat did Kiran take?', entries('sale', { party: 'Kiran', product: 'wheat' })],
  ['Kiran se pichle mahine kya kharida?', entries('purchase', { party: 'Kiran', period: 'last_month' })],
  ['Kal kitna rice becha?', entries('sale', { product: 'rice', period: 'yesterday' })],
  ['Wheat purchases since August', entries('purchase', { product: 'Wheat', period: { since: 'August' } })],
  ['Sales from 3 to 9 May', entries('sale', { period: { from: '3 May', to: '9 May' } })],
  ['Bills Kiran has not paid', entries('sale', { status: 'not_paid', party: 'Kiran' })],
  ['Fully paid bills', entries('any', { status: 'paid' })],
  ['Purchases I am late in paying', entries('purchase', { status: 'overdue' })],
  ['Which customers are late?', entries('sale', { status: 'overdue' })],
  ['Largest sale last week', entries('sale', { period: 'last_week', order: 'largest', limit: 1 })],
  ['Biggest purchase ever', entries('purchase', { order: 'largest', limit: 1 })],
  ['Kiran ke last 2 bill', entries('any', { party: 'Kiran', limit: 2 })],
  ['Open bill 4', { intent: 'bill', number: '4' }],
  ['Which item sold best in July?', top('sale', 'product', { period: { in: 'July' } })],
  ['What does Kiran buy the most?', top('sale', 'product', { party: 'Kiran' })],
  ['Who buys the most rice?', top('sale', 'party', { product: 'rice' })],
  ['Which supplier do I buy from the most?', top('purchase', 'party')],
  ['Sabse kam bikri kis mahine hui?', top('sale', 'month', { order: 'least' })],
  ['Kiran ne kitna paisa diya?', { intent: 'payments', direction: 'received', party: 'Kiran', period: 'all' }],
  ['Aaj kitna paisa diya?', { intent: 'payments', direction: 'paid', party: '', period: 'today' }],
  ['What did I pay Kiran this year?', { intent: 'payments', direction: 'paid', party: 'Kiran', period: 'this_year' }],
  ['GST on purchases last quarter', { intent: 'gst', type: 'purchase', party: '', period: 'last_quarter' }],
  ['May ka GST', { intent: 'gst', type: 'any', party: '', period: { in: 'May' } }],
  ['Sold 2 rice to Kiran Rao', draft('sale', 'Kiran Rao', [['rice', 2, 0]])],
  ['Kiran 4 wheat le gaya 55 ke hisaab se', draft('sale', 'Kiran', [['wheat', 4, 55]])],
  ['Bought 3 wheat at 50 and 6 rice from Kiran yesterday, pay in 10 days', draft('purchase', 'Kiran', [['wheat', 3, 50], ['rice', 6, 0]], { date: 'yesterday', due: '10 days' })],
  ['Kal Kiran ko 8 kg rice diya 45 ke bhaav, 70 loading', draft('sale', 'Kiran', [['rice', 8, 45]], { loading: 70, date: 'kal' })],
  ['Kiran ne 3000 diye', pay('received', 'Kiran', { amount: 3000 })],
  ['Paid Kiran 450 by UPI yesterday', pay('paid', 'Kiran', { amount: 450, date: 'yesterday' })],
  ['Kiran ko 700 rupaye bank se bheje', pay('paid', 'Kiran', { amount: 700 })],
  ['Mark bill 4 as paid', pay('received', '', { bill: '4', full: true })],
  ['Kiran ne poora hisaab chukta kar diya', pay('received', 'Kiran', { full: true })],
  ['Kiran ka saara baaki aa gaya', pay('received', 'Kiran', { full: true })],
  ['Send bill 4 on WhatsApp', task('send', { bill: '4' })],
  ['Kiran ko WhatsApp par bolo ki paise de de', task('remind', { party: 'Kiran' })],
  ['Print Kiran bill', task('pdf', { party: 'Kiran' })],
  ['Kiran ka last bill print karna hai', task('pdf', { bill: 'last', party: 'Kiran' })],
  ['Bill 4 mein rate galat hai, theek karo', task('change', { bill: '4' })],
  ['Remove bill 4', task('delete', { bill: '4' })],
  ['Naya customer jodo Kiran Rao 9000000001', { intent: 'add_party', name: 'Kiran Rao', phone: '9000000001', address: '', gstin: '' }],
  ['Add item wheat, 50 per kg, 5% GST', { intent: 'add_product', name: 'wheat', unit: 'kg', rate: 50, gst: 5 }],
  ['How do I put my logo on the bill?', { intent: 'help', topic: 'design' }],
  ['Galat payment kaise hatau?', { intent: 'help', topic: 'wrong_payment' }],
  ['Bill delete kaise karte hain?', { intent: 'help', topic: 'change' }],
  // Follow-ups: each one changes the request just before it.
  ['12 wheat becha Kiran ko', draft('sale', 'Kiran', [['wheat', 12, 0]])],
  ['55', draft('sale', 'Kiran', [['wheat', 12, 55]])],
  ['nahi, 10 wheat', draft('sale', 'Kiran', [['wheat', 10, 55]])],
  ['Send it to him', task('send', { bill: 'last' })],
  ['Rice sales in March', entries('sale', { product: 'Rice', period: { in: 'March' } })],
  ['and April?', entries('sale', { product: 'Rice', period: { in: 'April' } })],
  ['How can I pay less tax?', { intent: 'other', reason: 'not_in_ledger' }],
  ['How much stock is left?', { intent: 'other', reason: 'not_in_ledger' }],
  ['Call Kiran', { intent: 'other', reason: 'change_or_send' }],
];

const PROMPT = [
  'You turn a question from the owner of a small Indian trading business into one JSON request. The app answers it from the ledger, or shows a card that the owner checks and saves. You never answer yourself.',
  '',
  'intent:',
  'owed: who owes money, or how much is owed now. they_owe_me: customers must pay the owner (lena hai, udhaar, baaki, collect, receivable). i_owe_them: the owner must pay (dena hai, payable).',
  'entries: sales, purchases or bills, how much was sold or bought, the largest or latest one, and which bills are paid, not paid or overdue.',
  'bill: one bill by its number.',
  'top: the best or worst customers, suppliers, products or months, by their total.',
  'payments: money that was already received or paid.',
  'gst: GST charged on sales or paid on purchases.',
  'draft: make a bill. The owner tells about goods that were sold or bought, with a quantity, or asks for a bill.',
  'record_payment: money that was just received or paid, with no goods. full is true when all of it is cleared or a bill is marked as paid. amount is 0 when not given.',
  'bill_task: send a bill, remind a customer to pay, save a pdf or print, change or delete a bill. bill is its number, "last", or "".',
  'add_party, add_product: save a new customer, supplier or product.',
  `help: how or where to do something in the app. topic is one of these: ${Object.entries(TOPICS).map(([key, { title }]) => `${key} (${title})`).join(', ')}.`,
  'other: not_in_ledger for anything else, such as tax advice, stock, profit, phone numbers, prices or weather. change_or_send for a phone call, an email or a bank transfer. unclear when it makes no sense.',
  '',
  'type: sale when the owner or the shop sells, or a party buys or takes from the owner (becha, bikri, diya, mujhse liya). purchase when the owner or the shop buys, or a party sells to the owner (kharida, liya).',
  'status: paid only for fully paid bills. not_paid when money is still due. overdue only for late or past the due date.',
  'party and product: exactly as written, or "" when not given.',
  `period: ${PERIODS.join(', ')}, or {"in"}, {"since"} or {"from","to"} with the dates as written. all when no time is given.`,
  'limit: how many were asked for, 1 for "the most" or "the last", or 0.',
  'rate: the price of one unit, or 0 when not given. loading is a separate charge. Leave date, due, delivery and notes "" when not given.',
  'A short follow-up changes only that part of the previous request.',
  '',
  'Examples:',
  ...EXAMPLES.map(([question, answer]) => `${question}\n${JSON.stringify(answer)}`),
].join('\n');

// Words for all parties, which a model sometimes takes for a name.
const EVERYONE = /^((the|my|all) )*(market|customers?|suppliers?|part(y|ies)|people|every(one|body)|any(one|body)|all|sab|sabhi|log|grahak)$/i;

// The one wording that small models keep turning around: who buys "from me" is a customer.
const BOUGHT_FROM_ME = /\b(buy|buys|bought|take|takes|took|taken|purchased)\b.* from (me|us)\b|\b(mujhse|humse)\b.*\b(kharid|khareed|liya|li|let[aei])/i;
const ABOUT_ME = /\b(i|we|maine|humne)\b/i;

// Small models answer "sabse kam" with the most, which is a wrong answer that looks right.
const LEAST = /\bsabse (kam|chh?ot[aei])\b|(?<!at )\b(least|smallest|lowest|fewest)\b/i;
const MOST = /\bsabse (zyada|jyada|bad[aei])\b|\b(most|largest|biggest|highest)\b/i;
const LEAST_ORDERS = { owed: 'least', top: 'least', entries: 'smallest' };

const CUSTOMER = /\b(customers?|grahak)\b/i;
const SUPPLIER = /\bsuppliers?\b/i;

// "Payment ke liye message karo" is a reminder, not the bill.
const ABOUT_DUES = /\b(payment|paisa|paise|dues?|baa?ki|udhaa?r)\b/i;

const TOOK_AWAY = /\ble (gay[aei]|gai)\b/i;
const NEWEST = /\b(last|latest|newest|recent|aakhri|akhri|abhi)\b/i;
// "Send it" means the bill that was just shown or saved.
const THAT_ONE = /\b(it|this|that|ise|isko|iska|use|usko|uska|yeh?|wahi|woh?)\b/i;
// Stands for the bill on a card that is not saved, so an older bill is not sent in its place.
const UNSAVED = 'not saved';
const FULL_NUMBER = /\b\d\d-\d\d\/\d+\b|#\d+\b/g;
const ONLY_AMOUNT = /^\W*(rs\.?|₹)?\s*[\d,.]+\s*\S*\W*$/i;
const ADDS = /\b(add|new|create|save|register|nay[aei]|jodo|jod|banao|bana)\b/i;

// The app asked "Who paid you?" or "How much?", so a bare name or amount goes with the task before it.
function finish(understood, question, previous) {
  const isTask = ['draft', 'record_payment', 'bill_task'].includes(understood.intent);
  if (isTask && !understood.party && !understood.bill && previous?.party) return finish({ ...understood, party: previous.party }, question, previous);
  if (!['draft', 'record_payment', 'bill_task'].includes(previous?.intent)) return understood;
  if (understood.intent === 'add_party' && !previous.party && !previous.bill && !ADDS.test(question)) return { ...previous, party: understood.name };
  if (understood.intent === 'record_payment' && previous.intent === 'record_payment' && ONLY_AMOUNT.test(question)) return { ...previous, amount: understood.amount, full: false };
  return understood;
}

const patternOf = (party) => party.replace(/[^\p{L}\p{M}\p{N}\s]/gu, '.').replace(/\s+/g, '\\s+');

// "Ram took 5 bags" and "Ram ne 5 bag uthaye" are sales, because Ram has the goods now.
const hasTaken = (party, question) =>
  Boolean(party) && new RegExp(`${patternOf(party)}\\s+(took|takes|bought|buys|picked|ne\\b.*\\b(uthay[aei]|liy[ae]|khar[ei]+d[aei]|manga?y[aei]))\\b`, 'iu').test(question);

// "Ram ne 500 diye" is money from Ram and "Ram ko 500 diye" is money to Ram. The word next to the name has one meaning.
function directionOf(party, question) {
  if (!party) return undefined;
  const name = patternOf(party);
  const says = (pattern) => new RegExp(pattern, 'iu').test(question);
  const received = says(`${name}\\s+(ne|paid|gave|sent)\\b`) || says(`\\b(received|got|collected|took)\\b.*\\bfrom\\s+${name}`) || says(`${name}\\s+se\\b.*\\b(mil[aei]|aay[ae]|liy[ae])\\b`);
  const paid = (says(`${name}\\s+ko\\b`) && !says('\\b(mujhe|hume|humko)\\b')) || (says('\\b(maine|humne)\\b') && says('\\b(diy[ae]|chuk[ae]|chukta|bhej[ae])\\b')) || says(`\\b(paid|gave|sent)\\s+(to\\s+)?${name}`) || says(`\\b(i|we)\\s+(have\\s+)?(paid|gave|given|sent)\\b.*\\bto\\s+${name}`);
  if (received === paid) return undefined;
  return received ? 'received' : 'paid';
}

function correct(request, question, previous) {
  const understood = finish(request, question, previous);
  const { party, type, intent, bill } = understood;
  const numbers = question.match(FULL_NUMBER) ?? [];
  const isSale = (BOUGHT_FROM_ME.test(question) || (intent === 'draft' && (TOOK_AWAY.test(question) || hasTaken(party, question)))) && !ABOUT_ME.test(question);
  const wasJustMade = previous?.intent === 'bill' && previous.number === 'last';
  // "Abhi bhejo" means send it now, not the newest bill.
  const isUnsaved =
    intent === 'bill_task' && previous?.intent === 'draft' && /^(last)?$/i.test(bill) && !numbers.length && (!party || party === previous.party) && !NEWEST.test(question.replace(/\babhi\b/gi, ''));
  if (isUnsaved) return { ...understood, bill: UNSAVED, party: '' };
  const wantsLeast = LEAST.test(question) && !MOST.test(question);
  return {
    ...understood,
    ...(wantsLeast && LEAST_ORDERS[intent] && { order: LEAST_ORDERS[intent] }),
    ...(EVERYONE.test(party ?? '') && { party: '' }),
    ...(intent === 'top' && CUSTOMER.test(question) !== SUPPLIER.test(question) && { type: CUSTOMER.test(question) ? 'sale' : 'purchase' }),
    ...(type === 'purchase' && isSale && { type: 'sale' }),
    ...(['record_payment', 'payments'].includes(intent) && { direction: directionOf(party, question) ?? understood.direction }),
    // A bill that nobody named would be sent or printed instead of the right one.
    ...(/^last$/i.test(bill ?? '') && !NEWEST.test(question) && !THAT_ONE.test(question) && !wasJustMade && { bill: '' }),
    ...(understood.action === 'send' && party && !bill && ABOUT_DUES.test(question) && !/\bbills?\b/i.test(question) && { action: 'remind' }),
    ...(numbers.includes(understood.date) && { date: '' }),
    // The full number is copied from the question, because a model can shorten it to another bill.
    ...(numbers.length === 1 && bill !== undefined && { bill: numbers[0] }),
    ...(numbers.length === 1 && intent === 'bill' && { number: numbers[0] }),
  };
}

const NAMED = ['party', 'product', 'name', 'phone', 'address', 'gstin', 'delivery', 'notes', 'date', 'due', 'bill', 'number'];
const COUNTED = ['quantity', 'rate', 'amount', 'loading', 'gst', 'limit'];

// Every name, number and date of the request is in the text, so nothing on it can come from anywhere else.
function grounded(understood, text) {
  const numbers = new Set(readNumbers(text));
  const spoken = ` ${plainWords(text)} `;
  const isSaid = (value) => plainWords(value).split(' ').every((word) => spoken.includes(` ${word} `));
  const check = (key, value) => {
    if (Array.isArray(value)) return value.every((item) => check('', item));
    if (value && typeof value === 'object') return Object.entries(value).every(([inner, part]) => check(key === 'period' ? 'date' : inner, part));
    if (COUNTED.includes(key)) return value === 0 || (key === 'limit' && value === 1) || numbers.has(value);
    if (NAMED.includes(key)) return !value || value === 'last' || isSaid(value);
    return true;
  };
  return check('', understood);
}

module.exports = { grounded, request, requestSchema, correct, NEWEST, PROMPT, UNSAVED };
