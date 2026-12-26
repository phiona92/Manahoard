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
| CSV-Export: passt die Scryfall-ID zur Sprachspalte? | **Nein.** Alle 1.184 deutschen Zeilen tragen die englische ID. Set und Nummer stimmen in allen 1.548 Zeilen. Für 60 Zeilen führt Scryfall keine deutsche Fassung | dein Export, abgeglichen mit `all_cards` |
| Cardmarket-Preise über Scryfall | Felder `eur` und `eur_foil`, 101.852 von 111.145 Auflagen haben einen Preis. Für Etched gibt es keinen. Scryfall nennt die Preise nach 24 Stunden veraltet und nur für Schätzungen geeignet | Scryfall-Doku „Bulk Data“, Export vom 23.12. |
| Darf die App Scryfall-Daten verteilen? | Ja, solange sie einen eigenen Nutzen bietet, nichts kostet und nicht nur Daten weiterreicht. Die App liefert deshalb nur aus, was sie selbst braucht | Scryfall-Doku „Use of Scryfall Data and Images“ |
| Bildmodell kennt 82.115 Karten | Irreführend: 82.110 Klassen, aber nur 8.791 Illustrationen, neueste vom 09.10.2025 | `class_map.json`, abgeglichen mit Scryfall |

## Messungen

Quelle: Bulk-Dateien vom 23.12.2026, nur gedruckte Karten. Laufzeiten in Node auf der Entwicklungsmaschine, am Handy noch nicht gemessen.

| Was | Wert |
| --- | --- |
| Karten / Auflagen | 38.532 / 111.145 |
| Katalog Englisch mit Volltextindex | 30 MB, gzip 13 MB |
| Sprachpaket Deutsch | 18 MB, gzip 8 MB |
| Entpacken und Öffnen beider Dateien | rund 0,2 s, 60 MB Speicher |
| Suche deutscher Name / Tippfehler / breite Textsuche | 0,3 ms / 12 ms / 18 ms im Median |
| Deutsche Auflagen | 60.334, davon 10.355 nur mit Platzhalterbild, 16 ohne deutschen Namen |
| Unterscheidbare Fassungen (Illustration, Rahmen, Rand, Vollbild, Rahmeneffekte, Layout) | 71.966 |

Diese Werte stammen aus einem vereinfachten Testschema. Der fertige Katalog mit Tippfehlersuche ist größer: 18 MB plus 8 MB für Deutsch als Download, rund 100 MB im Speicher. In Chromium startet die App damit beim ersten Mal (lokaler Server) und ohne Netz jeweils in unter einer Sekunde.

**Dein CSV-Export** in Chromium: lesen und zuordnen 0,3 s, speichern und anzeigen 0,3 s. 1.548 von 1.548 Zeilen eindeutig, 2.721 Karten, 9 Orte. Zweiter Import: keine Änderung. Export und erneuter Import: identischer Bestand.

**Rechenaufwand der Kartenerkennung:** rund 2 ms für die Merkmale und 50 ms für die Suche in 29 Lagen, in Node auf einem Kern, ohne Optimierung und ohne GPU.

## Phase 0a: Bilderkennung

**Aufbau.** 1.307 Anfragen: 707 deutsche Scans von Karten aus der vorliegenden Sammlung, also andere Bilder als im Index, und 600 zufällige Karten. „Normal“ sind leichte Unschärfe, Farbstich und bis etwa 1 % ungenaue Ecken. „Schwer“ sind 2 % ungenaue Ecken, starke Unschärfe, Helligkeitsverlauf, meist eine Spiegelung, Rauschen und JPEG-Artefakte.

**Vergleich gegen 10.381 Fassungen**, Anteil richtiger Karten auf Platz 1:

| Verfahren | deutsche Scans normal | schwer | andere normal | schwer |
| --- | --- | --- | --- | --- |
| Fertiges MTG-Modell (fp32, beste Variante) | 13,9 % | 2,5 % | 99,8 % | 48,7 % |
| Farbminiatur, ohne Training | 97,7 % | 54,7 % | 99,3 % | 69,5 % |
| Ein Frequenz-Hash, ohne Training | 100 % | 82,6 % | 100 % | 84,2 % |
| Drei Hashes, ohne Nachjustieren | nicht gemessen | 94,6 % | nicht gemessen | 96,5 % |
| **Drei Hashes, 29 Lagen** | nicht gemessen | **100 %** | nicht gemessen | **100 %** |

Das fertige Modell erkennt offenbar eher den Text als das Bild: Dieselbe Karte in einer anderen Sprache findet es nicht. Es wurde mit Sprachfassungen als getrennten Klassen trainiert. Einschränkung: Seine Bildvorverarbeitung ist nicht dokumentiert, getestet wurden zwei übliche Varianten.

**Gewähltes Verfahren gegen alle 71.943 Fassungen, schwer:** 99,8 % richtige Karten, ohne Nachjustieren 93,3 %. Nach dem Abstand zum besten Treffer einer anderen Karte:

| Mindestabstand | automatisch übernommen | davon falsch |
| --- | --- | --- |
| 0,05 | 99,5 % | 1 von 1.301 |
| 0,08 | 98,8 % | 0 von 1.291 |
| 0,12 | 96,5 % | 0 von 1.261 |

**Rezept.** Karte auf 320×448 entzerren, Graustufen. Ausschnitte: Illustration (x 25–295, y 45–250) direkt und mit lokalem Kontrastausgleich, dazu die ganze Karte (x 12–308, y 12–436) mit Kontrastausgleich. Jeweils auf 32×32 verkleinern, diskrete Kosinustransformation, die 12×12 tiefsten Frequenzen ohne die erste, davon 128 Vorzeichen gegen den Median. Anfrage in 29 Lagen: Verschiebung 0 oder ±2 %, Größe 0,965, 1 oder 1,035, dazu ±1,5° Drehung. Es zählt die beste Lage. Der Index entsteht aus den kleinen Vorschaubildern, zusammen 624 MB.

**Was das nicht leistet:** Es erkennt die Karte und ihr Bild, nicht die Sprache und nicht die Auflage bei gleichem Bild. Dafür bleiben Nummer, Titel und das Symbol von The List nötig. Die Störungen waren künstlich, echte Fotos können schlechter abschneiden.

## Phase 0b: Ecken und Live-Erkennung

