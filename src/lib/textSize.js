export const TEXT_SIZES = { normal: 'Normal', large: 'Large', largest: 'Very large' };

const SCALE = { normal: '100%', large: '112.5%', largest: '125%' };

// Every size in the app is in rem, so this one value makes all of it bigger.
export function applyTextSize(size) {
  document.documentElement.style.fontSize = SCALE[size] ?? SCALE.normal;
}
