import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  "img-src 'self' data: https://cards.scryfall.io", "media-src 'self' blob:", "connect-src 'self' https://cards.scryfall.io", "manifest-src 'self'", "frame-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ');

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
    VitePWA({
      registerType: 'prompt',
      manifest: {
        name: 'Manahoard', short_name: 'Manahoard', description: 'Search and organise your Magic: The Gathering collection.',
        display: 'standalone', orientation: 'any', start_url: '.', scope: '.', background_color: '#f3f4f6', theme_color: '#ffffff',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The address is shared with Overboard; every cache of this app carries its name.
        cacheId: 'manahoard',
        // Pictures of the very first visit are kept as well.
        clientsClaim: true,
        // The catalogue is not precached: the worker loads, checks and keeps it itself.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,wasm,txt}'],
        globIgnores: ['data/**'],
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
