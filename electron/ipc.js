const { app, ipcMain } = require('electron');
const { z, id, learnt, learntItem, learntWords, party, product, entry, newEntry, payment, settlement, entryFilter, period, range } = require('../models/validation');
const { ANSWERS } = require('../models/gstr1');
const { settingsInput } = require('./config');
const { look, suggestion } = require('./design');

const nothing = z.undefined();

const password = z.string().min(10, 'The password needs at least 10 characters').max(200, 'The password can have at most 200 characters');
const newPassword = z.strictObject({ password, repeat: z.string() }).refine((value) => value.password === value.repeat, 'The two passwords are not the same');
// Older backups have no password, and a wrong one is only found by trying it.
const openPassword = z.strictObject({ password: z.string().max(200, 'The password can have at most 200 characters').default('') });

const chat = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(30),
});

const message = z.object({
  entryId: id,
  kind: z.enum(['bill', 'reminder']),
  text: z.string().trim().min(1).max(1000),
  attachBill: z.boolean(),
  askReply: z.boolean(),
});

const length = z.number().min(0).max(20000);
const area = z.strictObject({ x: length, y: length, width: length, height: length }).nullable();

const gstAnswer = z.strictObject({ key: z.string().regex(/^(unit|zero|gap|series|unregistered|iff):.{1,80}$/), value: z.enum(ANSWERS) });

const routes = ({ ledger, config, files, accounts, bills, design, whatsapp, whatsappWeb, assistant, learning, model, updates, report }) => ({
  'parties:list': [nothing, ledger.listParties],
  'parties:statement': [id, ledger.partyStatement],
  'parties:save': [party, ledger.saveParty],
  'parties:remove': [id, ledger.removeParty],
  'products:list': [nothing, ledger.listProducts],
  'products:save': [product, ledger.saveProduct],
  'products:remove': [id, ledger.removeProduct],
  'entries:list': [entryFilter, ledger.listEntries],
  'entries:get': [id, ledger.getEntry],
  'entries:save': [entry, ledger.saveEntry],
  'entries:preview': [newEntry, ledger.previewEntry],
  'entries:create': [newEntry, ledger.createEntry],
  'entries:remove': [id, ledger.removeEntry],
  'payments:add': [payment, ledger.addPayment],
  'payments:split': [settlement, ledger.splitPayment],
  'payments:settle': [settlement, ledger.settle],
  'payments:remove': [id, ledger.removePayment],
  'reports:dashboard': [nothing, ledger.dashboard],
  'reports:analytics': [range, ledger.analytics],
  'accounts:view': [period, accounts.view],
  'accounts:savePdf': [period, accounts.savePdf],
  'accounts:saveExcel': [period, accounts.saveExcel],
  'accounts:saveReturn': [period, accounts.saveReturn],
  'accounts:answer': [gstAnswer, accounts.answer],
  'files:exportCsv': [entryFilter, files.exportCsv],
  'files:backup': [newPassword, files.backup],
  'files:chooseBackup': [nothing, files.chooseBackup],
  'files:restore': [openPassword, files.restore],
  'files:databaseCopy': [nothing, files.databaseCopy],
  'files:exportExcel': [nothing, files.exportExcel],
  'files:saveTemplate': [nothing, files.saveTemplate],
  'files:chooseImport': [nothing, files.chooseImport],
  'files:importExcel': [nothing, files.importExcel],
  'files:exportTally': [range, files.exportTally],
  'settings:get': [nothing, config.getPublic],
  'settings:save': [settingsInput, config.save],
  'bills:save': [id, bills.save],
  'design:get': [nothing, design.get],
  'design:save': [look, design.save],
  'design:chooseLogo': [nothing, design.chooseLogo],
  'design:preview': [look, design.preview],
  'design:saveSample': [look, design.saveSample],
  'design:suggest': [suggestion, design.suggest],
  'whatsapp:status': [nothing, whatsapp.status],
  'whatsapp:preview': [z.object({ entryId: id, kind: z.enum(['bill', 'reminder']) }), whatsapp.preview],
  'whatsapp:send': [message, whatsapp.send],
  'whatsapp:open': [message.omit({ askReply: true }), whatsapp.open],
  'whatsapp:addPdf': [nothing, whatsapp.addPdf],
  'whatsapp:deliver': [nothing, whatsappWeb.send],
  'whatsapp:link': [nothing, () => whatsappWeb.open()],
  'whatsapp:page': [nothing, whatsappWeb.state],
  'whatsapp:place': [area, whatsappWeb.place],
  'whatsapp:isLinked': [nothing, whatsappWeb.isLinked],
  'whatsapp:unlink': [nothing, whatsappWeb.unlink],
  'assistant:ask': [chat, assistant.ask],
  'assistant:prepare': [nothing, assistant.prepare],
  'learning:remember': [learnt, learning.remember],
  'learning:reject': [learntWords, learning.reject],
  'learning:forgetName': [z.object({ kind: z.enum(['party', 'product']), words: z.string().trim().min(1).max(120) }), learning.forgetName],
  'learning:list': [nothing, learning.list],
  'learning:remove': [learntItem, learning.remove],
  'learning:forget': [nothing, learning.forget],
  'model:status': [nothing, model.status],
  'model:download': [nothing, model.download],
  'model:cancel': [nothing, model.cancel],
  'model:remove': [nothing, model.remove],
  'updates:status': [nothing, updates.status],
  'updates:install': [nothing, updates.install],
  'updates:openPage': [nothing, updates.openPage],
  'app:report': [nothing, report],
  'app:info': [nothing, () => ({ name: app.getName(), version: app.getVersion() })],
});

function registerIpc(services, isTrustedUrl) {
  for (const [channel, [schema, handler]] of Object.entries(routes(services))) {
    ipcMain.handle(channel, async (event, payload) => {
      if (event.senderFrame !== event.sender.mainFrame || !isTrustedUrl(event.senderFrame.url)) {
        return { ok: false, error: 'Request blocked' };
      }
      const parsed = schema.safeParse(payload);
      if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
      try {
        return { ok: true, data: await handler(parsed.data) };
      } catch (error) {
        console.error(`${channel} failed:`, error);
        return { ok: false, error: error.message };
      }
    });
  }
}

module.exports = { registerIpc };
