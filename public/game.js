import { Game, TILES, TOOLS, UPGRADES, W, H, idx } from './sim.js';
import { RELAY_URL } from './relay-config.js';
import { createRenderer } from './render3d.js';

const CONDUITS = ['power', 'cool', 'net'];
const KIND_COL = { power: '#f2b93b', cool: '#4fc8f5', net: '#8ce05a' };

const canvas = document.getElementById('c');
const $ = (id) => document.getElementById(id);

let game = new Game();
const view3d = createRenderer(canvas, () => game);
let mode = 'solo'; // 'solo' | 'mp'
let tool = 'server';
let hover = { x: -1, y: -1 };
let painting = false;
let paintErase = false;
let lastPainted = -1;
let paused = false; // im Hauptmenue angehalten
let started = false; // es gibt ein laufendes Spiel
let room = null;
let playerId = null;
let roomPlayers = [];
let pollTimer = null;
let apiBase = ''; // '' = der Server, der diese Seite ausliefert (eigener PC)
let appVersion = ''; // Version dieser App, fuer den Hinweis bei alten Spielstaenden
let hostLabel = '';

// Code so lesen, wie der Vermittlungsserver ihn ausgibt.
function normalizeCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// ---------------- Multiplayer ----------------
async function joinRoom(code, name, base, label) {
  apiBase = base;
  hostLabel = label;
  let res;
  try {
    res = await fetch(apiBase + '/api/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: code, name }),
    });
  } catch {
    apiBase = '';
    throw new Error(`${hostLabel} ist nicht erreichbar. Ist der Host noch im Spiel?`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    apiBase = '';
    throw new Error(data.error || `${hostLabel} hat den Beitritt abgelehnt.`);
  }
  room = data.state.code;
  playerId = data.id;
  mode = 'mp';
  paused = false;
  started = true;
  game = new Game();
  applyRemote(data.state);
  $('roomBox').hidden = false;
  $('roomCode').textContent = `${room.toUpperCase()} · ${hostLabel}`;
  $('menu').hidden = true;
  pollTimer = setInterval(pollState, 500);
}

function applyRemote(state) {
  game.applySnapshot(state);
  roomPlayers = state.players || [];
  game.recompute();
}

async function pollState() {
  try {
    const res = await fetch(`${apiBase}/api/state?room=${encodeURIComponent(room)}&id=${playerId}`);
    if (res.status === 410) return leaveRoom();
    applyRemote((await res.json()).state);
  } catch { /* nächster Versuch holt den Stand */ }
}

async function sendAction(action) {
  try {
    const res = await fetch(apiBase + '/api/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room, id: playerId, action }),
    });
    if (res.status === 410) return leaveRoom();
    applyRemote((await res.json()).state);
  } catch { /* nächster Poll holt den Stand */ }
}

function leaveRoom() {
  if (room && playerId) {
    fetch(apiBase + '/api/leave', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room, id: playerId }),
    }).catch(() => {});
  }
  clearInterval(pollTimer);
  pollTimer = null;
  room = null;
  playerId = null;
  roomPlayers = [];
  apiBase = '';
  hostLabel = '';
  mode = 'solo';
  started = false;
  paused = false;
  game = new Game();
  $('roomBox').hidden = true;
  $('menu').hidden = false;
  $('btnResume').hidden = true;
}

function act(action) {
  if (mode === 'mp') return sendAction(action);
  game.applyAction(action);
  game.recompute();
}

// ---------------- Werkzeugleiste ----------------
const toolEls = {};
TOOLS.forEach((key, i) => {
  const def = TILES[key];
  const btn = document.createElement('button');
  btn.className = 'tool';
  btn.title = def.desc;
  btn.innerHTML = `<span class="dot" style="background:${KIND_COL[def.ports[0]]}"></span>` +
    `<span class="nm">${def.name}</span><span class="ct">${def.cost}</span><kbd>${i + 1}</kbd>`;
  btn.onclick = () => selectTool(key);
  $('tools').appendChild(btn);
  toolEls[key] = btn;
});

