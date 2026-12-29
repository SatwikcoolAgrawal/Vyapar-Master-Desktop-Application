import { billTotals, canChargeGst, isInterstate } from '../../../models/bill.mjs';
import { localDate, toPaise, toRupees } from '../../lib/format';

export const newLine = () => ({ productId: '', quantity: '', rate: '', gstRate: '0' });

export const newFields = () => ({
  type: 'sale',
  partyId: '',
  billNo: '',
  supplyState: '',
  lines: [newLine()],
  loadingCharge: '',
  orderDate: localDate(),
  dueDate: '',
  dispatchDate: '',
  deliveryLocation: '',
  contactName: '',
  contactPhone: '',
  notes: '',
});

export const fieldsOf = (entry) => ({
  type: entry.type,
  partyId: String(entry.partyId ?? ''),
  billNo: entry.billNo ?? '',
  supplyState: entry.supplyState ?? '',
  lines: entry.items.map((item) => ({
    productId: String(item.productId ?? ''),
    quantity: String(item.quantity),
    rate: toRupees(item.unitPricePaise),
    gstRate: String(item.gstRateBp ?? 0),
    ...(entry.id && { gstPicked: true }),
    // An assistant draft can name a product that is not saved yet.
    ...(!item.productId && { draftName: item.productName, unit: item.unit }),
  })),
  loadingCharge: entry.loadingChargePaise ? toRupees(entry.loadingChargePaise) : '',
  orderDate: entry.orderDate,
  dueDate: entry.dueDate ?? '',
  dispatchDate: entry.dispatchDate ?? '',
  deliveryLocation: entry.deliveryLocation,
  contactName: entry.contactName ?? '',
  contactPhone: entry.contactPhone ?? '',
  notes: entry.notes,
});

const itemsOf = (lines) =>
  lines.map(({ productId, quantity, rate, gstRate }) => ({
    productId: Number(productId),
    quantity: Number(quantity),
    unitPricePaise: toPaise(rate),
    gstRateBp: Number(gstRate),
  }));

export const toInput = ({ partyId, lines, loadingCharge, dueDate, dispatchDate, ...rest }) => ({
  ...rest,
  partyId: Number(partyId),
  items: itemsOf(lines),
  loadingChargePaise: toPaise(loadingCharge),
  dueDate: dueDate || null,
  dispatchDate: dispatchDate || null,
});

export const byId = (rows, id) => rows.find((row) => String(row.id) === id);

export function totalsOf({ partyId, supplyState, lines, loadingCharge }, { parties, business }) {
  const interstate = isInterstate(business.businessState, supplyState || byId(parties, partyId)?.state);
  return { interstate, ...billTotals({ items: itemsOf(lines), loadingChargePaise: toPaise(loadingCharge), interstate }) };
}

// Only a registered seller charges GST: the business on a sale, the party on a purchase.
export function usualGstRate({ type, partyId }, productId, { parties, products, business }) {
  const charges = type === 'sale' ? canChargeGst(business) : byId(parties, partyId)?.gstin;
  return String((charges && byId(products, productId)?.gstRateBp) || 0);
}

// The state belongs to the party, and a bill number to the side that gave it. A GST rate picked by hand stays.
export function changeTrade(fields, change, records) {
  const next = { ...fields, ...change, supplyState: '', ...(change.type && { billNo: '' }) };
  const lines = next.lines.map((line) => (line.gstPicked ? line : { ...line, gstRate: usualGstRate(next, line.productId, records) }));
  return { ...next, lines };
}

export function fieldsOfDraft(draft, records) {
  const fields = fieldsOf(draft);
  return { ...fields, lines: fields.lines.map((line) => ({ ...line, gstRate: usualGstRate(fields, line.productId, records) })) };
}

export const isChanged = (fields, original) => Object.keys(original).some((key) => JSON.stringify(original[key]) !== JSON.stringify(fields[key]));
