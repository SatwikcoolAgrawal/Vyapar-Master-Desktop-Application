import { useState } from 'react';
import { useToast } from '../components/Toast';
import { useAction } from '../components/useAction';
import { Button, Card, ConfirmModal, Field, FormError, Loadable, PageHeader } from '../components/ui';
import { useApi } from '../lib/useApi';

const sameServer = (a, b) => a.trim().replace(/\/+$/, '') === b;

async function testWhatsapp() {
  const { status, message } = await window.UserAPI.whatsapp.status();
  return { ok: status === 'WORKING', message };
}

async function testAssistant() {
  const { reply } = await window.UserAPI.assistant.ask({ messages: [{ role: 'user', content: 'Reply with only the word OK.' }] });
  return { ok: true, message: `Connected. The model replied: ${reply.slice(0, 100)}` };
}

function ConnectionCard({ title, settings, urlField, nameField, keyField, test, children }) {
  const toast = useToast();
  const [saved, setSaved] = useState(settings);
  const [values, setValues] = useState({ url: settings[urlField.key], name: settings[nameField.key], apiKey: '' });
  const [result, setResult] = useState(null);

  const hasKey = saved[keyField.savedFlag];
  const urlChanged = !sameServer(values.url, saved[urlField.key]);
  const dirty = urlChanged || values.name.trim() !== saved[nameField.key] || values.apiKey !== '';
  const change = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));

  const store = async (input, message) => {
    const next = await window.UserAPI.settings.save(input);
    setSaved(next);
    setResult(null);
    toast.success(message);
    return next;
  };

  const save = useAction(async () => {
    const apiKey = values.apiKey.trim();
    const input = { [urlField.key]: values.url, [nameField.key]: values.name, ...(apiKey && { [keyField.key]: apiKey }) };
    const next = await store(input, `${title} settings saved`);
    setValues({ url: next[urlField.key], name: next[nameField.key], apiKey: '' });
  });
  const removeKey = useAction(() => store({ [keyField.key]: '' }, 'API key removed'));
  const check = useAction(async () => {
    setResult(null);
    setResult(await test());
  });
  const busy = save.busy || removeKey.busy || check.busy;

  const keyHint = () => {
    if (hasKey && urlChanged) return 'Changing the address removes the saved key, so a key is never sent to a different server. Enter it again if the new server needs one.';
    if (hasKey) return 'A key is saved. Leave this empty to keep it, or type a new key to replace it.';
    return keyField.hint;
  };

  return (
    <Card title={title}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.run();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={urlField.label} hint={urlField.hint} placeholder={urlField.placeholder} value={values.url} onChange={change('url')} maxLength={300} spellCheck={false} />
          <Field label={nameField.label} hint={nameField.hint} placeholder={nameField.placeholder} value={values.name} onChange={change('name')} maxLength={120} spellCheck={false} />
        </div>
        <Field
          label={hasKey ? 'API key (saved)' : 'API key'}
          type="password"
          autoComplete="off"
          maxLength={500}
          placeholder={hasKey ? 'Saved' : ''}
          value={values.apiKey}
          onChange={change('apiKey')}
          hint={keyHint()}
        />
        <FormError error={save.error ?? removeKey.error ?? check.error} />
        {result && (
          <p role="status" className={`rounded-lg px-3 py-2 text-sm ${result.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>
            {result.message}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={busy || !dirty}>
            {save.busy ? 'Saving…' : 'Save'}
          </Button>
          <Button variant="secondary" disabled={busy || dirty || !saved[urlField.key]} onClick={check.run}>
            {check.busy ? 'Testing…' : 'Test connection'}
          </Button>
          {hasKey && (
            <Button variant="ghost" disabled={busy} onClick={removeKey.run}>
              Remove saved key
            </Button>
          )}
          {dirty && <span className="text-xs text-slate-500">Save your changes before testing.</span>}
        </div>
      </form>
      <details className="mt-4 border-t border-slate-200 pt-3 text-sm text-slate-600">
        <summary className="cursor-pointer font-medium text-slate-700">How to set this up</summary>
        <div className="mt-2 space-y-2">{children}</div>
      </details>
    </Card>
  );
}

function Command({ children }) {
  return <code className="block select-all whitespace-pre-wrap break-words rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-800">{children}</code>;
}

function WhatsappSettings({ settings }) {
  return (
    <ConnectionCard
      title="WhatsApp"
      settings={settings}
      urlField={{ key: 'whatsappUrl', label: 'WAHA address', placeholder: 'http://localhost:3000' }}
      nameField={{ key: 'whatsappSession', label: 'Session', placeholder: 'default', hint: 'Keep "default" unless you created another session' }}
      keyField={{ key: 'whatsappApiKey', savedFlag: 'hasWhatsappApiKey', hint: 'The WAHA_API_KEY you started WAHA with' }}
      test={testWhatsapp}
    >
      <p>Bills and reminders are sent through WAHA, an open-source WhatsApp gateway that you run yourself. It needs Docker.</p>
      <Command>{'docker run -it --rm -p 127.0.0.1:3000:3000 -v waha-sessions:/app/.sessions -e WAHA_API_KEY=<your key> --name waha devlikeapro/waha'}</Command>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Run the command above with a long key of your own. WhatsApp stays linked when you run it again.</li>
        <li>Open http://localhost:3000/dashboard in a browser, sign in with the dashboard username and password that WAHA prints when it starts, start the session and scan the QR code from WhatsApp on your phone.</li>
        <li>Enter the address and the key here, save, then test the connection.</li>
      </ol>
      <p className="text-amber-900">
        WAHA automates WhatsApp Web and is not an official WhatsApp service. WhatsApp may restrict a number that sends bulk messages, so send only to customers who know you.
      </p>
    </ConnectionCard>
  );
}

function AssistantSettings({ settings }) {
  return (
    <ConnectionCard
      title="AI assistant"
      settings={settings}
      urlField={{ key: 'aiUrl', label: 'AI server address', placeholder: 'http://localhost:11434/v1', hint: 'Any OpenAI-compatible address. It usually ends in /v1' }}
      nameField={{ key: 'aiModel', label: 'Model', placeholder: 'qwen3:4b', hint: 'The model must be able to use tools' }}
      keyField={{ key: 'aiApiKey', savedFlag: 'hasAiApiKey', hint: 'Not needed for Ollama on this computer' }}
      test={testAssistant}
    >
      <p>With Ollama, the model runs on this computer and your ledger data stays here. Install Ollama, then download a model:</p>
      <Command>ollama pull qwen3:4b</Command>
      <p>Enter http://localhost:11434/v1 as the address and qwen3:4b as the model. The first answer can take a minute while the model loads.</p>
      <p>In the Ollama app&apos;s settings, raise the context length to 16k or more. The usual 4k can cut off long lists, which gives wrong answers.</p>
      <p>If you enter another company&apos;s server, your questions and the ledger entries needed to answer them are sent to it.</p>
    </ConnectionCard>
  );
}

function DataSettings() {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const backup = useAction(async () => {
    const { saved, path } = await window.UserAPI.files.backup();
    if (saved) toast.success(`Backup saved to ${path}`);
  }, toast.error);
  const restore = useAction(async () => {
    await window.UserAPI.files.restore();
    setConfirming(false);
  }, (error) => {
    setConfirming(false);
    toast.error(error);
  });

  return (
    <Card title="Data">
      <p className="text-sm text-slate-600">
        A backup is one file with your whole ledger, including customer names and phone numbers, so keep it somewhere safe. Saved API keys only work on this computer.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button disabled={backup.busy || restore.busy} onClick={backup.run}>
          {backup.busy ? 'Backing up…' : 'Back up ledger'}
        </Button>
        <Button variant="secondary" disabled={backup.busy || restore.busy} onClick={() => setConfirming(true)}>
          Restore from backup
        </Button>
      </div>
      {confirming && (
        <ConfirmModal
          title="Restore from a backup?"
          message="The backup you choose replaces the current ledger, and the app restarts. Entries added after that backup was made will no longer be in the ledger."
          confirmLabel={restore.busy ? 'Restoring…' : 'Choose backup'}
          busy={restore.busy}
          onConfirm={restore.run}
          onClose={() => setConfirming(false)}
        />
      )}
    </Card>
  );
}

export default function Settings() {
  const request = useApi(() => window.UserAPI.settings.get());

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Settings" description="Connections and backups" />
      <Loadable request={request}>
        {(settings) => (
          <div className="space-y-4">
            <WhatsappSettings settings={settings} />
            <AssistantSettings settings={settings} />
            <DataSettings />
          </div>
        )}
      </Loadable>
    </div>
  );
}