function selectTool(t) {
  tool = t;
  for (const k of TOOLS) toolEls[k].classList.toggle('on', k === tool);
}

// ---------------- Maus ----------------
function cellFromEvent(e) {
  return view3d.pick(e.clientX, e.clientY);
}

// Darf an dieser Stelle gebaut oder geloescht werden?
function hoverOk() {
  if (!tool || !inGrid(hover)) return false;
  const occupied = !!game.cells[idx(hover.x, hover.y)];
  if (tool === 'erase') return occupied;
  return !occupied && game.credits >= TILES[tool].cost;
}

const inGrid = (p) => p.x >= 0 && p.y >= 0 && p.x < W && p.y < H;

function buildAt(p, erase) {
  if (!inGrid(p)) return;
  const i = idx(p.x, p.y);
  if (i === lastPainted) return;
  lastPainted = i;

  const occupied = !!game.cells[i];
  if (erase || tool === 'erase') {
    if (occupied) act({ type: 'remove', x: p.x, y: p.y });
    return;
  }
  const def = TILES[tool];
  if (!def || occupied || game.credits < def.cost) return;
  act({ type: 'build', x: p.x, y: p.y, tile: tool });
}

// Shift+Ziehen oder mittlere Taste dreht die Kamera, das Rad zoomt.
let dragging = false;
let dragX = 0;
let dragY = 0;

canvas.addEventListener('mousemove', (e) => {
  if (dragging) {
    view3d.orbit(e.clientX - dragX, e.clientY - dragY);
    dragX = e.clientX;
    dragY = e.clientY;
    return;
  }
  hover = cellFromEvent(e);
  if (painting && (CONDUITS.includes(tool) || tool === 'erase')) buildAt(hover, paintErase);
});
canvas.addEventListener('mouseleave', () => { hover = { x: -1, y: -1 }; });
canvas.addEventListener('mousedown', (e) => {
  e.preventDefault();
  if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
    dragging = true;
    dragX = e.clientX;
    dragY = e.clientY;
    return;
  }
  painting = true;
  paintErase = e.button === 2;
  lastPainted = -1;
  buildAt(cellFromEvent(e), paintErase);
});
window.addEventListener('mouseup', () => {
  painting = false;
  dragging = false;
  lastPainted = -1;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  view3d.zoom(e.deltaY > 0 ? 1.08 : 0.93, e.clientX, e.clientY);
}, { passive: false });

window.addEventListener('keydown', (e) => {
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= TOOLS.length) selectTool(TOOLS[n - 1]);
  else if (e.key === 'x' || e.key === 'X') selectTool('erase');
  else if (e.key === 'Escape') selectTool(null);
});

// ---------------- HUD ----------------
const netEls = {};
[['power', 'Strom'], ['cool', 'Kühlung'], ['net', 'Bandbreite']].forEach(([k, label]) => {
  const el = document.createElement('div');
  el.className = 'net';
  el.innerHTML = `<div class="lbl"><span>${label}</span><span></span></div><div class="bar"><i class="${k}"></i></div>`;
  $('nets').appendChild(el);
  netEls[k] = { fill: el.querySelector('i'), txt: el.querySelector('.lbl span:last-child') };
});

let techSig = '';
function updateTechs() {
  const sig = JSON.stringify(game.upgrades) + '|' + Math.floor(game.credits / 20) + '|' + game.rp;
  if (sig === techSig) return;
  techSig = sig;
  const box = $('techs');
  box.innerHTML = '';
  for (const u of UPGRADES) {
    const done = !!game.upgrades[u.id];
    const can = !done && game.credits >= u.cost && game.rp >= u.rp;
    const el = document.createElement('div');
    el.className = 'tech' + (done ? ' done' : '');
    el.innerHTML = `<b>${u.name}</b><p>${u.desc}</p>
      <div class="row"><span>${u.cost} Cr · ${u.rp} RP</span>
      <button ${can ? '' : 'disabled'}>${done ? 'gebaut' : 'kaufen'}</button></div>`;
    if (can) el.querySelector('button').onclick = () => act({ type: 'tech', id: u.id });
    box.appendChild(el);
  }
}

