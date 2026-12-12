/**
 * Is there a WebGPU adapter on this machine?
 *
 * The browser suite is only meaningful with one: without an adapter the layer
 * correctly draws nothing, and every assertion about where flakes are would fail
 * for a reason that has nothing to do with the code. Exit code 0 for yes.
 *
 * The probe needs a secure context, which `about:blank` is not, so it serves a
 * blank page from localhost for the length of the check.
 */
import { createServer } from 'node:http';
import { chromium } from '@playwright/test';

const server = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end('<!doctype html><title>webgpu</title>');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
const port = typeof address === 'object' && address ? address.port : 0;

const browser = await chromium.launch({
  channel: 'chromium',
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-angle=metal',
  ],
});
let ok = false;
try {
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/`);
  ok = await page.evaluate(async () => {
    const gpu = navigator.gpu;
    if (!gpu) return false;
    const adapter = await gpu.requestAdapter();
    return Boolean(adapter);
  });
} finally {
  await browser.close();
  server.close();
}
process.exit(ok ? 0 : 1);
