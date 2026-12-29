// The owner's own wording of a message, with the facts of a bill as places to fill.
const MAX_LENGTH = 1000;
// Words that are true on one day only, or amounts written out, would be wrong in the next message.
const PASSING = /\b(today|tonight|tomorrow|yesterday|aaj|kal|parson|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|hundred|thousand|hazaa?r|lakh|lac|crore|sau)\b/i;
// A letter on both sides of a dot is a web address, whatever its ending.
const ADDRESSES = /@|:\/\/|\p{L}\.\p{L}/u;
const PLACE = /\{(\w+)\}/g;

const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const keysOf = (facts) => JSON.stringify(Object.keys(facts).sort());

// Nothing that belongs to one bill or one party may be left outside the places.
function isReusable(template, names) {
  const rest = template.replace(PLACE, ' ');
  if (/[\p{Nd}{}]/u.test(rest) || PASSING.test(rest) || ADDRESSES.test(rest)) return false;
  const spoken = rest.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const known = names.flatMap((name) => name.toLowerCase().match(/[\p{L}\p{M}]{2,}/gu) ?? []);
  // "Ramji" and "Ramesh" may both be about Ram, but two letters can start any word.
  return !known.some((word) => spoken.some((said) => said === word || (word.length > 2 && said.startsWith(word))));
}

// Null when the message cannot be used again with every fact put back exactly.
function templateOf(text, facts, { names, required, standard = '' }) {
  if (/[{}]/.test(text)) return null;
  const values = Object.entries(facts)
    .filter(([, value]) => value)
    .sort(([, a], [, b]) => b.length - a.length);
  let template = text;
  for (const [key, value] of values) {
    // The boundaries keep "₹500" from being found inside "₹5000" or "₹1,500".
    const found = new RegExp(`(?<![\\p{L}\\p{M}\\p{Nd},.])${escape(value)}(?![\\p{L}\\p{M}\\p{Nd}]|[,.]\\p{Nd})`, 'gu');
    if (!found.test(template)) continue;
    // Two facts that read the same cannot be told apart in the next bill.
    if (values.some(([other, same]) => other !== key && same === value)) return null;
    template = template.replace(found, () => `{${key}}`);
  }
  // A name that comes more often than in the standard text is part of a greeting such as "Jai Shri Ram".
  const count = (where, part) => where.split(part).length - 1;
  if (facts.name && count(template, '{name}') > Math.max(1, count(standard, facts.name))) return null;
  if (required.some((key) => !template.includes(`{${key}}`)) || !isReusable(template, names)) return null;
  return { template, facts: keysOf(facts) };
}

// Only a bill with the same kinds of facts, because a sentence about a due date makes no sense without one.
function fill(saved, facts, names) {
  if (!saved || saved.facts !== keysOf(facts) || !isReusable(saved.template, names)) return null;
  let complete = true;
  const text = saved.template.replace(PLACE, (_, key) => {
    complete &&= Boolean(facts[key]);
    return facts[key];
  });
  return complete && text.length <= MAX_LENGTH ? text : null;
}

module.exports = { fill, templateOf };
