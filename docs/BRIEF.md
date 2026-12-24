# Auftrag: Manahoard bauen

Du bist Senior-Entwickler mit Erfahrung in Offline-first-Web-Apps und Computer Vision im Browser und kennst Magic: The Gathering gut. Baue **Manahoard**, eine quelloffene, schlanke Alternative zu bekannten Sammlungs-Apps: Magic-Karten per Kamera scannen, Sammlung durchsuchen, Ordner und Decks verwalten, alles lokal gespeichert und zwischen Geräten synchron. Später wird Manahoard mit **Overboard** verbunden, meinem virtuellen Token-Board.

## 0. Arbeitsweise

1. Lies zuerst diesen Auftrag und alles in `design/`. Suche danach nach einem Overboard-Repo (Nachbarordner oder Pfad, den ich nenne). Existiert es, übernimm Stack, Design-Tokens und Komponenten von dort. Existiert es nicht, gelten die Tokens in Abschnitt 2.
2. Schreibe `docs/PLAN.md` mit Architektur, Phasen und offenen Fragen und warte auf mein OK, bevor du Code schreibst.
3. Arbeite phasenweise (Abschnitt 11). Am Ende jeder Phase: Tests grün, kurze Demo-Anleitung, Commit, Stopp.
4. Punkte mit **[PRÜFEN]** sind Annahmen. Verifiziere sie an der aktuellen Doku oder mit einem Mini-Experiment, bevor du darauf aufbaust, und notiere das Ergebnis in `docs/DECISIONS.md`.
5. Widersprich mir, wenn etwas im Auftrag technisch falsch oder unnötig kompliziert ist.

Code, Kommentare und README auf Englisch. Oberfläche zweisprachig (Deutsch, Englisch) ab dem ersten Screen, Standard nach Browsersprache.

## 1. Umfang

**Drin:** Scanner, Sammlung mit Suche, Ordner, Decks mit Markern, Ziehliste, Wunschliste, Verleih, Import und Export, lokale Speicherung, Sync, Übergabe an Overboard.

**Nicht drin:** eigener Server, Benutzerkonten, Preisverlauf, Marktplatz, Social-Funktionen, Regel-Engine, Spielsimulator, KI-Deckbau.

## 2. Design

`design/` enthält das Mockup: `*.dc.html` sind lesbare HTML-Vorlagen mit allen Maßen und Farben inline, `screens-*.png` sind Bilder davon. Setze sie originalgetreu um, aber als eigene Komponenten. Kopiere die Dateien nicht und binde `support.js` nicht ein.

| Datei | Screen |
| --- | --- |
| `Main` | Sammlung, Desktop und Tablet |
| `Deck` | Deck mit Stand, Ziehliste, Token |
| `Scan` | Scanner am Handy |
| `Version` | Auflage wählen, wenn der Scan mehrdeutig ist |
| `Mobil` | Sammlung am Handy mit Bottom Sheet |
| `Import` | Import mit Prüfliste |
| `Speicher` | Speicher und Sync |

**Von Overboard übernommen:** Werkzeugleiste oben, dynamisches Raster, eine Kachel ist ein Stapel identischer Karten, `×N`-Badge oben rechts, vertikale Leiste links neben der ausgewählten Kachel mit dem Umfang-Knopf (Alle, 1, Zahl) ganz oben, Leiste am unteren Rand, am Handy Bottom Sheet statt Seitenleiste.

**Neu in Manahoard:** Deck-Marker als Registerreiter an der rechten Kartenkante mit Zwei-Buchstaben-Kürzel und Deckfarbe.
- gefüllt: Exemplar liegt physisch im Deck
- gestrichelt: im Deck eingeplant, liegt noch woanders
- gelbes `!`: öfter verplant als vorhanden

**Tokens:** Fläche `#F3F4F6`, Karte `#FFFFFF`, Text `#17191C`, Sekundärtext `#4A5058` / `#5B6169`, Linien `#DADDE2` / `#C6CAD1`, Auswahl `#1F6FD6` auf `#E6F0FC`, Hauptknopf `#17191C`, Erfolg `#1D6B45` auf `#E3F3EA`, Warnung `#6B4200` auf `#FCEFD3`, Fehler `#8F241D` auf `#FBE6E4`. Radius 8 px für Bedienelemente, 12 px für Flächen. Schrift Instrument Sans, selbst gehostet. Ein dunkles Farbschema leitest du ab.

