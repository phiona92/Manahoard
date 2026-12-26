# Kopplungsserver

Ein Briefkasten für gekoppelte Geräte. Er nimmt verschlüsselte Teile an und gibt sie an Geräte weiter, die den Code kennen. Lesen kann er sie nicht. Geht hier alles verloren, fehlt keine Karte: Jedes Gerät hat die ganze Sammlung und lädt sie beim nächsten Öffnen wieder hoch.

## Einrichten bei Cloudflare

1. Konto bei [Cloudflare](https://dash.cloudflare.com/sign-up) anlegen, der kostenlose Tarif reicht. Im Dashboard einmal **Workers & Pages** öffnen, damit die eigene Adresse `….workers.dev` entsteht.
2. Im Profil unter **API Tokens** einen eigenen Token anlegen (**Create Custom Token**), nur mit dem Recht **Account, Workers Scripts, Edit**, nur für dieses Konto und mit Ablaufdatum. Reicht das nicht, die Vorlage **Edit Cloudflare Workers** nehmen, sie darf mehr. Die Account-ID steht auf der Seite Workers & Pages.
3. Im GitHub-Repo unter **Settings, Environments** die Umgebung `letterbox` anlegen, bei **Deployment branches and tags** nur `main` zulassen und dort drei **Environment secrets** eintragen:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   - `LETTERBOX_ADMIN`: Passwort für die Übersicht, am besten 30 zufällige Zeichen aus einem Passwortmanager und nirgends sonst benutzt
4. Unter **Actions** den Workflow **Publish the pairing server** starten. Die Zusammenfassung nennt die Adresse.
5. Die Adresse unter **Settings, Secrets and variables, Actions** als **Variable** `RELAY_URL` eintragen und den Workflow **Test and publish** starten. Erst jetzt erscheint die Kopplung in der App.
6. Den API-Token bei Cloudflare wieder löschen. Der Server läuft ohne ihn weiter, gebraucht wird er erst beim nächsten Veröffentlichen.

**Was im öffentlichen Repo sichtbar ist:** der Code, die Protokolle der Workflows und die Adresse des Servers, sie steht ohnehin in der App. Secrets gehören nicht dazu: GitHub speichert sie verschlüsselt, schwärzt sie in Protokollen und gibt sie nicht an Pull Requests aus Forks.

## Betreiben

Die Übersicht liegt unter `/admin`. Sie zeigt nur Summen: Kopplungen, aktive Kopplungen, Geräte, Speicher, Anfragen.

| Zustand | Wirkung |
|---|---|
| Offen | alles möglich |
| Keine neuen Kopplungen | bestehende laufen weiter |
| Pausiert | niemand gleicht ab, die App versucht es später wieder |
| Eingestellt | die App hört auf und sagt es dem Nutzer; lässt sich zurücknehmen |

**Nur zum Testen:** Selbst koppeln und danach „Keine neuen Kopplungen“ wählen.

**Grenzen:** 8 MB je Kopplung, 20 Geräte, 10 neue Kopplungen am Tag je Adresse, 2.000 Kopplungen und 900 MB insgesamt. Ab der Hälfte der erlaubten Tagesanfragen fragen die Apps von selbst seltener. Nach einem Jahr ohne Nutzung wird eine Kopplung gelöscht.

## Abschalten und entfernen

1. In der Übersicht **Eingestellt** wählen und die Daten löschen. Ein paar Monate so lassen, damit auch selten benutzte Geräte davon erfahren.
2. Variable `RELAY_URL` löschen und die App neu veröffentlichen. Die Kopplung ist dann nirgends mehr zu sehen, Ordner und Datei funktionieren weiter.
3. Den Worker bei Cloudflare löschen.
4. Soll auch der Code weg: `server/`, `src/data/link.ts`, `src/domain/link.ts`, `src/domain/frames.ts`, `src/ui/Link.tsx`, die beiden Tests und den Workflow löschen. Der Compiler nennt danach die übrigen Stellen.

## Auf einem eigenen Server

Derselbe Code läuft mit Node ab Version 22.18 und SQLite, ohne weitere Pakete. Er braucht aus dem Repo nur `server/` und `src/domain/`:

```sh
ADMIN='…' ORIGINS='https://phiona92.github.io' DATA=/var/lib/letterbox/data.sqlite PROXY=1 PORT=8787 node server/node.ts
```

Davor gehört HTTPS, zum Beispiel mit Caddy (`reverse_proxy 127.0.0.1:8787`). `PROXY=1` nur setzen, wenn wirklich ein Proxy davorsteht. Die Datenschutztexte in `src/i18n.ts` (`privacyPair`) nennen Cloudflare und müssten dann angepasst werden.

Für einen Umzug genügt es, `RELAY_URL` zu ändern und die App neu zu veröffentlichen. Neu koppeln muss niemand.

## Protokoll

Aus dem Code (128 Bit) leitet die App per HKDF drei Dinge ab: Name des Briefkastens, Zugangstoken und Schlüssel (AES-256-GCM). Nur die ersten beiden gehen an den Server, vom Token speichert er nur den Hash.

| Anfrage | Zweck |
|---|---|
| `GET /v1/box/:id` mit `X-Have` | 204, wenn nichts neu ist, sonst die neuen Teile oder (`X-Full: 1`) alle |
| `PUT` mit `X-Base` | alles neu schreiben, `new` legt an |
| `POST` mit `X-Base` | Teile anhängen |
| `DELETE` | für alle beenden, `/me` meldet nur dieses Gerät ab |

Passt `X-Base` nicht zum letzten Stand, antwortet der Server mit 409. Die App holt dann das Neue, führt zusammen und sendet noch einmal.
