import { localDate, toPaise, toRupees } from '../../lib/format';

export const newFields = () => ({
  type: 'sale',
  partyId: '',
  productId: '',
  quantity: '',
  rate: '',
  loadingCharge: '',
  orderDate: localDate(),
  dueDate: '',
  dispatchDate: '',
  deliveryLocation: '',
  contactName: '',
  contactPhone: '',
  notes: '',
});

// An assistant draft has no id for a party or product that is not saved yet.
export const fieldsOf = (entry) => ({
  type: entry.type,
  partyId: String(entry.partyId ?? ''),
  productId: String(entry.productId ?? ''),
  quantity: String(entry.quantity),
  rate: toRupees(entry.unitPricePaise),
  loadingCharge: entry.loadingChargePaise ? toRupees(entry.loadingChargePaise) : '',
  orderDate: entry.orderDate,
  dueDate: entry.dueDate ?? '',
  dispatchDate: entry.dispatchDate ?? '',
  deliveryLocation: entry.deliveryLocation,
  contactName: entry.contactName,
  contactPhone: entry.contactPhone,
  notes: entry.notes,
});

export const toInput = ({ partyId, productId, quantity, rate, loadingCharge, dueDate, dispatchDate, ...rest }) => ({
  ...rest,
  partyId: Number(partyId),
  productId: Number(productId),
  quantity: Number(quantity),
  unitPricePaise: toPaise(rate),
  loadingChargePaise: toPaise(loadingCharge),
  dueDate: dueDate || null,
  dispatchDate: dispatchDate || null,
});

// Rounds the same way as the ledger, so the total on screen is the total that gets saved.
export const totalOf = ({ quantity, rate, loadingCharge }) => Math.round(Number(quantity) * toPaise(rate)) + toPaise(loadingCharge);

export const isChanged = (fields, entry) => {
  const saved = fieldsOf(entry);
  return Object.keys(saved).some((key) => saved[key] !== fields[key]);
};
