/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./web/index.html", "./web/src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        accent: "rgb(var(--accent) / <alpha-value>)",
        "accent-contrast": "rgb(var(--accent-contrast) / <alpha-value>)",
        bg: "rgb(var(--bg) / <alpha-value>)",
        surface: "rgb(var(--surface) / <alpha-value>)",
        fg: "rgb(var(--fg) / <alpha-value>)",
        text: "rgb(var(--fg) / <alpha-value>)",
        muted: "rgb(var(--muted) / <alpha-value>)",
        rule: "rgb(var(--rule) / <alpha-value>)",
        border: "rgb(var(--rule) / <alpha-value>)",
        danger: "rgb(var(--danger) / <alpha-value>)",
        "danger-contrast": "rgb(var(--danger-contrast) / <alpha-value>)",
        success: "rgb(var(--fg) / <alpha-value>)"
      },
      borderRadius: {
        sm: "var(--radius-sm)",
        token: "var(--radius)",
        lg: "var(--radius-lg)"
      },
      fontFamily: {
        sans: ["var(--font-body)"],
        display: ["var(--font-display)"]
      },
      boxShadow: {
        none: "none",
        sm: "none",
        soft: "none"
      }
    }
  },
  plugins: []
};
