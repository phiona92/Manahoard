# Manahoard: Plan

Stand 24.12.2026. Grundlage ist [BRIEF.md](BRIEF.md). Messwerte und geprüfte Annahmen stehen in [DECISIONS.md](DECISIONS.md).
Dieser Plan nennt nur, was über den Auftrag hinausgeht, ihn präzisiert oder ihm widerspricht. Alles andere gilt wie dort beschrieben.

## 1. Abweichungen vom Auftrag

| # | Auftrag | Plan | Grund |
| --- | --- | --- | --- |
| A | SQLite in OPFS, `opfs-sahpool`, Leader-Tab über Web Locks und BroadcastChannel | SQLite im Arbeitsspeicher eines Workers, komprimierte Datei im Cache | Der fertige Katalog mit Deutsch startet samt App in unter 1 s und belegt rund 100 MB. Damit entfällt die ganze Tab-Koordination |
| B | Menge als Zähler je Gerät, `Acquisition` separat, negativer Bestand wird 0 | Ein Journal aus Bewegungen, Bestand wird daraus berechnet | Die Zählerlösung erzeugt oder verdoppelt Karten, siehe Abschnitt 4 |
| C | Übergabe enthält Token und Kopierziele | Übergabe enthält die Kartenliste, Overboard ermittelt den Rest | Overboard kann das bereits, inklusive Verdoppler und Boni, siehe Abschnitt 6 |
| D | pnpm-Monorepo mit sechs Paketen, `packages/ui` gemeinsam mit Overboard | npm, ein Projekt mit den Ordnern `pipeline` und später `scanner` | Overboard nutzt npm und liegt in einem eigenen Repo. Ein gemeinsames UI-Paket hieße, Pakete zu veröffentlichen, bevor feststeht, was wirklich gleich ist |
| E | Phase 0 blockiert alles | Phase 0 zuerst, Phase 1 darf parallel starten | Sammlung, Decks und Import sind auch ohne Scanner nützlich. Scheitert er, ändert sich nur Phase 5 |
| F | Dateien über 100 MB aufteilen | Entfällt | Größte Datei ist der Katalog mit 18 MB |

## 2. Design

Es gelten Abschnitt 2 des Auftrags und die Mockups in `design/`. Overboard wird später an dieses Design angepasst, ebenso seine Übergabe- und Importfunktionen.

- Themes: System, Hell, Dunkel und OLED-Schwarz.
- Touch-Ziele sind mindestens 44 px, auch wo die Mockups 34 bis 40 px zeigen.
- Auf kleinen Kacheln stehen höchstens drei Deck-Marker, sonst zwei plus `+n`. Ein vierter würde am Handy die Copyright-Zeile berühren.
- Das `×N`-Schild ragt nach oben über die Kartenecke hinaus, damit die Manakosten lesbar bleiben.
- Meldungen erscheinen am Handy oben, weil unten die Knöpfe für den nächsten Schritt liegen.

**Kachel und Stapel sind nicht dasselbe.** Der Auftrag setzt beides gleich, die Mockups zeigen aber „4 in Decks, 2 Rote Box“ und NM neben EX auf einer Kachel. Im Plan gilt: Eine Kachel fasst alle Stapel mit gleicher Auflage, Sprache und Ausführung zusammen, die Stapel erscheinen als Zeilen nach Ort und Zustand. Ist ein Ort gefiltert, zählt die Kachel nur dessen Exemplare. `−1` nimmt zuerst aus „Unsortiert“, dann aus freien Beständen. Der gewählte Stapel steht immer sichtbar in der Leiste und lässt sich dort wechseln.

**Nach Namen stapeln** ist ein Schalter über dem Raster: Dann gibt es eine Kachel je Karte statt je Auflage, Sprache und Ausführung. Er ändert nur die Ansicht, nicht die Sammlung. Filter wirken weiter auf die einzelnen Exemplare.

## 3. Architektur

```
src/domain     Regeln ohne Oberfläche: Journal, Bestand, Zuteilung, Commander-Prüfung
src/data       Katalog-Worker, Dexie, Import und Export, Sync-Ziele
src/ui         React-Komponenten nach den Mockups
scanner/       ohne Oberfläche, mit `npm run bench:scan`
pipeline/      baut den Katalog, läuft in GitHub Actions
docs/          Plan, Entscheidungen, Auftrag
```

- Versionen wie Overboard: Vite 8, React 19, TypeScript 7, Vitest 5, Zustand, vite-plugin-pwa. Dazu Dexie, `@sqlite.org/sqlite-wasm`, Zod, fast-check. `onnxruntime-web` nur, falls Ecken oder Nummer ein Modell brauchen.
- `Catalog` ist eine schmale Schnittstelle. Wird der Speicher auf iPhones doch knapp, lässt sich dahinter auf OPFS wechseln, ohne die App zu ändern.
- Tippfehlertoleranz liefert FTS5 nicht. Dafür kommt ein Trigramm-Abgleich über die Namen dazu.
- Rund 17 % der deutschen Auflagen haben bei Scryfall nur ein Platzhalterbild. Die App zeigt dann das englische Bild derselben Auflage mit deutlichem Sprachkürzel.
- Scryfall benennt gelegentlich Sets oder Nummern um. Jeder Stapel merkt sich zusätzlich die Scryfall-ID, die Pipeline wertet die Migrationsliste aus.

