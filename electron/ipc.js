const { app, ipcMain } = require('electron');
const { z, id, learnt, learntItem, learntWords, party, product, entry, newEntry, payment, settlement, entryFilter, range } = require('../models/validation');
const { settingsInput } = require('./config');
const { look, suggestion } = require('./design');

const nothing = z.undefined();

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

const routes = ({ ledger, config, files, bills, design, whatsapp, assistant, learning, model, updates }) => ({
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
  'files:exportCsv': [entryFilter, files.exportCsv],
  'files:backup': [nothing, files.backup],
  'files:restore': [nothing, files.restore],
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
