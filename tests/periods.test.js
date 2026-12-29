import { expect, test } from 'vitest';
import { readDate, resolvePeriod } from '../electron/periods';

const now = new Date(2026, 11, 29, 10);
const range = (from, to = from) => ({ from, to });

test.each([
  ['today', range('2026-12-29')],
  ['yesterday', range('2026-12-28')],
  ['this_week', range('2026-12-28', '2026-12-29')],
  ['last_week', range('2026-12-21', '2026-12-27')],
  ['last_month', range('2026-11-01', '2026-11-30')],
  ['this_quarter', range('2026-10-01', '2026-12-29')],
  ['last_quarter', range('2026-07-01', '2026-09-30')],
  ['last_year', range('2025-01-01', '2025-12-31')],
  ['this_financial_year', range('2026-04-01', '2026-12-29')],
  ['last_financial_year', range('2025-04-01', '2026-03-31')],
  [{ in: 'June' }, range('2026-06-01', '2026-06-30')],
  [{ in: 'feb 2024' }, range('2024-02-01', '2024-02-29')],
  [{ in: '10 days' }, range('2026-12-20', '2026-12-29')],
  [{ in: '10 days ago' }, range('2026-12-19')],
  [{ from: '10 days ago', to: 'today' }, range('2026-12-20', '2026-12-29')],
  [{ since: 'April' }, range('2026-04-01', '2026-12-29')],
  [{ from: '1 dec', to: '15 dec' }, range('2026-12-01', '2026-12-15')],
  [{ from: 'October', to: 'January' }, range('2025-10-01', '2026-01-31')],
  [{ in: 'Diwali' }, null],
  [{ in: '31 feb' }, null],
])('period %j', (period, expected) => {
  expect(resolvePeriod(period, now)).toEqual(expected);
});

test('last month in January is December, and the financial year starts in April', () => {
  const january = new Date(2027, 0, 5);
  expect(resolvePeriod('last_month', january)).toEqual(range('2026-12-01', '2026-12-31'));
  expect(resolvePeriod('this_financial_year', january)).toEqual(range('2026-04-01', '2027-01-05'));
});

test.each([
  ['15 January', true, '2027-01-15'],
  ['15 January', false, '2026-01-15'],
  ['kal', true, '2026-12-30'],
  ['kal', false, '2026-12-28'],
  ['5/1', true, '2027-01-05'],
  ['5/1/26', false, '2026-01-05'],
  ['2 weeks', true, '2027-01-12'],
  ['friday', true, '2027-01-01'],
  ['friday', false, '2026-12-25'],
  ['3rd march 2025', false, '2025-03-03'],
])('date %s, ahead %s', (text, ahead, expected) => {
  expect(readDate(text, { ahead, now })).toEqual(range(expected));
});
