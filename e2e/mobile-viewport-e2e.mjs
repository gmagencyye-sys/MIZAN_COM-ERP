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

const NAV_SCREENS = [
  "nav-overview",
  "nav-commercial",
  "nav-inventory",
  "nav-batches",
  "nav-ledger",
  "nav-treasury",
  "nav-reports",
  "nav-onboarding",
  "nav-settings",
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

async function assertNoDuplicateTestIdsInDom(page, label) {
  const duplicates = await page.evaluate(() => {
    const counts = new Map();
    for (const el of document.querySelectorAll("[data-testid]")) {
      const id = el.getAttribute("data-testid");
      if (!id) continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return [...counts.entries()]
      .filter(([, count]) => count > 1)
      .map(([id, count]) => `${id} (x${count})`);
  });
  assert.deepEqual(duplicates, [], `${label}: duplicate data-testid in live DOM: ${duplicates.join(", ")}`);
}

async function assertNoHorizontalOverflow(page, label) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    overflow.scrollWidth <= overflow.innerWidth + 1,
    `${label}: horizontal overflow detected (${overflow.scrollWidth} > ${overflow.innerWidth})`
  );
}

async function assertVisibleControlsWithinBounds(page, viewportWidth, label) {
  const issues = await page.evaluate((vw) => {
    const bad = [];
    const controls = document.querySelectorAll(
      'header button, header select, main button, main input, main select, [data-testid="mobile-quick-bar"] button'
    );

    function findScrollContainer(element) {
      let cur = element.parentElement;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        const cs = window.getComputedStyle(cur);
        if (cs.overflowX === "auto" || cs.overflowX === "scroll") {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }

    for (const el of controls) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") continue;
      let rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const testId = el.getAttribute("data-testid") || el.tagName.toLowerCase();

      const scrollContainer = findScrollContainer(el);
      if (scrollContainer) {
        const scRect = scrollContainer.getBoundingClientRect();
        if (scRect.left < -2 || scRect.right > vw + 2) {
          bad.push(
            `scroll-container-out-of-bounds(${testId} in container: left=${Math.round(scRect.left)}, right=${Math.round(scRect.right)}, vw=${vw})`
          );
        } else {
          el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
          rect = el.getBoundingClientRect();
          if (rect.left < -2 || rect.right > vw + 2) {
            bad.push(
              `out-of-bounds(${testId}: left=${Math.round(rect.left)}, right=${Math.round(rect.right)}, vw=${vw})`
            );
          }
        }
      } else {
        if (rect.left < -2 || rect.right > vw + 2) {
          bad.push(
            `out-of-bounds(${testId}: left=${Math.round(rect.left)}, right=${Math.round(rect.right)}, vw=${vw})`
          );
        }
      }

      const isInputCheckOrRadio =
        el.tagName === "INPUT" && (el.type === "checkbox" || el.type === "radio" || el.type === "range");
      if (
        !isInputCheckOrRadio &&
        (el.getAttribute("data-testid")?.startsWith("mobile-") ||
          el.tagName === "BUTTON" ||
          el.tagName === "INPUT" ||
          el.tagName === "SELECT" ||
          el.getAttribute("role") === "button" ||
          el.getAttribute("role") === "tab" ||
          el.getAttribute("type") === "submit") &&
        rect.height < 44
      ) {
        bad.push(`small-touch(${testId}: height=${Math.round(rect.height)}px)`);
      }
    }
    return bad;
  }, viewportWidth);
  assert.deepEqual(issues, [], `${label}: control geometry issues: ${issues.join("; ")}`);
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

    await assertNoHorizontalOverflow(page, `${viewport.name} (${targetLocale}) initial`);
    await assertVisibleControlsWithinBounds(page, viewport.width, `${viewport.name} (${targetLocale}) initial`);

    if (viewport.width < 768) {
      await page.waitForSelector('[data-testid="mobile-quick-bar"]', { state: "visible", timeout: 5000 });
    }

    // Drawer tests apply on both 390x844 (mobile) and 768x1024 (tablet, < lg 1024px)
    const drawerPanel = page.locator('[data-testid="mobile-nav-panel"]');

    // 1. Open drawer, inspect edge alignment, body scroll lock, zero duplicate testIds, and 7 collapsible groups
    await page.click('[data-testid="mobile-menu-btn"]');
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

    await assertNoDuplicateTestIdsInDom(page, `${viewport.name} (${targetLocale}) open drawer`);

    const openBodyOverflow = await page.evaluate(() => window.getComputedStyle(document.body).overflow);
    assert.equal(
      openBodyOverflow,
      "hidden",
      `${viewport.name} (${targetLocale}): expected body overflow=hidden when drawer is open, got ${openBodyOverflow}`
    );

    // Verify all 7 collapsible sidebar groups can toggle
    const groupButtons = drawerPanel.locator('button[aria-expanded]');
    const groupCount = await groupButtons.count();
    assert.equal(groupCount, 7, `${viewport.name} (${targetLocale}): expected 7 collapsible sidebar groups, found ${groupCount}`);
    for (let i = 0; i < groupCount; i += 1) {
      const btn = groupButtons.nth(i);
      const before = await btn.getAttribute("aria-expanded");
      assert.equal(before, "true", `${viewport.name} (${targetLocale}) group[${i}] initial aria-expanded`);
      await btn.click();
      const collapsed = await btn.getAttribute("aria-expanded");
      assert.equal(collapsed, "false", `${viewport.name} (${targetLocale}) group[${i}] collapsed aria-expanded`);
      await btn.click();
      const expanded = await btn.getAttribute("aria-expanded");
      assert.equal(expanded, "true", `${viewport.name} (${targetLocale}) group[${i}] re-expanded aria-expanded`);
    }

    // 2. Close via Escape and verify body scroll lock restored
    await page.keyboard.press("Escape");
    await drawerPanel.waitFor({ state: "hidden", timeout: 5000 });
    const afterEscapeOverflow = await page.evaluate(() => window.getComputedStyle(document.body).overflow);
    assert.notEqual(afterEscapeOverflow, "hidden", `${viewport.name} (${targetLocale}): body overflow must unlock on Escape`);

    // 3. Reopen and close via backdrop click
    await page.click('[data-testid="mobile-menu-btn"]');
    await drawerPanel.waitFor({ state: "visible", timeout: 5000 });
    const backdropX = expectedDir === "rtl" ? 12 : viewport.width - 12;
    await page.mouse.click(backdropX, 200);
    await drawerPanel.waitFor({ state: "hidden", timeout: 5000 });

    // 4. Navigate across 9 key screens via drawer links and verify layout + overflow + unique testIds
    for (const navId of NAV_SCREENS) {
      await page.click('[data-testid="mobile-menu-btn"]');
      await drawerPanel.waitFor({ state: "visible", timeout: 5000 });
      await page.click(`[data-testid="mobile-drawer-${navId}"]`);
      await drawerPanel.waitFor({ state: "hidden", timeout: 5000 });

      const screenLabel = `${viewport.name} (${targetLocale}) -> ${navId}`;
      await assertNoHorizontalOverflow(page, screenLabel);
      await assertNoDuplicateTestIdsInDom(page, screenLabel);
      await assertVisibleControlsWithinBounds(page, viewport.width, screenLabel);

      if (navId === "nav-commercial") {
        const commercialTabs = page.locator('[data-testid="commercial-subtabs"] > button');
        assert.equal(
          await commercialTabs.count(),
          7,
          `${screenLabel}: expected exactly seven commercial sub-tabs (including E3 operations)`
        );

        for (let index = 0; index < 7; index += 1) {
          const tab = commercialTabs.nth(index);
          await tab.scrollIntoViewIfNeeded();
          const box = await tab.boundingBox();
          assert.ok(box, `${screenLabel}: commercial tab[${index}] must have a bounding box`);
          assert.ok(
            box.x >= -2 && box.x + box.width <= viewport.width + 2,
            `${screenLabel}: commercial tab[${index}] must stay inside viewport, box=${JSON.stringify(box)}`
          );
          assert.ok(
            box.height >= 44,
            `${screenLabel}: commercial tab[${index}] must be at least 44px high, height=${box.height}`
          );
          const label = (await tab.innerText()).trim();
          assert.ok(label.length > 0, `${screenLabel}: commercial tab[${index}] must have a localized label`);

          await tab.click();
          if (index === 4) {
            assert.ok(
              await page.locator('[data-testid="m13-recurring-workspace"]').isVisible(),
              `${screenLabel}: M13 workspace must render when its fifth tab is selected`
            );
          }
          if (index === 5) {
            assert.ok(
              await page.locator('[data-testid="e3-operational-workspace"]').isVisible(),
              `${screenLabel}: E3 operations workspace must render when its sixth tab is selected`
            );
          }
          const selectedClass = await tab.getAttribute("class");
          assert.ok(
            selectedClass?.includes("text-white"),
            `${screenLabel}: commercial tab[${index}] should become selected after click`
          );
        }

        await assertNoHorizontalOverflow(page, `${screenLabel} after selecting all seven commercial tabs`);
        await assertNoDuplicateTestIdsInDom(page, `${screenLabel} after selecting all seven commercial tabs`);
        await assertVisibleControlsWithinBounds(
          page,
          viewport.width,
          `${screenLabel} after selecting all seven commercial tabs`
        );
      }
    }

    // Theme toggle test (light & dark parity on mobile/tablet)
    await page.waitForSelector('[data-testid="theme-toggle-btn"]', { timeout: 5000 });
    const initialIsDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    await page.click('[data-testid="theme-toggle-btn"]');
    await page.waitForTimeout(100);
    const toggledIsDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    assert.equal(toggledIsDark, !initialIsDark, `${viewport.name} (${targetLocale}): theme toggle must flip .dark class`);
    await page.click('[data-testid="theme-toggle-btn"]');
    await page.waitForTimeout(100);
    const restoredIsDark = await page.evaluate(() => document.documentElement.classList.contains("dark"));
    assert.equal(restoredIsDark, initialIsDark, `${viewport.name} (${targetLocale}): theme toggle must restore initial theme`);

    assert.deepEqual(pageErrors, [], `${viewport.name} (${targetLocale}) page errors: ${pageErrors.join(" | ")}`);
    assert.deepEqual(consoleErrors, [], `${viewport.name} (${targetLocale}) console errors: ${consoleErrors.join(" | ")}`);
    console.log(`PASS ${viewport.name} [${targetLocale}/${expectedDir}] (light + dark)`);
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
    console.log("MOBILE_VIEWPORT_E2E=PASS (4/4 viewport-locale checks + light/dark + touch targets across 9 screens)");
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
