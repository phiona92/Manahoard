# Brief: build Manahoard

You are a senior developer with experience in offline-first web apps and computer vision in the browser, and you know Magic: The Gathering well. Build **Manahoard**, an open-source, lean alternative to well-known collection apps: scan Magic cards by camera, search the collection, manage folders and decks, everything stored locally and in sync between devices. Later, Manahoard will be connected to **Overboard**, my virtual token board.

## 0. How to work

1. First read this brief and everything in `design/`. Then look for an Overboard repository (a neighbouring folder or a path I name). If it exists, take over stack, design tokens and components from there. If it does not, the tokens in section 2 apply.
2. Write `docs/PLAN.md` with architecture, phases and open questions, and wait for my OK before you write code.
3. Work in phases (section 11). At the end of each phase: tests green, short demo instructions, commit, stop.
4. Points marked **[CHECK]** are assumptions. Verify them against the current documentation or with a small experiment before you build on them, and note the result in `docs/DECISIONS.md`.
5. Disagree with me if something in the brief is technically wrong or needlessly complicated.

Code, comments and README in English. Interface in two languages (German, English) from the first screen on, defaulting to the browser language.

## 1. Scope

**In:** scanner, collection with search, folders, decks with markers, pull list, wish list, lending, import and export, local storage, sync, handoff to Overboard.

**Out:** own server, user accounts, price history, marketplace, social features, rules engine, game simulator, AI deck building.

## 2. Design

`design/` contains the mockup: `*.dc.html` are readable HTML templates with all measurements and colours inline, `screens-*.png` are pictures of them. Implement them faithfully, but as components of your own. Do not copy the files and do not include `support.js`.

| File | Screen |
| --- | --- |
| `Main` | Collection, desktop and tablet |
| `Deck` | Deck with status, pull list, tokens |
| `Scan` | Scanner on the phone |
| `Version` | Choose the printing when the scan is ambiguous |
| `Mobil` | Collection on the phone with bottom sheet |
| `Import` | Import with list of lines to check |
| `Speicher` | Storage and sync |

**Taken over from Overboard:** toolbar at the top, dynamic grid, a tile is a stack of identical cards, `×N` badge at the top right, vertical bar to the left of the selected tile with the scope button (all, 1, number) at the very top, bar at the bottom edge, bottom sheet instead of sidebar on the phone.

**New in Manahoard:** deck markers as index tabs on the right edge of the card, with a two-letter code and the deck colour.
- solid: the copy is physically in the deck
- dashed: planned for the deck, still lies elsewhere
- yellow `!`: planned more often than available

**Tokens:** surface `#F3F4F6`, card `#FFFFFF`, text `#17191C`, secondary text `#4A5058` / `#5B6169`, lines `#DADDE2` / `#C6CAD1`, selection `#1F6FD6` on `#E6F0FC`, main button `#17191C`, success `#1D6B45` on `#E3F3EA`, warning `#6B4200` on `#FCEFD3`, error `#8F241D` on `#FBE6E4`. Radius 8 px for controls, 12 px for surfaces. Typeface Instrument Sans, self-hosted. Derive a dark colour scheme yourself.

**Rules:**
- The grid never jumps. The space for the bar is reserved.
- Meaning is never carried by colour alone: markers always have a code and a label for screen readers.
- Touch targets at least 44 px. Everything can be operated by keyboard.
- Overlays never cover the artist's name and copyright line of a card picture. Do not distort, recolour or crop pictures (Scryfall's image rules).
- Virtualise lists. 10,000 stacks have to scroll smoothly.

## 3. Architecture

Static PWA without a backend, hosted on GitHub Pages.

- **Vite, React, TypeScript strict**, unless Overboard dictates otherwise.
- **Two separate sets of data, never to be mixed:**
  - *Catalogue* (all Magic cards, read-only, replaceable): SQLite WASM with FTS5 in OPFS, VFS `opfs-sahpool`. This VFS needs no COOP/COEP headers, which is decisive on GitHub Pages, but allows only one open connection. So route access from several tabs through a leader tab (Web Locks plus BroadcastChannel).
  - *User data* (collection, decks, folders, irreplaceable): IndexedDB through Dexie with live queries.
- **Recognition:** ONNX Runtime Web in a worker, WebGPU with WASM fallback.
- **Monorepo with pnpm:** `apps/manahoard`, `packages/catalog` (data pipeline and access), `packages/scanner` (no UI, testable on its own), `packages/sync`, `packages/ui` (shared with Overboard), `packages/contracts` (handoff format).
- Licence MIT. Check the licence of every dependency and every model and document it in `THIRD_PARTY.md`.

