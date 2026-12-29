import { addParty, addProduct, billTask, draft, help, recordPayment } from './expected.mjs';

export default [
  // Bills to make
  { ask: 'Anita Hardware ko aaj 35 rods bheje 94 ke hisaab se', expect: draft('sale', 'Anita Hardware', [['rods', 35, 94]]) },
  { ask: 'Bill for Verma & Sons: 9 white cement, 3 boxes tiles', expect: draft('sale', 'Verma & Sons', [['white cement', 9], ['tiles', 3]]) },
  { ask: 'I bought 6 tons of sand from Mohan Lal at 1150 today', expect: draft('purchase', 'Mohan Lal', [['sand', 6, 1150]]) },
  { ask: 'gupta cement agency se 80 bori cement manga liya 365 wala', expect: draft('purchase', 'gupta cement agency', [['cement', 80, 365]]) },
  { ask: 'Create an invoice for Suresh Agarwal, 45 litres of paint at 298', expect: draft('sale', 'Suresh Agarwal', [['paint', 45, 298]]) },
  { ask: 'ramesh kumar 11 bag cement le gaya', expect: draft('sale', 'ramesh kumar', [['cement', 11]]) },
  { ask: 'yesterday I sold 14 rods to Ram Traders for 93 each', expect: draft('sale', 'Ram Traders', [['rods', 14, 93]], { date: 'yesterday' }) },
  { chat: ['sold tiles to suresh patel'], ask: '22 box', expect: draft('sale', 'suresh patel', [['tiles', 22]]) },

  // Money in and out
  { ask: 'Anita Hardware paid 1300', expect: recordPayment('received', 'Anita Hardware', { amount: 1300 }) },
  { ask: 'ramesh kumar ne 4500 gpay kiye', expect: recordPayment('received', 'ramesh kumar', { amount: 4500, method: 'upi' }) },
  { ask: 'I gave 6000 cash to Mohan Lal for the sand', expect: recordPayment('paid', 'Mohan Lal', { amount: 6000, method: 'cash' }) },
  { ask: 'gupta cement agency ko kal 12000 neft kiya', expect: recordPayment('paid', 'gupta cement agency', { amount: 12000, method: 'bank', date: 'kal' }) },
  { ask: 'Suresh Patel cleared everything he owed', expect: recordPayment('received', 'Suresh Patel', { full: true }) },
  { ask: 'collected 9000 from verma & sons', expect: recordPayment('received', 'verma & sons', { amount: 9000 }) },
  { ask: 'bill 26-27/8 ka 3000 aaya upi se', expect: recordPayment('received', '', { bill: '26-27/8', amount: 3000, method: 'upi' }) },
  { chat: ['krishna steel ko paisa bheja'], ask: '8000', expect: recordPayment('paid', 'krishna steel', { amount: 8000 }) },

  // Work on a saved bill
  { ask: 'Send the last bill to the customer', expect: billTask('send', { bill: 'last' }) },
  { ask: 'suresh agarwal ko payment ke liye message karo', expect: billTask('remind', { party: 'suresh agarwal' }) },
  { ask: 'I need a pdf of 26-27/9', expect: billTask('pdf', { bill: '26-27/9' }) },
  { ask: 'Change the quantity in bill 26-27/7', expect: billTask('change', { bill: '26-27/7' }) },
  { ask: 'verma & sons ka naya wala bill hata do', expect: billTask('delete', { bill: 'last', party: 'verma & sons' }) },

  // New parties and products
  { ask: 'Save a new customer called Deepak Electricals, 9811122233', expect: addParty('Deepak Electricals', { phone: '9811122233' }) },
  { ask: 'naya supplier hai om marbles', expect: addParty('om marbles') },
  { ask: 'Add product Putty, 780 per bag, 18% GST', expect: addProduct('Putty', { unit: 'bag', rate: 780, gst: 18 }) },
  { ask: 'taar naam ka product jodo 55 rupaye meter', expect: addProduct('taar', { unit: 'meter', rate: 55 }) },

  // Questions about the app
  { ask: 'I typed a payment twice, how can I remove one?', expect: help('wrong_payment') },
  { ask: 'screen par likha hua padhne me nahi aata, bada karo', expect: help('text_size') },
  { ask: 'computer kharab ho gaya to data kaise bachega', expect: help('backup') },
  { ask: 'Where do I change my shop address?', expect: help('business') },
  { ask: 'bill par apni dukan ka logo kaise aayega', expect: help('design') },
];
