import { useEffect, useState } from 'react';
import { DEFAULT_DESIGN } from '../../../models/design.mjs';
import { useToast } from '../../components/Toast';
import { Button, Card, ConfirmModal, Field, FormError, Loadable, PageHeader } from '../../components/ui';
import UnsavedGuard from '../../components/UnsavedGuard';
import { useAction } from '../../components/useAction';
import { remoteServer } from '../../lib/aiServer';
import { useApi } from '../../lib/useApi';
import { LogoControls, LookControls, SectionControls, TableControls, TextControls } from './Controls';

const EXAMPLES = ['Dark green, logo in the middle', 'Full table borders and a line number', 'Add terms: goods once sold are not taken back', 'A short thank you with the customer’s name'];
const PAPER_PX = { A4: [794, 1123], A5: [559, 794] };

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function Describe({ design, server, onApply, onBusy }) {
  const [request, setRequest] = useState('');
  const [result, setResult] = useState(null);
  const ask = useAction(async () => {
    setResult(null);
    onBusy(true);
    try {
      const { design: next, done } = await window.UserAPI.design.suggest({ design, request });
      onApply(next);
      setResult({ before: design, next, done });
      setRequest('');
    } finally {
      onBusy(false);
    }
  });

  return (
    <Card title="Describe what you want">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          ask.run();
        }}
      >
        <Field
          label="Change"
          as="textarea"
          rows={2}
          required
          maxLength={600}
          value={request}
          onChange={(event) => setRequest(event.target.value)}
          hint="The assistant changes the design and can write texts for you. It never sees your ledger, and it cannot change amounts."
        />
        {server && (
          <p className="border-l-2 border-warn bg-warn-wash px-3 py-2 text-sm text-warn">
            Your request, and the texts and footer you wrote for the bill, are sent to {server}. Do not use this if they hold bank details.
          </p>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {EXAMPLES.map((example) => (
            <button key={example} type="button" className="text-left text-xs text-ink-soft underline underline-offset-2 hover:text-ink" onClick={() => setRequest(example)}>
              {example}
            </button>
          ))}
        </div>
        <Button type="submit" disabled={ask.busy || !request.trim()}>
          {ask.busy ? 'Working…' : 'Change the design'}
        </Button>
      </form>
      <div className="mt-3 space-y-2" aria-live="polite">
        <FormError error={ask.error} />
        {result && (
          <div className="border-l-2 border-in bg-in-wash px-3 py-2 text-sm">
            <ul>
              {result.done.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
            {same(design, result.next) && (
              <Button
                variant="ghost"
                className="mt-1 !px-0"
                onClick={() => {
                  onApply(result.before);
                  setResult(null);
                }}
              >
                Undo these changes
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

function Preview({ look }) {
  const [state, setState] = useState({ html: '', error: null });
  useEffect(() => {
    let current = true;
    // Waits for a pause in typing.
    const timer = setTimeout(async () => {
      try {
        const html = await window.UserAPI.design.preview(look);
        if (current) setState({ html, error: null });
      } catch (error) {
        if (current) setState((last) => ({ ...last, error }));
      }
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [look]);

  const [width, height] = PAPER_PX[look.design.paper];
  return (
    <div className="space-y-2">
      <FormError error={state.error} />
      <div className="relative w-full overflow-hidden rounded border border-rule-strong bg-field [container-type:inline-size]" style={{ aspectRatio: `${width} / ${height}` }}>
        <iframe
          title="Preview of a sample bill"
          sandbox=""
          srcDoc={state.html}
          className="absolute left-0 top-0 origin-top-left border-0"
          style={{ width, height, transform: `scale(calc(100cqw / ${width}px))` }}
        />
      </div>
      <p className="text-xs text-ink-faint">A sample bill with made-up items. Your real bills keep their own details. To fit more on a page, choose compact spacing or small text, or hide a section.</p>
    </div>
  );
}

function Designer({ saved: loaded, server }) {
  const toast = useToast();
  const [saved, setSaved] = useState(loaded);
  const [look, setLook] = useState(loaded);
  const [resetting, setResetting] = useState(false);
  const [asking, setAsking] = useState(false);
  const unsaved = !same(look, saved);
  const setDesign = (design) => setLook((current) => ({ ...current, design }));
  const change = (values) => setLook((current) => ({ ...current, design: { ...current.design, ...values } }));

  const save = useAction(async () => {
    const next = await window.UserAPI.design.save(look);
    setSaved(next);
    setLook(next);
    toast.success('Bill design saved. New PDFs use it from now on.');
  });
  const sample = useAction(async () => {
    const { saved: written, path } = await window.UserAPI.design.saveSample(look);
    if (written) toast.success(`Sample saved to ${path}`);
  });
  const busy = save.busy || sample.busy || asking;

  return (
    <>
      <UnsavedGuard when={unsaved} />
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <Describe design={look.design} server={server} onApply={setDesign} onBusy={setAsking} />
          {/* The answer replaces the design, so nothing can be typed that it would undo. */}
          <fieldset disabled={asking} className="min-w-0 space-y-2 disabled:opacity-60">
            <LookControls design={look.design} onChange={change} />
            <LogoControls design={look.design} logo={look.logo} onChange={change} onLogo={(logo) => setLook((current) => ({ ...current, logo }))} />
            <SectionControls design={look.design} onChange={change} />
            <TableControls design={look.design} onChange={change} />
            <TextControls design={look.design} onChange={change} />
          </fieldset>
        </div>
        <div className="space-y-3 max-lg:order-first lg:sticky lg:top-0">
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={busy || !unsaved} onClick={save.run}>
              {save.busy ? 'Saving…' : 'Save design'}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={sample.run}>
              {sample.busy ? 'Making the PDF…' : 'Save a sample PDF'}
            </Button>
            <Button variant="ghost" disabled={busy || same(look.design, DEFAULT_DESIGN)} onClick={() => setResetting(true)}>
              Reset
            </Button>
          </div>
          <FormError error={save.error ?? sample.error} />
          <Preview look={look} />
        </div>
      </div>
      {resetting && (
        <ConfirmModal
          title="Go back to the standard design?"
          message="Your colours, order, columns and texts are replaced. The logo stays. Nothing is saved until you click Save design."
          confirmLabel="Reset"
          onConfirm={() => {
            setDesign(DEFAULT_DESIGN);
            setResetting(false);
          }}
          onClose={() => setResetting(false)}
        />
      )}
    </>
  );
}

export default function BillDesign() {
  const request = useApi(async () => {
    const [saved, settings] = await Promise.all([window.UserAPI.design.get(), window.UserAPI.settings.get()]);
    return { saved, server: remoteServer(settings) };
  });
  return (
    <>
      <PageHeader title="Bill design" description="How your bills look as a PDF, on paper and on WhatsApp" />
      <Loadable request={request}>{({ saved, server }) => <Designer saved={saved} server={server} />}</Loadable>
    </>
  );
}
