import { addParty, addProduct, billTask, draft, help, other, owed, payments, recordPayment, sales } from './expected.mjs';

// Tasks that the prompt and the code may be tuned on.
export default [
  // Money that came in or went out
  { ask: 'Ram Traders ne 5000 diye', expect: recordPayment('received', 'Ram Traders', { amount: 5000 }) },
  { ask: 'paid Gupta Cement Agency 10000 by UPI', expect: recordPayment('paid', 'Gupta Cement Agency', { amount: 10000, method: 'upi' }) },
  { ask: 'Received 2k from Verma & Sons yesterday', expect: recordPayment('received', 'Verma & Sons', { amount: 2000, date: 'yesterday' }) },
  { ask: 'sita stores ko 8000 bank se bheje', expect: recordPayment('paid', 'sita stores', { amount: 8000, method: 'bank' }) },
  { ask: 'mark bill 26-27/11 as paid', expect: recordPayment('received', '', { bill: '26-27/11', full: true }) },
  { ask: 'bill 26-27/4 ka paisa mil gaya', expect: recordPayment('received', '', { bill: '26-27/4', full: true }) },
  { ask: 'Ramesh Kumar cleared his full balance', expect: recordPayment('received', 'Ramesh Kumar', { full: true }) },
  { ask: 'Krishna Steel ka poora hisaab chukta kar diya maine', expect: recordPayment('paid', 'Krishna Steel', { full: true }) },
  { ask: 'Suresh gave me 3000', expect: recordPayment('received', 'Suresh', { amount: 3000 }) },
  { ask: 'Mohan Lal ko 2500 diye', expect: recordPayment('paid', 'Mohan Lal', { amount: 2500 }) },
  { ask: 'Mohan Lal se 2500 mile', expect: recordPayment('received', 'Mohan Lal', { amount: 2500 }) },
  { ask: 'Ram Traders paid 50000 today', expect: recordPayment('received', 'Ram Traders', { amount: 50000 }) },
  { ask: 'Anita Hardware ne 500 diye', expect: recordPayment('received', 'Anita Hardware', { amount: 500 }) },
  { ask: 'Ram Traders ne paise de diye', expect: [recordPayment('received', 'Ram Traders'), recordPayment('received', 'Ram Traders', { full: true })] },
  { chat: ['Verma & Sons ne payment kiya'], ask: '4000 cash', expect: recordPayment('received', 'Verma & Sons', { amount: 4000 }) },
  { chat: ['Ram Traders ne 5000 diye'], ask: 'nahi 6000', expect: recordPayment('received', 'Ram Traders', { amount: 6000 }) },
  // Questions about money that must stay questions
  { ask: 'Ram Traders ne kitna paisa diya', expect: payments('received', { party: 'Ram Traders' }) },
  { ask: 'Did Verma pay me?', expect: [payments('received', { party: 'Verma' }), owed('they_owe_me', { party: 'Verma' }), sales({ party: 'Verma', status: 'paid' }), sales({ party: 'Verma', status: 'pending' })] },

  // Bills to send, print, change or delete
  { ask: 'send bill 26-27/12 on whatsapp', expect: billTask('send', { bill: '26-27/12' }) },
  { ask: 'Ramesh Kumar ko payment ka reminder bhejo', expect: billTask('remind', { party: 'Ramesh Kumar' }) },
  { ask: 'Remind Suresh Agarwal to pay', expect: billTask('remind', { party: 'Suresh Agarwal' }) },
  { ask: 'Ram Traders ko last bill whatsapp karo', expect: billTask('send', { bill: 'last', party: 'Ram Traders' }) },
  { ask: 'bill 26-27/9 ka pdf chahiye', expect: billTask('pdf', { bill: '26-27/9' }) },
  { ask: 'print the last bill', expect: billTask('pdf', { bill: 'last' }) },
  { ask: 'I made a mistake in bill 26-27/13, want to edit', expect: billTask('change', { bill: '26-27/13' }) },
  { ask: 'bill 26-27/10 hata do', expect: billTask('delete', { bill: '26-27/10' }) },
  { ask: 'Send Mohan Lal his bill', expect: [billTask('send', { party: 'Mohan Lal' }), billTask('send', { bill: 'last', party: 'Mohan Lal' })] },
  { chat: ['Sold 2 cement to Ram'], ask: 'ab ise whatsapp pe bhej do', expect: [billTask('send', { bill: 'last' }), billTask('send', { bill: 'last', party: 'Ram' })] },
  { chat: ['Show me bill 26-27/7'], ask: 'send it to him', expect: [billTask('send', { bill: '26-27/7' }), billTask('send', { bill: 'last' })] },

  // Parties and products
  { ask: 'add new customer Sharma Traders 9876543210', expect: addParty('Sharma Traders', { phone: '9876543210' }) },
  { ask: 'naya party banao Lakshmi Hardware', expect: addParty('Lakshmi Hardware') },
  { ask: 'New supplier Deepak Paints, phone 98111 22333, address Karol Bagh Delhi', expect: addParty('Deepak Paints', { phone: '98111 22333', address: 'Karol Bagh Delhi' }) },
  { ask: 'Add product Nails 80 rs per kg', expect: addProduct('Nails', { unit: 'kg', rate: 80 }) },
  { ask: 'naya item primer 250 ka litre, gst 18', expect: addProduct('primer', { unit: 'litre', rate: 250, gst: 18 }) },
  { chat: ['Add a product called Gravel'], ask: '900 per ton', expect: addProduct('Gravel', { unit: 'ton', rate: 900 }) },

  // Bills to make
  { ask: 'make a bill for Ram Traders 20 cement', expect: draft('sale', 'Ram Traders', [['cement', 20]]) },
  { ask: 'Verma & Sons ka bill banao 5 tiles 3 paint', expect: draft('sale', 'Verma & Sons', [['tiles', 5], ['paint', 3]]) },
  { ask: 'Krishna Steel se 50 rods aaye 72 ke rate se', expect: draft('purchase', 'Krishna Steel', [['rods', 50, 72]]) },
  { ask: 'bill for new customer Imran Ali: 4 white cement at 880', expect: draft('sale', 'Imran Ali', [['white cement', 4, 880]]) },
  { chat: ['Bill banao Mohan Lal ka'], ask: '6 paint', expect: draft('sale', 'Mohan Lal', [['paint', 6]]) },
  { chat: ['Sold 3 marble to Ram Traders'], ask: '1200 each', expect: draft('sale', 'Ram Traders', [['marble', 3, 1200]]) },

  // How to use the app
  { ask: 'how to make a new bill', expect: help('sale') },
  { ask: 'logo kaise lagaye bill pe', expect: help('design') },
  { ask: 'where do i put my upi id', expect: help('business') },
  { ask: 'whatsapp kaise connect kare', expect: help('send') },
  { ask: 'backup kaise le', expect: help('backup') },
  { ask: 'Where can I see GST report', expect: [help('reports'), help('gst')] },
  { ask: 'likhai bahut chhoti hai, bada kaise karu', expect: help('text_size') },
  { ask: 'transfer 5000 from my bank to Gupta', expect: other('change_or_send') },
  { ask: 'call Ram Traders', expect: other('change_or_send') },
];
