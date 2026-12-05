// @ts-check
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

// The same build is served from https://atlantis381.top/cosmic-voyage/ (the VPS, canonical) and
// https://atlantis138.github.io/cosmic-voyage/ (GitHub Pages, backup); data files live under <base>/data/
// (deployed from the `data` branch, see .github/workflows/deploy.yml and docs/ARCHITECTURE.md §8).
export default defineConfig({
  site: 'https://atlantis381.top',
  base: '/cosmic-voyage',
  trailingSlash: 'always',
  output: 'static',
  integrations: [react(), mdx()],
  vite: { build: { chunkSizeWarningLimit: 1200 } },
});
