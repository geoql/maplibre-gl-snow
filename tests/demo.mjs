/**
 * The demo page's own map, measured: the same anchoring question as the fixture,
 * but through `useSnowLayerSync` and the page's real handlers.
 *
 * The page exposes `window.__snowDemo` in this throwaway worktree only, so
 * MapLibre's own projection supplies the ground truth.
 *
 * Usage: node tests/demo.mjs <page url> <out dir>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const url = process.argv[2];
const out = process.argv[3];
if (!url || !out) throw new Error('usage: node tests/demo.mjs <url> <out dir>');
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
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  colorScheme: 'dark',
});
const errors = [];
const tiles = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));
page.on('request', (r) => {
  const m = r.url().match(/\/planet-vector\/(\d{1,2})\/\d{1,8}\/\d{1,8}\./);
  if (m) tiles.push(Number(m[1]));
});

const isolate = () =>
  page.evaluate(() => {
    const overlays = [...document.querySelectorAll('canvas')].filter(
      (c) => !c.classList.contains('maplibregl-canvas'),
    );
    const overlay = overlays[0];
    if (!overlay) return null;
    overlay.id = 'snow-measure';
    for (const el of document.querySelectorAll('body *')) {
      el.style.visibility = 'hidden';
    }
    let node = overlay;
    while (node && node !== document.documentElement) {
      node.style.visibility = 'visible';
      node = node.parentElement;
    }
    const container = overlay.closest('.maplibregl-map');
    document.documentElement.style.background = '#000';
    document.body.style.background = '#000';
    if (container) container.style.background = '#000';
    const mapCanvas = document.querySelector('.maplibregl-canvas');
    if (mapCanvas) {
      mapCanvas.style.visibility = 'visible';
      mapCanvas.style.opacity = '0';
    }
    return true;
  });

const unveil = () =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('body *')) {
      el.style.visibility = '';
      el.style.opacity = '';
    }
    document.documentElement.style.background = '';
    document.body.style.background = '';
  });

async function field() {
  const shot = await page.locator('#snow-measure').screenshot();
  return page.evaluate(async (png) => {
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d context');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const lit = new Uint8Array(bitmap.width * bitmap.height);
    let litCount = 0;
    for (let y = 0; y < bitmap.height; y += 1) {
      for (let x = 0; x < bitmap.width; x += 1) {
        const at = (y * bitmap.width + x) * 4;
        const luma =
          (data[at] ?? 0) * 0.2126 +
          (data[at + 1] ?? 0) * 0.7152 +
          (data[at + 2] ?? 0) * 0.0722;
        if (luma < 60) continue;
        lit[y * bitmap.width + x] = 1;
        litCount += 1;
      }
    }
    const blobs = [];
    const seen = new Uint8Array(lit.length);
    const stack = [];
    for (let start = 0; start < lit.length; start += 1) {
      if (!lit[start] || seen[start]) continue;
      stack.length = 0;
      stack.push(start);
      seen[start] = 1;
      let size = 0;
      let sumX = 0;
      let sumY = 0;
      while (stack.length) {
        const at = stack.pop();
        const x = at % bitmap.width;
        const y = (at - x) / bitmap.width;
        size += 1;
        sumX += x;
        sumY += y;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= bitmap.width || ny >= bitmap.height)
              continue;
            const next = ny * bitmap.width + nx;
            if (!lit[next] || seen[next]) continue;
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
      if (size < 3) continue;
      blobs.push({ x: sumX / size, y: sumY / size, area: size });
    }
    return {
      blobs,
      lit: Number(
        ((litCount / (bitmap.width * bitmap.height)) * 100).toFixed(2),
      ),
      width: bitmap.width,
      height: bitmap.height,
    };
  }, shot.toString('base64'));
}

const groundUnder = (blobs) =>
  page.evaluate(
    (points) =>
      points.map(([x, y]) => {
        const place = window.__snowDemo.map.unproject([x, y]);
        return { lng: place.lng, lat: place.lat };
      }),
    blobs.map((b) => [b.x, b.y]),
  );

const projectMany = (places) =>
  page.evaluate(
    (list) =>
      list.map((place) => {
        const at = window.__snowDemo.map.project([place.lng, place.lat]);
        return { x: at.x, y: at.y };
      }),
    places,
  );

function correlate(a, b, predicted) {
  const crowded = a.blobs.map((_blob, index) => {
    const mine = predicted[index];
    if (!mine) return true;
    return a.blobs.some((_other, otherIndex) => {
      if (otherIndex === index) return false;
      const theirs = predicted[otherIndex];
      return (
        theirs !== null && Math.hypot(theirs.x - mine.x, theirs.y - mine.y) < 8
      );
    });
  });
  let matched = 0;
  let judged = 0;
  let excluded = 0;
  for (const [index, from] of a.blobs.entries()) {
    if (from.area > 70 || crowded[index]) {
      excluded += 1;
      continue;
    }
    const expected = predicted[index];
    if (!expected) continue;
    if (
      expected.x < 5 ||
      expected.y < 5 ||
      expected.x > a.width - 5 ||
      expected.y > a.height - 5
    ) {
      continue;
    }
    judged += 1;
    if (
      b.blobs.some(
        (to) => Math.hypot(to.x - expected.x, to.y - expected.y) <= 3,
      )
    ) {
      matched += 1;
    }
  }
  // The displacement most flakes agree on.
  const bins = new Map();
  for (const from of a.blobs) {
    for (const to of b.blobs) {
      const dx = Math.round(to.x - from.x);
      const dy = Math.round(to.y - from.y);
      if (Math.abs(dx) > 320 || Math.abs(dy) > 320) continue;
      const key = `${dx},${dy}`;
      bins.set(key, (bins.get(key) ?? 0) + 1);
    }
  }
  let best = { dx: 0, dy: 0, count: -1 };
  for (const [key, count] of bins) {
    if (count <= best.count) continue;
    const [dx, dy] = key.split(',').map(Number);
    best = { dx: dx ?? 0, dy: dy ?? 0, count };
  }
  return {
    shift: { x: best.dx, y: best.dy },
    matched: judged ? matched / judged : 0,
    judged,
    excluded,
  };
}

/** Freeze the weather so only the camera can move a flake. */
async function freeze() {
  await page.evaluate(() => {
    window.__snowDemo.layer.setIntensity(0);
    window.__snowDemo.layer.setDirection([0, 0]);
  });
  await page.waitForTimeout(800);
}

