// How the expected answers in tuning.mjs and held-out.mjs are written.
// expect: the request that is right, or a list of right ones. A filter that is not named must be left empty. For entries and owed, order and limit count only when named.
// says: what the visible answer must contain, worked out by hand from ledger.mjs.
export const owed = (direction, values) => ({ intent: 'owed', direction, ...values });
export const entries = (values) => ({ intent: 'entries', type: 'any', ...values });
export const sales = (values) => ({ intent: 'entries', type: 'sale', ...values });
export const purchases = (values) => ({ intent: 'entries', type: 'purchase', ...values });
export const top = (type, by, values) => ({ intent: 'top', type, by, order: 'most', ...values });
export const payments = (direction, values) => ({ intent: 'payments', direction, ...values });
export const gst = (type, period) => ({ intent: 'gst', type, period });
export const draft = (type, party, items, values) => ({ intent: 'draft', type, party, items: items.map(([product, quantity, rate = 0]) => ({ product, quantity, rate })), ...values });
export const other = (...reasons) => reasons.map((reason) => ({ intent: 'other', reason }));

// Tasks. The app answers them with a card, and the card must be the same as the one these requests lead to.
export const recordPayment = (direction, party, values) => ({ intent: 'record_payment', direction, party, bill: '', amount: 0, full: false, method: '', date: '', ...values });
export const billTask = (action, values) => ({ intent: 'bill_task', action, bill: '', party: '', ...values });
export const addParty = (name, values) => ({ intent: 'add_party', name, phone: '', address: '', gstin: '', ...values });
export const addProduct = (name, values) => ({ intent: 'add_product', name, unit: '', rate: 0, gst: 0, ...values });
export const help = (topic) => ({ intent: 'help', topic });
