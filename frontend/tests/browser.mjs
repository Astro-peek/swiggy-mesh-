import { chromium } from "playwright";
import { base, setup, calls } from "./mock.ts";
import assert from "node:assert/strict";
import fs from "node:fs";
import axe from "axe-core";
import { spawn } from "node:child_process";
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3100"],
  { stdio: "ignore" },
);
process.on("exit", () => server.kill());
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    if ((await fetch(base)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 150));
}
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-gpu"],
});
const issues = [],
  widths = [320, 360, 375, 390, 430, 768, 1024, 1280, 1440, 1920],
  stats = [];
const screens = "docs/screenshots/";
let page, c;
const button = (name) => page.getByRole("button", { name, exact: true });
const click = (name) => button(name).first().click();
const text = (name) => page.getByText(name, { exact: false }).first().waitFor();
const shot = async (name) => {
  await page.waitForTimeout(160);
  await page.screenshot({
    path: screens + name + ".png",
    fullPage: name === "landing-full",
    style:
      "dialog canvas{visibility:hidden!important} .pass:has(canvas){background:linear-gradient(white 22%,#ececee 22% 82%,white 82%)}",
    mask: [page.locator("input[name=otp]")],
    maskColor: "#ececee",
  });
};
async function account(role) {
  page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(5500);
  page.on("console", (msg) => {
    if (
      msg.type() === "error" &&
      /Content Security Policy|hydration|Minified React error/i.test(msg.text())
    )
      issues.push([role, "CSP or hydration", msg.text().slice(0, 100)]);
  });
  page.on("pageerror", (e) => {
    issues.push([role, e.message]);
    console.log(e.message);
  });
  c = await setup(page, role);
}
async function login(role) {
  await page.goto(base + "/login");
  await page.locator("input[type=tel]").fill("12x");
  assert.ok(await button("Send OTP").isDisabled());
  await page.locator("input[type=tel]").fill("+910000000000");
  await click("Send OTP");
  if (role === "student") {
    const otp = page.locator("[name=otp]");
    await otp.waitFor();
    assert.equal(c.registrationFlags.at(-1), false);
    await checkOTPWidths();
    await shot("otp-390");
    await accessibility("otp");
    await otp.fill("222222");
    await click("Verify OTP");
    await text("This code has expired");
    await otp.fill("115");
    await otp.press("Backspace");
    assert.equal(await otp.inputValue(), "11");
    await otp.fill("");
    await page.setViewportSize({ width: 1440, height: 920 });
    await shot("otp-1440");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.getByRole("button", { name: /Resend/ }).isDisabled());
    assert.ok(
      !(await page.locator("main").innerText()).includes("+910000000000"),
    );
    await otp.evaluate((el) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", "00 0-00 0");
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    assert.equal(await otp.inputValue(), "000000");
    await page.locator("[name=otp]").fill("000000");
    await click("Verify OTP");
    await text("Invalid or expired");
  }
  await page.locator("[name=otp]").fill("111111");
  await click("Verify OTP");
  await page.waitForURL("**/" + (role === "student" ? "discover" : role));
}
async function go(path) {
  await page.goto(base + "/" + path);
  await page.locator("h1").first().waitFor();
  await page.waitForTimeout(300);
}
async function checkOTPWidths() {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width > 700 ? 920 : 844 });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      );
      await Promise.all([...document.images].map((i) => i.decode()));
    });
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.images].every((i) => i.complete && i.naturalWidth > 0),
      ),
      "OTP at " + width,
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
}
async function accessibility(name) {
  await page.addScriptTag({ content: axe.source });
  const a11y = await page.evaluate(async () => {
    const r = await window.axe.run({
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
    });
    return r.violations.map((x) => [
      x.id,
      x.nodes.slice(0, 3).map((n) => n.target),
    ]);
  });
  if (a11y.length) issues.push([name, a11y]);
}
async function inspect(path) {
  await go(path);
  const name = path || "landing";
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /hackathon|prototype|supabase|\bMCP\b/i,
  );
  assert.equal(new URL(page.url()).pathname, "/" + path);
  for (const width of widths) {
    await page.setViewportSize({ width, height: width > 700 ? 920 : 844 });
    const problems = await page.evaluate(async () => {
      await document.fonts.ready;
      // Let Chrome select the new responsive srcset candidate before decoding it.
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      await Promise.all(
        [...document.images].map((i) => i.decode().catch(() => null)),
      );
      return [
        document.documentElement.scrollWidth - innerWidth,
        [...document.images].filter((i) => !i.complete || !i.naturalWidth)
          .length,
      ];
    });
    if (problems.some((x) => x > 0)) issues.push([name, width, problems]);
    if (
      width === 390 ||
      (width === 1440 &&
        ["landing", "ops", "partner", "discover", "login", "signup"].includes(
          name,
        ))
    )
      await shot(name + "-" + width);
    if (width === 1440 && !path) await shot("landing-full");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await accessibility(name);
  await page.locator("header button[lang=hi]").first().click();
  await page.waitForSelector("html[lang=hi]");
  await page.setViewportSize({ width: 320, height: 740 });
  if (
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  )
    issues.push([name, "Hindi 320 overflow"]);
  if (!path || path === "login" || path === "signup") await shot(name + "-hi");
  await page.waitForTimeout(120);
  await page.locator("header button[lang=en]").first().click();
  await page.waitForSelector("html[lang=en]");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(100);
  stats.push([
    name,
    await page.evaluate(() =>
      Math.round(
        performance.getEntriesByType("navigation")[0].domContentLoadedEventEnd,
      ),
    ),
  ]);
  console.log("inspected", name, JSON.stringify(issues.at(-1) || []));
}
try {
  await account("student");
  // The baseline is a synthetic capture. Also withhold its QR area from shared evidence.
  const previous = screens + "before/qr.png";
  if (
    fs.existsSync(previous) &&
    !fs.existsSync("test-results/qr-original.png")
  ) {
    fs.mkdirSync("test-results", { recursive: true });
    fs.copyFileSync(previous, "test-results/qr-original.png");
    const maskPage = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    const data = fs.readFileSync(previous).toString("base64");
    await maskPage.setContent(
      '<style>body{margin:0}span{position:absolute;inset:296px 44px 245px;background:#ececee}</style><img width="390" src="data:image/png;base64,' +
        data +
        '"><span></span>',
    );
    await maskPage.screenshot({ path: previous });
    await maskPage.close();
  }
  const headers = (await fetch(base)).headers;
  assert.match(
    headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  assert.equal(headers.get("x-frame-options"), "DENY");
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("referrer-policy"), "no-referrer");
  assert.equal(
    headers.get("permissions-policy"),
    "camera=(self), microphone=()",
  );
  const missing = await page.goto(base + "/page-missing");
  assert.equal(missing.status(), 404);
  await text("Page not found");
  await page.goto(base + "/login?demo=1");
  await page.locator("input[type=tel]").waitFor();
  assert.equal(await page.locator("select").count(), 0);
  await inspect("");
  const landingText = await page.locator("body").innerText();
  assert.doesNotMatch(landingText, /hackathon|prototype/i);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForSelector("[data-motion=active]");
  await page.locator("#how").scrollIntoViewIfNeeded();
  await page.waitForFunction(() =>
    document.querySelector(".platter").style.transform.includes("translate"),
  );
  await page.waitForTimeout(600);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForSelector("[data-motion=active]", { state: "detached" });
  const quick = page.locator(".quickfind input");
  assert.ok((await quick.boundingBox()).width > 120);
  await quick.fill("paneer");
  await quick.press("Enter");
  await page.waitForURL("**/login?**");
  assert.equal(
    new URL(page.url()).searchParams.get("next"),
    "/discover?q=paneer",
  );
  await inspect("signup");
  const signupText = await page.locator("body").innerText();
  assert.doesNotMatch(signupText, /hackathon|prototype/i);
  await page.locator("input[type=tel]").fill("9000012345");
  assert.ok(await button("Send OTP").isDisabled());
  await page.locator("input[type=checkbox]").check();
  assert.ok(!(await button("Send OTP").isDisabled()));
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.waitForURL("**/login");
  await inspect("login");
  const loginText = await page.locator("body").innerText();
  assert.doesNotMatch(loginText, /hackathon|prototype/i);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await click("Help");
  await page.waitForSelector("dialog[open]");
  await page.waitForFunction(
    () => document.querySelector("dialog > div").getAnimations().length > 0,
  );
  await page.keyboard.press("Escape");
  await page.waitForSelector("dialog", { state: "detached" });
  assert.equal(
    await page.evaluate(() => document.activeElement.innerText.trim()),
    "Help",
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  const tel = page.locator("input[type=tel]");
  await tel.fill("90000 12345");
  c.authIssue = "reject";
  await click("Send OTP");
  await text("Could not send");
  c.authIssue = "";
  await page.context().setOffline(true);
  await click("Send OTP");
  await text("You are offline");
  await page.context().setOffline(false);
  assert.equal(await tel.inputValue(), "90000 12345");
  await page.waitForFunction(() => navigator.onLine);
  await page.goto(base + "/ops");
  await page.waitForURL("**/login?**");
  await login("student");
  await page.goto(base + "/ops");
  await page.waitForURL("**/discover");
  await page.goto(base + "/partner");
  await page.waitForURL("**/discover");
  for (const path of [
    "onboarding",
    "discover",
    "scan",
    "subscriptions",
    "games",
    "wallet",
    "support",
    "profile",
  ])
    await inspect(path);
  await page.locator("header button").first().click();
  await page.waitForSelector("html[lang=hi]");
  await shot("hindi");
  await page.reload();
  await page.waitForSelector("html[lang=hi]");
  await text("प्रोफ़ाइल");
  await page.locator("header button").first().click();
  await page.waitForSelector("html[lang=en]");
  await click("Save preferences");
  await text("Saved");
  await go("onboarding");
  await click("Continue");
  await shot("onboarding-2");
  await click("Continue");
  await shot("onboarding-3");
  await accessibility("diet");
  await click("Back");
  assert.equal(await page.locator("[name=dob]").inputValue(), "2003-01-01");
  await click("Continue");
  await click("Save preferences");
  await page.waitForURL("**/discover");
  await go("discover");
  await click("Next dishes");
  await text("Compare monthly savings");
  await click("Pause carousel");
  await page.getByRole("button", { name: "Resume carousel" }).waitFor();
  await click("Order now");
  await accessibility("order");
  await shot("order-review");
  c.code = "ERR_VALIDATION";
  await click("Confirm order");
  await text("Check your entries");
  await button("Confirm order").evaluate((b) => {
    b.click();
    b.click();
  });
  await text("Confirmed");
  assert.equal(c.attempts.length, 2);
  assert.equal(c.attempts[0], c.attempts[1]);
  assert.ok(c.bodies["POST /orders/checkout"].items[0].campus_menu_item_id);
  await go("scan");
  await click("Enter manually");
  await page.locator("input").nth(0).fill("Test mess");
  await page.locator("input").nth(1).fill("Dosa");
  await click("Confirm & publish to campus");
  await page.waitForURL("**/discover");
  await go("scan");
  await page.locator("input").first().fill("Test mess");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles("public/brand/swiggy-logo.png");
  await page.locator("img.photo").waitFor();
  await click("Remove file");
  const fileInput = page.locator("input[type=file]").first();
  await fileInput.setInputFiles({
    name: "invalid.png",
    mimeType: "image/png",
    buffer: Buffer.from("wrong"),
  });
  await text("Choose a supported file");
  await fileInput.setInputFiles("public/brand/swiggy-logo.png");
  c.slowUpload = true;
  await click("Extract dishes");
  await text("Uploading and extracting");
  await click("Remove file");
  c.slowUpload = false;
  await fileInput.setInputFiles("public/brand/swiggy-logo.png");
  c.rejectUpload = true;
  await click("Extract dishes");
  await text("Files must be");
  c.rejectUpload = false;
  await click("Extract dishes");
  await text("Dish name");
  await click("Refresh preview");
  await click("Confirm & publish to campus");
  await page.waitForURL("**/discover");
  await go("subscriptions");
  await click("Show meal QR");
  await page.waitForSelector("canvas");
  await page.waitForTimeout(500);
  await shot("qr");
  await accessibility("qr");
  assert.equal(await page.locator("canvas").evaluate((x) => x.width), 640);
  const syntheticPass = await page
    .locator("canvas")
    .evaluate((element) => element.toDataURL());
  await click("Close");
  c.expired = true;
  await click("Show meal QR");
  await text("Expired · regenerate");
  await click("Close");
  c.expired = false;
  await page.reload();
  await text("Show meal QR");
  assert.equal(await page.locator("canvas").count(), 0);
  await click("Pause tomorrow’s meal");
  await text("Paused for");
  await click("Cancel plan");
  await page.locator("input[name=reason]").fill("isolated test");
  await click("Confirm cancellation");
  await text("Choose plan");
  c.payment = "invalid";
  await button("Choose plan").first().click();
  await click("Pay in sandbox");
  await text("Sandbox unavailable");
  await click("Close");
  c.payment = "script";
  await button("Choose plan").last().click();
  await click("Pay in sandbox");
  await text("Could not load checkout");
  c.payment = "dismiss";
  await page.evaluate(() => (window.failPayment = true));
  await click("Pay in sandbox");
  await text("Payment failed");
  await page.evaluate(() => (window.failPayment = false));
  await click("Pay in sandbox");
  await text("Checkout closed");
  await click("Pay in sandbox");
  await text("Waiting for plan");
  assert.equal(c.checkoutAttempts, 2);
  assert.equal(c.bodies["POST /subscriptions/checkout"].plan_code, "group_20");
  c.active = true;
  await text("Show meal QR");
  await go("wallet");
  await click("Preview discount");
  await page.getByText("₹20", { exact: true }).waitFor();
  await go("support");
  await page.locator("select").first().selectOption({ index: 1 });
  await click("Claim late delivery coins");
  await text("+100");
  await page
    .locator("input[type=file]")
    .setInputFiles(Array(4).fill("public/brand/swiggy-logo.png"));
  await text("Maximum three photos");
  await page
    .locator("input[type=file]")
    .setInputFiles("public/brand/swiggy-logo.png");
  async function send(value) {
    await page.locator("textarea").fill(value);
    await click("Send");
  }
  await page.locator("details.claim summary").click();
  await page.locator(".claim input[type=checkbox]").first().check();
  await page.locator("[name=claim_amount]").fill("20");
  await send("missing");
  await text("Refund approved");
  assert.deepEqual(
    c.bodies["POST /support/tickets/:id/messages"].claimed_item_names,
    ["Paneer Thali"],
  );
  assert.equal(
    c.bodies["POST /support/tickets/:id/messages"].claim_amount_inr,
    20,
  );
  await shot("claim-result");
  c.decision = "ESCALATE";
  await send("help");
  await text("Sent to a support specialist");
  await send("safety");
  await page.locator('[href="tel:112"]').waitFor();
  await shot("safety");
  await click("New ticket");
  c.fallback = true;
  await send("service down");
  await click("Send to specialist");
  await text("Sent to a support specialist");
  c.fallback = false;
  await go("games");
  const start = Date.now();
  await page.getByRole("button", { name: /This or That/ }).click();
  await button("Dosa").waitFor();
  console.log("mock game start ms", Date.now() - start);
  for (let i = 0; i < 10; i++) await click("Dosa");
  await click("Claim coins");
  await text("Add paneer?");
  await click("Add");
  await text("Saved");
  assert.equal(Object.keys(c.bodies["POST /games/submit"].answers).length, 10);
  await go("games");
  await page.getByRole("button", { name: /Food Trivia/ }).click();
  await page.locator("select").selectOption("relaxed");
  for (let i = 0; i < 5; i++) await click("Dosa");
  await click("Claim coins");
  await text("Add paneer?");
  c.profile.is_adult_verified = false;
  c.practice = true;
  await go("games");
  await page.getByRole("button", { name: /Memory Match/ }).click();
  await page.locator("select").selectOption("off");
  const board = page.locator(".board button"),
    seen = new Map();
  for (let i = 0; i < 12; i += 2) {
    for (const j of [i, i + 1]) {
      await board.nth(j).click();
      const label = await board.nth(j).innerText();
      if (!seen.has(label)) seen.set(label, []);
      seen.get(label).push(j);
    }
    await page.waitForTimeout(710);
  }
  for (const [i, j] of seen.values()) {
    if (await board.nth(i).isDisabled()) continue;
    await board.nth(i).click();
    await board.nth(j).click();
  }
  await click("Finish");
  await text("Balance");
  assert.equal(c.bodies["POST /games/submit"].answers.matched_pairs.length, 6);
  assert.equal(await button("Add").count(), 0);
  c.nudge = true;
  c.source = "swiggy_mcp";
  await go("discover");
  await text("Live restaurant menu");
  assert.equal(c.source, "swiggy_mcp");
  assert.equal(await page.getByText(/Apply offer/).count(), 0);
  if (await page.locator("dialog").count()) await page.keyboard.press("Escape");
  c.empty = true;
  await go("discover");
  await text("Nothing to show yet");
  c.empty = false;
  c.fallback = true;
  await go("scan");
  await page.locator("input").first().fill("Mock");
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "file.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-test"),
    });
  await click("Extract dishes");
  await text("AI unavailable");
  await text("Dish name");
  c.fallback = false;
  c.late = true;
  await go("subscriptions");
  await text("Pause by 8 PM");
  c.late = false;
  c.limit = true;
  await go("subscriptions");
  await text("Plan pause limit");
  c.reason = "ERR_INSUFFICIENT_COINS";
  await go("wallet");
  await click("Preview discount");
  await text("Insufficient coins");
  c.reason = "ERR_REDEMPTION_LIMIT_REACHED";
  await click("Preview discount");
  await text("Weekly redemption limit");
  await go("profile");
  await click("Delete my data");
  await page.locator("dialog button.destructive").click();
  await page.waitForURL("**/login**");
  await account("partner");
  await login("partner");
  await inspect("partner");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("denied", "NotAllowedError");
    };
  });
  await click("Scan QR");
  await text("Camera unavailable");
  await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 640;
    const ctx = canvas.getContext("2d");
    const draw = () => {
      ctx.drawImage(img, 0, 0, 640, 640);
    };
    draw();
    const timer = setInterval(draw, 80);
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(15);
      window.mockTrack = stream.getVideoTracks()[0];
      return stream;
    };
    window.stopMockFrames = () => clearInterval(timer);
  }, syntheticPass);
  await click("Scan QR");
  await text("MEAL REDEEMED");
  await page.waitForFunction(
    () => window.mockTrack.readyState === "ended",
    null,
    { timeout: 3000 },
  );
  await page.evaluate(() => window.stopMockFrames());
  console.log(
    "QR canvas decoded using synthetic camera, stopped track verified",
  );
  async function redeem(token) {
    await page.locator("input[name=token]").fill(token);
    await click("Redeem meal");
  }
  await text("Remaining 13");
  await redeem(c.token);
  await text("Already redeemed");
  await redeem("expired-test");
  await text("QR expired");
  await redeem("invalid-test");
  await text("We could not find");
  await page.route("**/partner/redeem-qr", (route) => route.abort());
  await redeem("interrupted-test");
  await text("Result unknown");
  await page.unroute("**/partner/redeem-qr");
  await account("student");
  await login("student");
  await text("Paneer Thali");
  c.code = "ERR_UNAUTHORIZED";
  await page.goto(base + "/wallet");
  await page.waitForURL("**/login**");
  await text("Session expired");
  await account("ops");
  await login("ops");
  await inspect("ops");
  await page.locator("input[type=checkbox]").first().click();
  await click("Apply changes");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page.locator("input[name=holdout_percentage]").fill("25");
  await click("Review changes");
  assert.equal(await page.locator("dialog").count(), 0);
  await page.locator("summary").first().click();
  await text("Missing item");
  await page.locator("input[name=limit]").fill("12");
  await click("Filter");
  await account("student");
  await login("student");
  c.active = false;
  await go("subscriptions");
  await button("Choose plan").last().click();
  await page.locator("input[name=code]").fill("DEMO-GROUP");
  await page.evaluate(() => (window.dismissed = true));
  await click("Pay in sandbox");
  await text("Waiting for plan");
  c.interruptActive = true;
  await text("Activation still pending");
  c.interruptActive = false;
  await page.reload();
  await text("Activation still pending");
  assert.equal(
    c.bodies["POST /subscriptions/checkout"].group_invite_code,
    "DEMO-GROUP",
  );
  assert.ok(await button("Choose plan").first().isDisabled());
  await click("Refresh");
  await text("Activation still pending");
  assert.equal(c.checkoutAttempts, 1);
  c.active = true;
  await click("Refresh");
  await text("Show meal QR");
  await go("profile");
  await click("Sign out");
  await page.waitForURL("**/login**");
  await page.locator("input[type=tel]").fill("9000012345");
  c.authIssue = "rate";
  await click("Send OTP");
  await text("Please wait");
  assert.ok(await button("Send OTP").isDisabled());
  await account("student");
  c.firstLogin = true;
  await page.goto(
    base + "/login?next=" + encodeURIComponent("https://elsewhere.invalid"),
  );
  await page.locator("input[type=tel]").fill("9000012345");
  await click("Send OTP");
  await click("Edit number");
  assert.ok(await button("Send OTP").isDisabled());
  await page.reload();
  await page.locator("input[type=tel]").fill("9000012345");
  await text("Resend");
  assert.ok(await button("Send OTP").isDisabled());
  await account("student");
  c.firstLogin = true;
  await page.goto(
    base + "/login?next=" + encodeURIComponent("https://elsewhere.invalid"),
  );
  await page.locator("input[type=tel]").fill("9000012345");
  await click("Send OTP");
  await page.locator("[name=otp]").fill("111111");
  await click("Verify OTP");
  await page.waitForURL("**/onboarding");
  await click("Continue");
  await click("Continue");
  await click("Save preferences");
  assert.equal(c.firstLogin, true);
  await page.locator("input[type=checkbox][required]").check();
  await click("Save preferences");
  await page.waitForURL("**/discover");
  await text("Your meal preferences are saved");
  assert.equal(c.firstLogin, false);
  await account("student");
  c.firstLogin = true;
  await page.goto(base + "/signup?next=%2Fwallet");
  await page.locator("input[type=tel]").fill("9000012345");
  assert.ok(await button("Send OTP").isDisabled());
  await page.locator("input[type=checkbox]").check();
  await click("Send OTP");
  await page.locator("[name=otp]").waitFor();
  assert.deepEqual(c.registrationFlags, [true]);
  await checkOTPWidths();
  await shot("signup-otp");
  await accessibility("signup-otp");
  await page.locator("[name=otp]").fill("111111");
  await click("Verify OTP");
  await page.waitForURL("**/onboarding");
  await click("Continue");
  await click("Continue");
  await page.locator("input[type=checkbox][required]").check();
  await click("Save preferences");
  await page.waitForURL("**/discover");
  await account("student");
  await page.goto(base + "/login?next=%2Fwallet");
  await page.locator(".authSwitch a").click();
  await page.waitForURL("**/signup?**");
  assert.equal(new URL(page.url()).searchParams.get("next"), "/wallet");
  await page.locator("input[type=tel]").fill("9000012345");
  await page.locator("input[type=checkbox]").check();
  await click("Send OTP");
  await page.locator("[name=otp]").fill("111111");
  await click("Verify OTP");
  await page.waitForURL("**/wallet");
  console.log("operations", calls.size);
  assert.equal(calls.size, 33);
} catch (error) {
  console.error(
    error.message,
    (await page.locator("body").innerText()).slice(0, 700),
  );
  issues.push(["failure", error.message]);
  process.exitCode = 1;
} finally {
  console.log(JSON.stringify({ issues, stats, calls: [...calls] }));
  fs.writeFileSync(
    "test-results.json",
    JSON.stringify({ issues, stats, calls: [...calls] }),
  );
  await browser.close();
  server.kill();
  server.unref();
  if (issues.length) process.exitCode = 1;
}