async function anchoring(label, act, shot) {
  await isolate();
  const before = await field();
  const places = await groundUnder(before.blobs);
  await unveil();
  await act();
  await page.waitForTimeout(1600);
  if (shot)
    await page
      .locator('.maplibregl-map')
      .screenshot({ path: `${out}/${shot}.png` });
  await isolate();
  const after = await field();
  const predicted = await projectMany(places);
  const result = correlate(before, after, predicted);
  console.warn(
    `${label}: ${before.blobs.length} → ${after.blobs.length} flakes, voted ${JSON.stringify(result.shift)}, matched ${(result.matched * 100).toFixed(1)}% of ${result.judged} (${result.excluded} merged)`,
  );
  return result;
}

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180_000 });
await page.waitForFunction(() => Boolean(window.__snowDemo?.layer), null, {
  timeout: 120_000,
});
await page.waitForTimeout(6000);

const starts = await page.evaluate(() => {
  const map = window.__snowDemo.map;
  return {
    zoom: map.getZoom(),
    pitch: map.getPitch(),
    bearing: map.getBearing(),
  };
});
console.warn(
  `demo at zoom ${starts.zoom}, pitch ${starts.pitch}, bearing ${starts.bearing}`,
);
await freeze();

const results = {};

// A pan by the page's own gesture: a drag of a known pixel vector.
results.pan = await anchoring(
  'pan (drag 120 left, 80 up)',
  async () => {
    const box = await page.locator('.maplibregl-canvas').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 120, cy - 80, { steps: 24 });
    await page.mouse.up();
  },
  'demo-pan',
);

// Pitch 55 and a pan.
await page.evaluate(() =>
  window.__snowDemo.map.jumpTo({ pitch: 55, bearing: -17 }),
);
await page.waitForTimeout(1500);
results.pitchedPan = await anchoring(
  'pitched pan (55°, drag 90 right, 140 down)',
  async () => {
    const box = await page.locator('.maplibregl-canvas').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 90, cy + 140, { steps: 24 });
    await page.mouse.up();
  },
  'demo-pitched-pan',
);

// Rotation by the page's own gesture is a right-drag; the demo's map allows it.
await page.evaluate(() =>
  window.__snowDemo.map.jumpTo({ pitch: 0, bearing: 0 }),
);
await page.waitForTimeout(1200);
results.rotation = await anchoring(
  'rotation (bearing 0 → 40)',
  async () => {
    await page.evaluate(() => window.__snowDemo.map.jumpTo({ bearing: 40 }));
  },
  'demo-rotation',
);

// Two levels of zoom by the page's own double-click, sampled during the move.
await page.evaluate(() =>
  window.__snowDemo.map.jumpTo({ zoom: 13, pitch: 0, bearing: 0 }),
);
await page.waitForTimeout(1500);
const zoomCoverage = [];
{
  const box = await page.locator('.maplibregl-canvas').boundingBox();
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const from = tiles.length;
  for (let i = 0; i < 2; i += 1) {
    await page.mouse.dblclick(cx, cy);
    await page.waitForTimeout(900);
    await isolate();
    const view = await field();
    zoomCoverage.push(view.lit);
    await unveil();
    await page.locator('.maplibregl-map').screenshot({
      path: `${out}/demo-zoom-${i}.png`,
    });
  }
  results.zoomLevels = [...new Set(tiles.slice(from))];
  results.zoomCoverage = zoomCoverage;
  console.warn(
    `zoom out by double-click: tile levels ${results.zoomLevels.join(',')}, lit ${zoomCoverage.join(' / ')}%`,
  );
}

// The vote for the zoom: how far each flake moved, against the ground's own move.
await page.evaluate(() =>
  window.__snowDemo.map.jumpTo({ zoom: 13, pitch: 0, bearing: 0 }),
);
await page.waitForTimeout(1200);
results.zoom = await anchoring(
  'zoom (0.25 about the centre)',
  async () => {
    await page.evaluate(() => window.__snowDemo.map.jumpTo({ zoom: 13.25 }));
  },
  'demo-zoom-anchored',
);

writeFileSync(
  `${out}/demo.json`,
  JSON.stringify({ starts, results, errors }, null, 2),
);
console.warn(`console errors: ${JSON.stringify(errors.slice(0, 4))}`);
await browser.close();
