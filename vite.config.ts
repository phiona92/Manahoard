import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';
import { ICONS, manifestName } from './src/icons.ts';
import type { Icon } from './src/icons.ts';

// Where paired devices meet. Without it the app has no pairing, see server/README.md.
const RELAY = process.env.VITE_RELAY ? new URL(process.env.VITE_RELAY).origin : '';
const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  "img-src 'self' data: https://cards.scryfall.io", "media-src 'self' blob:", `connect-src 'self' https://cards.scryfall.io ${RELAY}`.trim(), "manifest-src 'self'", "frame-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ');

// The same app with another icon. There must be no `id`: it would be read from the root of the address, which is shared
// with Overboard. Without one the start address counts, so to the browser all of these are one and the same app.
const manifest = (icon: Icon) => ({
  name: 'Manahoard', short_name: 'Manahoard', description: 'Search and organise your Magic: The Gathering collection.', lang: 'en',
  display: 'standalone', orientation: 'any', start_url: '.', scope: '.', background_color: '#f3f4f6', theme_color: '#ffffff',
  // Installed apps only notice a new picture by its new address. Whoever redraws an icon has to rename its files.
  icons: [
    { src: `icons/${icon}-192.png`, sizes: '192x192', type: 'image/png' },
    { src: `icons/${icon}-512.png`, sizes: '512x512', type: 'image/png' },
    { src: `icons/${icon}-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
});

export default defineConfig({
  // Relative, so the build also runs from a subfolder such as GitHub Pages.
  base: './',
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  test: { include: ['tests/**/*.test.ts'] },
  plugins: [
    react(),
    // Only in builds: the dev server needs inline scripts for live reload.
    { name: 'csp', apply: 'build', transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }] },
    {
      name: 'manifests', apply: 'build',
      generateBundle() { for (const icon of ICONS) this.emitFile({ type: 'asset', fileName: manifestName(icon), source: JSON.stringify(manifest(icon)) }); },
      // Ahead of theme.js, which points it to the chosen icon.
      transformIndexHtml: () => [{ tag: 'link', attrs: { rel: 'manifest', href: `./${manifestName('neutral')}`, 'data-icon': './manifest-*.webmanifest' }, injectTo: 'head-prepend' }],
    },
    VitePWA({
      registerType: 'prompt',
      // Written by the plugin above, one for each icon.
      manifest: false,
      workbox: {
        // The address is shared with Overboard; every cache of this app carries its name.
        cacheId: 'manahoard',
        // Pictures of the very first visit are kept as well.
        clientsClaim: true,
        // The catalogue is not precached: the worker loads, checks and keeps it itself.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm,txt,webmanifest}'],
        // Only the browser wants the large icons, and only while it installs the app.
        globIgnores: ['data/**', 'icons/*-512.png'],
        navigateFallbackDenylist: [/\/data\//],
        maximumFileSizeToCacheInBytes: 6e6,
        runtimeCaching: [{
          urlPattern: /^https:\/\/cards\.scryfall\.io\//, handler: 'CacheFirst',
          options: { cacheName: 'manahoard-images', expiration: { maxEntries: 3000, maxAgeSeconds: 180 * 86400, purgeOnQuotaError: true }, cacheableResponse: { statuses: [200] } },
        }],
      },
    }),
  ],
});
