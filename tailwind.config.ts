import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: "#09090B",
          900: "#111115",
          850: "#16161C",
          800: "#1C1C24",
          700: "#272732",
        },
        sport: {
          orange: "#F97316",
          amber: "#FB923C",
          red: "#EF4444",
          crimson: "#DC2626",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
        mono: [
          "JetBrains Mono",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
      boxShadow: {
        glow: "0 0 24px -4px rgba(249, 115, 22, 0.25)",
        sos: "0 0 28px -2px rgba(239, 68, 68, 0.45)",
      },
    },
  },
  plugins: [],
};

export default config;
