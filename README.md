# Manahoard

**[Open Manahoard](https://phiona92.github.io/Manahoard/)**

Search, scan and organise your Magic: The Gathering collection. Everything stays on your device: no account, no server, no tracking.

**Status:** early. These parts work, also without a connection:

- Card search in English and German
- Your collection in folders, boxes and decks, one tile per printing or per card, with undo for everything
- Decklists that show what is in the deck, what to fetch from where, what is missing, and whether it follows the rules of Commander or seven other formats
- See a decklist as stacks, text, table or grid, grouped by category, card type, mana value, colour or where the cards are; search and filter it, and edit, move or lend the copies in it
- Plan an upgrade: paste an in and out list or the whole new decklist, adjust it, and apply all of it or card by card; copy deck and plan as a text an AI understands, and paste its answer back
- Analysis of a deck: the lowest Commander bracket it can be in and why, combos it holds or that lack one card, and whether the lands give the right colours in time
- Check a real deck by scanning it: what is missing, what does not belong
- Deck doctor: suggests cards from your own folders, says what can go, or fills a whole Commander deck; deck ideas from the commanders you own
- Start a deck from any precon since the nineties: pick it from a list by year, commander and colours, or by how much of it you already own
- Notes and categories of your own for the cards of a deck, saved versions to compare and go back to, and decks, pull lists and folders on paper
- Enter a trade with both halves in one step and see the difference in euro
- Wish list with price limits, and trading with friends through QR codes that hold nothing but what one is looking for, at the prices of your own copies
- Special versions (showcase, borderless, serialized and more) shown one by one or combined, sorted by price if you like
- Overview of value over time, colours and spare copies, test hands with mulligans, missing cards of a set
- Overboard, the token board, built in as a play table
- Sort a pile: the scanner says for every card which deck lacks it or which folder holds its set
- Browse by set, and change or move many cards at once
- Send a deck to [Overboard](https://phiona92.github.io/Overboard/), which finds every token it can make
- Sync between devices: pair them once with a code, and they keep up with each other through a small server that only sees encrypted data (see [server](server/README.md)). Or keep a copy in your own OneDrive, Google Drive or iCloud Drive: by itself in Chrome and Edge on computers, by hand elsewhere
- Import CSV files and plain lists from other apps
- Export as CSV (compatible with other apps) or text, and full backups
- Current Cardmarket prices, updated daily
- A scanner for whole piles of cards that recognises them by their picture, on the device and without any AI model. It reads collector number, set and language from the bottom line of cards since 2014, and the number in the copyright line of cards since 1998, whose language shows in their type line; for older ones, some printings have to be picked by hand
- Turbo mode for the scanner: a whole table of cards at once, also partly covered ones, each counted once while the camera moves over them. Green, yellow and red outlines show what is certain and what needs a look. Switched on and off with one tap

The plan is in [docs/PLAN.md](docs/PLAN.md).

## Run it

Needs [Node.js](https://nodejs.org) 22.18 or newer.

```bash
npm install
```

```bash
npm run catalog
```

```bash
npm run dev
```

`npm run catalog` downloads about 275 MB from Scryfall, 36 MB from Commander Spellbook, plus some 600 MB of small pictures the first time, and builds the card catalogue, about 100 MB with all languages. It is not part of the repository. For fewer card languages, name them: `npm run catalog -- de fr`. Published copies refresh the prices every day and add new cards, bans and corrections as a small patch; the whole catalogue is only replaced every four weeks. In the advanced settings, a device can choose to take these more rarely or by hand.

| Command | What it does |
| --- | --- |
| `npm test` | Run the tests; needs no card data |
| `npm run build` | Build the static app into `dist/` |
| `npm run preview` | Serve the finished build |

## Search

Words match card names in every installed language; typing errors are forgiven. The filter button next to the search field opens everything else.

If you prefer to type, the search field also understands these commands, and a leading `-` excludes:

| Filter | Example |
| --- | --- |
| Type, text | `t:elemental`, `o:"draw a card"` |
| Colour, colour identity | `c:wu`, `c:m`, `id:simic` |
| Mana value, power, toughness | `mv<=3`, `pow>=5`, `tou<2` |
| Set, rarity, artist, year | `set:mh2`, `r>=rare`, `a:guay`, `year>=2020` |
| Format, language | `f:commander`, `banned:modern`, `lang:de` |
| Traits | `is:gamechanger`, `is:commander`, `is:foil`, `is:token` |
| Price in euros | `eur<=5` |
| Either of two | `t:elf or t:goblin` |

In your own collection also:

| Filter | Example |
| --- | --- |
| Not in a deck and not lent | `free:yes` |
| In a folder, in a deck | `loc:"red box"`, `in:elves` |
| Number of copies, condition | `qty>4`, `cond:nm` |

## How the code is organised

- `pipeline` turns Scryfall's bulk files into the catalogue.
- `scanner` finds a card in a camera picture and recognises it. It knows nothing of the app and can be tested on its own. `scanner/turbo` does the same for many cards at once; its core is written in C, and `build.sh` there compiles it to WebAssembly.
- `src/domain` holds logic without interface or storage. The collection is a journal of moves (`stock.ts`); what lies where is the sum of it.
- `src/data` runs the catalogue as SQLite in a worker (`catalog.ts`) and keeps the user's data in IndexedDB (`db.ts`).
- `src/ui` contains the React components.

## Licence and legal

The code is available under the [MIT License](LICENSE). Libraries and their licences are listed in [THIRD_PARTY.md](THIRD_PARTY.md).

Manahoard is unofficial Fan Content permitted under the [Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy). Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC. Card data, pictures and Cardmarket prices come from [Scryfall](https://scryfall.com), combos from [Commander Spellbook](https://commanderspellbook.com). Neither endorses Manahoard.
