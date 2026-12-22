import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, "../public");
fs.mkdirSync(publicDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function distSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const len2 = vx * vx + vy * vy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2)) : 0;
  const dx = px - (ax + t * vx);
  const dy = py - (ay + t * vy);
  return Math.hypot(dx, dy);
}

function distRoundedRect(px, py, x0, y0, w, h, r) {
  const cx = x0 + w / 2;
  const cy = y0 + h / 2;
  const hx = w / 2 - r;
  const hy = h / 2 - r;
  const dx = Math.max(Math.abs(px - cx) - hx, 0);
  const dy = Math.max(Math.abs(py - cy) - hy, 0);
  return Math.hypot(dx, dy) - r;
}

function blend(dst, src, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(dst[0] * (1 - a) + src[0] * a),
    Math.round(dst[1] * (1 - a) + src[1] * a),
    Math.round(dst[2] * (1 - a) + src[2] * a),
    255,
  ];
}

const ARC_SEGMENTS = [
  [193, 258],
  [282, 347],
  [13, 78],
  [102, 167],
];

function sampleMeridianOrbitMark(ux, uy, primaryColor, goldColor, bgColor, pxScale) {
  // Coordinates in 64x64 master space centered at (32, 32)
  const aa = 1.0 / Math.max(pxScale, 0.5);
  let col = bgColor;

  // 1. Segmented 360° Orbital Ring (r=23, half-stroke=2.1)
  const dx = ux - 32;
  const dy = uy - 32;
  const rDist = Math.hypot(dx, dy);
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg < 0) deg += 360;

  let minStrokeDist = Math.abs(rDist - 23);
  let inArcAngle = false;
  for (const [d1, d2] of ARC_SEGMENTS) {
    if (deg >= d1 && deg <= d2) {
      inArcAngle = true;
      break;
    }
  }
  if (!inArcAngle) {
    // Distance to nearest arc endpoint for smooth rounded caps
    let capDist = 999;
    for (const [d1, d2] of ARC_SEGMENTS) {
      for (const aDeg of [d1, d2]) {
        const rad = (aDeg * Math.PI) / 180;
        const ex = 32 + 23 * Math.cos(rad);
        const ey = 32 + 23 * Math.sin(rad);
        capDist = Math.min(capDist, Math.hypot(ux - ex, uy - ey));
      }
    }
    minStrokeDist = capDist;
  }

  // 2. Horizontal Equilibrium Datum Wings + Geometric M Chevron
  const dLeftDatum = distSegment(ux, uy, 4.5, 32, 19.5, 32);
  const dRightDatum = distSegment(ux, uy, 44.5, 32, 59.5, 32);
  const dChevL = distSegment(ux, uy, 20.7, 21.2, 32, 31.2);
  const dChevR = distSegment(ux, uy, 32, 31.2, 43.3, 21.2);

  // 3. Geometric M Vertical Stems
  const dLeftStem = distRoundedRect(ux, uy, 18.4, 19, 4.6, 26, 1.4);
  const dRightStem = distRoundedRect(ux, uy, 41.0, 19, 4.6, 26, 1.4);

  const primarySignedDist = Math.min(
    minStrokeDist - 2.1,
    dLeftDatum - 2.1,
    dRightDatum - 2.1,
    dChevL - 2.2,
    dChevR - 2.2,
    dLeftStem,
    dRightStem
  );
  const primaryCoverage = 0.5 - primarySignedDist / aa;
  if (primaryCoverage > 0) {
    col = blend(col, primaryColor, primaryCoverage);
  }

  // 4. Sovereign Gold Pivot Fulcrum Node at (32, 40.5), r=4.0
  const dGold = Math.hypot(ux - 32, uy - 40.5) - 4.0;
  const goldCoverage = 0.5 - dGold / aa;
  if (goldCoverage > 0) {
    col = blend(col, goldColor, goldCoverage);
  }

  return col;
}

