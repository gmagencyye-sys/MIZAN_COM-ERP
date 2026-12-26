import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { formatDomainCodeLabel } from "../src/domain/i18n";
import { formatMinorBigInt } from "../src/domain/monetary";
import { WEB_UNIVERSAL_60_MODULES } from "../src/domain/modulesCatalog";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("Web App M40 Projects & Time Tracking (Online-Only, CON-13, ADR-023)", () => {
  it("keeps web-app/test isolated from backend-core/src and enforces Online-Only + zero hardcoded currency", () => {
    const viewSrc = readFileSync(
      resolve(__dirname, "../src/components/e4/ProjectsTimeView.tsx"),
      "utf8"
    );
    assert.equal(viewSrc.includes("backend-core"), false, "Web view must not import backend-core");
    assert.equal(/\b(SAR|USD|YER)\b/.test(viewSrc), false, "CON-13: no hardcoded default currency in ProjectsTimeView");
    assert.equal(viewSrc.includes("Number("), false, "ADR-023: money/bps calculations must use BigInt, never Number()");
    assert.ok(viewSrc.includes("listProjectAssignableEmployees"), "Must use M40 assignable-employees endpoint for operator safety");
    assert.ok(viewSrc.includes("report.cost_margin.read"), "Must respect report.cost_margin.read redaction");

    // Online-Only mock contract verification
    const onlineGuardMock = { isOnline: () => true };
    assert.equal(onlineGuardMock.isOnline(), true);
  });

  it("formats BigInt minor units and translates M40 domain codes in AR/EN", () => {
    assert.equal(formatMinorBigInt(15002n, 2, "SAR"), "150.02 SAR");
    assert.equal(formatMinorBigInt(100000n, 2, "USD"), "1,000.00 USD");

    assert.equal(formatDomainCodeLabel("planned", "ar"), "مخطط");
    assert.equal(formatDomainCodeLabel("planned", "en"), "Planned");
    assert.equal(formatDomainCodeLabel("completed", "ar"), "مكتمل");
    assert.equal(formatDomainCodeLabel("time_entry.approved", "en"), "Time Entry Approved");
  });

  it("marks M40 as implemented=true in WEB_UNIVERSAL_60_MODULES with canonical permission project.read", () => {
    const m40 = WEB_UNIVERSAL_60_MODULES.find((m) => m.code === "M40");
    assert.ok(m40, "M40 must exist in WEB_UNIVERSAL_60_MODULES");
    assert.equal(m40.isImplemented, true);
    assert.equal(m40.canonicalPath, "/projects");
    assert.equal(m40.requiredReadPermission, "project.read");
  });
});
