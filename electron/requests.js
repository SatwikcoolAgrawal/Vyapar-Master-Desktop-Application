const { z } = require('../models/validation');

const PERIODS = ['all', 'today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'this_quarter', 'last_quarter', 'this_year', 'last_year', 'this_financial_year', 'last_financial_year'];

const words = (max) => z.string().trim().max(max).transform((value) => value.replace(/\s+/g, ' '));
const name = words(120);
const count = z.number().int().min(0).max(50);
const number = z.number().min(0).max(1e9);
const direction = z.enum(['they_owe_me', 'i_owe_them', 'both']);
const tradeType = z.enum(['sale', 'purchase']);
const period = z.union([z.enum(PERIODS), z.strictObject({ from: words(30), to: words(30) })]);

// Every field is required, so the model has to decide on each one instead of quietly leaving a filter out.
const request = z.discriminatedUnion('intent', [
  z.strictObject({ intent: z.literal('owed'), direction, party: name, order: z.enum(['most', 'least']), limit: count }),
  z.strictObject({
    intent: z.literal('entries'),
    type: z.enum(['sale', 'purchase', 'any']),
    status: z.enum(['any', 'paid', 'pending', 'unpaid', 'partial', 'overdue']),
    party: name,
    product: name,
    period,
    order: z.enum(['newest', 'oldest', 'largest', 'smallest']),
    limit: count,
  }),
  z.strictObject({ intent: z.literal('bill'), number: words(30) }),
  z.strictObject({ intent: z.literal('top'), type: tradeType, by: z.enum(['party', 'product', 'month']), period, order: z.enum(['most', 'least']), limit: count }),
  z.strictObject({ intent: z.literal('payments'), direction: z.enum(['received', 'paid', 'both']), party: name, period }),
  z.strictObject({ intent: z.literal('gst'), type: z.enum(['sale', 'purchase', 'any']), period }),
  z.strictObject({
    intent: z.literal('draft'),
    type: tradeType,
    party: name,
    items: z.array(z.strictObject({ product: name, quantity: number, rate: number })).min(1).max(20),
    loading: number,
    date: words(30),
    due: words(30),
    delivery: words(120),
    notes: words(200),
  }),
  z.strictObject({ intent: z.literal('other'), reason: z.enum(['not_in_ledger', 'change_or_send', 'unclear']) }),
]);

const { $schema, ...choices } = z.toJSONSchema(request, { io: 'input' });
// Some servers accept only a schema that says it is an object.
const requestSchema = { type: 'object', ...choices };

const example = (question, answer) => `${question}\n${JSON.stringify(answer)}`;
const entries = (values) => ({ intent: 'entries', type: 'any', status: 'any', party: '', product: '', period: 'all', order: 'newest', limit: 0, ...values });
const owed = (values) => ({ intent: 'owed', direction: 'they_owe_me', party: '', order: 'most', limit: 0, ...values });
const draft = (values) => ({ intent: 'draft', type: 'sale', party: '', items: [], loading: 0, date: '', due: '', delivery: '', notes: '', ...values });

const PROMPT = [
  'You turn a question from the owner of a small Indian trading business into one JSON request. The app runs the request on the ledger and writes the answer. You never answer the question yourself.',
  '',
  'intent:',
  '- owed: who owes money, or how much is owed now. direction they_owe_me: customers owe the owner (lena hai, baaki). i_owe_them: the owner must pay (dena hai).',
  '- entries: sales, purchases or bills, how much was sold or bought, and which bills are paid, unpaid or overdue.',
  '- bill: one bill by its number.',
  '- top: best or worst customers, suppliers, products or months.',
  '- payments: money that was already received or paid.',
  '- gst: GST charged on sales or paid on purchases in a period.',
  '- draft: the owner tells you about a sale or purchase to write down.',
  '- other: not_in_ledger for anything else, such as tax advice, stock, profit, phone numbers or weather. change_or_send for requests to save, change, delete, mark or send. unclear when it makes no sense.',
  '',
  'type: sale when the owner sells (becha, bikri). purchase when the owner buys (kharida, liya).',
  'party: the name exactly as written, or "" when no name is given. product: the same.',
  'period: a listed name, or {"from","to"} with the dates as written. "all" when no time is given.',
  'limit: how many were asked for, 1 for "the most" or "the last", or 0.',
  'rate: the price of one unit, or 0 when it is not given.',
  'A short follow-up changes only that part of the previous request.',
  '',
  'Examples:',
  example('Who owes me the most?', owed({ limit: 1 })),
  example('Kisko paisa dena hai?', owed({ direction: 'i_owe_them' })),
  example('How much does Kiran owe me?', owed({ party: 'Kiran' })),
  example('How much did I sell this month?', entries({ type: 'sale', period: 'this_month' })),
  example('Which customers are late?', entries({ type: 'sale', status: 'overdue' })),
  example('Kiran se pichle mahine kya kharida?', entries({ type: 'purchase', party: 'Kiran', period: 'last_month' })),
  example('Wheat purchases since August', entries({ type: 'purchase', product: 'Wheat', period: { from: 'August', to: '' } })),
  example('Which item sold best in June?', { intent: 'top', type: 'sale', by: 'product', period: { from: 'June', to: 'June' }, order: 'most', limit: 1 }),
  example('Kiran ne kitna paisa diya?', { intent: 'payments', direction: 'received', party: 'Kiran', period: 'all' }),
  example('Sold 3 wheat at 50 and 2 rice to Kiran yesterday, pay in 10 days', draft({ party: 'Kiran', items: [{ product: 'wheat', quantity: 3, rate: 50 }, { product: 'rice', quantity: 2, rate: 0 }], date: 'yesterday', due: '10 days' })),
  example('Will it rain today?', { intent: 'other', reason: 'not_in_ledger' }),
  example('Send Kiran a reminder', { intent: 'other', reason: 'change_or_send' }),
].join('\n');

module.exports = { request, requestSchema, PROMPT };
