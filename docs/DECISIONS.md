# Entscheidungen und geprüfte Annahmen

## Geprüft am 24.12.2026

| Annahme | Ergebnis | Beleg |
| --- | --- | --- |
| Feldname für Game Changer | `game_changer`, boolesch. 59 Karten | Scryfall-API, `is:gamechanger` |
| Release-Assets haben keine CORS-Header | Stimmt. Auslieferung über GitHub Pages | Antwortheader eines Release-Assets, kein `access-control-allow-origin` |
| GitHub Pages erlaubt fremde Zugriffe und komprimiert | CORS `*`. JSON kommt gzip-komprimiert. Für `.sqlite` ungeprüft, deshalb liefern wir `.gz` und entpacken selbst | `phiona92.github.io/Overboard/data/tokens.json` |
| „All Cards“ ist mehrere GB groß | Nur entpackt. Als JSONL gzip 219 MB, „Default Cards“ 56 MB, zeilenweise lesbar | Scryfall-Bulk-Liste |
| Höchstens 2 Anfragen pro Sekunde | Gilt für `search`, `named`, `random`, `collection`. Sonst 10 pro Sekunde. Bei 429 folgen 30 s Sperre. `*.scryfall.io` hat kein Limit | Scryfall-Doku „Rate Limits“ |
| Lizenz der Scanner-Modelle | Beide MIT | Modellkarten auf Hugging Face |
| Eckenmodell 640×640, vier Punkte, ca. 7 MB | Stimmt: `mtg_4kp_s_r4b_fp16.onnx`, 7,5 MB | Modellkarte |
| Bildmodell 448×320, 256 Dimensionen, 4 bzw. 7 MB | Stimmt. Recall@1 94,1 %, Recall@5 94,6 % auf dem Validierungssatz des Autors | Modellkarte |
| Bildmodell kennt 82.115 Karten | Irreführend: 82.110 Klassen, aber nur 8.791 Illustrationen, neueste vom 09.10.2025 | `class_map.json`, abgeglichen mit Scryfall |

## Messungen

Quelle: Bulk-Dateien vom 23.12.2026, nur gedruckte Karten. Laufzeiten in Node auf der Entwicklungsmaschine, am Handy noch nicht gemessen.

| Was | Wert |
| --- | --- |
| Karten / Auflagen | 38.532 / 111.145 |
| Katalog Englisch mit Volltextindex | 30 MB, gzip 13 MB |
| Sprachpaket Deutsch | 18 MB, gzip 8 MB |
| Entpacken und Öffnen beider Dateien | rund 0,2 s, 60 MB Speicher |
| Suche deutscher Name / breite Textsuche | 0,2 ms / 7 ms im Median |
| Deutsche Auflagen | 60.334, davon 10.355 nur mit Platzhalterbild, 16 ohne deutschen Namen |
| Unterscheidbare Fassungen (Illustration, Rahmen, Rand, Vollbild, Rahmeneffekte, Layout) | 71.966 |

Die Testdateien enthielten ein vereinfachtes Schema, die endgültigen Größen können etwas abweichen.

## Entscheidungen

- **24.12.2026, Look von Overboard.** Overboard gibt Farben, Schrift und Bedienelemente vor, die Mockups in `design/` nur Inhalt und Aufbau.

## Noch zu prüfen

- Zuverlässigkeit des Foil-Sterns in der Sammlerzeile (Phase 0b)
- OneDrive mit privaten Konten, Laufzeit der Anmeldung, Dropbox (vor Phase 4)
- Ordnerauswahl auf Android mit Cloud-Ordnern (vor Phase 4)
- Startzeit und Speicherbedarf des Katalogs auf dem Handy (Phase 1)
- ManaBox-Export: passt die Scryfall-ID zur Sprachspalte? (Phase 2)
