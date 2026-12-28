const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const shortRupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 });
const dates = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const formatMoney = (paise) => rupees.format(paise / 100);
export const formatMoneyShort = (paise) => shortRupees.format(paise / 100);
export const formatDate = (date) => (date ? dates.format(new Date(`${date}T00:00:00Z`)) : '–');
export const formatQuantity = (quantity, unit) => `${quantity.toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${unit}`;

export const toPaise = (value) => Math.round(Number(value) * 100);
// Must match models/money.js, so the total on screen is the total that gets saved.
export const lineTotalPaise = (quantity, unitPricePaise) => Math.round(Number((quantity * unitPricePaise).toPrecision(15)));
export const toRupees = (paise) => String(paise / 100);

export const localDate = (date = new Date()) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