**Regeln:**
- Das Raster springt nie. Der Platz für die Leiste ist reserviert.
- Bedeutung nie nur über Farbe: Marker haben immer Kürzel und Beschriftung für Screenreader.
- Touch-Ziele mindestens 44 px. Alles per Tastatur bedienbar.
- Overlays verdecken nie Künstlername und Copyright-Zeile einer Kartenabbildung. Bilder nicht verzerren, umfärben oder beschneiden (Bildregeln von Scryfall).
- Listen virtualisieren. 10.000 Stapel müssen flüssig scrollen.

## 3. Architektur

Statische PWA ohne Backend, gehostet auf GitHub Pages.

- **Vite, React, TypeScript strict**, außer Overboard gibt etwas anderes vor.
- **Zwei getrennte Datenbestände, niemals vermischen:**
  - *Katalog* (alle Magic-Karten, nur lesend, ersetzbar): SQLite WASM mit FTS5 in OPFS, VFS `opfs-sahpool`. Dieses VFS braucht keine COOP/COEP-Header, was auf GitHub Pages entscheidend ist, erlaubt aber nur eine offene Verbindung. Leite daher Zugriffe mehrerer Tabs über einen Leader-Tab (Web Locks plus BroadcastChannel).
  - *Nutzerdaten* (Sammlung, Decks, Ordner, unersetzbar): IndexedDB über Dexie mit Live-Queries.
- **Erkennung:** ONNX Runtime Web in einem Worker, WebGPU mit WASM-Fallback.
- **Monorepo mit pnpm:** `apps/manahoard`, `packages/catalog` (Datenpipeline und Zugriff), `packages/scanner` (UI-frei, einzeln testbar), `packages/sync`, `packages/ui` (gemeinsam mit Overboard), `packages/contracts` (Übergabeformat).
- Lizenz MIT. Prüfe die Lizenz jeder Abhängigkeit und jedes Modells und dokumentiere sie in `THIRD_PARTY.md`.

## 4. Datenmodell

```ts
type Finish = 'nonfoil' | 'foil' | 'etched';
type Condition = 'MT' | 'NM' | 'EX' | 'GD' | 'LP' | 'PL' | 'PO'; // Cardmarket-Skala

interface Stack {            // eine Kachel
  id: string;                // deterministischer Hash über alle Felder unten außer qty
  setCode: string; collectorNumber: string; lang: string; // Identität der Auflage
  finish: Finish; condition: Condition;
  proxy: boolean; altered: boolean; misprint: boolean; signed: boolean;
  locationId: string;        // genau ein physischer Ort
  qty: number;               // abgeleitet aus dem Zähler, siehe Sync
}
interface Location { id: string; kind: 'box' | 'binder' | 'deck' | 'lent' | 'unsorted'; name: string; color?: string; code?: string; parentId?: string }
interface DeckSlot { id: string; deckId: string; oracleId: string; pinned?: { setCode: string; collectorNumber: string; lang?: string }; qty: number; board: 'commander' | 'main' | 'side' | 'maybe' }
interface Acquisition { id: string; stackId: string; qty: number; price?: number; currency?: string; date?: string; importId?: string } // unveränderlich
```

**Leitgedanke:** Eine *Deckliste* sagt, was ein Deck haben soll. Der *Ort* sagt, wo eine Karte wirklich liegt. Beides getrennt zu halten ist der Kern der App.

- Eine Änderung an einem Teil des Stapels spaltet ihn, identische Stapel verschmelzen.
- Der Status jedes Deckplatzes wird **berechnet und nie gespeichert**: 1. liegt im Deck, 2. liegt frei in einem Ordner, 3. liegt in einem anderen Deck, 4. fehlt. Die Zuteilung ist deterministisch, Decks haben eine Reihenfolge der Priorität.
- Ein Stapel ist `frei`, soweit er nicht in einem Deck liegt, nicht eingeplant und nicht verliehen ist.
- Standardländer sind von Konflikten und Ziehliste standardmäßig ausgenommen (Einstellung).
- Proxys zählen nur, wenn das Deck Proxys erlaubt.
- „Umlegen“ verschiebt Exemplare. Das Abhaken eines Eintrags in der Ziehliste ist genau so ein Umlegen.
- Alles ist rückgängig zu machen, auch ein ganzer Import oder Scan-Stapel.

