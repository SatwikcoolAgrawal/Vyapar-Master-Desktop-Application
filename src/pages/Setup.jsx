import { useState } from 'react';
import { LuCheck } from 'react-icons/lu';
import { Navigate, useNavigate } from 'react-router-dom';
import LogoIcon from '../assets/logo.svg';
import { ContactFields, PaymentFields } from '../components/BusinessFields';
import { ModelDownload, useModel } from '../components/BuiltinModel';
import RestoreBackup from '../components/RestoreBackup';
import StateOptions from '../components/StateOptions';
import Titlebar from '../components/Titlebar';
import { Button, Field, FormError, Loadable } from '../components/ui';
import { useAction } from '../components/useAction';
import { useApi } from '../lib/useApi';

const STEPS = [
  { label: 'Your business', title: 'Set up your business', description: 'These details go on your bills and WhatsApp messages. You can change them later in Business profile.' },
  { label: 'GST', title: 'Are you registered for GST?', description: 'This decides if your sales charge GST, and what your bills are called.' },
  { label: 'Getting paid', title: 'How do customers pay you?', description: 'Unpaid bills show these details. Leave them blank if you only take cash.' },
  { label: 'Ready', title: 'Your ledger is ready', description: 'Start with your products, or go straight to your first entry.' },
];

const GST_CHOICES = [
  { value: 'none', label: 'Not registered', hint: 'Your sales have no GST' },
  { value: 'regular', label: 'Regular', hint: 'You charge GST and give tax invoices' },
  { value: 'composition', label: 'Composition', hint: 'You are registered but do not charge GST' },
];

function GstFields({ settings }) {
  const [choice, setChoice] = useState(settings.businessGstin ? settings.gstScheme : 'none');
  return (
    <>
      <fieldset className="space-y-2">
        <legend className="sr-only">GST registration</legend>
        {GST_CHOICES.map(({ value, label, hint }) => (
          <label key={value} className="flex cursor-pointer items-start gap-3 rounded border border-rule-strong bg-field px-4 py-2.5 hover:border-ink has-[:checked]:border-ink has-[:checked]:bg-wash">
            <input
              type="radio"
              name="registration"
              value={value}
              autoFocus={choice === value}
              checked={choice === value}
              onChange={() => setChoice(value)}
              className="mt-0.5 h-4 w-4 accent-ink"
            />
            <span className="text-sm">
              <span className="block font-medium">{label}</span>
              <span className="block text-xs text-ink-soft">{hint}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {choice === 'none' ? (
        <Field label="State" name="businessState" as="select" defaultValue={settings.businessState}>
          <option value="">Choose…</option>
          <StateOptions />
        </Field>
      ) : (
        <Field label="GSTIN" name="businessGstin" required maxLength={15} className="[&_input]:uppercase" spellCheck={false} defaultValue={settings.businessGstin} hint="Your state is taken from it" />
      )}
    </>
  );
}

const gstInput = ({ registration, ...input }) =>
  registration === 'none' ? { ...input, businessGstin: '', gstScheme: 'regular' } : { ...input, gstScheme: registration };

function AssistantOffer() {
  const request = useModel();
  return (
    <section className="border-t border-rule pt-4">
      <h2 className="text-lg font-semibold">Assistant</h2>
      <p className="mb-3 mt-0.5 text-sm text-ink-soft">
        Ask about your ledger in plain words. It runs on this computer after one download, and you can also get it later in Settings.
      </p>
      <Loadable request={request}>
        {(model) => {
          if (model.state === 'ready') return <p className="text-sm">The assistant is ready.</p>;
          if (model.state === 'unsupported') return <FormError error={{ message: model.error }} />;
          return <ModelDownload model={model} onChange={request.reload} />;
        }}
      </Loadable>
    </section>
  );
}

function Steps({ current }) {
  return (
    <aside className="on-cover hidden w-64 shrink-0 bg-cover px-6 pt-6 md:block">
      <img src={LogoIcon} alt="" className="h-16 w-16" />
      <ol className="mt-8 space-y-4">
        {STEPS.map(({ label }, index) => (
          <li key={label} aria-current={index === current ? 'step' : undefined} className={`flex items-center gap-3 text-sm ${index === current ? 'font-semibold text-paper' : 'text-cover-text'}`}>
            <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border ${index === current ? 'border-thread bg-cover-deep' : 'border-cover-line'}`}>
              {index < current ? <LuCheck aria-label="Done" /> : index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>
    </aside>
  );
}

function Wizard({ loaded }) {
  const navigate = useNavigate();
  const [settings, setSettings] = useState(loaded);
  const [step, setStep] = useState(0);
  const { title, description } = STEPS[step];

  const next = useAction(async (input) => {
    setSettings(await window.UserAPI.settings.save({ ...(step === 1 ? gstInput(input) : input), setup: 'started' }));
    setStep(step + 1);
  });
  const finish = useAction(async (path) => {
    await window.UserAPI.settings.save({ setup: 'done' });
    navigate(path, { replace: true });
  });
  const busy = next.busy || finish.busy;

  const submit = (event) => {
    event.preventDefault();
    next.run(Object.fromEntries(new FormData(event.currentTarget)));
  };

  return (
    <div className="flex h-screen flex-col bg-cover">
      <Titlebar />
      <div className="flex min-h-0 flex-1">
        <Steps current={step} />
        <main key={step} className="mb-2 mr-2 min-w-0 flex-1 overflow-y-auto rounded bg-paper p-[var(--gutter)] max-md:ml-2">
          <div className="mx-auto max-w-xl">
            <p className="text-xs font-medium text-ink-faint">
              Step {step + 1} of {STEPS.length}
            </p>
            <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
            <p className="mb-6 mt-1 text-sm text-ink-soft">{description}</p>
            {step < 3 ? (
              <form onSubmit={submit} className="space-y-4">
                {step === 0 && <ContactFields settings={settings} nameRequired />}
                {step === 1 && <GstFields settings={settings} />}
                {step === 2 && <PaymentFields settings={settings} autoFocus />}
                <FormError error={next.error ?? finish.error} />
                <div className="flex flex-wrap items-center gap-2 border-t border-ink pt-4">
                  <Button type="submit" disabled={busy}>
                    Continue
                  </Button>
                  {step > 0 && (
                    <Button variant="secondary" disabled={busy} onClick={() => setStep(step - 1)}>
                      Back
                    </Button>
                  )}
                  <Button variant="ghost" className="ml-auto" disabled={busy} onClick={() => finish.run('/dashboard')}>
                    Set up later
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-6">
                <FormError error={finish.error} />
                <div className="flex flex-wrap gap-2">
                  <Button autoFocus disabled={busy} onClick={() => finish.run('/products')}>
                    Add products
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => finish.run('/form')}>
                    Make the first entry
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => finish.run('/dashboard')}>
                    Go to dashboard
                  </Button>
                </div>
                <AssistantOffer />
              </div>
            )}
            {step === 0 && (
              <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
                <p className="text-sm text-ink-soft">Used Vyapar Master on another computer?</p>
                <RestoreBackup disabled={busy} />
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

const needsSetup = ({ setup, businessName }) => setup === 'started' || (!setup && !businessName);

export default function Setup() {
  const { data: settings, error } = useApi(() => window.UserAPI.settings.get());
  if (error) return <Navigate to="/dashboard" replace />;
  if (!settings) return <div className="h-screen bg-cover" />;
  return needsSetup(settings) ? <Wizard loaded={settings} /> : <Navigate to="/dashboard" replace />;
}
