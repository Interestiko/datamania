# DataMania

Rechenzentrum aufbauen: Strom, Kühlung, LAN-Kabel, Server und KI-Training.
Einzelspieler und Koop-Multiplayer.

## Testen (ohne Paket)

```
npm start
```

Dann `http://127.0.0.1:3000` im Browser öffnen. Jede Änderung ist nach dem Neuladen sichtbar.
Du musst für Tests nie ein Paket bauen.

Als Fenster ohne Installation:

```
npm run app
```

## Spielen

- **Einzelspieler**: „Spiel starten“.
- **Koop mit Code**: Ein Spieler klickt „Freunde einladen“. Der Code steht danach oben im Kopf, z. B. `K7M2XQ`. Die anderen tippen nur diesen Code im Menü ein.
- Der Code gilt für eine Sitzung. Geht der Host aus dem Spiel, ist der Code weg.
- Jeder kann hosten. Auch hinter einem Router, ohne Portfreigabe.
- Der Server hört auf `0.0.0.0`. Nur lokal: `DM_HOST=127.0.0.1 npm start`. Anderer Port: `PORT=8080 npm start`.

## Vermittlungsserver (einmal einrichten)

Der Code braucht einen kleinen Server im Internet: `relay.js`. Ohne ihn geht kein Koop.

1. Kostenloses Konto bei Render anlegen: `https://dashboard.render.com/register`. Keine Karte nötig.
2. Neuen Web Service aus dem Repo `datamania` anlegen. Sprache Node, Startbefehl `node relay.js`, Plan **Free**.
3. Die Adresse des Dienstes in `public/relay-config.js` als `RELAY_URL` eintragen.
4. Danach neu bauen und ausliefern, damit die Adresse in der App steht.

Der Free-Tarif kostet nichts. Er schläft nach 15 Minuten ohne Verkehr ein. Der erste Beitritt danach dauert etwa eine Minute.

Lokal testen mit eigenem Relay:

```
PORT=8080 node relay.js
```

Dann in `public/relay-config.js` `RELAY_URL` auf `http://127.0.0.1:8080` setzen.

## Paket für andere bauen

In `package.json` unter `build.publish` steht dein GitHub-Konto:

```json
"publish": [{ "provider": "github", "owner": "Interestiko", "repo": "datamania" }]
```

Das Repo auf GitHub muss `datamania` heißen. Anderer Name? Dann hier `repo` anpassen.

Installierer erzeugen (Ergebnis in `dist/`):

```
npm run build
```

## Updates ausliefern

1. `package.json` → `"version"` erhöhen, z. B. `1.0.1`.
2. GitHub-Token mit Schreibrecht setzen: `setx GH_TOKEN "ghp_..."`
3. `npm run release` — baut, lädt hoch und erzeugt `latest.yml`.
4. Spieler starten ihr Spiel. Es lädt die neue Version beim nächsten Start.

Wichtig: Der Token darf nicht im Repo landen. `dist/` ist in `.gitignore`.

## Tests

```
npm test
```
