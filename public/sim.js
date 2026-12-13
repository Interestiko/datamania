// DataMania - Simulationskern. Läuft im Browser (Singleplayer) und in Node (Multiplayer).

export const W = 26;
export const H = 15;

export const idx = (x, y) => y * W + x;

// ports: an welchen Netzen das Teil hängt. cap: Durchsatz. produce/demand: pro Sekunde.
export const TILES = {
  power:   { name: 'Stromkabel', ports: ['power'], cap: { power: 20 }, cost: 4, desc: 'Leitet Strom. 20 Durchsatz pro Kabel.' },
  cool:    { name: 'Kühlrohr', ports: ['cool'], cap: { cool: 20 }, cost: 4, desc: 'Leitet Kühlung. 20 Durchsatz pro Rohr.' },
  net:     { name: 'LAN-Kabel', ports: ['net'], cap: { net: 20 }, cost: 4, desc: 'Leitet Daten. 20 Durchsatz pro Kabel.' },
  gen:     { name: 'Generator', ports: ['power'], cap: { power: 40 }, cost: 100, produce: { power: 40 }, desc: 'Erzeugt 40 Strom. Braucht nichts.' },
  chiller: { name: 'Kühlturm', ports: ['cool', 'power'], cap: { cool: 40, power: 40 }, cost: 140, produce: { cool: 40 }, demand: { power: 20 }, desc: 'Erzeugt 40 Kühlung, braucht 20 Strom.' },
  gateway: { name: 'Uplink', ports: ['net', 'power'], cap: { net: 40, power: 40 }, cost: 160, produce: { net: 60 }, demand: { power: 10 }, desc: 'Gibt 60 Bandbreite ins Netz, braucht 10 Strom.' },
  merge:   { name: 'Merger', ports: ['net'], cap: { net: 80 }, cost: 50, desc: 'Fasst bis zu vier LAN-Kabel zusammen (80 Durchsatz).' },
  split:   { name: 'Splitter', ports: ['net'], cap: { net: 80 }, cost: 50, desc: 'Verteilt ein Kabel auf bis zu drei (80 Durchsatz).' },
  server:  { name: 'Server', ports: ['power', 'cool', 'net'], cap: { power: 40, cool: 40, net: 40 }, cost: 80, demand: { power: 10, cool: 10, net: 10 }, desc: 'Braucht 10 Strom, 10 Kühlung, 10 Bandbreite.' },
};

export const TOOLS = ['power', 'cool', 'net', 'gen', 'chiller', 'gateway', 'merge', 'split', 'server'];

export const UPGRADES = [
  { id: 'fiber', name: 'Glasfaser', desc: 'LAN-Kabel: 20 → 40 Durchsatz', cost: 260, rp: 4 },
  { id: 'cool2', name: 'Turbo-Kühlung', desc: 'Kühlturm: 40 → 70 Kühlung', cost: 320, rp: 6 },
  { id: 'gpu', name: 'GPU-Racks', desc: 'Server: +80% Ertrag und Training', cost: 420, rp: 9 },
  { id: 'fusion', name: 'Fusionsreaktor', desc: 'Generator: 40 → 90 Strom', cost: 600, rp: 14 },
];

// --- Max-Flow (Dinic) ---
class Flow {
  constructor(n) {
    this.n = n;
    this.head = Array.from({ length: n }, () => []);
    this.to = [];
    this.cap = [];
    this.init = [];
  }
  addEdge(u, v, c) {
    this.head[u].push(this.to.length); this.to.push(v); this.cap.push(c); this.init.push(c);
    this.head[v].push(this.to.length); this.to.push(u); this.cap.push(0); this.init.push(0);
    return this.init.length - 2;
  }
  flowOf(e) { return this.init[e] - this.cap[e]; }
  run(s, t) {
    this.level = new Int32Array(this.n);
    this.it = new Int32Array(this.n);
    while (this.bfs(s, t)) {
      this.it.fill(0);
      while (this.dfs(s, t, Infinity) > 1e-9);
    }
  }
  bfs(s, t) {
    this.level.fill(-1);
    this.level[s] = 0;
    const q = [s];
    for (let qi = 0; qi < q.length; qi++) {
      for (const e of this.head[q[qi]]) {
        const v = this.to[e];
        if (this.cap[e] > 1e-9 && this.level[v] < 0) { this.level[v] = this.level[q[qi]] + 1; q.push(v); }
      }
    }
    return this.level[t] >= 0;
  }
  dfs(u, t, f) {
    if (u === t) return f;
    const head = this.head[u];
    for (; this.it[u] < head.length; this.it[u]++) {
      const e = head[this.it[u]];
      const v = this.to[e];
      if (this.cap[e] > 1e-9 && this.level[v] === this.level[u] + 1) {
        const d = this.dfs(v, t, Math.min(f, this.cap[e]));
        if (d > 1e-9) { this.cap[e] -= d; this.cap[e ^ 1] += d; return d; }
      }
    }
    return 0;
  }
}

