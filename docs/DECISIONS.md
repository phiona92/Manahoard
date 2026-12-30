# Decisions and checked assumptions

## Checked on 24 December 2026

| Assumption | Result | Evidence |
| --- | --- | --- |
| Field name for Game Changers | `game_changer`, boolean. 59 cards | Scryfall API, `is:gamechanger` |
| Release assets have no CORS headers | Correct. Delivery through GitHub Pages | Response headers of a release asset, no `access-control-allow-origin` |
| GitHub Pages allows access from elsewhere and compresses | CORS `*`. JSON arrives gzip-compressed. Not checked for `.sqlite`, so we deliver `.gz` and unpack it ourselves | `phiona92.github.io/Overboard/data/tokens.json` |
| “All Cards” is several GB | Only unpacked. As gzipped JSONL 219 MB, “Default Cards” 56 MB, readable line by line | Scryfall bulk list |
| At most 2 requests per second | Applies to `search`, `named`, `random`, `collection`. Otherwise 10 per second. A 429 is followed by a 30 s block. `*.scryfall.io` has no limit | Scryfall documentation “Rate Limits” |
| Licence of the scanner models | Both MIT | Model cards on Hugging Face |
| Corner model 640×640, four points, about 7 MB | Correct: `mtg_4kp_s_r4b_fp16.onnx`, 7.5 MB | Model card |
| Picture model 448×320, 256 dimensions, 4 and 7 MB | Correct. Recall@1 94.1%, Recall@5 94.6% on the author's validation set | Model card |
| CSV export: does the Scryfall ID match the language column? | **No.** All 1,184 German lines carry the English ID. Set and number are right in all 1,548 lines. For 60 lines, Scryfall lists no German version | your export, compared with `all_cards` |
| Cardmarket prices through Scryfall | Fields `eur` and `eur_foil`, 101,852 of 111,145 printings have a price. There is none for etched. Scryfall calls the prices outdated after 24 hours and suitable only for estimates | Scryfall documentation “Bulk Data”, export of 23 December |
| May the app distribute Scryfall data? | Yes, as long as it offers a use of its own, costs nothing and does not merely pass data on. The app therefore delivers only what it needs itself | Scryfall documentation “Use of Scryfall Data and Images” |
| Picture model knows 82,115 cards | Misleading: 82,110 classes, but only 8,791 illustrations, the newest from 9 October 2025 | `class_map.json`, compared with Scryfall |

## Measurements

Source: bulk files of 23 December 2026, paper cards only. Run times in Node on the development machine, not yet measured on the phone.

| What | Value |
| --- | --- |
| Cards / printings | 38,532 / 111,145 |
| English catalogue with full-text index | 30 MB, gzip 13 MB |
| German language pack | 18 MB, gzip 8 MB |
| Unpacking and opening both files | around 0.2 s, 60 MB of memory |
| Search for German name / typing error / broad text search | 0.3 ms / 12 ms / 18 ms median |
| German printings | 60,334, of which 10,355 with only a placeholder picture, 16 without a German name |
| Distinguishable versions (illustration, frame, border, full art, frame effects, layout) | 71,966 |

These values come from a simplified test schema. The finished catalogue with search tolerant of typing errors is larger: 18 MB plus 8 MB for German as a download, around 100 MB in memory. In Chromium, the app starts with it in under a second, both the first time (local server) and without a connection.

**Your CSV export** in Chromium: reading and matching 0.3 s, saving and displaying 0.3 s. 1,548 of 1,548 lines unambiguous, 2,721 cards, 9 places. Second import: no change. Export and renewed import: identical collection.

**Computing effort of card recognition:** around 2 ms for the features and 50 ms for the search in 29 positions, in Node on one core, without optimisation and without a GPU.

## Phase 0a: picture recognition

**Setup.** 1,307 queries: 707 German scans of cards from the collection at hand, so different pictures from those in the index, and 600 random cards. “Normal” means slight blur, colour cast and corners off by up to about 1%. “Hard” means corners off by 2%, strong blur, uneven brightness, usually a reflection, noise and JPEG artefacts.

**Comparison against 10,381 versions**, share of right cards in first place:

| Method | German scans normal | hard | others normal | hard |
| --- | --- | --- | --- | --- |
| Ready-made MTG model (fp32, best variant) | 13.9% | 2.5% | 99.8% | 48.7% |
| Colour thumbnail, without training | 97.7% | 54.7% | 99.3% | 69.5% |
| One frequency hash, without training | 100% | 82.6% | 100% | 84.2% |
| Three hashes, without readjusting | not measured | 94.6% | not measured | 96.5% |
| **Three hashes, 29 positions** | not measured | **100%** | not measured | **100%** |

The ready-made model apparently recognises the text rather than the picture: it does not find the same card in another language. It was trained with language versions as separate classes. A caveat: its image preprocessing is not documented; two common variants were tested.

**Chosen method against all 71,943 versions, hard:** 99.8% right cards, 93.3% without readjusting. By distance to the best match of a different card:

| Minimum distance | accepted automatically | of which wrong |
| --- | --- | --- |
| 0.05 | 99.5% | 1 of 1,301 |
| 0.08 | 98.8% | 0 of 1,291 |
| 0.12 | 96.5% | 0 of 1,261 |

**Recipe.** Rectify the card to 320×448, greyscale. Crops: illustration (x 25–295, y 45–250) directly and with local contrast equalisation, plus the whole card (x 12–308, y 12–436) with contrast equalisation. Reduce each to 32×32, discrete cosine transform, the 12×12 lowest frequencies without the first, of these 128 signs against the median. Query in 29 positions: shift 0 or ±2%, size 0.965, 1 or 1.035, plus ±1.5° rotation. The best position counts. The index is made from the small preview pictures, 624 MB in total.

**What this does not do:** It recognises the card and its picture, not the language and not the printing where the picture is the same. For that, number, title and the symbol of The List are still needed. The disturbances were artificial; real photos may do worse.

## Phase 0b: corners and live recognition

**Setup.** 300 artificial camera pictures with 900×1200 pixels: cards tilted and rotated on a dark table, a light table, wood, a playmat and among other cards, almost half in sleeves, plus shadows, reflection, blur, noise. Compared with 10,381 versions, one single picture each.

| State of the corner search | card right | recognised with certainty | of which wrong |
| --- | --- | --- | --- |
| First version | 88.3% | 87.3% | 0 |
| Also tries frame, sleeve and black foot as a possible position | 90.3% | 90.0% | 0 |
| Allows more tilt, more varied proposals | **96.3%** | **96.0%** | **0** |
| For comparison: true corners given | 100% | 100% | 0 |

