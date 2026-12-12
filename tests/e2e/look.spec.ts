/// <reference path="../env.d.ts" />
import { expect, test, type Page } from '@playwright/test';

const FIXTURE = '/tests/fixtures/index.html';

/**
 * The look the owner tuned: 0.0.12 at rest, lit share percent per horizontal
 * third, measured with DEFAULT options on a 1440 × 900 canvas against a black
 * page. Two runs, averaged; the spread between them is about 12 %, so the test
 * bar is ±25 % — wide enough not to flake, narrow enough to catch the 1.85 ×
 * over-density this file exists to prevent.
 */
const LOOK_0012 = {
  '9/0': { top: 1.94, middle: 2.09, bottom: 1.98 },
  '11/0': { top: 1.96, middle: 2.04, bottom: 1.87 },
  '13/0': { top: 2.14, middle: 2.01, bottom: 2.05 },
  '15/0': { top: 2.0, middle: 1.9, bottom: 2.14 },
  '13/55': { top: 7.15, middle: 2.38, bottom: 0.93 },
  '13/80': { top: 8.91, middle: 2.17, bottom: 0.91 },
};

interface Bands {
  all: number;
  top: number;
  middle: number;
  bottom: number;
  blobs: number;
}

async function bands(page: Page): Promise<Bands> {
  const shot = await page.locator('#snow-measure').screenshot();
  return page.evaluate(async (png) => {
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d context');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const rows = [0, 0, 0];
    const totals = [0, 0, 0];
    const lit = new Uint8Array(bitmap.width * bitmap.height);
    let litCount = 0;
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
        lit[y * bitmap.width + x] = 1;
        litCount += 1;
        rows[band] = (rows[band] ?? 0) + 1;
      }
    }

    // Flakes, for the count a density change has to keep honest.
    let blobs = 0;
    const seen = new Uint8Array(lit.length);
    const stack: number[] = [];
    for (let start = 0; start < lit.length; start += 1) {
      if (!lit[start] || seen[start]) continue;
      stack.length = 0;
      stack.push(start);
      seen[start] = 1;
      let size = 0;
      while (stack.length) {
        const at = stack.pop() as number;
        const x: number = at % bitmap.width;
        const y: number = (at - x) / bitmap.width;
        size += 1;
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
      if (size >= 3) blobs += 1;
    }

    return {
      all: Number(
        ((litCount / (bitmap.width * bitmap.height)) * 100).toFixed(2),
      ),
      top: Number((((rows[0] ?? 0) / (totals[0] ?? 1)) * 100).toFixed(2)),
      middle: Number((((rows[1] ?? 0) / (totals[1] ?? 1)) * 100).toFixed(2)),
      bottom: Number((((rows[2] ?? 0) / (totals[2] ?? 1)) * 100).toFixed(2)),
      blobs,
    };
  }, shot.toString('base64'));
}

const isolate = (page: Page) =>
  page.evaluate(() => {
    const overlays = [...document.querySelectorAll('canvas')].filter(
      (c) => !c.classList.contains('maplibregl-canvas'),
    );
    const overlay = overlays[0] as HTMLElement | undefined;
    if (!overlay) return null;
    overlay.id = 'snow-measure';
    const mapCanvas = document.querySelector(
      '.maplibregl-canvas',
    ) as HTMLElement | null;
    if (mapCanvas) mapCanvas.style.opacity = '0';
    document.documentElement.style.background = '#000';
    document.body.style.background = '#000';
    const map = document.getElementById('map');
    if (map) map.style.background = '#000';
    return true;
  });

async function open(page: Page, query: string) {
  await page.goto(`${FIXTURE}?${query}`);
  await page.waitForFunction(() => Boolean(window.__snow));
  await expect
    .poll(
      async () => {
        await isolate(page);
        return (await bands(page)).all;
      },
      { timeout: 90_000 },
    )
    .toBeGreaterThan(0.3);
}