const emptyStats = () => ({ power: { prod: 0, deliv: 0 }, cool: { prod: 0, deliv: 0 }, net: { prod: 0, deliv: 0 } });

export class Game {
  constructor() {
    this.cells = new Array(W * H).fill(null);
    this.credits = 700;
    this.rp = 0;
    this.jobIndex = 0;
    this.jobProgress = 0;
    this.upgrades = {};
    this.income = 0;
    this.computeRate = 0;
    this.eff = new Float64Array(W * H);
    this.deliv = null;
    this.stats = emptyStats();
    this.dirty = true;
    this.put(1, 1, 'gen');
    this.recompute();
  }

  // ---- Werte mit Upgrades ----
  capOf(type, kind) {
    const d = TILES[type];
    if (!d || !d.cap[kind]) return 0;
    if (type === 'net' && this.upgrades.fiber) return 40;
    return d.cap[kind];
  }

  outputOf(type, kind) {
    const d = TILES[type];
    const base = d && d.produce ? (d.produce[kind] || 0) : 0;
    if (!base) return 0;
    if (type === 'gen' && this.upgrades.fusion) return 90;
    if (type === 'chiller' && this.upgrades.cool2) return 70;
    return base;
  }

  serverRevenue() { return this.upgrades.gpu ? 3.96 : 2.2; }
  serverCompute() { return this.upgrades.gpu ? 21.6 : 12; }
  jobNeed() { return Math.round(600 * Math.pow(1.75, this.jobIndex)); }

  // ---- Grid ----
  get(x, y) {
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    return this.cells[idx(x, y)];
  }

  put(x, y, type) {
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    this.cells[idx(x, y)] = type;
    this.dirty = true;
    return true;
  }

  build(x, y, type) {
    const def = TILES[type];
    if (!def || x < 0 || y < 0 || x >= W || y >= H) return false;
    const i = idx(x, y);
    if (this.cells[i] || this.credits < def.cost) return false;
    this.cells[i] = type;
    this.credits -= def.cost;
    this.dirty = true;
    return true;
  }

  remove(x, y) {
    const t = this.get(x, y);
    if (!t) return false;
    this.credits += Math.floor(TILES[t].cost / 2);
    this.cells[idx(x, y)] = null;
    this.dirty = true;
    return true;
  }

  buyUpgrade(id) {
    const u = UPGRADES.find((x) => x.id === id);
    if (!u || this.upgrades[id] || this.credits < u.cost || this.rp < u.rp) return false;
    this.credits -= u.cost;
    this.rp -= u.rp;
    this.upgrades[id] = true;
    this.dirty = true;
    return true;
  }

