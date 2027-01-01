import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import basePreset from '@games/client-core/tailwind-preset';

const __dirname = dirname(fileURLToPath(import.meta.url));

const TYPE = ['Outfit', 'Avenir Next', 'Helvetica Neue', 'sans-serif'];

/**
 * Interference has its own look, taken from a ripple tank seen from above. See src/index.css for the rules.
 * Use the named tank colors below in this game's own components.
 */
/** @type {import('tailwindcss').Config} */
export default {
  presets: [basePreset],
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
    resolve(__dirname, '../../../packages/client-core/src/**/*.{js,ts,jsx,tsx}'),
  ],
  theme: {
    extend: {
      fontFamily: { display: TYPE, sans: TYPE },
      colors: {
        deep: '#073a40', // the water: every page background
        plate: '#052b30', // solid panel behind anything that must stay readable on moving water
        swell: '#0f5258', // pressed and raised water
        line: '#1c5a60', // rules between rows
        haze: '#8fb5b1', // cancelled and disabled text
        mist: '#b4d9d4', // secondary text
        foam: '#eefaf7', // text, and the main action
        crest: '#8fe3dc', // focus, links, a vote that is in
        sun: '#ffd166', // constructive, and a right guess
        coral: '#ff8a7a', // destructive, a wrong guess, and danger
        // The shared client-core components (confirm, timer, toasts) use the platform's names. These map them onto
        // the tank so they match. Do not use them in this game's own components.
        surface: { DEFAULT: '#073a40', card: '#052b30', raised: '#0a444a', hover: '#0f5258' },
        accent: '#ffd166',
        gray: { 300: '#cfe9e5', 400: '#b4d9d4', 500: '#8fb5b1', 600: '#6fa3a0' },
        indigo: { 400: '#8fe3dc', 500: '#8fe3dc', 600: '#8fe3dc' },
        red: { 300: '#ffb3a8', 400: '#ff8a7a', 500: '#ff8a7a' },
        amber: { 300: '#ffe09a', 400: '#ffd166', 500: '#ffd166' },
        emerald: { 300: '#b9efe9', 400: '#8fe3dc', 500: '#8fe3dc' },
      },
      // Water has no sharp corners and no pills: one small radius for every box. `full` stays for the player dots.
      borderRadius: { lg: '4px', xl: '4px', '2xl': '4px', '3xl': '4px' },
      // No tracked out labels.
      letterSpacing: { wide: '0', wider: '0', widest: '0' },
    },
  },
  plugins: [],
};