- **A corner search of our own instead of a model.** On the same pictures, the corner model from the brief was accurate enough in only 23% of cases and needed 1.2 s per picture here without a GPU. A caveat: input format according to the model card; a second variant with a margin was worse.
- **Without ONNX Runtime and OpenCV.** The scanner consists of around 10 kB of our own code and an index of 4.6 MB.
- **Time per picture** here in Node: 57 ms corners, 47 ms features, 2 ms search.
- **Scanning without confirmation.** One question per card slows down scanning piles, as the first test on the iPhone showed. Recognised cards go straight into a pile that survives closing the app. Ambiguous printings get a suggestion and stay marked as open. The same card again right away counts only after asking.
- **Test photos label themselves:** What an entry has become when it is added tells whether recognition was right. At most 100 are kept, only on the device, and this can be switched off.
- **Fingerprints are passed on from build to build.** The first time, they were read wrongly in the process, and online the scanner recognised nothing any more. Since then, every build recomputes 40 random ones and aborts if they differ. If the recipe changes, all are made anew.
- **A card counts** only after two equal answers in a row. A card that stays put does not count again.
- **The test page** stores the rectified picture, the bottom line in full sharpness, a small overview and the answer for every card. That decides how the collector number will be read.

## Battery use while scanning

Occasion: about 4% of battery in 5 minutes with 30 cards. The scanner recognised without a break, even when an already counted card just lay there, and copied the full 4K picture each time (33 MB).

- **It computes only when something happens.** At rest, the app compares a grid of 24×24 brightness values with the last checked picture five times a second. The hand is in the picture before the card, so this costs no noticeable time. It still checks again: every 2 s with a counted card, every 0.5 s with an empty table, every 0.25 s with something unreadable.
- **Threshold:** 40 pairs of pictures each with real cards. Noise, 6% more light and trembling up to 2 of 270 pixels never trigger it; another card in exactly the same position always does, even at a third of the light.
- **The full picture** is now copied only for the moment that confirms a card. The number is read from it as well; nothing changes there.
- **If the counted card is still there,** its known position is checked first, with the same certainty limit. In 156 checks, 39 of them with another card in the same place, none was wrong. New cards always go through the full check.
- **Blurring and reducing** were rewritten: around a quarter less time per picture, with results identical to the last digit on 104 test pictures.
- **The sound output** is stopped when leaving the scanner and when sound is off. Before, it kept running throughout the app.
- **Result** in Chromium with a simulated 4K camera, trembling hand and 6 cards in 40 s: 64 instead of 155 recognitions, 8.2 instead of 25.8 s of computing time, 6 instead of 155 full copies. All cards right, from laying down to counting 1.5 instead of 1.6 s on average.
- **Standby:** After 60 s without a new card and without a touch, camera and light go off, and the display may dim again. A tap starts the same camera, including the light. A card that is still there does not count again afterwards.
- **What remains:** camera in 4K and the screen. Less resolution would make reading the number worse.

## Turbo scanner: many cards at once

Requested on 27 December 2026 as a second mode; the scanner for single cards stays as it is. The switch is right in the scanner, in the bar at the top or, below 600 pixels, in a row of its own underneath. The one under “Advanced” in the scan options, with the explanation, stays.

**How it works** (`scanner/turbo`)

- **Tiles instead of one fingerprint.** Every look has 32 small fingerprints of 32 bits each, 20 of them in the illustration. It does not matter which ones are covered. All looks together take 9.1 MB in a file of their own (`turbo` in the manifest), which is loaded only when the mode is on.
- **The first card gives away the table.** Once one card is recognised, the plane of the table and the size of all cards are known. From then on, a single corner is enough to know where a card must be (`find.ts`). What a recognised card shows is not searched again.
- **A map of the table** in millimetres (`table.ts`). Every place counts once, whatever the camera does. A card counts from its second sighting. A card that turns up elsewhere while its old place is empty was moved. If nothing fits any more, a new table begins; if it has mostly the same cards, they were only laid out anew. Whoever moves too fast also gets a new table. As soon as a picture shows three cards of both, the two become one and double entries go; what a person has changed stays.
- **Between two recognitions,** a small picture of 160 pixels tells how the camera has moved (`follow.ts`), so the outlines stick to the cards.
- The core is C compiled to WebAssembly with SIMD (`kernel.c`, `build.sh`). The compiled file is in the repository.

**Colours.** Green with a tick: card and printing are certain. Yellow: the card counts, its printing is open. Red and dashed: not recognised, does not count until somebody names it. Tapping an outline corrects it; the list shows the same marks, and one button goes through everything unclear.

**Measured** in 160 made-up photos (32 tables from 5 viewpoints, made of real card pictures with perspective, blur, noise and reflections), on one core of a server:

| | |
| --- | --- |
| Single photo | 1721 cards recognised, no wrong name, none twice, about 0.5 s |
| Five viewpoints of a table together | 290 of 293 cards that are at least 70% visible, none twice |
| Moving camera | first result after 0.4 to 1.7 s, then 0.1 to 0.4 s per picture |
| Unknown cards that nothing covers | 99 of 109 marked red |

- **The picture alone does not settle the printing.** Among those 1721 cards, 238 had a similar printing closer than the right one, usually with the same illustration in another frame. If another printing comes within 45% of the best one, the printing therefore stays open until the number at the bottom has been read. That leaves 29 wrong ones marked green, and about 40% of the right ones start out yellow.
- **Drawings with a few smooth shapes** attract wrong names. In 60 made-up scenes with cards that are not from Magic, 31 of 301 got one, all with a poor fit. What fits that poorly on average (`SOLID`) is now marked red instead of counted. 41 pictures, mostly blank and joke cards, are left out of the search for the same reason.

**After the first try on an iPad** (27 December 2026)

- **Printings stayed open although the number was easy to read.** There were three reasons:
  - Set codes are spaced so that all of them get about the same width. The reader drew INR, FIN or LCI too narrow and took INR 43 for EMN 45. It now knows the spacing, measured on scans of 126 sets, and that the rarity has stood in front of the number only since 2023. This helps the scanner for single cards, too. On 74 scans in four qualities each, it is certain of 248 instead of 228 of 296, with no additional mistakes, in about 60% of the time.
  - Turbo gave up after two attempts, often shaken ones. It now tries five times at growing intervals, and again whenever the picture is clearly sharper than before.
  - In 15% of all cards in full view, the number was thought to be covered, because the text is another one in German. What counts now is whether another card lies there. That leaves 1%.