  // ---- Ein Netz lösen: wie viel kommt bei jedem Verbraucher an? ----
  solve(kind, scale) {
    const id = new Int32Array(W * H).fill(-1);
    const list = [];
    for (let i = 0; i < W * H; i++) {
      if (this.cells[i] && TILES[this.cells[i]].ports.includes(kind)) { id[i] = list.length; list.push(i); }
    }
    const n = list.length;
    const S = n, T = n + 1;
    const g = new Flow(n + 2);
    const deliv = new Float64Array(W * H);
    const sinkEdge = new Int32Array(n).fill(-1);
    let prod = 0;

    // Kabel sind in beide Richtungen nutzbar -> zwei gerichtete Kanten
    const link = (a, b) => {
      const c = Math.min(this.capOf(this.cells[a], kind), this.capOf(this.cells[b], kind));
      g.addEdge(id[a], id[b], c);
      g.addEdge(id[b], id[a], c);
    };
    for (let k = 0; k < n; k++) {
      const i = list[k];
      const x = i % W, y = (i / W) | 0;
      if (x + 1 < W && id[i + 1] >= 0) link(i, i + 1);
      if (y + 1 < H && id[i + W] >= 0) link(i, i + W);
    }
    for (let k = 0; k < n; k++) {
      const i = list[k], t = this.cells[i];
      const out = this.outputOf(t, kind) * (scale ? scale(i) : 1);
      if (out > 0) { g.addEdge(S, k, out); prod += out; }
      const dem = (TILES[t].demand && TILES[t].demand[kind]) || 0;
      if (dem > 0) sinkEdge[k] = g.addEdge(k, T, dem);
    }
    g.run(S, T);

    let delivSum = 0;
    for (let k = 0; k < n; k++) {
      if (sinkEdge[k] < 0) continue;
      const f = g.flowOf(sinkEdge[k]);
      deliv[list[k]] = f;
      delivSum += f;
    }
    return { deliv, prod, delivSum };
  }

  recompute() {
    this.dirty = false;
    const power = this.solve('power');
    // Ein Kühlturm oder Uplink liefert nur so viel, wie er Strom bekommt.
    const frac = (i) => {
      const dem = (TILES[this.cells[i]].demand || {}).power || 0;
      return dem > 0 ? Math.min(1, power.deliv[i] / dem) : 1;
    };
    const cool = this.solve('cool', (i) => (this.cells[i] === 'chiller' ? frac(i) : 1));
    const net = this.solve('net', (i) => (this.cells[i] === 'gateway' ? frac(i) : 1));

    this.eff.fill(0);
    const d = TILES.server.demand;
    for (let i = 0; i < W * H; i++) {
      if (this.cells[i] !== 'server') continue;
      this.eff[i] = Math.max(0, Math.min(1, power.deliv[i] / d.power, cool.deliv[i] / d.cool, net.deliv[i] / d.net));
    }
    this.deliv = { power: power.deliv, cool: cool.deliv, net: net.deliv };
    this.stats = {
      power: { prod: power.prod, deliv: power.delivSum },
      cool: { prod: cool.prod, deliv: cool.delivSum },
      net: { prod: net.prod, deliv: net.delivSum },
    };
  }

  // ---- Tick ----
  tick(dt) {
    if (this.dirty) this.recompute();
    let revenue = 0, compute = 0;
    for (let i = 0; i < W * H; i++) {
      if (this.cells[i] !== 'server' || this.eff[i] <= 0) continue;
      revenue += this.eff[i] * this.serverRevenue();
      compute += this.eff[i] * this.serverCompute();
    }
    this.income = revenue;
    this.computeRate = compute;
    this.credits += revenue * dt;
    this.jobProgress += compute * dt;

    let guard = 0;
    while (this.jobProgress >= this.jobNeed() && guard++ < 50) {
      this.jobProgress -= this.jobNeed();
      this.jobIndex++;
      this.rp += 3 + this.jobIndex;
      this.credits += 250 + 120 * this.jobIndex;
    }
  }

  // ---- Zustand für Multiplayer ----
  snapshot() {
    return {
      cells: this.cells.map((c) => c || ''),
      credits: Math.round(this.credits),
      rp: this.rp,
      jobIndex: this.jobIndex,
      jobProgress: this.jobProgress,
      upgrades: { ...this.upgrades },
      income: this.income,
      computeRate: this.computeRate,
    };
  }

  applySnapshot(s) {
    if (!s || !Array.isArray(s.cells) || s.cells.length !== W * H) return;
    this.cells = s.cells.map((c) => (TILES[c] ? c : null));
    this.credits = s.credits;
    this.rp = s.rp;
    this.jobIndex = s.jobIndex;
    this.jobProgress = s.jobProgress;
    this.upgrades = { ...s.upgrades };
    this.income = s.income;
    this.computeRate = s.computeRate;
    this.dirty = true;
  }

  applyAction(a) {
    if (!a) return false;
    if (a.type === 'build') return this.build(a.x | 0, a.y | 0, a.tile);
    if (a.type === 'remove') return this.remove(a.x | 0, a.y | 0);
    if (a.type === 'tech') return this.buyUpgrade(a.id);
    return false;
  }
}
