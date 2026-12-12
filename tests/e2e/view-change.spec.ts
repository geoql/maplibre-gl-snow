import { expect, test, type Page } from '@playwright/test';

const FIXTURE = '/tests/fixtures/index.html';

/** NYC, the view the demo opens on. */
const START = { zoom: 13, pitch: 55, bearing: -17 };

interface Survey {
  /** Share of canvas pixels that are lit by a flake. */
  lit: number;
  /** Width of the lit pixels' bounding box, as a share of the canvas. */
  width: number;
  /** Height of the lit pixels' bounding box, as a share of the canvas. */
  height: number;
  /** 4×4 screen cells that hold at least one flake, of 16. */
  cells: number;
}

/**
 * Where the flakes are on the canvas.
 *
 * The page draws nothing but a black background, so a lit pixel is a flake. The
 * measurement is taken from a screenshot of the map element: the snow lives on a
 * WebGPU canvas of its own, and a screenshot is what a person actually sees.
 */
async function survey(page: Page): Promise<Survey> {
  const shot = await page.locator('#map').screenshot();
  const base64 = shot.toString('base64');
  return page.evaluate(async (png) => {
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d context');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);

    let lit = 0;
    let minX = bitmap.width;
    let minY = bitmap.height;
    let maxX = -1;
    let maxY = -1;
    const cells = new Array<number>(16).fill(0);
    for (let y = 0; y < bitmap.height; y += 1) {
      for (let x = 0; x < bitmap.width; x += 1) {
        const at = (y * bitmap.width + x) * 4;
        const luma =
          (data[at] ?? 0) * 0.2126 +
          (data[at + 1] ?? 0) * 0.7152 +
          (data[at + 2] ?? 0) * 0.0722;
        // A flake is white on black; 60/255 is well under the dimmest flake
        // rim (0.3 brightness) and well over the black background.
        if (luma < 60) continue;
        lit += 1;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
        const cell =
          Math.min(3, Math.floor((y / bitmap.height) * 4)) * 4 +
          Math.min(3, Math.floor((x / bitmap.width) * 4));
        cells[cell] += 1;
      }
    }

    const total = bitmap.width * bitmap.height;
    return {
      lit: lit / total,
      width: maxX < 0 ? 0 : (maxX - minX + 1) / bitmap.width,
      height: maxY < 0 ? 0 : (maxY - minY + 1) / bitmap.height,
      cells: cells.filter((count) => count > 0).length,
    };
  }, base64);
}

/** Wait for the flakes to reach the canvas: the layer seeds after WebGPU is up. */
async function settle(page: Page): Promise<void> {
  const appeared = await expect
    .poll(async () => (await survey(page)).lit, { timeout: 15_000 })
    .toBeGreaterThan(0.002)
    .then(() => true)
    .catch(() => false);
  if (appeared) return;
  // An older build only draws once something moves the map. Nudge it, so the
  // measurement is about the cloud and not about the canvas staying empty: the
  // empty case has a test of its own.
  await page.evaluate(() => window.__snow?.map.jumpTo({ zoom: 13 }));
  await expect
    .poll(async () => (await survey(page)).lit, { timeout: 30_000 })
    .toBeGreaterThan(0.002);
}

async function open(page: Page, query: Record<string, string | number>) {
  const params = new URLSearchParams(
    Object.entries(query).map(([key, value]) => [key, String(value)]),
  );
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(`${FIXTURE}?${params}`);
  await page.waitForFunction(() => Boolean(window.__snow));
  await settle(page);
  return errors;
}

async function jumpTo(
  page: Page,
  to: { zoom: number; pitch?: number; bearing?: number },
): Promise<void> {
  await page.evaluate((next) => {
    const map = window.__snow?.map;
    if (!map) throw new Error('no map');
    map.jumpTo({
      zoom: next.zoom,
      ...(next.pitch === undefined ? {} : { pitch: next.pitch }),
      ...(next.bearing === undefined ? {} : { bearing: next.bearing }),
    });
  }, to);
  // The layer repaints itself; three frames are enough for a settled view, and a
  // second of it covers the compute passes that follow.
  await page.waitForTimeout(1200);
}

