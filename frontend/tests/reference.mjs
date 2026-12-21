import { chromium } from "playwright";
const b = await chromium.launch({ channel: "chrome" });
try {
  for (const width of [1440, 390]) {
    const page = await b.newPage({
      viewport: { width, height: 950 },
      isMobile: width === 390,
    });
    try {
      const res = await page.goto("https://www.swiggy.com/", {
        timeout: 20000,
        waitUntil: "domcontentloaded",
      });
      console.log(width, res.status(), await page.title());
      await page.waitForTimeout(2200);
      await page.screenshot({
        path: "test-results/reference" + width + ".png",
      });
    } catch (e) {
      console.log(e.message);
    }
    await page.close();
  }
} finally {
  await b.close();
}
