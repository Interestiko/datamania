// DataMania - Desktop-Hülle. Startet den Spielserver im Programm und öffnet das Fenster.
import { app, BrowserWindow, shell } from 'electron';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import updater from 'electron-updater';
import { startServer, setUpdateState } from '../server.js';

const { autoUpdater } = updater;
const iconPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icon.png');
let win = null;

async function openGame() {
  // Spielstaende in den Benutzerordner, damit sie nach dem Update noch da sind.
  const srv = startServer(0, '127.0.0.1', { saveDir: path.join(app.getPath('userData'), 'saves') });
  await once(srv, 'listening');

  win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 900,
    minHeight: 640,
    backgroundColor: '#080c12',
    title: 'DataMania',
    icon: iconPath,
    autoHideMenuBar: true,
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  await win.loadURL(`http://127.0.0.1:${srv.address().port}/`);
}

// Update-Stand an das Spiel melden, damit es ihn anzeigen kann
function watchUpdates() {
  autoUpdater.on('checking-for-update', () => setUpdateState({ state: 'checking' }));
  autoUpdater.on('update-available', (info) => setUpdateState({ state: 'available', version: info.version, percent: 0 }));
  autoUpdater.on('update-not-available', () => setUpdateState({ state: 'idle', version: null, percent: 0 }));
  autoUpdater.on('download-progress', (p) => setUpdateState({ state: 'downloading', percent: Math.round(p.percent || 0) }));
  autoUpdater.on('update-downloaded', (info) => setUpdateState({ state: 'ready', version: info.version }));
  autoUpdater.on('error', (err) => setUpdateState({ state: 'error', message: String(err?.message || err).slice(0, 120) }));
  autoUpdater.checkForUpdatesAndNotify();
}

app.whenReady().then(async () => {
  await openGame();
  // Updates nur in der fertigen App, nicht in der Entwicklung
  if (app.isPackaged) watchUpdates();
});

// Kurz warten, damit das automatische Speichern beim Schliessen noch ankommt.
app.on('window-all-closed', () => setTimeout(() => app.quit(), 500));
