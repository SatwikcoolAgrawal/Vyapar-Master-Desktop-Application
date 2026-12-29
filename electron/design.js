const fs = require('fs');
const { dialog, nativeImage } = require('electron');
const { z } = require('../models/validation');
const { billTotals, canChargeGst } = require('../models/bill.mjs');
const { COLUMNS, DEFAULT_DESIGN, MAX_FOOTER, MAX_TEXT, OPTIONS, SECTIONS, TEXT_IDS, unknownPlaceholders } = require('../models/design.mjs');
const { pdfOf, previewHtml, requireBusinessName, savePdf } = require('./bills');
const { suggestChanges } = require('./designRequests');

const MAX_IMAGE_FILE = 15 * 1024 * 1024;
const MAX_LOGO_BYTES = 300 * 1024;
const LOGO_SIZES = [800, 500, 300, 150];
const PNG = 'data:image/png;base64,';

const choice = (name) => z.enum(Object.keys(OPTIONS[name].values));
// Every part has to be there exactly once, so no section or column can be lost or doubled.
const complete = (rules, fields) =>
  z
    .array(z.strictObject({ id: z.enum(Object.keys(rules)), show: z.boolean(), ...fields }))
    .length(Object.keys(rules).length)
    .refine((list) => new Set(list.map(({ id }) => id)).size === list.length);
const written = (max) =>
  z.string().max(max).refine((text) => !unknownPlaceholders(text).length, {
    error: ({ input }) => `${unknownPlaceholders(input)[0]} is not something the bill can fill in. Choose one from the list.`,
  });
const text = z.strictObject({ title: z.string().trim().max(60), text: written(MAX_TEXT) });

const design = z.strictObject({
  accent: z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour'),
  ...Object.fromEntries(Object.keys(OPTIONS).map((name) => [name, choice(name)])),
  sections: complete(SECTIONS, {}),
  columns: complete(COLUMNS, { label: z.string().trim().min(1, 'Every column needs a heading').max(24) }),
  texts: z.strictObject(Object.fromEntries(TEXT_IDS.map((id) => [id, text]))),
  footer: written(MAX_FOOTER),
  pageNumbers: z.boolean(),
});

const logo = z.string().max(PNG.length + Math.ceil(MAX_LOGO_BYTES / 3) * 4).regex(/^(data:image\/png;base64,[A-Za-z0-9+/]+={0,2})?$/, 'Choose the logo again');
const look = z.strictObject({ design, logo });
const suggestion = z.strictObject({ design, request: z.string().trim().min(1, 'Write what to change').max(600) });

function read(value, schema, fallback) {
  try {
    return schema.parse(value);
  } catch {
    return fallback;
  }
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

function shrink(image) {
  for (const limit of LOGO_SIZES) {
    const { width, height } = image.getSize();
    const scale = Math.min(1, limit / Math.max(width, height));
    const resized = scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' }) : image;
    const data = resized.toPNG();
    if (data.length <= MAX_LOGO_BYTES) return `${PNG}${data.toString('base64')}`;
  }
  throw new Error('This picture is too detailed for a logo. Choose a simpler one.');
}

function createDesign({ ledger, config, askJson, getWindow }) {
  // A restored backup can hold anything, so what is stored is checked again each time.
  function get() {
    const { billDesign, billLogo } = ledger.getSettings();
    return { design: read(parse(billDesign ?? ''), design, DEFAULT_DESIGN), logo: read(billLogo, logo, '') };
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
    if (canceled) return { logo: null };
    const { size } = await fs.promises.stat(filePaths[0]);
    if (size > MAX_IMAGE_FILE) throw new Error('This picture is larger than 15 MB. Choose a smaller one.');
    // Drawing the picture again leaves out anything hidden in the file, such as where a photo was taken.
    const image = nativeImage.createFromBuffer(await fs.promises.readFile(filePaths[0]));
    if (image.isEmpty()) throw new Error('This file is not a PNG or JPG picture');
    return { logo: shrink(image) };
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
