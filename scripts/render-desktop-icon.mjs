import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const svg = readFileSync(new URL('../public/folio.svg', import.meta.url), 'utf8');
const images = [];
const browser = await chromium.launch({ channel: process.env.PAPER_BROWSER_CHANNEL ?? 'chrome' });
try {
  const page = await browser.newPage();
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size });
    images.push(await page.screenshot({ omitBackground: true }));
  }
} finally { await browser.close(); }

const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
for (const [index, size] of sizes.entries()) {
  const position = 6 + 16 * index;
  header[position] = header[position + 1] = size % 256;
  header.writeUInt16LE(1, position + 4);
  header.writeUInt16LE(32, position + 6);
  header.writeUInt32LE(images[index].length, position + 8);
  header.writeUInt32LE(offset, position + 12);
  offset += images[index].length;
}
writeFileSync(new URL('../desktop/folio.ico', import.meta.url), Buffer.concat([header, ...images]));
