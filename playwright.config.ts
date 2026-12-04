import { defineConfig } from '@playwright/test';

declare const process: { env: Record<string, string | undefined> };

// PW_CHROMIUM: path of a Chromium to use instead of Playwright's own download (e.g. in a container that has one).
// The WebGL flags let headless Chromium render with its software rasteriser when there is no GPU.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4321/cosmic-voyage/',
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      executablePath: process.env.PW_CHROMIUM || undefined,
      args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  webServer: { command: 'pnpm preview --port 4321', url: 'http://localhost:4321/cosmic-voyage/', reuseExistingServer: true },
});
