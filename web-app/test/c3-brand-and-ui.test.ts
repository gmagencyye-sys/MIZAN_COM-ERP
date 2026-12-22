import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getDictionary } from "../src/domain/i18n";
import { LayoutShell } from "../src/components/LayoutShell";
import { OverviewView } from "../src/components/OverviewView";
import { MizanBrandLogo } from "../src/components/ui/MizanBrandLogo";
import { createEmptyTenantContext } from "../src/domain/onlineOnlyGuard";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webAppRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(webAppRoot, "..");

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  assert.equal(clean.length, 6, `Invalid hex color: ${hex}`);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  const sig = buf.subarray(0, 8);
  assert.deepEqual(
    [...sig],
    [137, 80, 78, 71, 13, 10, 26, 10],
    `Invalid PNG header in ${filePath}`
  );
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

test("C3-Brand: Red & Gold Enterprise tokens pass WCAG 2.2 AA contrast verification", () => {
  const tokensPath = path.join(repoRoot, "docs/brand/brand-tokens.json");
  assert.ok(fs.existsSync(tokensPath), "brand-tokens.json must exist");
  const tokens = JSON.parse(fs.readFileSync(tokensPath, "utf8")) as {
    brand: { official_name: string; forbidden_legacy_names: string[] };
    palette: {
      light: Record<string, unknown>;
      dark: Record<string, unknown>;
    };
  };

  assert.equal(tokens.brand.official_name, "MIZANCOM ERP360");

  const light = tokens.palette.light as Record<string, string>;
  const dark = tokens.palette.dark as Record<string, string>;

  assert.equal(light.brand_primary, "#881C2D");
  assert.equal(light.gold_accent, "#F2C14E");
  assert.equal(dark.brand_primary, "#F06478");
  assert.equal(dark.gold_accent, "#F2C14E");

  assert.ok(contrastRatio(light.text_primary!, light.background!) >= 4.5);
  assert.ok(contrastRatio(light.text_secondary!, light.background!) >= 4.5);
  assert.ok(contrastRatio(light.brand_primary!, light.surface!) >= 4.5);
  assert.ok(contrastRatio(light.on_brand_primary!, light.brand_primary!) >= 4.5);
  assert.ok(contrastRatio(light.gold_accent!, light.brand_primary!) >= 4.5);
  assert.ok(contrastRatio(light.gold_text_on_light!, light.surface!) >= 4.5);

  assert.ok(contrastRatio(dark.text_primary!, dark.background!) >= 4.5);
  assert.ok(contrastRatio(dark.text_secondary!, dark.surface!) >= 4.5);
  assert.ok(contrastRatio(dark.brand_primary!, dark.surface!) >= 4.5);
  assert.ok(contrastRatio(dark.on_brand_primary!, dark.brand_primary!) >= 4.5);
  assert.ok(contrastRatio(dark.gold_text_on_dark!, dark.surface!) >= 4.5);
});

test("C3-Brand: SVG master assets and generated Web/Android PNG dimensions match specs", () => {
  const svgNames = [
    "logo-mark.svg",
    "logo-horizontal-light.svg",
    "logo-horizontal-dark.svg",
    "logo-stacked-light.svg",
    "logo-stacked-dark.svg",
    "logo-mono-light.svg",
    "logo-mono-dark.svg",
    "og-image.svg",
  ];
  for (const name of svgNames) {
    const docSvg = path.join(repoRoot, "docs/brand", name);
    const webSvg = path.join(webAppRoot, "public/brand", name);
    assert.ok(fs.existsSync(docSvg), `Missing docs/brand/${name}`);
    assert.ok(fs.existsSync(webSvg), `Missing web-app/public/brand/${name}`);
    const content = fs.readFileSync(webSvg, "utf8");
    assert.ok(content.includes("<svg"), `Invalid SVG in ${name}`);
  }

  assert.deepEqual(
    readPngDimensions(path.join(webAppRoot, "public/pwa-192x192.png")),
    { width: 192, height: 192 }
  );
  assert.deepEqual(
    readPngDimensions(path.join(webAppRoot, "public/pwa-512x512.png")),
    { width: 512, height: 512 }
  );
  assert.deepEqual(
    readPngDimensions(path.join(webAppRoot, "public/pwa-maskable-512x512.png")),
    { width: 512, height: 512 }
  );
  assert.deepEqual(
    readPngDimensions(path.join(webAppRoot, "public/apple-touch-icon.png")),
    { width: 180, height: 180 }
  );
  assert.deepEqual(
    readPngDimensions(path.join(webAppRoot, "public/og-image.png")),
    { width: 1200, height: 630 }
  );

  const mipmaps: Array<[string, number]> = [
    ["mipmap-mdpi", 48],
    ["mipmap-hdpi", 72],
    ["mipmap-xhdpi", 96],
    ["mipmap-xxhdpi", 144],
    ["mipmap-xxxhdpi", 192],
  ];
  for (const [dir, size] of mipmaps) {
    for (const file of ["ic_launcher.png", "ic_launcher_round.png"]) {
      const p = path.join(repoRoot, "app/src/main/res", dir, file);
      assert.ok(fs.existsSync(p), `Missing ${dir}/${file}`);
      assert.deepEqual(readPngDimensions(p), { width: size, height: size });
    }
  }
});

