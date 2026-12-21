import { FlatCompat } from "@eslint/eslintrc";
const config = [
  ...new FlatCompat({ baseDirectory: import.meta.dirname }).extends(
    "next/core-web-vitals",
    "next/typescript",
  ),
];
export default config;
