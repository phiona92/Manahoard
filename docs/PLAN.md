# Manahoard: plan

As of 24 December 2026. It is based on [BRIEF.md](BRIEF.md). Measurements and checked assumptions are in [DECISIONS.md](DECISIONS.md).
This plan only states what goes beyond the brief, makes it more precise or contradicts it. Everything else applies as described there.

## 1. Departures from the brief

| # | Brief | Plan | Reason |
| --- | --- | --- | --- |
| A | SQLite in OPFS, `opfs-sahpool`, leader tab through Web Locks and BroadcastChannel | SQLite in the memory of a worker, compressed file in the cache | The finished catalogue with German starts in under 1 s including the app and takes up around 100 MB. That removes all coordination between tabs |
| B | Quantity as a counter per device, `Acquisition` separate, negative quantity becomes 0 | A journal of moves, quantities are computed from it | The counter solution creates or doubles cards, see section 4 |
| C | Handoff contains tokens and copy targets | Handoff contains the list of cards, Overboard works out the rest | Overboard can do that already, including doublers and bonuses, see section 6 |
| D | pnpm monorepo with six packages, `packages/ui` shared with Overboard | npm, one project with the folders `pipeline` and later `scanner` | Overboard uses npm and lives in a repository of its own. A shared UI package would mean publishing packages before it is clear what is really the same |
| E | Phase 0 blocks everything | Phase 0 first, phase 1 may start in parallel | Collection, decks and import are useful without a scanner too. If it fails, only phase 5 changes |
| F | Split files over 100 MB | Dropped | The largest file is the catalogue with 18 MB |

## 2. Design

Section 2 of the brief and the mockups in `design/` apply. Overboard will be adapted to this design later, as will its handoff and import functions.

- Themes: system, light, dark and OLED black.
- Touch targets are at least 44 px, even where the mockups show 34 to 40 px.
- Small tiles carry at most three deck markers, otherwise two plus `+n`. A fourth would touch the copyright line on the phone.
- The `×N` badge sticks out above the corner of the card, so that the mana cost stays readable.
- Messages float right above the bar at the bottom, over nothing but cards, so they cover neither the search nor any button. Each of them can be closed. (Until 30 December 2026, they were at the top on the phone and hid the search.)

**Tile and stack are not the same thing.** The brief equates the two, but the mockups show “4 in decks, 2 Red Box” and NM next to EX on one tile. In this plan: a tile combines all stacks with the same printing, language and finish, and the stacks appear as lines by place and condition. If a place is filtered, the tile counts only the copies there. `−1` takes from “Unsorted” first, then from free copies. The chosen stack is always visible in the bar and can be switched there.

**Stack by name** is a switch above the grid: there is then one tile per card instead of one per printing, language and finish. It changes only the view, not the collection. Filters keep acting on the individual copies.

## 3. Architecture

```
src/domain     rules without interface: journal, quantities, allocation, Commander check
src/data       catalogue worker, Dexie, import and export, sync targets
src/ui         React components following the mockups
scanner/       without interface, with `npm run bench:scan`
pipeline/      builds the catalogue, runs in GitHub Actions
docs/          plan, decisions, brief
```

- Versions as in Overboard: Vite 8, React 19, TypeScript 7, Vitest 5, Zustand, vite-plugin-pwa. In addition Dexie, `@sqlite.org/sqlite-wasm`, Zod, fast-check. `onnxruntime-web` only if corners or number need a model.
- `Catalog` is a narrow interface. If memory does run short on iPhones, it can be switched to OPFS behind it without changing the app.
- FTS5 does not provide tolerance of typing errors. A trigram comparison over the names is added for that.
- Around 17% of the German printings have only a placeholder picture at Scryfall. The app then shows the English picture of the same printing with a clear language code.
- Scryfall occasionally renames sets or numbers. Every stack also remembers the Scryfall ID, and the pipeline evaluates the list of migrations.

**Shared address with Overboard.** Both apps live under `phiona92.github.io` and so share storage and service worker management:

- Overboard's function for clearing the cache (`clearCacheAndReload` in `src/data/library.ts`) used to delete **all** caches and service workers of the address, and with them Manahoard's catalogue, card pictures and ability to work offline. The collection in IndexedDB is not affected. This has been fixed since 24 December 2026: Overboard now deletes only its own caches.
- Manahoard gives everything the prefix `manahoard-` and touches only what is its own.