- **Battery.** Once nothing new turns up and the picture is still, it is looked at every 2 seconds instead of every 0.4. Any movement or change ends that at once. Places where nothing could be named are left alone for a few pictures, the full camera picture is only fetched when there is something to read, and without movement every second glimpse is enough. In Chromium with a simulated camera, the page needs 0.5 instead of 1.1 processor cores with a still picture, and about 1.7 to 1.9 instead of 2.5 while the camera moves.

**Limits.** Cards of which only the title line is visible are not found. An almost completely covered card can go unnoticed. A card laid exactly on top of an identical one does not count again. How fast it runs on a real phone has not been measured.

## Decisions

- **Design:** The mockups in `design/` apply. An interim decision in favour of Overboard's look has been reversed; Overboard will follow later.
- **Picture recognition:** a method of our own without training instead of a ready-made model, reasons in “Phase 0a” above.
- **Catalogue in memory** instead of OPFS. Every tab opens its own copy, and in return all coordination between tabs is dropped.
- **The default printing** of a card is a plain Magic printing, if possible with a picture in the chosen language. Guest worlds such as Marvel represent a card only if there is no other.
- **Prices in a file of their own,** sorted by printing like the catalogue. Otherwise everyone would have to load 30 MB every day.
- **Special versions** enter the catalogue as traits from Scryfall (schema 4): borderless, showcase, extended art, retro frame, special foil, chase, serialized. In a set, every version is listed individually; in the whole catalogue, every card once. A button switches between the two.
- **Tokens belong to their set.** Scryfall lists them as a set of their own (“TFRA”). The app shows them behind a button in the main set.
- **No price of its own?** Then it says “from” with the price of the cheapest other printing, otherwise a dash.
- **The wish list** is a decklist without a deck. Sync, backup and undo therefore apply by themselves. Whoever notes a special version means exactly that one; otherwise the cheapest printing counts.
- **Price limits are reported in the app,** not as a notification. That would need a server.
- **Sound by value:** Every recognised card sounds a marimba, above €1 after a harp run, above €10 after an impact, a choir and a shower of gold. Chosen from three samples each. What counts is the euro price of the recognised version, or that of the suggestion if the printing is unclear. Without a price or with prices hidden, it stays with the marimba. The next card fades the sound out.
- **Sounds are notes in code** (`src/ui/chimes.ts`) instead of recordings: nothing to load, no licence. They are computed once when the scanner opens and only played after that.
- **Trading by QR code:** The code contains only what someone is looking for. What the other person has stays on their device. It is read in the app itself, because the iPhone's camera app opens links in the browser, where the collection of the installed app is missing.
- **Value over time** replaces the earlier decision against a price history (approved on 24 December 2026). One value per price day is recorded, only on the device and not in the sync. Individual prices stay 35 days, the daily values three years.
- **Overboard also runs inside Manahoard,** in a frame on the same address. On iPhone and iPad, every installed web app has its own storage, and none can open another. Handing over to the installed Overboard app therefore only works through the clipboard. Both ways share `handoff.ts`.
- **Deck doctor:** rules of thumb from card texts instead of recommendation data from others. Roles (lands 37, mana 10, card draw 10, removal 9, board wipes 3), themes of the commander and the popularity from the catalogue give the order. Only what lies free in folders is suggested.
- **Filling up** takes lands and roles first, then at least 25 creatures, then the rest. It never invents cards: if the collection is not enough, slots stay open.
- **Deck ideas** score at most two themes and 35 cards each. Otherwise commanders that only vaguely mention “artifacts” would be at the front.
- **Spare copies** keep the cheapest printing and offer the more expensive one for trading.
- **Folder and box are the same.** The choice had no effect and is gone. Old entries stay as they are.
- **Adding means adding here:** If a folder or deck is open, the plus button puts cards there, either from the collection or new. For a deck with a list, the list grows along if the card is missing from it.
- **Bulk actions leave decks alone.** If you mark cards outside a deck, copies in decks and lent ones are included only with a tick. Every action is one step for undo.
- **Sets in the catalogue show all versions** by number; the card search still shows every card once.
- **Sorting is a destination of the scanner,** not a screen of its own: instead of a folder you choose “Automatic”. The suggestion is shown large under the picture and can be tapped.
- **Order of suggestions:** a deck that lacks the card (in the order of the decks, can be switched off), then a folder named like the set, then the folder with the most cards of the set, then a folder with whose name the set name begins. Otherwise “Unsorted”.
- **The suggestion for a card does not change as you scan on,** because by then the card already lies on its pile.
- **Already recorded or new?** If a scanned card is already under “Unsorted”, it is moved instead of counted twice. This can be changed before adding.
- **Checking a deck by scanning** keeps a pile of its own. It compares by card name with the list, or with the contents if there is no list. Nobody has to scan basic lands.
- **Correcting a deck** looks for every scanned card first exactly as it is in the deck, then in the deck in another version, then in folders, and only after that does it count as new. It takes nothing from other decks. What is left over goes to “Unsorted”.
- **The number line is not read letter by letter,** but drawn and compared: for every printing of the recognised card, the line that should be at the bottom left is created (“R 0033 / FRC • DE”, before 2023 “033/264 R / DTK • EN”). The best match wins. That needs no model and no training, only 39 small pictures of characters from Montserrat, which is almost identical to the typeface on the cards.
- **Result:** On 44 real iPhone photos, all 43 readable ones were read correctly, including the language. On the 44th, the line was outside the crop, which is now larger. Of 352 scans from all years since 2014, around 250 count as read with certainty. Two of them were wrong, both special prints that carry the same line as the original.
- **The lead counts in proportion:** 282 and 283 look alike even in a perfect picture. So what is measured is how much of the distance possible at all is there.
- **All printings of the card are compared,** not only those with the same picture. On 3 of 44 photos, reflections matched the picture to the wrong version without the app noticing.
- **The List** is recognised by the symbol to the left of the line, **foil** by the star instead of the dot, **language** by the code. Foil only if the star is unambiguous. On the scans, it is therefore missing on about a quarter of the foils, partly because a dot is printed there despite the foil.
- **Cards from 1998 to 2014** carry the number in the copyright line (“1993–2003 Wizards of the Coast, Inc. 75/306”). “Wizards of the Coast” is the same on all of them and serves as an anchor; number and year stand at a fixed distance from it. Number, set size and year of all printings of the card are compared.
- **Result with old cards:** On 36 iPhone photos, the line was visible 31 times. 30 times the right printing was in front, 25 times it counts as read with certainty, none was wrong. Of 327 scans from around 100 sets, 293 were certain and none wrong; with artificial blur 278 and none wrong. Cards before 1998 have no number: 53 cross-checks, none supposedly read.
- **Old lines not read with certainty** still determine the suggestion, because they were right more often than the picture. The card then stays marked as open.
- **World Championship decks and The List** carry the line of the reprinted card. For old cards, the app assumes the original.
- **The language of old cards** is read from the type line (“Kreatur” or “Creature”). The card type is known at that point, and only its names in the active languages are compared, including earlier ones such as “Summon” and “Kreaturenverzauberung”. For newer cards, this happens only if the code at the bottom was not readable.
- **Result:** German against English on 320 scans and 80 iPhone photos without an error, unambiguous 71 times on the photos. With six languages on 640 scans, also without an error; three deviations were pictures labelled wrongly at Scryfall. If it is ambiguous or the word is the same in both languages (“Land”), the setting applies.
- **Further card languages** (French, Italian, Spanish, Portuguese, Japanese, Korean, Russian, Chinese) are switched on in the settings, because each one loads 3 to 10 MB. Only active languages can be chosen and are checked while scanning. The interface stays German and English.
- **Other apps are not named,** neither in the interface nor in the documentation. The CSV import recognises columns by their names, not by their origin.
- **Licence texts** of all libraries and fonts come with the app as `licenses.txt` (`npm run licenses` after changes to the packages). There is also a privacy section in the settings.
- **Overboard now wears the design of Manahoard:** typeface, greys, black main button, blue for what is selected, dialogs and symbol. It keeps colours of its own only for what means something in the game: the yellow × badge, dice, and red for attack and death.
- **Handoff to Overboard with names only,** without Scryfall and Oracle IDs, colour and code. Overboard does not use them, and a hundred random IDs would have been too much for the QR code.
- **Check the layout in WebKit as well.** On the iPhone, every browser is WebKit. It measures select boxes by their longest entry, which made dialogs there wider than the screen. In Chromium, this never showed. On Ubuntu, `webkit2gtk-driver` is enough.
- **The main button of a card is in the footer of the dialog,** not in the scrolling content.
- **Sync through a file in the cloud folder instead of through sign-ins.** One way covers all services, and the app needs no credentials. Chromium explicitly exempts the folders of iCloud and other services on the Mac from its block list.
- **Pairing as a further way** (approved on 26 December 2026), because on the iPhone a web page can neither overwrite files nor stay signed in to cloud services permanently. The server is only a letterbox for encrypted parts. There is no registration; it is controlled through limits per pairing and the polling interval.
- **Transfer only changes:** 10,000 cards added one by one are around 1 MB compressed. The first time, everything goes to the server, after that only what is new, and after 40 parts a device writes everything in one again.
- **One code for everything:** It pairs, restores and is the key. In the QR code, it sits behind `#` in a link, so that the phone's camera opens Manahoard instead of searching the web for the secret. Pairing happens only after a confirmation.
- **“Paired” appears only once a second device has joined.** Until then, the app visibly waits for it and asks more often, and the pairing can be cancelled. The server does not count a device that has only checked the code or has yet to answer the question about two collections.
- **Fingerprint instead of “latest change”** as the mark of a state: with several ways, one of them can bring something older that the others do not know yet.
- **A different collection with several ways:** Whoever takes the cards of the others gets them like a restored backup. Otherwise the folder would bring back the cards given up, and everything would be doubled.
- **A single Durable Object** for all pairings: simple, and the same code runs with SQLite on any server. The free plan is exhausted long before that becomes a limit.
- **Pairing only if `RELAY_URL` is set.** Without the variable, the app contains no trace of it.
- **One shared file instead of one per device,** departing from the first plan. On the phone, the file has to be picked by hand, and one is easier to find than the right one of three. Copies that a service creates on conflicts (“Manahoard (1).json”) are read as well.
- **Numbered copies are cleared away by the computer,** departing from the first version, which left them. On the iPhone, a web page cannot overwrite a file, so depending on the cloud service every save creates “Manahoard 2.json”, “Manahoard 3.json” and so on. Only what has exactly such a name, is readable and is completely contained in `Manahoard.json` gets deleted. Copies with another name may be backups of your own and stay.
- **Unreadable file:** The app then changes nothing, not even the file.
- **Undo applies only to your own device.** Otherwise it would take back what someone else has just done.
- **Deleting and restoring apply to all devices.** Both set a point in time before which nothing counts any more. What is added later stays.
- **A deleted folder into which another device has still put cards** stays visible until it is empty.
- **Decklists remember card names,** not printings. If a list names a printing, that is a wish, and every other version counts too.
- **Taking cards out of a deck** (requested on 30 December 2026) works from its list, for one card or many. What lies in the deck has to go somewhere, so the app asks where: a folder, “Unsorted”, out of the collection, or it stays and only the list changes. Before, taking a card off the list left it in the deck, and the block “In the deck, not on the list” only offered to put it back.
- **Upgrades** (requested on 30 December 2026) are a plan of what goes in and what goes out, one per deck. Sideboard and maybeboard remain what they are: the sideboard is played, the maybeboard is a loose collection of ideas. A card that comes in from the maybeboard leaves it.
  - **Reading:** headings such as “In” and “Out” in English and German, + and −, “old -> new” and two columns are understood. Anything else is compared with the deck to guess whether it goes in, goes out or is the whole new list; the guess can be changed. A whole list is turned into the differences.
  - **Stored** like the wish list, as decklists of the decks `in:<id>` and `out:<id>`, which do not exist. Sync, backup and undo therefore apply by themselves, and devices with an older version ignore the plan instead of counting it.
  - **Applying** is one step for undo and can be done card by card; what is unticked stays planned. New cards are never booked as owned: free ones move into the deck if wanted, the others are missing afterwards and appear under “To buy”.
  - **Which copies leave** is found by allocating all decks once with the old and once with the new list. What becomes superfluous leaves; what was already lying there unlisted stays.
  - **Copy list + upgrade** (requested on 30 December 2026, for working on a deck with an AI; the name does not mention AI on request) puts the list, the planned upgrade and a few sentences for the AI on the clipboard, so that its answer can be pasted back as an upgrade. The app itself does not talk to any AI. As the answer is the whole upgrade, pasting can replace the plan; otherwise it adds to it. Of an answer with code blocks, only the last one with “In” or “Out” is read.
