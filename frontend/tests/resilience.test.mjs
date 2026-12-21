import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizePhone, masked, digits, authCode } from "../src/lib/phone.ts";
import { fileError, trustedPreview } from "../src/lib/time.ts";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fixture.invalid";
process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.invalid/api/v1";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "isolated-test";
const { api, auth, resetSession } = await import("../src/lib/api.ts");
const fixture = { data: { session: { access_token: "fixture" } } };
const sdk = auth();
sdk.getSession = async () => fixture;
globalThis.window = new EventTarget();
globalThis.location = { origin: "https://site.invalid" };
globalThis.sessionStorage = { removeItem() {} };
Object.defineProperty(navigator, "onLine", { value: true, writable: true });
const reply = (status, body, headers) => async () =>
  new Response(body, { status, headers });
const ok = JSON.stringify({
  ok: true,
  data: { active_balance: 1 },
  meta: { request_id: "ok" },
  error: null,
});
const wallet = () => api("wallet", undefined);
test("Indian default, E.164, masking, paste and invalid inputs", () => {
  assert.equal(normalizePhone("90000 12345"), "+919000012345");
  assert.equal(normalizePhone("+44 (7700) 900-123"), "+447700900123");
  for (const bad of [
    "+91",
    "-",
    "91abc",
    "001",
    "+011122223333",
    "+919000012345678",
    "+1" + "2".repeat(15),
  ])
    assert.equal(normalizePhone(bad), "");
  assert.equal(masked("+919000012345"), "•••••• 2345");
  assert.equal(digits("1 2-34 56 7"), "123456");
});
test("OTP expiry, rate limit, transport and rejection", () => {
  for (const [e, key] of [
    [{ code: "otp_expired" }, "otpExpired"],
    [{ status: 429 }, "ERR_RATE_LIMITED"],
    [{ status: 503 }, "network"],
    [{ name: "AuthRetryableFetchError" }, "network"],
    [{ status: 400 }, "otp"],
  ])
    assert.equal(authCode(e, true), key);
  assert.equal(authCode({ status: 400 }), "otpSend");
});
test("JPEG, PNG and PDF signatures, evidence restrictions, spoofed MIME, size and empty files", async () => {
  const file = (arr, type) =>
    new File([Uint8Array.from(arr)], "example", { type });
  const pdf = file([37, 80, 68, 70, 45, 49], "application/pdf");
  assert.equal(await fileError(file([255, 216, 255, 224], "image/jpeg")), "");
  assert.equal(
    await fileError(file([137, 80, 78, 71, 13, 10, 26, 10], "image/png")),
    "",
  );
  assert.equal(await fileError(pdf, true), "");
  assert.equal(await fileError(pdf), "fileType");
  for (const f of [
    file([], "image/jpeg"),
    file([255, 216, 255], "image/png"),
    file([255], "application/pdf"),
    file([255], "image/svg+xml"),
  ])
    assert.equal(await fileError(f, true), "fileType");
  assert.equal(
    await fileError(
      new File([new Uint8Array(10485761)], "big", { type: "image/jpeg" }),
    ),
    "ERR_FILE_TOO_LARGE",
  );
});
test("signed preview origin restriction", () => {
  for (const v of [
    "javascript:alert(1)",
    "//invalid.example/",
    "https://fixture.invalid@example.org",
    "https://user@fixture.invalid",
  ])
    assert.equal(trustedPreview(v), "");
  assert.equal(trustedPreview("/example"), "https://site.invalid/example");
  assert.equal(
    trustedPreview("https://fixture.invalid/image"),
    "https://fixture.invalid/image",
  );
});
for (const [status, code] of Object.entries({
  400: "ERR_VALIDATION",
  401: "ERR_UNAUTHORIZED",
  403: "ERR_FORBIDDEN",
  404: "ERR_NOT_FOUND",
  409: "conflict",
  413: "ERR_FILE_TOO_LARGE",
  422: "ERR_VALIDATION",
  429: "ERR_RATE_LIMITED",
  500: "server",
  503: "server",
})) {
  test("HTTP " + status + " without JSON error body", async () => {
    resetSession();
    let expired = false;
    window.addEventListener("expired", () => (expired = true), { once: true });
    globalThis.fetch = reply(+status, "<html>private</html>", {
      "Retry-After": "30",
    });
    await assert.rejects(wallet(), { code });
    assert.equal(expired, +status === 401);
    if (+status === 429) {
      globalThis.fetch = reply(200, ok);
      await assert.rejects(wallet(), { code });
      assert.ok(await api("me", undefined));
    }
  });
}
test("malformed payloads and untrusted error fields", async () => {
  for (const payload of [
    "null",
    "{",
    JSON.stringify({ ok: true, data: [] }),
    JSON.stringify({ ok: false, meta: { request_id: { value: 1 } } }),
  ]) {
    globalThis.fetch = reply(200, payload);
    await assert.rejects(wallet(), { code: "invalid" });
  }
  globalThis.fetch = reply(
    400,
    JSON.stringify({
      ok: false,
      error: { code: "private", details: { fieldErrors: { private: [] } } },
      meta: { request_id: "unsafe id!" },
    }),
  );
  await assert.rejects(wallet(), {
    code: "ERR_VALIDATION",
    id: "",
    fields: [],
  });
});
test("offline and interrupted redemption or upload never replay", async () => {
  let requests = 0;
  globalThis.fetch = async () => {
    requests++;
    throw new TypeError("internal");
  };
  navigator.onLine = false;
  await assert.rejects(wallet(), { code: "offline" });
  navigator.onLine = true;
  await assert.rejects(api("redeem", { qr_payload: "fixture" }), {
    code: "network",
  });
  await assert.rejects(api("upload", new FormData()), { code: "network" });
  assert.equal(requests, 3);
});
test("45s deadline aborts a slow request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.fetch = async (_, o) =>
    new Promise((_, reject) =>
      o.signal.addEventListener("abort", () => reject(new Error())),
    );
  const request = wallet();
  await Promise.resolve();
  const check = assert.rejects(request, { code: "timeout" });
  t.mock.timers.tick(45000);
  await check;
});
test("account change invalidates pending session and in-flight response", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    resetSession();
    return new Response(ok);
  };
  const request = wallet();
  resetSession();
  await assert.rejects(request, { code: "timeout" });
  assert.equal(calls, 0);
  await assert.rejects(wallet(), { code: "timeout" });
  assert.equal(calls, 1);
});
test("multipart bearer and header handling, no redirects or cache", async () => {
  globalThis.fetch = async (url, o) => {
    assert.equal(url, "https://api.invalid/api/v1/menus/upload");
    assert.equal(o.headers.Authorization, "Bearer fixture");
    assert.equal(o.headers["Content-Type"], undefined);
    assert.equal(o.redirect, "error");
    assert.equal(o.cache, "no-store");
    assert.ok(o.body instanceof FormData);
    return new Response(ok);
  };
  await api("upload", new FormData());
});
