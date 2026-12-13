// DataMania - Vermittlungsserver.
// Der Host haelt eine offene Verbindung hierher. Gaeste kommen nur mit einem kurzen Code herein.
// Laeuft ohne npm-Pakete: node relay.js
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const PORT = Number(process.env.PORT) || 8080;
const WAIT_HOST = 25_000; // so lange wartet der Host auf neue Anfragen
const WAIT_GUEST = 20_000; // so lange wartet ein Gast auf die Antwort des Hosts
const HOST_IDLE = 60_000; // ohne Lebenszeichen wird ein Code frei
// Code ohne 0, O, 1 und I - die verwechselt man beim Abtippen.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const hosts = new Map(); // code -> { token, queue, waiting, timer, pending, last }
let counter = 0;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

function json(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS });
  res.end(JSON.stringify(data));
}

function newCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 6; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  } while (hosts.has(code));
  return code;
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 2e6) req.destroy();
    });
    req.on('end', () => resolve(data));
    req.on('error', () => resolve(''));
  });
}

function findHost(code, token) {
  const host = hosts.get(String(code || '').toUpperCase());
  if (!host || host.token !== token) return null;
  return host;
}

// Der Host fragt nach Arbeit. Liegt nichts vor, bleibt die Anfrage offen.
function hostPoll(host, res) {
  host.last = Date.now();
  if (host.queue.length) return flush(host, res);
  host.waiting = res;
  host.timer = setTimeout(() => {
    host.waiting = null;
    host.timer = null;
    json(res, 200, { requests: [] });
  }, WAIT_HOST);
}

function flush(host, res) {
  const requests = host.queue.splice(0);
  host.waiting = null;
  host.timer = null;
  json(res, 200, { requests });
}

// Neue Gastanfrage: gleich an den wartenden Host geben, sonst in die Schlange.
function deliver(host, request) {
  host.queue.push(request);
  host.last = Date.now();
  if (host.waiting) {
    clearTimeout(host.timer);
    flush(host, host.waiting);
  }
}

async function guestRequest(host, req, res, path) {
  const id = String(++counter);
  const timer = setTimeout(() => {
    if (host.pending.delete(id)) json(res, 504, { error: 'Der Host hat nicht geantwortet.' });
  }, WAIT_GUEST);
  host.pending.set(id, { res, timer });
  deliver(host, { id, method: req.method, path, body: await readBody(req) });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    return res.end();
  }

  // Host meldet sich an und bekommt Code + Schluessel
  if (path === '/register' && req.method === 'POST') {
    const code = newCode();
    const token = randomBytes(12).toString('hex');
    hosts.set(code, { token, queue: [], waiting: null, timer: null, pending: new Map(), last: Date.now() });
    return json(res, 200, { code, token });
  }

  if (path === '/host' && req.method === 'GET') {
    const host = findHost(url.searchParams.get('code'), url.searchParams.get('token'));
    if (!host) return json(res, 403, { error: 'Code oder Schluessel falsch.' });
    return hostPoll(host, res);
  }

  if (path === '/reply' && req.method === 'POST') {
    let data = {};
    try {
      data = JSON.parse((await readBody(req)) || '{}');
    } catch {
      return json(res, 400, { error: 'Antwort ist kein JSON.' });
    }
    const host = findHost(data.code, data.token);
    if (!host) return json(res, 403, { error: 'Code oder Schluessel falsch.' });
    const pending = host.pending.get(String(data.id));
    if (!pending) return json(res, 404, { error: 'Anfrage ist unbekannt.' });
    clearTimeout(pending.timer);
    host.pending.delete(String(data.id));
    pending.res.writeHead(Number(data.status) || 200, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS,
    });
    return pending.res.end(String(data.body || '{}'));
  }

  // Gast: /r/<CODE>/api/join usw.
  if (path.startsWith('/r/')) {
    const rest = path.slice(3).split('/');
    const code = rest[0].toUpperCase();
    const host = hosts.get(code);
    if (!host) return json(res, 404, { error: 'Code unbekannt. Ist der Host noch da?' });
    return guestRequest(host, req, res, '/' + rest.slice(1).join('/') + url.search);
  }

  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('DataMania Vermittlung laeuft.');
});

// Alte Codes und haengende Anfragen aufraeumen
setInterval(() => {
  const now = Date.now();
  for (const [code, host] of hosts) {
    if (now - host.last > HOST_IDLE) hosts.delete(code);
  }
}, 30_000).unref();

server.listen(PORT, () => {
  console.log(`DataMania Vermittlung laeuft auf Port ${PORT}`);
});
