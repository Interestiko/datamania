// DataMania - statischer Server + Koop-Multiplayer (Raeume, kein npm-Paket noetig)
import http from 'node:http';
import os from 'node:os';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Game } from './public/sim.js';
import { RELAY_URL } from './public/relay-config.js';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const PKG = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));

// Version und Update-Stand fuer die Anzeige im Spiel
let appInfo = { version: PKG.version, update: { state: 'idle', version: null, percent: 0 } };
export function setUpdateState(next) {
  appInfo = { ...appInfo, update: { ...appInfo.update, ...next } };
}
const PORT = Number(process.env.PORT) || 3000;
// 0.0.0.0 = fuer andere Geraete erreichbar (LAN und Tailscale). DM_HOST=127.0.0.1 = nur dieser PC.
const HOST = process.env.DM_HOST || '0.0.0.0';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
const COLORS = ['#f2b93b', '#4fc8f5', '#8ce05a', '#e879b7', '#b48cf2', '#ff8a5c', '#5fe0c8'];

const rooms = new Map();
let colorSeq = 0;
const randId = () => Math.random().toString(36).slice(2, 10);

function getRoom(rawCode) {
  const code = String(rawCode || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  if (code.length < 3) return null;
  let room = rooms.get(code);
  if (!room) {
    room = { code, game: new Game(), players: new Map(), version: 0, last: Date.now() };
    rooms.set(code, room);
  }
  room.last = Date.now();
  return room;
}

function roomState(room) {
  return {
    ...room.game.snapshot(),
    version: room.version,
    code: room.code,
    players: [...room.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color })),
  };
}

// Gäste laden die Seite von ihrem eigenen PC und sprechen diesen Server per IP an -> CORS nötig.
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-max-age': '86400',
};

function json(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS });
  res.end(body);
}

async function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

// ---------------- Gastgeber-Code ueber den Vermittlungsserver ----------------
// Der Host haelt eine offene Anfrage am Relay. Gaeste kommen ueber den Code herein.
const tunnel = { code: null, token: null, off: true };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Anfrage eines Gastes an den eigenen Server weitergeben
async function forwardLocal(port, q) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${q.path}`, {
      method: q.method === 'GET' ? 'GET' : 'POST',
      headers: q.body ? { 'content-type': 'application/json' } : {},
      body: q.body || undefined,
      signal: AbortSignal.timeout(15_000),
    });
    return { status: res.status, body: await res.text() };
  } catch {
    return { status: 502, body: JSON.stringify({ error: 'Der Host hat nicht geantwortet.' }) };
  }
}

async function tunnelLoop(code, token, port) {
  while (!tunnel.off && tunnel.code === code) {
    try {
      const res = await fetch(`${RELAY_URL}/host?code=${code}&token=${token}&wait=25`, {
        signal: AbortSignal.timeout(35_000),
      });
      const data = await res.json().catch(() => ({}));
      for (const q of data.requests || []) {
        const answer = await forwardLocal(port, q);
        fetch(`${RELAY_URL}/reply`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code, token, id: q.id, status: answer.status, body: answer.body }),
          signal: AbortSignal.timeout(10_000),
        }).catch(() => {});
      }
    } catch {
      await sleep(1000);
    }
  }
}

async function startInvite(port) {
  const res = await fetch(`${RELAY_URL}/register`, { method: 'POST', signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Vermittlungsserver antwortet nicht (HTTP ${res.status}).`);
  const { code, token } = await res.json();
  tunnel.code = code;
  tunnel.token = token;
  tunnel.off = false;
  tunnelLoop(code, token, port);
  console.log(`Gastgeber-Code: ${code}`);
  return code;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, CORS);
      return res.end();
    }

    if (path === '/api/join' && req.method === 'POST') {
      const body = await readJson(req);
      const room = getRoom(body.room);
      if (!room) return json(res, 400, { error: 'Raumcode braucht mindestens 3 Zeichen (a-z, 0-9).' });
      if (room.players.size >= 8) return json(res, 400, { error: 'Dieser Raum ist voll (max. 8 Spieler).' });
      const id = randId();
      const name = String(body.name || 'Spieler').slice(0, 16) || 'Spieler';
      room.players.set(id, { id, name, color: COLORS[colorSeq++ % COLORS.length], seen: Date.now() });
      room.version++;
      return json(res, 200, { id, state: roomState(room) });
    }

    if (path === '/api/action' && req.method === 'POST') {
      const body = await readJson(req);
      const room = rooms.get(String(body.room || '').toLowerCase());
      if (!room || !room.players.has(body.id)) return json(res, 410, { error: 'Raum nicht gefunden.' });
      room.players.get(body.id).seen = Date.now();
      room.game.applyAction(body.action);
      room.version++;
      return json(res, 200, { state: roomState(room) });
    }

    if (path === '/api/state' && req.method === 'GET') {
      const room = rooms.get(String(url.searchParams.get('room') || '').toLowerCase());
      const id = url.searchParams.get('id');
      if (!room || !room.players.has(id)) return json(res, 410, { error: 'Raum nicht gefunden.' });
      room.players.get(id).seen = Date.now();
      return json(res, 200, { state: roomState(room) });
    }

    if (path === '/api/leave' && req.method === 'POST') {
      const body = await readJson(req);
      const room = rooms.get(String(body.room || '').toLowerCase());
      if (room) { room.players.delete(body.id); room.version++; }
      return json(res, 200, { ok: true });
    }

    if (path === '/api/app' && req.method === 'GET') return json(res, 200, appInfo);

    if (path === '/api/invite' && req.method === 'POST') {
      try {
        const code = await startInvite(server.address().port);
        return json(res, 200, { code });
      } catch (err) {
        return json(res, 502, { error: err.message || 'Einladen ging nicht.' });
      }
    }

    // statische Dateien
    const rel = path === '/' ? 'index.html' : path.replace(/^\/+/, '');
    const file = join(ROOT, rel);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('verboten'); }
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end('nicht gefunden');
    }
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Serverfehler');
  }
});

// Simulation aller Raeume
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    room.game.tick(0.25);
    room.version++;
    for (const [id, p] of room.players) if (now - p.seen > 60_000) room.players.delete(id);
    if (room.players.size === 0 && now - room.last > 10 * 60_000) rooms.delete(room.code);
  }
}, 250);

// Tailscale vergibt IPv4-Adressen aus 100.64.0.0/10
function isTailscale(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 100 && b >= 64 && b <= 127;
}

function logAddresses(srv) {
  const port = srv.address().port;
  console.log(`DataMania laeuft auf http://127.0.0.1:${port}`);
  const others = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      others.push(`  ${isTailscale(a.address) ? 'Tailscale' : 'LAN      '}  http://${a.address}:${port}`);
    }
  }
  if (others.length) {
    console.log('Freunde oeffnen (gleicher Raumcode):');
    console.log(others.join('\n'));
  }
  console.log('Nur lokal starten: DM_HOST=127.0.0.1 npm start');
}

// port 0 = freier Port (fuer die Desktop-App)
export function startServer(port = PORT, host = HOST) {
  return server.listen(port, host, () => logAddresses(server));
}

// Nur starten, wenn die Datei direkt aufgerufen wird (nicht beim Import in die App)
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