## 4. Data model

```ts
type Finish = 'nonfoil' | 'foil' | 'etched';
type Condition = 'MT' | 'NM' | 'EX' | 'GD' | 'LP' | 'PL' | 'PO'; // Cardmarket scale

interface Stack {            // one tile
  id: string;                // deterministic hash over all fields below except qty
  setCode: string; collectorNumber: string; lang: string; // identity of the printing
  finish: Finish; condition: Condition;
  proxy: boolean; altered: boolean; misprint: boolean; signed: boolean;
  locationId: string;        // exactly one physical place
  qty: number;               // derived from the counter, see sync
}
interface Location { id: string; kind: 'box' | 'binder' | 'deck' | 'lent' | 'unsorted'; name: string; color?: string; code?: string; parentId?: string }
interface DeckSlot { id: string; deckId: string; oracleId: string; pinned?: { setCode: string; collectorNumber: string; lang?: string }; qty: number; board: 'commander' | 'main' | 'side' | 'maybe' }
interface Acquisition { id: string; stackId: string; qty: number; price?: number; currency?: string; date?: string; importId?: string } // immutable
```

**Guiding idea:** A *decklist* says what a deck should have. The *place* says where a card really is. Keeping the two apart is the core of the app.

- A change to part of a stack splits it; identical stacks merge.
- The status of each deck slot is **computed and never stored**: 1. is in the deck, 2. is free in a folder, 3. is in another deck, 4. is missing. The allocation is deterministic, and decks have an order of priority.
- A stack is `free` as far as it is not in a deck, not planned and not lent.
- Basic lands are left out of conflicts and the pull list by default (setting).
- Proxies count only if the deck allows proxies.
- “Move” relocates copies. Ticking off an entry in the pull list is exactly such a move.
- Everything can be undone, even a whole import or a scanned pile.

## 5. Catalogue pipeline

A GitHub Action runs weekly and at the push of a button. It streams the Scryfall bulk files (never load them into memory whole, “All Cards” is several GB) and produces versioned artefacts:

1. `catalog-core.sqlite`: oracle data, all printings, sets, legality, colour identity, keywords, `all_parts` for tokens, flag for Game Changers **[CHECK: field name in the Scryfall API]**, FTS5 index.
2. `lang-<code>.sqlite`: printed names, type lines and texts per language. German and English are standard; further ones are loaded from the settings.
3. `scan-index.bin`: image vectors for the scanner (section 6).
4. `manifest.json`: version, size and SHA-256 per file.

- The browser never loads bulk files directly. It loads only these artefacts, verifies the checksum and swaps only after the download is complete.
- Delivery through GitHub Pages. Release assets probably have no CORS headers **[CHECK]**. Split files over 100 MB.
- Card pictures come from `*.scryfall.io` and are kept in a cache with an upper limit. Never load all of them in advance.
- Live calls to `api.scryfall.com` only as a fallback for brand-new cards, through a queue with at most 2 requests per second, `Accept` header set, answers cached for at least 24 hours. Back off on 429.

## 6. Scanner

This is the riskiest part. Build it as a funnel: cheap, robust steps first, then targeted steps that only have to decide between a few candidates.

**Why one feature is not enough:** The picture identifies the card, but not reliably the printing (same picture in several sets) and hardly the language. The collector number determines the printing exactly, but it is tiny, reflects light and is missing on old cards. That is why signals are combined.

### Steps