- **Four ways to see a decklist** (requested on 30 December 2026): stacks, text, table and grid, each grouped by category, card type, mana value, colour, where the cards are, or not at all. The choice is a setting of the device and applies to all decks.
  - **Categories** are the roles the deck doctor reads from the card texts. A card stands in one group only, so with several roles the most telling one decides: board wipe, removal, ramp, card draw. Cards without a role are grouped by type, otherwise most of a deck would be “Other”. The table names all roles. Categories of one's own do not exist yet; they would have to be stored and synced with the list.
  - **Not offered:** rarity and set, because lists remember names and not printings.
  - **Pictures and prices** are those of the copy in the deck, else of one set aside for it, else of any other copy. Only cards one does not own show the usual printing and the lowest price.
  - **Only what is not in the deck is marked,** except in the table. Before, nearly every line said “in deck”. Groups show all their cards and can be folded up instead of ending after eight.
- **A deck has no page of its own for the cards that lie in it any more** (decided on 30 December 2026). The list does what the tab “Cards” was for:
  - **The dialog of a card** names every copy in the deck with printing, language, condition and finish, and can edit, move or lend it. Cards that are not on the list have the same dialog.
  - **Adding to the collection** stands out in that dialog only if the deck lacks the card, and then the copy goes into the deck. Otherwise it is a plain link, because whoever looks at a card of a deck rarely wants another one.
  - **Search and filters** apply to the list. A copy in the deck has to match as it is; for a card that is not there, any printing will do. Whoever asks for something only real copies have, such as a language, a condition or foil, sees none of the missing ones.
  - **Decks without a list** show what lies in them in the same four views. These lines are made up on the spot and never stored.
  - **Not carried over:** sorting by date added, by set or by number of copies.
