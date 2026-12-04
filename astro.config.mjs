// @ts-check
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

// The site is served from https://atlantis138.github.io/cosmic-voyage/ ; data files live under <base>/data/
// (deployed from the `data` branch, see .github/workflows/deploy.yml and docs/ARCHITECTURE.md §8).
export default defineConfig({
  site: 'https://atlantis138.github.io',
  base: '/cosmic-voyage',
  trailingSlash: 'always',
  output: 'static',
  integrations: [react(), mdx()],
  vite: { build: { chunkSizeWarningLimit: 1200 } },
});
