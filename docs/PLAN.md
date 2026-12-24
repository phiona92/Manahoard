# Manahoard: Plan

Stand 24.12.2026. Grundlage ist [BRIEF.md](BRIEF.md). Messwerte und geprüfte Annahmen stehen in [DECISIONS.md](DECISIONS.md).
Dieser Plan nennt nur, was über den Auftrag hinausgeht, ihn präzisiert oder ihm widerspricht. Alles andere gilt wie dort beschrieben.

## 1. Abweichungen vom Auftrag

| # | Auftrag | Plan | Grund |
| --- | --- | --- | --- |
| A | Design-Tokens aus Abschnitt 2, Mockups originalgetreu | Look von Overboard, Mockups liefern Inhalt und Aufbau | Entscheidung vom 24.12., siehe Abschnitt 2 |
| B | SQLite in OPFS, `opfs-sahpool`, Leader-Tab über Web Locks und BroadcastChannel | SQLite im Arbeitsspeicher eines Workers, Datei als `.gz` im Cache | Katalog Englisch plus Deutsch öffnet in rund 0,2 s und belegt 60 MB. Damit entfällt die ganze Tab-Koordination |
| C | Menge als Zähler je Gerät, `Acquisition` separat, negativer Bestand wird 0 | Ein Journal aus Bewegungen, Bestand wird daraus berechnet | Die Zählerlösung erzeugt oder verdoppelt Karten, siehe Abschnitt 4 |
| D | Übergabe enthält Token und Kopierziele | Übergabe enthält die Kartenliste, Overboard ermittelt den Rest | Overboard kann das bereits, inklusive Verdoppler und Boni, siehe Abschnitt 6 |
| E | pnpm-Monorepo mit sechs Paketen, `packages/ui` gemeinsam mit Overboard | npm, eine App plus Workspaces `scanner` und `pipeline` | Overboard nutzt npm und liegt in einem eigenen Repo. Ein gemeinsames UI-Paket hieße, Pakete zu veröffentlichen, bevor feststeht, was wirklich gleich ist |
| F | Phase 0 blockiert alles | Phase 0 zuerst, Phase 1 darf parallel starten | Sammlung, Decks und Import sind auch ohne Scanner nützlich. Scheitert er, ändert sich nur Phase 5 |
| G | Dateien über 100 MB aufteilen | Entfällt | Größte Datei ist der Bildindex mit rund 18 MB |

## 2. Design

Aus Overboard kommen: Farbvariablen inklusive Dunkel und OLED, Sofia Sans Semi Condensed, Bedienelemente (`.bar`, `.pill`, `.seg`, `.rail`, `.dock`, `.modal`), Lucide-Symbole, Anzahl als Sechseck links, Leiste rechts neben der Karte, Dock am unteren Rand auf dem Handy.

Daraus folgt:

- **Deck-Marker sitzen links** unter dem Sechseck, weil rechts die Leiste steht. Gefüllt, gestrichelt und `!` bleiben wie im Auftrag.
- Höchstens drei Marker auf kleinen Kacheln, sonst zwei plus `+n`. Ein vierter würde am Handy die Künstlerzeile verdecken.
- **Der Platz für die Leiste bleibt in jeder Zelle reserviert.** Die Leiste reicht bis zur Bildunterschrift, dadurch passen bei 1366 px fünf Spalten und das Raster springt nicht.
- Die Fußleiste am Desktop entfällt. Sie wiederholt nur Aktionen der Leiste. Rückgängig und Wiederholen stehen wie in Overboard oben.
- Bernstein bedeutet in Overboard Anzahl und Auswahl, hier zusätzlich „zu oft verplant“. Dieser Marker trägt deshalb immer das `!`.
- Touch-Ziele sind mindestens 44 px, auch wo die Mockups 34 bis 40 px zeigen.

**Kachel und Stapel sind nicht dasselbe.** Der Auftrag setzt beides gleich, die Mockups zeigen aber „4 in Decks, 2 Rote Box“ und NM neben EX auf einer Kachel. Im Plan gilt: Eine Kachel fasst alle Stapel mit gleicher Auflage, Sprache und Ausführung zusammen, die Stapel erscheinen als Zeilen nach Ort und Zustand. Ist ein Ort gefiltert, zählt die Kachel nur dessen Exemplare. `−1` nimmt zuerst aus „Unsortiert“, dann aus freien Beständen. Liegen alle Exemplare in Decks, fragt die App nach.

## 3. Architektur

```
src/domain     Regeln ohne Oberfläche: Journal, Bestand, Zuteilung, Commander-Prüfung
src/data       Katalog-Worker, Dexie, Import und Export, Sync-Ziele
src/ui         React-Komponenten im Overboard-Stil
scanner/       eigener Workspace, ohne UI, mit `npm run bench:scan`
pipeline/      eigener Workspace, läuft in GitHub Actions
docs/          Plan, Entscheidungen, Auftrag
```

