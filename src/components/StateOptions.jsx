import { STATES } from '../../models/bill.mjs';

const sorted = Object.entries(STATES).sort(([, a], [, b]) => a.localeCompare(b));

export default function StateOptions() {
  return sorted.map(([code, name]) => (
    <option key={code} value={code}>
      {name}
    </option>
  ));
}
