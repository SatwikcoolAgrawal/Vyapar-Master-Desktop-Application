import { useState } from 'react';
import { LuCheck } from 'react-icons/lu';
import { useNavigate } from 'react-router-dom';
import { formatDate, formatMoney, formatQuantity, localDate, toPaise, toRupees } from '../../lib/format';
import { useApi } from '../../lib/useApi';
import WhatsappModal from '../../pages/Form/WhatsappModal';
import { whatsappProblem } from '../../lib/whatsapp';
import { METHODS } from '../PaymentModal';
import { useToast } from '../Toast';
import { Button, Field, FormError, LinkButton, NumberField, TypeLabel } from '../ui';
import { useAction } from '../useAction';
import { addReply, answerSame, forgetMeaning, learnSaved, markRight, markWrong, runCard, savedBill, updateMessage, useChat } from './chat';

function CardFrame({ title, children }) {
  return (
    <section aria-label={title} className="mt-3 rounded border border-rule-strong bg-field p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Rows({ rows }) {
  return (
    <dl className="my-3 grid grid-cols-[7rem_1fr] gap-y-1 text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

// A notice can open below the visible part of the chat.
const bringIntoView = (node) => node?.scrollIntoView({ block: 'nearest' });

const Actions = ({ children }) => <div className="mt-3 flex flex-wrap gap-2">{children}</div>;

const Done = ({ children }) => (
  <p className="mt-2 flex items-start gap-2 text-sm font-semibold text-in">
    <LuCheck aria-hidden="true" className="mt-0.5 shrink-0" />
    <span className="min-w-0 break-words">{children}</span>
  </p>
);

const paymentFor = ({ id: entryId, label, type, partyId, partyName, balancePaise }) => ({
  content: type === 'sale' ? `Payment for bill ${label}. If ${partyName} paid less, change the amount.` : `Payment for bill ${label}. If you paid less, change the amount.`,
  card: {
    kind: 'payment',
    partyName,
    duePaise: balancePaise,
    parts: [{ entryId, label, amountPaise: balancePaise }],
    payment: { partyId, type, entryId, amountPaise: balancePaise, paidOn: localDate(), method: 'cash', note: '' },
  },
});

function WhatsappButton({ bill, reminder, variant }) {
  const navigate = useNavigate();
  const [entry, setEntry] = useState(null);
  const [problem, setProblem] = useState(null);
  const { run, busy, error } = useAction(async () => {
    setProblem(null);
    // Read again, because the phone number or the balance may have changed since the card was made.
    const latest = await window.UserAPI.entries.get(bill.id);
    const found = await whatsappProblem(latest);
    if (found) setProblem(found);
    else if (reminder && !latest.balancePaise) setProblem({ text: 'This bill is fully paid now, so nothing is due.', action: 'Open bill', to: `/form/${bill.id}` });
    else setEntry(latest);
  });
  return (
    <>
      <Button variant={variant} disabled={busy} onClick={run}>
        {reminder ? 'Send reminder' : 'Send on WhatsApp'}
      </Button>
      {(problem || error) && (
        <div ref={bringIntoView} role="alert" className="order-last basis-full space-y-2 border-l-2 border-warn bg-warn-wash px-3 py-2 text-sm text-warn">
          <p>{problem?.text ?? error.message}</p>
          <Button variant="secondary" onClick={() => navigate(problem?.to ?? '/settings')}>
            {problem?.action ?? 'Open Settings'}
          </Button>
        </div>
      )}
      {entry && <WhatsappModal entry={entry} firstKind={reminder ? 'reminder' : 'bill'} onClose={() => setEntry(null)} />}
    </>
  );
}

function PdfButton({ bill, variant }) {
  const toast = useToast();
  const { run, busy } = useAction(async () => {
    const { saved, path } = await window.UserAPI.bills.save(bill.id);
    if (saved) toast.success(`Saved to ${path}`);
  }, toast.error);
  return (
    <Button variant={variant} disabled={busy} onClick={run}>
      Save as PDF
    </Button>
  );
}

function PayButton({ bill }) {
  const { run, busy } = useAction(async () => {
    const latest = await window.UserAPI.entries.get(bill.id);
    addReply(latest.balancePaise ? paymentFor(latest) : { content: `Bill ${latest.label} is fully paid.` });
  });
  return (
    <Button variant="secondary" disabled={busy} onClick={run}>
      Add payment
    </Button>
  );
}

// The button that was asked for comes first and is the dark one.
function BillActions({ bill, action }) {
  const first = { remind: 'send', change: 'open', delete: 'open' }[action] ?? action;
  const variantOf = (name) => (name === first ? 'primary' : 'secondary');
  const buttons = {
    send: <WhatsappButton key="send" bill={bill} reminder={action === 'remind'} variant={variantOf('send')} />,
    pdf: <PdfButton key="pdf" bill={bill} variant={variantOf('pdf')} />,
    pay: bill.balancePaise > 0 && <PayButton key="pay" bill={bill} />,
    open: (
      <LinkButton key="open" variant={variantOf('open')} to={`/form/${bill.id}`}>
        Open bill
      </LinkButton>
    ),
  };
  const names = Object.keys(buttons).sort((a, b) => (b === first) - (a === first));
  return <Actions>{(action === 'delete' ? ['open'] : names).map((name) => buttons[name])}</Actions>;
}

// A word that was understood from an earlier pick is always said, with a way back.
function Means({ id, means }) {
  const { messages, busy } = useChat();
  const forget = useAction((meaning) => forgetMeaning(id, meaning));
  const isLast = messages.at(-1)?.id === id;
  return means?.map((meaning) => (
    <div key={`${meaning.kind} ${meaning.words}`} className="my-2 flex flex-wrap items-center gap-2 border-l-2 border-thread pl-3 text-sm">
      <p className="min-w-0 break-words">
        “{meaning.words}” is taken as <strong>{meaning.name}</strong>, as you picked before.
      </p>
      {isLast && (
        <Button variant="secondary" disabled={busy || forget.busy} onClick={() => forget.run(meaning)}>
          Not {meaning.name}
        </Button>
      )}
      <FormError error={forget.error} />
    </div>
  ));
}

function TaskCard({ id, card: { bill, action, means } }) {
  return (
    <CardFrame title={`Bill ${bill.label}`}>
      <Means id={id} means={means} />
      <BillActions bill={bill} action={action} />
    </CardFrame>
  );
}

// Asks one thing at a time: first about the party, then about each product.
function nextQuestion({ draft, similar }) {
  if (similar.party.length) return { title: `${draft.partyName} is not in your parties yet. Did you mean:`, name: draft.partyName, options: similar.party, index: -1 };
  const index = similar.items.findIndex((names) => names.length);
  if (index >= 0) return { title: `${draft.items[index].productName} is not in your products yet. Did you mean:`, name: draft.items[index].productName, options: similar.items[index], index };
  return null;
}

function PriceQuestion({ id, card, index }) {
  const { productName, unit } = card.draft.items[index];
  const submit = (event) => {
    event.preventDefault();
    const unitPricePaise = toPaise(new FormData(event.currentTarget).get('price'));
    runCard(id, async () => ({ card: await withDraft(card, { items: card.draft.items.map((item, at) => (at === index ? { ...item, unitPricePaise } : item)) }) }));
  };
  return (
    <form onSubmit={submit} className="mt-3 flex items-end gap-2">
      <NumberField label={`Price of one ${unit} of ${productName} (₹)`} name="price" required min="0.01" autoFocus />
      <Button type="submit">Use this price</Button>
    </form>
  );
}

// The app works the total out again with the code that saves the bill, so the card always shows what will be saved.
const withDraft = async (card, change, similar = card.similar) => ({ ...card, ...(await window.UserAPI.entries.preview({ ...card.draft, ...change })), similar });

function BillCard({ id, card, saving, done, moved, error }) {
  const navigate = useNavigate();
  if (done) {
    return (
      <CardFrame title={`Bill ${done.label}`}>
        <Done>
          Bill {done.label} saved. {done.type === 'sale' ? 'Sale to' : 'Purchase from'} {done.partyName}, {formatMoney(done.totalPaise)}
        </Done>
        <p className="mt-2 text-sm text-ink-soft">What do you want to do next?</p>
        <BillActions bill={done} action="send" />
      </CardFrame>
    );
  }

  const { draft, amounts, taxPaise, taxName, similar } = card;
  const change = () => {
    updateMessage(id, { moved: true });
    navigate('/form', { state: { draft, messageId: id } });
  };
  // Saved from the form and once more from here, it would be two bills.
  if (moved) {
    return (
      <CardFrame title="Bill opened on the New bill page">
        <p className="mt-2 text-sm text-ink-soft">Save it there. If you closed it without saving, open it again.</p>
        <Actions>
          <Button variant="secondary" onClick={change}>
            Open it again
          </Button>
          <LinkButton variant="secondary" to="/history">
            See your bills
          </LinkButton>
        </Actions>
      </CardFrame>
    );
  }
  const question = nextQuestion(card);
  const withoutPrice = question ? -1 : draft.items.findIndex((item) => !item.unitPricePaise);
  const answer = (option) =>
    runCard(id, async () => {
      const picked = option ? [...(card.picked ?? []), { kind: question.index < 0 ? 'party' : 'product', words: question.name, id: option.id }] : card.picked;
      const known = { ...card, ...(picked && { picked }) };
      if (question.index < 0) return { card: await withDraft(known, option ? { partyId: option.id, partyName: option.name } : {}, { ...similar, party: [] }) };
      const items = draft.items.map((item, at) => (at === question.index && option ? { ...item, productId: option.id, productName: option.name } : item));
      return { card: await withDraft(known, { items }, { ...similar, items: similar.items.map((names, at) => (at === question.index ? [] : names)) }) };
    });
  const save = () =>
    runCard(id, async () => {
      const entry = await window.UserAPI.entries.create(draft);
      learnSaved(id, entry.items ? entry : draft);
      return savedBill(entry);
    });
  const useRate = (index, unitPricePaise) =>
    runCard(id, async () => ({ card: await withDraft(card, { items: draft.items.map((item, at) => (at === index ? { ...item, unitPricePaise } : item)) }) }));

  return (
    <CardFrame title={draft.type === 'sale' ? 'New sale, not saved yet' : 'New purchase, not saved yet'}>
      <Rows
        rows={[
          ['Type', <TypeLabel key="type" type={draft.type} />],
          ['Party', draft.partyName],
          ...draft.items.map(({ productName, quantity, unit, unitPricePaise }, index) => [
            draft.items.length > 1 ? `Product ${index + 1}` : 'Product',
            `${productName}, ${formatQuantity(quantity, unit)}${unitPricePaise ? ` at ${formatMoney(unitPricePaise)} = ${formatMoney(amounts[index])}` : ''}`,
          ]),
          ['Loading', draft.loadingChargePaise > 0 && formatMoney(draft.loadingChargePaise)],
          ['GST', taxPaise > 0 && `${formatMoney(taxPaise)} (${taxName})`],
          ['Total', !question && withoutPrice < 0 && <strong key="total">{formatMoney(draft.totalPaise)}</strong>],
          ['Date', formatDate(draft.orderDate)],
          ['Pay by', draft.dueDate && formatDate(draft.dueDate)],
          ['Delivery', draft.deliveryLocation],
          ['Notes', draft.notes],
        ]}
      />
      <Means id={id} means={card.means} />
      {!question &&
        card.lastRates?.map(
          (rate, index) =>
            rate && (
              <div key={index} className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <p className="min-w-0 break-words">
                  Last time {formatMoney(rate)} for one {draft.items[index].unit} of {draft.items[index].productName}.
                </p>
                <Button variant="secondary" disabled={saving} onClick={() => useRate(index, rate)}>
                  Use {formatMoney(rate)}
                </Button>
              </div>
            ),
        )}
      {question && (
        <div role="group" aria-label={question.title} className="border-l-2 border-thread pl-3">
          <p className="text-sm font-medium">{question.title}</p>
          <Actions>
            {question.options.map((option) => (
              <Button key={option.id} disabled={saving} onClick={() => answer(option)}>
                {option.name}
              </Button>
            ))}
            <Button variant="secondary" disabled={saving} onClick={() => answer(null)}>
              No, {question.name} is new
            </Button>
          </Actions>
        </div>
      )}
      {!question && (
        <>
          {[!draft.partyId && draft.partyName, ...draft.items.map((item) => !item.productId && item.productName)].filter(Boolean).map((name, index) => (
            <p key={index} className="text-sm text-ink-soft">
              {name} is new and will be added.
            </p>
          ))}
          {withoutPrice >= 0 ? (
            <PriceQuestion key={withoutPrice} id={id} card={card} index={withoutPrice} />
          ) : (
            <Actions>
              <Button disabled={saving} onClick={save}>
                {saving ? 'Saving…' : 'Save bill'}
              </Button>
              <Button variant="secondary" disabled={saving} onClick={change}>
                Change something
              </Button>
            </Actions>
          )}
        </>
      )}
      <CardError error={error} />
    </CardFrame>
  );
}

const CardError = ({ error }) =>
  error && (
    <div ref={bringIntoView} className="mt-3">
      <FormError error={error} />
    </div>
  );

function PaymentCard({ id, card, saving, done, error }) {
  const { payment, partyName, duePaise } = card;
  const change = (values) => updateMessage(id, { card: { ...card, payment: { ...payment, ...values } }, error: null });
  const split = useApi(() => (done ? [] : window.UserAPI.payments.split(payment)), [payment.amountPaise, Boolean(done)]);
  const parts = split.data ?? card.parts;
  const received = payment.type === 'sale';
  const what = `${formatMoney(payment.amountPaise)} ${received ? 'received from' : 'paid to'} ${partyName}`;
  if (done) {
    return (
      <CardFrame title="Payment">
        <Done>Payment saved. {what}</Done>
        <Rows rows={done.parts.map(({ label, amountPaise }) => [`Bill ${label}`, formatMoney(amountPaise)])} />
        <Actions>
          {done.parts.length === 1 && (
            <LinkButton variant="secondary" to={`/form/${done.parts[0].entryId}`}>
              Open bill
            </LinkButton>
          )}
          <LinkButton variant="secondary" to={`/parties/${payment.partyId}`}>
            Open {partyName}
          </LinkButton>
        </Actions>
      </CardFrame>
    );
  }
  const save = () =>
    runCard(id, async () => {
      const now = await window.UserAPI.payments.split(payment);
      if (JSON.stringify(now) !== JSON.stringify(parts)) {
        split.reload();
        throw new Error('The bills have changed since. Check the new split and click Save payment again.');
      }
      const settled = await window.UserAPI.payments.settle(payment);
      learnSaved(id, payment);
      return { done: { parts: settled } };
    });
  return (
    <CardFrame title={received ? 'Money received, not saved yet' : 'Money paid, not saved yet'}>
      <Rows
        rows={[
          [received ? 'From' : 'To', partyName],
          ['Date', formatDate(payment.paidOn)],
          ...(split.error ? [] : parts).map(({ label, amountPaise }) => [`For bill ${label}`, formatMoney(amountPaise)]),
          ['Still due', !split.error && duePaise > payment.amountPaise && formatMoney(duePaise - payment.amountPaise)],
        ]}
      />
      <Means id={id} means={card.means} />
      <div className="grid max-w-md grid-cols-2 gap-4">
        <NumberField
          key={`${payment.type} ${payment.partyId} ${payment.entryId}`}
          label="Amount (₹)"
          min="0.01"
          max={toRupees(duePaise)}
          disabled={saving}
          defaultValue={toRupees(payment.amountPaise)}
          hint={`${formatMoney(duePaise)} is due`}
          onChange={(event) => change({ amountPaise: toPaise(event.target.value) || 0 })}
        />
        <Field label="How was it paid?" as="select" disabled={saving} value={payment.method} onChange={(event) => change({ method: event.target.value })}>
          {Object.entries(METHODS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Field>
      </div>
      <Actions>
        <Button disabled={saving || split.loading || Boolean(split.error)} onClick={save}>
          {saving ? 'Saving…' : 'Save payment'}
        </Button>
      </Actions>
      <CardError error={split.error ?? error} />
    </CardFrame>
  );
}

function RecordCard({ id, title, rows, noun, name, onSave, to, saving, done, error }) {
  if (done) {
    return (
      <CardFrame title={title}>
        <Done>{name} is saved</Done>
        <Actions>
          <LinkButton variant="secondary" to={to}>
            {noun === 'party' ? 'Open Parties' : 'Open Products'}
          </LinkButton>
        </Actions>
      </CardFrame>
    );
  }
  return (
    <CardFrame title={`${title}, not saved yet`}>
      <Rows rows={rows} />
      <Actions>
        <Button
          disabled={saving}
          onClick={() =>
            runCard(id, async () => {
              await onSave();
              learnSaved(id);
              return { done: true };
            })
          }
        >
          {saving ? 'Saving…' : `Save ${noun}`}
        </Button>
      </Actions>
      <CardError error={error} />
    </CardFrame>
  );
}

function PartyCard({ card: { party }, ...message }) {
  return (
    <RecordCard
      {...message}
      title="New party"
      noun="party"
      name={party.name}
      to="/parties"
      onSave={() => window.UserAPI.parties.save(party)}
      rows={[['Name', party.name], ['Phone', party.phone], ['Address', party.address], ['GSTIN', party.gstin]]}
    />
  );
}

function ProductCard({ card: { product }, ...message }) {
  return (
    <RecordCard
      {...message}
      title="New product"
      noun="product"
      name={product.name}
      to="/products"
      onSave={() => window.UserAPI.products.save(product)}
      rows={[['Name', product.name], ['Price', `${formatMoney(product.unitPricePaise)} for one ${product.unit}`], ['GST', product.gstRateBp > 0 && `${product.gstRateBp / 100}%`]]}
    />
  );
}

const LinkCard = ({ card: { to, label } }) => (
  <Actions>
    <LinkButton variant="secondary" to={to}>
      {label}
    </LinkButton>
  </Actions>
);

const CARDS = { bill: BillCard, payment: PaymentCard, task: TaskCard, party: PartyCard, product: ProductCard, link: LinkCard };

// "Not right" is on every answer. "That is right" only after it, because a saved card already says so.
export function Feedback({ id, card, choices, done, saving, learn, marked, sameAs }) {
  if (sameAs) {
    return (
      <div role="group" aria-label="Did you mean the same?" className="mt-2 border-l-2 border-thread pl-3 text-sm">
        <p className="break-words">Did “{sameAs.wrong}” mean the same as “{sameAs.words}”?</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => answerSame(id, true)}>
            Yes, remember it
          </Button>
          <Button variant="ghost" onClick={() => answerSame(id, false)}>
            No
          </Button>
        </div>
      </div>
    );
  }
  if (marked === 'wrong') return <p className="mt-2 text-sm text-ink-soft">Say it again in other words.</p>;
  if (marked === 'right') return <p className="mt-2 text-sm text-ink-soft">Thank you. I will remember it.</p>;
  if (!learn || done || saving) return null;
  const isSaveable = ['bill', 'payment', 'party', 'product'].includes(card?.kind) || Boolean(choices);
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {learn.wrong && !isSaveable && (
        <Button variant="secondary" onClick={() => markRight(id)}>
          That is right
        </Button>
      )}
      <Button variant="ghost" onClick={() => markWrong(id)}>
        Not right
      </Button>
    </div>
  );
}

export default function TaskMessage(message) {
  const { id, card, choices, saving, done } = message;
  const Card = card && CARDS[card.kind];
  return (
    <>
      {Card && <Card {...message} />}
      {choices && !done && (
        <Actions>
          {choices.map(({ label, result: { reply, ...result } }) => (
            <Button key={label} variant="secondary" disabled={saving} onClick={() => updateMessage(id, { card: undefined, choices: undefined, error: null, focus: true, ...result, content: reply })}>
              {label}
            </Button>
          ))}
        </Actions>
      )}
    </>
  );
}
