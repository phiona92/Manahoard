/** Writes public/licenses.txt: the licence of Manahoard and of everything that ends up in the build. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const bundled = [
  'react', 'react-dom', 'scheduler', 'zustand', 'dexie', '@tanstack/react-virtual', '@tanstack/virtual-core', 'lucide-react', 'qrcode-generator', 'jsqr',
  '@sqlite.org/sqlite-wasm', '@fontsource-variable/instrument-sans', 'vite-plugin-pwa', 'workbox-window', 'workbox-core', 'workbox-precaching',
  'workbox-routing', 'workbox-strategies', 'workbox-expiration', 'workbox-cacheable-response', 'idb',
];
const mit = readFileSync('LICENSE', 'utf8').split('\n').slice(4).join('\n').trim();
// This package names its licence and author but ships no licence file.
const missing: Record<string, string> = {
  'qrcode-generator': `Copyright (c) 2009 Kazuhiko Arase\nThe word "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.\n\n${mit}`,
};

const rule = '='.repeat(78);
const parts = [`Manahoard\n${rule}\n\n${readFileSync('LICENSE', 'utf8').trim()}`];
for (const name of bundled) {
  const dir = `node_modules/${name}`;
  const { version, license } = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')) as { version: string; license: string };
  const file = [`${dir}/LICENSE`, `${dir}/LICENSE.md`].find((f) => existsSync(f)), text = file ? readFileSync(file, 'utf8') : missing[name];
  if (!text) throw new Error(`No licence text for ${name}`);
  parts.push(`${name} ${version} (${license})\n${rule}\n\n${text.trim()}`);
}
// Letters of these fonts are part of the scanner as small pictures.
const ofl = readFileSync('node_modules/@fontsource-variable/instrument-sans/LICENSE', 'utf8');
parts.push(`Fonts in scanner/glyphs.ts, scanner/serif.ts and scanner/typeglyphs.ts (OFL-1.1)\n${rule}\n
Copyright 2011 The Montserrat Project Authors (https://github.com/JulietaUla/Montserrat)
Copyright 2010 The Crimson Text Project Authors (https://github.com/googlefonts/Crimson)
Copyright 2020 The Newsreader Project Authors (http://github.com/productiontype/Newsreader)
Copyright 2022 The Gelasio Project Authors (https://github.com/SorkinType/Gelasio) Gelasio-Italic[wght].ttf: Copyright 2022 The Gelasio Project Author
Copyright 2012 The Libre Caslon Text Project Authors (https://github.com/impallari/Libre-Caslon-Text) LibreCaslonText-Italic.ttf: Copyright 2012 The L
\n${ofl.slice(ofl.indexOf('This Font Software is licensed'))}`);
writeFileSync('public/licenses.txt', `${parts.join('\n\n\n')}\n`);
console.log(`${bundled.length} licences written`);