test('the density matches the look the owner tuned, band by band', async ({
  page,
}) => {
  for (const [key, reference] of Object.entries(LOOK_0012)) {
    const [zoom, pitch] = key.split('/').map(Number) as [number, number];
    await open(
      page,
      `defaults=1&zoom=${zoom}&pitch=${pitch}&bearing=0&style=none`,
    );
    await page.waitForTimeout(2500);
    await isolate(page);
    await page.waitForTimeout(300);
    const measured = await bands(page);
    console.warn(
      `z${zoom} pitch ${pitch}: all ${measured.all}% | top ${measured.top} (ref ${reference.top}) middle ${measured.middle} (ref ${reference.middle}) bottom ${measured.bottom} (ref ${reference.bottom}) | ${measured.blobs} flakes`,
    );
    if (pitch === 0) {
      // Every band within a quarter of 0.0.12: the bar the owner set, widened for
      // the 12 % run-to-run spread of the measurement itself.
      for (const band of ['top', 'middle', 'bottom'] as const) {
        const ratio = measured[band] / reference[band];
        expect(ratio, `${key} ${band}`).toBeGreaterThan(0.75);
        expect(ratio, `${key} ${band}`).toBeLessThan(1.25);
      }
    } else {
      // At a pitch only the horizon band is a look question: the far ground is
      // compressed into it, and it must not be denser than the tuned look.
      expect(measured.top / reference.top, `${key} top`).toBeLessThan(1.25);
    }
  }
});

/**
 * A density change must not move a flake: the seeds are the identity of the
 * flakes, and the demo's own handlers call this on every `zoomend`.
 */
async function densityKeepsPlace(
  page: Page,
  change: () => Promise<void>,
  label: string,
) {
  await open(page, 'zoom=13&pitch=0&bearing=0&intensity=0&speed=0&altitude=0');
  const before = await bands(page);
  await change();
  await page.waitForTimeout(700);
  await isolate(page);
  const after = await bands(page);
  console.warn(
    `${label}: ${before.blobs} → ${after.blobs} flakes, lit ${before.all}% → ${after.all}%`,
  );
  return { before, after };
}

test('setDensity reveals and hides flakes without moving one', async ({
  page,
}) => {
  const { before, after } = await densityKeepsPlace(
    page,
    async () => {
      await page.evaluate(() => {
        window.__snow.layer.setDensity(0.25);
        window.__snow.layer.setDensity(0.5);
      });
    },
    'density 0.5 → 0.25 → 0.5',
  );
  // The same flakes, in the same places: the count is back and the picture is
  // back, which a rebuild with fresh seeds could not do.
  expect(after.blobs).toBeGreaterThan(before.blobs * 0.9);
  expect(after.blobs).toBeLessThan(before.blobs * 1.1);
  expect(Math.abs(after.all - before.all)).toBeLessThan(before.all * 0.1);

  // Down to a quarter: fewer flakes, and the ones left are at the places they
  // were (their seeds are unchanged).
  await page.evaluate(() => window.__snow.layer.setDensity(0.25));
  await page.waitForTimeout(700);
  await isolate(page);
  const quarter = await bands(page);
  console.warn(
    `density 0.25: ${quarter.blobs} flakes, lit ${quarter.all}% (was ${before.blobs} at 0.5)`,
  );
  expect(quarter.blobs).toBeLessThan(before.blobs * 0.75);
  expect(quarter.blobs).toBeGreaterThan(before.blobs * 0.25);
});

test('setFlakeSize, setIntensity and setDirection move nothing', async ({
  page,
}) => {
  const { before, after } = await densityKeepsPlace(
    page,
    async () => {
      await page.evaluate(() => {
        window.__snow.layer.setFlakeSize(6);
        window.__snow.layer.setIntensity(0.8);
        window.__snow.layer.setDirection([90, 80]);
        window.__snow.layer.setFlakeSize(4);
      });
    },
    'flake size, intensity, direction',
  );
  expect(Math.abs(after.all - before.all)).toBeLessThan(before.all * 0.15);
  expect(after.blobs).toBeGreaterThan(before.blobs * 0.85);
  expect(after.blobs).toBeLessThan(before.blobs * 1.15);
});
