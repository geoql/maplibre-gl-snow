/// <reference path="../env.d.ts" />
import { expect, test, type Page } from '@playwright/test';

const FIXTURE = '/tests/fixtures/index.html';

/** Frozen weather: the only thing left that can move a flake is the camera. */
/**
 * Frozen weather with the flakes on the ground plane: the camera is the only
 * thing left that can move a flake, and being above the ground (which parallaxes,
 * as a real flake does) cannot blur the answer.
 */
const STILL = {
  zoom: 13,
  pitch: 0,
  bearing: 0,
  intensity: 0,
  speed: 0,
  altitude: 0,
};

interface Blob {
  x: number;
  y: number;
  area: number;
}

interface Field {
  blobs: Blob[];
  /** Lit pixels as a share of the canvas, in percent. */
  lit: number;
  /** 4×4 cells that hold a flake, of 16. */
  cells: number;
  width: number;
  height: number;
}

/**
 * The flakes on the layer's canvas, as points.
 *
 * The page draws nothing but a black background, so a lit pixel is a flake. A blob
 * is an 8-connected run of lit pixels and its centroid is one flake.
 */
async function field(page: Page): Promise<Field> {
  const shot = await page.locator('#snow-measure').screenshot();
  return page.evaluate(async (png) => {
    const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d context');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const width = bitmap.width;
    const height = bitmap.height;

    const lit = new Uint8Array(width * height);
    let litCount = 0;
    const cells = new Array<number>(16).fill(0);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const at = (y * width + x) * 4;
        const luma =
          (data[at] ?? 0) * 0.2126 +
          (data[at + 1] ?? 0) * 0.7152 +
          (data[at + 2] ?? 0) * 0.0722;
        if (luma < 60) continue;
        lit[y * width + x] = 1;
        litCount += 1;
        cells[
          Math.min(3, Math.floor((y / height) * 4)) * 4 +
            Math.min(3, Math.floor((x / width) * 4))
        ] += 1;
      }
    }

    // 8-connected components, iteratively so a dense frame cannot blow the stack.
    const blobs: { x: number; y: number; area: number }[] = [];
    const seen = new Uint8Array(width * height);
    const stack: number[] = [];
    for (let start = 0; start < lit.length; start += 1) {
      if (!lit[start] || seen[start]) continue;
      stack.length = 0;
      stack.push(start);
      seen[start] = 1;
      let count = 0;
      let sumX = 0;
      let sumY = 0;
      while (stack.length) {
        const at = stack.pop() as number;
        const x = at % width;
        const y = (at - x) / width;
        count += 1;
        sumX += x;
        sumY += y;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const next = ny * width + nx;
            if (!lit[next] || seen[next]) continue;
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
      if (count < 3) continue;
      blobs.push({ x: sumX / count, y: sumY / count, area: count });
    }

    return {
      blobs,
      lit: Number(((litCount / (width * height)) * 100).toFixed(2)),
      cells: cells.filter((count) => count > 0).length,
      width,
      height,
    };
  }, shot.toString('base64'));
}

/**
 * Lit share and cell coverage, cheap enough to sample every animation frame: a
 * JPEG of the layer's canvas straight from the compositor, counted in the page.
 */
const cdpFor = new WeakMap<
  Page,
  { send: (m: string, p: unknown) => Promise<{ data: string }> }
>();