function fmt(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k';
  return Math.round(n).toString();
}

function updateHud() {
  $('hudCredits').textContent = fmt(game.credits);
  $('hudIncome').textContent = game.income.toFixed(1) + '/s';
  $('hudCompute').textContent = fmt(game.computeRate) + ' TF/s';
  $('hudRp').textContent = game.rp;

  const need = game.jobNeed();
  $('jobName').textContent = `KI-Training ${game.jobIndex + 1}`;
  $('jobNum').textContent = `${fmt(game.jobProgress)} / ${fmt(need)} TF`;
  $('jobBar').style.width = Math.min(100, (game.jobProgress / need) * 100) + '%';

  for (const k of CONDUITS) {
    const s = game.stats[k];
    netEls[k].txt.textContent = `${Math.round(s.deliv)} / ${Math.round(s.prod)}`;
    netEls[k].fill.style.width = (s.prod > 0 ? Math.min(100, (s.deliv / s.prod) * 100) : 0) + '%';
  }

  for (const k of TOOLS) toolEls[k].classList.toggle('poor', game.credits < TILES[k].cost);

  updateTechs();

  // Server ohne Anschluss melden
  const d = TILES.server.demand;
  const miss = [0, 0, 0];
  for (let i = 0; i < W * H; i++) {
    if (game.cells[i] !== 'server') continue;
    if (game.deliv.power[i] < d.power - 0.01) miss[0]++;
    if (game.deliv.cool[i] < d.cool - 0.01) miss[1]++;
    if (game.deliv.net[i] < d.net - 0.01) miss[2]++;
  }
  const text = ['ohne Strom', 'ohne Kühlung', 'ohne LAN']
    .map((label, i) => (miss[i] ? `${miss[i]} Server ${label}` : ''))
    .filter(Boolean)
    .join(' · ');
  $('warn').hidden = !text;
  $('warn').textContent = text;

  $('players').innerHTML = mode === 'mp'
    ? '<div>Im Raum:</div>' + roomPlayers.map((p) => `<span class="p"><i style="background:${p.color}"></i>${p.name}</span>`).join('')
    : '';
}

// ---------------- Loop ----------------
let last = performance.now();
let lastUi = 0;
function loop(now) {
  const dt = Math.min(0.12, (now - last) / 1000);
  last = now;
  if (mode === 'solo' && !paused) game.tick(dt);
  if (game.dirty) game.recompute();
  view3d.draw({ hover, ok: hoverOk() });
  if (now - lastUi > 100) { updateHud(); lastUi = now; }
  requestAnimationFrame(loop);
}

// ---------------- Start ----------------
selectTool('server');

$('btnSolo').onclick = () => {
  game = new Game();
  mode = 'solo';
  paused = false;
  started = true;
  $('menu').hidden = true;
};

// Gastgeber: Code holen und den eigenen Raum damit oeffnen
$('btnInvite').onclick = async () => {
  const btn = $('btnInvite');
  $('menuErr').textContent = '';
  btn.disabled = true;
  btn.textContent = 'Code wird geholt ...';
  try {
    const res = await fetch('/api/invite', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Einladen ging nicht.');
    await joinRoom(data.code, $('nameInput').value.trim() || 'Gastgeber', '', 'du hostest');
  } catch (err) {
    $('menuErr').textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Freunde einladen';
  }
};

// Gast: Code eingeben und rein
$('btnMp').onclick = async () => {
  const code = normalizeCode($('codeInput').value);
  $('menuErr').textContent = '';
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) {
    return ($('menuErr').textContent = 'Der Code hat 6 Zeichen, z. B. K7M2XQ.');
  }
  try {
    await joinRoom(code, $('nameInput').value.trim() || 'Spieler', `${RELAY_URL}/r/${code}`, 'Code ' + code);
  } catch (err) {
    $('menuErr').textContent = err.message;
  }
};

