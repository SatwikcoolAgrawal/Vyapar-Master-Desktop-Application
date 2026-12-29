const { canChargeGst, stateTaxName, STATES } = require('../models/bill.mjs');
const { escapeXml } = require('./xlsx');

// Built from TallyPrime's samples at help.tallysolutions.com (sample-xml and xml-integration).
// A debit has ISDEEMEDPOSITIVE Yes and a negative amount. A credit has No and a positive amount.

const amount = (paise) => `${paise < 0 ? '-' : ''}${Math.floor(Math.abs(paise) / 100)}.${String(Math.abs(paise) % 100).padStart(2, '0')}`;
const tag = (name, value) => `<${name}>${escapeXml(value)}</${name}>`;
const tallyDate = (iso) => iso.replaceAll('-', '');

const BANK = 'Bank Account';
const OTHER = 'Other payments';
const METHOD_LEDGERS = { cash: 'Cash', upi: BANK, bank: BANK, cheque: BANK, other: OTHER };
// Cash is left out, because every Tally company already has it.
const ACCOUNTS = [
  ['Sales', 'Sales Accounts'],
  ['Purchases', 'Purchase Accounts'],
  ...['Output', 'Input'].flatMap((side) => ['CGST', 'SGST', 'IGST'].map((tax) => [`${side} ${tax}`, 'Duties & Taxes'])),
  [BANK, 'Bank Accounts'],
  [OTHER, 'Suspense A/c'],
];

const ledgerXml = (name, parent, extra = '') => `<LEDGER NAME="${escapeXml(name)}" Action="Create">${tag('NAME', name)}${tag('PARENT', parent)}${extra}</LEDGER>`;

function partyXml({ name, address, gstin, state }, ledgerName, parent) {
  const place = STATES[state] ? `${tag('LEDSTATENAME', STATES[state])}${tag('COUNTRYNAME', 'India')}` : '';
  const lines = address ? `<ADDRESS.LIST TYPE="String">${tag('ADDRESS', address)}</ADDRESS.LIST>` : '';
  return ledgerXml(ledgerName, parent, `${tag('ISBILLWISEON', 'Yes')}${lines}${place}${gstin ? tag('PARTYGSTIN', gstin) : ''}`);
}

const line = ({ ledger, paise, bill, isParty }) =>
  `<LEDGERENTRIES.LIST>${tag('LEDGERNAME', ledger)}${tag('ISDEEMEDPOSITIVE', paise < 0 ? 'Yes' : 'No')}${isParty ? tag('ISPARTYLEDGER', 'Yes') : ''}${tag('AMOUNT', amount(paise))}${
    bill ? `<BILLALLOCATIONS.LIST>${tag('NAME', bill.name)}${tag('BILLTYPE', bill.type)}${tag('AMOUNT', amount(paise))}</BILLALLOCATIONS.LIST>` : ''
  }</LEDGERENTRIES.LIST>`;

// Debits are negative here and credits positive, so every voucher must add up to zero.
function voucherXml({ type, date, number, reference, party, narration, guid, lines }) {
  if (lines.reduce((sum, item) => sum + item.paise, 0) !== 0) throw new Error(`The amounts of ${type.toLowerCase()} ${number || reference} do not add up, so no Tally file was made. Open that bill and save it again.`);
  const view = 'Accounting Voucher View';
  return `<VOUCHER REMOTEID="${escapeXml(guid)}" VCHTYPE="${type}" ACTION="Create" OBJVIEW="${view}">${tag('GUID', guid)}${tag('DATE', tallyDate(date))}${tag('VOUCHERTYPENAME', type)}${
    number ? tag('VOUCHERNUMBER', number) : ''
  }${reference ? tag('REFERENCE', reference) : ''}${tag('PARTYLEDGERNAME', party)}${narration ? tag('NARRATION', narration) : ''}${tag('PERSISTEDVIEW', view)}${tag('ISINVOICE', 'No')}${lines.filter((item) => item.paise).map(line).join('')}</VOUCHER>`;
}

// Bill-wise names must differ within one party, or Tally would set a payment against the wrong bill.
function billNames(bills) {
  const used = new Set();
  return new Map(
    [...bills]
      .sort((a, b) => a.id - b.id)
      .map((bill) => {
        const plain = bill.billNo || `#${bill.id}`;
        const name = used.has(`${bill.partyId} ${plain.toLowerCase()}`) ? `${plain} (#${bill.id})` : plain;
        used.add(`${bill.partyId} ${name.toLowerCase()}`);
        return [bill.id, name];
      }),
  );
}

