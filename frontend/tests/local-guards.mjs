// Anonymous GET requests and one browser preflight. Never pass a user token here.
import { endpoints } from "../src/lib/api.ts";
const origin = "http://localhost:3000";
const base = "http://localhost:3001/api/v1";
const rows = [];
for (const [method, path] of Object.values(endpoints)) {
  if (method !== "GET") continue;
  const response = await fetch(
    base + path.replace(":id", "00000000-0000-4000-8000-000000000000"),
    {
      headers: { origin },
      redirect: "error",
      signal: AbortSignal.timeout(9000),
    },
  );
  const json = await response.json().catch(() => null);
  rows.push({
    path,
    status: response.status,
    authGuard: json?.ok === false && json?.error?.code === "ERR_UNAUTHORIZED",
    cors: response.headers.get("access-control-allow-origin") === origin,
  });
}
console.table(rows);
const opt = await fetch(base + "/me/profile", {
  method: "OPTIONS",
  headers: {
    origin,
    "Access-Control-Request-Method": "PATCH",
    "Access-Control-Request-Headers": "Authorization,Content-Type",
  },
  redirect: "error",
  signal: AbortSignal.timeout(5000),
});
const preflight =
  opt.status === 204 &&
  opt.headers.get("access-control-allow-origin") === origin &&
  opt.headers.get("access-control-allow-methods")?.includes("PATCH") &&
  ["authorization", "content-type"].every((k) =>
    opt.headers.get("access-control-allow-headers")?.toLowerCase().includes(k),
  );
console.log("PATCH preflight", opt.status, preflight);
if (!preflight || !rows.every((r) => r.authGuard && r.status === 401 && r.cors))
  process.exitCode = 1;