async function fastField(
  page: Page,
): Promise<{ lit: number; cells: number; brightness: number }> {
  let cdp = cdpFor.get(page);
  if (!cdp) {
    const session = await page.context().newCDPSession(page);
    cdp = session as unknown as {
      send: (m: string, p: unknown) => Promise<{ data: string }>;
    };
    cdpFor.set(page, cdp);
  }
  const box = await page.locator('#snow-measure').boundingBox();
  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 90,
    clip: box
      ? { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 }
      : undefined,
  });
  return page.evaluate(async (png) => {
    const blob = await (await fetch(`data:image/jpeg;base64,${png}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d context');
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    let lit = 0;
    let lumaSum = 0;
    const cells = new Array<number>(16).fill(0);
    for (let y = 0; y < bitmap.height; y += 1) {
      for (let x = 0; x < bitmap.width; x += 1) {
        const at = (y * bitmap.width + x) * 4;
        const luma =
          (data[at] ?? 0) * 0.2126 +
          (data[at + 1] ?? 0) * 0.7152 +
          (data[at + 2] ?? 0) * 0.0722;
        lumaSum += luma;
        if (luma < 60) continue;
        lit += 1;
        cells[
          Math.min(3, Math.floor((y / bitmap.height) * 4)) * 4 +
            Math.min(3, Math.floor((x / bitmap.width) * 4))
        ] += 1;
      }
    }
    return {
      lit: Number(((lit / (bitmap.width * bitmap.height)) * 100).toFixed(2)),
      // Linear in the flakes' opacity, unlike the lit count, which steps when a
      // flake crosses the threshold. This is what a fade has to be judged on.
      brightness: Number(
        ((lumaSum / (bitmap.width * bitmap.height) / 255) * 100).toFixed(3),
      ),
      cells: cells.filter((count) => count > 0).length,
    };
  }, shot.data);
}

const isolate = (page: Page) =>
  page.evaluate(() => {
    const overlays = [...document.querySelectorAll('canvas')].filter(
      (c) => !c.classList.contains('maplibregl-canvas'),
    );
    const overlay = overlays[0];
    if (!overlay) return null;
    overlay.id = 'snow-measure';
    const mapCanvas = document.querySelector('.maplibregl-canvas');
    if (mapCanvas) (mapCanvas as HTMLElement).style.opacity = '0';
    document.documentElement.style.background = '#000';
    document.body.style.background = '#000';
    const map = document.getElementById('map');
    if (map) map.style.background = '#000';
    return true;
  });

async function open(page: Page, query: Record<string, string | number>) {
  const params = new URLSearchParams(
    Object.entries(query).map(([key, value]) => [key, String(value)]),
  );
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(`${FIXTURE}?${params}`);
  await page.waitForFunction(() => Boolean(window.__snow));
  // The device comes up asynchronously; wait for flakes, not for a timer.
  await expect
    .poll(
      async () => {
        await isolate(page);
        return (await field(page)).lit;
      },
      { timeout: 45_000 },
    )
    .toBeGreaterThan(0.1);
  return errors;
}

/** A camera move that has finished before the next frame is taken. */
const jump = (page: Page, options: Record<string, unknown>) =>
  page
    .evaluate(
      (next) => window.__snow.map.jumpTo(next as never),
      options as never,
    )
    .then(() => page.waitForTimeout(600));

/**
 * The place under each flake, read with MapLibre's own projection while the
 * camera is still where frame A was taken. Projecting these after the move is the
 * ground truth a flake on the ground plane has to land on — at any pitch, bearing
 * or zoom, because it is the same maths that draws the basemap.
 */
const groundUnder = (page: Page, blobs: Blob[]) =>
  page.evaluate(
    (points) =>
      points.map(([x, y]) => {
        const place = window.__snow.map.unproject([x, y]);
        return { lng: place.lng, lat: place.lat };
      }),
    blobs.map((blob) => [blob.x, blob.y] as [number, number]),
  );

/** Where those places land now. */
const projectMany = (page: Page, places: { lng: number; lat: number }[]) =>
  page.evaluate(
    (list) =>
      list.map((place) => {
        const at = window.__snow.map.project([place.lng, place.lat]);
        return { x: at.x, y: at.y };
      }),
    places,
  );

/** Where a place on the ground projects, so the expectation is MapLibre's own. */
const project = (page: Page, lngLat: [number, number]) =>
  page.evaluate(([lng, lat]: [number, number]) => {
    const at = window.__snow.map.project([lng, lat]);
    return { x: at.x, y: at.y };
  }, lngLat);

interface Match {
  shift: { x: number; y: number };
  matched: number;
  judged: number;
  /** Flakes the answer cannot be given for: merged, or landing on each other. */
  excluded: number;
}

/**
 * How well one frame's flakes turn up where the ground says they should.
 *
 * Every pair of blobs votes for a displacement; the winner is the displacement
 * most flakes agree on. Then each flake of `a` whose predicted partner lands
 * inside the canvas is checked for a blob within 2 px, so the flakes that left the
 * edge cannot flatter the share.
 */
function correlate(
  a: Field,
  b: Field,
  predicts: (blob: Blob, index: number) => { x: number; y: number } | null,
): Match {
  const bins = new Map<string, number>();
  for (const from of a.blobs) {
    for (const to of b.blobs) {
      const dx = Math.round(to.x - from.x);
      const dy = Math.round(to.y - from.y);
      if (Math.abs(dx) > 300 || Math.abs(dy) > 300) continue;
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
  // Predictions that land on top of each other cannot be told apart: whichever
  // blob is there is a partner for both, so neither flake is judged.
  const crowded = a.blobs.map((_blob, index) => {
    const mine = predicts(a.blobs[index] as Blob, index);
    if (!mine) return true;
    return a.blobs.some((other, otherIndex) => {
      if (otherIndex === index) return false;
      const theirs = predicts(other, otherIndex);
      // Two flakes closer than a flake's own width merge into one blob when they
      // land, and the pair then has no single partner.
      return (
        theirs !== null && Math.hypot(theirs.x - mine.x, theirs.y - mine.y) < 8
      );
    });
  });

  let matched = 0;
  let judged = 0;
  let excluded = 0;
  for (const [index, from] of a.blobs.entries()) {
    // A blob of two merged flakes has no single partner once the camera moves and
    // the pair separates, so it cannot be judged either way.
    if (from.area > 70 || crowded[index]) {
      excluded += 1;
      continue;
    }
    const expected = predicts(from, index);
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
  return {
    shift: { x: best.dx, y: best.dy },
    matched: judged ? matched / judged : 0,
    judged,
    excluded,
  };
}

test('a still camera leaves every flake where it is', async ({ page }) => {
  await open(page, STILL);
  const before = await field(page);
  await page.waitForTimeout(600);
  const after = await field(page);
  const result = correlate(before, after, (blob) => ({ x: blob.x, y: blob.y }));
  console.warn(
    `still control: ${before.blobs.length} → ${after.blobs.length} blobs, shift ${JSON.stringify(result.shift)}, matched ${(result.matched * 100).toFixed(1)}% of ${result.judged}`,
  );
  expect(result.matched).toBeGreaterThanOrEqual(0.99);
});

/**
 * Freeze the weather, take a frame, move the camera, take another, and ask
 * whether every flake landed where the ground under it went — MapLibre's own
 * projection supplies that answer, so the layer cannot grade its own homework.
 */
async function anchoringCase(
  page: Page,
  move: (page: Page) => Promise<{ screen: { x: number; y: number } }>,
  label: string,
  tolerance: number,
  floor: number,
  expectShift: boolean,
): Promise<void> {
  const before = await field(page);
  const places = await groundUnder(page, before.blobs);
  const expected = await move(page);
  const after = await field(page);
  const predicted = await projectMany(page, places);
  const result = correlate(
    before,
    after,
    (_blob, index) => predicted[index] ?? null,
  );
  console.warn(
    `${label}: ground moved ${JSON.stringify(expected.screen)}, flakes voted ${JSON.stringify(result.shift)}, matched ${(result.matched * 100).toFixed(1)}% of ${result.judged} judged (${result.excluded} excluded as merged)`,
  );
  expect(result.judged).toBeGreaterThan(400);
  if (expectShift) {
    expect(Math.abs(result.shift.x - expected.screen.x)).toBeLessThanOrEqual(
      tolerance,
    );
    expect(Math.abs(result.shift.y - expected.screen.y)).toBeLessThanOrEqual(
      tolerance,
    );
  }
  expect(result.matched).toBeGreaterThanOrEqual(floor);
}

/** The screen movement of the map's centre, from MapLibre's projection alone. */
async function moveAndMeasure(
  page: Page,
  options: Record<string, unknown>,
): Promise<{ screen: { x: number; y: number } }> {
  const centre = await page.evaluate(() => {
    const c = window.__snow.map.getCenter();
    return { lng: c.lng, lat: c.lat };
  });
  const origin = await project(page, [centre.lng, centre.lat]);
  await jump(page, options);
  const moved = await project(page, [centre.lng, centre.lat]);
  return { screen: { x: moved.x - origin.x, y: moved.y - origin.y } };
}

test('a pan carries the flakes with the ground', async ({ page }) => {
  const errors = await open(page, STILL);
  await anchoringCase(
    page,
    async (p) => {
      const target = await p.evaluate(() => {
        const map = window.__snow.map;
        const canvas = map.getCanvas();
        const at = map.unproject([
          canvas.clientWidth / 2 + 120,
          canvas.clientHeight / 2 + 80,
        ]);
        return { lng: at.lng, lat: at.lat };
      });
      return moveAndMeasure(p, { center: [target.lng, target.lat] });
    },
    'pan 120 × 80 px',
    1,
    0.9,
    true,
  );
  expect(errors).toEqual([]);
});

test('a pan on a pitched map carries them too', async ({ page }) => {
  await open(page, { ...STILL, pitch: 55, bearing: -17 });
  await anchoringCase(
    page,
    async (p) => {
      const target = await p.evaluate(() => {
        const map = window.__snow.map;
        const canvas = map.getCanvas();
        const at = map.unproject([
          canvas.clientWidth / 2 - 90,
          canvas.clientHeight / 2 - 140,
        ]);
        return { lng: at.lng, lat: at.lat };
      });
      return moveAndMeasure(p, { center: [target.lng, target.lat] });
    },
    'pitched pan',
    3,
    0.85,
    // At a pitch the ground moves non-rigidly (near ground travels further than
    // far), so no single displacement is the expectation: the match rate is.
    false,
  );
});

test('a zoom inside an octave spreads them like the ground', async ({
  page,
}) => {
  await open(page, STILL);
  await anchoringCase(
    page,
    (p) => moveAndMeasure(p, { zoom: 13.25 }),
    'zoom +0.25',
    2,
    0.85,
    false,
  );
  await anchoringCase(
    page,
    (p) => moveAndMeasure(p, { zoom: 12.75 }),
    'zoom -0.25',
    2,
    0.85,
    false,
  );
});

test('a rotation turns them with the ground', async ({ page }) => {
  await open(page, STILL);
  await anchoringCase(
    page,
    (p) => moveAndMeasure(p, { bearing: 40 }),
    'bearing 40',
    2,
    0.85,
    false,
  );
  await anchoringCase(
    page,
    (p) => moveAndMeasure(p, { bearing: -25 }),
    'bearing -25',
    2,
    0.85,
    false,
  );
});

test('a whole level of zoom cross-fades without a pop', async ({ page }) => {
  await open(page, STILL);

  // 13.0 to 14.0 is exactly one octave: the lower one fades out, the upper in.
  await page.evaluate(() => {
    window.__snow.map.easeTo({ zoom: 14, duration: 2500 });
  });
  const frames: { lit: number; cells: number; brightness: number }[] = [];
  for (let i = 0; i < 24; i += 1) {
    const view = await fastField(page);
    frames.push(view);
    await page.waitForTimeout(120);
  }

  console.warn(
    `cross-fade lit series: ${frames.map((f) => f.lit.toFixed(1)).join(' ')}`,
  );
  console.warn(
    `cross-fade brightness series: ${frames.map((f) => f.brightness.toFixed(2)).join(' ')}`,
  );
  const lits = frames.map((frame) => frame.lit);
  const brightness = frames.map((frame) => frame.brightness);
  const median =
    [...lits].sort((a, b) => a - b)[Math.floor(lits.length / 2)] ?? 0;
  const medianBright =
    [...brightness].sort((a, b) => a - b)[Math.floor(brightness.length / 2)] ??
    0;
  let worstStep = 0;
  let worstBrightStep = 0;
  for (let i = 1; i < lits.length; i += 1) {
    worstStep = Math.max(
      worstStep,
      Math.abs((lits[i] ?? 0) - (lits[i - 1] ?? 0)),
    );
    worstBrightStep = Math.max(
      worstBrightStep,
      Math.abs((brightness[i] ?? 0) - (brightness[i - 1] ?? 0)),
    );
  }
  const bare = frames.filter((frame) => frame.cells < 16).length;
  console.warn(
    `cross-fade: ${frames.length} frames, lit ${Math.min(...lits).toFixed(2)}–${Math.max(...lits).toFixed(2)}% (median ${median.toFixed(2)}), brightness ${Math.min(...brightness).toFixed(2)}–${Math.max(...brightness).toFixed(2)} (median ${medianBright.toFixed(2)}), worst steps lit ${worstStep.toFixed(2)} / brightness ${worstBrightStep.toFixed(2)}, bare frames ${bare}`,
  );
  expect(bare).toBe(0);
  // Brightness is the honest measure of a fade; the lit count steps when a flake
  // crosses the threshold, so it is held to a much wider band.
  expect(Math.min(...brightness)).toBeGreaterThan(medianBright * 0.7);
  expect(Math.max(...brightness)).toBeLessThan(medianBright * 1.3);
  expect(worstBrightStep).toBeLessThan(medianBright * 0.15);
  expect(Math.min(...lits)).toBeGreaterThan(median * 0.4);
  expect(Math.max(...lits)).toBeLessThan(median * 2.2);
});

test('a still view with weather keeps a steady count', async ({ page }) => {
  await open(page, { zoom: 13, pitch: 55, bearing: -17 });
  const samples: number[] = [];
  for (let i = 0; i < 20; i += 1) {
    await page.waitForTimeout(500);
    samples.push((await field(page)).lit);
  }
  const mean = (values: number[]) =>
    values.reduce((a, b) => a + b, 0) / values.length;
  const early = mean(samples.slice(0, 7));
  const late = mean(samples.slice(-7));
  console.warn(
    `still 10 s: lit ${Math.min(...samples).toFixed(2)}–${Math.max(...samples).toFixed(2)}%, early ${early.toFixed(2)}% late ${late.toFixed(2)}%`,
  );
  expect(
    Math.max(...samples) / Math.max(Math.min(...samples), 0.01),
  ).toBeLessThan(1.6);
  expect(Math.abs(late - early) / Math.max(early, 0.01)).toBeLessThan(0.25);
});

test('pitch 80 and a bearing change still cover the canvas', async ({
  page,
}) => {
  await open(page, { zoom: 13, pitch: 80, bearing: 0, speed: 0 });
  const moves = [
    { pitch: 80, bearing: 0 },
    { pitch: 55, bearing: 40 },
    { pitch: 80, bearing: -60 },
    { zoom: 15, pitch: 80, bearing: -60 },
  ];
  for (const move of moves) {
    await jump(page, move);
    const view = await field(page);
    console.warn(
      `pitch ${move.pitch} bearing ${move.bearing} zoom ${move.zoom ?? 13}: lit ${view.lit}% cells ${view.cells}/16`,
    );
    expect(view.cells, `pitch ${move.pitch} bearing ${move.bearing}`).toBe(16);
    expect(view.lit).toBeGreaterThan(0.3);
  }
});