- Versionen wie Overboard: Vite 8, React 19, TypeScript 7, Vitest 5, Zustand, vite-plugin-pwa. Dazu Dexie, `@sqlite.org/sqlite-wasm`, `onnxruntime-web`, Zod, fast-check.
- `Catalog` ist eine schmale Schnittstelle. Wird der Speicher auf iPhones doch knapp, lässt sich dahinter auf OPFS wechseln, ohne die App zu ändern.
- Tippfehlertoleranz liefert FTS5 nicht. Dafür kommt ein Trigramm-Abgleich über die Namen dazu.
- Rund 17 % der deutschen Auflagen haben bei Scryfall nur ein Platzhalterbild. Die App zeigt dann das englische Bild derselben Auflage mit deutlichem Sprachkürzel.
- Scryfall benennt gelegentlich Sets oder Nummern um. Jeder Stapel merkt sich zusätzlich die Scryfall-ID, die Pipeline wertet die Migrationsliste aus.

**Gemeinsame Adresse mit Overboard.** Beide Apps liegen unter `phiona92.github.io` und teilen sich damit Speicher und Service-Worker-Verwaltung:

- Overboards Funktion zum Leeren des Caches (`clearCacheAndReload` in `src/data/library.ts`) löscht **alle** Caches und Service Worker der Adresse, also auch Katalog, Kartenbilder und Offline-Fähigkeit von Manahoard. Die Sammlung in IndexedDB ist nicht betroffen. Vor der ersten Veröffentlichung braucht Overboard dort eine Einschränkung auf eigene Namen.
- Manahoard gibt allem das Präfix `manahoard-` und fasst nur Eigenes an.

## 4. Datenmodell: Journal statt Zähler

Drei Fälle, in denen die Zählerlösung aus dem Auftrag falsche Bestände liefert:

1. **Gleiche Karte, zwei Umzüge.** Ein Exemplar liegt in der Roten Box. Offline legt der Laptop es in Deck A, das Handy in Deck B. Zusammengeführt: Box −1, A 1, B 1. „Auf 0 setzen“ macht aus einer Karte zwei.
2. **Gleicher Import auf zwei Geräten.** Beide zählen den ganzen Bestand als Zugang, danach ist alles doppelt.
3. **Ordner aus dem Import.** Mit zufälligen IDs entsteht „Rote Box“ zweimal, und gleiche Stapel verschmelzen nicht.

Stattdessen:

```ts
interface Move {              // unveränderlich
  id: string;                 // zufällig, bei Importen aus Dateihash und Zeile abgeleitet
  batchId: string;            // ein Scan-Stapel, ein Import, ein Klick
  at: string;                 // Hybrid Logical Clock
  qty: number;                // immer positiv
  from: StackKey | null;      // null: Zugang
  to: StackKey | null;        // null: Abgang
  price?: number; currency?: string; date?: string;
}
```

- **Bestand** ist die Summe aller Zugänge minus Abgänge je `StackKey` und wird als Tabelle zwischengespeichert.
- Umlegen ist **ein** Eintrag mit beiden Seiten. Die Gesamtzahl kann durch Sync weder wachsen noch schrumpfen.
- Zustand ändern, Foil setzen und Verleihen sind ebenfalls Bewegungen. Teilen und Verschmelzen von Stapeln ergeben sich von selbst.
- **Rückgängig** ist die Gegenbewegung zum ganzen `batchId`, auch bei Importen und nach einem Sync.
- **Negativer Bestand bleibt in den Daten** und erscheint als Hinweis: „Laut Laptop in Deck A, laut Handy in Deck B. Wo liegt sie?“ Die Antwort ist eine normale Bewegung.
- **Sync:** Jedes Gerät schreibt nur seine eigene Datei. Zusammenführen heißt, je Gerät die neueste Datei zu nehmen und alles zu vereinigen. Alte Bewegungen fasst jedes Gerät in der eigenen Datei zu Summen zusammen, Importe bleiben über ihre `batchId` erkennbar.
- Ordner und Decks aus Importen bekommen eine ID aus Quelle, Art und Name.
- Orte, Decks und Deckplätze bleiben wie im Auftrag: letzter Schreiber gewinnt je Feld, Löschungen als Tombstones.
- Eine Geräte-ID lebt und stirbt mit ihrem Speicher. Nach einer Neuinstallation gibt es eine neue, sonst würde ein leeres Gerät seinen alten Stand überschreiben.

Grenze: Importieren zwei Geräte vor dem ersten Sync **verschiedene** Exporte, kann die App das nicht von echten Zugängen unterscheiden. Sie warnt beim Import, wenn ein eingerichtetes Sync-Ziel noch nicht gelesen wurde.

## 5. Scanner

Gemessen an allen 111.145 gedruckten Auflagen. „Mehrdeutig“ heißt: Mindestens eine weitere Auflage hat dieselbe Illustration und denselben Rahmen.

| Erscheinungsjahr | nur Bild | plus Sammlernummer | davon wegen The List |
| --- | --- | --- | --- |
| ab 2015 (Rahmen 2015) | 56,6 % | 11,2 % | 10,0 Punkte |
| 1998 bis 2014 | 43,9 % | 10,0 % | 7,7 Punkte |
| vor 1998 | 61,0 % | keine Nummer gedruckt | |

