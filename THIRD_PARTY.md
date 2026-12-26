# Third-party components

Shipped with the app; the full texts are in `public/licenses.txt`:

| Component | Licence |
| --- | --- |
| React, React DOM | MIT |
| Zustand | MIT |
| Dexie | Apache-2.0 |
| TanStack Virtual | MIT |
| Lucide icons | ISC |
| qrcode-generator | MIT |
| jsQR | Apache-2.0 |
| SQLite WASM (`@sqlite.org/sqlite-wasm`) | Apache-2.0; SQLite itself is in the public domain |
| Workbox (through vite-plugin-pwa) | MIT |
| Instrument Sans (Fontsource) | OFL-1.1 |
| Montserrat SemiBold, as small pictures of letters in `scanner/glyphs.ts` (Copyright 2011 The Montserrat Project Authors) | OFL-1.1 |
| Crimson Text SemiBold, as small pictures of words in `scanner/serif.ts` (Copyright 2010 The Crimson Text Project Authors) | OFL-1.1 |
| Newsreader Medium, as small pictures of digits in `scanner/serif.ts` (Copyright 2020 The Newsreader Project Authors) | OFL-1.1 |
| Libre Caslon Text and Gelasio Bold, as small pictures of letters in `scanner/typeglyphs.ts` (Copyright 2012 The Libre Caslon Text Project Authors, 2022 The Gelasio Project Authors) | OFL-1.1 |

Used for building and testing only: sharp (Apache-2.0), Vite, Vitest, vite-plugin-pwa, fast-check (MIT), fake-indexeddb (Apache-2.0), TypeScript (Apache-2.0).

The decklists of precons come from [taw/magic-preconstructed-decks-data](https://github.com/taw/magic-preconstructed-decks-data), which MTGJSON uses as well. That repository states no licence. The lists are fetched when the catalogue is built and are not part of this repository; the app links the page each list was taken from.

Combos come from [Commander Spellbook](https://commanderspellbook.com), which publishes them as one file, invites others to build on it and asks for credit and a link back ([API description](https://backend.commanderspellbook.com/schema/), [terms](https://commanderspellbook.com/terms/)). They are fetched when the catalogue is built and are not part of this repository; every combo in the app links to its page there.

Card data and pictures are loaded from Scryfall and are not part of this repository.