## 5. Katalog-Pipeline

Eine GitHub Action läuft wöchentlich und auf Knopfdruck. Sie streamt die Scryfall-Bulk-Dateien (nie komplett in den Speicher laden, „All Cards“ ist mehrere GB groß) und erzeugt versionierte Artefakte:

1. `catalog-core.sqlite`: Oracle-Daten, alle Auflagen, Sets, Legalität, Farbidentität, Schlüsselwörter, `all_parts` für Token, Kennzeichen für Game Changer **[PRÜFEN: Feldname in der Scryfall-API]**, FTS5-Index.
2. `lang-<code>.sqlite`: gedruckte Namen, Typzeilen und Texte pro Sprache. Deutsch und Englisch sind Standard, weitere lädt man in den Einstellungen nach.
3. `scan-index.bin`: Bildvektoren für den Scanner (Abschnitt 6).
4. `manifest.json`: Version, Größe und SHA-256 je Datei.

- Der Browser lädt niemals Bulk-Dateien direkt. Er lädt nur diese Artefakte, prüft die Prüfsumme und tauscht erst nach vollständigem Download um.
- Auslieferung über GitHub Pages. Release-Assets haben vermutlich keine CORS-Header **[PRÜFEN]**. Dateien über 100 MB aufteilen.
- Kartenbilder kommen von `*.scryfall.io` und werden im Cache mit Obergrenze gehalten. Nie alle vorab laden.
- Live-Aufrufe an `api.scryfall.com` nur als Rückfallebene für brandneue Karten, über eine Warteschlange mit höchstens 2 Anfragen pro Sekunde, `Accept`-Header gesetzt, Antworten mindestens 24 Stunden gecacht. Bei 429 zurückweichen.

## 6. Scanner

Das ist der riskanteste Teil. Baue ihn als Trichter: billige, robuste Schritte zuerst, dann gezielte Schritte, die nur noch zwischen wenigen Kandidaten entscheiden müssen.

**Warum ein Merkmal nicht reicht:** Das Bild erkennt die Karte, aber nicht zuverlässig die Auflage (gleiches Bild in mehreren Sets) und kaum die Sprache. Die Sammlernummer bestimmt die Auflage exakt, ist aber winzig, spiegelt und fehlt auf alten Karten. Deshalb werden Signale kombiniert.

### Ablauf