**Gemeinsame Adresse mit Overboard.** Beide Apps liegen unter `phiona92.github.io` und teilen sich damit Speicher und Service-Worker-Verwaltung:

- Overboards Funktion zum Leeren des Caches (`clearCacheAndReload` in `src/data/library.ts`) löschte **alle** Caches und Service Worker der Adresse, also auch Katalog, Kartenbilder und Offline-Fähigkeit von Manahoard. Die Sammlung in IndexedDB ist nicht betroffen. Seit dem 24.12.2026 ist das behoben: Overboard löscht nur noch eigene Caches.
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
- **Sync:** Alle Geräte teilen sich eine Datei `Manahoard.json`, und jedes Gerät hält den ganzen Stand. Zusammenführen heißt vereinigen. Überschreibt ein Gerät die Datei mit einem älteren Stand, ergänzt das nächste, was fehlt.
- Ordner und Decks aus Importen bekommen eine ID aus Quelle, Art und Name.
- Orte, Decks und Deckplätze: Der letzte Schreiber gewinnt je Eintrag, Löschungen bleiben als Vermerk stehen.
- Eine Geräte-ID lebt und stirbt mit ihrem Speicher. Nach einer Neuinstallation gibt es eine neue, sonst würde ein leeres Gerät seinen alten Stand überschreiben.

Grenze: Importieren zwei Geräte vor dem ersten Sync **verschiedene** Exporte, kann die App das nicht von echten Zugängen unterscheiden. Haben Datei und Gerät bei der ersten Synchronisation nichts gemeinsam, fragt sie deshalb, ob die Datei gilt oder beide zusammengezählt werden.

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
5. **Der Titel ist ein zweiter Weg zur Karte**, nicht nur Gegenprobe. Er hilft bei verdeckten oder stark spiegelnden Illustrationen.

**Bilderkennung ohne Training.** Phase 0a hat das fertige MTG-Modell verworfen und durch ein eigenes Verfahren ersetzt: Bildfrequenzen dreier Ausschnitte werden zu 384 Bit je Kartenfassung, verglichen wird in 29 leicht verschobenen Lagen. Ergebnis unter harten Bedingungen gegen alle 71.943 Fassungen: 99,8 % richtige Karten. Zahlen und Aufbau stehen in [DECISIONS.md](DECISIONS.md). Der Index ist 3,5 MB groß, braucht kein GPU und kein Modell, und neue Sets sind sofort dabei.

Offen bleibt, wie gut das bei echten Fotos trägt. Die Verzerrungen im Test waren künstlich. Das klärt Phase 0b.

## 6. Übergabe an Overboard

Overboard ermittelt Token, Verdoppler und Boni selbst aus Kartennamen. Es genügt:

```ts
interface Handoff { v: 1; id: string; name: string; cards: string[] }   // englische Namen, je einmal, ohne Standardländer
```

Seit Dezember 2026 läuft Overboard zusätzlich in Manahoard selbst („Spieltisch“).

Als `#deck=…` mit `deflate-raw` und base64url. Der Teil hinter dem `#` erreicht nie einen Server. Eine erneute Übergabe aktualisiert das Deck über die `id`. `src/domain/handoff.ts` liegt gleichlautend in beiden Apps.

Drei Wege: direkt öffnen, QR-Code fürs Tablet, Link kopieren. Der letzte ist für die auf iPhone oder iPad installierte Overboard-App, denn sie hat einen eigenen Speicher und bekommt Links aus dem Browser nicht. Dort fügt man ihn unter „Decks“ ein.

## 7. Import, Löschen, Cloud

**Decks importieren** aus Archidekt, Moxfield, MTGO, Arena und anderen: als Text oder Datei, eingefügt oder ausgewählt. Das funktioniert auf jedem Gerät. Ein Import über den **Link** eines Decks hängt davon ab, ob die Seite Zugriffe aus fremden Webseiten erlaubt. Ohne eigenen Server lässt sich das nicht umgehen. Geprüft am 24.12.2026: Weder Archidekt noch Moxfield dokumentieren einen solchen Zugang, und Moxfield soll fremde Zugriffe blockieren. Die App bittet deshalb um den Textexport.

**CSV aus anderen Apps:** Die Scryfall-ID im Export ist immer die der englischen Karte, auch bei deutschen Zeilen. Die Sprache kommt deshalb immer aus der Spalte `Language`. Gibt es bei Scryfall keine Fassung in dieser Sprache, bleibt die Sprache trotzdem erhalten und nur das Bild ist englisch.