function renderBrandIconPng(size, maskable = false) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const burgundy = [136, 28, 45, 255]; // #881C2D
  const burgundyDeep = [107, 18, 33, 255]; // #6B1221
  const white = [255, 255, 255, 255];
  const gold = [242, 193, 78, 255]; // #F2C14E

  const safeScale = maskable ? 0.66 : 0.8125;
  const markSpan = size * safeScale;
  const origin = (size - markSpan) / 2;
  const pxScale = markSpan / 64;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    const t = y / size;
    const bg = [
      Math.round(burgundy[0] * (1 - t * 0.45) + burgundyDeep[0] * (t * 0.45)),
      Math.round(burgundy[1] * (1 - t * 0.45) + burgundyDeep[1] * (t * 0.45)),
      Math.round(burgundy[2] * (1 - t * 0.45) + burgundyDeep[2] * (t * 0.45)),
      255,
    ];

    for (let x = 0; x < size; x++) {
      let base = bg;
      if (!maskable) {
        // Subtle sovereign gold hairline inner border
        const borderD = Math.abs(
          distRoundedRect(x + 0.5, y + 0.5, size * 0.035, size * 0.035, size * 0.93, size * 0.93, size * 0.16)
        );
        if (borderD < Math.max(1.2, size * 0.004)) {
          base = blend(base, gold, 0.28);
        }
      }
      const ux = ((x + 0.5) - origin) / pxScale;
      const uy = ((y + 0.5) - origin) / pxScale;
      const col = sampleMeridianOrbitMark(ux, uy, white, gold, base, pxScale);

      const idx = rowStart + 1 + x * 4;
      raw[idx] = col[0];
      raw[idx + 1] = col[1];
      raw[idx + 2] = col[2];
      raw[idx + 3] = col[3];
    }
  }
  return encodeRgbaPng(size, size, raw);
}

function renderOpenGraphPng() {
  const width = 1200;
  const height = 630;
  const raw = Buffer.alloc(height * (1 + width * 4));
  const bgDark = [17, 22, 30, 255]; // #11161E
  const cardDark = [26, 34, 46, 255]; // #1A222E
  const outlineDark = [56, 69, 88, 255]; // #384558
  const burgundy = [136, 28, 45, 255]; // #881C2D
  const white = [255, 255, 255, 255];
  const gold = [242, 193, 78, 255]; // #F2C14E
  const crimsonBright = [240, 100, 120, 255]; // #F06478

  const badgeX = 120;
  const badgeY = 185;
  const badgeSize = 260;
  const markSpan = badgeSize * 0.8125;
  const markOriginX = badgeX + (badgeSize - markSpan) / 2;
  const markOriginY = badgeY + (badgeSize - markSpan) / 2;
  const pxScale = markSpan / 64;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      let col = bgDark;
      const inCard = x >= 44 && x <= 1156 && y >= 44 && y <= 586;
      if (inCard) {
        const onBorder = x <= 46 || x >= 1154 || y <= 46 || y >= 584;
        col = y <= 54 ? burgundy : onBorder ? outlineDark : cardDark;
      }
      // Brand badge on left
      if (x >= badgeX && x < badgeX + badgeSize && y >= badgeY && y < badgeY + badgeSize) {
        const dBadge = distRoundedRect(x + 0.5, y + 0.5, badgeX, badgeY, badgeSize, badgeSize, 48);
        if (dBadge <= 0) {
          const ux = (x + 0.5 - markOriginX) / pxScale;
          const uy = (y + 0.5 - markOriginY) / pxScale;
          col = sampleMeridianOrbitMark(ux, uy, white, gold, burgundy, pxScale);
        }
      }
      // Architectural horizontal rule + gold accent bar on right panel (clean geometric banner)
      if (x >= 440 && x <= 1060 && y >= 250 && y <= 262) {
        col = x <= 620 ? gold : white;
      }
      if (x >= 440 && x <= 940 && y >= 292 && y <= 300) {
        col = crimsonBright;
      }
      if (x >= 440 && x <= 840 && y >= 332 && y <= 338) {
        col = outlineDark;
      }
      if (x >= 440 && x <= 740 && y >= 372 && y <= 378) {
        col = outlineDark;
      }
      const idx = rowStart + 1 + x * 4;
      raw[idx] = col[0];
      raw[idx + 1] = col[1];
      raw[idx + 2] = col[2];
      raw[idx + 3] = col[3];
    }
  }
  return encodeRgbaPng(width, height, raw);
}

fs.writeFileSync(path.join(publicDir, "pwa-192x192.png"), renderBrandIconPng(192, false));
fs.writeFileSync(path.join(publicDir, "pwa-512x512.png"), renderBrandIconPng(512, false));
fs.writeFileSync(path.join(publicDir, "pwa-maskable-512x512.png"), renderBrandIconPng(512, true));
fs.writeFileSync(path.join(publicDir, "apple-touch-icon.png"), renderBrandIconPng(180, false));
fs.writeFileSync(path.join(publicDir, "og-image.png"), renderOpenGraphPng());
console.log("Generated MIZANCOM ERP360 Red & Gold PNG assets (PWA, Apple Touch, OG) in web-app/public/");
