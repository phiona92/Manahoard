# Manahoard

Search, scan and organise your Magic: The Gathering collection. Everything stays on your device: no account, no server, no tracking.

**Status:** early. Card search works in English and German, also without a connection. Collection, decks, sync and the scanner follow; see [docs/PLAN.md](docs/PLAN.md) (German).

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

`npm run catalog` downloads about 275 MB from Scryfall and builds the card catalogue, about 26 MB. It is not part of the repository. For other card languages, name them: `npm run catalog -- de fr`.

| Command | What it does |
| --- | --- |
| `npm test` | Run the tests; needs no card data |
| `npm run build` | Build the static app into `dist/` |
| `npm run preview` | Serve the finished build |

## Search

Words match card names in every installed language; typing errors are forgiven. These filters can be combined, and a leading `-` excludes:

| Filter | Example |
| --- | --- |
| Type, text | `t:elemental`, `o:"draw a card"` |
| Colour, colour identity | `c:wu`, `c:m`, `id:simic` |
| Mana value | `mv<=3` |
| Set, rarity, artist | `set:mh2`, `r>=rare`, `a:guay` |
| Format, language | `f:commander`, `lang:de` |
| Traits | `is:gamechanger`, `is:commander`, `is:foil`, `is:token` |

## How the code is organised

- `pipeline` turns Scryfall's bulk files into the catalogue.
- `src/domain` holds logic without interface or storage.
- `src/data` runs the catalogue as SQLite in a worker.
- `src/ui` contains the React components.

## Licence and legal

The code is available under the [MIT License](LICENSE). Libraries and their licences are listed in [THIRD_PARTY.md](THIRD_PARTY.md).

Manahoard is unofficial Fan Content permitted under the [Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy). Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC. Card data and pictures come from [Scryfall](https://scryfall.com), which does not endorse Manahoard.