- **Allocation in three steps:** What lies in the deck belongs to the deck. Free cards go in the order of the decks, as do cards that lie in another deck but are not on its list. The rest is needed elsewhere or missing. None of this is stored.
- **Decks without a list** are not offered as a source, otherwise the app would suggest plundering them. Decks newly created by an import automatically get their list from their contents.
- **Basic lands** are taken as given and shown separately. Can be switched off.
- **The format of a deck** follows the list: Commander with a commander or from 80 cards on, otherwise no check. Standard, Pioneer, Modern, Legacy, Vintage, Pauper and Premodern can be chosen by hand as well. Brawl and Oathbreaker have rules of their own and are missing.
- **Review of 26 December 2026.** Fixed and secured with tests:
  - **Import “Match the file”** also counted a copy in a folder of the file towards the lines without a folder. If the same card was added under “Unsorted”, it was missing afterwards.
  - **A copy can only leave once.** Every change checks what is still there after all previous ones. Before, a quick double tap gave −1 here and 2 there. A scanned pile disappears in the same step in which it is added.
  - **Undo also knows folders and decks:** A deleted deck comes back with its list, and an undone import takes its new folders with it.
  - **Partners** are checked by kind: partner, partner with a name, groups of their own such as “Friends forever”, Background, Doctor's companion. A Background alone cannot lead a deck.
  - **Rulebreakers** (set MBC, October 2026) allow cards outside the colour identity, each in a different way. That is why they are listed individually in `decks.ts`. New ones have to be added there.
  - **Cards with two equal sides** were called “Anointed Procession // Anointed Procession” in the catalogue and had mana value 0, eleven cards in total. The catalogue is therefore schema 5. Old names in collection and lists are recognised by `plainName`.
