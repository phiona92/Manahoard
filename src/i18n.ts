import { locale } from './store.ts';

const en = {
  search: 'Search cards', placeholder: 'Name, text or command, e.g. t:elemental id:rg', clear: 'Clear search', settings: 'Settings', close: 'Close',
  allCards: 'All cards', hits: '{n} cards', hit: '1 card', none: 'No card matches this search.', noneHint: 'Remove a filter or check the spelling.',
  fuzzy: 'No exact match. Did you mean one of these?', unknown: 'Not understood and ignored: {q}',
  colour: 'Colour', type: 'Type', set: 'Set', format: 'Format', any: 'Any', findSet: 'Set name or code', colourless: 'Colourless',
  W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green',
  creature: 'Creature', instant: 'Instant', sorcery: 'Sorcery', artifact: 'Artifact', enchantment: 'Enchantment', planeswalker: 'Planeswalker', land: 'Land', battle: 'Battle',
  opening: 'Opening the card catalogue', loading: 'Loading the card catalogue: {n} of {m} MB', loadingHint: 'This happens once. After that, search works without a connection.',
  offline: 'The card catalogue has not been loaded yet, and there is no connection.', damaged: 'The card catalogue arrived damaged.', outdated: 'The card catalogue needs a newer version of the app. Reload the page.', other: 'The card catalogue could not be opened.', retry: 'Try again',
  prints: '{n} printings', print: '1 printing', makes: 'Makes', noPicture: 'No picture', turn: 'Turn over', gameChanger: 'Game Changer', artist: 'Illustrated by {a}', chosen: 'shown',
  legal: 'Legal in {f}', notLegal: 'Not legal in {f}', banned: 'Banned in {f}', pictureIn: 'Shown in English, because Scryfall has no {l} picture.', German: 'German',
  look: 'Appearance', system: 'System', light: 'Light', dark: 'Dark', oled: 'OLED black', language: 'App language', cardLanguage: 'Card names and pictures', german: 'German', english: 'English',
  catalogue: 'Card catalogue', asOf: 'As of', languages: 'Card languages', check: 'Look for updates', checking: 'Checking', update: 'A new version is ready.', reload: 'Reload',
  about: 'About', local: 'Everything stays in this browser. No account, no tracking.',
  legalText: 'Manahoard is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC. Card data and pictures come from Scryfall, which does not endorse Manahoard.',
};
export type Key = keyof typeof en;
const de: Record<Key, string> = {
  search: 'Karten durchsuchen', placeholder: 'Name, Text oder Suchbefehl, z. B. t:elemental id:rg', clear: 'Suche leeren', settings: 'Einstellungen', close: 'Schließen',
  allCards: 'Alle Karten', hits: '{n} Karten', hit: '1 Karte', none: 'Keine Karte passt zu dieser Suche.', noneHint: 'Entferne einen Filter oder prüfe die Schreibweise.',
  fuzzy: 'Kein genauer Treffer. Meinst du eine davon?', unknown: 'Nicht verstanden und ignoriert: {q}',
  colour: 'Farbe', type: 'Typ', set: 'Set', format: 'Format', any: 'Alle', findSet: 'Name oder Kürzel des Sets', colourless: 'Farblos',
  W: 'Weiß', U: 'Blau', B: 'Schwarz', R: 'Rot', G: 'Grün',
  creature: 'Kreatur', instant: 'Spontanzauber', sorcery: 'Hexerei', artifact: 'Artefakt', enchantment: 'Verzauberung', planeswalker: 'Planeswalker', land: 'Land', battle: 'Schlacht',
  opening: 'Kartenkatalog wird geöffnet', loading: 'Kartenkatalog wird geladen: {n} von {m} MB', loadingHint: 'Das passiert nur einmal. Danach funktioniert die Suche ohne Verbindung.',
  offline: 'Der Kartenkatalog wurde noch nicht geladen, und es gibt keine Verbindung.', damaged: 'Der Kartenkatalog kam beschädigt an.', outdated: 'Der Kartenkatalog braucht eine neuere Version der App. Lade die Seite neu.', other: 'Der Kartenkatalog ließ sich nicht öffnen.', retry: 'Erneut versuchen',
  prints: '{n} Auflagen', print: '1 Auflage', makes: 'Erzeugt', noPicture: 'Kein Bild', turn: 'Umdrehen', gameChanger: 'Game Changer', artist: 'Illustration: {a}', chosen: 'angezeigt',
  legal: 'In {f} erlaubt', notLegal: 'In {f} nicht erlaubt', banned: 'In {f} gebannt', pictureIn: 'Englisches Bild, weil Scryfall kein {l} hat.', German: 'deutsches',
  look: 'Darstellung', system: 'System', light: 'Hell', dark: 'Dunkel', oled: 'OLED-Schwarz', language: 'Sprache der App', cardLanguage: 'Kartennamen und Bilder', german: 'Deutsch', english: 'Englisch',
  catalogue: 'Kartenkatalog', asOf: 'Stand', languages: 'Kartensprachen', check: 'Nach Updates suchen', checking: 'Wird geprüft', update: 'Eine neue Version ist bereit.', reload: 'Neu laden',
  about: 'Über Manahoard', local: 'Alles bleibt in diesem Browser. Kein Konto, kein Tracking.',
  legalText: 'Manahoard ist inoffizieller Fan-Inhalt, der gemäß der Fan-Content-Richtlinie erlaubt ist. Nicht von Wizards genehmigt oder unterstützt. Teile der verwendeten Materialien sind Eigentum von Wizards of the Coast. ©Wizards of the Coast LLC. Kartendaten und Bilder stammen von Scryfall, das Manahoard nicht unterstützt.',
};
export function t(k: Key, v: Record<string, string | number> = {}): string {
  return (locale() === 'de' ? de : en)[k].replace(/\{(\w)\}/g, (_, x: string) => String(v[x] ?? ''));
}
export const num = (n: number) => n.toLocaleString(locale());
