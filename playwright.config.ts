import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:4321/cosmic-voyage/', viewport: { width: 1280, height: 800 } },
  webServer: { command: 'pnpm preview --port 4321', url: 'http://localhost:4321/cosmic-voyage/', reuseExistingServer: true },
});