1. **Kamera:** Rückkamera, höchste verfügbare Auflösung. Die Zeile unten links ist nur etwa 1 bis 1,5 mm hoch, bei 1080p sind das wenige Pixel. Die Erkennung läuft auf einem verkleinerten Bild, alle Textausschnitte kommen aus dem Originalbild.
2. **Ecken finden:** `dhvazquez/mtg_card_pose_estimation` auf Hugging Face (MIT, ONNX fp16, ca. 7 MB, 640×640 Eingabe, vier Eckpunkte, für ONNX Runtime Web gebaut). Rückfallebene: Kontursuche mit OpenCV.js.
3. **Qualitätstor:** Schärfe, Größe im Bild, Bewegung, überstrahlte Flächen. Nur gute Bilder gehen weiter, sonst ein konkreter Hinweis („näher ran“, „spiegelt unten links“).
4. **Entzerren** per Homographie, auch um 180° gedrehte Karten erkennen.
5. **Bildvektor:** `dhvazquez/mtg_card_identification_embeddings` (MIT, EfficientNet-Lite0, 448×320, 256 Dimensionen, int8 ca. 4 MB, fp16 ca. 7 MB). Kosinus-Suche über `scan-index.bin`, Top 20. Der Index speichert pro *visuell unterscheidbarer* Fassung (Illustration, Rahmen, Rand, Layout) einen int8-Vektor und verweist auf alle Auflagen dieser Fassung.
6. **Sammlerzeile lesen:** OCR auf den Ausschnitt unten links, per PP-OCRv5 mobile (nur Texterkennung, die Position ist bekannt). Seit dem Rahmen von 2014 stehen dort Nummer, Set-Kürzel und Sprache. Mit Mustern auswerten und nur gültige Kombinationen aus dem Katalog zulassen. Verwechslungen wie `0/O`, `1/I`, `8/B` über gewichtete Editierdistanz auffangen. Gedruckte Sprachkürzel auf Scryfall-Codes abbilden (`SP→es`, `JP→ja`, `KR→ko`, `CS→zhs`, `CT→zht`).
7. **Titel lesen:** OCR auf die Titelzeile, unscharfer Abgleich mit den gedruckten Namen aller installierten Sprachen. Liefert bei alten Karten die Sprache und dient als Gegenprobe zum Bild.
8. **Set-Symbol:** nur wenn danach noch mehrere Auflagen übrig sind. Symbolausschnitt mit den Symbolen der verbliebenen Kandidaten vergleichen, nicht mit allen Sets.
9. **Entscheiden:** Signale zu einem kalibrierten Wert zusammenführen, über 3 bis 5 Bilder abstimmen. Automatisch übernehmen nur bei hohem Wert **und** deutlichem Abstand zum Zweiten, sonst Screen `Version`. Lieber einmal zu viel fragen als still die falsche Auflage buchen. Schwellen aus dem Testdatensatz ableiten, nicht raten.

### Sonderfälle

- **The List / Mystery Booster:** trägt das ursprüngliche Set-Kürzel plus kleines Planeswalker-Symbol unten links. Als eigene Auflage behandeln (`plst`).
- **Ältere Karten:** vor 1998 keine Sammlernummer, bis 2014 kein Sprachkürzel. Dort entscheiden Bild, Titel, Rahmen und Symbol.
- **Foil:** Bei neueren Rahmen steht zwischen Set und Sprache ein Stern statt eines Punktes **[PRÜFEN: Zuverlässigkeit]**. Nur als Vorschlag verwenden, nie aus Glanz ableiten. Dazu ein Schalter „ganzer Stapel ist Foil“.
- Doppelseitige Karten (beide Seiten im Index), Split, Abenteuer, Saga, Battle, Vollbild, randlos, Token, Art Series, Kartenrückseite („bitte umdrehen“).
- Karten in Hüllen, dunkle Karte auf dunklem Tisch, Finger im Bild.

### Bedienung

- Zustandsautomat: leer, bewegt, ruhig, erkannt, gesperrt, wartet auf Wechsel. Eine liegende Karte zählt nie doppelt. Dieselbe Karte erneut zählt erst, wenn sie das Bild verlassen hat, oder über `+1`.
- Ziel vorab wählen (Ordner oder Deck), optional Set und Sprache festlegen.
- Unklare Karten halten den Fluss nicht auf, sie landen als „offen“ im Stapel. Der Stapel übersteht das Schließen der App.
- Kamerabilder verlassen das Gerät nie. Das steht auch in der App.

### Messen

`packages/scanner` bekommt ein Benchmark-Kommando (`pnpm bench:scan`) mit einem Ordner beschrifteter Fotos. Ich liefere mindestens 200 echte Fotos (Deutsch und Englisch, alt und neu, Foil, Hüllen). Die veröffentlichten Werte der Modelle stammen überwiegend aus synthetischen Daten, verlass dich also nur auf diese Messung.

Ziele (meine Setzung, nach dem ersten Lauf neu bewerten):
- richtige Karte mindestens 98 %
- richtige Auflage bei Karten ab 2015 mindestens 95 %
- falsche automatische Übernahme unter 0,5 %
- unter 1 Sekunde pro Karte auf einem Mittelklasse-Handy

## 7. Import und Export

