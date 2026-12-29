import { Field } from './ui';

export function ContactFields({ settings, nameRequired = false }) {
  return (
    <>
      <Field label="Business name" name="businessName" required={nameRequired} pattern={nameRequired ? '.*\\S.*' : undefined} autoFocus={nameRequired} maxLength={120} defaultValue={settings.businessName} />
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
      <Field label="Address" name="businessAddress" as="textarea" rows={3} maxLength={300} defaultValue={settings.businessAddress} hint="Printed on your bills. A tax invoice needs it." />
    </>
  );
}

export function PaymentFields({ settings, autoFocus = false }) {
  return (
    <>
      <Field
        label="UPI ID"
        name="upiId"
        autoFocus={autoFocus}
        maxLength={50}
        spellCheck={false}
        placeholder="name@bank"
        defaultValue={settings.upiId}
        hint="Shown on unpaid bills, and in WhatsApp bills and reminders"
      />
      <Field label="Bank" name="bankName" maxLength={80} defaultValue={settings.bankName} />
      <div className="grid grid-cols-2 gap-4">
        <Field
          label="Account number"
          name="bankAccount"
          inputMode="numeric"
          pattern="[0-9]{9,18}"
          title="9 to 18 digits"
          defaultValue={settings.bankAccount}
          hint="Printed on unpaid bills"
        />
        <Field label="IFSC code" name="bankIfsc" maxLength={11} className="[&_input]:uppercase" spellCheck={false} defaultValue={settings.bankIfsc} />
      </div>
    </>
  );
}
