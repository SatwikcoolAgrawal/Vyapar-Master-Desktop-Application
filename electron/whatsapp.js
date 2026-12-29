const { fill, templateOf } = require('./wording');
const { day, fileNameOf, money, quantityOf, requireBusinessName, titleOf } = require('./bills');

const SESSION_HELP = {
  STOPPED: (dashboard) => `The WhatsApp session is stopped. Open ${dashboard} and start it.`,
  STARTING: () => 'The WhatsApp session is starting. Wait a few seconds and test again.',
  SCAN_QR_CODE: (dashboard) => `WhatsApp is not linked yet. Open ${dashboard} and scan the QR code from WhatsApp > Linked devices on your phone.`,
  PASSKEY_REQUIRED: (dashboard) => `WhatsApp wants a passkey to finish linking. Open ${dashboard} and complete it there.`,
  PASSKEY_CONFIRMATION_REQUIRED: (dashboard) => `WhatsApp wants you to confirm a code to finish linking. Open ${dashboard} and confirm it there.`,
  WORKING: () => 'WhatsApp is connected and ready to send.',
  FAILED: (dashboard) => `The WhatsApp session has failed. Open ${dashboard}, restart the session, and link the phone again if it asks.`,
};

const SEND_ERRORS = [
  [/\b463\b/, 'WhatsApp is blocking messages from your number to new contacts (error 463). Ask the customer to message you first, then send again.'],
  [/\b475\b/, 'Your WhatsApp number has reached its message limit (error 475). Wait before sending more messages.'],
];

const NEVER_CONNECTED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);
const maybeSent = (what) => `The ${what} may still have been delivered, so check the chat in WhatsApp before sending it again.`;

const MAX_ITEMS_LENGTH = 250;

// Windows refuses to open a longer address, and Hindi takes nine characters for each letter.
const MAX_WINDOWS_URL = 2000;

const POLLS = {
  purchase: { ask: 'can you confirm this order?', options: ['Confirmed', 'Need a change', 'Please call me'] },
  sale: { ask: 'did you receive it?', options: ['Received, thank you', 'Query about this bill', 'Please call me'] },
  reminder: { ask: 'when can we expect the payment?', options: ['Paid already', 'Will pay soon', 'Please call me'] },
};

function withCountryCode(digits, countryCode) {
  const local = digits.replace(/^0(?=\d{10}$)/, '');
  if (local.length === 10 && !local.startsWith('0')) {
    // Ten digits that begin with another country's own code could be a full number or a local one.
    return countryCode === '91' || !local.startsWith(countryCode) ? countryCode + local : '';
  }
  return local.startsWith(countryCode) && local.length === countryCode.length + 10 ? local : '';
}

function normalisePhone(phone, countryCode) {
  const compact = phone.replace(/[\s-]/g, '');
  let number = withCountryCode(compact, countryCode);
  // "+" and ten digits is usually a local number with a stray "+", which would reach someone in another country.
  if (compact.startsWith('+')) number = compact.length === 11 ? '' : compact.slice(1);
  const valid = number.startsWith('91') ? /^91[6-9]\d{9}$/ : /^[1-9]\d{7,14}$/;
  return valid.test(number) ? number : null;
}

function recipient(entry, countryCode) {
  if (!entry.partyPhone) throw new Error(`${entry.partyName} has no phone number. Add one on the Parties page.`);
  const number = normalisePhone(entry.partyPhone, countryCode);
  if (!number) {
    throw new Error(`The phone number of ${entry.partyName} (${entry.partyPhone}) is not a clear mobile number. Write it with the country code, for example +91 98765 43210.`);
  }
  return number;
}