## 4. Data model: journal instead of counters

Three cases in which the counter solution from the brief gives wrong quantities:

1. **Same card, two moves.** One copy lies in the Red Box. Offline, the laptop puts it in deck A and the phone puts it in deck B. Merged: box −1, A 1, B 1. “Set to 0” turns one card into two.
2. **Same import on two devices.** Both count the whole collection as additions, and afterwards everything is doubled.
3. **Folders from the import.** With random IDs, “Red Box” is created twice, and equal stacks do not merge.

Instead:

```ts
interface Move {              // immutable
  id: string;                 // random, for imports derived from file hash and line
  batchId: string;            // one scanned pile, one import, one click
  at: string;                 // hybrid logical clock
  qty: number;                // always positive
  from: StackKey | null;      // null: addition
  to: StackKey | null;        // null: removal
  price?: number; currency?: string; date?: string;
}
```

- The **quantity** is the sum of all additions minus removals per `StackKey` and is cached as a table.
- Moving is **one** entry with both sides. The total can neither grow nor shrink through sync.
- Changing the condition, setting foil and lending are moves as well. Splitting and merging of stacks follow by themselves.
- **Undo** is the counter-move to the whole `batchId`, for imports and after a sync too.
- **A negative quantity stays in the data** and appears as a notice: “In deck A according to the laptop, in deck B according to the phone. Where is it?” The answer is an ordinary move.
- **Sync:** All devices share one file, `Manahoard.json`, and every device holds the whole state. Merging means taking the union. If a device overwrites the file with an older state, the next one adds what is missing.
- Folders and decks from imports get an ID made from source, kind and name.
- Places, decks and deck slots: the last writer wins per entry, deletions remain as a note.
- A device ID lives and dies with its storage. After a reinstallation there is a new one, otherwise an empty device would overwrite its old state.

Limit: if two devices import **different** exports before the first sync, the app cannot tell that from real additions. If file and device have nothing in common at the first sync, it therefore asks whether the file applies or both are to be added up.

## 5. Scanner

Measured on all 111,145 printings on paper. “Ambiguous” means: at least one other printing has the same illustration and the same frame.

| Year of release | picture only | plus collector number | of which due to The List |
| --- | --- | --- | --- |
| from 2015 (2015 frame) | 56.6% | 11.2% | 10.0 points |
| 1998 to 2014 | 43.9% | 10.0% | 7.7 points |
| before 1998 | 61.0% | no number printed | |

What follows for the process:

1. **The number only has to decide between a few candidates.** The comparison runs against the numbers of the picture matches, not as free text recognition. Often a single readable digit is enough.
2. **The planeswalker symbol of The List matters more than the set symbol.** It causes nearly all remaining cases and gets a step of its own right after the number.
3. **From 1998 to 2014 the number is in the copyright line**, not at the bottom left. There is a second crop for that.
4. The set symbol is mainly needed for cards from before 1998. There, the “choose printing” screen is often the normal case.
5. **The title is a second way to the card**, not just a cross-check. It helps with covered illustrations or strong reflections.

**Picture recognition without training.** Phase 0a rejected the ready-made MTG model and replaced it with a method of our own: image frequencies of three crops become 384 bits per card version, and the comparison runs in 29 slightly shifted positions. Result under hard conditions against all 71,943 versions: 99.8% right cards. Figures and setup are in [DECISIONS.md](DECISIONS.md). The index is 3.5 MB, needs no GPU and no model, and new sets are included at once.

It remains open how well this holds up with real photos. The distortions in the test were artificial. Phase 0b will settle that.

## 6. Handoff to Overboard

Overboard works out tokens, doublers and bonuses from card names by itself. This is enough:

```ts
interface Handoff { v: 1; id: string; name: string; cards: string[] }   // English names, once each, without basic lands
```

Since December 2026, Overboard also runs inside Manahoard itself (“Play table”).

Sent as `#deck=…` with `deflate-raw` and base64url. The part after the `#` never reaches a server. Handing over again updates the deck by its `id`. `src/domain/handoff.ts` is identical in both apps.

Three ways: open directly, QR code for the tablet, copy link. The last one is for the Overboard app installed on iPhone or iPad, because that has its own storage and does not receive links from the browser. There, the link is pasted under “Decks”.

## 7. Import, deleting, cloud

