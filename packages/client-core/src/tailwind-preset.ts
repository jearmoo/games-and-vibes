/** Base Tailwind preset for the games platform. Provides dark glassmorphism design system. */
const basePreset = {
  theme: {
    extend: {
      fontFamily: {
        display: ['Righteous', 'cursive'],
        sans: ['DM Sans', 'sans-serif'],
      },
      colors: {
        surface: {
          DEFAULT: '#080c18',
          card: '#0f1424',
          raised: '#161c32',
          hover: '#1c2440',
        },
        accent: '#fbbf24',
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
    },
  },
};

export default basePreset;
