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
- **Koop**: Ein Spieler ist Host. Alle öffnen dieselbe Adresse und geben den gleichen Raumcode ein.
  - Gleiches WLAN oder Tailscale: Host startet `npm start`, Gäste öffnen `http://<Host-IP>:3000`.
  - Anderer Rechner, eigener Host: Im Menü Host-IP und Port eintragen.
- Der Server hört auf `0.0.0.0`. Nur lokal: `DM_HOST=127.0.0.1 npm start`.
- Anderer Port: `PORT=8080 npm start`.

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
