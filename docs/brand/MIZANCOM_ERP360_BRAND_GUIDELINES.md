# MIZANCOM ERP360 — Brand Guidelines (`Red & Gold Enterprise`)

## 1. Official Naming & Multilingual Rule
- **Single User-Facing Brand Name:** `MIZANCOM ERP360` (identical in Arabic and English UI, titles, app launcher names, PWA manifests, exports, emails, and support channels).
- **No Brand Translation:** Never translate the commercial brand name to `ميزان ERP`, `MIZAN ERP`, `ميزان كوم ERP360`, `Mizan Accounting`, or `Mizan — ميزان`.
- **Approved Product Descriptor (Arabic / English):**
  - **AR:** منصة موحّدة لإدارة الأعمال والموارد والعمليات
  - **EN:** Unified Enterprise Accounting & Operations Platform
- **Protected Technical Identifiers (Do Not Rename):** `applicationId = com.mizancom.erp`, `namespace = com.example`, Kotlin packages, `Theme.Mizan`, `@mizan/*`, `MIZAN_*` / `VITE_MIZAN_*` env vars, GitHub repository slug, `Room v8`, and customer-uploaded entity logos.

---

## 2. Visual Concept — Meridian Orbit (`Red & Gold Enterprise`)
- **Geometry:** Abstract architectural **M** anchored onto an **equilibrium horizontal datum line** enclosed by a segmented **360° meridian orbital ring** centered around a **Sovereign Gold pivot node**. Zero legal weighing scales, coins, or calculators.
- **Asset Variants (Single SVG Source of Truth):**
  - `logo-mark.svg` — Standalone emblem (verified crisp at `16px`, `24px`, `32px`).
  - `logo-horizontal-light.svg` / `logo-horizontal-dark.svg` — Primary header & document lockup.
  - `logo-stacked-light.svg` / `logo-stacked-dark.svg` — Auth, onboarding & presentation lockup.
  - `logo-mono-light.svg` / `logo-mono-dark.svg` — Monochrome print, thermal receipt, and Android monochrome icon (`ic_launcher_monochrome.xml`).
- **Clearspace & Minimum Size:** Maintain `0.25 × icon width` clearspace around the mark. Minimum Web size `16px` (`favicon.svg`); Android Adaptive Icon keeps the emblem strictly inside the central `66dp` safe zone of the `108dp` canvas.

---

## 3. Red & Gold Enterprise Color System (`WCAG 2.2 AA` Verified)

| Token | Light Mode | Dark Mode | Role | Contrast Notes |
|---|---|---|---|---|
| `brand_primary` | `#881C2D` | `#F06478` | Primary CTAs, active tabs, navigation focus | `9.33:1` on White / `5.18:1` on `#1A222E` |
| `brand_primary_hover` | `#6B1221` | `#FF7A8C` | Hover & deep sidebar surfaces | `11.5:1` / `6.5:1` |
| `brand_accent_crimson` | `#B52A3B` | `#E0485C` | Secondary highlights & active borders | `6.25:1` White text on `#B52A3B` |
| `gold_accent` | `#F2C14E` | `#F2C14E` | Orbital pivot dot, dark-surface emblem highlights, focus indicators | `5.56:1` on `#881C2D` / `9.54:1` on `#1A222E` |
| `gold_text_on_light` | `#8A5E00` | — | Gold text & icons on light surfaces (never light yellow on white) | `5.70:1` on `#FFFFFF` |
| `background` | `#F7F5F2` | `#11161E` | Warm architectural neutral / deep obsidian canvas | `14.32:1` / `16.36:1` with primary ink |
| `surface` | `#FFFFFF` | `#1A222E` | Cards, panels, tables (`surface_elevated` Dark: `#222D3C`) | `15.59:1` / `14.43:1` with primary ink |
| `surface_secondary` | `#EFECE7` | `#222D3C` | Sub-headers, table headers, quiet containers | `1px` hairline outlines (`#E6E2DB` / `#293444`) |
| `text_primary` / `text_secondary` | `#1D2430` / `#525C6A` | `#F4F3F1` / `#B4BCC8` | Hierarchy ink | All pairs `≥ 6.23:1` |

### Strict Brand vs. Semantic Separation
Never confuse **Imperial Burgundy (`#881C2D`)** with destructive/error alerts:
- **Error / Destructive:** `#D92D20` (Light) / `#FF6B6B` (Dark) — always paired with alert icon and explicit message.
- **Success:** `#117A4B` / `#34D399` | **Warning:** `#9E4706` / `#FBBF24` | **Info:** `#1D5FA7` / `#60A5FA`.

---

## 4. Typography & Numerical Discipline
- **Arabic (`RTL`):** `IBM Plex Sans Arabic` (`400`, `500`, `600`, `700`).
- **English (`LTR`):** `Plus Jakarta Sans` (`400`, `500`, `600`, `700`).
- **Financial Amounts, Dates & Codes:** `IBM Plex Mono` with `font-variant-numeric: tabular-nums` and `dir="ltr"` isolation across RTL and LTR screens.
- **Accessibility & Touch Targets:** Minimum `44px` interactive height on Web mobile (`48dp` on Android), visible focus rings (`gold_accent` / `brand_primary`), and `prefers-reduced-motion` support.
