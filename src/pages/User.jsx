import { useState } from 'react';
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
    toast.success('Business profile saved');
  }, toast.error);

  const submit = (event) => {
    event.preventDefault();
    run(Object.fromEntries(new FormData(event.currentTarget)));
  };

  return (
    <form onSubmit={submit} onChange={() => setUnsaved(true)} className="space-y-4">
      <UnsavedGuard when={unsaved} />
      <Field label="Business name" name="businessName" maxLength={120} defaultValue={settings.businessName} />
      <div className="grid grid-cols-[1fr_8rem] gap-4">
        <Field label="Phone" name="businessPhone" type="tel" maxLength={20} defaultValue={settings.businessPhone} />
        <Field
          label="Country code"
          name="countryCode"
          inputMode="numeric"
          required
          pattern="[0-9]{1,3}"
          title="1 to 3 digits, for example 91"
          defaultValue={settings.countryCode}
        />
      </div>
      <p className="text-xs text-ink-faint">The country code is added to party phone numbers saved without one, when you send WhatsApp messages.</p>
      <Field label="Address" name="businessAddress" as="textarea" rows={3} maxLength={300} defaultValue={settings.businessAddress} />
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
      <div className="flex justify-end">
        <Button type="submit" disabled={busy}>
          Save profile
        </Button>
      </div>
    </form>
  );
}

export default function User() {
  const request = useApi(() => window.UserAPI.settings.get());
  return (
    <div className="max-w-2xl">
      <PageHeader title="Business profile" description="Your business name and contact details" />
      <Card>
        <Loadable request={request}>{(settings) => <ProfileForm settings={settings} />}</Loadable>
      </Card>
    </div>
  );
}
