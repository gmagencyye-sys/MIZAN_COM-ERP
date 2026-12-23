# MIZANCOM ERP360 — Read-Only Cleanup Candidates Inventory
**Status:** READ-ONLY AUDIT ONLY (0 files deleted, 0 files moved, 0 paths modified)  
**Audit Date:** 2026-12-22 (Run 116 Baseline → Run 117 Preparation)  
**Total Candidate Footprint:** 126 files | 6,041,929 bytes (~5.76 MB)

---

## Executive Summary
This document provides a strictly non-destructive, read-only architectural catalog of candidate directories and legacy artifacts identified across `/app/applet`. In accordance with project policy and ADR-023:
1. **Zero Deletions:** No files have been deleted, moved, or renamed during this audit.
2. **Zero Modification to Active Worktrees:** Active canonical paths (`app/`, `web-app/`, `backend-core/`, `e2e/`, `.github/workflows/`, and `docs/`) remain entirely unaffected.
3. **Future Action Requirement:** Any future archival or removal of these candidate files requires an explicit, signed authorization directive from the project owner.

---

## 1. Candidate Directory 1: `aistudio-web/`
- **Location:** `/aistudio-web/`
- **File Count:** 108 files
- **Total Size:** 2,169,896 bytes (~2.07 MB)
- **Origin & Nature:** Early AI Studio prototype tree containing mirrored subsets of `backend-core/`, `web-app/`, `e2e/`, and migration docs prior to the canonical workspace consolidation under root `/backend-core` and `/web-app`.
- **Active Status:** Legacy / Inactive. All current production builds, tests, and CI workflows reference root `backend-core/` and `web-app/`.
- **Primary Subdirectories:**
  - `aistudio-web/backend-core/` (49 files, ~960 KB)
  - `aistudio-web/web-app/` (36 files, ~800 KB)
  - `aistudio-web/e2e/` (2 files, ~41 KB)
  - `aistudio-web/docs/v2_migration/` (1 file, ~22 KB)
- **Recommendation:** Retain as read-only historical archive until owner authorizes archival or removal.

---

## 2. Candidate Directory 2: `web-app/dev-dist/`
- **Location:** `/web-app/dev-dist/`
- **File Count:** 3 files
- **Total Size:** 136,603 bytes (~133.4 KB)
- **Files:**
  - `web-app/dev-dist/registerSW.js` (119 bytes)
  - `web-app/dev-dist/sw.js` (3,049 bytes)
  - `web-app/dev-dist/workbox-aeb6ecaf.js` (133,435 bytes)
- **Origin & Nature:** Development distribution artifacts created by `vite-plugin-pwa` during local development builds.
- **Active Status:** Ephemeral dev build outputs. Production builds emit to `web-app/dist/`.
- **Recommendation:** Add to `.gitignore` when authorized; keep untouched in current session.

---

## 3. Candidate Directory 3: `src/assets/images/`
- **Location:** `/src/assets/images/`
- **File Count:** 3 files
- **Total Size:** 1,490,514 bytes (~1.42 MB)
- **Files:**
  - `src/assets/images/concept_meridian_orbit_1797976784402.jpg` (476,499 bytes)
  - `src/assets/images/concept_monolith_pivot_1797976785544.jpg` (513,986 bytes)
  - `src/assets/images/concept_axis_three_sixty_1797976804459.jpg` (500,029 bytes)
- **Origin & Nature:** Generated AI brand concept mockups from the C3-Brand design station exploration (Meridian Orbit, Monolith Pivot, Axis 360).
- **Active Status:** Design artifacts. The approved Meridian Orbit geometry was codified in SVG and CSS under `web-app/src/components/brand/` and Android vector resources.
- **Recommendation:** Retain as design historical assets unless owner chooses to move them to a dedicated design archive.

---

## 4. Candidate Directory 4: `public/assets/aistudio/`
- **Location:** `/public/assets/aistudio/`
- **File Count:** 12 files
- **Total Size:** 2,244,916 bytes (~2.14 MB)
- **Files:**
  - `public/assets/aistudio/MIZAN_Codex_Sourcebook_Full_fef3356b.md` (1,296,150 bytes)
  - `public/assets/aistudio/MIZAN_Functional_Diff_Register_v1.0.1_ADR023_FINAL-1.md_44b9ebf3.markdown` (244,010 bytes)
  - `public/assets/aistudio/MIZAN_GOOGLE_ONLY_MASTER_REFERENCE-1_db98a23c.md` (24,455 bytes)
  - `public/assets/aistudio/MIZAN_GOOGLE_ONLY_MASTER_REFERENCE_v1.0.0_DRAFT_a0a9e85a.md` (128,221 bytes)
  - `public/assets/aistudio/MIZAN_GOOGLE_ONLY_MASTER_REFERENCE_v1.0.1_DRAFT_a4a5f051.md` (143,481 bytes)
  - `public/assets/aistudio/MIZAN_Unified_ReadOnly_Audit_and_Architecture_Prompt_c2925bbe.md` (92,874 bytes)
  - `public/assets/aistudio/Paste_December_12__2026_-_10_55PM_0dbd9cf6` (52,957 bytes)
  - `public/assets/aistudio/Paste_December_15__2026_-_10_25PM_2997945a` (43,449 bytes)
  - `public/assets/aistudio/Paste_December_15__2026_-_5_16PM_2997945a.txt` (43,449 bytes)
  - `public/assets/aistudio/Paste_December_15__2026_-_5_16PM_a6e05799` (39,841 bytes)
  - `public/assets/aistudio/_________________MIZAN__________________________b0e98054.md` (78,591 bytes)
  - `public/assets/aistudio/_____________________MIZAN__________________________________6b15300a.md` (57,438 bytes)
- **Origin & Nature:** Historical brief inputs, sourcebooks, prompt archives, and specification snapshots uploaded during early development phases.
- **Active Status:** Protected legacy reference directory. Project instructions explicitly prohibit modifying or adding new snapshot files here (`public/assets/aistudio/ UNCHANGED`).
- **Recommendation:** Maintain strictly untouched in perpetuity.

---

## 5. Summary Footprint by Classification
| Classification | Directory Path | File Count | Byte Count | Megabytes |
|---|---|---|---|---|
| Inactive Workspace Tree | `aistudio-web/` | 108 | 2,169,896 | ~2.07 MB |
| Ephemeral Build Artifacts | `web-app/dev-dist/` | 3 | 136,603 | ~0.13 MB |
| Brand Exploration Media | `src/assets/images/` | 3 | 1,490,514 | ~1.42 MB |
| Protected Reference Docs | `public/assets/aistudio/` | 12 | 2,244,916 | ~2.14 MB |
| **Total Candidates** | **4 directories** | **126** | **6,041,929** | **~5.76 MB** |
