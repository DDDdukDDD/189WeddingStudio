export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    // Square corners everywhere; round is kept for dots and switches only.
    borderRadius: { none: "0", sm: "0", DEFAULT: "0", md: "0", lg: "0", xl: "0", "2xl": "0", "3xl": "0", full: "9999px" },
    extend: {
      ringColor: { DEFAULT: "var(--accent)" },
      fontSize: { xs: ["14px", "1.5"] },
      fontFamily: {
        sans: ['"IBM Plex Sans Thai"', "system-ui", "-apple-system", "sans-serif"],
        serif: ['"Cormorant Garamond"', '"Noto Serif Thai"', "Georgia", "serif"],
        display: ['"Cormorant Garamond"', '"Noto Serif Thai"', "Georgia", "serif"],
      },
      colors: {
        canvas: "var(--bg)",
        surface: "var(--surface)",
        "surface-subtle": "var(--surface-subtle)",
        "surface-elevated": "var(--surface-elevated)",
        line: "var(--border)",
        "line-strong": "var(--border-strong)",
        ink: "var(--text)",
        "ink-muted": "var(--text-muted)",
        "ink-subtle": "var(--text-subtle)",
        accent: "var(--accent)",
        "accent-soft": "var(--accent-soft)",
        "btn-primary": "var(--ink-btn)",
        "btn-primary-hover": "var(--ink-btn-hover)",
        "btn-primary-text": "var(--ink-btn-text)",
      },
    },
  },
  plugins: [],
};
