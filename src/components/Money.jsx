import { formatMoney } from '../lib/format';

export default function Money({ paise }) {
  const [rupees, fraction] = formatMoney(paise).split('.');
  return (
    <span className="tabular-nums">
      {rupees}
      <span className="text-[0.6em] font-medium">.{fraction}</span>
    </span>
  );
}