test("C3-Brand: Android adaptive VectorDrawables use valid vector tags only and include monochrome", () => {
  const vectorFiles = [
    "app/src/main/res/drawable/ic_launcher_background.xml",
    "app/src/main/res/drawable/ic_launcher_foreground.xml",
    "app/src/main/res/drawable/ic_launcher_monochrome.xml",
  ];
  for (const rel of vectorFiles) {
    const xml = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.ok(xml.includes("<vector"), `${rel} must contain <vector`);
    assert.ok(!xml.includes("<rect"), `${rel} must not contain SVG <rect`);
    assert.ok(!xml.includes("<circle"), `${rel} must not contain SVG <circle`);
    assert.ok(!xml.includes("<svg"), `${rel} must not contain <svg`);
  }

  for (const rel of [
    "app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml",
    "app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml",
  ]) {
    const xml = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.ok(xml.includes("<monochrome"), `${rel} must declare <monochrome>`);
  }
});

test("C3-UI: Web Brand Logo, LayoutShell, and OverviewView render MIZANCOM ERP360 without legacy brand labels in AR/EN", () => {
  const forbidden = [
    "MIZAN ERP",
    "Mizan ERP",
    "Mizan — ميزان",
    "ميزان ERP",
    "ميزان كوم",
    "Mizan Accounting",
    "ميزان المحاسبي",
  ];

  const logoHtml = renderToStaticMarkup(
    React.createElement(MizanBrandLogo, {
      variant: "horizontal",
      showTagline: true,
      tagline: getDictionary("ar").appSubtitle,
    })
  );
  assert.ok(logoHtml.includes("MIZANCOM ERP360"));

  for (const locale of ["ar", "en"] as const) {
    const dict = getDictionary(locale);
    assert.equal(dict.appTitle, "MIZANCOM ERP360");

    const overviewNode = React.createElement(OverviewView, {
      locale,
      dict,
      apiBaseUrl: "",
      authSession: {
        configured: true,
        signedIn: false,
        uid: null,
        email: null,
        displayName: null,
        emailVerified: false,
      },
      authError: null,
      authBusy: false,
      tenantContext: createEmptyTenantContext(),
      isSyncing: false,
      lastSyncMessage: null,
      onUpdateConfig: () => undefined,
      onSignInEmail: async () => undefined,
      onSignOut: async () => undefined,
      onTriggerSync: () => undefined,
      onNavigateSection: () => undefined,
    });

    const shellHtml = renderToStaticMarkup(
      React.createElement(
        LayoutShell,
        {
          locale,
          dict,
          darkMode: locale === "en",
          isOnline: true,
          canInstall: false,
          activeSection: "overview",
          tenantContext: createEmptyTenantContext(),
          onSelectSection: () => undefined,
          onToggleLocale: () => undefined,
          onToggleDarkMode: () => undefined,
          onInstallPwa: () => undefined,
          onWipeSession: () => undefined,
          children: overviewNode,
        }
      )
    );

    assert.ok(shellHtml.includes("MIZANCOM ERP360"));
    assert.ok(shellHtml.includes('data-testid="nav-overview"'));
    assert.ok(shellHtml.includes('data-testid="nav-settings"'));
    assert.ok(shellHtml.includes('data-testid="auth-submit-btn"'));
    assert.ok(shellHtml.includes("#881C2D"));
    assert.ok(shellHtml.includes("#F2C14E"));

    for (const term of forbidden) {
      assert.ok(!shellHtml.includes(term), `Forbidden legacy brand string "${term}" found in ${locale} SSR`);
    }
  }
});