- **Import:** CSV (inklusive `Binder Name` und `Binder Type`, daraus werden Ordner und Decks), Moxfield, Archidekt, Deckbox, Dragon Shield, Delver Lens, dazu freie Textlisten (`1 Sol Ring (C21) 263 *F*`) und beliebige CSV mit Spaltenzuordnung.
- Automatische Formaterkennung an der Kopfzeile. Trennzeichen, BOM und Dezimalkomma beachten.
- Auflösen in dieser Reihenfolge: Scryfall-ID, dann Set plus Nummer plus Sprache, dann Name plus Set, dann unscharfer Name in allen Sprachen. **Achtung:** Bei Scryfall hat jede Sprachfassung eine eigene ID. Prüfe an meinem echten Export, ob ID und Sprachspalte zusammenpassen.
- Vorschau vor dem Schreiben, nur Problemzeilen zeigen, Fehler als CSV speicherbar, danach als Ganzes rückgängig.
- Vorhandene Karten: „Bestand abgleichen“ (Standard, mehrfacher Import verdoppelt nichts) oder „Menge dazuzählen“.
- **Export:** CSV (kompatibel mit anderen Apps), Textliste, Cardmarket-Wunschliste, vollständige JSON-Sicherung. Export plus erneuter Import muss denselben Bestand ergeben (Test).

## 8. Speicher und Sync

Drei Stufen. Die erste ist immer aktiv, die anderen kommen dazu.

1. **Browser:** IndexedDB, `navigator.storage.persist()` anfordern. Safari löscht Daten nicht installierter Seiten nach sieben Tagen ohne Nutzung, daher auf iOS deutlich zur Installation auf dem Home-Bildschirm führen und vor Datenverlust warnen. Die installierte App hat einen eigenen, von Safari getrennten Speicher.
2. **Ordner auf dem Gerät:** `showDirectoryPicker()`, nur Chromium (Desktop und Android). Liegt der Ordner im OneDrive-, Nextcloud- oder iCloud-Verzeichnis, ist das bereits Cloud-Sync ohne API. Handle in IndexedDB merken, erneute Freigabe freundlich abfragen.
3. **Cloud-Konto direkt:** für iOS, Safari und Firefox. Schnittstelle `SyncTarget` mit `list`, `read`, `write`, `delete`. Erster Adapter: **OneDrive** über MSAL.js mit `Files.ReadWrite.AppFolder`, das nur den Ordner `Apps/Manahoard` sieht. Derselbe Ordner ist über Stufe 2 erreichbar, so nutzen Laptop und iPhone dieselben Dateien. Danach Dropbox, WebDAV nur bei passender CORS-Konfiguration des Servers. Refresh-Token für Browser-Apps gelten bei Microsoft in der Regel nur 24 Stunden, also stille Erneuerung und einen unaufdringlichen „Neu anmelden“-Zustand vorsehen. **[PRÜFEN: Verhalten bei privaten Konten und Token-Laufzeiten bei Dropbox]**

**Sync-Verfahren** (zustandsbasiertes CRDT, kein „letzte Datei gewinnt“):
- Jedes Gerät schreibt **nur seine eigene Datei** `state-<deviceId>.json.gz` und liest die der anderen. So entstehen nie Konfliktkopien.
- Einfache Felder: letzter Schreiber gewinnt je Feld, mit Hybrid Logical Clock.
- Mengen: Zähler mit Zu- und Abgängen je Gerät. Wenn Laptop und Handy offline je eine Karte hinzufügen, sind es danach zwei.
- Stapel-IDs sind deterministisch, dadurch verschmelzen gleiche Stapel von zwei Geräten von selbst.
- Löschungen als Tombstones. Wird ein Bestand rechnerisch negativ, auf 0 setzen und als Hinweis zeigen.
- Schemaversion in jeder Datei. Eine ältere App schreibt nie über neuere Daten.
- Eigenschaftstests: Zusammenführen ist kommutativ, assoziativ, idempotent.

Nur Nutzerdaten werden synchronisiert, nie Katalog, Bilder oder Modelle. Tägliche lokale Sicherung mit den letzten 10 Ständen, dazu manuell als Datei.

## 9. Suche und Zusatzfunktionen

