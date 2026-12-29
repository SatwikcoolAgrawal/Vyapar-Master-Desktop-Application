import { addParty, addProduct, billTask, draft, help, recordPayment, other } from './expected.mjs';

export default [
  // Bills to make
  { ask: 'ram traders ko 40 bag cement diya 415 k rate se', expect: draft('sale', 'ram traders', [['cement', 40, 415]]) },
  { ask: 'ramesh kumar ne mujhse 20 bag cement aur 15 rods liye', expect: draft('sale', 'ramesh kumar', [['cement', 20], ['rods', 15]]) },
  { ask: 'krishna steel ne 200 rods bheje 71 rs wale', expect: draft('purchase', 'krishna steel', [['rods', 200, 71]]) },
  { ask: 'Got 50 boxes of tiles from Sita Stores at 510, have to pay by 20 January', expect: draft('purchase', 'Sita Stores', [['tiles', 50, 510]], { due: '20 January' }) },
  { ask: 'mohan lal se 3 ton sand aaya 1150/- ton, loading 400 alag', expect: draft('purchase', 'mohan lal', [['sand', 3, 1150]], { loading: 400 }) },
  { ask: 'anita hardware 12 dabbe tiles le gaye 660 k hisab se udhaar me', expect: draft('sale', 'anita hardware', [['tiles', 12, 660]]) },
  { ask: 'Sold 2 ton sand, 30 rods at 95 and 5 litre paint to Verma & Sons', expect: draft('sale', 'Verma & Sons', [['sand', 2], ['rods', 30, 95], ['paint', 5]]) },
  { ask: 'pooja enterprises ko 8 box tiles becha 700 rs box', expect: draft('sale', 'pooja enterprises', [['tiles', 8, 700]]) },
  { ask: 'gupta cement agency se 100 bori cement mangwaya tha wo aa gya, 355 ka pada', expect: draft('purchase', 'gupta cement agency', [['cement', 100, 355]]) },
  { ask: 'sita stores ko 10 litre paint diya 320 rs litre, 5 jan tak paise denge', expect: draft('sale', 'sita stores', [['paint', 10, 320]], { due: '5 jan' }) },
  { ask: 'Make a bill for Ram, 6 bags cement at 425, delivery 2 January', expect: draft('sale', 'Ram', [['cement', 6, 425]], { delivery: '2 January' }) },
  { chat: ['suresh agarwal ko 60 rods diye'], ask: 'rate 94 lagana', expect: draft('sale', 'suresh agarwal', [['rods', 60, 94]]) },
  { chat: ['ram ko 5 bag cement diya 420 me'], ask: 'nahi nahi 3 bag', expect: draft('sale', 'ram', [['cement', 3, 420]]) },
  { chat: ['sold 10 bags white cement at 880'], ask: 'ramesh kumar', expect: draft('sale', 'ramesh kumar', [['white cement', 10, 880]]) },

  // Money in and out
  { ask: 'bill 26-27/7 me se 5k aa gya upi pe, baki baad me', expect: recordPayment('received', '', { bill: '26-27/7', amount: 5000, method: 'upi' }) },
  { ask: 'sita stores ko 2 hazar diye cash', expect: recordPayment('paid', 'sita stores', { amount: 2000, method: 'cash' }) },
  { ask: 'mohan lal ko 6000 de diye sand ke, upi se', expect: recordPayment('paid', 'mohan lal', { amount: 6000, method: 'upi' }) },
  { ask: 'Mohan Lal paid me 5000 by cheque', expect: recordPayment('received', 'Mohan Lal', { amount: 5000, method: 'cheque' }) },
  { ask: 'gupta cement agency ko bill #12 k 15000 bank se daal diye', expect: recordPayment('paid', 'gupta cement agency', { bill: '#12', amount: 15000, method: 'bank' }) },
  { ask: 'mark bill 26-27/8 as paid', expect: recordPayment('received', '', { bill: '26-27/8', full: true }) },
  { ask: 'Mark bill #16 as paid', expect: recordPayment('paid', '', { bill: '#16', full: true }) },
  { ask: 'ramesh kumar ka pura hisab clear ho gya, cash mila', expect: recordPayment('received', 'ramesh kumar', { full: true, method: 'cash' }) },
  { ask: 'ram ne kal 5000 diye', expect: [recordPayment('received', 'ram', { amount: 5000, date: 'kal' }), recordPayment('received', 'ram', { amount: 5000, date: 'yesterday' })] },
  { ask: 'Paid Krishna Steel 20,000 by bank transfer yesterday', expect: recordPayment('paid', 'Krishna Steel', { amount: 20000, method: 'bank', date: 'yesterday' }) },
  { ask: 'verma & sons ne kuch paise diye hai likh lo', expect: recordPayment('received', 'verma & sons') },
  { chat: ['krishna steel ko paise diye'], ask: '4500', expect: recordPayment('paid', 'krishna steel', { amount: 4500 }) },
  { chat: ['suresh ne 8000 diye bank me'], ask: 'patel wala', expect: recordPayment('received', 'suresh patel', { amount: 8000, method: 'bank' }) },
  { chat: ['anita hardware ko 3000 diye upi se'], ask: 'galti ho gai, diye nahi unse mile h', expect: recordPayment('received', 'anita hardware', { amount: 3000, method: 'upi' }) },

  // Work on a saved bill
  { ask: 'bill 26-27/12 ramesh kumar ko whatsapp kar do', expect: billTask('send', { bill: '26-27/12', party: 'ramesh kumar' }) },
  { ask: 'ram traders ka 26-27/7 bill dobara bhejo unko mila nahi', expect: billTask('send', { bill: '26-27/7', party: 'ram traders' }) },
  { chat: ['bill whatsapp pe bhejna hai'], ask: 'verma & sons wala', expect: billTask('send', { party: 'verma & sons' }) },
  { ask: 'suresh agarwal ko payment ki yaad dila do', expect: billTask('remind', { party: 'suresh agarwal' }) },
  { ask: 'Send a reminder for bill 26-27/3', expect: billTask('remind', { bill: '26-27/3' }) },
  { ask: 'mohan lal ko whatsapp pe bolo paise bhej de', expect: billTask('remind', { party: 'mohan lal' }) },
  { ask: '26-27/6 ka pdf nikal do', expect: billTask('pdf', { bill: '26-27/6' }) },
  { ask: 'Print Anita Hardware bill', expect: billTask('pdf', { party: 'Anita Hardware' }) },
  { ask: 'bill 26-27/11 me quantity galat likh di thi, thik karni h', expect: billTask('change', { bill: '26-27/11' }) },
  { chat: ['26-27/4 delete karo'], ask: 'ruko delete nahi, sirf rate thik karna hai', expect: billTask('change', { bill: '26-27/4' }) },
  { ask: '#21 wala kharid ka bill hata do, do baar chadh gya', expect: billTask('delete', { bill: '#21' }) },
  { ask: 'delete bill 26-27/13, customer cancelled', expect: billTask('delete', { bill: '26-27/13' }) },

  // New parties and products
  { ask: 'naya customer jodo pooja enterprises 9876501234', expect: addParty('pooja enterprises', { phone: '9876501234' }) },
  { ask: 'Add supplier Bharat Sand Suppliers, address Karol Bagh Delhi', expect: addParty('Bharat Sand Suppliers', { address: 'Karol Bagh Delhi' }) },
  { ask: 'Add party Shree Balaji Traders GSTIN 07AAKFS1429B1ZH', expect: addParty('Shree Balaji Traders', { gstin: '07AAKFS1429B1ZH' }) },
  { chat: ['ek nayi party add karni hai'], ask: 'rakesh hardware, 9811102233', expect: addParty('rakesh hardware', { phone: '9811102233' }) },
  { ask: 'naya item daalo putty 850 rs bag, gst 18%', expect: addProduct('putty', { unit: 'bag', rate: 850, gst: 18 }) },
  { ask: 'Add product Binding Wire, 75 per kg', expect: addProduct('Binding Wire', { unit: 'kg', rate: 75 }) },
  { ask: 'gitti bhi bechte h ab, list me jod do 1400 rs ton', expect: addProduct('gitti', { unit: 'ton', rate: 1400 }) },
  { ask: 'new product wall primer 210 per litre 18% gst', expect: addProduct('wall primer', { unit: 'litre', rate: 210, gst: 18 }) },

  // Questions about the app
  { ask: 'backup kaise lete hai', expect: help('backup') },
  { ask: 'apna logo kaha se lagega bill pe', expect: help('design') },
  { ask: 'likhai bahut choti hai, badi kaise karu', expect: help('text_size') },
  { ask: 'How do I change the rate of a product?', expect: help('product') },
  { ask: 'galat bill ban jaye to kaise hataye', expect: help('change') },
  { ask: 'Where do I put my UPI ID so customers can pay me', expect: help('business') },

  // Not possible in the app
  { ask: 'gupta cement agency ko mere bank se 30000 transfer kar do', expect: other('change_or_send') },
  { ask: 'Email all my bills to my CA', expect: other('change_or_send') },
];
