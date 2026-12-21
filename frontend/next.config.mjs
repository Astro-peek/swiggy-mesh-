import path from "node:path";
import { fileURLToPath } from "node:url";

const origins = [
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_API_BASE_URL,
]
  .flatMap((v) => {
    try {
      const u = new URL(v);
      return u.protocol === "https:" ||
        ["localhost", "127.0.0.1"].includes(u.hostname)
        ? [u.origin]
        : [];
    } catch {
      return [];
    }
  })
  .join(" ");
const dev = process.env.NODE_ENV === "development";
const csp = [
  "default-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com" +
    (dev ? " 'unsafe-eval'" : ""),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.razorpay.com " + origins,
  "connect-src 'self' https://*.razorpay.com " +
    origins +
    (dev ? " ws: wss:" : ""),
  "frame-src https://*.razorpay.com",
  "worker-src 'self' blob:",
  "form-action 'self'",
].join("; ");
const config = {
  outputFileTracingRoot: path.dirname(fileURLToPath(import.meta.url)),
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  images: {
    deviceSizes: [256, 384, 640, 768, 920, 1280, 1920],
    minimumCacheTTL: 86400,
  },
  devIndicators: false,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=()" },
          ...(!dev
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=31536000; includeSubDomains",
                },
              ]
            : []),
        ],
      },
    ];
  },
};
export default config;