**Aufbau.** 300 künstliche Kamerabilder mit 900×1200 Punkten: Karten schräg und gedreht auf dunklem Tisch, hellem Tisch, Holz, Spielmatte und zwischen anderen Karten, fast die Hälfte in Hüllen, dazu Schatten, Spiegelung, Unschärfe, Rauschen. Verglichen mit 10.381 Fassungen, je ein einzelnes Bild.

| Stand der Eckensuche | Karte richtig | sicher erkannt | davon falsch |
| --- | --- | --- | --- |
| Erste Fassung | 88,3 % | 87,3 % | 0 |
| Prüft auch Rahmen, Hülle und schwarzen Fuß als mögliche Lage | 90,3 % | 90,0 % | 0 |
| Erlaubt mehr Schräglage, verschiedenere Vorschläge | **96,3 %** | **96,0 %** | **0** |
| Zum Vergleich: echte Ecken vorgegeben | 100 % | 100 % | 0 |

- **Eigene Eckensuche statt Modell.** Das Eckenmodell aus dem Auftrag traf auf denselben Bildern nur in 23 % der Fälle genau genug und brauchte hier 1,2 s je Bild ohne GPU. Einschränkung: Eingabeformat nach Modellkarte, eine zweite Variante mit Rand war schlechter.
- **Ohne ONNX Runtime und OpenCV.** Der Scanner besteht aus rund 10 kB eigenem Code und einem Index von 4,6 MB.
- **Zeit je Bild** hier in Node: 57 ms Ecken, 47 ms Merkmale, 2 ms Suche.
- **Scannen ohne Bestätigung.** Eine Frage pro Karte bremst beim Stapelscannen, das hat der erste Test am iPhone gezeigt. Erkannte Karten kommen sofort in einen Stapel, der das Schließen der App übersteht. Mehrdeutige Auflagen bekommen einen Vorschlag und bleiben als offen markiert. Dieselbe Karte direkt noch einmal zählt nur auf Nachfrage.
- **Testfotos beschriften sich selbst:** Was beim Übernehmen aus einem Eintrag geworden ist, sagt, ob die Erkennung richtig lag. Behalten werden höchstens 100, nur auf dem Gerät und abschaltbar.
- **Fingerabdrücke werden von Build zu Build weitergereicht.** Beim ersten Mal wurden sie dabei falsch gelesen, und der Scanner erkannte online nichts mehr. Seitdem rechnet jeder Build 40 zufällige nach und bricht bei Abweichungen ab. Ändert sich das Rezept, werden alle neu erstellt.
- **Gezählt wird** erst nach zwei gleichen Antworten hintereinander. Eine liegende Karte zählt nicht erneut.
- **Die Testseite** speichert je Karte das entzerrte Bild, die unterste Zeile in voller Schärfe, eine kleine Übersicht und die Antwort. Daran entscheidet sich, wie die Sammlernummer gelesen wird.

## Akku beim Scannen

Anlass: etwa 4 % Akku in 5 Minuten mit 30 Karten. Der Scanner hat ohne Pause erkannt, auch wenn eine schon gezählte Karte nur dalag, und dafür jedes Mal das volle 4K-Bild kopiert (33 MB).

- **Gerechnet wird nur, wenn etwas passiert.** Bei Ruhe vergleicht die App fünfmal je Sekunde ein Raster aus 24×24 Helligkeiten mit dem zuletzt geprüften Bild. Die Hand ist vor der Karte im Bild, deshalb kostet das keine spürbare Zeit. Nachgeprüft wird trotzdem: alle 2 s bei einer gezählten Karte, alle 0,5 s bei leerem Tisch, alle 0,25 s bei etwas Unlesbarem.
- **Schwelle:** Je 40 Bildpaare mit echten Karten. Rauschen, 6 % mehr Licht und Zittern bis 2 von 270 Punkten lösen nie aus, eine andere Karte in exakt gleicher Lage immer, auch bei einem Drittel des Lichts.
- **Das volle Bild** wird nur noch für den Moment kopiert, der eine Karte bestätigt. Aus ihm wird auch die Nummer gelesen, daran ändert sich nichts.
- **Liegt die gezählte Karte noch da,** wird zuerst ihre bekannte Lage geprüft, mit derselben Sicherheitsgrenze. In 156 Prüfungen, davon 39 mit einer anderen Karte an derselben Stelle, war keine falsch. Neue Karten durchlaufen immer die volle Prüfung.
- **Weichzeichnen und Verkleinern** sind umgeschrieben: rund ein Viertel weniger Zeit je Bild, auf 104 Testbildern bis auf die letzte Stelle gleiche Ergebnisse.
- **Der Tonausgang** wird beim Verlassen des Scanners und bei abgeschaltetem Ton angehalten. Vorher lief er in der ganzen App weiter.
- **Ergebnis** in Chromium mit simulierter 4K-Kamera, zitternder Hand und 6 Karten in 40 s: 64 statt 155 Erkennungen, 8,2 statt 25,8 s Rechenzeit, 6 statt 155 volle Kopien. Alle Karten richtig, vom Hinlegen bis zum Zählen im Mittel 1,5 statt 1,6 s.
- **Standby:** Nach 60 s ohne neue Karte und ohne Berührung gehen Kamera und Licht aus, und das Display darf wieder dunkel werden. Antippen startet dieselbe Kamera, samt Licht. Eine Karte, die noch daliegt, zählt danach nicht noch einmal.
- **Bleibt:** Kamera in 4K und Bildschirm. Weniger Auflösung würde das Lesen der Nummer verschlechtern.

## Entscheidungen