// ---------------- Hauptmenü und Spielstände ----------------
let saves = []; // zuletzt gezeigte Liste, fuer die Rueckfrage beim Ueberschreiben

function fmtWhen(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function openMenu() {
  if (mode === 'mp') return leaveRoom();
  paused = true;
  $('menuErr').textContent = '';
  $('saveMsg').textContent = '';
  $('menu').hidden = false;
  $('btnResume').hidden = !started;
  $('btnSave').disabled = !started;
  if (started && !$('saveName').value) $('saveName').value = 'Spielstand ' + fmtWhen(Date.now());
  listSaves();
}

async function listSaves() {
  const box = $('saveList');
  try {
    const res = await fetch('/api/saves');
    const data = await res.json();
    saves = data.saves || [];
    $('saveHint').textContent = saves.length ? '' : 'Noch kein Spielstand. Baue etwas und speichere dann.';
    box.textContent = '';
    for (const s of saves) {
      const row = document.createElement('div');
      row.className = 'saveRow';
      const info = document.createElement('div');
      info.className = 'saveInfo';
      const title = document.createElement('b');
      title.textContent = s.name;
      const sub = document.createElement('span');
      sub.textContent = `${fmtWhen(s.savedAt)} · ${s.credits} Credits · ${s.servers} Server`;
      info.append(title, sub);
      const load = document.createElement('button');
      load.textContent = 'Laden';
      load.onclick = () => loadGame(s.id);
      const del = document.createElement('button');
      del.className = 'del';
      del.textContent = 'Löschen';
      del.onclick = () => removeSave(s.id);
      row.append(info, load, del);
      box.append(row);
    }
  } catch {
    $('saveHint').textContent = 'Spielstände konnten nicht geladen werden.';
  }
}

async function saveGame() {
  const name = $('saveName').value.trim();
  $('saveMsg').textContent = '';
  if (!started) return ($('saveMsg').textContent = 'Es läuft kein Spiel.');
  if (!name) return ($('saveMsg').textContent = 'Gib dem Spielstand einen Namen.');
  // Nicht still ersetzen: erst fragen, wenn der Name schon belegt ist.
  const same = saves.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (same && !confirm(`Es gibt schon einen Spielstand „${same.name}“. Diesen ersetzen?`)) {
    $('saveHint').textContent = '';
    return ($('saveMsg').textContent = 'Nicht gespeichert. Wähle einen anderen Namen.');
  }
  const btn = $('btnSave');
  btn.disabled = true;
  try {
    const res = await fetch('/api/saves', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, state: game.snapshot() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Speichern ging nicht.');
    await listSaves();
    $('saveHint').textContent = `Gespeichert: ${data.save.name}`;
  } catch (err) {
    $('saveMsg').textContent = err.message;
  } finally {
    btn.disabled = !started;
  }
}

// Prueft einen Spielstand, bevor er das laufende Spiel ersetzt.
// Gibt einen Text zurueck, wenn er nicht ladbar ist.
function checkSave(state) {
  if (!state || !Array.isArray(state.cells)) return 'Der Spielstand ist beschädigt. Die Karte fehlt.';
  if (state.cells.length !== W * H) {
    return `Der Spielstand passt nicht zu diesem Feld (${state.cells.length} statt ${W * H} Kacheln). Er kommt von einer anderen Version.`;
  }
  for (const c of state.cells) {
    if (c && !TILES[c]) return `Der Spielstand enthält ein unbekanntes Gebäude (${c}). Er kommt von einer anderen Version.`;
  }
  if (!Number.isFinite(state.credits)) return 'Der Spielstand ist beschädigt. Die Credits fehlen.';
  return '';
}

async function loadGame(id) {
  $('saveMsg').textContent = '';
  try {
    const res = await fetch('/api/saves/' + encodeURIComponent(id));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Laden ging nicht.');
    const save = data.save || {};
    const problem = checkSave(save.state);
    // Nichts ersetzen, wenn der Stand nicht passt. Sonst waere das Feld leer.
    if (problem) return ($('saveMsg').textContent = problem);
    if (mode === 'mp') leaveRoom();
    game = new Game();
    game.applySnapshot(save.state);
    game.recompute();
    mode = 'solo';
    paused = false;
    started = true;
    $('saveName').value = save.name || '';
    const note = save.app && appVersion && save.app !== appVersion
      ? `Geladen. Hinweis: Der Spielstand wurde mit Version ${save.app} gemacht.`
      : '';
    await listSaves();
    if (note) {
      // Meldung sichtbar lassen, damit der Hinweis nicht untergeht.
      $('saveHint').textContent = note;
      $('btnResume').hidden = false;
      $('btnSave').disabled = false;
    } else {
      $('menu').hidden = true;
    }
  } catch (err) {
    $('saveMsg').textContent = err.message;
  }
}

async function removeSave(id) {
  if (!confirm('Diesen Spielstand löschen?')) return;
  try {
    await fetch('/api/saves/' + encodeURIComponent(id), { method: 'DELETE' });
    await listSaves();
  } catch {
    $('saveMsg').textContent = 'Löschen ging nicht.';
  }
}

$('btnMenu').onclick = openMenu;
$('btnResume').onclick = () => { $('menu').hidden = true; paused = false; };
$('btnSave').onclick = saveGame;
$('saveName').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveGame(); });
listSaves();

