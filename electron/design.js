const fs = require('fs');
const { dialog, nativeImage } = require('electron');
const { z } = require('../models/validation');
const { billTotals, canChargeGst } = require('../models/bill.mjs');
const { COLUMNS, DEFAULT_DESIGN, MAX_FOOTER, MAX_LOGO_LENGTH, MAX_TEXT, OPTIONS, SECTIONS, TEXT_IDS, unknownPlaceholders } = require('../models/design.mjs');
const { pdfOf, previewHtml, requireBusinessName, savePdf } = require('./bills');
const { suggestChanges } = require('./designRequests');

const MAX_IMAGE_FILE = 15 * 1024 * 1024;

const choice = (name) => z.enum(Object.keys(OPTIONS[name].values));
const part = (rules, fields = {}) => z.strictObject({ id: z.enum(Object.keys(rules)), show: z.boolean(), ...fields });
// Every part has to be there exactly once, so no section or column can be lost or doubled.
const complete = (item, rules) =>
  z
    .array(item)
    .length(Object.keys(rules).length)
    .refine((list) => new Set(list.map(({ id }) => id)).size === list.length);
const written = (max) =>
  z.string().max(max).refine((text) => !unknownPlaceholders(text).length, {
    error: ({ input }) => `${unknownPlaceholders(input)[0]} is not something the bill can fill in. Choose one from the list.`,
  });
const text = z.strictObject({ title: written(60).trim(), text: written(MAX_TEXT) });
const section = part(SECTIONS);
const column = part(COLUMNS, { label: z.string().trim().min(1, 'Every column needs a heading').max(24) });

const design = z.strictObject({
  accent: z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour'),
  ...Object.fromEntries(Object.keys(OPTIONS).map((name) => [name, choice(name)])),
  sections: complete(section, SECTIONS),
  columns: complete(column, COLUMNS),
  texts: z.strictObject(Object.fromEntries(TEXT_IDS.map((id) => [id, text]))),
  footer: written(MAX_FOOTER),
  pageNumbers: z.boolean(),
});

const logo = z.string().max(MAX_LOGO_LENGTH).regex(/^(data:image\/png;base64,[A-Za-z0-9+/]+={0,2})?$/, 'Choose the logo again');
const look = z.strictObject({ design, logo });
const suggestion = z.strictObject({ design, request: z.string().trim().min(1, 'Write what to change').max(600) });

const valid = (schema, value, fallback) => {
  const { success, data } = schema.safeParse(value);
  return success ? data : fallback;
};

function repairList(stored, item, standard) {
  const known = new Map();
  for (const value of Array.isArray(stored) ? stored : []) {
    const { success, data } = item.safeParse(value);
    if (success && !known.has(data.id)) known.set(data.id, data);
  }
  return [...known.values(), ...standard.filter(({ id }) => !known.has(id))];
}

// Another version of the app can have other parts, so each one is checked alone and only a bad one goes back to the standard.
function repair(stored) {
  const values = Object(stored);
  const kept = Object.entries(DEFAULT_DESIGN).map(([key, standard]) => [key, valid(design.shape[key], values[key], standard)]);
  return {
    ...Object.fromEntries(kept),
    sections: repairList(values.sections, section, DEFAULT_DESIGN.sections),
    columns: repairList(values.columns, column, DEFAULT_DESIGN.columns),
    texts: Object.fromEntries(TEXT_IDS.map((id) => [id, valid(text, values.texts?.[id], DEFAULT_DESIGN.texts[id])])),
  };
}

function parse(json) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

const SAMPLE_ITEMS = [
  { productName: 'UltraTech Cement PPC', unit: 'bag', hsn: '2523', quantity: 40, unitPricePaise: 38000, gstRateBp: 1800 },
  { productName: 'Red Bricks', unit: 'pcs', hsn: '6901', quantity: 2000, unitPricePaise: 900, gstRateBp: 500 },
  { productName: 'River Sand', unit: 'ton', hsn: '2505', quantity: 2.5, unitPricePaise: 145000, gstRateBp: 500 },
];

// A made-up bill for a business like this one, so the design can be seen before the first sale.
function sampleBill(settings) {
  const business = { ...settings, businessName: settings.businessName || 'Your business name' };
  const items = SAMPLE_ITEMS.map((item) => ({ ...item, gstRateBp: canChargeGst(settings) ? item.gstRateBp : 0 }));
  const loadingChargePaise = 150000;
  const { lines, taxPaise, totalPaise } = billTotals({ items, loadingChargePaise, interstate: false });
  const paidPaise = 1000000;
  const { businessName, businessAddress, businessPhone, businessGstin, businessState, gstScheme } = business;
  const entry = {
    id: 1, type: 'sale', billNo: '26-27/1', interstate: false, supplyState: businessState, taxPaise, totalPaise, loadingChargePaise,
    paidPaise, balancePaise: totalPaise - paidPaise, partyPhone: '98250 11223', partyAddress: '', orderDate: '2026-12-20', dispatchDate: null, dueDate: '2027-01-05',
    deliveryLocation: 'Plot 22, Vesu', contactName: 'Mahesh', contactPhone: '98250 11224',
    items: items.map((item, index) => ({ ...item, ...lines[index] })),
    payments: [{ paidOn: '2026-12-21', method: 'upi', amountPaise: paidPaise }],
    issued: { partyName: 'Patel Construction', partyAddress: '22 Ring Road, Surat', partyGstin: '', businessName, businessAddress, businessPhone, businessGstin, businessState, gstScheme },
  };
  return { entry, business };
}

function createDesign({ ledger, config, askJson, getWindow }) {
  // A restored backup can hold anything, so what is stored is checked again each time.
  function get() {
    const { billDesign, billLogo } = ledger.getSettings();
    return { design: repair(parse(billDesign ?? '')), logo: valid(logo, billLogo, '') };
  }

  function save(input) {
    ledger.saveSettings({ billDesign: JSON.stringify(input.design), billLogo: input.logo });
    return get();
  }

  async function chooseLogo() {
    const { canceled, filePaths } = await dialog.showOpenDialog(getWindow(), {
      properties: ['openFile'],
      filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg'] }],
    });
    if (canceled) return { picture: null };
    const { size } = await fs.promises.stat(filePaths[0]);
    if (size > MAX_IMAGE_FILE) throw new Error('This picture is larger than 15 MB. Choose a smaller one.');
    const data = await fs.promises.readFile(filePaths[0]);
    if (nativeImage.createFromBuffer(data).isEmpty()) throw new Error('This file is not a PNG or JPG picture');
    const type = data[0] === 0xff ? 'jpeg' : 'png';
    return { picture: `data:image/${type};base64,${data.toString('base64')}` };
  }

  function preview(input) {
    const { entry, business } = sampleBill(config.getPublic());
    return previewHtml(entry, business, input);
  }

  async function saveSample(input) {
    requireBusinessName(config.getPublic());
    const { entry, business } = sampleBill(config.getPublic());
    return savePdf({ fileName: 'Sample-bill.pdf', data: await pdfOf(entry, business, input) }, getWindow());
  }

  return { get, save, chooseLogo, preview, saveSample, suggest: (input) => suggestChanges(input, askJson) };
}

module.exports = { createDesign, design, look, sampleBill, suggestion };
