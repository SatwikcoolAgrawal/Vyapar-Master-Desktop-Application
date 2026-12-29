import { useState } from 'react';
import { ContactFields, PaymentFields } from '../components/BusinessFields';
import { useToast } from '../components/Toast';
import { Button, Card, Field, Loadable, PageHeader } from '../components/ui';
import StateOptions from '../components/StateOptions';
import UnsavedGuard from '../components/UnsavedGuard';
import { useAction } from '../components/useAction';
import { useApi } from '../lib/useApi';

function ProfileForm({ settings }) {
  const toast = useToast();
  const [unsaved, setUnsaved] = useState(false);
  const { run, busy } = useAction(async (profile) => {
    await window.UserAPI.settings.save(profile);
    setUnsaved(false);
    window.dispatchEvent(new Event('business-profile-saved'));
    toast.success('Business details saved');
  }, toast.error);

  const submit = (event) => {
    event.preventDefault();
    run(Object.fromEntries(new FormData(event.currentTarget)));
  };

  return (
    <form onSubmit={submit} onChange={() => setUnsaved(true)} className="space-y-4">
      <UnsavedGuard when={unsaved} />
      <div className="halves">
        <Card title="Your business" className="space-y-4">
          <ContactFields settings={settings} />
        </Card>
        <div>
          <Card title="GST" className="space-y-4">
            <Field
              label="GSTIN"
              name="businessGstin"
              maxLength={15}
              className="[&_input]:uppercase"
              defaultValue={settings.businessGstin}
              hint="With a GSTIN, sales can charge GST and print as tax invoices. Leave it blank if you are not registered."
            />
            <div className="grid grid-cols-2 gap-4">
              <Field key={settings.businessState} label="State" name="businessState" as="select" defaultValue={settings.businessState} hint="Taken from the GSTIN when there is one">
                <option value="">Choose…</option>
                <StateOptions />
              </Field>
              <Field label="GST scheme" name="gstScheme" as="select" defaultValue={settings.gstScheme} hint="A composition dealer cannot charge GST">
                <option value="regular">Regular</option>
                <option value="composition">Composition</option>
              </Field>
            </div>
          </Card>
          <Card title="Getting paid" className="space-y-4">
            <PaymentFields settings={settings} />
          </Card>
        </div>
      </div>
      <div className="flex justify-end border-t border-ink pt-4">
        <Button type="submit" disabled={busy}>
          Save details
        </Button>
      </div>
    </form>
  );
}

export default function User() {
  const request = useApi(() => window.UserAPI.settings.get());
  return (
    <>
      <PageHeader title="Business details" description="What your bills and messages say about you" />
      <Loadable request={request}>{(settings) => <ProfileForm settings={settings} />}</Loadable>
    </>
  );
}