- **Roles in the deck doctor** were refined on the 1,500 most played cards: medallions and auras on lands are mana, sacrifice effects are removal. Triggers such as “whenever an opponent draws a card” and your own cards as targets do not count. A land on the back does not count as ramp.
- **Lands when filling up:** What counts is how many of the deck's colours a land provides. In multicolour decks, at most three lands without a matching colour are added, with four colours one. Fetch lands without a suitable target are dropped.
- **Analysis is a page of its own in the deck** next to list and cards (approved on 26 December 2026), departing from the mockup. Before, everything stood below around a hundred cards on the phone. The number on the tab states the broken rules.
- **Bracket only as a lower limit** (approved on 26 December 2026). The rules of 14 December 2026 apply: from 1 Game Changer bracket 3, from 4 or with fast mana or a two-card combo bracket 4, from 7, from 4 fast ones or with mass land denial bracket 5. More than one card with an extra turn counts as bracket 4, which is Wizards' own rule of thumb. The list “Permanent Fast Mana” is kept by hand in `bracket.ts`; Scryfall only knows Game Changers as a whole. Next dates for changes: 8 March, 21 June, 4 October and 13 December 2027.
- **Mass land denial** is recognised by the card text. That hits 42 of the cards allowed in Commander, plus eight by hand. Cards that replace destroyed lands with basic lands are not meant. Cross-check: of 206 precons, 176 land in bracket 1 or 2, 16 in 3, 13 in 4 and one in 5 (Ruination). Better to miss one than to report it wrongly, because a hit means bracket 5.
- **Combos** come from Commander Spellbook. The site offers all of them in one file and asks for credit with a link. Unpacked, that is over 800 MB, so the catalogue build reads it piece by piece and only as often as the catalogue is made anew. Around 16,000 combos remain in 0.25 MB: all with two cards, and of the others those played at least a little. The steps are in a file of their own, see the next point.
- **Looking at a combo** (requested on 26 December 2026): all cards side by side, where each has to be, what is missing, plus prerequisites and steps. It can be reached from the bracket, from the list of combos and from “One card away”, and several can be leafed through. It replaces the earlier decision only to link to the steps. At 0.95 MB, the texts are four times as large as the list and so load only with the first combo looked at. They exist only in English, but the app puts in the card names in the chosen language. The link to the source is always there.
- **A two-card combo** is whatever gets by without further cards and results in something endless or in winning.
- **Mana colours:** What is calculated is the probability of having the necessary colours in time if there are enough lands. Below 75%, a card counts as hard to cast. That is the average of the most difficult card per colour in the 206 Commander precons. Mana rocks do not count but are shown alongside. Cards with X count two turns later.
- **Distributing basic lands** is suggested only if fewer cards get stuck as a result.
- **What can go?** First cards without a link to the theme and without a needed role, then expensive and rarely played ones. Never parts of a complete combo. What is taken out lands on the maybeboard.
- **Trading** shows the price of your own copy, the cheapest version first. What was given away can be taken out of the records in one step.
- **Test hand** with the London mulligan. In Commander, the first is free because several people play.
- **Messages also appear in dialogs,** because an open dialog blocks everything behind it, including “Undo”.
- **New cards as a small addition** (requested on 26 December 2026): The whole catalogue is made anew only every four weeks. In between, GitHub builds the current state every night, compares it with the published one and hands out only the difference: new cards, printings and pictures for the scanner, bans, Game Changers, corrected texts. An addition always contains everything since its catalogue. From 3 MB on, a new catalogue is made instead.
- **Checked** with real data: catalogue of 1 November plus addition against the catalogue of 26 December, 111,150 printings and 72,887 pictures without a deviation. Seven weeks including a whole set weigh around 0.3 MB.
- **Numbers stay:** What an addition adds keeps its number in every later one. Only because of that do prices and scanner index also fit devices that skip an addition.
- **Popularity** changes daily for almost all cards and serves only for sorting. It is refreshed only with the next catalogue.
- **Radio buttons** lie invisibly behind their labels. Before, they lay outside the scrolling area, and tapping further down pushed the whole dialog out of the picture.
- **How fast new things arrive** is chosen in the advanced settings: at once (default), weekly, every four weeks or only by hand. “At once” means when the app is opened or returned to after more than six hours, at the earliest after the nightly build. A new catalogue version of the app, a new card language or a missing scanner index always fetch the latest state, because old files are no longer online.
- **Prices despite an old catalogue:** The price file is sorted by the printings of its catalogue. Whoever still keeps the old one after a new catalogue therefore also loads 0.56 MB of identifiers, again after every addition with new cards, and assigns the prices through them. Checked with a catalogue in reverse order: 0.8 instead of 30 MB, prices right.
- **Tiles are addressed by their identifier,** never by position. Positions shift with every change, and a late answer would then have described the wrong card.
- **Import “Match the file”:** Afterwards, a folder from the file contains exactly the file's cards for it. Without folders in the file, a copy counts wherever it is, and only the difference is added.
- **Filters are in an area of their own,** not in the search text. The search field is there for names; typed commands still work but are not advertised. Replaces the earlier decision that buttons write into the search text.
- **Language:** The app follows the system language, otherwise English.
- **Catalogue files end in `.bin`** instead of `.gz`, because some servers unpack `.gz` on the way and the checksum then does not match.
- **Notice on data safety** above the collection, depending on the browser: red on iPhone, iPad and in Safari on the Mac, where unused pages are deleted after about seven days of use. Yellow on Android as long as the browser does not protect the storage. Blue in Chrome and Edge on a computer from 50 cards on without sync. Once dismissed, it stays away; only the red version with cards present comes back after seven days.
- **Back up before installing:** On Apple devices, the installed app has its own, empty storage. The notice therefore leads to the backup first and then to the installation.
- **The word “Abgleich”** in the German interface is now “Synchronisation”. “Bestand abgleichen” for the import stays, as that is something else (“Match the file” in English).
- **Selecting several cards with Shift:** Shift and click reaches from the last clicked card to this one, in the order displayed and also without “Select”. The start stays put; another Shift click makes the range larger or smaller. If the first click deselected a card, Shift deselects the range. Ctrl and click selects individual cards. On the phone, a long press takes the role of Shift. Outside selection mode, it starts selecting with just this one card.
- **App icon:** neutral with a card on a dark background, exchangeable in the settings for a goblin, dragon, squirrel or kraken on a pile of cards. The templates are `design/icon-*.svg`; the PNGs in `public/icons/` are rendered from them. The `-maskable` version is set smaller, so that round Android masks cut nothing off. In the browser tab and on a computer next to the name, only the head of the creature is shown, because the whole scene is no longer readable at 16 pixels.
- **Changing the icon:** Each icon has a manifest of its own without an `id`, so for the browser it stays the same app. Chrome and Edge take over the icon of installed apps with a delay and possibly only after confirmation. On the iPhone, it is fixed from the moment it is added to the Home Screen, and the settings say so. Chrome notices a new picture only at a new address: whoever redraws an icon has to rename the files.
- **On the phone, folders are a page, not a dialog** (approved on 25 December 2026). It stands above everything in the collection: from “My cards”, folders, decks and tools, “Back” leads there. The app still starts in “My cards”.
- **The “Folders” tab is to the left of “Cards”,** departing from the mockup. When swiping to the right, the list of folders comes from the left, and the tabs have to show the same direction.
- **No drawer at the left edge.** On iPhone and Android, that edge belongs to the back gesture. Our own gesture works on the whole page, but starts 24 pixels from the edge as soon as the system itself can go back there.
- **Swiping left from the list of folders** always leads to “My cards”, matching the order of the tabs, even from the very right edge. There, the gesture means “Forward” to the system and used to open the deck just left. That is why nothing ever lies behind the list in the history: on coming back, it is entered anew, which discards everything behind it. Below it, a second entry of the list remains, which is used again and again. The price: “Back” from the list then shows the list once more before it leads out of the app.
- **The browser history follows the app, not the other way round.** `domain/path.ts` determines the way to a view, `history.ts` aligns the history with it. No view is in it twice. Dialogs and selecting cards have an entry of their own, so “Back” closes them first.
- **The selected tile has no entry in the history.** Its sheet does not cover the page, and every tapped card would lengthen the history.
- **Sorting, stacking, undo and “Edit folder”** are in a labelled menu on the phone instead of in four small buttons without labels. That leaves room for the name of the folder.
- **Search and scroll position:** Going back to the list of folders ends the search, because otherwise the next folder seems empty. It does come along to the catalogue. “Back” and the tabs find the old scroll position again; a newly opened folder starts at the top.
- **Precons** (requested on 25 December 2026) can be chosen under “New deck” and in the deck import: by year with name, commander and colours, at first only Commander, all on request. 897 decks, 206 of them for Commander, 0.36 MB compressed. The file is loaded only when the selection is opened.
- **Cards of a decklist open the whole card directly** (requested on 26 December 2026). What used to be a dialog of its own is a box in the overlay: what is in the deck, what is missing, quantity and board. The printing shown is the one in the deck, otherwise one you own, otherwise the one named by the list. Minus ends at 1; for removing there is “Take off list”. If something is missing, the deck is preselected as the destination for adding.
- **“In your collection” counts all printings** and names the one shown as well. Before, it said “Not in your collection” as soon as you had the card only in another printing.
- **A card no longer replaces the dialog it was opened from** (requested on 26 December 2026). It lies on top and gets a back arrow, for example in the deck doctor, with missing combo cards and with tokens. The dialog behind it keeps tabs, filters and scroll position. Esc and the back gesture do the same as the arrow everywhere; the X closes everything.
- **Sorting with a direction** (requested on 26 December 2026), remembered permanently, separately for collection and catalogue, and in each case for the view of a single set. A new criterion starts with the obvious direction: newest, most expensive and most popular first, names and numbers from the front. Cards without a price are always at the end. “Price, highest” and “Price, lowest” are now one entry. On the phone, this is in a menu in the catalogue too.
- **Source of the precons:** Wizards publishes decklists only as articles, not as data. We use `taw/magic-preconstructed-decks-data`, from which MTGJSON loads its decks too (`mtgjson5/providers/github/provider.py`). Of the 206 Commander decks, 195 refer to the article by Wizards, 11 to mtg.wiki. The app links the source for every deck. The repository states no licence, so nothing of it is in ours.
- **Language in the deck import:** Whoever chooses “I have the cards” also sets their language. The one last scanned is suggested, for precons only if the deck existed in it, otherwise English. Other languages can still be chosen, with a note. The details come from the precon source and match Scryfall: of 626 decks listed as available in German, 560 have over 90% German printings. Exceptions are, for example, Challenger Decks, which were released only in English. If a pasted list names the language of a card, that applies.
- **Precons are checked during the build:** If Scryfall does not know a card, or a Commander deck does not have exactly 100 cards including the commander, the deck is dropped. On 25 December 2026, none was dropped. If the source fails, the decks of the day before stay, and the prices are published all the same.
- **A precon is a text list** with printing and foil and takes the same route as a pasted one. Not included are Jumpstart, Secret Lair Drops without a deck, land packs, welcome decks and purely digital decks.
- **The catalogue looks up card names together.** There is no index for names; every search reads all 38,500 cards. Until now, a Commander deck queried every name individually. That cost around 1.2 s here, several times that on the phone, and the next page had to wait just as long. With one query for all names, it is under 0.1 s.
- **The panel in the scanner has three sizes** (requested on 26 December 2026): one line, normal and the list of the pile. Swiping, tapping the handle and tapping the line switch between them. The one-line size is remembered and does not open by itself when new cards arrive. It still shows what counts while scanning: last card, destination folder with “Automatic”, open printing and the question about a second copy.
- **Questions replace buttons instead of standing above them.** The choice of printing takes the place of “Printing and details”, which a tap on the card still opens. That way, the picture does not jump from card to card. On 402×874 pixels with margins as on the iPhone 17 Pro, the panel normally takes up 23 instead of 27 to 35%, with “Automatic” 31 instead of up to 43%, as one line 11%.
- **On the phone, the camera picture ends above the panel.** Before, the lower part lay behind it, and more was missing at the sides.
- **The results of the last twelve views** are kept by the app until cards, decks or prices change. Back and swiping show them at once, even while the worker is still computing.
- **The card catalogue stands at the top of the navigation on large screens,** set apart by a line (requested on 27 December 2026). Before, it came last and was out of sight on lower screens.
- **“All cards” is now called “My cards”.** Right below the catalogue the old name was misleading, because the catalogue is what really holds all cards.
- **Sync is always in sight at the bottom of the navigation,** level with the bar of actions, which now begins beside the navigation. It is not part of that bar, because the bar is missing in the catalogue and on lists. Below 1100 pixels, the entry is called “Sync” in German, too.
- **A double click opens the details of an own card** on large screens (requested on 27 December 2026). A single click still selects at once, without waiting for a second one. The card stays selected. While marking and on the phone, nothing changes.

