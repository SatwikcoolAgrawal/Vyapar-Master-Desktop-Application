// A ledger that has been used for a while: earlier requests of many kinds, none of them one that is measured.
const PARTIES = ['Ram', 'Ram Traders', 'Ramesh Kumar', 'Suresh Patel', 'Suresh Agarwal', 'Mohan Lal', 'Anita Hardware', 'Verma & Sons', 'Sita Stores', 'Gupta Cement Agency', 'Krishna Steel'];
const PRODUCTS = ['cement', 'white cement', 'rods', 'tiles', 'paint', 'sand'];
const bill = (type, party, product, quantity, rate = 0) => ({ intent: 'draft', type, party, items: [{ product, quantity, rate }], loading: 0, date: '', due: '', delivery: '', notes: '' });
const pay = (direction, party, amount, full = false) => ({ intent: 'record_payment', direction, party, bill: '', amount, full, date: '' });
const task = (action, party) => ({ intent: 'bill_task', action, bill: '', party });
const owed = (direction, party) => ({ intent: 'owed', direction, party, order: 'most', limit: 0 });
const entries = (type, values) => ({ intent: 'entries', type, status: 'any', party: '', product: '', period: 'all', order: 'newest', limit: 0, ...values });

const KINDS = [
  (p, i, n) => [`Sold ${n} ${i} to ${p}`, bill('sale', p, i, n)],
  (p, i, n) => [`${p} ko ${n} ${i} bheja ${n + 300} ke bhaav`, bill('sale', p, i, n, n + 300)],
  (p, i, n) => [`${p} ${n} ${i} le gaya`, bill('sale', p, i, n)],
  (p, i, n) => [`${p} se ${n} ${i} kharida ${n + 60} mein`, bill('purchase', p, i, n, n + 60)],
  (p, i, n) => [`Bill for ${p}: ${n} ${i}`, bill('sale', p, i, n)],
  (p, i, n) => [`${p} ne ${n * 100} diye`, pay('received', p, n * 100)],
  (p, i, n) => [`${p} paid ${n * 150} by UPI`, pay('received', p, n * 150)],
  (p, i, n) => [`${p} ko ${n * 200} diye bank se`, pay('paid', p, n * 200)],
  (p) => [`${p} ka poora paisa aa gaya`, pay('received', p, 0, true)],
  (p) => [`Send a reminder to ${p}`, task('remind', p)],
  (p) => [`${p} ka bill print karo`, task('pdf', p)],
  (p) => [`${p} se kitna lena hai`, owed('they_owe_me', p)],
  (p) => [`How much do I owe ${p}`, owed('i_owe_them', p)],
  (p, i) => [`${p} ne kitna ${i} liya`, entries('sale', { party: p, product: i })],
  (p, i) => [`How much ${i} did ${p} buy`, entries('sale', { party: p, product: i })],
];

export default function filler(count) {
  return Array.from({ length: count }, (_, index) => {
    const [words, request] = KINDS[index % KINDS.length](PARTIES[(index * 3 + Math.floor(index / PARTIES.length)) % PARTIES.length], PRODUCTS[(index + Math.floor(index / 7)) % PRODUCTS.length], 2 + (index % 47));
    return { words, request };
  });
}
