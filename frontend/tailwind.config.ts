import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: Object.fromEntries(
        [
          "brand",
          "primary",
          "ink",
          "success",
          "danger",
          "warning",
          "info",
          "surface",
          "salt",
          "extended",
          "medium",
          "peach",
          "pale",
          "cream",
          "strong",
          "nav",
          "body",
          "muted",
          "border",
          "divider",
          "offer",
          "mint",
          "purple",
          "bg",
          "section",
          "control",
          "focus",
        ].map((k) => [k, "var(--" + k + ")"]),
      ),
    },
  },
} satisfies Config;
