import { useEffect, useState } from 'react';
import { ModelDownload, formatSize, useModel } from '../components/BuiltinModel';
import Learnt from '../components/Learnt';
import { useToast } from '../components/Toast';
import { Button, Card, ConfirmModal, Field, FormError, Loadable, PageHeader } from '../components/ui';
import UnsavedGuard from '../components/UnsavedGuard';
import WhatsappChat from '../components/WhatsappChat';
import { useAction } from '../components/useAction';
import { TEXT_SIZES, applyTextSize } from '../lib/textSize';
import { useApi } from '../lib/useApi';

const sameServer = (a, b) => a.trim().replace(/\/+$/, '') === b;

async function testWhatsapp() {
  const { status, message } = await window.UserAPI.whatsapp.status();
  return { ok: status === 'WORKING', message };
}

async function testAssistant() {
  const { reply } = await window.UserAPI.assistant.ask({ messages: [{ role: 'user', content: 'Who owes me money?' }] });
  return { ok: true, message: `Connected. Asked who owes you money, it answered: ${reply.slice(0, 100)}` };
}

function ConnectionForm({ title, settings, urlField, nameField, keyField, test, onUnsaved, children }) {
  const toast = useToast();
  const [saved, setSaved] = useState(settings);
  const [values, setValues] = useState({ url: settings[urlField.key], name: settings[nameField.key], apiKey: '' });
  const [result, setResult] = useState(null);

  const hasKey = saved[keyField.savedFlag];
  const urlChanged = !sameServer(values.url, saved[urlField.key]);
  const dirty = urlChanged || values.name.trim() !== saved[nameField.key] || values.apiKey !== '';

  useEffect(() => onUnsaved(dirty), [dirty, onUnsaved]);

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
    <>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          save.run();
        }}
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-start gap-4">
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
          <p role="status" className={`border-l-2 px-3 py-2 text-sm ${result.ok ? 'border-in bg-in-wash text-in' : 'border-warn bg-warn-wash text-warn'}`}>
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
          {dirty && <span className="text-xs text-ink-faint">Save your changes before testing.</span>}
        </div>
      </form>
      <details className="mt-4 border-t border-rule pt-3 text-sm text-ink-soft">
        <summary className="cursor-pointer font-medium text-ink">How to set this up</summary>
        <div className="mt-2 space-y-2">{children}</div>
      </details>
    </>
  );
}

function Command({ children }) {
  return <code className="block select-all whitespace-pre-wrap break-words rounded bg-wash px-3 py-2 font-mono text-xs text-ink">{children}</code>;
}

