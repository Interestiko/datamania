import assert from 'node:assert/strict';
import { Game, TILES, idx, W, H } from '../public/sim.js';

function empty() {
  const g = new Game();
  g.cells.fill(null);
  g.credits = 100000;
  g.dirty = true;
  return g;
}
const near = (a, b, tol = 0.001) => Math.abs(a - b) <= tol;

// 1. Nur Strom reicht nicht: Server braucht alle drei Netze.
{
  const g = empty();
  g.put(0, 0, 'gen');
  g.put(1, 0, 'server');
  g.recompute();
  assert.ok(near(g.deliv.power[idx(1, 0)], 10), 'Server bekommt 10 Strom');
  assert.ok(near(g.deliv.cool[idx(1, 0)], 0), 'keine Kuehlung vorhanden');
  assert.equal(g.eff[idx(1, 0)], 0, 'Server laeuft ohne Kuehlung nicht');
}

// 2. Vollstaendige Versorgung: Generator + Kuehlturm + Uplink.
{
  const g = empty();
  g.put(0, 0, 'gen');
  g.put(1, 0, 'server');
  g.put(2, 0, 'chiller');
  g.put(1, 1, 'gateway');
  g.recompute();
  assert.ok(near(g.eff[idx(1, 0)], 1), 'Server laeuft mit 100%');
  const before = g.credits;
  g.tick(1);
  assert.ok(g.credits > before, 'Server bringt Credits');
  assert.ok(g.jobProgress > 0, 'Server fuellt das Training');
}

// 3. Ein einzelnes Stromkabel ist der Flaschenhals (20 Durchsatz).
{
  const g = empty();
  g.put(0, 0, 'gen');
  g.put(1, 0, 'power');
  g.put(2, 0, 'server');
  g.put(3, 0, 'server');
  g.put(4, 0, 'server');
  g.recompute();
  const sum = [2, 3, 4].reduce((a, x) => a + g.deliv.power[idx(x, 0)], 0);
  assert.ok(near(sum, 20, 0.01), 'nur 20 Strom kommen durch ein Kabel, war: ' + sum);
}

// 4. Merger buendelt drei Server an einem Punkt (mehr als ein Kabel).
{
  const g = empty();
  g.put(4, 4, 'gen');
  g.put(5, 4, 'gateway');
  g.put(5, 5, 'merge');
  g.put(4, 5, 'server');
  g.put(6, 5, 'server');
  g.put(5, 6, 'server');
  g.recompute();
  const sum = [idx(4, 5), idx(6, 5), idx(5, 6)].reduce((a, i) => a + g.deliv.net[i], 0);
  assert.ok(near(sum, 30, 0.01), 'Merger verteilt 30 Bandbreite, war: ' + sum);
}

// 5. Ohne Strom kein Uplink und keine Kuehlung.
{
  const g = empty();
  g.put(1, 1, 'gateway');
  g.put(2, 1, 'server');
  g.recompute();
  assert.ok(near(g.stats.net.prod, 0, 0.01), 'Uplink ohne Strom liefert keine Bandbreite');
}

// 6. Bauen kostet Credits, Abreissen gibt die Haelfte zurueck.
{
  const g = empty();
  g.credits = 100;
  assert.equal(g.build(0, 0, 'server'), true);
  assert.equal(g.credits, 20);
  assert.equal(g.build(1, 0, 'gen'), false, 'zu wenig Credits');
  g.remove(0, 0);
  assert.equal(g.credits, 20 + Math.floor(TILES.server.cost / 2));
}

// 7. Training schliesst ab und gibt Forschungspunkte.
{
  const g = empty();
  g.put(0, 0, 'gen');
  g.put(1, 0, 'server');
  g.put(2, 0, 'chiller');
  g.put(1, 1, 'gateway');
  g.recompute();
  const rpBefore = g.rp;
  g.jobProgress = g.jobNeed() - 1;
  g.tick(1);
  assert.ok(g.jobIndex >= 1, 'Training 1 ist fertig');
  assert.ok(g.rp > rpBefore, 'Forschungspunkte gewonnen');
}

// 8. Upgrades veraendern Werte und Snapshot bleibt gueltig.
{
  const g = empty();
  g.credits = 5000;
  g.rp = 100;
  assert.equal(g.capOf('net', 'net'), 20);
  assert.equal(g.buyUpgrade('fiber'), true);
  assert.equal(g.capOf('net', 'net'), 40);
  const copy = new Game();
  copy.applySnapshot(g.snapshot());
  assert.equal(copy.cells.length, W * H);
  assert.equal(copy.upgrades.fiber, true);
  assert.equal(copy.capOf('net', 'net'), 40);
}

// 9. Grid-Grenzen werden beachtet.
{
  const g = empty();
  assert.equal(g.build(-1, 0, 'gen'), false);
  assert.equal(g.build(W, H, 'gen'), false);
  assert.equal(g.build(W - 1, H - 1, 'gen'), true);
}

console.log('alle Simulationstests bestanden');
