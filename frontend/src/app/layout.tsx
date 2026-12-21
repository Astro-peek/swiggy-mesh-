import localFont from "next/font/local";
import "./globals.css";
import { Provider } from "@/lib/context";

const plusJakarta = localFont({
  src: "../../node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2",
  weight: "400 700",
  variable: "--font-sans",
  display: "swap",
});
const notoDevanagari = localFont({
  src: "../../node_modules/@fontsource-variable/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-wght-normal.woff2",
  weight: "400 700",
  variable: "--font-devanagari",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const metadata = {
  title: "Swiggy Mess+ | Smart meals. Better campus living.",
  description:
    "Discover your favourite food, subscribe to flexible meal plans, and enjoy a seamless campus dining experience with Swiggy Mess+.",
  robots: { index: false, follow: false },
};

export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${notoDevanagari.variable}`}
    >
      <body>
        <Provider>{children}</Provider>
      </body>
    </html>
  );
}
