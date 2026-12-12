/**
 * Frame strips for review: six frames of each camera move, over a real basemap,
 * with a fixed marker on the ground so the flakes can be seen moving with it.
 *
 * The whole map element is captured, so the basemap and the flakes land in one
 * image: what the owner sees is what the page draws.
 *
 * Usage: node tests/strips.mjs <dev server url> <out dir> [label]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.argv[2];
const out = process.argv[3];
const label = process.argv[4] ?? 'fix';
if (!base || !out) {
  throw new Error(
    'usage: node tests/strips.mjs <dev server url> <out dir> [label]',
  );
}
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  channel: 'chromium',
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-angle=metal',
  ],
});
const page = await browser.newPage({
  viewport: { width: 1280, height: 760 },
  deviceScaleFactor: 1,
  colorScheme: 'dark',
});
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

const open = async (query) => {
  await page.goto(`${base}/tests/fixtures/index.html?${query}`);
  await page.waitForFunction(() => Boolean(window.__snow));
  await page.waitForFunction(() => window.__snow.map.loaded());
  await page.waitForTimeout(3500);
};

const shot = (path) => page.locator('#map').screenshot({ path });

const jumpTo = (options) =>
  page.evaluate((next) => window.__snow.map.jumpTo(next), options);

async function strip(name, query, frames) {
  await open(query);
  for (const [index, options] of frames.entries()) {
    if (options) {
      await jumpTo(options);
      await page.waitForTimeout(900);
    }
    await shot(`${out}/${label}-${name}-${index}.png`);
  }
  console.warn(`${name}: 6 frames`);
}

const start = { lng: -73.98, lat: 40.758 };
const offset = (dLng, dLat) => ({
  center: [start.lng + dLng, start.lat + dLat],
});

await strip('slow-pan', 'style=dark&zoom=13&pitch=0&bearing=0&speed=0', [
  null,
  offset(-0.004, 0),
  offset(-0.008, 0),
  offset(-0.012, 0),
  offset(-0.016, 0),
  offset(-0.02, 0),
]);

await strip('fast-pan', 'style=dark&zoom=13&pitch=0&bearing=0&speed=0', [
  null,
  offset(-0.09, 0.02),
  offset(-0.18, 0.04),
  offset(-0.27, 0.06),
  offset(-0.36, 0.08),
  offset(-0.45, 0.1),
]);

await strip('zoom-out', 'style=dark&zoom=13&pitch=0&bearing=0&speed=0', [
  null,
  { zoom: 12.2 },
  { zoom: 11.4 },
  { zoom: 10.6 },
  { zoom: 9.8 },
  { zoom: 9 },
]);

await strip('zoom-in', 'style=dark&zoom=9&pitch=0&bearing=0&speed=0', [
  null,
  { zoom: 9.8 },
  { zoom: 10.6 },
  { zoom: 11.4 },
  { zoom: 12.2 },
  { zoom: 13 },
]);

await strip('pitched-pan', 'style=dark&zoom=13&pitch=55&bearing=-17&speed=0', [
  null,
  offset(-0.004, 0),
  offset(-0.008, 0),
  offset(-0.012, 0),
  offset(-0.016, 0),
  offset(-0.02, 0),
]);

await strip('rotation', 'style=dark&zoom=13&pitch=0&bearing=0&speed=0', [
  null,
  { bearing: 12 },
  { bearing: 24 },
  { bearing: 36 },
  { bearing: 48 },
  { bearing: 60 },
]);

writeFileSync(
  `${out}/${label}-errors.json`,
  JSON.stringify({ errors }, null, 2),
);
console.warn(`console errors: ${JSON.stringify(errors)}`);
await browser.close();