**Löschen** in den Einstellungen, zwei Stufen:
- **Sammlung löschen** entfernt Karten, Ordner und Decks. Eine Sicherung bleibt im Browser und lässt sich wiederherstellen.
- **Alles löschen** entfernt auch Sicherungen, Einstellungen und geladene Daten. Das ist endgültig.
- Einzelne Ordner und Decks lassen sich mit oder ohne ihre Karten löschen.
- Mit Sync reicht einfaches Leeren nicht, denn das andere Gerät brächte alles zurück. Deshalb schreibt die App einen Löschzeitpunkt, und alles Ältere gilt auf jedem Gerät als entfernt.

**Preise** kommen von Cardmarket über die Scryfall-Exporte. Eine GitHub Action baut daraus täglich eine eigene Datei von rund 0,3 MB, die App lädt nur diese. Kein Nutzer fragt Scryfall einzeln ab. Einen Preisverlauf gibt es wie im Auftrag nicht.

**Synchronisation** hat drei Wege, die sich auf einem Gerät auch kombinieren lassen:
1. **Kopplung,** der Standard für alle Geräte: einmal einen Code scannen, danach gleichen sich die Geräte über einen kleinen Server ab, solange die App offen ist. Er sieht nur verschlüsselte Teile. Aufbau, Betrieb und Abschalten stehen in `server/README.md`.
2. **Ordner** am Computer mit Chrome oder Edge und auf Android ab Chrome 132: eine lesbare Kopie in OneDrive, Google Drive oder iCloud Drive, ohne Konto in der App.
3. **Datei von Hand,** überall. Auf dem iPhone kann die App keine Datei überschreiben; legt iOS nummerierte Kopien an, führt der Computer sie zusammen und räumt sie weg.

Direkte Anmeldungen bei OneDrive oder Google Drive gibt es nicht: In einer Web-App bräuchten auch sie den Server, weil Microsoft Browser-Apps nach 24 Stunden neu anmelden lässt und Google ihnen nur kurzlebige Zugänge gibt. Sinnvoll würden sie mit einer App aus dem Store, dort geht es ohne Server, und iCloud käme dazu.

## 8. Phasen

| Phase | Inhalt | Fertig, wenn |
| --- | --- | --- |
| 0a ✓ | Bilderkennung gegen alle 72.000 Fassungen mit künstlich verzerrten Bildern | Erledigt: eigenes Verfahren statt fertigem Modell |
| 0b | Ecken finden ✓, Testseite ✓, danach Nummer lesen. Testseite fürs Handy mit Aufnahmemodus: Karte fotografieren, Karte bestätigen, als ZIP exportieren | Messwerte für 50 echte Fotos, gemeinsame Entscheidung |
| 1 ✓ | Gerüst, Design, Pipeline, Kartensuche offline | Erledigt: Suche läuft ohne Netz, am iPhone noch nicht getestet |
| 2 ✓ | Journal, Orte, Kacheln, Import, Export, Sicherung, Löschen, Verleih, Preise | Erledigt: 2.721 von 2.721 Karten, Rundlauf identisch. Am iPhone noch nicht getestet |
| 3 ✓ | Decklisten mit Import, Marker, Ziehliste, Kaufliste, Commander-Prüfung, Vorrang, Zerlegen | Erledigt: Zuteilung mit Zufallstests abgesichert |
| 4 ✓ | Synchronisation über Ordner und Datei für OneDrive, Google Drive und iCloud Drive | Erledigt: Zufallstest mit drei Geräten, danach zwei Browser gegeneinander |
| 5 | Scanner vollständig, mit Benchmark. Die Oberfläche fürs Stapelscannen ist vorgezogen und fertig ✓, Sammlernummer, Set, Sprache, Foil und The List liest er ab Jahrgang 2014 ✓, Deck per Scan prüfen ✓, Einsortier-Modus ✓, Nummern der Karten von 1998 bis 2014 ✓ | Ziele erreicht oder bewusst angepasst |
| 6 | Overboard-Übergabe ✓, offen sind Feinschliff und Barrierefreiheit | Deck öffnet sich in Overboard ✓ |
| 7 ✓ | Analyse eines Decks: Brackets, Combos, Manafarben, was raus kann, weitere Formate. Dazu Mulligans und Tauschen mit eigenen Preisen | Erledigt: gegen 206 Precons geprüft, am iPhone noch nicht getestet |
| 8 | Kopplung per Code über einen eigenen kleinen Server | Gebaut: zwei Browser gegeneinander, Server in Cloudflares Laufzeit. Am iPhone und online noch nicht getestet |

Mit dem Aufnahmemodus aus 0b musst du keine 200 Fotos sammeln und beschriften, sie entstehen beim Testen.

## 9. Antworten und offene Punkte

- **Geräte:** Getestet wird zuerst auf einem aktuellen iPhone mit Chrome. Die App soll auf allen modernen Geräten laufen.
- **Cloud:** OneDrive mit privatem Konto zuerst, dazu Google Drive und iCloud.
- **CSV-Export** liegt vor und dient nur zum Testen. Er kommt nicht ins Repo.
- **Repo öffentlich** seit dem 24.12.2026, für den Test auf dem iPhone.
- **Zusammenarbeit:** Kleinere Abweichungen entscheide ich und halte sie in `DECISIONS.md` fest. Größere schlage ich vor und warte auf ein OK.
