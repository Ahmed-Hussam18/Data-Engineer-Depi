/**
 * Raster brand asset generator — exports the favicon.ico, the
 * apple-touch-icon and the PWA icons from the SAME logo icon SVG
 * (public/assets/brand/logo-icon.svg) to keep the brand consistent.
 *
 * Run: npm run icons
 * Uses sharp (dev dependency) for SVG → PNG rasterization; the .ico file
 * embeds a 32px PNG (standard PNG-compressed ICO entry), written manually.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, "..", "public");
const source = readFileSync(join(publicDir, "assets", "brand", "logo-icon.svg"));

async function renderPng(size, outPath, background = false) {
  let pipeline = sharp(source, { density: 384 }).resize(size, size);
  if (background) {
    pipeline = pipeline.flatten({ background: "#7FC18F" });
  }
  await pipeline.png().toFile(outPath);
  console.log(`wrote ${outPath} (${size}x${size})`);
}

function writeIco(pngBuffer, size, outPath) {
  // ICO header: reserved(2) type=1(2) count=1(2)
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  // directory entry (16 bytes); width/height 0 means 256
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size >= 256 ? 0 : size, 0);
  entry.writeUInt8(size >= 256 ? 0 : size, 1);
  entry.writeUInt8(0, 2); // palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngBuffer.length, 8);
  entry.writeUInt32LE(22, 12); // data offset (6 + 16)
  writeFileSync(outPath, Buffer.concat([header, entry, pngBuffer]));
  console.log(`wrote ${outPath} (ICO with ${size}px PNG)`);
}

await renderPng(180, join(publicDir, "apple-touch-icon.png"), true);
mkdirSync(join(publicDir, "icons"), { recursive: true });
await renderPng(192, join(publicDir, "icons", "pwa-192.png"));
await renderPng(512, join(publicDir, "icons", "pwa-512.png"));
const png32 = await sharp(source, { density: 384 }).resize(32, 32).png().toBuffer();
writeIco(png32, 32, join(publicDir, "favicon.ico"));
