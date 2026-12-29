const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const UNITS = { day: 'day', din: 'day', week: 'week', hafte: 'week', month: 'month', mahine: 'month', year: 'year', saal: 'year' };
// India's financial year starts in April.
const YEAR_STARTS = { year: 0, financial_year: 3 };

const isoDate = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
const at = (year, month, day) => isoDate(new Date(year, month, day));
const whole = (year, month) => ({ from: at(year, month, 1), to: at(year, month + 1, 0) });
const single = (date) => ({ from: date, to: date });

// Named periods that are still running end today.
function namedPeriod(name, now = new Date()) {
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const today = isoDate(now);
  if (name === 'all') return {};
  if (name === 'today') return single(today);
  if (name === 'yesterday') return single(at(year, month, day - 1));
  const [, which, unit] = name.match(/^(this|last)_(.+)$/);
  const back = which === 'last' ? 1 : 0;
  let start;
  if (unit === 'week') start = (step) => at(year, month, day - ((now.getDay() + 6) % 7) - 7 * step);
  else if (unit === 'month') start = (step) => at(year, month - step, 1);
  else if (unit === 'quarter') start = (step) => at(year, month - (month % 3) - 3 * step, 1);
  else {
    const first = YEAR_STARTS[unit];
    start = (step) => at(year - (month < first ? 1 : 0) - step, first, 1);
  }
  if (!back) return { from: start(0), to: today };
  const next = new Date(`${start(0)}T00:00:00`);
  return { from: start(1), to: at(next.getFullYear(), next.getMonth(), next.getDate() - 1) };
}

const indexOf = (names, word) => names.findIndex((name) => word?.slice(0, 3) === name);

// Reads a day, month or year the way people type it. Without a year it means the nearest one in the past, or ahead for a due date.
function readDate(text, { ahead = false, now = new Date() } = {}) {
  const value = text.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/[,._]/g, ' ').replace(/\s+/g, ' ');
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const shifted = (days) => single(at(year, month, day + days));
  if (/^(today|aaj|now|abhi)$/.test(value)) return shifted(0);
  if (value === 'yesterday') return shifted(-1);
  if (value === 'tomorrow') return shifted(1);
  if (value === 'kal') return shifted(ahead ? 1 : -1);
  if (/^(day before yesterday|parso|parson)$/.test(value)) return shifted(ahead ? 2 : -2);
  if (/^(this|last) (week|month|quarter|year|financial year)$/.test(value)) return namedPeriod(value.replaceAll(' ', '_'), now);
  if (/^next (week|month)$/.test(value)) return value.endsWith('week') ? shifted(7) : single(at(year, month + 1, day));

  const count = value.match(/^(?:in |last |past |within |after )?(\d{1,3}) (day|din|week|hafte|month|mahine|year|saal)s?( ago| pehle)?\b/);
  if (count) {
    const amount = Number(count[1]) * (ahead ? 1 : -1);
    const unit = UNITS[count[2]];
    const days = { day: amount, week: amount * 7 }[unit];
    const date = days === undefined ? single(at(year + (unit === 'year' ? amount : 0), month + (unit === 'month' ? amount : 0), day)) : shifted(days);
    // "5 days ago" is one day, but "5 days" in the past is a stretch that ends today.
    if (ahead || count[3]) return date;
    return { from: days === undefined ? date.from : shifted(days + 1).from, to: isoDate(now) };
  }

  const checked = (y, m, d) => {
    const date = new Date(y, m, d);
    return date.getMonth() === m && date.getDate() === d ? single(isoDate(date)) : null;
  };
  const nearest = (make) => {
    const today = isoDate(now);
    const current = make(year);
    if (ahead) return current && current.to < today ? make(year + 1) : current;
    return current && current.from > today ? make(year - 1) : current;
  };
  const fullYear = (number) => (number < 100 ? 2000 + number : number);

  const iso = value.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
  if (iso) return iso[3] ? checked(Number(iso[1]), iso[2] - 1, Number(iso[3])) : iso[2] >= 1 && iso[2] <= 12 ? whole(Number(iso[1]), iso[2] - 1) : null;
  const slashed = value.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (slashed) {
    const make = (y) => checked(y, slashed[2] - 1, Number(slashed[1]));
    return slashed[3] ? make(fullYear(Number(slashed[3]))) : nearest(make);
  }
  if (/^20\d\d$/.test(value)) return { from: at(Number(value), 0, 1), to: at(Number(value), 11, 31) };

  const words = value.split(' ').filter((word) => word !== 'of' && word !== 'on');
  const named = words.find((word) => /^[a-z]/.test(word));
  const numbers = words.filter((word) => /^\d+$/.test(word)).map(Number);
  const monthIndex = indexOf(MONTHS, named);
  if (monthIndex >= 0 && words.length === numbers.length + 1) {
    const dayNumber = numbers.find((number) => number >= 1 && number <= 31);
    const yearNumber = numbers.find((number) => number >= 2000 && number < 2100);
    if (numbers.length !== [dayNumber, yearNumber].filter(Boolean).length) return null;
    const make = (y) => (dayNumber ? checked(y, monthIndex, dayNumber) : whole(y, monthIndex));
    return yearNumber ? make(yearNumber) : nearest(make);
  }
  const weekday = indexOf(WEEKDAYS, named);
  if (weekday >= 0 && words.length === 1) return shifted(ahead ? (weekday - now.getDay() + 7) % 7 || 7 : -((now.getDay() - weekday + 7) % 7));
  return null;
}

// Turns the period of a request into order dates, or null when a date cannot be read.
function resolvePeriod(period, now = new Date()) {
  if (typeof period === 'string') return namedPeriod(period, now);
  const read = (text) => (text ? readDate(text, { now }) : {});
  // "The last 10 days" is sometimes written as from "10 days ago" to "today", which would be 11 days.
  const stretch = period.to === 'today' && /^(\d+ days) ago$/.exec(period.from)?.[1];
  if (stretch) return resolvePeriod({ in: stretch }, now);
  const from = read(period.in ?? period.since ?? period.from);
  const to = read(period.in ?? period.to);
  if (!from || !to) return null;
  const range = { from: from.from, to: to.to ?? isoDate(now) };
  // "October to January" crosses a new year.
  if (range.from > range.to) range.from = `${range.from.slice(0, 4) - 1}${range.from.slice(4)}`;
  return range;
}

module.exports = { isoDate, readDate, resolvePeriod };