declare global {
  interface Window {
    __snow?: {
      map: import('maplibre-gl').Map;
      layer: import('../../src/index').MaplibreSnowLayer;
    };
  }
}

test('draws over a map that is not moving', async ({ page }) => {
  // The device comes up asynchronously, and MapLibre stops drawing when nothing
  // moves: a layer that waits for the next unrelated repaint can stand there
  // blank over a still map, forever. Nothing here touches the camera.
  await page.goto(`${FIXTURE}?zoom=13&pitch=55&bearing=-17`);
  await page.waitForFunction(() => Boolean(window.__snow));
  let lit = 0;
  for (let attempt = 0; attempt < 20 && lit < 0.002; attempt += 1) {
    await page.waitForTimeout(500);
    lit = (await survey(page)).lit;
  }
  console.warn(`still map: lit=${(lit * 100).toFixed(2)}%`);
  expect(lit, 'the layer never drew over a still map').toBeGreaterThan(0.002);
});

test('the snow covers the canvas at every zoom', async ({ page }) => {
  await open(page, { ...START });
  const report: string[] = [];
  const zooms = [13, 9, 11, 13, 15];

  for (const [index, zoom] of zooms.entries()) {
    if (index > 0) await jumpTo(page, { zoom });
    const view = await survey(page);
    report.push(
      `z${zoom}: lit=${(view.lit * 100).toFixed(2)}% bbox=${view.width.toFixed(2)}×${view.height.toFixed(2)} cells=${view.cells}/16`,
    );
    expect
      .soft(view.lit, `z${zoom} has too little snow to judge`)
      .toBeGreaterThan(0.002);
    expect
      .soft(view.width, `z${zoom} snow does not span the canvas`)
      .toBeGreaterThan(0.9);
    expect
      .soft(view.height, `z${zoom} snow does not span the canvas`)
      .toBeGreaterThan(0.9);
    expect.soft(view.cells, `z${zoom} leaves part of the canvas bare`).toBe(16);
  }

  test
    .info()
    .annotations.push({ type: 'survey', description: report.join(' | ') });
  console.warn(report.join('\n'));
});

test('a pitched map with globe projection still holds the snow', async ({
  page,
}) => {
  const errors = await open(page, { ...START, projection: 'globe' });
  const view = await survey(page);
  console.warn(
    `globe z${START.zoom}: lit=${(view.lit * 100).toFixed(2)}% bbox=${view.width.toFixed(2)}×${view.height.toFixed(2)} cells=${view.cells}/16`,
  );
  expect(errors, 'the layer must not log').toEqual([]);
  expect(view.cells, 'the globe view leaves the canvas bare').toBeGreaterThan(
    10,
  );
});

test('a resize keeps the snow over the canvas', async ({ page }) => {
  await open(page, { ...START });
  await page.setViewportSize({ width: 720, height: 480 });
  await page.waitForTimeout(1200);
  const view = await survey(page);
  console.warn(
    `resize 720×480: lit=${(view.lit * 100).toFixed(2)}% bbox=${view.width.toFixed(2)}×${view.height.toFixed(2)} cells=${view.cells}/16`,
  );
  expect(view.width).toBeGreaterThan(0.9);
  expect(view.height).toBeGreaterThan(0.9);
});

test('removing the layer leaves no canvas and no error behind', async ({
  page,
}) => {
  const errors = await open(page, { ...START });
  const before = await page.evaluate(
    () => document.querySelectorAll('canvas').length,
  );
  expect(before).toBe(2);

  await page.evaluate(() => {
    const map = window.__snow?.map;
    if (!map) throw new Error('no map');
    map.removeLayer('snow');
  });
  await page.waitForTimeout(500);

  const after = await page.evaluate(
    () => document.querySelectorAll('canvas').length,
  );
  expect(after, 'the overlay canvas must go with the layer').toBe(1);
  expect(errors, 'removal must not log').toEqual([]);

  const stillThere = await page.evaluate(() => {
    const map = window.__snow?.map;
    return Boolean(map?.getLayer('snow'));
  });
  expect(stillThere).toBe(false);
});
