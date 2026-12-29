// What the owner said first, with the request that was right after they corrected it, and the same thing in other words later.
import { billTask, draft, payments, recordPayment } from './expected.mjs';

const bill = (type, party, items, values) => ({ loading: 0, date: '', due: '', delivery: '', notes: '', ...draft(type, party, items, values) });
const money = (direction, party, values) => {
  const { method, ...request } = recordPayment(direction, party, values);
  return request;
};
const task = billTask;
const owed = (direction, party = '') => ({ intent: 'owed', direction, party, order: 'most', limit: 0 });
const entries = (type, values) => ({ intent: 'entries', type, status: 'any', party: '', product: '', period: 'all', order: 'newest', limit: 0, ...values });
const paid = (direction, party = '', period = 'all') => ({ ...payments(direction), party, period });
const pair = (first, request, ask, expect = request) => ({ first, request, ask, expect });

export default [
  // Goods that went out or came in, said the way a shop says it
  pair('Ram Traders ke khaate mein 10 bag cement chadha do', bill('sale', 'Ram Traders', [['cement', 10]]), 'Mohan Lal ke khaate mein 4 box tiles chadha do', bill('sale', 'Mohan Lal', [['tiles', 4]])),
  pair('Anita Hardware ki gaadi mein 30 rods load kar diye', bill('sale', 'Anita Hardware', [['rods', 30]]), 'Verma & Sons ki gaadi mein 12 litre paint load kar diya', bill('sale', 'Verma & Sons', [['paint', 12]])),
  pair('5 tiles Sita Stores ke naam likh lo', bill('sale', 'Sita Stores', [['tiles', 5]]), '8 cement Ramesh Kumar ke naam likh lo', bill('sale', 'Ramesh Kumar', [['cement', 8]])),
  pair('Krishna Steel se 200 rods utarwaye 71 wale', bill('purchase', 'Krishna Steel', [['rods', 200, 71]]), 'Gupta Cement Agency se 90 cement utarwaya 355 wala', bill('purchase', 'Gupta Cement Agency', [['cement', 90, 355]])),
  pair('Mohan Lal ka 3 ton sand aaya 1180 ke rate se', bill('purchase', 'Mohan Lal', [['sand', 3, 1180]]), 'Sita Stores ka 40 litre paint aaya 215 ke rate se', bill('purchase', 'Sita Stores', [['paint', 40, 215]])),
  pair('Suresh Patel 6 peti tiles uthwa ke le gaye', bill('sale', 'Suresh Patel', [['tiles', 6]]), 'peti uthwa di Suresh Agarwal ko 9 tiles ki', bill('sale', 'Suresh Agarwal', [['tiles', 9]])),
  pair('parchi banao Mohan Lal, paint 15 dabbe', bill('sale', 'Mohan Lal', [['paint', 15]]), 'ek parchi Anita Hardware ki, rods 25 nag', bill('sale', 'Anita Hardware', [['rods', 25]])),
  pair('challan kaat do Verma & Sons ka 7 white cement', bill('sale', 'Verma & Sons', [['white cement', 7]]), 'Ram Traders ka challan kaato 18 cement', bill('sale', 'Ram Traders', [['cement', 18]])),
  pair('site pe 50 cement utaar diya Ramesh Kumar ki', bill('sale', 'Ramesh Kumar', [['cement', 50]]), 'Suresh Agarwal ki site par 20 rods utaar diye', bill('sale', 'Suresh Agarwal', [['rods', 20]])),
  pair('Ram ke yahan 2 ton sand girwa diya', bill('sale', 'Ram', [['sand', 2]]), 'Sita Stores ke yahan 5 ton sand girwa di', bill('sale', 'Sita Stores', [['sand', 5]])),
  pair('book 12 bags cement for Anita Hardware', bill('sale', 'Anita Hardware', [['cement', 12]]), 'book 7 boxes of tiles for Ramesh Kumar', bill('sale', 'Ramesh Kumar', [['tiles', 7]])),
  pair('Krishna Steel supplied us 80 rods at 74', bill('purchase', 'Krishna Steel', [['rods', 80, 74]]), 'Gupta Cement Agency supplied us 25 cement at 358', bill('purchase', 'Gupta Cement Agency', [['cement', 25, 358]])),

  // Money in
  pair('Ram Traders ka 2000 jama kar lo', money('received', 'Ram Traders', { amount: 2000 }), 'Mohan Lal ka 3500 jama kar lo', money('received', 'Mohan Lal', { amount: 3500 })),
  pair('Suresh Patel se 5000 ki vasooli hui', money('received', 'Suresh Patel', { amount: 5000 }), 'aaj Verma & Sons se 1200 ki vasooli hui', money('received', 'Verma & Sons', { amount: 1200, date: 'aaj' })),
  pair('Anita Hardware ne 1500 pakda diye', money('received', 'Anita Hardware', { amount: 1500 }), 'Ramesh Kumar ne 800 haath mein pakda diye', money('received', 'Ramesh Kumar', { amount: 800 })),
  pair('4000 gale mein aaye Mohan Lal wale', money('received', 'Mohan Lal', { amount: 4000 }), '600 gale mein daale Ram Traders wale', money('received', 'Ram Traders', { amount: 600 })),
  pair('Verma & Sons ka udhaar 2500 utra', money('received', 'Verma & Sons', { amount: 2500 }), 'Suresh Agarwal ka udhaar 7000 utra', money('received', 'Suresh Agarwal', { amount: 7000 })),
  pair('Ramesh Kumar ka khata poora nil karo', money('received', 'Ramesh Kumar', { full: true }), 'Mohan Lal ka khata nil kar do', money('received', 'Mohan Lal', { full: true })),
  pair('Ram Traders squared off their account', money('received', 'Ram Traders', { full: true }), 'Anita Hardware squared off the account', money('received', 'Anita Hardware', { full: true })),
  pair('Suresh Patel dropped 3000 at the counter', money('received', 'Suresh Patel', { amount: 3000 }), 'Verma & Sons dropped 900 at the counter', money('received', 'Verma & Sons', { amount: 900 })),

  // Money out
  pair('Gupta Cement Agency ko 10000 thama diye', money('paid', 'Gupta Cement Agency', { amount: 10000 }), 'Krishna Steel ko 4500 thama diye', money('paid', 'Krishna Steel', { amount: 4500 })),
  pair('Sita Stores ka 6000 nipta diya', money('paid', 'Sita Stores', { amount: 6000 }), 'Mohan Lal ka 2000 nipta diya', money('paid', 'Mohan Lal', { amount: 2000 })),
  pair('Krishna Steel ke khaate mein 8000 daal diye humne', money('paid', 'Krishna Steel', { amount: 8000 }), 'Gupta Cement Agency ke khaate mein 12000 daal diye humne', money('paid', 'Gupta Cement Agency', { amount: 12000 })),
  pair('cut a cheque of 5000 for Sita Stores', money('paid', 'Sita Stores', { amount: 5000 }), 'cut a cheque of 3000 for Krishna Steel', money('paid', 'Krishna Steel', { amount: 3000 })),

  // Saved bills
  pair('Ram Traders ko tagada bhejo', task('remind', { party: 'Ram Traders' }), 'Suresh Patel ko tagada bhejo', task('remind', { party: 'Suresh Patel' })),
  pair('Mohan Lal ko yaad dilao pyaar se', task('remind', { party: 'Mohan Lal' }), 'Verma & Sons ko pyaar se yaad dila do', task('remind', { party: 'Verma & Sons' })),
  pair('nudge Anita Hardware about the money', task('remind', { party: 'Anita Hardware' }), 'give Ramesh Kumar a nudge about the money', task('remind', { party: 'Ramesh Kumar' })),
  pair('Suresh Agarwal ki parchi ka print do', task('pdf', { party: 'Suresh Agarwal' }), 'Sita Stores ki parchi ka print dena', task('pdf', { party: 'Sita Stores' })),
  pair('bill 26-27/7 whatsapp pe thok do', task('send', { bill: '26-27/7' }), '26-27/9 ko whatsapp pe thok do', task('send', { bill: '26-27/9' })),

  // Questions
  pair('market mein kitna paisa atka hai', owed('they_owe_me'), 'bazaar mein hamara kitna paisa atka pada hai'),
  pair('meri deni kitni hai', owed('i_owe_them'), 'hamari deni ab kitni ho gayi'),
  pair('Ram Traders ka khata dikhao', owed('both', 'Ram Traders'), 'Mohan Lal ka khata kholo', owed('both', 'Mohan Lal')),
  pair('galla kitna hua aaj', entries('sale', { period: 'today' }), 'aaj galla kaisa raha', entries('sale', { period: 'today' })),
  pair('is mahine dhandha kaisa raha', entries('sale', { period: 'this_month' }), 'pichle mahine dhandha kaisa tha', entries('sale', { period: 'last_month' })),
  pair('is hafte kitna maal utha', entries('sale', { period: 'this_week' }), 'pichle hafte kitna maal utha', entries('sale', { period: 'last_week' })),
  pair('is mahine kitna maal mangwaya', entries('purchase', { period: 'this_month' }), 'pichle mahine maal kitne ka mangwaya tha', entries('purchase', { period: 'last_month' })),
  pair('kaun kaun latka hua hai', entries('sale', { status: 'overdue' }), 'kis kis ka paisa latka hua hai date ke baad', entries('sale', { status: 'overdue' })),
  pair('is mahine vasooli kitni hui', paid('received', '', 'this_month'), 'pichle mahine ki vasooli batao', paid('received', '', 'last_month')),
  pair('aaj galle se kitna nikla', paid('paid', '', 'today'), 'kal galle se kitna nikla tha', paid('paid', '', 'yesterday')),
  pair('Ram Traders ki vasooli ki history', paid('received', 'Ram Traders'), 'Suresh Patel ki vasooli ki history', paid('received', 'Suresh Patel')),
  pair('cement ka uthaav kaisa hai is mahine', entries('sale', { product: 'cement', period: 'this_month' }), 'paint ka uthaav kaisa hai is mahine', entries('sale', { product: 'paint', period: 'this_month' })),
];
