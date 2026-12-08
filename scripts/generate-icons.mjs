// Generates the PWA icons as PNGs with no dependencies (emerald tile + white steaming bowl).
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };

function png(size, { maskable = false, rounded = true } = {}) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const SS = 3, scale = maskable ? 0.78 : 1, R = rounded && !maskable ? 0.22 : 0;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const u = (x + (sx + 0.5) / SS) / size, v = (y + (sy + 0.5) / SS) / size;
        // rounded-square mask
        const dx = Math.max(Math.abs(u - 0.5) - (0.5 - R), 0), dy = Math.max(Math.abs(v - 0.5) - (0.5 - R), 0);
        if (Math.hypot(dx, dy) > R) continue;
        a++; let white = false;
        const px = (u - 0.5) / scale + 0.5, py = (v - 0.5) / scale + 0.5;
        if (py >= 0.5 && Math.hypot(px - 0.5, py - 0.5) <= 0.27) white = true;                       // bowl
        if (py >= 0.47 && py <= 0.51 && Math.abs(px - 0.5) <= 0.3) white = true;                      // rim
        for (const cx of [0.42, 0.58]) { const wob = Math.sin((py - 0.2) * 28) * 0.018; if (py > 0.2 && py < 0.42 && Math.abs(px - (cx + wob)) < 0.022) white = true; } // steam
        if (white) { r += 255; g += 255; b += 255; } else { r += 5; g += 150; b += 105; }
      }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = a ? Math.round(r / a) : 0; raw[o + 1] = a ? Math.round(g / a) : 0; raw[o + 2] = a ? Math.round(b / a) : 0; raw[o + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

mkdirSync("public/icons", { recursive: true });
writeFileSync("public/icons/icon-192.png", png(192));
writeFileSync("public/icons/icon-512.png", png(512));
writeFileSync("public/icons/maskable-512.png", png(512, { maskable: true }));
writeFileSync("public/icons/apple-touch-icon.png", png(180, { rounded: false }));
console.log("icons written");