### After the big test of 30 December 2026

A test of the whole app with a collection of 3,236 cards found the following. Every fix has a test or was repeated in the browser.

- **Undo asks the database, not the screen.** What was done last is looked up in the same transaction that takes it back. Before, two quick taps or a second tab took the same step back twice, and an undo right after a change hit the change before it.
- **Steps that count from what is there wait for one another** (`inTurn`). “One more on the list” tapped twice is two more, not the same number twice.
- **What changes nothing is no step.** `commit` drops entries of lists and places that say the same as before and returns null if nothing is left. Undo is only offered for what was really recorded.
- **New folders, new names, settings of decks and their order are steps, too.** Putting cards into a new folder is one step together with the folder.
- **A card that comes back through undo keeps the day it came,** and an import taken back leaves no price behind.
- **Two devices that meet for the first time keep everything.** “Empty the collection” and “Restore” only ever applied to the devices that shared the collection then. If one of two had been emptied before, pairing used to empty the other as well. Now such a reset takes nothing away at the first meeting; what is older than the reset of the other side gets new times (`meet`). If both sides hold cards and one of them was reset, the user is asked, as with two different collections. A backup is saved before every first meeting.
- **A backup is saved whenever a move of this device goes,** not only if there are fewer than before.
- **If the browser cannot save, the app says so,** and dialogs stay open with what was typed.
- **The pile of the scanner comes back with undo.** Its entries are set aside for a day without their photos instead of being deleted. Entries taken out by hand have an undo as well.
- **The turbo scanner stays loaded while the camera sleeps or changes.** It knows the cards on the table. Before, it started counting at one again, so new cards were taken for old ones. After opening the scanner, cards that were scanned within the last ten minutes and still lie there are not counted again; the app says how many. In the normal mode, it asks.
- **Only printed versions can be chosen.** With another printing, foil stays only if that printing exists in foil.
- **Lying on its side, the panel of the scanner stands beside the picture,** so the whole card can be seen on tablets and phones.
- **Set and number beat the name when a list is read.** Shops add “(Borderless)” or “Token” to names. The closest name used to win over the right set and number, and was accepted unasked. Only an exact name of another card outweighs them now. A name that was only similar is marked as `guessed` everywhere, also if several printings fit.
- **A folder is only brought in line as far as the file is clear.** Lines that are left open keep cards of that name where they are. The dialog lists what would be taken away. A file with the lines left open is added, never matched.
- **What a file says and the app does not understand is named:** unknown conditions and languages, and lines without a number of copies. Tables without a known heading are no longer taken for lists of names; the user says what the columns hold.
- **Long lists are matched in parts,** with progress and a way to stop. Files are read in UTF-8, UTF-16 and the old Windows encoding.
- **A list without headings can still have parts:** 99 and 1, 98 and 2 cards make a commander, 60 or more and up to 15 a sideboard. Anything else stays one list.
- **Answers of assistants come in many shapes.** `plainLine` takes off bold print, links, numbers and boxes. The halves of an upgrade may stand in separate code blocks or in a table below some talk. A remark after a dash is cut off only if the whole line is no card. A dash before the names makes a list, not a minus.
- **Every entry of a backup is checked before anything makes way for it.** Backups before big steps are counted apart from the daily ones and cannot push them out.
- **One pile has to meet every wish of a search.** “Foil, German, in the red box” used to find cards of which one copy was foil and another German. Editing, pulling and taking out now only touch the piles that match, and the count says so.
- **“or” joins its two neighbours.** Written small it only counts between two filters, because it is also part of card names. Year, power, toughness and `banned:` can be searched as well.
- **An unknown word before a colon is looked for as a name first.** “Circle of Protection: Red” is a card, not a filter.
- **Numbers are read as people write them:** 1.234,50 and 1,234.50 are the same. What is no number is marked instead of ignored.
- **Taking cards out says which other decks want them** and can send them there. Every copy above the list counts as left over, even if another deck lacks it.
- **Proxies have no price** on tiles, in the statistics or in the trend.
- **Cards moved on two devices at once can be cleared up.** Below zero stays visible, as decided before, but now there is a note, and its dialog asks where the cards lie. The other place gives them back.
- **Only the tab where someone asks for an update loads anew.** The others may hold a pasted list. If such a tab later misses a file of the old version, it loads anew by itself.
- **Every file of the catalogue is kept as soon as it has arrived,** and without storage the catalogue still opens.
- **“Delete everything” leaves the app itself in place.** With a second tab open, its service worker lived on without files and the app no longer started offline.
- **Pairing holds together over tabs,** warns if the clock of a device is ten minutes off or more, and does not send again what the server found too large. The server now shows its time to web pages, so that warning needs the new server.
- **A phone on its side uses the layout for phones,** with the tabs along the left edge. It used to get the one for large screens, where notes and filters left no height for the cards. The rule: at most 1,000 px wide and 500 px high.
- **Between phone and wide screen, buttons at the top lose their words, never their place.** Importing used to vanish on tablets.
- **From 1,100 px the filters stand beside the cards,** so one sees what a filter does.
- **The note about data safety is one line,** the steps unfold.
- **Pasted lists outlive their dialog** until they are used or the app starts anew, so closing it by accident costs nothing. No question before closing.
- **Closing a dialog gives the focus back** to the button it came from.
- **A search ends when another folder is opened,** on large screens as on phones.
- **There is a history,** and any step can be taken back together with all that came after it. Taking back one from the middle would leave a state nobody ever saw.
- **Another printing keeps what was chosen,** such as condition and number of copies.
- **Missing type lines are put together from the words of other cards** (`pipeline/types.ts`). Held against 5,639 German lines that exist, 89 per cent come out the same letter by letter; the rest are old wordings such as “Beschwörung eines Zauberers”, where the new one is the better.
- **A deck can have a highest bracket.** The deck doctor, filling up and “one card short” keep to it. Without one, filling up leaves the deck where it is. Before, 138 of 239 decks filled from a test collection ended up in bracket 3 or above, because popular cards are often Game Changers.
- **Two cards are rated as Commander Spellbook rates them** (its field `bracket`, in the file of combos from the next catalogue on). 4 and 5 count as such, 3 is a combo that comes late, and below 3 something else has to be there, so the app only says that it may mean bracket 4. Of 206 Commander precons, 7 instead of 13 now start at 4 or above.
- **Endless triggers and locks are combos as well,** if two cards are all they take. The site does not mark them as “standalone”, so 827 of 3,000 pairs were missing.
- **Roles were held against a list of known cards:** board wipes 56 of 60 (44 before), card draw 54 of 55. Overload counts as a wipe.
- **A cheap rock among the 150 most played cards is never proposed to go.** Too much mana is no reason to take out Sol Ring.
- **Commanders whose colour is chosen** (The Prismatic Piper, Faceless One, Clara Oswald) take the colour that suits most cards of the deck. Nobody has to enter it.
- **Precons of other kinds are not checked as Commander decks,** such as those for Brawl.
- **The printing of a copy can be changed,** and proxies, signed, altered and misprinted cards can be marked for many at once. Whoever changes or removes many cards sees where they come from and what they are worth.
- **Every active filter is a chip above the cards** that goes away with a tap, unless the filters stand open beside them.
- **What was paid is shown and can be edited,** per copy and as an average of a pile. It is a move of no copies that carries a price, so it can be undone and travels to other devices like everything else. Prices in other currencies stay as they came and are left out of the sums.
- **Notes and categories belong to an entry of the list,** not to the card, because a card does different things in different decks. Writing a new number of copies keeps them, so older parts of the app need not know of them; an empty text takes them away. A role chosen by hand counts in the analysis, a category of one's own does not.
- **A saved version of a deck is one entry of a list without a deck,** as planned upgrades are. It holds the whole list, so older versions of the app pass it on untouched, and deleting the deck deletes it. Bringing one back changes the list only and puts the current list aside first.
- **A trade is one step with both halves.** Only free copies can be given away. The difference is worked out from today's prices, and cards without a price are named rather than taken as worthless. What was paid stays open for cards that come in, because a trade has no price per card.
- **Precons say how much of them is owned and how much of that is free,** in any printing. Basic lands nobody keeps track of are left out, or decks full of them would always look nearly complete.
- **The price of a card over time comes from what the device noted itself,** 35 days at most and only for cards that are owned. Nothing is asked of a server.
- **Paper has a layout of its own,** plain lists in two columns, instead of a print of the screen.