function WhatsappLink() {
  const toast = useToast();
  const linked = useApi(() => window.UserAPI.whatsapp.isLinked());
  const [dialog, setDialog] = useState(null);
  const open = useAction(async () => {
    await window.UserAPI.whatsapp.link();
    setDialog('chat');
  });
  const unlink = useAction(async () => {
    await window.UserAPI.whatsapp.unlink();
    setDialog(null);
    linked.reload();
    toast.success('WhatsApp is removed from this computer');
  });
  const close = () => {
    setDialog(null);
    linked.reload();
  };

  return (
    <>
      <p className="text-sm text-ink-soft">
        {linked.data ? 'Your WhatsApp is linked. Open a bill and click Send on WhatsApp.' : 'Link your WhatsApp once by scanning a code with your phone. Then send bills and reminders from this app.'}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {linked.data ? (
          <Button key="unlink" variant="secondary" onClick={() => setDialog('unlink')}>
            Unlink WhatsApp
          </Button>
        ) : (
          <Button key="link" disabled={open.busy} onClick={open.run}>
            Link WhatsApp
          </Button>
        )}
      </div>
      <FormError error={open.error ?? unlink.error} />
      {dialog === 'chat' && <WhatsappChat onOpen={open.run} onClose={close} />}
      {dialog === 'unlink' && (
        <ConfirmModal
          title="Unlink WhatsApp?"
          message="Your chats are removed from this computer and stay on your phone. Also remove this computer on your phone, under Linked devices."
          confirmLabel="Unlink"
          busy={unlink.busy}
          onConfirm={unlink.run}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}

function WhatsappForm({ settings, onUnsaved }) {
  return (
    <ConnectionForm
      title="WhatsApp"
      onUnsaved={onUnsaved}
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
        <li>On a Mac with Apple silicon, end the command with devlikeapro/waha:arm instead. The default image is for Intel only.</li>
        <li>Use WAHA 2026.6.1 or later, because older free versions cannot send files.</li>
        <li>Open http://localhost:3000/dashboard in a browser, sign in with the dashboard username and password that WAHA prints when it starts, start the session and scan the QR code from WhatsApp on your phone.</li>
        <li>Enter the address and the key here, save, then test the connection.</li>
      </ol>
      <p className="text-warn">
        WAHA automates WhatsApp Web and is not an official WhatsApp service. WhatsApp may restrict a number that sends bulk messages, so send only to customers who know you.
      </p>
    </ConnectionForm>
  );
}

function ServerForm({ settings, onUnsaved }) {
  return (
    <ConnectionForm
      title="AI server"
      onUnsaved={onUnsaved}
      settings={settings}
      urlField={{ key: 'aiUrl', label: 'AI server address', placeholder: 'http://localhost:11434/v1', hint: 'Any OpenAI-compatible address. It usually ends in /v1' }}
      nameField={{ key: 'aiModel', label: 'Model', placeholder: 'qwen3.5:4b', hint: 'The server must support replies in a fixed form (JSON schema)' }}
      keyField={{ key: 'aiApiKey', savedFlag: 'hasAiApiKey', hint: 'Not needed for Ollama on this computer' }}
      test={testAssistant}
    >
      <p>With Ollama, the model runs on this computer. Install Ollama, then download a model:</p>
      <Command>ollama pull qwen3.5:4b</Command>
      <p>Enter http://localhost:11434/v1 as the address and qwen3.5:4b as the model. The first answer can take a minute while the model loads.</p>
      <p>If you enter another company&apos;s server, your questions, with the names you type, are sent to it. Your ledger is not.</p>
    </ConnectionForm>
  );
}

function ReadyModel({ model, onChange }) {
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const remove = useAction(async () => {
    await window.UserAPI.model.remove();
    setConfirming(false);
    toast.success('The built-in model was removed');
    onChange();
  }, toast.error);

  return (
    <>
      <p className="mb-3 text-sm">
        {model.name}, {formatSize(model.totalBytes)}, is ready.
      </p>
      <Button variant="secondary" onClick={() => setConfirming(true)}>
        Remove model
      </Button>
      {confirming && (
        <ConfirmModal
          title="Remove the built-in model?"
          message={`This frees ${formatSize(model.totalBytes)}. Your ledger is not affected. To use the assistant again, you download the model again.`}
          confirmLabel={remove.busy ? 'Removing…' : 'Remove'}
          busy={remove.busy}
          onConfirm={remove.run}
          onClose={() => setConfirming(false)}
        />
      )}
    </>
  );
}

function BuiltinSettings() {
  const request = useModel();
  return (
    <>
      <p className="mb-3 text-sm text-ink-soft">Your questions and ledger data stay on this computer. After one download it works without internet.</p>
      <Loadable request={request}>
        {(model) => {
          if (model.state === 'ready') return <ReadyModel model={model} onChange={request.reload} />;
          if (model.state === 'unsupported') return <FormError error={{ message: `${model.error} Choose another server instead.` }} />;
          return <ModelDownload model={model} onChange={request.reload} />;
        }}
      </Loadable>
      <p className="mt-3 text-xs text-ink-faint">
        The model is Qwen3.5 4B by Alibaba. Its Apache 2.0 licence allows business use free of charge.
      </p>
    </>
  );
}

const PROVIDERS = [
  { value: 'builtin', label: 'Built in' },
  { value: 'server', label: 'Another server' },
];

function AssistantCard({ settings, onUnsaved }) {
  const toast = useToast();
  const [provider, setProvider] = useState(settings.aiProvider);
  const choose = useAction(async (aiProvider) => {
    const next = await window.UserAPI.settings.save({ aiProvider });
    setProvider(next.aiProvider);
  }, toast.error);

  return (
    <Card title="AI assistant">
      <fieldset className="mb-4 flex flex-wrap gap-x-6 gap-y-2" disabled={choose.busy}>
        <legend className="mb-1 text-xs font-medium text-ink-soft">Where the assistant runs</legend>
        {PROVIDERS.map(({ value, label }) => (
          <label key={value} className="flex min-h-10 items-center gap-2 text-sm">
            <input type="radio" name="aiProvider" className="h-4 w-4 accent-ink" checked={provider === value} onChange={() => choose.run(value)} />
            {label}
          </label>
        ))}
      </fieldset>
      {provider === 'builtin' && <BuiltinSettings />}
      {/* Kept in the page, so switching back and forth does not lose what was typed. */}
      <div hidden={provider !== 'server'}>
        <ServerForm settings={settings} onUnsaved={onUnsaved} />
      </div>
    </Card>
  );
}

function TextSize({ settings }) {
  const toast = useToast();
  const [textSize, setTextSize] = useState(settings.textSize);
  const change = useAction(async (value) => {
    const next = await window.UserAPI.settings.save({ textSize: value });
    setTextSize(next.textSize);
    applyTextSize(next.textSize);
  }, toast.error);

  return (
    <Card title="Text size">
      <fieldset disabled={change.busy} className="flex flex-wrap gap-x-6 gap-y-1">
        <legend className="sr-only">Text size</legend>
        {Object.entries(TEXT_SIZES).map(([value, label]) => (
          <label key={value} className="flex min-h-10 items-center gap-2 text-sm">
            <input type="radio" name="textSize" className="h-4 w-4 accent-ink" checked={textSize === value} onChange={() => change.run(value)} />
            {label}
          </label>
        ))}
      </fieldset>
    </Card>
  );
}

function UpdateSettings({ settings }) {
  const toast = useToast();
  const { data: update } = useApi(() => window.UserAPI.updates.status());
  const [updateCheck, setUpdateCheck] = useState(settings.updateCheck);
  const change = useAction(async (value) => {
    const next = await window.UserAPI.settings.save({ updateCheck: value });
    setUpdateCheck(next.updateCheck);
  }, toast.error);

  if (update?.state === 'store') {
    return (
      <Card title="Updates">
        <p className="text-sm text-ink-soft">The Microsoft Store keeps this app up to date.</p>
      </Card>
    );
  }
  return (
    <Card title="Updates">
      <label className="flex min-h-10 items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="h-4 w-4 accent-ink"
          disabled={change.busy}
          checked={updateCheck !== 'off'}
          onChange={(event) => change.run(event.target.checked ? 'on' : 'off')}
        />
        Check for new versions
      </label>
      <p className="mt-1 text-sm text-ink-soft">
        The app asks GitHub when it starts and once a day. It sends nothing about you or your ledger, and it never restarts by itself.
      </p>
    </Card>
  );
}

export default function Settings() {
  const request = useApi(() => window.UserAPI.settings.get());
  const [whatsappUnsaved, setWhatsappUnsaved] = useState(false);
  const [serverUnsaved, setServerUnsaved] = useState(false);

  return (
    <>
      <UnsavedGuard when={whatsappUnsaved || serverUnsaved} />
      <PageHeader title="Settings" description="Text size, assistant, WhatsApp and updates" />
      <Loadable request={request}>
        {(settings) => (
          <div className="halves">
            <div className="space-y-4">
              <TextSize settings={settings} />
              <UpdateSettings settings={settings} />
              <Learnt settings={settings} />
            </div>
            <div className="space-y-4">
              <AssistantCard settings={settings} onUnsaved={setServerUnsaved} />
              <Card title="WhatsApp">
                <WhatsappLink />
                <details open={Boolean(settings.whatsappUrl)} className="mt-4 border-t border-rule pt-3">
                  <summary className="cursor-pointer text-sm font-medium text-ink">Advanced: use a WhatsApp gateway</summary>
                  <p className="mb-4 mt-2 text-sm text-ink-soft">Most shops do not need this. It needs a computer person to run a WhatsApp gateway.</p>
                  <WhatsappForm settings={settings} onUnsaved={setWhatsappUnsaved} />
                </details>
              </Card>
            </div>
          </div>
        )}
      </Loadable>
    </>
  );
}
