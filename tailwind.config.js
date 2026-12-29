const cover = { DEFAULT: '#7E1621', deep: '#64101A', line: '#9C3A43', text: '#F6E3E2' };
const thread = '#F2A71B';
const ink = { DEFAULT: '#15181E', soft: '#474E5A', faint: '#656D7A' };
const paper = '#FBFCFE';
const field = '#FFFFFF';
const wash = '#EFF2F7';
const rule = { DEFAULT: '#D5DBE4', strong: '#858D9A' };
const moneyIn = { DEFAULT: '#0F7442', wash: '#E9F4EE' };
const moneyOut = { DEFAULT: '#1F50B0', wash: '#EAF0FA' };
const warn = { DEFAULT: '#9A4306', wash: '#FCF0E4' };

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    colors: { transparent: 'transparent', current: 'currentColor', cover, thread, ink, paper, field, wash, rule, in: moneyIn, out: moneyOut, warn },
    borderRadius: { none: '0', sm: '2px', DEFAULT: '3px', md: '3px', lg: '4px', xl: '4px', full: '9999px' },
    fontFamily: {
      sans: ['Anek Latin Variable', 'system-ui', 'sans-serif'],
      mono: ['ui-monospace', 'Menlo', 'Consolas', 'monospace'],
    },
    fontSize: {
      xs: ['0.8125rem', '1.125rem'],
      sm: ['0.9375rem', '1.375rem'],
      base: ['1rem', '1.5rem'],
      lg: ['1.1875rem', '1.625rem'],
      xl: ['1.5rem', '1.875rem'],
      '2xl': ['1.875rem', '2.25rem'],
    },
  },
  plugins: [],
};
