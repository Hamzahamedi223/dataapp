/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef6ff',
          100: '#d9ecff',
          200: '#bcdcff',
          300: '#8ec4ff',
          400: '#59a4ff',
          500: '#3282ff',
          600: '#1b63f5',
          700: '#154de1',
          800: '#173fb6',
          900: '#183a8f',
          950: '#0f2461',
        },
        canvas: 'rgb(var(--color-canvas) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        'surface-alt': 'rgb(var(--color-surface-alt) / <alpha-value>)',
        'surface-raised': 'rgb(var(--color-surface-raised) / <alpha-value>)',
        line: 'rgb(var(--color-line) / <alpha-value>)',
        'line-strong': 'rgb(var(--color-line-strong) / <alpha-value>)',
        ink: 'rgb(var(--color-ink) / <alpha-value>)',
        'ink-soft': 'rgb(var(--color-ink-soft) / <alpha-value>)',
        'ink-faint': 'rgb(var(--color-ink-faint) / <alpha-value>)',
        overlay: 'rgb(var(--color-overlay) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgb(0 0 0 / 0.04)',
        panel: '0 1px 2px rgb(0 0 0 / 0.04), 0 8px 24px -8px rgb(0 0 0 / 0.10)',
        float: '0 12px 40px -12px rgb(0 0 0 / 0.35)',
      },
      keyframes: {
        'toast-in': { from: { opacity: 0, transform: 'translateY(6px) scale(.98)' }, to: { opacity: 1, transform: 'translateY(0) scale(1)' } },
        'pop': { '0%': { transform: 'scale(.9)', opacity: 0 }, '60%': { transform: 'scale(1.03)', opacity: 1 }, '100%': { transform: 'scale(1)' } },
        'flash-row': { '0%': { backgroundColor: 'rgb(var(--color-brand-flash) / 0.35)' }, '100%': { backgroundColor: 'transparent' } },
      },
      animation: {
        'toast-in': 'toast-in .18s ease-out',
        pop: 'pop .22s cubic-bezier(.34,1.56,.64,1)',
        'flash-row': 'flash-row 900ms ease-out',
      },
    },
  },
  plugins: [],
};
