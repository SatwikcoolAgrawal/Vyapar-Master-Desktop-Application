import { LuArrowDown, LuArrowUp } from 'react-icons/lu';
import { COLUMNS, MAX_FOOTER, MAX_TEXT, OPTIONS, PLACEHOLDERS, SECTIONS, TEMPLATES, TEXT_IDS, change, move } from '../../../models/design.mjs';
import { Button, Card, Field, FormError } from '../../components/ui';
import { useAction } from '../../components/useAction';
import { toLogo } from '../../lib/logo';

const COLOURS = { Maroon: '#7E1621', Teal: '#0F4C5C', Green: '#14532D', Navy: '#1F2A44', Purple: '#4C1D6B', Brown: '#6B3A12', Black: '#15181E' };

function Choice({ name, design, onChange }) {
  const { label, values } = OPTIONS[name];
  return (
    <Field label={label} as="select" value={design[name]} onChange={(event) => onChange({ [name]: event.target.value })}>
      {Object.entries(values).map(([value, text]) => (
        <option key={value} value={value}>
          {text}
        </option>
      ))}
    </Field>
  );
}

export function LookControls({ design, onChange }) {
  return (
    <Card title="Look">
      <p className="mb-2 text-sm text-ink-soft">Start from a template, then change anything. Your texts and columns stay.</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {Object.entries(TEMPLATES).map(([key, { label, look }]) => (
          <Button key={key} variant="secondary" onClick={() => onChange(look)}>
            <span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ background: look.accent }} />
            {label}
          </Button>
        ))}
      </div>
      <fieldset className="mb-4">
        <legend className="mb-1 text-xs font-medium text-ink-soft">Colour</legend>
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(COLOURS).map(([name, value]) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              title={name}
              aria-pressed={design.accent.toUpperCase() === value}
              onClick={() => onChange({ accent: value })}
              className="h-9 w-9 rounded-full border-2 border-paper ring-1 ring-rule-strong aria-pressed:ring-2 aria-pressed:ring-ink"
              style={{ background: value }}
            />
          ))}
          <label className="flex items-center gap-2 text-sm">
            <input type="color" value={design.accent} onChange={(event) => onChange({ accent: event.target.value })} className="h-9 w-12 cursor-pointer rounded border border-rule-strong bg-field p-0.5" />
            Your own colour
          </label>
        </div>
      </fieldset>
      <div className="grid grid-cols-2 gap-4">
        {['header', 'font', 'size', 'spacing', 'paper'].map((name) => (
          <Choice key={name} name={name} design={design} onChange={onChange} />
        ))}
      </div>
    </Card>
  );
}

export function LogoControls({ design, logo, onChange, onLogo }) {
  const choose = useAction(async () => {
    const { picture } = await window.UserAPI.design.chooseLogo();
    if (picture) onLogo(await toLogo(picture));
  });
  return (
    <Card title="Logo">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {logo && <img src={logo} alt="Your logo" className="h-14 max-w-32 rounded border border-rule bg-field object-contain p-1" />}
        <Button variant="secondary" disabled={choose.busy} onClick={choose.run}>
          {logo ? 'Change logo' : 'Choose logo'}
        </Button>
        {logo && (
          <Button variant="ghost" onClick={() => onLogo('')}>
            Remove logo
          </Button>
        )}
      </div>
      <FormError error={choose.error} />
      {logo ? (
        <div className="grid grid-cols-2 gap-4">
          <Choice name="logoPlace" design={design} onChange={onChange} />
          <Choice name="logoSize" design={design} onChange={onChange} />
        </div>
      ) : (
        <p className="text-xs text-ink-faint">A PNG or JPG picture. A PNG with a clear background looks best on a coloured top.</p>
      )}
    </Card>
  );
}