- **Suche** in unter 50 ms bei 10.000 Stapeln, tolerant bei Tippfehlern, in Deutsch und Englisch zugleich („Blitzschlag“ findet Lightning Bolt).
- Teilmenge der Scryfall-Syntax: `t: o: c: id: mv: set: r: is: lang:` plus eigene Filter mit deutschen Aliassen: `free:yes` / `frei:ja`, `in:<deck>`, `loc:"Rote Box"` / `ort:`, `qty>4`.
- **Ziehliste** nach Orten gruppiert, über alle Decks oder für eines.
- **Deck per Scan prüfen:** Deck durchscannen, Abweichungen zur Liste anzeigen.
- **Einsortier-Modus:** Karte scannen, App sagt „Rote Box“ oder „fehlt in Deck Fraktale“.
- **Deck zerlegen:** alle Karten in einem Schritt zurück an einen Ort.
- **Commander-Prüfung:** 100 Karten, Singleton, Farbidentität, Bannliste, Anzahl der Game Changer. Keine automatische Bracket-Einstufung behaupten.
- **Verleih** mit Name und Datum.

## 10. Verbindung zu Overboard

`packages/contracts` enthält ein versioniertes, mit Zod geprüftes Format:

```ts
interface DeckHandoffV1 {
  schema: 'manahoard.deck/1';
  deck: { id: string; name: string; code: string; color: string };
  tokens: { scryfallId: string; oracleId: string; name: string; sourceOracleIds: string[] }[]; // aus all_parts
  copyTargets: { scryfallId: string; oracleId: string; name: string }[]; // Kreaturen für „Kopie von“
}
```

„Auf Overboard öffnen“ übergibt das komprimiert im URL-Fragment (`#deck=…`). Das funktioniert ohne Server und auch auf verschiedenen Domains, und das Fragment wird nicht an den Server gesendet. Overboard zeigt die Token dann als Palette. Die Basis-URL ist konfigurierbar. Solange Overboard noch keinen Empfänger hat, lege eine kleine Testseite an, die das Format anzeigt.

## 11. Phasen

| Phase | Inhalt | Fertig, wenn |
| --- | --- | --- |
| 0 | **Scanner-Machbarkeit** als Wegwerfseite: Ecken, Bildvektor gegen 5 Sets, OCR der Sammlerzeile, auf meinem echten Handy | Messwerte für 50 Fotos liegen vor, wir entscheiden gemeinsam |
| 1 | Gerüst, Design-System, Katalog-Pipeline, Kartensuche offline | Suche läuft im Flugmodus |
| 2 | Sammlung, Orte, Stapel, CSV-Import, Export, Sicherung | mein echter CSV-Export kommt vollständig an, Rundlauf-Test grün |
| 3 | Decks, Marker, Ziehliste, Commander-Prüfung | Status-Berechnung vollständig getestet |
| 4 | Sync über Ordner, dann OneDrive | zwei Geräte offline geändert, danach identisch |
| 5 | Scanner vollständig, mit Benchmark | Ziele aus Abschnitt 6 erreicht oder bewusst angepasst |
| 6 | Overboard-Übergabe, Feinschliff, Barrierefreiheit, README | Deck öffnet sich in Overboard oder auf der Testseite |

Phase 0 kommt bewusst zuerst: Trägt der Scanner auf dem Handy nicht, ändert das den ganzen Plan.

## 12. Qualität und Recht

- Vitest für Logik, Eigenschaftstests für Stapel und Sync, Playwright für die Hauptabläufe, Lighthouse-Prüfung der PWA in der CI.
- Kein Tracking, keine Telemetrie, keine Drittanbieter-Skripte. Strikte Content Security Policy.
- Footer mit Hinweis nach der Fan Content Policy von Wizards of the Coast und Quellenangabe Scryfall, ohne den Eindruck einer Partnerschaft. Kartendaten nicht hinter eine Bezahlschranke stellen.
- Andere Sammlungs-Apps sind nur funktionales Vorbild. Keine Texte, Symbole, Grafiken oder Code von dort übernehmen.

## 13. Was du von mir brauchst

Frag mich zu Beginn nach:
1. Pfad zum Overboard-Repo, falls vorhanden
2. meinem CSV-Export als Testdatei (nicht ins öffentliche Repo einchecken)
3. den Testfotos für Phase 0
4. Handy-Modell und Browser
5. welche Cloud ich nutze (Annahme: OneDrive)

Beginne jetzt mit Schritt 0.1.