1. **Camera:** rear camera, highest available resolution. The line at the bottom left is only about 1 to 1.5 mm high; at 1080p that is a few pixels. Detection runs on a reduced picture, all text crops come from the original picture.
2. **Find the corners:** `dhvazquez/mtg_card_pose_estimation` on Hugging Face (MIT, ONNX fp16, about 7 MB, 640×640 input, four corner points, built for ONNX Runtime Web). Fallback: contour search with OpenCV.js.
3. **Quality gate:** sharpness, size in the frame, movement, blown-out areas. Only good pictures go on, otherwise a concrete hint (“move closer”, “glare at the bottom left”).
4. **Rectify** by homography, and recognise cards turned by 180° too.
5. **Image vector:** `dhvazquez/mtg_card_identification_embeddings` (MIT, EfficientNet-Lite0, 448×320, 256 dimensions, int8 about 4 MB, fp16 about 7 MB). Cosine search over `scan-index.bin`, top 20. The index stores one int8 vector per *visually distinguishable* version (illustration, frame, border, layout) and points to all printings of that version.
6. **Read the collector line:** OCR on the crop at the bottom left, with PP-OCRv5 mobile (text recognition only, the position is known). Since the 2014 frame, number, set code and language are printed there. Evaluate with patterns and admit only combinations that are valid in the catalogue. Catch mix-ups such as `0/O`, `1/I`, `8/B` through weighted edit distance. Map printed language codes to Scryfall codes (`SP→es`, `JP→ja`, `KR→ko`, `CS→zhs`, `CT→zht`).
7. **Read the title:** OCR on the title line, fuzzy matching with the printed names of all installed languages. Gives the language of old cards and serves as a cross-check for the picture.
8. **Set symbol:** only if several printings are still left after that. Compare the symbol crop with the symbols of the remaining candidates, not with all sets.
9. **Decide:** merge the signals into one calibrated score, vote over 3 to 5 pictures. Accept automatically only with a high score **and** a clear lead over the runner-up, otherwise show the `Version` screen. Better to ask once too often than to silently book the wrong printing. Derive thresholds from the test data, do not guess them.

### Special cases

- **The List / Mystery Booster:** carries the original set code plus a small planeswalker symbol at the bottom left. Treat it as a printing of its own (`plst`).
- **Older cards:** no collector number before 1998, no language code until 2014. There, picture, title, frame and symbol decide.
- **Foil:** On newer frames, there is a star instead of a dot between set and language **[CHECK: reliability]**. Use it only as a suggestion, never infer foil from shine. In addition, a switch “the whole pile is foil”.
- Double-faced cards (both sides in the index), split, adventure, saga, battle, full art, borderless, tokens, art series, card back (“please turn over”).
- Cards in sleeves, dark card on a dark table, fingers in the picture.

### Use

- State machine: empty, moving, still, recognised, locked, waiting for change. A card that stays put never counts twice. The same card again only counts once it has left the picture, or through `+1`.
- Choose the destination in advance (folder or deck), optionally fix set and language.
- Unclear cards do not hold up the flow; they land in the pile as “open”. The pile survives closing the app.
- Camera pictures never leave the device. The app says so too.

### Measuring

`packages/scanner` gets a benchmark command (`pnpm bench:scan`) with a folder of labelled photos. I supply at least 200 real photos (German and English, old and new, foil, sleeves). The published figures of the models mostly come from synthetic data, so rely on this measurement only.

Goals (set by me, to be reassessed after the first run):
- right card at least 98%
- right printing for cards from 2015 on at least 95%
- wrong automatic acceptance below 0.5%
- under 1 second per card on a mid-range phone

## 7. Import and export

- **Import:** CSV (including `Binder Name` and `Binder Type`, which become folders and decks), Moxfield, Archidekt, Deckbox, Dragon Shield, Delver Lens, plus free text lists (`1 Sol Ring (C21) 263 *F*`) and any CSV with column mapping.
- Automatic format detection from the header line. Mind separators, BOM and decimal commas.
- Resolve in this order: Scryfall ID, then set plus number plus language, then name plus set, then fuzzy name in all languages. **Caution:** At Scryfall, every language version has its own ID. Check with my real export whether ID and language column match.
- Preview before writing, show only problem lines, errors can be saved as CSV, can be undone as a whole afterwards.
- Cards already there: “match the collection” (default, importing repeatedly doubles nothing) or “add the quantities”.
- **Export:** CSV (compatible with other apps), text list, Cardmarket wants list, complete JSON backup. Export plus renewed import has to give the same collection (test).

## 8. Storage and sync

Three stages. The first is always active, the others come on top.

1. **Browser:** IndexedDB, request `navigator.storage.persist()`. Safari deletes the data of sites that are not installed after seven days without use, so on iOS clearly lead people to install to the Home Screen and warn of data loss. The installed app has its own storage, separate from Safari.
2. **Folder on the device:** `showDirectoryPicker()`, Chromium only (desktop and Android). If the folder lies in the OneDrive, Nextcloud or iCloud directory, that already is cloud sync without an API. Remember the handle in IndexedDB, ask kindly for renewed permission.
3. **Cloud account directly:** for iOS, Safari and Firefox. Interface `SyncTarget` with `list`, `read`, `write`, `delete`. First adapter: **OneDrive** through MSAL.js with `Files.ReadWrite.AppFolder`, which sees only the folder `Apps/Manahoard`. The same folder can be reached through stage 2, so laptop and iPhone use the same files. Then Dropbox; WebDAV only if the server has a suitable CORS configuration. At Microsoft, refresh tokens for browser apps are usually valid for only 24 hours, so provide silent renewal and an unobtrusive “sign in again” state. **[CHECK: behaviour with personal accounts and token lifetimes at Dropbox]**

