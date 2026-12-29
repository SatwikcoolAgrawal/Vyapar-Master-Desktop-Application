// An ES module, so the form can use the same rules and always shows the total that gets saved.
export const GST_RATES_BP = [0, 25, 150, 300, 500, 1200, 1800, 2800, 4000];

export const STATES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi',
  '08': 'Rajasthan', '09': 'Uttar Pradesh', 10: 'Bihar', 11: 'Sikkim', 12: 'Arunachal Pradesh', 13: 'Nagaland', 14: 'Manipur', 15: 'Mizoram',
  16: 'Tripura', 17: 'Meghalaya', 18: 'Assam', 19: 'West Bengal', 20: 'Jharkhand', 21: 'Odisha', 22: 'Chhattisgarh', 23: 'Madhya Pradesh',
  24: 'Gujarat', 26: 'Dadra and Nagar Haveli and Daman and Diu', 27: 'Maharashtra', 29: 'Karnataka', 30: 'Goa', 31: 'Lakshadweep', 32: 'Kerala',
  33: 'Tamil Nadu', 34: 'Puducherry', 35: 'Andaman and Nicobar Islands', 36: 'Telangana', 37: 'Andhra Pradesh', 38: 'Ladakh', 97: 'Other Territory',
};

const GSTIN = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z][A-Z][0-9A-Z]$/;
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function isGstin(value) {
  if (!GSTIN.test(value) || !STATES[value.slice(0, 2)]) return false;
  // The last character is a check digit, so a mistyped number is caught before it reaches a tax invoice.
  const sum = [...value.slice(0, 14)].reduce((total, character, index) => {
    const product = DIGITS.indexOf(character) * (index % 2 ? 2 : 1);
    return total + Math.floor(product / 36) + (product % 36);
  }, 0);
  return DIGITS[(36 - (sum % 36)) % 36] === value[14];
}

export const isInterstate = (businessGstin, partyState) => Boolean(businessGstin && partyState && businessGstin.slice(0, 2) !== partyState);

// Floating point turns 1.005 x 10100 into 10150.499..., so noise past 15 digits is dropped before rounding.
export const lineTotalPaise = (quantity, unitPricePaise) => Math.round(Number((quantity * unitPricePaise).toPrecision(15)));

const sum = (values) => values.reduce((total, value) => total + value, 0);

// The loading charge is part of the value that GST is charged on, so it is shared over the items by amount.
export function billTotals({ items, loadingChargePaise, interstate }) {
  const amounts = items.map(({ quantity, unitPricePaise }) => lineTotalPaise(quantity, unitPricePaise));
  let goodsLeft = sum(amounts);
  let loadingLeft = loadingChargePaise;
  const lines = items.map(({ gstRateBp }, index) => {
    const amountPaise = amounts[index];
    const loading = goodsLeft ? Math.round(loadingLeft * (amountPaise / goodsLeft)) : loadingLeft;
    goodsLeft -= amountPaise;
    loadingLeft -= loading;
    const taxablePaise = amountPaise + loading;
    // CGST and SGST are two equal taxes, each rounded on its own.
    const taxPaise = interstate ? Math.round((taxablePaise * gstRateBp) / 10000) : 2 * Math.round((taxablePaise * gstRateBp) / 20000);
    return { amountPaise, taxablePaise, taxPaise };
  });
  const goodsPaise = sum(amounts);
  const taxPaise = sum(lines.map((line) => line.taxPaise));
  return { lines, goodsPaise, taxPaise, totalPaise: goodsPaise + loadingChargePaise + taxPaise };
}

export const billLabel = ({ type, billNo, id }) => (type === 'sale' && billNo) || `#${id}`;

// The Indian financial year runs from April to March, and bill numbers start again with it.
export const financialYear = (date) => {
  const start = Number(date.slice(0, 4)) - (date.slice(5, 7) < '04' ? 1 : 0);
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
};