// ---------------- Schnellspeichern im Spiel ----------------
const QUICK_NAME = 'Schnellspeicher';
let toastTimer = null;

function toast(text, bad) {
  const el = $('toast');
  el.textContent = text;
  el.classList.toggle('bad', !!bad);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4000);
}

// Ein fester Platz. Jeder Druck ueberschreibt den letzten Schnellspeicher.
async function quickSave() {
  if (mode === 'mp') return toast('Im Koop nicht möglich.', true);
  if (!started) return toast('Es läuft kein Spiel.', true);
  const btn = $('btnQuickSave');
  btn.disabled = true;
  try {
    const res = await fetch('/api/saves', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: QUICK_NAME, state: game.snapshot() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Speichern ging nicht.');
    toast(`In „${QUICK_NAME}“ gespeichert.`);
    await listSaves(); // Liste im Hauptmenü aktuell halten
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

$('btnQuickSave').onclick = quickSave;

// ---------------- Automatisch speichern beim Beenden ----------------
// sendBeacon geht auch dann noch raus, wenn die Seite schon schliesst.
const AUTO_NAME = 'Automatisch';
function autoSave() {
  if (!started || mode !== 'solo') return;
  if (!game.cells.some(Boolean)) return; // leeres Feld nicht speichern
  const body = JSON.stringify({ name: AUTO_NAME, state: game.snapshot() });
  try {
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/saves', new Blob([body], { type: 'application/json' }));
    } else {
      fetch('/api/saves', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true });
    }
  } catch { /* beim Schliessen nicht mehr moeglich */ }
}
window.addEventListener('pagehide', autoSave);
window.addEventListener('beforeunload', autoSave);

// ---------------- Version und Update-Stand ----------------
function updateText(u) {
  if (!u) return '';
  if (u.state === 'available') return `Update ${u.version} gefunden`;
  if (u.state === 'downloading') return `Update ${u.version} wird geladen … ${u.percent}%`;
  if (u.state === 'ready') return `Update ${u.version} bereit – beim Beenden wird es installiert`;
  if (u.state === 'error') return 'Update-Prüfung ging nicht';
  return '';
}

async function showAppInfo() {
  try {
    const res = await fetch('/api/app');
    if (!res.ok) return;
    const data = await res.json();
    if (data.version) { appVersion = data.version; $('appVersion').textContent = 'Version ' + data.version; }
    $('appUpdate').textContent = updateText(data.update);
  } catch { /* naechster Versuch */ }
}
setInterval(showAppInfo, 2000);
showAppInfo();

window.addEventListener('beforeunload', () => { if (mode === 'mp') leaveRoom(); });

requestAnimationFrame(loop);