Folgen für den Ablauf:

1. **Die Nummer muss nur zwischen wenigen Kandidaten entscheiden.** Der Vergleich läuft gegen die Nummern der Bildtreffer, nicht als freie Texterkennung. Oft genügt eine lesbare Ziffer.
2. **Das Planeswalker-Symbol von The List ist wichtiger als das Set-Symbol.** Es verursacht fast alle verbleibenden Fälle und bekommt einen eigenen Schritt direkt nach der Nummer.
3. **1998 bis 2014 steht die Nummer in der Copyright-Zeile**, nicht unten links. Dafür gibt es einen zweiten Ausschnitt.
4. Das Set-Symbol wird vor allem für Karten vor 1998 gebraucht. Dort ist der Screen „Auflage wählen“ oft der Normalfall.
5. **Der Titel ist ein zweiter Weg zur Karte**, nicht nur Gegenprobe. Das ist nötig, weil das Bildmodell laut eigener Angabe in 5,4 % der Fälle die richtige Klasse nicht unter den ersten fünf hat, das Ziel aber 98 % ist.

**Größtes Risiko: das Bildmodell.** Seine 82.110 Klassen sind überwiegend Sprachfassungen derselben Karten und decken nur 8.791 Illustrationen ab, die neueste vom Oktober 2025. Von 111.145 Auflagen zeigen 81.551 ein Bild, das im Training nicht vorkam. Ob es darauf verallgemeinert, ist offen. Die 94,1 % des Autors sagen darüber in keine Richtung etwas aus. Trägt es nicht, kommen ein allgemeines Bildmodell oder ein eigenes Nachtraining in Frage.

Der Bildindex umfasst rund 72.000 unterscheidbare Fassungen, das sind 18 MB.

## 6. Übergabe an Overboard

Overboard speichert ein Deck als `{ name, tokens, cards }` und ermittelt Token, Verdoppler und Boni selbst aus Kartennamen. Es genügt:

```ts
interface DeckHandoffV1 {
  schema: 'manahoard.deck/1';
  deck: { id: string; name: string; code: string; color: string };
  cards: { name: string; oracleId: string; scryfallId: string }[]; // englischer Name, Doppelte zusammengefasst
}
```

Als `#deck=…` mit `deflate-raw` und base64url, also so, wie Overboard schon heute Boards teilt. Eine erneute Übergabe aktualisiert das Deck über die `id`.

**Problem auf iPhone und iPad:** Ein Link aus der installierten App öffnet Overboard im Browser. Die installierte Overboard-App hat aber einen eigenen Speicher und bekommt das Deck nicht. Deshalb gibt es zusätzlich „Deckliste kopieren“ (Overboard kann sie heute schon einlesen) und einen QR-Code für das Tablet am Tisch. Der Empfänger in Overboard ist eine kleine Änderung, die Testseite aus dem Auftrag entfällt damit.

## 7. Phasen

| Phase | Inhalt | Fertig, wenn |
| --- | --- | --- |
| 0a | Bildmodell gegen alle 72.000 Fassungen mit künstlich verzerrten Scryfall-Bildern, getrennt nach bekannten und unbekannten Illustrationen. Ecken und Nummer ebenso | Trefferquoten in `DECISIONS.md`, Modell bestätigt oder ersetzt |
| 0b | Testseite fürs Handy mit Aufnahmemodus: Karte fotografieren, Karte bestätigen, als ZIP exportieren | Messwerte für 50 echte Fotos, gemeinsame Entscheidung |
| 1 | Gerüst, Design, Pipeline, Kartensuche offline | Suche läuft im Flugmodus |
| 2 | Journal, Orte, Kacheln, ManaBox-Import, Export, Sicherung | Dein Export kommt vollständig an, Rundlauf-Test grün |
| 3 | Decks, Marker, Ziehliste, Commander-Prüfung | Zuteilung vollständig getestet |
| 4 | Sync über Ordner, dann OneDrive | Zwei Geräte offline geändert, danach identisch, die drei Fälle aus Abschnitt 4 als Test |
| 5 | Scanner vollständig, mit Benchmark | Ziele erreicht oder bewusst angepasst |
| 6 | Overboard-Übergabe, Feinschliff, Barrierefreiheit, README | Deck öffnet sich in Overboard |

Mit dem Aufnahmemodus aus 0b musst du keine 200 Fotos sammeln und beschriften, sie entstehen beim Testen.

## 8. Offene Fragen

1. **Repo öffentlich?** Manahoard ist derzeit privat. GitHub Pages braucht bei privaten Repos einen bezahlten Tarif, und die Kamera funktioniert am Handy nur über HTTPS. Empfehlung: vor Phase 0b öffentlich schalten.
2. **ManaBox-Export** als Testdatei, im Chat geschickt. Er kommt nicht ins Repo.
3. **Handy-Modell und Browser.**
4. **Cloud:** OneDrive wie angenommen, und ein privates Konto? Hinweis: Ordner-Sync funktioniert vermutlich nur am Rechner, weil OneDrive auf Android keinen echten Ordner anlegt. Handys bräuchten dann den direkten Zugang.
