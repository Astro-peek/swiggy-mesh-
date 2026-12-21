import test from "node:test";
import assert from "node:assert/strict";
import {
  day,
  countdown,
  validFile,
  destination,
  tags,
} from "../src/lib/time.ts";
import { endpoints } from "../src/lib/api.ts";
import { readFileSync, readdirSync } from "node:fs";
const read = (f) => readFileSync(f, "utf8");
test("IST day rolls over at 18:30 UTC", () => {
  assert.equal(day(0, Date.parse("2026-01-31T18:29:59Z")), "2026-01-31");
  assert.equal(day(0, Date.parse("2026-01-31T18:30:00Z")), "2026-02-01");
});
test("expiry is clamped", () => {
  assert.equal(
    countdown("2026-01-31T18:30Z", Date.parse("2026-01-31T18:31Z")),
    "00:00:00",
  );
});
test("file policy", () => {
  for (const type of ["image/jpeg", "image/png"])
    assert.equal(validFile({ type, size: 1024 }), "");
  const pdf = { type: "application/pdf", size: 10 * 1024 * 1024 };
  assert.equal(validFile(pdf, true), "");
  assert.equal(validFile(pdf), "fileType");
  assert.equal(
    validFile({ ...pdf, size: pdf.size + 1 }, true),
    "ERR_FILE_TOO_LARGE",
  );
  assert.equal(
    validFile({ type: "image/svg+xml", size: 27 }, true),
    "fileType",
  );
});
test("role destinations and open redirect rejection", () => {
  for (const x of ["//elsewhere", "/ops", "https://example.org", "/partner"])
    assert.equal(destination("student", true, x), "/discover");
  assert.equal(destination("partner", true, "/ops"), "/partner");
  assert.equal(destination("ops", false, ""), "/ops");
  assert.equal(destination("student", false, "/scan"), "/onboarding");
  assert.equal(destination("student", true, "/scan"), "/scan");
});
test("comma lists", () =>
  assert.deepEqual(tags(" milk, , peanuts "), ["milk", "peanuts"]));
test("complete locale keys and errors", () => {
  const en = JSON.parse(read("src/i18n/en.json")),
    hi = JSON.parse(read("src/i18n/hi.json"));
  assert.deepEqual(Object.keys(en), Object.keys(hi));
  const codes = read("src/types/api.ts").match(/ERR_[A-Z_]+/g);
  assert.equal(new Set(codes).size, 21);
  for (const code of codes) assert.ok(en[code] && hi[code]);
});
test("frozen DTOs and every method/path match handlers", () => {
  assert.equal(read("src/types/api.ts"), read("../backend/src/types/api.ts"));
  const root = "../backend/src/app/api/v1/";
  const routes = readdirSync(root, { recursive: true })
    .filter((x) => x.endsWith("route.ts"))
    .flatMap((x) =>
      [
        ...read(root + x).matchAll(
          /export async function (GET|PUT|POST|PATCH|DELETE)/g,
        ),
      ].map(
        (m) =>
          m[1] +
          " /" +
          x
            .replaceAll("\\", "/")
            .replace("/route.ts", "")
            .replace(/\[.*?\]/, ":id"),
      ),
    );
  assert.equal(routes.length, 38);
  assert.deepEqual(
    Object.values(endpoints)
      .map((x) => x.join(" "))
      .sort(),
    routes
      .filter((x) => !x.includes("webhooks") && !x.includes("/cron/"))
      .sort(),
  );
});
test("no service credentials or direct DB access in app", () => {
  for (const file of readdirSync("src", { recursive: true }).filter((f) =>
    /\.tsx?$/.test(f),
  ))
    assert.doesNotMatch(
      read("src/" + file),
      /\.rpc\(|\.from\(['"]|SERVICE_ROLE_KEY|GEMINI_API_KEY|QR_HMAC_SECRET|RAZORPAY_KEY_SECRET/,
    );
});
test("student DTOs never expose holdout_group, risk_flag, or rule_version", () => {
  const types = read("src/types/api.ts");
  const profileBlock = types.match(/export interface ProfileDTO \{[\s\S]*?\}/)?.[0] || "";
  const refundBlock = types.match(/export interface RefundDecisionDTO \{[\s\S]*?\}/)?.[0] || "";
  assert.doesNotMatch(profileBlock, /holdout_group|risk_flag/);
  assert.doesNotMatch(refundBlock, /rule_version/);
});
