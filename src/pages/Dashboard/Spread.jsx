import { useEffect, useState } from 'react';
import { LuArrowDownLeft, LuArrowUpRight } from 'react-icons/lu';
import { Link } from 'react-router-dom';
import Money from '../../components/Money';
import { formatMoney } from '../../lib/format';

const LINES = 5;

const PAGES = {
  receivablePaise: { title: 'You will get', none: 'Nobody owes you anything', Icon: LuArrowDownLeft, tone: 'text-in', area: 'spread-get' },
  payablePaise: { title: 'You will give', none: 'You owe nobody anything', Icon: LuArrowUpRight, tone: 'text-out', area: 'spread-give' },
};

// The book opens once, when the app starts, and not on every visit to this page.
let opened = false;

const largest = (parties, side) =>
  parties
    .filter((party) => party[side] > 0)
    .sort((a, b) => b[side] - a[side]);

function PartyLine({ party, amountPaise }) {
  return (
    <li className="group relative flex h-11 items-center justify-between gap-4 border-b border-rule text-sm">
      <Link to={`/parties/${party.id}`} title={party.name} className="truncate underline-offset-4 after:absolute after:inset-0 group-hover:underline">
        {party.name}
      </Link>
      <span className="shrink-0 font-medium tabular-nums">{formatMoney(amountPaise)}</span>
    </li>
  );
}

function Page({ side, totalPaise, parties, lines }) {
  const { title, none, Icon, tone, area } = PAGES[side];
  const owing = largest(parties, side);
  const shown = owing.slice(0, LINES);
  const blanks = Math.max(0, lines - Math.max(shown.length, 1));
  return (
    <section aria-label={title} className={`min-w-0 ${area}`}>
      <h2 className={`flex items-center gap-1.5 text-base font-semibold ${tone}`}>
        <Icon size={18} aria-hidden="true" />
        {title}
      </h2>
      <p className={`spread-figure mt-1 break-words font-semibold ${tone}`}>
        <Money paise={totalPaise} />
      </p>
      <ul className="mt-4 border-t border-ink">
        {shown.map((party) => (
          <PartyLine key={party.id} party={party} amountPaise={party[side]} />
        ))}
        {!shown.length && <li className="flex h-11 items-center border-b border-rule text-sm text-ink-soft">{none}</li>}
        {Array.from({ length: blanks }, (_, index) => (
          <li key={index} aria-hidden="true" className="h-11 border-b border-rule" />
        ))}
      </ul>
      {owing.length > LINES && (
        <p className="mt-3 text-sm">
          <Link to="/parties" className="text-ink-soft underline underline-offset-4 hover:text-ink">
            {owing.length - LINES} more in Parties
          </Link>
        </p>
      )}
    </section>
  );
}

function Stitch() {
  return (
    <svg aria-hidden="true" className="spread-stitch text-thread">
      <path d="M1.5 0V2000M0 1.5H2000" stroke="currentColor" strokeWidth="3" strokeDasharray="14 9" />
    </svg>
  );
}

function Spine({ netPaise }) {
  const standing = netPaise > 0 ? 'more to get than give' : 'more to give than get';
  return (
    <div className="spread-spine">
      {/* The dashes run along whichever side of the spine is long: down it between pages, across it when they stack. */}
      <Stitch />
      <p>
        <span className="block text-xs text-ink-soft">Net position</span>
        <span className="block text-lg font-semibold">
          <Money paise={Math.abs(netPaise)} />
        </span>
        <span className="block text-xs text-ink-soft">{netPaise === 0 ? 'all square' : standing}</span>
      </p>
      <Stitch />
    </div>
  );
}

export default function Spread({ receivablePaise, payablePaise, parties, isNew, title, action }) {
  const [opening] = useState(!opened);
  const longest = Math.max(largest(parties, 'receivablePaise').length, largest(parties, 'payablePaise').length);
  const lines = isNew ? LINES : Math.min(LINES, longest);

  useEffect(() => {
    opened = true;
  }, []);

  return (
    <div className="spread">
      <div className={`spread-pages ${opening ? 'spread-opening' : ''}`}>
        <div className="spread-title">{title}</div>
        <div className="spread-action">{action}</div>
        <Page side="receivablePaise" totalPaise={receivablePaise} parties={parties} lines={lines} />
        <Spine netPaise={receivablePaise - payablePaise} />
        <Page side="payablePaise" totalPaise={payablePaise} parties={parties} lines={lines} />
      </div>
    </div>
  );
}
