import type { Config } from "tailwindcss"

const config = {
  darkMode: ["class"],
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './app/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
  ],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        sans: ["var(--font-jakarta)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        // Neutral near-black surfaces
        dark: {
          1: '#15181d', // cards / panels
          2: '#0c0e11', // page background
          3: '#1e2228', // inputs / secondary surfaces
          4: '#2a2f37', // hover / borders
        },
        // Single fresh-green accent used for primary actions and highlights
        sky: {
          1: '#C9DDFF',
          2: '#ECF0FF',
          3: '#F5FCFF',
          300: '#9af2a4',
          400: '#6be675',
          500: '#55d160',
          600: '#3fb94c',
        },
        blue: {
          1: '#6be675',
        },
        orange: {
          1: '#2a2f37',
        },
        purple: {
          1: '#2a2f37',
        },
        yellow: {
          1: '#2a2f37',
        },
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config

export default config
