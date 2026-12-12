/**
 * How much snow is on screen, and where. DEFAULT options, three horizontal bands.
 *
 * The reference is 0.0.12 at rest: the look the owner tuned and never complained
 * about. This prints the numbers for one build so two builds can be compared.
 *
 * Run against two dev servers:
 *   node tests/bands.mjs http://localhost:A /tmp/bands-0012 0012
 *   node tests/bands.mjs http://localhost:B /tmp/bands-fix  fix
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.argv[2];
const out = process.argv[3];
const label = process.argv[4] ?? 'build';
if (!base || !out)
  throw new Error('usage: node tests/bands.mjs <url> <out dir> [label]');
mkdirSync(out, { recursive: true });

const VIEWS = [
  { zoom: 9, pitch: 0 },
  { zoom: 11, pitch: 0 },
  { zoom: 13, pitch: 0 },
  { zoom: 15, pitch: 0 },
  { zoom: 13, pitch: 55 },
  { zoom: 13, pitch: 80 },
];

const browser = await chromium.launch({
  channel: 'chromium',
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-angle=metal',
  ],
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'dark',
});
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (error) => errors.push(String(error)));

/** Lit share overall and per horizontal third, from the layer's own canvas. */
async function bands() {
  const shot = await page.locator('#snow-measure').screenshot();
  return page.evaluate(async (png) => {
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d context');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const rows = new Array(3).fill(0);
    const totals = new Array(3).fill(0);
    let lit = 0;
    for (let y = 0; y < bitmap.height; y += 1) {
      const band = Math.min(2, Math.floor((y / bitmap.height) * 3));
      for (let x = 0; x < bitmap.width; x += 1) {
        const at = (y * bitmap.width + x) * 4;
        const luma =
          (data[at] ?? 0) * 0.2126 +
          (data[at + 1] ?? 0) * 0.7152 +
          (data[at + 2] ?? 0) * 0.0722;
        totals[band] = (totals[band] ?? 0) + 1;
        if (luma < 60) continue;
        lit += 1;
        rows[band] = (rows[band] ?? 0) + 1;
      }
    }
    return {
      all: Number(((lit / (bitmap.width * bitmap.height)) * 100).toFixed(2)),
      top: Number((((rows[0] ?? 0) / (totals[0] ?? 1)) * 100).toFixed(2)),
      middle: Number((((rows[1] ?? 0) / (totals[1] ?? 1)) * 100).toFixed(2)),
      bottom: Number((((rows[2] ?? 0) / (totals[2] ?? 1)) * 100).toFixed(2)),
    };
  }, shot.toString('base64'));
}

const isolate = () =>
  page.evaluate(() => {
    const overlays = [...document.querySelectorAll('canvas')].filter(
      (c) => !c.classList.contains('maplibregl-canvas'),
    );
    const overlay = overlays[0];
    if (!overlay) return null;
    overlay.id = 'snow-measure';
    const mapCanvas = document.querySelector('.maplibregl-canvas');
    if (mapCanvas) mapCanvas.style.opacity = '0';
    document.documentElement.style.background = '#000';
    document.body.style.background = '#000';
    const map = document.getElementById('map');
    if (map) map.style.background = '#000';
    return true;
  });

const rows = [];
for (const view of VIEWS) {
  await page.goto(
    `${base}/tests/fixtures/index.html?defaults=1&zoom=${view.zoom}&pitch=${view.pitch}&bearing=0`,
  );
  await page.waitForFunction(() => Boolean(window.__snow));
  await page.waitForTimeout(1200);
  // 0.0.12 draws only after the camera moves; the same nudge for both builds so
  // the comparison is like for like.
  await page.evaluate((zoom) => window.__snow.map.jumpTo({ zoom }), view.zoom);
  await page.waitForTimeout(2600);
  await isolate();
  await page.waitForTimeout(400);
  const measured = await bands();
  rows.push({ ...view, ...measured });
  console.warn(
    `z${view.zoom} pitch ${view.pitch}: all ${measured.all}% | top ${measured.top}% middle ${measured.middle}% bottom ${measured.bottom}%`,
  );
  await page.screenshot({
    path: `${out}/${label}-z${view.zoom}-p${view.pitch}.png`,
  });
}

writeFileSync(
  `${out}/${label}-bands.json`,
  JSON.stringify({ rows, errors }, null, 2),
);
console.warn(`errors: ${JSON.stringify(errors)}`);
await browser.close();