- **Design:** Es gelten die Mockups in `design/`. Eine zwischenzeitliche Entscheidung für den Look von Overboard ist aufgehoben, Overboard zieht später nach.
- **Bilderkennung:** eigenes Verfahren ohne Training statt fertigem Modell, Begründung unten.
- **Katalog im Arbeitsspeicher** statt OPFS. Jeder Tab öffnet seine eigene Kopie, dafür entfällt jede Abstimmung zwischen Tabs.
- **Standardauflage** einer Karte ist eine schlichte Magic-Auflage, möglichst mit Bild in der gewählten Sprache. Gastwelten wie Marvel vertreten eine Karte nur, wenn es keine andere gibt.
- **Preise in eigener Datei,** nach Auflage sortiert wie der Katalog. Sonst müsste jeder täglich 30 MB laden.
- **Ausführungen** kommen als Merkmale aus Scryfall in den Katalog (Schema 4): randlos, Showcase, Extended Art, Retro-Rahmen, Spezialfoil, Chase, serialisiert. Im Set steht jede Ausführung einzeln, im ganzen Katalog jede Karte einmal. Ein Knopf schaltet beides um.
- **Token gehören zu ihrem Set.** Scryfall führt sie als eigenes Set („TFRA“). Die App zeigt sie hinter einem Knopf im Hauptset.
- **Kein eigener Preis?** Dann steht „ab“ mit dem Preis der günstigsten anderen Auflage da, sonst ein Strich.
- **Wunschliste** ist eine Deckliste ohne Deck. Synchronisation, Sicherung und Rückgängig gelten dadurch von selbst. Wer eine besondere Ausführung vormerkt, meint genau diese, sonst zählt die günstigste Auflage.
- **Preisgrenzen melden sich in der App,** nicht als Mitteilung. Dafür bräuchte es einen Server.
- **Klang nach Wert:** Jede erkannte Karte klingt nach Marimba, über 1 € nach einem Harfenlauf, über 10 € nach Einschlag, Chor und Goldregen. Ausgesucht aus je drei Hörproben. Es zählt der Euro-Preis der erkannten Ausführung, bei unklarer Auflage der des Vorschlags. Ohne Preis oder mit ausgeblendeten Preisen bleibt es bei der Marimba. Die nächste Karte blendet den Klang aus.
- **Klänge sind Noten im Code** (`src/ui/chimes.ts`) statt Aufnahmen: nichts zu laden, keine Lizenz. Beim Öffnen des Scanners werden sie einmal berechnet und danach nur abgespielt.
- **Tauschen per QR-Code:** Der Code enthält nur, was jemand sucht. Was der andere hat, bleibt auf dessen Gerät. Gelesen wird in der App selbst, denn die Kamera-App des iPhones öffnet Links im Browser, wo die Sammlung der installierten App fehlt.
- **Wertverlauf** ersetzt die frühere Entscheidung gegen einen Preisverlauf (Freigabe vom 24.12.2026). Aufgezeichnet wird ein Wert je Preistag, nur auf dem Gerät und nicht in der Synchronisation. Einzelpreise bleiben 35 Tage, die Tageswerte drei Jahre.
- **Overboard läuft auch in Manahoard,** in einem Rahmen auf derselben Adresse. Auf iPhone und iPad hat jede installierte Web-App einen eigenen Speicher, und keine kann eine andere öffnen. Eine Übergabe an die installierte Overboard-App geht deshalb nur über die Zwischenablage. Beide Wege teilen sich `handoff.ts`.
- **Deck-Doktor:** Faustregeln aus Kartentexten statt fremder Empfehlungsdaten. Rollen (Länder 37, Mana 10, Kartenziehen 10, Entfernen 9, Massenentferner 3), Themen des Commanders und die Beliebtheit aus dem Katalog ergeben die Reihenfolge. Vorgeschlagen wird nur, was frei in Ordnern liegt.
- **Auffüllen** nimmt erst Länder und Rollen, dann mindestens 25 Kreaturen, dann den Rest. Erfindet nie Karten: Reicht die Sammlung nicht, bleiben Plätze offen.
- **Deck-Ideen** werten höchstens zwei Themen und je 35 Karten. Sonst stünden Commander vorn, die nur vage „Artefakte“ erwähnen.
- **Überzählige** behalten die günstigste Auflage und bieten die teurere zum Tausch an.
- **Ordner und Box sind dasselbe.** Die Auswahl hatte keine Wirkung und ist weg. Alte Einträge bleiben, wie sie sind.
- **Hinzufügen heißt hier hinzufügen:** Ist ein Ordner oder Deck offen, legt der Plus-Knopf Karten dorthin, wahlweise aus der Sammlung oder neu. Bei einem Deck mit Liste wächst die Liste mit, wenn die Karte darauf fehlt.
- **Sammelaktionen lassen Decks in Ruhe.** Markiert man außerhalb eines Decks, zählen Exemplare in Decks und verliehene nur mit Häkchen dazu. Jede Aktion ist ein Schritt für Rückgängig.
- **Sets im Katalog zeigen alle Fassungen** nach Nummer, die Kartensuche weiterhin jede Karte einmal.
- **Einsortieren ist ein Ziel des Scanners,** kein eigener Bildschirm: Statt eines Ordners wählt man „Automatisch“. Der Vorschlag steht groß unter dem Bild und lässt sich antippen.
- **Reihenfolge der Vorschläge:** ein Deck, dem die Karte fehlt (in der Reihenfolge der Decks, abschaltbar), dann ein Ordner, der wie das Set heißt, dann der Ordner mit den meisten Karten des Sets, dann ein Ordner, mit dessen Namen der Setname beginnt. Sonst „Unsortiert“.
- **Der Vorschlag für eine Karte ändert sich beim Weiterscannen nicht,** denn sie liegt dann schon auf ihrem Stapel.
- **Schon erfasst oder neu?** Steht eine gescannte Karte bereits unter „Unsortiert“, wird sie umgelegt statt doppelt gezählt. Vor dem Eintragen lässt sich das umstellen.
- **Deck per Scan prüfen** führt einen eigenen Stapel. Verglichen wird nach Kartennamen mit der Liste, ohne Liste mit dem Inhalt. Standardländer muss niemand scannen.
- **Deck berichtigen** sucht jede gescannte Karte zuerst genau so im Deck, dann im Deck in anderer Fassung, dann in Ordnern, und erst danach gilt sie als neu. Aus anderen Decks nimmt sie nichts. Was übrig bleibt, kommt nach „Unsortiert“.
- **Die Nummernzeile wird nicht buchstabenweise gelesen,** sondern gezeichnet und verglichen: Für jede Auflage der erkannten Karte entsteht die Zeile, die unten links stehen müsste („R 0033 / FRC • DE“, vor 2023 „033/264 R / DTK • EN“). Die am besten passende gewinnt. Das braucht kein Modell und kein Training, nur 39 kleine Zeichenbilder aus Montserrat, die der Kartenschrift fast gleicht.
- **Ergebnis:** An 44 echten iPhone-Fotos wurden alle 43 lesbaren richtig gelesen, samt Sprache. Beim 44. lag die Zeile außerhalb des Ausschnitts, der ist jetzt größer. Von 352 Scans aus allen Jahren seit 2014 gelten rund 250 als sicher gelesen. Zwei davon waren falsch, beides Sonderdrucke, die dieselbe Zeile tragen wie das Original.
- **Der Vorsprung zählt im Verhältnis:** 282 und 283 sehen sich auch auf einem perfekten Bild ähnlich. Gemessen wird deshalb, wie viel vom überhaupt möglichen Abstand da ist.
- **Verglichen werden alle Auflagen der Karte,** nicht nur die mit gleichem Bild. Spiegelungen haben das Bild auf 3 von 44 Fotos der falschen Fassung zugeordnet, ohne dass die App es gemerkt hat.
- **The List** erkennt die App am Symbol links der Zeile, **Foil** am Stern statt des Punkts, **Sprache** am Kürzel. Foil nur, wenn der Stern eindeutig ist. Auf den Scans fehlt er dadurch bei etwa einem Viertel der Foils, zum Teil weil dort trotz Foil ein Punkt gedruckt ist.
- **Karten von 1998 bis 2014** tragen die Nummer in der Copyright-Zeile („1993–2003 Wizards of the Coast, Inc. 75/306“). „Wizards of the Coast“ ist auf allen gleich und dient als Anker, Nummer und Jahr stehen in festem Abstand davon. Verglichen werden Nummer, Setgröße und Jahr aller Auflagen der Karte.
- **Ergebnis bei alten Karten:** Auf 36 iPhone-Fotos war die Zeile 31-mal zu sehen. 30-mal lag die richtige Auflage vorn, 25-mal gilt sie als sicher gelesen, falsch war keine. Von 327 Scans aus rund 100 Sets waren 293 sicher und keiner falsch, mit künstlicher Unschärfe 278 und keiner falsch. Karten vor 1998 haben keine Nummer: 53 Gegenproben, keine angeblich gelesen.
- **Nicht sicher gelesene alte Zeilen** bestimmen trotzdem den Vorschlag, denn sie lagen öfter richtig als das Bild. Die Karte bleibt dann offen markiert.
- **Weltmeisterschafts-Decks und The List** tragen die Zeile der nachgedruckten Karte. Bei alten Karten nimmt die App das Original an.
- **Die Sprache alter Karten** liest der Scanner an der Typzeile („Kreatur“ oder „Creature“). Die Kartenart ist zu dem Zeitpunkt bekannt, verglichen werden nur ihre Bezeichnungen in den aktiven Sprachen, auch frühere wie „Summon“ und „Kreaturenverzauberung“. Bei neueren Karten geschieht das nur, wenn das Kürzel unten nicht lesbar war.
- **Ergebnis:** Deutsch gegen Englisch auf 320 Scans und 80 iPhone-Fotos ohne Fehler, auf den Fotos 71-mal eindeutig. Mit sechs Sprachen auf 640 Scans ebenfalls ohne Fehler; drei Abweichungen waren bei Scryfall falsch beschriftete Bilder. Ist es nicht eindeutig oder heißt es in beiden Sprachen gleich („Land“), gilt die Einstellung.
- **Weitere Kartensprachen** (Französisch, Italienisch, Spanisch, Portugiesisch, Japanisch, Koreanisch, Russisch, Chinesisch) werden in den Einstellungen zugeschaltet, weil jede 3 bis 10 MB lädt. Nur aktive Sprachen stehen zur Auswahl und werden beim Scannen geprüft. Die Oberfläche bleibt deutsch und englisch.
- **Andere Apps werden nicht genannt,** weder in der Oberfläche noch in der Doku. Der CSV-Import erkennt Spalten an ihren Namen, nicht an der Herkunft.
- **Lizenztexte** aller Bibliotheken und Fonts liegen der App als `licenses.txt` bei (`npm run licenses` nach Änderungen an den Paketen). Dazu gibt es in den Einstellungen einen Datenschutz-Abschnitt.
- **Overboard trägt jetzt das Design von Manahoard:** Schrift, Grautöne, schwarzer Hauptknopf, Blau für Ausgewähltes, Dialoge und Symbol. Eigene Farben behält dort nur, was im Spiel etwas bedeutet: das gelbe ×-Schild, Würfel und Rot für Angriff und Tod.
- **Übergabe an Overboard nur mit Namen,** ohne Scryfall- und Oracle-IDs, Farbe und Kürzel. Overboard nutzt sie nicht, und hundert zufällige IDs hätten den QR-Code gesprengt.
- **Layout zusätzlich in WebKit prüfen.** Auf dem iPhone ist jeder Browser WebKit. Es misst Auswahlfelder an ihrem längsten Eintrag, dadurch waren Dialoge dort breiter als der Bildschirm. In Chromium fiel das nie auf. Unter Ubuntu reicht `webkit2gtk-driver`.
- **Hauptknopf einer Karte steht im Fuß des Dialogs,** nicht im scrollenden Inhalt.
- **Synchronisation über eine Datei im Cloud-Ordner statt über Anmeldungen.** Ein Weg deckt alle Dienste ab, die App braucht keine Zugangsdaten. Chromium nimmt die Ordner von iCloud und anderen Diensten auf dem Mac ausdrücklich von seiner Sperrliste aus.
- **Kopplung als weiterer Weg** (Freigabe vom 26.12.2026), weil eine Webseite auf dem iPhone weder Dateien überschreiben noch sich dauerhaft bei Cloud-Diensten anmelden kann. Der Server ist nur ein Briefkasten für verschlüsselte Teile. Registrierung gibt es keine, gesteuert wird über Grenzen je Kopplung und den Abfragetakt.
- **Nur Änderungen übertragen:** 10.000 einzeln hinzugefügte Karten sind gepackt rund 1 MB. Beim ersten Mal geht alles zum Server, danach nur Neues, und nach 40 Teilen schreibt ein Gerät wieder alles in einem.
- **Ein Code für alles:** Er koppelt, stellt wieder her und ist der Schlüssel. Im QR-Code steckt er hinter `#` in einem Link, damit die Kamera des Handys Manahoard öffnet, statt nach dem Geheimnis zu suchen. Gekoppelt wird erst nach einer Bestätigung.
- **„Gekoppelt“ steht erst da, wenn ein zweites Gerät dabei ist.** Bis dahin wartet die App sichtbar darauf und fragt häufiger nach, und die Kopplung lässt sich abbrechen. Ein Gerät, das den Code nur geprüft oder die Frage nach zwei Sammlungen noch offen hat, zählt der Server nicht mit.
- **Fingerabdruck statt „neueste Änderung“** als Merkmal für den Stand: Bei mehreren Wegen kann einer etwas Älteres mitbringen, das die anderen noch nicht kennen.
- **Fremde Sammlung bei mehreren Wegen:** Wer die Karten der anderen nimmt, bekommt sie wie eine wiederhergestellte Sicherung. Sonst brächte der Ordner die aufgegebenen Karten zurück und alles wäre doppelt.
- **Ein einziges Durable Object** für alle Kopplungen: einfach, und derselbe Code läuft mit SQLite auf jedem Server. Der kostenlose Tarif ist lange vorher ausgereizt.
- **Kopplung nur, wenn `RELAY_URL` gesetzt ist.** Ohne die Variable enthält die App keine Spur davon.
- **Eine gemeinsame Datei statt einer je Gerät,** abweichend vom ersten Plan. Am Handy muss man die Datei von Hand auswählen, und eine ist leichter zu finden als die richtige von dreien. Kopien, die ein Dienst bei Konflikten anlegt („Manahoard (1).json“), liest die App mit.
- **Nummerierte Kopien räumt der Computer weg,** abweichend von der ersten Fassung, die sie liegen ließ. Auf dem iPhone kann eine Webseite keine Datei überschreiben, dort entsteht je nach Cloud-Dienst bei jedem Sichern „Manahoard 2.json“, „Manahoard 3.json“ und so weiter. Gelöscht wird nur, was genau so heißt, lesbar ist und vollständig in `Manahoard.json` steht. Kopien mit anderem Namen können eigene Sicherungen sein und bleiben.
- **Unlesbare Datei:** Die App ändert dann nichts, auch nicht die Datei.
- **Rückgängig gilt nur für das eigene Gerät.** Sonst nähme es zurück, was gerade jemand anders getan hat.
- **Löschen und Wiederherstellen gelten für alle Geräte.** Beides setzt einen Zeitpunkt, vor dem nichts mehr zählt. Später Hinzugefügtes bleibt.
- **Gelöschter Ordner, in den ein anderes Gerät noch Karten gelegt hat,** bleibt sichtbar, bis er leer ist.
- **Decklisten merken sich Kartennamen,** nicht Auflagen. Nennt eine Liste eine Auflage, ist das ein Wunsch, und jede andere Fassung zählt auch.
- **Zuteilung in drei Schritten:** Was im Deck liegt, gehört dem Deck. Freie Karten gehen in der Reihenfolge der Decks weg, ebenso Karten, die in einem anderen Deck liegen, dort aber nicht auf der Liste stehen. Der Rest ist anderswo gebraucht oder fehlt. Gespeichert wird davon nichts.
- **Decks ohne Liste** werden nicht als Quelle angeboten, sonst würde die App vorschlagen, sie zu plündern. Beim Import neu angelegte Decks bekommen ihre Liste automatisch aus dem Inhalt.
- **Standardländer** gelten als vorhanden und werden getrennt ausgewiesen. Abschaltbar.
- **Format eines Decks** folgt der Liste: mit Commander oder ab 80 Karten Commander, sonst keine Prüfung. Von Hand wählbar sind dazu Standard, Pioneer, Modern, Legacy, Vintage, Pauper und Premodern. Brawl und Oathbreaker haben eigene Regeln und fehlen.
- **Durchsicht vom 26.12.2026.** Behoben und mit Tests abgesichert:
  - **Import „Bestand abgleichen“** zählte ein Exemplar in einem Ordner der Datei auch für die Zeilen ohne Ordner mit. Kam dieselbe Karte unter „Unsortiert“ dazu, fehlte sie danach.
  - **Ein Exemplar kann nur einmal gehen.** Jede Änderung prüft, was nach allen vorigen noch da ist. Vorher ergab schnelles Doppeltippen −1 hier und 2 dort. Ein gescannter Stapel verschwindet im selben Schritt, in dem er eingetragen wird.
  - **Rückgängig kennt auch Ordner und Decks:** Ein gelöschtes Deck kommt samt Liste wieder, ein rückgängig gemachter Import nimmt seine neuen Ordner mit.
  - **Partner** werden nach Art geprüft: Partner, Partner mit Namen, eigene Gruppen wie „Friends forever“, Background, Doctor's companion. Ein Background allein kann kein Deck führen.
  - **Rulebreaker** (Set MBC, Oktober 2026) erlauben Karten außerhalb der Farbidentität, jeder anders. Deshalb stehen sie einzeln in `decks.ts`. Neue muss man dort ergänzen.
  - **Karten mit zwei gleichen Seiten** hießen im Katalog „Anointed Procession // Anointed Procession“ und hatten Manawert 0, elf Karten insgesamt. Der Katalog ist deshalb Schema 5. Alte Namen in Sammlung und Listen erkennt `plainName`.