**Import decks** from Archidekt, Moxfield, MTGO, Arena and others: as text or file, pasted or picked. That works on every device. Importing through the **link** of a deck depends on whether the site allows access from other web pages. Without a server of our own, there is no way around that. Checked on 24 December 2026: neither Archidekt nor Moxfield documents such access, and Moxfield is said to block access from elsewhere. The app therefore asks for the text export.

**CSV from other apps:** The Scryfall ID in the export is always that of the English card, even in German lines. The language therefore always comes from the column `Language`. If Scryfall has no version in that language, the language is kept all the same and only the picture is English.

**Deleting** in the settings, two levels:
- **Delete collection** removes cards, folders and decks. A backup stays in the browser and can be restored.
- **Delete everything** also removes backups, settings and downloaded data. This is final.
- Individual folders and decks can be deleted with or without their cards.
- With sync, simply emptying is not enough, because the other device would bring everything back. So the app writes a time of deletion, and everything older counts as removed on every device.

**Prices** come from Cardmarket through the Scryfall exports. A GitHub Action turns them into a file of our own of around 0.3 MB every day, and the app loads only that. No user queries Scryfall individually. As in the brief, there is no price history.

**Sync** has three ways, which can also be combined on one device:
1. **Pairing,** the standard for all devices: scan a code once, and from then on the devices keep up with each other through a small server while the app is open. It sees only encrypted parts. Setup, operation and switching off are described in `server/README.md`.
2. **Folder** on a computer with Chrome or Edge and on Android from Chrome 132: a readable copy in OneDrive, Google Drive or iCloud Drive, without an account in the app.
3. **File by hand,** everywhere. On the iPhone, the app cannot overwrite a file; if iOS creates numbered copies, the computer merges them and clears them away.

There are no direct sign-ins to OneDrive or Google Drive: in a web app, they would need the server too, because Microsoft makes browser apps sign in again after 24 hours and Google gives them only short-lived access. They would make sense with an app from the store, where it works without a server, and iCloud would come on top.

## 8. Phases

| Phase | Content | Done when |
| --- | --- | --- |
| 0a ✓ | Picture recognition against all 72,000 versions with artificially distorted pictures | Done: a method of our own instead of a ready-made model |
| 0b | Find corners ✓, test page ✓, then read the number. Test page for the phone with recording mode: photograph card, confirm card, export as ZIP | Measurements for 50 real photos, joint decision |
| 1 ✓ | Skeleton, design, pipeline, offline card search | Done: search works without a connection, not yet tested on the iPhone |
| 2 ✓ | Journal, places, tiles, import, export, backup, deleting, lending, prices | Done: 2,721 of 2,721 cards, round trip identical. Not yet tested on the iPhone |
| 3 ✓ | Decklists with import, markers, pull list, shopping list, Commander check, priority, taking apart | Done: allocation secured with randomised tests |
| 4 ✓ | Sync through folder and file for OneDrive, Google Drive and iCloud Drive | Done: randomised test with three devices, then two browsers against each other |
| 5 | Complete scanner, with benchmark. The interface for scanning piles was brought forward and is finished ✓, it reads collector number, set, language, foil and The List from 2014 on ✓, check a deck by scanning ✓, sorting mode ✓, numbers of cards from 1998 to 2014 ✓ | Goals reached or deliberately adjusted |
| 6 | Overboard handoff ✓, polish and accessibility are open | Deck opens in Overboard ✓ |
| 7 ✓ | Analysis of a deck: brackets, combos, mana colours, what can go, further formats. In addition mulligans and trading at your own prices | Done: checked against 206 precons, not yet tested on the iPhone |
| 8 | Pairing by code through a small server of our own | Built: two browsers against each other, server in Cloudflare's runtime. Not yet tested on the iPhone and online |

With the recording mode from 0b, you do not have to collect and label 200 photos; they come about while testing.

## 9. Answers and open points

- **Devices:** Testing happens first on a current iPhone with Chrome. The app is meant to run on all modern devices.
- **Cloud:** OneDrive with a personal account first, plus Google Drive and iCloud.
- **CSV export** is available and serves only for testing. It does not go into the repository.
- **Repository public** since 24 December 2026, for the test on the iPhone.
- **Working together:** I decide smaller departures myself and record them in `DECISIONS.md`. Larger ones I propose and wait for an OK.
