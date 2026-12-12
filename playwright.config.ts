import { defineConfig } from '@playwright/test';

/** The dev server port; a second checkout can run beside the first. */
const port = Number(process.env.SNOW_PORT ?? 4199);

/**
 * The snow layer runs its particles on the GPU through WebGPU, so the browser
 * is the only place the bug shows. Chromium is the desktop reference at
 * 1440×900; the fixture page is a black basemap so every light pixel is a flake.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  // A headless WebGPU device occasionally fails to come up at all; a fresh page
  // is the only recovery, and it is not what this suite is testing.
  retries: 2,
  workers: 1,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: {
        browserName: 'chromium',
        // The full Chromium build in new headless mode keeps GPU rasterisation
        // and a WebGPU adapter; the headless shell falls back to SwiftShader.
        channel: 'chromium',
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
        launchOptions: {
          args: [
            '--enable-unsafe-webgpu',
            '--enable-features=Vulkan',
            '--use-angle=metal',
          ],
        },
      },
    },
  ],
  webServer: {
    command: `nice -n 10 ./node_modules/.bin/vp dev . --port ${port} --strictPort`,
    url: `http://localhost:${port}/tests/fixtures/index.html`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
