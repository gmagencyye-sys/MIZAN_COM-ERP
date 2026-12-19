/**
 * MIZAN ERP — Standalone Mobile & Tablet Viewport E2E Verification Script (UX-07)
 *
 * Tests 390x844 (mobile) and 768x1024 (tablet) in BOTH Arabic (RTL) and English (LTR).
 * Uses either process.env.BASE_URL or serves web-app/dist on an ephemeral localhost port.
 * Fails cleanly with STATUS: BLOCKED if Playwright/Chromium is unavailable locally.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const VIEWPORTS = [
  { name: "mobile-390x844", width: 390, height: 844, isMobile: true },
  { name: "tablet-768x1024", width: 768, height: 1024, isMobile: false },
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function startStaticServer(distDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      let filePath = path.join(distDir, reqUrl.pathname === "/" ? "index.html" : reqUrl.pathname);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function loadChromium() {
  try {
    const pw = await import("playwright");
    return pw.chromium;
  } catch (err) {
    console.error("STATUS: BLOCKED — Playwright module is not installed locally.");
    console.error(String(err?.message || err));
    process.exit(2);
  }
}

async function verifyViewport(browser, baseUrl, viewport, targetLocale) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: viewport.isMobile,
    hasTouch: viewport.isMobile,
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err?.message || err));
  });

  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector('[data-testid="locale-toggle-btn"]', { timeout: 15000 });

    const expectedDir = targetLocale === "ar" ? "rtl" : "ltr";
    const currentDir = await page.evaluate(
      () => document.documentElement.getAttribute("dir") || document.documentElement.dir
    );

    if (currentDir !== expectedDir) {
      await page.click('[data-testid="locale-toggle-btn"]');
      await page.waitForTimeout(250);
    }

    const activeDir = await page.evaluate(
      () => document.documentElement.getAttribute("dir") || document.documentElement.dir
    );
    assert.equal(activeDir, expectedDir, `${viewport.name} (${targetLocale}): expected dir=${expectedDir}, got ${activeDir}`);

    // Horizontal overflow check
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(
      overflow.scrollWidth <= overflow.innerWidth + 1,
      `${viewport.name} (${targetLocale}): horizontal overflow detected (${overflow.scrollWidth} > ${overflow.innerWidth})`
    );

    if (viewport.width < 768) {
      // Mobile bottom quick bar visible
      await page.waitForSelector('[data-testid="mobile-quick-bar"]', { state: "visible", timeout: 5000 });

      // Touch target height check on primary buttons/inputs
      const smallTargets = await page.evaluate(() => {
        const selectors = [
          '[data-testid="mobile-menu-btn"]',
          '[data-testid="mobile-quick-overview"]',
          '[data-testid="mobile-quick-sales"]',
          '[data-testid="mobile-quick-ledger"]',
          '[data-testid="mobile-quick-notifications"]',
          '[data-testid="mobile-quick-menu"]',
        ];
        const bad = [];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (rect.height < 40) {
            bad.push(`${sel}=${Math.round(rect.height)}px`);
          }
        }
        return bad;
      });
      assert.deepEqual(smallTargets, [], `${viewport.name} (${targetLocale}): touch targets < 40px: ${smallTargets.join(", ")}`);

      // Drawer opens from right in RTL, left in LTR
      await page.click('[data-testid="mobile-menu-btn"]');
      const drawerPanel = page.locator('[data-testid="mobile-nav-panel"]');
      await drawerPanel.waitFor({ state: "visible", timeout: 5000 });

      const panelBox = await drawerPanel.boundingBox();
      assert.ok(panelBox, `${viewport.name} (${targetLocale}): drawer boundingBox missing`);
      if (expectedDir === "rtl") {
        assert.ok(
          panelBox.x + panelBox.width >= viewport.width - 2,
          `${viewport.name} (RTL): expected drawer anchored to right edge, box=${JSON.stringify(panelBox)}`
        );
      } else {
        assert.ok(
          panelBox.x <= 2,
          `${viewport.name} (LTR): expected drawer anchored to left edge, box=${JSON.stringify(panelBox)}`
        );
      }

      // Close via Escape
      await page.keyboard.press("Escape");
      await drawerPanel.waitFor({ state: "hidden", timeout: 5000 });

      // Reopen and close via backdrop
      await page.click('[data-testid="mobile-menu-btn"]');
      await drawerPanel.waitFor({ state: "visible", timeout: 5000 });
      const backdropX = expectedDir === "rtl" ? 12 : viewport.width - 12;
      await page.mouse.click(backdropX, 200);
      await drawerPanel.waitFor({ state: "hidden", timeout: 5000 });

      // Navigate via drawer link and ensure drawer closes + no overflow
      await page.click('[data-testid="mobile-menu-btn"]');
      await drawerPanel.waitFor({ state: "visible", timeout: 5000 });
      await page.click('[data-testid="mobile-drawer-nav-ledger"]');
      await drawerPanel.waitFor({ state: "hidden", timeout: 5000 });

      const navOverflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert.ok(
        navOverflow.scrollWidth <= navOverflow.innerWidth + 1,
        `${viewport.name} (${targetLocale}) ledger view overflow (${navOverflow.scrollWidth} > ${navOverflow.innerWidth})`
      );
    }

    assert.deepEqual(pageErrors, [], `${viewport.name} (${targetLocale}) page errors: ${pageErrors.join(" | ")}`);
    assert.deepEqual(consoleErrors, [], `${viewport.name} (${targetLocale}) console errors: ${consoleErrors.join(" | ")}`);
    console.log(`PASS ${viewport.name} [${targetLocale}/${expectedDir}]`);
  } finally {
    await context.close();
  }
}

async function main() {
  const chromium = await loadChromium();
  const externalBaseUrl = process.env.BASE_URL?.trim();
  let server = null;
  let baseUrl = externalBaseUrl;

  if (!baseUrl) {
    const distDir = path.resolve(process.cwd(), "web-app/dist");
    if (!fs.existsSync(path.join(distDir, "index.html"))) {
      console.error(`STATUS: BLOCKED — web-app/dist/index.html not found at ${distDir}. Run npm --prefix web-app run build first.`);
      process.exit(2);
    }
    const started = await startStaticServer(distDir);
    server = started.server;
    baseUrl = started.baseUrl;
  }

  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    for (const viewport of VIEWPORTS) {
      for (const locale of ["ar", "en"]) {
        await verifyViewport(browser, baseUrl, viewport, locale);
      }
    }
    console.log("MOBILE_VIEWPORT_E2E=PASS (4/4 viewport-locale checks)");
  } catch (err) {
    const msg = String(err?.message || err);
    if (/Executable doesn't exist|browserType\.launch/i.test(msg)) {
      console.error("STATUS: BLOCKED — Chromium executable is unavailable locally.");
      console.error(msg);
      process.exit(2);
    }
    console.error("MOBILE_VIEWPORT_E2E=FAIL:", msg);
    process.exit(1);
  } finally {
    if (browser) await browser.close();
    if (server) server.close();
  }
}

main();
