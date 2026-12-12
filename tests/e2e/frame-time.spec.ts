/// <reference path="../env.d.ts" />
import { expect, test } from '@playwright/test';

const FIXTURE = '/tests/fixtures/index.html';

/**
 * Frame time at the two counts the layer is judged at, measured on the page's own
 * frame loop: the layer asks for a repaint every frame, so the interval between
 * animation frames is the cost of drawing it (a stalled frame is a long one).
 *
 * The numbers are printed for comparison across versions; the assertion only
 * catches a collapse, because a shared machine's absolute frame rate is not a
 * stable thing to test.
 */
async function frameTimes(
  page: import('@playwright/test').Page,
  frames: number,
) {
  return page.evaluate(async (count) => {
    const gaps: number[] = [];
    await new Promise<void>((resolve) => {
      let last = performance.now();
      let seen = 0;
      const tick = () => {
        const now = performance.now();
        gaps.push(now - last);
        last = now;
        seen += 1;
        if (seen >= count) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const sorted = gaps.slice(5).sort((a, b) => a - b);
    const at = (share: number) =>
      Number((sorted[Math.floor(sorted.length * share)] ?? 0).toFixed(1));
    return { p50: at(0.5), p95: at(0.95), frames: sorted.length };
  }, frames);
}

test('frame time holds at the default count and at 20,000 flakes', async ({
  page,
}) => {
  await page.goto(`${FIXTURE}?zoom=13&pitch=55&bearing=-17&style=dark`);
  await page.waitForFunction(() => Boolean(window.__snow));
  await expect
    .poll(async () => page.evaluate(() => window.__snow.map.loaded()), {
      timeout: 45_000,
    })
    .toBe(true);
  await page.waitForTimeout(4000);

  const normal = await frameTimes(page, 180);
  await page.evaluate(() => window.__snow.layer.setDensity(1));
  await page.waitForTimeout(2500);
  const heavy = await frameTimes(page, 180);

  const count = await page.evaluate(() => {
    const canvases = [...document.querySelectorAll('canvas')];
    return canvases.length;
  });
  console.warn(
    `frame time: default ${normal.p50}/${normal.p95} ms p50/p95, 20,000 flakes ${heavy.p50}/${heavy.p95} ms (${normal.frames} and ${heavy.frames} frames, ${count} canvases)`,
  );
  expect(normal.p95, 'the default count collapses').toBeLessThan(34);
  expect(heavy.p95, '20,000 flakes collapse').toBeLessThan(34);
});