- **Rollen im Deck-Doktor** sind an den 1.500 meistgespielten Karten nachgeschärft: Medaillons und Auren auf Ländern sind Mana, Opfer-Effekte sind Entfernen. Auslöser wie „immer wenn ein Gegner eine Karte zieht“ und eigene Karten als Ziel zählen nicht. Ein Land auf der Rückseite gilt nicht als Manabeschleuniger.
- **Länder beim Auffüllen:** Es zählt, wie viele Farben des Decks ein Land liefert. In Mehrfarbdecks kommen höchstens drei Länder ohne passende Farbe dazu, bei vier Farben eines. Fetchländer ohne passendes Ziel fallen weg.
- **Analyse ist eine eigene Seite des Decks** neben Liste und Karten (Freigabe vom 26.12.2026), abweichend vom Mockup. Vorher stand am Handy alles unter rund hundert Karten. Die Zahl am Reiter nennt verletzte Regeln.
- **Bracket nur als Untergrenze** (Freigabe vom 26.12.2026). Es gelten die Regeln vom 14.12.2026: ab 1 Game Changer Bracket 3, ab 4 oder mit schnellem Mana oder Zwei-Karten-Combo Bracket 4, ab 7, ab 4 schnellen oder bei Massen-Landzerstörung Bracket 5. Mehr als eine Karte mit Extrazug zählt als Bracket 4, das ist die Faustregel von Wizards selbst. Die Liste „Permanent Fast Mana“ steht von Hand in `bracket.ts`, Scryfall kennt nur Game Changer insgesamt. Nächste Termine für Änderungen: 8.3., 21.6., 4.10. und 13.12.2027.
- **Landsperren** erkennt die App am Kartentext. Das trifft 42 der in Commander erlaubten Karten, dazu kommen acht von Hand. Nicht gemeint sind Karten, die zerstörte Länder durch Standardländer ersetzen. Gegenprobe: Von 206 Precons landen 176 bei Bracket 1 oder 2, 16 bei 3, 13 bei 4 und einer bei 5 (Ruination). Lieber eine übersehen als falsch melden, denn ein Treffer bedeutet Bracket 5.
- **Combos** stammen von Commander Spellbook. Die Seite bietet alle in einer Datei an und bittet um Nennung mit Link. Entpackt sind das über 800 MB, deshalb liest sie der Katalogbau stückweise und nur so oft, wie der Katalog neu entsteht. Übrig bleiben rund 16.000 Combos in 0,25 MB: alle mit zwei Karten, von den anderen die mindestens etwas gespielten. Der Ablauf steht in einer eigenen Datei, siehe nächster Punkt.
- **Combo ansehen** (Wunsch vom 26.12.2026): alle Karten nebeneinander, wo jede liegen muss, was fehlt, dazu Voraussetzungen und Ablauf. Erreichbar vom Bracket, aus der Liste der Combos und von „Eine Karte fehlt“, mehrere lassen sich durchblättern. Ersetzt die frühere Entscheidung, für den Ablauf nur zu verlinken. Die Texte sind mit 0,95 MB viermal so groß wie die Liste und laden deshalb erst mit der ersten angesehenen Combo. Es gibt sie nur auf Englisch, die App setzt aber die Kartennamen in der gewählten Sprache ein. Der Link zur Quelle steht immer dabei.
- **Als Zwei-Karten-Combo** zählt, was ohne weitere Karten auskommt und etwas Endloses oder den Sieg ergibt.
- **Manafarben:** Gerechnet wird die Wahrscheinlichkeit, die nötigen Farben rechtzeitig zu haben, wenn genug Länder da sind. Unter 75 % gilt eine Karte als schwer zu wirken. Dort liegt im Mittel die schwierigste Karte je Farbe in den 206 Commander-Precons. Manasteine zählen nicht mit, sondern stehen daneben. Karten mit X gelten zwei Züge später.
- **Standardländer verteilen** schlägt die App nur vor, wenn dadurch weniger Karten hängen bleiben.
- **Was kann raus?** Zuerst Karten ohne Bezug zum Thema und ohne nötige Rolle, dann teure und selten gespielte. Teile einer vollständigen Combo nie. Herausgenommenes landet auf dem Maybeboard.
- **Tauschen** zeigt den Preis des eigenen Exemplars, die günstigste Fassung zuerst. Abgegebenes lässt sich in einem Schritt austragen.
- **Probehand** nach London-Mulligan. In Commander ist der erste frei, weil mehrere mitspielen.
- **Meldungen erscheinen auch in Dialogen,** denn ein offener Dialog sperrt alles dahinter, auch „Rückgängig“.
- **Neue Karten als kleine Ergänzung** (Wunsch vom 26.12.2026): Der ganze Katalog entsteht nur noch alle vier Wochen. Dazwischen baut GitHub jede Nacht den heutigen Stand, vergleicht ihn mit dem veröffentlichten und gibt nur den Unterschied heraus: neue Karten, Auflagen und Bilder für den Scanner, Banns, Game Changer, korrigierte Texte. Eine Ergänzung enthält immer alles seit ihrem Katalog. Ab 3 MB entsteht stattdessen ein neuer Katalog.
- **Geprüft** an echten Daten: Katalog vom 1.11. plus Ergänzung gegen den Katalog vom 26.12., 111.150 Auflagen und 72.887 Bilder ohne Abweichung. Sieben Wochen samt eines ganzen Sets wiegen rund 0,3 MB.
- **Nummern bleiben:** Was eine Ergänzung hinzufügt, behält seine Nummer in jeder späteren. Nur deshalb passen Preise und Scanner-Index auch für Geräte, die eine Ergänzung auslassen.
- **Beliebtheit** ändert sich täglich bei fast allen Karten und dient nur der Sortierung. Sie wird erst mit dem nächsten Katalog aufgefrischt.
- **Auswahlknöpfe** liegen unsichtbar hinter ihrer Beschriftung. Vorher lagen sie außerhalb des scrollenden Bereichs, und Antippen weiter unten schob den ganzen Dialog aus dem Bild.
- **Wie schnell Neues kommt,** wählt man in den erweiterten Einstellungen: sofort (Vorgabe), wöchentlich, alle vier Wochen oder nur von Hand. „Sofort“ heißt beim Öffnen der App oder bei der Rückkehr nach mehr als sechs Stunden, frühestens nach dem nächtlichen Bau. Eine neue Katalogversion der App, eine neue Kartensprache oder ein fehlender Scanner-Index holen immer den neuesten Stand, weil alte Dateien nicht mehr online liegen.
- **Preise trotz altem Katalog:** Die Preisdatei ist nach den Auflagen ihres Katalogs sortiert. Wer nach einem neuen Katalog noch den alten behält, lädt deshalb 0,56 MB Kennungen dazu, neu nach jeder Ergänzung mit neuen Karten, und ordnet die Preise darüber zu. Geprüft mit einem Katalog in umgekehrter Reihenfolge: 0,8 statt 30 MB, Preise richtig.
- **Kacheln werden über ihre Kennung angesprochen,** nie über die Position. Positionen verschieben sich bei jeder Änderung, und eine späte Antwort hätte dann die falsche Karte beschrieben.
- **Import „Bestand abgleichen“:** Ein Ordner aus der Datei enthält danach genau deren Karten. Ohne Ordner in der Datei zählt ein Exemplar überall, und es kommt nur die Differenz dazu.
- **Filter stehen in einem eigenen Bereich,** nicht im Suchtext. Das Suchfeld ist für Namen da, getippte Befehle funktionieren weiter, werden aber nicht beworben. Ersetzt die frühere Entscheidung, dass Knöpfe in den Suchtext schreiben.
- **Sprache:** Die App folgt der Systemsprache, sonst Englisch.
- **Katalogdateien enden auf `.bin`** statt `.gz`, weil manche Server `.gz` unterwegs entpacken und die Prüfsumme dann nicht passt.
- **Hinweis zur Datensicherheit** über der Sammlung, je nach Browser: rot auf iPhone, iPad und in Safari auf dem Mac, wo ungenutzte Seiten nach etwa sieben Nutzungstagen gelöscht werden. Gelb auf Android, solange der Browser den Speicher nicht schützt. Blau in Chrome und Edge am Computer ab 50 Karten ohne Synchronisation. Weggeklickt bleibt er weg, nur die rote Fassung mit vorhandenen Karten kommt nach sieben Tagen wieder.
- **Vor der Installation sichern:** Auf Apple-Geräten hat die installierte App einen eigenen, leeren Speicher. Der Hinweis führt deshalb erst zur Sicherung und dann zur Installation.
- **Das Wort „Abgleich“** heißt in der App jetzt „Synchronisation“. „Bestand abgleichen“ beim Import bleibt, das ist etwas anderes.
- **Mehrere Karten mit Shift auswählen:** Shift und Klick reicht von der zuletzt angeklickten Karte bis zu dieser, in der angezeigten Reihenfolge und auch ohne „Auswählen“. Der Anfang bleibt stehen, ein weiterer Shift-Klick macht den Bereich größer oder kleiner. Hat der erste Klick eine Karte abgewählt, wählt Shift den Bereich ab. Strg und Klick wählt einzelne Karten. Am Handy übernimmt langes Drücken die Rolle von Shift. Außerhalb der Auswahl beginnt es sie nur mit dieser einen Karte.
- **App-Symbol:** neutral mit einer Karte auf dunklem Grund, in den Einstellungen gegen Goblin, Drache, Eichhörnchen oder Krake auf einem Kartenstapel tauschbar. Vorlagen sind `design/icon-*.svg`, die PNGs in `public/icons/` sind daraus gerendert. Die Fassung `-maskable` ist kleiner gesetzt, damit runde Android-Masken nichts abschneiden. Im Browser-Tab und am Computer neben dem Namen steht von den Wesen nur der Kopf, weil die ganze Szene bei 16 Pixeln nicht mehr lesbar ist.
- **Symbol wechseln:** Je Symbol gibt es ein eigenes Manifest ohne `id`, für den Browser bleibt es damit dieselbe App. Chrome und Edge übernehmen das Symbol bei installierten Apps verzögert und eventuell erst nach Bestätigung. Auf dem iPhone steht es seit dem Hinzufügen zum Home-Bildschirm fest, die Einstellungen sagen das dazu. Chrome bemerkt ein neues Bild nur an einer neuen Adresse: Wer ein Symbol neu zeichnet, muss die Dateien umbenennen.
- **Ordner sind am Handy eine Seite, kein Dialog** (Freigabe vom 25.12.2026). Sie steht über allem in der Sammlung: Aus „Alle Karten“, Ordnern, Decks und Werkzeugen führt „Zurück“ dorthin. Die App startet weiter in „Alle Karten“.
- **Der Tab „Ordner“ steht links von „Karten“,** abweichend vom Mockup. Beim Wischen nach rechts kommt die Ordnerliste von links, die Tabs müssen dieselbe Richtung zeigen.
- **Keine Schublade am linken Rand.** Der gehört auf iPhone und Android der Zurück-Geste. Die eigene Geste gilt auf der ganzen Seite, beginnt aber 24 Pixel neben dem Rand, sobald das System dort selbst zurückgehen kann.
- **Von der Ordnerliste nach links wischen** führt immer zu „Alle Karten“, passend zur Reihenfolge der Tabs, auch ganz vom rechten Rand. Dort heißt die Geste für das System „Vorwärts“ und öffnete das eben verlassene Deck. Deshalb liegt hinter der Liste im Verlauf nie etwas: Beim Zurückkommen wird sie neu eingetragen, was alles dahinter verwirft. Darunter bleibt ein zweiter Eintrag der Liste liegen, der immer wieder benutzt wird. Der Preis: „Zurück“ aus der Liste zeigt dann einmal wieder die Liste, bevor es aus der App führt.
- **Der Browserverlauf folgt der App, nicht umgekehrt.** `domain/path.ts` bestimmt den Weg zu einer Ansicht, `history.ts` gleicht den Verlauf daran an. Keine Ansicht steht zweimal darin. Dialoge und das Auswählen von Karten haben einen eigenen Eintrag, „Zurück“ schließt also zuerst sie.
- **Die gewählte Kachel hat keinen Eintrag im Verlauf.** Ihr Blatt verdeckt die Seite nicht, und jede angetippte Karte würde den Verlauf verlängern.
- **Sortieren, Stapeln, Rückgängig und „Ordner bearbeiten“** liegen am Handy in einem Menü mit Beschriftung statt in vier kleinen Knöpfen ohne. So bleibt Platz für den Namen des Ordners.
- **Suche und Scrollposition:** Wer zur Ordnerliste zurückgeht, beendet die Suche, denn sonst wirkt der nächste Ordner leer. Zum Katalog kommt sie mit. „Zurück“ und die Tabs finden die alte Scrollposition wieder, ein neu geöffneter Ordner beginnt oben.
- **Precons** (Wunsch vom 25.12.2026) stehen bei „Neues Deck“ und im Deckimport zur Auswahl: je Jahr Name, Commander und Farben, zuerst nur Commander, auf Wunsch alle. 897 Decks, davon 206 für Commander, gepackt 0,36 MB. Geladen wird die Datei erst beim Öffnen der Auswahl.
- **Karten einer Deckliste öffnen direkt die ganze Karte** (Wunsch vom 26.12.2026). Was vorher ein eigener Dialog war, steht als Kasten im Overlay: was im Deck liegt, was fehlt, Anzahl und Bereich. Gezeigt wird die Auflage, die im Deck liegt, sonst eine eigene, sonst die von der Liste genannte. Minus endet bei 1, zum Entfernen gibt es „Von der Liste“. Fehlt etwas, ist das Deck als Ziel zum Hinzufügen vorgewählt.
- **„In deiner Sammlung“ zählt alle Auflagen** und nennt die gezeigte dazu. Vorher hieß es „Nicht in deiner Sammlung“, sobald man die Karte nur in einer anderen Auflage hatte.
- **Eine Karte ersetzt den Dialog nicht mehr, aus dem sie geöffnet wurde** (Wunsch vom 26.12.2026). Sie liegt darüber und bekommt einen Zurück-Pfeil, etwa im Deck-Doktor, bei fehlenden Combo-Karten und bei Spielsteinen. Der Dialog dahinter behält Reiter, Filter und Scrollposition. Esc und die Zurück-Geste tun überall dasselbe wie der Pfeil, das X schließt alles.
- **Sortierung mit Richtung** (Wunsch vom 26.12.2026), dauerhaft gemerkt, getrennt für Sammlung und Katalog und jeweils für die Ansicht eines einzelnen Sets. Ein neues Kriterium beginnt mit der naheliegenden Richtung: Neuestes, Teuerstes und Beliebtestes zuerst, Namen und Nummern von vorn. Karten ohne Preis stehen immer am Ende. „Preis, höchster“ und „Preis, niedrigster“ sind jetzt ein Eintrag. Am Handy liegt das auch im Katalog in einem Menü.
- **Quelle der Precons:** Wizards veröffentlicht Decklisten nur als Artikel, nicht als Daten. Genommen wird `taw/magic-preconstructed-decks-data`, aus dem auch MTGJSON seine Decks lädt (`mtgjson5/providers/github/provider.py`). Von den 206 Commander-Decks verweisen 195 auf den Artikel von Wizards, 11 auf mtg.wiki. Die App verlinkt die Quelle bei jedem Deck. Das Repo nennt keine Lizenz, deshalb liegt nichts davon in unserem.
- **Sprache beim Deckimport:** Wer „Ich habe die Karten“ wählt, bestimmt auch ihre Sprache. Vorgeschlagen wird die zuletzt gescannte, bei Precons nur, wenn es das Deck in ihr gab, sonst Englisch. Andere Sprachen bleiben mit Hinweis wählbar. Die Angaben stammen aus der Precon-Quelle und passen zu Scryfall: Von 626 Decks mit Angabe „Deutsch“ haben 560 zu über 90 % deutsche Auflagen. Abweichungen sind etwa Challenger Decks, die nur englisch erschienen. Nennt eine eingefügte Liste die Sprache einer Karte, gilt diese.
- **Precons werden beim Bauen geprüft:** Kennt Scryfall eine Karte nicht oder hat ein Commander-Deck nicht genau 100 Karten samt Commander, fällt das Deck weg. Am 25.12.2026 fiel keines weg. Fällt die Quelle aus, bleiben die Decks vom Vortag, und die Preise erscheinen trotzdem.
- **Ein Precon ist eine Textliste** mit Auflage und Foil und nimmt denselben Weg wie eine eingefügte. Nicht dabei sind Jumpstart, Secret Lair Drops ohne Deck, Landpakete, Willkommensdecks und rein digitale Decks.
- **Kartennamen sucht der Katalog gesammelt.** Einen Index für Namen gibt es nicht, jede Suche liest alle 38.500 Karten. Ein Commander-Deck fragte bisher jeden Namen einzeln ab. Das kostete hier rund 1,2 s, am Handy ein Mehrfaches, und so lange wartete auch die nächste Seite. Mit einer Abfrage für alle Namen sind es unter 0,1 s.
- **Das Panel im Scanner hat drei Größen** (Wunsch vom 26.12.2026): eine Zeile, normal und die Liste des Stapels. Wischen, Tippen auf den Griff und Tippen auf die Zeile wechseln dazwischen. Die eine Zeile bleibt gemerkt und klappt bei neuen Karten nicht von selbst auf. Sie zeigt trotzdem, was beim Scannen zählt: letzte Karte, Zielordner bei „Automatisch“, offene Auflage und die Frage nach einem zweiten Exemplar.
- **Fragen ersetzen Knöpfe, statt darüber zu stehen.** Die Auswahl der Auflage nimmt den Platz von „Auflage und Details“ ein, das öffnet weiterhin ein Tipp auf die Karte. So springt das Bild nicht von Karte zu Karte. Auf 402×874 Punkten mit Rändern wie beim iPhone 17 Pro belegt das Panel normal 23 statt 27 bis 35 %, bei „Automatisch“ 31 statt bis zu 43 %, als eine Zeile 11 %.
- **Das Kamerabild endet am Handy über dem Panel.** Vorher lag der untere Teil dahinter, und seitlich fehlte mehr.
- **Ergebnisse der letzten zwölf Ansichten** behält die App, bis sich Karten, Decks oder Preise ändern. Zurück und Wischen zeigen sie sofort, auch wenn der Worker noch rechnet.