**Sync method** (state-based CRDT, no “last file wins”):
- Every device writes **only its own file** `state-<deviceId>.json.gz` and reads those of the others. That way, conflict copies never arise.
- Simple fields: last writer wins per field, with a hybrid logical clock.
- Quantities: counters with additions and removals per device. If laptop and phone each add one card offline, there are two afterwards.
- Stack IDs are deterministic, so equal stacks from two devices merge by themselves.
- Deletions as tombstones. If a quantity becomes negative by calculation, set it to 0 and show a notice.
- Schema version in every file. An older app never writes over newer data.
- Property tests: merging is commutative, associative, idempotent.

Only user data is synced, never catalogue, pictures or models. Daily local backup with the last 10 states, plus a manual one as a file.

## 9. Search and extras

- **Search** in under 50 ms with 10,000 stacks, tolerant of typing errors, in German and English at once (“Blitzschlag” finds Lightning Bolt).
- Subset of the Scryfall syntax: `t: o: c: id: mv: set: r: is: lang:` plus filters of our own with German aliases: `free:yes` / `frei:ja`, `in:<deck>`, `loc:"Rote Box"` / `ort:`, `qty>4`.
- **Pull list** grouped by place, across all decks or for one.
- **Check a deck by scanning:** scan through the deck, show differences from the list.
- **Sorting mode:** scan a card, the app says “Red Box” or “missing in deck Fractals”.
- **Take a deck apart:** all cards back to one place in a single step.
- **Commander check:** 100 cards, singleton, colour identity, banned list, number of Game Changers. Do not claim an automatic bracket rating.
- **Lending** with name and date.

## 10. Connection to Overboard

`packages/contracts` contains a versioned format validated with Zod:

```ts
interface DeckHandoffV1 {
  schema: 'manahoard.deck/1';
  deck: { id: string; name: string; code: string; color: string };
  tokens: { scryfallId: string; oracleId: string; name: string; sourceOracleIds: string[] }[]; // from all_parts
  copyTargets: { scryfallId: string; oracleId: string; name: string }[]; // creatures for “copy of”
}
```

“Open in Overboard” passes this on, compressed, in the URL fragment (`#deck=…`). That works without a server and across different domains, and the fragment is not sent to the server. Overboard then shows the tokens as a palette. The base URL is configurable. As long as Overboard has no receiver yet, create a small test page that displays the format.

## 11. Phases

| Phase | Content | Done when |
| --- | --- | --- |
| 0 | **Scanner feasibility** as a throwaway page: corners, image vector against 5 sets, OCR of the collector line, on my real phone | Measurements for 50 photos are available, we decide together |
| 1 | Skeleton, design system, catalogue pipeline, offline card search | Search works in flight mode |
| 2 | Collection, places, stacks, CSV import, export, backup | my real CSV export arrives completely, round-trip test green |
| 3 | Decks, markers, pull list, Commander check | Status calculation fully tested |
| 4 | Sync through a folder, then OneDrive | two devices changed offline, identical afterwards |
| 5 | Complete scanner, with benchmark | Goals from section 6 reached or deliberately adjusted |
| 6 | Overboard handoff, polish, accessibility, README | Deck opens in Overboard or on the test page |

Phase 0 deliberately comes first: if the scanner does not hold up on the phone, that changes the whole plan.

## 12. Quality and legal

- Vitest for logic, property tests for stacks and sync, Playwright for the main flows, Lighthouse check of the PWA in CI.
- No tracking, no telemetry, no third-party scripts. Strict Content Security Policy.
- Footer with a notice according to the Fan Content Policy of Wizards of the Coast and credit to Scryfall, without giving the impression of a partnership. Do not put card data behind a paywall.
- Other collection apps are a functional model only. Do not take over any texts, symbols, graphics or code from them.

## 13. What you need from me

At the start, ask me for:
1. the path to the Overboard repository, if there is one
2. my CSV export as a test file (do not check it into the public repository)
3. the test photos for phase 0
4. phone model and browser
5. which cloud I use (assumption: OneDrive)

Begin now with step 0.1.