function billVoucher(bill, party, billName, guid) {
  const sale = bill.type === 'sale';
  const sign = sale ? 1 : -1;
  // Without a regular GST registration the tax on a purchase cannot be claimed back, so it is part of the cost.
  const claimable = sale || canChargeGst(bill.issued);
  const tax = claimable ? bill.taxPaise : 0;
  const central = Math.floor(tax / 2);
  const side = sale ? 'Output' : 'Input';
  const taxes = bill.interstate
    ? [[`${side} IGST`, tax]]
    : [[`${side} CGST`, central], [`${side} SGST`, tax - central]];
  const value = bill.items.reduce((sum, item) => sum + item.taxablePaise, 0) + bill.taxPaise - tax;
  return voucherXml({
    type: sale ? 'Sales' : 'Purchase',
    date: bill.orderDate,
    number: sale ? billName : '',
    reference: sale ? '' : billName,
    party,
    narration: [bill.notes, !bill.interstate && tax && stateTaxName(bill.issued.businessState) === 'UTGST' && 'SGST here is UTGST'].filter(Boolean).join('. '),
    guid,
    lines: [
      { ledger: party, paise: -sign * bill.totalPaise, isParty: true, bill: { name: billName, type: 'New Ref' } },
      { ledger: sale ? 'Sales' : 'Purchases', paise: sign * value },
      ...taxes.map(([ledger, paise]) => ({ ledger, paise: sign * paise })),
    ],
  });
}

function paymentVoucher(payment, bill, party, billName, guid) {
  const received = bill.type === 'sale';
  const sign = received ? 1 : -1;
  const money = { ledger: METHOD_LEDGERS[payment.method] ?? OTHER, paise: -sign * payment.amountPaise };
  const partyLine = { ledger: party, paise: sign * payment.amountPaise, isParty: true, bill: { name: billName, type: 'Agst Ref' } };
  return voucherXml({
    type: received ? 'Receipt' : 'Payment',
    date: payment.paidOn,
    party,
    narration: [payment.method, payment.note].filter(Boolean).join(': '),
    guid,
    lines: received ? [money, partyLine] : [partyLine, money],
  });
}

// bills and payments are all of the ledger's; only those dated inside the period become vouchers.
function tallyXml({ parties, bills, payments, from, to }) {
  const inPeriod = (date) => date >= from && date <= to;
  const byId = new Map(bills.map((bill) => [bill.id, bill]));
  const names = billNames(bills);
  const chosenBills = bills.filter((bill) => inPeriod(bill.orderDate) && bill.totalPaise).sort((a, b) => a.orderDate.localeCompare(b.orderDate) || a.id - b.id);
  const chosenPayments = payments.filter((payment) => inPeriod(payment.paidOn));
  const usedParties = new Set([...chosenBills, ...chosenPayments.map((payment) => byId.get(payment.entryId))].map((bill) => bill.partyId));

  // Tally allows one ledger per name, so a party called "Sales" or "Cash" gets a longer name.
  const reserved = new Set(['cash', 'profit & loss a/c', ...ACCOUNTS.map(([name]) => name.toLowerCase())]);
  const chosenParties = parties.filter((party) => usedParties.has(party.id));
  const ledgerNames = new Map(chosenParties.map((party) => [party.id, reserved.has(party.name.toLowerCase()) ? `${party.name} (party)` : party.name]));
  const customers = new Set(bills.filter((bill) => bill.type === 'sale').map((bill) => bill.partyId));

  const vouchers = [
    ...chosenBills.map((bill) => billVoucher(bill, ledgerNames.get(bill.partyId), names.get(bill.id), `vanikkosh-bill-${bill.id}-${bill.createdAt.replace(/\D/g, '')}`)),
    ...chosenPayments.map((payment) => {
      const bill = byId.get(payment.entryId);
      return paymentVoucher(payment, bill, ledgerNames.get(bill.partyId), names.get(bill.id), `vanikkosh-payment-${payment.id}-${payment.createdAt.replace(/\D/g, '')}`);
    }),
  ];
  const masters = [
    ...ACCOUNTS.map(([name, parent]) => ledgerXml(name, parent)),
    ...chosenParties.map((party) => partyXml(party, ledgerNames.get(party.id), customers.has(party.id) ? 'Sundry Debtors' : 'Sundry Creditors')),
  ];
  const messages = [...masters, ...vouchers].map((item) => `<TALLYMESSAGE>${item}</TALLYMESSAGE>`).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-16"?>
<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>All Masters</REPORTNAME></REQUESTDESC><REQUESTDATA>
${messages}
</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>
`;
  // UTF-16 with a byte order mark, so names in Indian languages are not garbled.
  return { data: Buffer.from(`\uFEFF${xml}`, 'utf16le'), count: vouchers.length };
}

module.exports = { tallyXml };
