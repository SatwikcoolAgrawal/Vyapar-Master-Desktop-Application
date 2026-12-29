import { draft, help, recordPayment } from './expected.mjs';

// Sentences that once led to a card that was wrong or left something out without saying so.
export default [
  { ask: 'Sold 10 bags cement to Mohan Lal at 400, he paid 4000', expect: draft('sale', 'Mohan Lal', [['cement', 10, 400]]), says: ['payment is not on this bill'] },
  { ask: 'Mohan Lal ne 5 cement liya 400 mein aur 2000 de diye', expect: draft('sale', 'Mohan Lal', [['cement', 5, 400]]), says: ['Payment is bill mein nahi hai'] },
  { ask: 'Sold 500 kg sand to Mohan Lal', expect: draft('sale', 'Mohan Lal', [['sand', 500]]), says: ['How many ton'] },
  { ask: 'how do I remove a wrong payment', expect: help('wrong_payment') },
  { ask: 'galat payment kaise hataye', expect: help('wrong_payment') },
  { chat: ['Ram paid 500 by UPI'], ask: 'Mohan Lal paid 300 cash', expect: recordPayment('received', 'Mohan Lal', { amount: 300, method: 'cash' }) },
  { ask: 'Mohan Lal paid 500 and Ramesh Kumar paid 700', expect: recordPayment('received', 'Mohan Lal', { amount: 500 }), says: ['did not use this number: 700'] },
  { ask: 'Mohan Lal ko 10 cement 400 mein diya, kal paise dega', expect: draft('sale', 'Mohan Lal', [['cement', 10, 400]], { due: 'kal' }) },
  { ask: 'Sold 10 bags cement to Mohan Lal at 400, 10% discount', expect: draft('sale', 'Mohan Lal', [['cement', 10, 400]]), says: ['discount is not on this bill'] },
  { ask: 'Sold 5 tiles to Mohan Lal at 500 including GST', expect: draft('sale', 'Mohan Lal', [['tiles', 5, 500]]), says: ['GST is added on top'] },
  { ask: 'Mohan Lal returned 2 bags cement', expect: draft('sale', 'Mohan Lal', [['cement', 2]]), says: ['Returned goods'] },
];