function OrderedList({ label, list, rules, onChange, children }) {
  return (
    <ul aria-label={label} className="divide-y divide-rule border-y border-rule">
      {list.map((item, index) => {
        const { label: name, always, taxInvoice } = rules[item.id];
        return (
          <li key={item.id} className="flex items-center gap-2 py-1.5">
            <label className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 shrink-0 accent-ink"
                checked={always || item.show}
                disabled={always}
                onChange={(event) => onChange(change(list, item.id, { show: event.target.checked }))}
              />
              <span className="min-w-0">
                {name}
                {always && <span className="block text-xs text-ink-faint">Always shown</span>}
                {taxInvoice && !item.show && <span className="block text-xs text-ink-faint">Still shown on tax invoices</span>}
              </span>
            </label>
            {children?.(item)}
            <Button variant="ghost" className="!px-2 aria-disabled:opacity-50" aria-label={`Move ${name} up`} aria-disabled={index === 0} onClick={() => onChange(move(list, item.id, -1))}>
              <LuArrowUp aria-hidden="true" />
            </Button>
            <Button variant="ghost" className="!px-2 aria-disabled:opacity-50" aria-label={`Move ${name} down`} aria-disabled={index === list.length - 1} onClick={() => onChange(move(list, item.id, 1))}>
              <LuArrowDown aria-hidden="true" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

export function SectionControls({ design, onChange }) {
  return (
    <Card title="Sections">
      <p className="mb-3 text-sm text-ink-soft">Choose what the bill shows, and in which order.</p>
      <OrderedList label="Sections" list={design.sections} rules={SECTIONS} onChange={(sections) => onChange({ sections })} />
    </Card>
  );
}

export function TableControls({ design, onChange }) {
  return (
    <Card title="Items table">
      <div className="mb-4 grid grid-cols-2 gap-4">
        <Choice name="tableStyle" design={design} onChange={onChange} />
        <Choice name="tableHead" design={design} onChange={onChange} />
      </div>
      <OrderedList label="Columns" list={design.columns} rules={COLUMNS} onChange={(columns) => onChange({ columns })}>
        {({ id, label }) => (
          <input
            aria-label={`Heading of ${COLUMNS[id].label}`}
            maxLength={24}
            value={label}
            onChange={(event) => onChange({ columns: change(design.columns, id, { label: event.target.value }) })}
            className="control min-h-9 w-32 rounded border border-rule-strong bg-field px-2 text-sm"
          />
        )}
      </OrderedList>
    </Card>
  );
}

export function TextControls({ design, onChange }) {
  const setText = (id, values) => onChange({ texts: { ...design.texts, [id]: { ...design.texts[id], ...values } } });
  return (
    <Card title="Your own text">
      <p className="mb-2 text-sm text-ink-soft">
        For terms, a thank you, a return policy or anything else. Move each text under Sections. Orders to suppliers leave these out.
      </p>
      <details className="mb-4 text-sm">
        <summary className="cursor-pointer font-medium">Words the bill fills in</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-ink-soft">
          {Object.entries(PLACEHOLDERS).map(([key, label]) => (
            <div key={key} className="contents">
              <dt className="select-all font-mono text-xs leading-5 text-ink">{`{${key}}`}</dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-ink-soft">For example: Thank you {'{party}'}, please pay {'{balance}'} by {'{due_date}'}. A line is left out when the bill has nothing to fill in, such as the balance on a paid bill.</p>
      </details>
      <div className="space-y-5">
        {TEXT_IDS.map((id) => (
          <fieldset key={id} className="space-y-2">
            <legend className="text-sm font-semibold">{SECTIONS[id].label}</legend>
            <Field label="Heading" maxLength={60} value={design.texts[id].title} onChange={(event) => setText(id, { title: event.target.value })} />
            <Field label="Text" as="textarea" rows={3} maxLength={MAX_TEXT} value={design.texts[id].text} onChange={(event) => setText(id, { text: event.target.value })} />
          </fieldset>
        ))}
        <Field
          label="Footer"
          maxLength={MAX_FOOTER}
          value={design.footer}
          onChange={(event) => onChange({ footer: event.target.value })}
          hint="One line at the bottom of every page"
        />
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-ink" checked={design.pageNumbers} onChange={(event) => onChange({ pageNumbers: event.target.checked })} />
          Page numbers
        </label>
      </div>
    </Card>
  );
}
