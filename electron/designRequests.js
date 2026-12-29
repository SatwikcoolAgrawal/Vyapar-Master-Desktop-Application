const { z } = require('../models/validation');
const { COLUMNS, MAX_FOOTER, MAX_TEXT, OPTIONS, PLACEHOLDERS, SECTIONS, TEMPLATES, change, move, unknownPlaceholders } = require('../models/design.mjs');

// Plain names, because a small model chooses better between words than between ids such as "text1".
const SECTION_NAMES = { party_details: 'parties', items_table: 'items', totals: 'totals', gst_by_rate: 'tax', payments_received: 'payments', balance_due: 'balance', payment_details: 'pay', terms: 'text1', note: 'text2', extra_text: 'text3', signature: 'signature' };
const COLUMN_NAMES = { line_number: 'number', item: 'item', hsn: 'hsn', quantity: 'quantity', rate: 'rate', gst_rate: 'gst', gst_amount: 'tax', amount: 'amount' };
const PLACES = { terms: 'text1', note: 'text2', extra_text: 'text3' };

const names = (values) => z.enum(Object.keys(values));
const sectionName = names(SECTION_NAMES);
const columnName = names(COLUMN_NAMES);
const position = z.enum(['first', 'last', 'up', 'down', 'before', 'after']);

const answer = z.strictObject({
  changes: z
    .array(
      z.discriminatedUnion('set', [
        z.strictObject({ set: z.literal('template'), to: names(TEMPLATES) }),
        z.strictObject({ set: z.literal('color'), to: z.string().regex(/^#[0-9A-Fa-f]{6}$/) }),
        ...Object.keys(OPTIONS).map((name) => z.strictObject({ set: z.literal(name), to: names(OPTIONS[name].values) })),
        z.strictObject({ set: z.literal('section'), name: sectionName, show: z.boolean() }),
        z.strictObject({ set: z.literal('move_section'), name: sectionName, to: position, other: sectionName.nullable() }),
        z.strictObject({ set: z.literal('column'), name: columnName, show: z.boolean() }),
        z.strictObject({ set: z.literal('move_column'), name: columnName, to: position, other: columnName.nullable() }),
        z.strictObject({ set: z.literal('column_heading'), name: columnName, to: z.string().min(1).max(24) }),
        z.strictObject({ set: z.literal('text'), place: names(PLACES), title: z.string().max(60), text: z.string().max(MAX_TEXT) }),
        z.strictObject({ set: z.literal('footer'), text: z.string().max(MAX_FOOTER) }),
        z.strictObject({ set: z.literal('page_numbers'), show: z.boolean() }),
      ]),
    )
    .max(12),
});
const { $schema, ...schema } = z.toJSONSchema(answer);

const EXAMPLES = [
  ['make it dark green and put the logo in the middle', [{ set: 'color', to: '#14532D' }, { set: 'logoPlace', to: 'center' }]],
  ['logo bada karo aur right side rakho', [{ set: 'logoSize', to: 'large' }, { set: 'logoPlace', to: 'right' }]],
  ['table with full borders and a coloured heading', [{ set: 'tableStyle', to: 'grid' }, { set: 'tableHead', to: 'filled' }]],
  ['hide payments, show serial numbers', [{ set: 'section', name: 'payments_received', show: false }, { set: 'column', name: 'line_number', show: true }]],
  ['call the item column Goods', [{ set: 'column_heading', name: 'item', to: 'Goods' }]],
  ['add terms: goods once sold are not taken back, interest 18% after due date', [{ set: 'text', place: 'terms', title: 'Terms and conditions', text: '1. Goods once sold are not taken back.\n2. Interest at 18% is charged after the due date.' }]],
  ['a short thank you note with the customer name', [{ set: 'text', place: 'note', title: '', text: 'Thank you for your business, {party}.' }]],
  ['write Subject to Jaipur jurisdiction at the bottom of every page', [{ set: 'footer', text: 'Subject to Jaipur jurisdiction' }]],
  ['no page numbers please', [{ set: 'page_numbers', show: false }]],
  ['put the terms at the end', [{ set: 'move_section', name: 'terms', to: 'last', other: null }]],
  ['quantity should come before the HSN column', [{ set: 'move_column', name: 'quantity', to: 'before', other: 'hsn' }]],
  ['make it look like an old traditional bill', [{ set: 'template', to: 'traditional' }]],
  ['change the total to 5000', []],
];

const PROMPT = [
  'You turn what a shop owner in India wants into changes to the design of their printed bill. Reply only with JSON: {"changes": [...]}. Change only what was asked. You see and change no amounts, names or tax. If nothing in the list fits, reply {"changes": []}.',
  '',
  'template: ledger, bold (filled top, shaded rows), traditional (serif, boxes, grid), simple (no lines).',
  'color: the main colour, as a hex code. Use dark shades, so words stay readable: blue #1D4E89, red #A61B1B, green #14532D, orange #9A4306, pink #9D174D, purple #4C1D6B, gold #7A5C00, grey #374151, black #15181E.',
  ...Object.entries(OPTIONS).map(([name, { values }]) => `${name}: ${Object.entries(values).map(([value, label]) => `${value} (${label})`).join(', ')}.`),
  'section, column: show or hide a part of the bill, or a column of the items table. Only when asked to show or hide.',
  'move_section, move_column: change the order. to is before or after with the other part, or first, last, up or down with other null.',
  'column_heading: rename a column.',
  'text: terms for conditions, note for a short message, extra_text for anything else. Write good, short, polite sentences in the language the owner asks for. Never invent facts such as phone numbers, account numbers, addresses or rates.',
  'footer: one short line at the bottom of every page (niche, neeche).',
  'page_numbers: show or hide the page numbers.',
  `In text and footer the bill can fill in: ${Object.entries(PLACEHOLDERS).map(([key, label]) => `{${key}} ${label}`).join(', ')}. Use no other curly brackets.`,
  '',
  'Examples:',
  ...EXAMPLES.map(([request, changes]) => `${request}\n${JSON.stringify({ changes })}`),
].join('\n');

const ON_TAX_INVOICES = 'Tax invoices will still show it, because GST rules ask for it.';

function moveTo(list, id, to, other) {
  const steps = { first: -list.length, up: -1, down: 1, last: list.length }[to];
  if (steps) return move(list, id, steps);
  const place = (key) => list.findIndex((item) => item.id === key);
  if (!other || other === id) return list;
  const target = place(other) - place(id);
  if (to === 'before') return move(list, id, target > 0 ? target - 1 : target);
  return move(list, id, target > 0 ? target : target + 1);
}

function setPart(list, rules, id, show) {
  const { label, always, taxInvoice } = rules[id];
  if (!show && always) return { list, said: `${label} cannot be hidden, because every bill needs it.` };
  return { list: change(list, id, { show }), said: `${label}: ${show ? 'shown' : 'hidden'}.${!show && taxInvoice ? ` ${ON_TAX_INVOICES}` : ''}` };
}

function applyOne(design, item) {
  const { set } = item;
  const list = set.endsWith('column') ? 'columns' : 'sections';
  const rules = list === 'columns' ? COLUMNS : SECTIONS;
  const id = (list === 'columns' ? COLUMN_NAMES : SECTION_NAMES)[item.name];
  if (OPTIONS[set]) return [{ ...design, [set]: item.to }, `${OPTIONS[set].label}: ${OPTIONS[set].values[item.to]}.`];
  switch (set) {
    case 'template':
      return [{ ...design, ...TEMPLATES[item.to].look }, `Template: ${TEMPLATES[item.to].label}.`];
    case 'color':
      return [{ ...design, accent: item.to }, `Colour: ${item.to.toUpperCase()}.`];
    case 'section':
    case 'column': {
      const { list: next, said } = setPart(design[list], rules, id, item.show);
      return [{ ...design, [list]: next }, said];
    }
    case 'move_section':
    case 'move_column':
      return [{ ...design, [list]: moveTo(design[list], id, item.to, (list === 'columns' ? COLUMN_NAMES : SECTION_NAMES)[item.other]) }, `${rules[id].label}: moved.`];
    case 'column_heading':
      return [{ ...design, columns: change(design.columns, COLUMN_NAMES[item.name], { label: item.to.trim() || COLUMNS[COLUMN_NAMES[item.name]].label }) }, `Column heading: ${item.to.trim()}.`];
    case 'text': {
      const place = PLACES[item.place];
      const next = { ...design, texts: { ...design.texts, [place]: { title: item.title.trim(), text: item.text.trim() } } };
      // Text in a hidden section would look as if nothing happened.
      return [{ ...next, sections: item.text.trim() ? change(next.sections, place, { show: true }) : next.sections }, `${SECTIONS[place].label}: ${item.text.trim() ? 'written. Read it before you save' : 'removed'}.`];
    }
    case 'footer':
      return [{ ...design, footer: item.text.trim() }, 'Footer: changed.'];
    default:
      return [{ ...design, pageNumbers: item.show }, `Page numbers: ${item.show ? 'shown' : 'hidden'}.`];
  }
}

// The model only names changes. The app makes them, and nothing is saved until the user saves.
function applyChanges(design, changes) {
  const done = [];
  let next = design;
  for (const item of changes) {
    const [changed, said] = applyOne(next, item);
    next = changed;
    done.push(said);
  }
  return { design: next, done };
}

function readAnswer(value) {
  const parsed = answer.safeParse(value);
  const invented = parsed.success && parsed.data.changes.some(({ title = '', text = '' }) => unknownPlaceholders(title + text).length);
  if (!parsed.success || invented) throw new Error('The assistant did not answer in a form the app can use. Ask in other words.');
  return parsed.data.changes;
}

async function suggestChanges({ design, request }, askJson) {
  const { texts, footer } = design;
  const written = Object.entries(PLACES).filter(([, id]) => texts[id].text).map(([name, id]) => `${name}: ${JSON.stringify(texts[id])}`);
  // The texts go along so "make the terms shorter" has something to work on. Nothing from the ledger does.
  const now = [...written, footer && `footer: ${JSON.stringify(footer)}`].filter(Boolean).join('\n');
  const messages = [
    { role: 'system', content: PROMPT },
    { role: 'user', content: now ? `Texts on the bill now:\n${now}\n\nChange: ${request}` : request },
  ];
  const changes = readAnswer(await askJson({ messages, name: 'design', schema }));
  if (!changes.length) throw new Error('That is not something the design can change. Try a colour, the logo, a section, a column or a text.');
  return applyChanges(design, changes);
}

module.exports = { PROMPT, applyChanges, suggestChanges };
