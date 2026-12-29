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