## Noch zu prüfen

- Wischen auf dem echten iPhone, im Browser und installiert: Laufen Systemgeste am Rand und eigene Geste sauber nebeneinander? Bewegt sich beim Zurück am Rand nichts doppelt?
- Zurück-Geste auf Android: Schließt sie Dialoge und führt sie bis zur Ordnerliste, bevor sie die App verlässt?
- Symbolwechsel bei installierter App: Android (Chrome), Chrome und Edge am Computer. Kommt das neue Symbol an, und wann fragt der Browser nach?
- Hinweis zur Datensicherheit auf echten Geräten: Sichern über das Teilen-Menü auf dem iPhone, Installationsdialog auf Android, Dock-App auf dem Mac (startet sie leer?)
- GitHub schaltet Zeitpläne in öffentlichen Repos nach 60 Tagen ohne Aktivität ab. Dann bleiben die Preise stehen, bis jemand den Ablauf wieder einschaltet. Die App zeigt deshalb das Datum der Preise.
- Safari und Chrome auf dem iPhone: Start, Speicher, Installation (sobald die App online ist)
- Zuverlässigkeit des Foil-Sterns in der Sammlerzeile (Phase 0b)
- Ordnerauswahl auf Android mit Cloud-Ordnern
- Synchronisation mit den echten Programmen von OneDrive, Google Drive und iCloud. Getestet ist sie bisher mit einem simulierten Ordner
- Kopplung auf echten Geräten: Code mit der installierten iPhone-App scannen, sofortiges Übertragen beim Wechsel in eine andere App
- Kopplungsserver online: Nimmt der kostenlose Tarif die Festlegung auf die EU an (`PLACE`)? Lokal lässt sich das nicht prüfen, der Workflow meldet es
- Bilderkennung mit echten Fotos (Phase 0b)
- Panel im Scanner auf dem echten iPhone: Kommt das Wischen nach oben der Systemgeste am unteren Rand in die Quere?
- Standby auf dem iPhone: Fragt Safari beim Weiterscannen erneut nach der Kamera?
- Akkuverbrauch auf dem iPhone: vorher und nachher je 20 Minuten scannen. Gemessen ist bisher nur die Rechenzeit
- Verkleinern des Kamerabilds direkt durch den Grafikchip in Safari: Erkennt der Scanner dort genauso gut?
