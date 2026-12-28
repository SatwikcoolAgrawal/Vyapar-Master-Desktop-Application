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
const MAYBE_SENT = 'The message may still have been delivered, so check the chat in WhatsApp before sending it again.';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const dates = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const money = (paise) => rupees.format(paise / 100);
const day = (date) => dates.format(new Date(`${date}T00:00:00Z`));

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

function billText(entry, businessName) {
  return [
    businessName,
    `${entry.type === 'sale' ? 'Bill' : 'Purchase'} No. ${entry.id}`,
    `Date: ${day(entry.orderDate)}`,
    `Party: ${entry.partyName}`,
    '',
    `Item: ${entry.productName}`,
    `Quantity: ${entry.quantity.toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${entry.unit}`,
    `Rate: ${money(entry.unitPricePaise)} per ${entry.unit}`,
    `Loading: ${money(entry.loadingChargePaise)}`,
    `Total: ${money(entry.totalPaise)}`,
    `Paid: ${money(entry.paidPaise)}`,
    `Balance: ${money(entry.balancePaise)}`,
    ...(entry.dueDate && entry.balancePaise > 0 ? [`Due date: ${day(entry.dueDate)}`] : []),
  ]
    .join('\n')
    .trim();
}

function reminderText(entry, businessName) {
  if (entry.type !== 'sale') throw new Error('A payment reminder can only be sent for a sale');
  if (entry.balancePaise <= 0) throw new Error('This bill is fully paid, so there is nothing to remind about');
  return [
    `Dear ${entry.partyName},`,
    '',
    `This is a reminder that ${money(entry.balancePaise)} is pending on Bill No. ${entry.id} dated ${day(entry.orderDate)}.`,
    ...(entry.dueDate ? [`Due date: ${day(entry.dueDate)}`] : []),
    '',
    'Please arrange the payment. If you have already paid, please ignore this message.',
    '',
    'Thank you',
    businessName,
  ]
    .join('\n')
    .trim();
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

function createWhatsapp({ ledger, config, timeoutMs = 30000 }) {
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
    if (!url) return { configured: false, status: null, message: 'WhatsApp is not set up. Add the WAHA address in Settings.' };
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

  function preview({ entryId, kind }) {
    const entry = ledger.getEntry(entryId);
    const { businessName, countryCode } = config.getPublic();
    const text = kind === 'reminder' ? reminderText(entry, businessName) : billText(entry, businessName);
    return { to: `+${recipient(entry, countryCode)}`, text };
  }

  async function send({ entryId, text }) {
    const { whatsappUrl: url, whatsappSession: session, countryCode } = config.getPublic();
    const number = recipient(ledger.getEntry(entryId), countryCode);
    const current = await status();
    if (current.status !== 'WORKING') throw new Error(current.message);
    const response = await request('/api/sendText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session, chatId: `${number}@c.us`, text }),
    }).catch((error) => {
      throw networkError(error, url, `WAHA did not confirm the message. ${MAYBE_SENT}`);
    });
    if (response.ok) return { to: `+${number}` };
    const message = await serverMessage(response);
    const known = SEND_ERRORS.find(([pattern]) => pattern.test(message));
    if (known) throw new Error(known[1]);
    throw new Error(`WAHA could not send the message (${response.status}). ${message} ${response.status >= 500 ? MAYBE_SENT : ''}`.trim());
  }

  return { status, preview, send };
}

module.exports = { createWhatsapp, normalisePhone };
