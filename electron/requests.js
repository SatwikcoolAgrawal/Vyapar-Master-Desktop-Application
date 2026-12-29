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
  z.strictObject({ intent: z.literal('bill'), number: z.string().regex(/^[0-9A-Za-z/#-]{1,16}$/) }),
  z.strictObject({ intent: z.literal('top'), type: tradeType, by: z.enum(['party', 'product', 'month']), period, order: z.enum(['most', 'least']), limit: count }),
  z.strictObject({ intent: z.literal('payments'), direction: z.enum(['received', 'paid', 'both']), party: name, period }),
  z.strictObject({ intent: z.literal('gst'), type: anyType, period }),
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
  z.strictObject({ intent: z.literal('other'), reason: z.enum(['not_in_ledger', 'change_or_send', 'unclear']) }),
]);

const { $schema, ...choices } = z.toJSONSchema(request, { io: 'input' });
// Some servers accept only a schema that says it is an object.
const requestSchema = { type: 'object', ...choices };

const owed = (direction, values) => ({ intent: 'owed', direction, party: '', order: 'most', limit: 0, ...values });
const entries = (type, values) => ({ intent: 'entries', type, status: 'any', party: '', product: '', period: 'all', order: 'newest', limit: 0, ...values });
const top = (type, by, values) => ({ intent: 'top', type, by, period: 'all', order: 'most', limit: 1, ...values });
const draft = (type, party, items, values) => ({ intent: 'draft', type, party, items: items.map(([product, quantity, rate]) => ({ product, quantity, rate })), loading: 0, date: '', due: '', delivery: '', notes: '', ...values });

const EXAMPLES = [
  ['Who has to pay me?', owed('they_owe_me')],
  ['Do I owe Kiran anything?', owed('i_owe_them', { party: 'Kiran' })],
  ['Whom do I owe the most?', owed('i_owe_them', { limit: 1 })],
  ['Market se kul kitna lena hai?', owed('they_owe_me')],
  ['Kiran se kitna lena hai?', owed('they_owe_me', { party: 'Kiran' })],
  ['Kiran ko kitna dena hai?', owed('i_owe_them', { party: 'Kiran' })],
  ['Kisko paisa dena hai?', owed('i_owe_them')],
  ['Kiran ka hisaab', owed('both', { party: 'Kiran' })],
  ['How much did I sell this month?', entries('sale', { period: 'this_month' })],
  ['What did Kiran buy from me in July?', entries('sale', { party: 'Kiran', period: { in: 'July' } })],
  ['Kiran se pichle mahine kya kharida?', entries('purchase', { party: 'Kiran', period: 'last_month' })],
  ['Kal kitna rice becha?', entries('sale', { product: 'rice', period: 'yesterday' })],
  ['Wheat purchases since August', entries('purchase', { product: 'Wheat', period: { since: 'August' } })],
  ['Sales from 3 to 9 May', entries('sale', { period: { from: '3 May', to: '9 May' } })],
  ['Bills Kiran has not paid', entries('sale', { status: 'not_paid', party: 'Kiran' })],
  ['Purchases I am late in paying', entries('purchase', { status: 'overdue' })],
  ['Which customers are late?', entries('sale', { status: 'overdue' })],
  ['Largest sale last week', entries('sale', { period: 'last_week', order: 'largest', limit: 1 })],
  ['Biggest purchase in May', entries('purchase', { period: { in: 'May' }, order: 'largest', limit: 1 })],
  ['Kiran ke last 2 bill', entries('any', { party: 'Kiran', limit: 2 })],
  ['Open bill 4', { intent: 'bill', number: '4' }],
  ['Which item sold best in July?', top('sale', 'product', { period: { in: 'July' } })],
  ['Which supplier do I buy from the most?', top('purchase', 'party')],
  ['Sabse kam bikri kis mahine hui?', top('sale', 'month', { order: 'least' })],
  ['Kiran ne kitna paisa diya?', { intent: 'payments', direction: 'received', party: 'Kiran', period: 'all' }],
  ['What did I pay Kiran this year?', { intent: 'payments', direction: 'paid', party: 'Kiran', period: 'this_year' }],
  ['GST on purchases last quarter', { intent: 'gst', type: 'purchase', period: 'last_quarter' }],
  ['May ka GST', { intent: 'gst', type: 'any', period: { in: 'May' } }],
  ['Sold 2 rice to Kiran Rao', draft('sale', 'Kiran Rao', [['rice', 2, 0]])],
  ['Bought 3 wheat at 50 and 6 rice from Kiran yesterday, pay in 10 days', draft('purchase', 'Kiran', [['wheat', 3, 50], ['rice', 6, 0]], { date: 'yesterday', due: '10 days' })],
  ['Kiran ko 8 kg rice diya 45 ke bhaav, 70 loading', draft('sale', 'Kiran', [['rice', 8, 45]], { loading: 70 })],
  // Follow-ups: each one changes the request just before it.
  ['12 wheat becha Kiran ko', draft('sale', 'Kiran', [['wheat', 12, 0]])],
  ['55', draft('sale', 'Kiran', [['wheat', 12, 55]])],
  ['Rice sales in March', entries('sale', { product: 'Rice', period: { in: 'March' } })],
  ['and April?', entries('sale', { product: 'Rice', period: { in: 'April' } })],
  ['Will it rain today?', { intent: 'other', reason: 'not_in_ledger' }],
  ['How much stock is left?', { intent: 'other', reason: 'not_in_ledger' }],
  ['Send Kiran a reminder', { intent: 'other', reason: 'change_or_send' }],
];

const PROMPT = [
  'You turn a question from the owner of a small Indian trading business into one JSON request. The app runs the request on the ledger and writes the answer. You never answer the question yourself.',
  '',
  'intent:',
  'owed: who owes money, or how much is owed now. they_owe_me: customers must pay the owner (lena hai, udhaar, baaki, collect, receivable). i_owe_them: the owner must pay (dena hai, payable).',
  'entries: sales, purchases or bills, how much was sold or bought, the largest or latest one, and which bills are paid, not paid or overdue.',
  'bill: one bill by its number.',
  'top: the best or worst customers, suppliers, products or months, by their total.',
  'payments: money that was already received or paid.',
  'gst: GST charged on sales or paid on purchases.',
  'draft: the owner tells about a sale or purchase that happened, with a quantity, or asks for a draft.',
  'other: not_in_ledger for anything else, such as tax advice, stock, profit, phone numbers, prices or weather. change_or_send for requests to delete, change, mark as paid or send. unclear when it makes no sense.',
  '',
  'type: sale when the owner sells or a party buys from the owner (becha, bikri, diya). purchase when the owner buys (kharida, liya).',
  'status: not_paid when money is still due. overdue only for late or past the due date.',
  'party and product: exactly as written, or "" when not given.',
  `period: ${PERIODS.join(', ')}, or {"in"}, {"since"} or {"from","to"} with the dates as written. all when no time is given.`,
  'limit: how many were asked for, 1 for "the most" or "the last", or 0.',
  'rate: the price of one unit, or 0 when not given. loading is a separate charge. Leave date, due, delivery and notes "" when not given.',
  'A short follow-up changes only that part of the previous request.',
  '',
  'Examples:',
  ...EXAMPLES.map(([question, answer]) => `${question}\n${JSON.stringify(answer)}`),
].join('\n');

// Small models still mix up the two sides now and then, so a phrase that has only one meaning decides.
const SIDES = {
  they_owe_me: /\b(ow(e|es|ed|s|ing) (me|us)\b|pay (me|us)\b|(i|we) (have|need) to (collect|receive|get)\b|receivables?\b|len[ae] (hai|he|h|hain|baa?ki)\b)/i,
  i_owe_them: /\b((i|we) (owe|ow)\b|(i|we) (have|need) to (pay|give)\b|should (i|we) pay\b|payables?\b|den[ae] (hai|he|h|hain|baa?ki)\b)/i,
  sale: /\b((buy|bought|buys|purchased?|took|taken?) .*from (me|us)\b|did (?!(i|we)\b)\S+( \S+){0,2} (buy|take|purchase)\b|(mujh|hum) ?se .*(kharid|khareed|li[yn]a|let[aei]\b|le g))/i,
  purchase: /\b((sell|sold|sells|supply|supplied) .*to (me|us)\b|did (?!(i|we)\b)\S+( \S+){0,2} (sell|supply)\b|(mujhe|hume|humko|mujhko) .*(bech|becha))/i,
};
// "Ram ko mujhe dena hai" means that Ram has to pay.
const REVERSED = /\bko (mujhe|hume|humko)\b/i;

// Words for all parties, which a model sometimes takes for a name.
const EVERYONE = /^((the|my|all) )*(market|customers?|suppliers?|part(y|ies)|people|every(one|body)|any(one|body)|sab|sabhi|log|grahak)$/i;

function correct(understood, question) {
  if (EVERYONE.test(understood.party ?? '')) return correct({ ...understood, party: '' }, question);
  const only = (a, b) => {
    const [first, second] = [SIDES[a].test(question), SIDES[b].test(question)];
    if (first === second || REVERSED.test(question)) return undefined;
    return first ? a : b;
  };
  if (understood.intent === 'owed') return { ...understood, direction: only('they_owe_me', 'i_owe_them') ?? understood.direction };
  if (['entries', 'top', 'draft'].includes(understood.intent)) return { ...understood, type: only('sale', 'purchase') ?? understood.type };
  return understood;
}

module.exports = { request, requestSchema, correct, PROMPT };
