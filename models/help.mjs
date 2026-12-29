// Shown on the Help page, and given by the assistant to "how do I" questions.
export const TOPICS = {
  sale: {
    title: 'Make a bill',
    steps: ['Click New bill and choose Sale, or Purchase when you bought goods.', 'Choose the customer or supplier and the product, and type the quantity.', 'Check the total and click Save bill.'],
    to: '/form',
    action: 'Make a bill',
  },
  payment: {
    title: 'Record money received or paid',
    steps: ['On Home, click Money received or Money paid.', 'Choose who paid or was paid, and type the amount.', 'Click Save. The oldest unpaid bills are paid first.'],
    to: '/dashboard',
    action: 'Go to Home',
  },
  owed: {
    title: 'See who has to pay you',
    steps: ['Home shows how much you will get and how much you will give.', 'Click a name to see all bills and payments with that party.'],
    to: '/dashboard',
    action: 'Go to Home',
  },
  send: {
    title: 'Send a bill or a reminder on WhatsApp',
    steps: ['Without any setup: open the bill, click Save as PDF, and send that file from WhatsApp on your phone or computer.', 'To send from this app, connect WhatsApp once in Settings. A computer person can help with it.', 'Then open the bill, click Send on WhatsApp, read the message and click Send.'],
    to: '/history',
    action: 'Open your bills',
  },
  pdf: {
    title: 'Print a bill or save it as a PDF',
    steps: ['Open the bill and click Save as PDF.', 'Open the saved file to print it or share it.'],
    to: '/history',
    action: 'Open your bills',
  },
  change: {
    title: 'Change or delete a bill',
    steps: ['Open the bill from Bills.', 'Change what is wrong and click Save changes. To remove the bill, click Delete at the top.'],
    to: '/history',
    action: 'Open your bills',
  },
  wrong_payment: {
    title: 'Remove a wrong payment',
    steps: ['Open the bill from Bills.', 'Under Payments, click the bin next to the wrong payment, and click Delete. The bill stays.'],
    to: '/history',
    action: 'Open your bills',
  },
  party: {
    title: 'Add a customer or supplier',
    steps: ['Open Parties and click Add party.', 'Type the name and the phone number, and click Save.'],
    to: '/parties',
    action: 'Open Parties',
  },
  product: {
    title: 'Add a product or change its rate',
    steps: ['Open Products and click Add product, or click Edit next to a product.', 'Type the unit and the rate for one unit, and click Save. Old bills keep their old rate.'],
    to: '/products',
    action: 'Open Products',
  },
  gst: {
    title: 'Charge GST',
    steps: ['Type your GSTIN in Business details.', 'Set the GST rate and the HSN code of each product.', 'New sales then add the GST. Reports shows the GST for each rate.'],
    to: '/user',
    action: 'Open Business details',
  },
  business: {
    title: 'Change your name, address, UPI ID or bank details',
    steps: ['Open Business details and change them.', 'Click Save details. Old bills keep the details they were made with.'],
    to: '/user',
    action: 'Open Business details',
  },
  design: {
    title: 'Add your logo or change how bills look',
    steps: ['Open Bill design and choose a template, a colour and your logo.', 'Check the sample bill beside it and click Save design.'],
    to: '/bill-design',
    action: 'Open Bill design',
  },
  reports: {
    title: 'See your sales, best products and GST',
    steps: ['Open Reports and choose the period at the top.'],
    to: '/analytics',
    action: 'Open Reports',
  },
  backup: {
    title: 'Keep your data safe',
    steps: ['Open Backup and files and click Save protected backup. Choose a password and remember it, because nobody can recover it.', 'Keep the file on a pen drive or another computer. Do this every week.', 'To bring it back, click Restore from backup, choose the file and type its password.'],
    to: '/files',
    action: 'Open Backup and files',
  },
  text_size: {
    title: 'Make the words bigger',
    steps: ['Open Settings and choose a size under Text size.'],
    to: '/settings',
    action: 'Open Settings',
  },
  updates: {
    title: 'Get the newest version',
    steps: ['The app tells you when a new version is ready. Your ledger stays as it is.', 'To turn this on or off, open Settings and look for Updates.'],
    to: '/settings',
    action: 'Open Settings',
  },
};
