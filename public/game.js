import { Game, TILES, TOOLS, UPGRADES, W, H, idx } from './sim.js';
import { RELAY_URL } from './relay-config.js';

const TILE = 34;
const CONDUITS = ['power', 'cool', 'net'];
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const KIND_COL = { power: '#f2b93b', cool: '#4fc8f5', net: '#8ce05a' };
const ACCENT = { gen: '#f2b93b', chiller: '#4fc8f5', gateway: '#8ce05a', merge: '#8ce05a', split: '#8ce05a', server: '#b48cf2' };
const GLYPH = { gen: '⚡', chiller: '❄', gateway: '🌐' };

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const dpr = Math.min(2, window.devicePixelRatio || 1);
canvas.width = W * TILE * dpr;
canvas.height = H * TILE * dpr;
ctx.scale(dpr, dpr);

const $ = (id) => document.getElementById(id);

let game = new Game();
let mode = 'solo'; // 'solo' | 'mp'
let tool = 'server';
let hover = { x: -1, y: -1 };
let painting = false;
let paintErase = false;
let lastPainted = -1;
let room = null;
let playerId = null;
let roomPlayers = [];
let pollTimer = null;
let apiBase = ''; // '' = der Server, der diese Seite ausliefert (eigener PC)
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
  $('roomBox').hidden = true;
  $('menu').hidden = false;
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
  const r = canvas.getBoundingClientRect();
  return {
    x: Math.floor(((e.clientX - r.left) / r.width) * W),
    y: Math.floor(((e.clientY - r.top) / r.height) * H),
  };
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

canvas.addEventListener('mousemove', (e) => {
  hover = cellFromEvent(e);
  if (painting && (CONDUITS.includes(tool) || tool === 'erase')) buildAt(hover, paintErase);
});
canvas.addEventListener('mouseleave', () => { hover = { x: -1, y: -1 }; });
canvas.addEventListener('mousedown', (e) => {
  e.preventDefault();
  painting = true;
  paintErase = e.button === 2;
  lastPainted = -1;
  buildAt(cellFromEvent(e), paintErase);
});
window.addEventListener('mouseup', () => { painting = false; lastPainted = -1; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= TOOLS.length) selectTool(TOOLS[n - 1]);
  else if (e.key === 'x' || e.key === 'X') selectTool('erase');
  else if (e.key === 'Escape') selectTool(null);
});

// ---------------- Zeichnen ----------------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawConduit(x, y, type) {
  const kind = TILES[type].ports[0];
  const cx = x * TILE + TILE / 2;
  const cy = y * TILE + TILE / 2;
  const links = DIRS.filter(([dx, dy]) => {
    const n = game.get(x + dx, y + dy);
    return n && TILES[n].ports.includes(kind);
  });
  ctx.lineCap = 'round';
  const paths = () => {
    ctx.beginPath();
    for (const [dx, dy] of links) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dx * (TILE / 2 - 1), cy + dy * (TILE / 2 - 1));
    }
  };
  paths();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 9;
  ctx.stroke();
  paths();
  ctx.strokeStyle = KIND_COL[kind];
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = KIND_COL[kind];
  ctx.beginPath();
  ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
  ctx.fill();
}

function drawServer(px, py, e) {
  const bar = e > 0.99 ? '#8ce05a' : e > 0.01 ? '#f2b93b' : '#ff6b6b';
  ctx.fillStyle = bar;
  ctx.globalAlpha = e > 0.99 ? 1 : 0.35 + 0.55 * e;
  for (let k = 0; k < 3; k++) {
    roundRect(px + 7, py + 8 + k * 7, TILE - 14, 4, 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(px + 6, py + TILE - 9, TILE - 12, 4);
  ctx.fillStyle = bar;
  ctx.fillRect(px + 6, py + TILE - 9, (TILE - 12) * Math.max(0.04, e), 4);
}

function drawMachine(x, y, type) {
  const px = x * TILE, py = y * TILE;
  const accent = ACCENT[type];
  const cx = px + TILE / 2, cy = py + TILE / 2;
  roundRect(px + 2.5, py + 2.5, TILE - 5, TILE - 5, 6);
  ctx.fillStyle = '#14202c';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  if (type === 'server') return drawServer(px, py, game.eff[idx(x, y)] || 0);

  if (type === 'merge' || type === 'split') {
    const arms = type === 'merge'
      ? [[-8, -8], [8, -8], [0, 9]]
      : [[0, -9], [-8, 8], [8, 8]];
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [dx, dy] of arms) { ctx.moveTo(cx, cy); ctx.lineTo(cx + dx, cy + dy); }
    ctx.stroke();
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '17px "Segoe UI Emoji", "Segoe UI", system-ui';
  ctx.fillStyle = accent;
  ctx.fillText(GLYPH[type], cx, cy + 1);
}

function drawHover() {
  if (!inGrid(hover) || !tool) return;
  const { x, y } = hover;
  const ok = !game.cells[idx(x, y)] && game.credits >= TILES[tool].cost;
  const col = ok ? 'rgba(56,224,176,' : 'rgba(255,107,107,';

  if (CONDUITS.includes(tool)) {
    const cx = x * TILE + TILE / 2, cy = y * TILE + TILE / 2;
    ctx.strokeStyle = col + '0.85)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const [dx, dy] of DIRS) {
      const n = game.get(x + dx, y + dy);
      if (!n || !TILES[n].ports.includes(tool)) continue;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + dx * (TILE / 2 - 1), cy + dy * (TILE / 2 - 1));
      ctx.stroke();
    }
  }
  roundRect(x * TILE + 2, y * TILE + 2, TILE - 4, TILE - 4, 5);
  ctx.fillStyle = col + '0.16)';
  ctx.fill();
  ctx.strokeStyle = col + '0.9)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function draw() {
  const w = W * TILE, h = H * TILE;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.04)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W; x++) { ctx.moveTo(x * TILE + 0.5, 0); ctx.lineTo(x * TILE + 0.5, h); }
  for (let y = 0; y <= H; y++) { ctx.moveTo(0, y * TILE + 0.5); ctx.lineTo(w, y * TILE + 0.5); }
  ctx.stroke();

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const t = game.cells[idx(x, y)];
      if (!t) continue;
      if (CONDUITS.includes(t)) drawConduit(x, y, t);
      else drawMachine(x, y, t);
    }
  }
  drawHover();
}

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
function fit() {
  const main = document.querySelector('main');
  const s = Math.min(
    Math.max(200, main.clientWidth - 26) / (W * TILE),
    Math.max(160, main.clientHeight - 96) / (H * TILE),
    1.15,
  );
  canvas.style.width = Math.round(W * TILE * s) + 'px';
  canvas.style.height = Math.round(H * TILE * s) + 'px';
}
window.addEventListener('resize', fit);

let last = performance.now();
let lastUi = 0;
function loop(now) {
  const dt = Math.min(0.12, (now - last) / 1000);
  last = now;
  if (mode === 'solo') game.tick(dt);
  if (game.dirty) game.recompute();
  draw();
  if (now - lastUi > 100) { updateHud(); lastUi = now; }
  requestAnimationFrame(loop);
}

// ---------------- Start ----------------
selectTool('server');
fit();

$('btnSolo').onclick = () => {
  game = new Game();
  mode = 'solo';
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

window.addEventListener('beforeunload', () => { if (mode === 'mp') leaveRoom(); });

requestAnimationFrame(loop);