## Still to be checked

- Swiping on the real iPhone, in the browser and installed: do the system gesture at the edge and our own gesture work cleanly side by side? Does nothing move twice when going back at the edge?
- Back gesture on Android: does it close dialogs, and does it lead to the list of folders before it leaves the app?
- Changing the icon of an installed app: Android (Chrome), Chrome and Edge on a computer. Does the new icon arrive, and when does the browser ask?
- Notice on data safety on real devices: saving through the share menu on the iPhone, installation dialog on Android, Dock app on the Mac (does it start empty?)
- GitHub switches off schedules in public repositories after 60 days without activity. The prices then stand still until someone switches the workflow on again. That is why the app shows the date of the prices.
- Safari and Chrome on the iPhone: start, memory, installation (as soon as the app is online)
- Reliability of the foil star in the collector line (phase 0b)
- Folder selection on Android with cloud folders
- Sync with the real programs of OneDrive, Google Drive and iCloud. So far it has been tested with a simulated folder
- Pairing on real devices: scanning the code with the installed iPhone app, immediate transfer when switching to another app
- Pairing server online: does the free plan accept being fixed to the EU (`PLACE`)? This cannot be checked locally; the workflow reports it
- Picture recognition with real photos (phase 0b)
- Turbo scanner on real devices: time per picture, heat, reflections on sleeves and foils
- Panel in the scanner on the real iPhone: does swiping up get in the way of the system gesture at the bottom edge?
- Standby on the iPhone: does Safari ask for the camera again when scanning continues?
- Battery use on the iPhone: scan for 20 minutes each, before and after. So far only the computing time has been measured
- Reducing the camera picture directly on the graphics chip in Safari: does the scanner recognise just as well there?
