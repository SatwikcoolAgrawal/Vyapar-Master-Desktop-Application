const MAX_NAMES = 5;

const words = (text) => (text.toLowerCase().replaceAll('&', ' and ').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ');
const findNamed = (rows, name) => rows.find((row) => words(row.name) === words(name));
const contains = (longer, shorter) => Boolean(words(shorter)) && ` ${words(longer)} `.includes(` ${words(shorter)} `);
const startsInside = (row, name) => Boolean(words(name)) && ` ${words(row.name)}`.includes(` ${words(name)}`);

// How many letters differ, so a typing mistake can be told from another name.
function distance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length];
}

const isTypo = (row, name) => {
  const wanted = words(name);
  const allowed = wanted.length > 7 ? 2 : 1;
  return wanted.length > 3 && [words(row.name), ...words(row.name).split(' ')].some((part) => distance(part, wanted) <= allowed);
};
// Only for suggestions: "Ram Kumar" and a saved "Ram" can be two different people.
const closeTo = (rows, name) => rows.filter((row) => startsInside(row, name) || contains(name, row.name) || isTypo(row, name));
const namesOf = (rows) => rows.slice(0, MAX_NAMES).map((row) => row.name).join(', ');

// "10 bags of cement" means the saved product Cement, but "white cement" is another product.
function findProduct(rows, name) {
  const matches = rows.filter((row) => {
    const unit = words(row.unit).split(' ');
    const rest = ` ${words(name)} `.replace(` ${words(row.name)} `, ' ').split(' ').filter(Boolean);
    return contains(name, row.name) && rest.every((word) => word === 'of' || /^\d+$/.test(word) || unit.includes(word) || unit.includes(word.replace(/e?s$/, '')));
  });
  return findNamed(rows, name) ?? (matches.length === 1 ? matches[0] : undefined);
}

// The row that the owner picked for these words before. Not when they could now mean another row too.
function learntRow(rows, name, learnt) {
  const known = learnt.find((item) => item.words === words(name));
  const row = known && rows.find(({ id }) => id === known.id);
  if (!row || rows.some((other) => other !== row && (contains(other.name, name) || startsInside(other, name)))) return undefined;
  return row;
}

// The rows whose names are in a text. "White Cement" is not also "Cement".
function namedIn(rows, text) {
  let rest = ` ${words(text)} `;
  return [...rows]
    .sort((a, b) => b.name.length - a.name.length)
    .filter((row) => {
      const name = ` ${words(row.name)} `;
      if (!name.trim() || !rest.includes(name)) return false;
      rest = rest.replaceAll(name, ' | ');
      return true;
    });
}

const NUMBER_WORDS = { one: 1, ek: 1, two: 2, do: 2, three: 3, teen: 3, four: 4, char: 4, chaar: 4, five: 5, paanch: 5, panch: 5, six: 6, chhe: 6, seven: 7, saat: 7, eight: 8, aath: 8, nine: 9, nau: 9, ten: 10, das: 10, twelve: 12, barah: 12, fifteen: 15, twenty: 20, bees: 20, fifty: 50, pachas: 50 };
const SCALES = { k: 1000, thousand: 1000, hazar: 1000, hazaar: 1000, hajar: 1000, hajaar: 1000, hundred: 100, sau: 100, lakh: 100000, lac: 100000 };
const NUMBER = /(\d[\d,]*(?:\.\d+)?)\s*(k|hazaa?r|hajaa?r|thousand|hundred|sau|lakh|lac)?(?![a-z])/g;
// What each number in a text can mean: "5k" and "2 lakh" count as the full number too.
const numberMeanings = (text) =>
  [...text.toLowerCase().matchAll(NUMBER)].map(([, digits, scale]) => {
    const number = Number(digits.replaceAll(',', ''));
    return scale ? [number, number * SCALES[scale]] : [number];
  });
const readNumbers = (text) => numberMeanings(text.toLowerCase().replace(/[a-z]+/g, (word) => NUMBER_WORDS[word] ?? word)).flat();

module.exports = { closeTo, contains, findNamed, findProduct, isTypo, learntRow, namedIn, namesOf, numberMeanings, readNumbers, startsInside, words };
