import { addParty, addProduct, billTask, draft, help, recordPayment, other } from './expected.mjs';

export default [
  // Bills to make
  { ask: 'suresh patel ko 15 dibbe tiles bheje 645 me, loading ka 350 alag', expect: draft('sale', 'suresh patel', [['tiles', 15, 645]], { loading: 350 }) },
  { ask: 'krishna steel se 150 rods liye 73 rs, paise 25 jan tak dene hai', expect: draft('purchase', 'krishna steel', [['rods', 150, 73]], { due: '25 jan' }) },
  { ask: 'Mohan Lal took 4 bags white cement and 10 litres paint', expect: draft('sale', 'Mohan Lal', [['white cement', 4], ['paint', 10]]) },
  { ask: 'mohan lal ne 2 ton sand bheja 1180 ka rate', expect: draft('purchase', 'mohan lal', [['sand', 2, 1180]]) },
  { ask: 'ram ne 7 bag cement uthaya dukan se 418 rate', expect: draft('sale', 'ram', [['cement', 7, 418]]) },
  { ask: 'Bought 80 litre paint from Sita Stores @ 225', expect: draft('purchase', 'Sita Stores', [['paint', 80, 225]]) },
  { ask: 'bill bana do ramesh kumar 3 ton sand 1250, 25 dibbe tiles 640, 40 rods 92', expect: draft('sale', 'ramesh kumar', [['sand', 3, 1250], ['tiles', 25, 640], ['rods', 40, 92]]) },
  { ask: 'kishan builders ko 100 rods bech diye 88/- me', expect: draft('sale', 'kishan builders', [['rods', 100, 88]]) },
  { ask: '24 december ko anita hardware ko 18 bag cement diya tha, likhna bhul gya', expect: draft('sale', 'anita hardware', [['cement', 18]], { date: '24 december' }) },
  { chat: ['gupta cement agency se white cement aaya 860 rate'], ask: '40 bag', expect: draft('purchase', 'gupta cement agency', [['white cement', 40, 860]]) },
  { chat: ['ram ko 12 rods diye 91 me'], ask: 'ram nahi ram traders', expect: draft('sale', 'ram traders', [['rods', 12, 91]]) },
  { chat: ['sold 20 litre paint to suresh agarwal at 305'], ask: 'add 4 bags cement also', expect: draft('sale', 'suresh agarwal', [['paint', 20, 305], ['cement', 4]]) },

  // Money in and out
  { ask: 'suresh agarwal ne cheque diya 18400 ka', expect: recordPayment('received', 'suresh agarwal', { amount: 18400, method: 'cheque' }) },
  { ask: 'I paid Gupta Cement Agency 10000 from my bank', expect: recordPayment('paid', 'Gupta Cement Agency', { amount: 10000, method: 'bank' }) },
  { ask: 'sita stores ko bank se 7500 bheje', expect: recordPayment('paid', 'sita stores', { amount: 7500, method: 'bank' }) },
  { ask: 'Gave Krishna Steel a cheque of 15000', expect: recordPayment('paid', 'Krishna Steel', { amount: 15000, method: 'cheque' }) },
  { ask: 'ram traders ka sara baki aa gya upi pe', expect: recordPayment('received', 'ram traders', { full: true, method: 'upi' }) },
  { ask: 'sita stores ka pura udhaar chuka diya humne', expect: recordPayment('paid', 'sita stores', { full: true }) },
  { ask: 'mohan lal se 27 dec ko 2500 mile naqad', expect: recordPayment('received', 'mohan lal', { amount: 2500, method: 'cash', date: '27 dec' }) },
  { ask: 'verma & sons 15000 de gaye cash', expect: recordPayment('received', 'verma & sons', { amount: 15000, method: 'cash' }) },
  { ask: 'Received payment from Ramesh Kumar', expect: recordPayment('received', 'Ramesh Kumar') },
  { ask: 'bill #4 ke 5000 aur de diye krishna steel ko', expect: recordPayment('paid', 'krishna steel', { bill: '#4', amount: 5000 }) },
  { ask: '26-27/11 ka paisa pura mil gaya', expect: recordPayment('received', '', { bill: '26-27/11', full: true }) },
  { chat: ['sita stores ko payment kiya'], ask: '3 hazar, upi se', expect: recordPayment('paid', 'sita stores', { amount: 3000, method: 'upi' }) },
  { chat: ['suresh patel ne 10000 bheje bank me'], ask: 'sorry 12000', expect: recordPayment('received', 'suresh patel', { amount: 12000, method: 'bank' }) },

  // Work on a saved bill
  { ask: 'last bill bhej do whatsapp pe', expect: billTask('send', { bill: 'last' }) },
  { chat: ['verma & sons ko 6 box tiles diye'], ask: 'bill ban gya, ab isko whatsapp kar do', expect: [billTask('send', { bill: 'last' }), billTask('send', { bill: 'last', party: 'verma & sons' })] },
  { ask: 'Print the last bill of Mohan Lal', expect: billTask('pdf', { bill: 'last', party: 'Mohan Lal' }) },
  { ask: 'ramesh kumar ka aakhri bill delete kar do, galti se bana', expect: billTask('delete', { bill: 'last', party: 'ramesh kumar' }) },
  { ask: 'abhi jo bill banaya usme rate galat hai, thik karo', expect: billTask('change', { bill: 'last' }) },
  { ask: 'ram ko yaad dilao 2100 baki hai', expect: billTask('remind', { party: 'ram' }) },
  { ask: 'Remind Suresh Patel about 26-27/6', expect: billTask('remind', { bill: '26-27/6', party: 'Suresh Patel' }) },
  { ask: '26-27/10 print karke customer ko dena hai', expect: billTask('pdf', { bill: '26-27/10' }) },
  { ask: '#10 me sand ki matra galat hai sudharna hai', expect: billTask('change', { bill: '#10' }) },
  { ask: 'Send bill 26-27/8 to Suresh Agarwal on WhatsApp', expect: billTask('send', { bill: '26-27/8', party: 'Suresh Agarwal' }) },
  { chat: ['bill 26-27/5 ka pdf chahiye'], ask: 'nahi 26-27/12 wala', expect: billTask('pdf', { bill: '26-27/12' }) },

  // New parties and products
  { ask: 'nayi party jodo mahadev traders, phone 9899012345, pata gandhi nagar jaipur', expect: addParty('mahadev traders', { phone: '9899012345', address: 'gandhi nagar jaipur' }) },
  { ask: 'Add customer Nisha Interiors', expect: addParty('Nisha Interiors') },
  { ask: 'lakshmi paints ko party list me daal do 9123456780', expect: addParty('lakshmi paints', { phone: '9123456780' }) },
  { ask: 'naya product nails 120 rs kg', expect: addProduct('nails', { unit: 'kg', rate: 120 }) },
  { ask: 'Add item Plywood, rate 1650 per sheet, GST 18%', expect: addProduct('Plywood', { unit: 'sheet', rate: 1650, gst: 18 }) },
  { chat: ['naya saman add karo pvc pipe'], ask: '240 rate, unit pcs', expect: addProduct('pvc pipe', { unit: 'pcs', rate: 240 }) },

  // Questions about the app
  { ask: 'bill me gst kaise lagta hai', expect: help('gst') },
  { ask: 'whatsapp pe bill bhejne ka tarika kya hai', expect: help('send') },
  { ask: 'Where is the sales report page', expect: help('reports') },
  { ask: 'app ka naya version kaise aayega', expect: help('updates') },
  { ask: 'How do I write down money a customer gave me?', expect: help('payment') },

  // Not possible in the app
  { ask: 'verma & sons ko phone lagao', expect: other('change_or_send') },
];