// Formatting marks, line breaks and direction marks in a name could restyle the message or fake extra lines.
// The length cap keeps the longest possible message under WhatsApp's caption limit.
function plain(value, max = 80) {
  const line = value.replace(/[*_~`\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '')}…` : line;
}

const joined = (paragraphs) =>
  paragraphs
    .map((lines) => lines.filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n\n');

const heading = (entry, businessName) => [businessName && `*${businessName}*`, `*${titleOf(entry)}* dated ${day(entry.orderDate)}`];

const itemText = (item) => `*${plain(item.productName, 60)}*\n${plain(quantityOf(item))} × ${money(item.unitPricePaise)} = ${money(item.amountPaise)}`;

// The whole message has to fit in a WhatsApp caption, so a long bill lists its first products and the PDF has them all.
function itemLines(items) {
  const shown = [itemText(items[0])];
  let length = shown[0].length;
  for (const item of items.slice(1)) {
    const text = itemText(item);
    length += text.length;
    if (length > MAX_ITEMS_LENGTH) break;
    shown.push(text);
  }
  const left = items.length - shown.length;
  return [...shown, left > 0 && `and ${left} more ${left === 1 ? 'product' : 'products'}`];
}

const amountLines = (entry) => [
  ...itemLines(entry.items),
  entry.loadingChargePaise > 0 && `Loading charge: ${money(entry.loadingChargePaise)}`,
  entry.taxPaise > 0 && `GST: ${money(entry.taxPaise)}`,
];

const balanceLines = (entry) => [
  `*Total: ${money(entry.totalPaise)}*`,
  entry.paidPaise > 0 && `Paid: ${money(entry.paidPaise)}`,
  entry.balancePaise > 0 ? `*Balance due: ${money(entry.balancePaise)}*` : '*Paid in full*',
  entry.balancePaise > 0 && entry.dueDate && `Due date: ${day(entry.dueDate)}`,
];

const payLine = (entry, { upiId }) => entry.balancePaise > 0 && upiId && `Pay by UPI: ${upiId}`;

const saleText = (entry, businessName, business) =>
  joined([
    heading(entry, businessName),
    [`Dear ${plain(entry.partyName)}, here are your bill details.`],
    amountLines(entry),
    [...balanceLines(entry), payLine(entry, business)],
    [entry.dispatchDate && `Dispatch date: ${day(entry.dispatchDate)}`],
    ['Thank you for your business.'],
  ]);

function purchaseText(entry, businessName) {
  const contact = [plain(entry.contactName), entry.contactPhone].filter(Boolean).join(', ');
  return joined([
    heading(entry, businessName),
    [`Dear ${plain(entry.partyName)}, here are the details of our order.`],
    amountLines(entry),
    balanceLines(entry),
    [
      entry.dispatchDate && `Dispatch date: ${day(entry.dispatchDate)}`,
      entry.deliveryLocation && `Deliver to: ${plain(entry.deliveryLocation, 150)}`,
      contact && `Contact: ${contact}`,
    ],
    ['Please check the details and tell us if anything needs to change.'],
  ]);
}

const reminderText = (entry, businessName, business) =>
  joined([
    [businessName && `*${businessName}*`, '*Payment reminder*'],
    [
      `Dear ${plain(entry.partyName)}, *${money(entry.balancePaise)}* is pending on ${titleOf(entry)} dated ${day(entry.orderDate)}.`,
      entry.dueDate && `${entry.status === 'overdue' ? 'It was due on' : 'Due date:'} ${day(entry.dueDate)}`,
      payLine(entry, business),
    ],
    ['Please arrange the payment. If you have already paid, please ignore this message.'],
    ['Thank you.'],
  ]);

const TEXTS = { sale: saleText, purchase: purchaseText, reminder: reminderText };

// The parts of the standard text that belong to this bill. A flag has no text, and only says which sentences fit.
function factsOf(entry, kind, business) {
  const due = entry.balancePaise > 0 && entry.dueDate;
  const facts = {
    business: plain(business.businessName),
    name: plain(entry.partyName),
    bill: titleOf(entry),
    date: day(entry.orderDate),
    due: due && day(entry.dueDate),
    upi: kind !== 'purchase' && entry.balancePaise > 0 && business.upiId,
    overdue: kind === 'reminder' && entry.status === 'overdue',
    settled: entry.balancePaise <= 0,
  };
  if (kind === 'reminder') facts.balance = money(entry.balancePaise);
  else {
    facts.items = itemLines(entry.items).filter(Boolean).join('\n');
    facts.total = money(entry.totalPaise);
    facts.loading = entry.loadingChargePaise > 0 && money(entry.loadingChargePaise);
    facts.gst = entry.taxPaise > 0 && money(entry.taxPaise);
    facts.paid = entry.paidPaise > 0 && money(entry.paidPaise);
    facts.balance = entry.paidPaise > 0 && entry.balancePaise > 0 && money(entry.balancePaise);
    facts.dispatch = entry.dispatchDate && day(entry.dispatchDate);
  }
  if (kind === 'purchase') {
    facts.delivery = plain(entry.deliveryLocation, 150);
    facts.contact = [plain(entry.contactName), entry.contactPhone].filter(Boolean).join(', ');
  }
  return Object.fromEntries(Object.entries(facts).filter(([, value]) => value).map(([key, value]) => [key, value === true ? '' : value]));
}

function documentKind(entry, kind) {
  if (kind !== 'reminder') return entry.type;
  if (entry.type !== 'sale') throw new Error('A payment reminder can only be sent for a sale');
  if (entry.balancePaise <= 0) throw new Error('This bill is fully paid, so there is nothing to remind about');
  return kind;
}

function pollFor(entry, kind) {
  const { ask, options } = POLLS[documentKind(entry, kind)];
  return { name: `${titleOf(entry)}: ${ask}`, options };
}

function networkError(error, url, uncertain) {
  if (error.cause?.message === 'unexpected redirect') return new Error(`${url} redirects to another address. Enter the final address in Settings.`);
  if (NEVER_CONNECTED.has(error.cause?.code)) return new Error(`WAHA is not reachable at ${url}. Check that it is running.`);
  return new Error(uncertain);
}

// WAHA echoes the request back in its errors, so only the message is read and the bill text never reaches a log.
async function serverMessage(response) {
  const body = await response.json().catch(() => null);
  return String(body?.exception?.message ?? body?.message ?? body?.error ?? '').slice(0, 200);
}

function createWhatsapp({ ledger, config, bills, outbox, desktop, platform = process.platform, timeoutMs = 30000 }) {
  function request(path, options) {
    const key = config.getSecret('whatsappApiKey');
    return fetch(`${config.getPublic().whatsappUrl}${path}`, {
      ...options,
      headers: { ...options?.headers, ...(key && { 'X-Api-Key': key }) },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  async function status() {
    const { whatsappUrl: url, whatsappSession: session } = config.getPublic();
    if (!url) return { configured: false, status: null, message: 'Add the WAHA address first.' };
    const response = await request(`/api/sessions/${encodeURIComponent(session)}`).catch((error) => {
      throw networkError(error, url, `WAHA at ${url} did not answer. Check that it is running and try again.`);
    });
    if ([401, 403].includes(response.status)) throw new Error('WAHA rejected the API key. Enter it again in Settings.');
    if (response.status === 404) throw new Error(`WAHA has no session named "${session}". Create it at ${url}/dashboard.`);
    if (!response.ok) throw new Error(`WAHA returned an error (${response.status}). ${await serverMessage(response)}`.trim());
    const body = await response.json().catch(() => null);
    if (typeof body?.status !== 'string') throw new Error(`The server at ${url} did not reply like WAHA. Check the address in Settings.`);
    const help = Object.hasOwn(SESSION_HELP, body.status) ? SESSION_HELP[body.status](`${url}/dashboard`) : `WAHA reports the status ${body.status}.`;
    return { configured: true, status: body.status, message: help };
  }

  const isLearning = () => ledger.getSettings().learning !== 'off';
  const knownNames = () => [...ledger.listParties(), ...ledger.listProducts()].map(({ name }) => name);

  // Keeps the wording only when the owner changed it and every fact of the bill can be put back.
  function learnWording(entry, kind, text) {
    const business = config.getPublic();
    const type = documentKind(entry, kind);
    const own = text.trim();
    const standard = TEXTS[type](entry, plain(business.businessName), business);
    if (!isLearning() || own === standard) return;
    const saved = templateOf(own, factsOf(entry, type, business), { names: knownNames(), required: ['name', type === 'reminder' ? 'balance' : 'total'], standard });
    if (saved) ledger.learnt.saveMessage({ kind: type, ...saved });
  }

  function keepWording(entry, kind, text) {
    try {
      learnWording(entry, kind, text);
    } catch (error) {
      // The message is on its way, so a failure here must not look like a failure to send.
      console.error('The wording was not kept:', error.message);
    }
  }

  function preview({ entryId, kind }) {
    const entry = ledger.getEntry(entryId);
    const business = config.getPublic();
    requireBusinessName(business);
    const type = documentKind(entry, kind);
    const saved = isLearning() && ledger.learnt.message(type);
    const own = saved ? fill(saved, factsOf(entry, type, business), knownNames()) : null;
    return {
      to: `+${recipient(entry, business.countryCode)}`,
      // Without a gateway, the owner sends the message in their own WhatsApp.
      direct: !business.whatsappUrl,
      text: TEXTS[type](entry, plain(business.businessName), business),
      // Only offered, because a sentence that was meant for one customer cannot be told from the rest.
      ...(own && { yours: own }),
      fileName: fileNameOf(entry),
      poll: pollFor(entry, kind),
    };
  }

  async function post(path, body, what) {
    const url = config.getPublic().whatsappUrl;
    const response = await request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch((error) => {
      throw networkError(error, url, `WAHA did not confirm the ${what}. ${maybeSent(what)}`);
    });
    if (response.ok) return;
    const message = await serverMessage(response);
    const known = SEND_ERRORS.find(([pattern]) => pattern.test(message));
    if (known) throw new Error(known[1]);
    throw new Error(`WAHA could not send the ${what} (${response.status}). ${message} ${response.status >= 500 ? maybeSent(what) : ''}`.trim());
  }

  async function sendMain(chat, { entryId, text, attachBill }) {
    if (!attachBill) return post('/api/sendText', { ...chat, text }, 'message');
    const { fileName, data } = await bills.render(entryId);
    const file = { mimetype: 'application/pdf', filename: fileName, data: data.toString('base64') };
    return post('/api/sendFile', { ...chat, file, caption: text }, 'document');
  }

  async function send({ entryId, kind, text, attachBill, askReply }) {
    const entry = ledger.getEntry(entryId);
    const poll = pollFor(entry, kind);
    const number = recipient(entry, config.getPublic().countryCode);
    const current = await status();
    if (current.status !== 'WORKING') throw new Error(current.message);
    const chat = { session: config.getPublic().whatsappSession, chatId: `${number}@c.us` };
    await sendMain(chat, { entryId, text, attachBill });
    keepWording(entry, kind, text);
    const sent = { to: `+${number}` };
    if (!askReply) return sent;
    try {
      await post('/api/sendPoll', { ...chat, poll: { ...poll, multipleAnswers: false } }, 'one-tap question');
      return sent;
    } catch (error) {
      // Returned instead of thrown, because an error would invite the user to send the whole bill again.
      return { ...sent, warning: `The ${attachBill ? 'document' : 'message'} was sent, so do not send it again. Only the one-tap question had a problem: ${error.message}` };
    }
  }

  // Opens the owner's own WhatsApp with the message filled in. Nothing is sent until they press Send there.
  async function open({ entryId, kind, text, attachBill }) {
    const entry = ledger.getEntry(entryId);
    documentKind(entry, kind);
    const number = recipient(entry, config.getPublic().countryCode);
    const hasApp = desktop.hasApp('whatsapp://');
    const chat = hasApp ? `whatsapp://send?phone=${number}` : `https://wa.me/${number}`;
    const filled = `${chat}${hasApp ? '&' : '?'}text=${encodeURIComponent(text)}`;
    const fits = platform !== 'win32' || filled.length <= MAX_WINDOWS_URL;
    if (attachBill) outbox.put(await bills.render(entryId));
    else outbox.clear();
    if (!fits) await desktop.copyText(text);
    // The clipboard holds one thing, so a message that has to be pasted leaves the PDF to be dragged.
    const pdfCopied = attachBill && fits && (await outbox.copyFile());
    await desktop.openUrl(fits ? filled : chat);
    keepWording(entry, kind, text);
    return { hasApp, textFilled: fits, pdf: attachBill ? (pdfCopied ? 'copied' : 'saved') : null };
  }

  return { status, preview, send, open, showPdf: outbox?.show };
}

module.exports = { createWhatsapp, normalisePhone };
