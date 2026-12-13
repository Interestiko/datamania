// DataMania - 3D-Zeichner. Reines WebGL, keine fremde Bibliothek.
// Zeichnet das Feld als Kacheln mit Hoehe, Kamera frei drehbar.
import { TILES, W, H } from './sim.js';

const KIND_COL = { power: '#f2b93b', cool: '#4fc8f5', net: '#8ce05a' };
const COLOR = {
  gen: '#f2b93b',
  chiller: '#4fc8f5',
  gateway: '#8ce05a',
  merge: '#63c78f',
  split: '#63c78f',
  server: '#9b7de0',
};
const HEIGHT = {
  gen: 0.95,
  chiller: 1.15,
  gateway: 1.0,
  merge: 0.45,
  split: 0.45,
  server: 0.85,
      power: 0.2,
    cool: 0.2,
    net: 0.2,
};

// ---------- kleine Matrix-Hilfen (Spalten-Reihenfolge wie in WebGL) ----------
function perspective(out, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  out[0] = f / aspect; out[1] = 0; out[2] = 0; out[3] = 0;
  out[4] = 0; out[5] = f; out[6] = 0; out[7] = 0;
  out[8] = 0; out[9] = 0; out[10] = (far + near) / (near - far); out[11] = -1;
  out[12] = 0; out[13] = 0; out[14] = (2 * far * near) / (near - far); out[15] = 0;
  return out;
}

function lookAt(out, eye, center, up) {
  let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  out[0] = xx; out[1] = yx; out[2] = zx; out[3] = 0;
  out[4] = xy; out[5] = yy; out[6] = zy; out[7] = 0;
  out[8] = xz; out[9] = yz; out[10] = zz; out[11] = 0;
  out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  out[15] = 1;
  return out;
}

function multiply(out, a, b) {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] =
        a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

function invert(out, a) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
  out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
  out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
  out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
  out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
  out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
  out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
  out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
  out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}

// ---------- Farben ----------
const cache = new Map();
function rgb(hex) {
  let v = cache.get(hex);
  if (v) return v;
  const n = parseInt(hex.slice(1), 16);
  v = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  cache.set(hex, v);
  return v;
}

// Ein Quader in die Liste schieben: Position, Normale, Farbe je Eckpunkt.
function pushBox(arr, x0, y0, z0, x1, y1, z1, side, top) {
  const face = (ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, col) => {
    const v = [ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz];
    for (let i = 0; i < 6; i++) {
      arr.push(v[i * 3], v[i * 3 + 1], v[i * 3 + 2], nx, ny, nz, col[0], col[1], col[2]);
    }
  };
  const dark = [side[0] * 0.78, side[1] * 0.78, side[2] * 0.78];
  face(x0, y1, z0, x0, y1, z1, x1, y1, z1, x1, y1, z0, 0, 1, 0, top);        // oben
  // Eckpunkte je Flaeche gegen den Uhrzeigersinn von aussen gesehen,
  // sonst schneidet das Aussortieren der Rueckseiten die Wand weg.
  face(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, dark);       // unten
  face(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 1, 0, 0, side);        // rechts
  face(x0, y0, z1, x0, y1, z1, x0, y1, z0, x0, y0, z0, -1, 0, 0, side);       // links
  face(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, side);        // vorne
  face(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, side);       // hinten
}

const VERT = `
attribute vec3 aPos;
attribute vec3 aNrm;
attribute vec3 aCol;
uniform mat4 uProj;
uniform mat4 uView;
varying vec3 vCol;
varying float vLight;
void main() {
  gl_Position = uProj * uView * vec4(aPos, 1.0);
  vec3 lightDir = normalize(vec3(0.5, 0.9, 0.35));
  vLight = 0.42 + 0.58 * max(dot(aNrm, lightDir), 0.0);
  vCol = aCol;
}`;

const FRAG = `
precision mediump float;
varying vec3 vCol;
varying float vLight;
uniform float uAlpha;
void main() {
  gl_FragColor = vec4(vCol * vLight, uAlpha);
}`;

export function createRenderer(canvas, getGame) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
  if (!gl) throw new Error('Dieser Rechner kann kein WebGL. Bitte einen anderen Browser nutzen.');

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);

  const loc = {
    pos: gl.getAttribLocation(prog, 'aPos'),
    nrm: gl.getAttribLocation(prog, 'aNrm'),
    col: gl.getAttribLocation(prog, 'aCol'),
    proj: gl.getUniformLocation(prog, 'uProj'),
    view: gl.getUniformLocation(prog, 'uView'),
    alpha: gl.getUniformLocation(prog, 'uAlpha'),
  };

  const proj = new Float32Array(16);
  const view = new Float32Array(16);
  const vp = new Float32Array(16);
  const inv = new Float32Array(16);

  function makeBuffer(data) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return b;
  }

  // ---------- Kamera ----------
  // zoom 1 = ganzes Feld im Bild. Kleiner = naeher heran.
  // Der Abstand haengt nicht vom Blickwinkel ab, sonst zoomt das Drehen staendig.
  const cam = { yaw: 0.62, pitch: 0.78, zoom: 1, target: [W / 2, 0, H / 2] };
  const FIT_PITCH = 0.78; // Blickwinkel, fuer den der Abstand gerechnet wird
  const eye = [0, 0, 0];
  const FOV = (58 * Math.PI) / 180;
  const CORNERS = [];
  for (const y of [0, 1.2]) {
    for (const x of [0, W]) for (const z of [0, H]) CORNERS.push([x, y, z]);
  }

  // Abstand, bei dem das ganze Feld im Bild liegt.
  // Ein fester Wert: er wird fuer mehrere Drehungen gerechnet und der
  // groesste genommen. Sonst zieht die Kamera beim Drehen dauernd nach.
  let fitCache = 0;

  function fitAtYaw(yaw) {
    const cp = Math.cos(FIT_PITCH);
    const dir = [cp * Math.sin(yaw), Math.sin(FIT_PITCH), cp * Math.cos(yaw)];
    const x = [dir[2], 0, -dir[0]];
    let len = Math.hypot(x[0], x[1], x[2]) || 1;
    x[0] /= len; x[2] /= len;
    const up = [dir[1] * x[2] - dir[2] * x[1], dir[2] * x[0] - dir[0] * x[2], dir[0] * x[1] - dir[1] * x[0]];
    const tv = Math.tan(FOV / 2);
    const th = tv * (canvas.clientWidth && canvas.clientHeight ? canvas.clientWidth / canvas.clientHeight : 1.2);

    let need = 0;
    for (const p of CORNERS) {
      const o = [p[0] - cam.target[0], p[1] - cam.target[1], p[2] - cam.target[2]];
      const ox = o[0] * x[0] + o[1] * x[1] + o[2] * x[2];
      const oy = o[0] * up[0] + o[1] * up[1] + o[2] * up[2];
      const oz = o[0] * dir[0] + o[1] * dir[1] + o[2] * dir[2];
      need = Math.max(need, Math.abs(ox) / th + oz, Math.abs(oy) / tv + oz);
    }
    return need;
  }

  function fitDistance() {
    if (!fitCache) {
      let need = 0;
      for (let k = 0; k < 8; k++) need = Math.max(need, fitAtYaw((k / 8) * Math.PI * 2));
      fitCache = need * 1.04;
    }
    return fitCache;
  }

  // Die Kamera folgt dem Ziel weich nach. Das nimmt das Ruckeln der Maus weg.
  // tx/tz ist die Stelle, auf die die Kamera schaut.
  const now = { yaw: cam.yaw, pitch: cam.pitch, zoom: cam.zoom, tx: cam.target[0], tz: cam.target[2] };
  let lastDraw = 0;

  function updateCamera(time) {
    // Ohne Zeitangabe wird nicht weitergerechnet (z. B. beim Klick-Pruefen).
    if (Number.isFinite(time)) {
      const dt = lastDraw ? Math.min(0.1, (time - lastDraw) / 1000) : 0.016;
      lastDraw = time;
      const k = 1 - Math.pow(0.0001, dt); // nach etwa 0,15 s fast am Ziel
      now.yaw += (cam.yaw - now.yaw) * k;
      now.pitch += (cam.pitch - now.pitch) * k;
      now.tx += (cam.target[0] - now.tx) * k;
      now.tz += (cam.target[2] - now.tz) * k;
    }

    const dist = fitDistance() * now.zoom;
    const cp = Math.cos(now.pitch);
    eye[0] = now.tx + dist * cp * Math.sin(now.yaw);
    eye[1] = cam.target[1] + dist * Math.sin(now.pitch);
    eye[2] = now.tz + dist * cp * Math.cos(now.yaw);
    lookAt(view, eye, [now.tx, cam.target[1], now.tz], [0, 1, 0]);
  }

  // ---------- Boden und Gitter ----------
  const groundData = [];
  pushBox(groundData, -1.5, -0.06, -1.5, W - 1 + 1.5, 0, H - 1 + 1.5, rgb('#0f1926'), rgb('#152231'));
  const groundBuf = makeBuffer(groundData);

  const gridData = [];
  const gc = rgb('#2b4360');
  for (let x = 0; x <= W; x++) {
    gridData.push(x, 0.012, 0, 0, 1, 0, gc[0], gc[1], gc[2]);
    gridData.push(x, 0.012, H, 0, 1, 0, gc[0], gc[1], gc[2]);
  }
  for (let z = 0; z <= H; z++) {
    gridData.push(0, 0.012, z, 0, 1, 0, gc[0], gc[1], gc[2]);
    gridData.push(W, 0.012, z, 0, 1, 0, gc[0], gc[1], gc[2]);
  }
  const gridBuf = makeBuffer(gridData);
  const gridCount = gridData.length / 9;

  // ---------- Felddaten ----------
  let worldBuf = null;
  let worldCount = 0;
  let worldSig = '';
  let hoverBuf = makeBuffer([]);
  let hoverCount = 0;

  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const RED = rgb('#ff6b6b');
  const YELLOW = rgb('#f2b93b');
  const GREEN = rgb('#8ce05a');

  function effColor(e) {
    if (e > 0.8) return mix(YELLOW, GREEN, Math.min(1, (e - 0.8) / 0.2));
    return mix(RED, YELLOW, Math.max(0, e / 0.8));
  }

  // Kabel und Rohre: ein Knoten in der Mitte, Arme nur dorthin,
  // wo ein Anschluss ist. So enden freie Kabel sauber in der Kachel.
  const PIPE_HALF = 0.17;
  const PIPE_H = 0.14;
  function pushConduit(data, game, x, y, kind, col) {
    const joins = (nx, ny) => {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) return false;
      const n = game.cells[ny * W + nx];
      return !!(n && TILES[n].ports.includes(kind));
    };
    const a = 0.5 - PIPE_HALF;
    const b = 0.5 + PIPE_HALF;
    pushBox(data, x + a, 0, y + a, x + b, PIPE_H, y + b, col, col);
    if (joins(x + 1, y)) pushBox(data, x + b, 0, y + a, x + 1, PIPE_H, y + b, col, col);
    if (joins(x - 1, y)) pushBox(data, x, 0, y + a, x + a, PIPE_H, y + b, col, col);
    if (joins(x, y + 1)) pushBox(data, x + a, 0, y + b, x + b, PIPE_H, y + 1, col, col);
    if (joins(x, y - 1)) pushBox(data, x + a, 0, y, x + b, PIPE_H, y + b, col, col);
  }

  function rebuildWorld(game) {
    const data = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const t = game.cells[y * W + x];
        if (!t) continue;
        if (t === 'power' || t === 'cool' || t === 'net') {
          pushConduit(data, game, x, y, t, rgb(KIND_COL[t]));
          continue;
        }
        const h = HEIGHT[t] || 0.6;
        const top = t === 'server' ? effColor(game.eff[y * W + x] || 0) : rgb(COLOR[t] || KIND_COL[TILES[t].ports[0]]);
        const side = mix(rgb('#243343'), top, 0.72);
        pushBox(data, x + 0.08, 0, y + 0.08, x + 1 - 0.08, h, y + 1 - 0.08, side, top);
      }
    }
    worldCount = data.length / 9;
    if (worldBuf) gl.deleteBuffer(worldBuf);
    worldBuf = makeBuffer(data);
  }

  function signature(game) {
    let s = '';
    for (let i = 0; i < game.cells.length; i++) {
      const t = game.cells[i];
      if (!t) { s += '.'; continue; }
      s += t === 'server' ? String.fromCharCode(65 + Math.round((game.eff[i] || 0) * 9)) : t[0];
    }
    return s;
  }

  // ---------- Zeichnen ----------
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      fitCache = 0; // Seitenverhaeltnis hat sich geaendert
    }
  }

  function bind(data, buffer) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 36, 0);
    gl.vertexAttribPointer(loc.nrm, 3, gl.FLOAT, false, 36, 12);
    gl.vertexAttribPointer(loc.col, 3, gl.FLOAT, false, 36, 24);
  }

  function draw(ctxState) {
    const game = getGame();
    resize();
    updateCamera(performance.now());
    const aspect = canvas.width / canvas.height;
    perspective(proj, FOV, aspect, 0.5, 400);
    multiply(vp, proj, view);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.031, 0.047, 0.071, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.uniformMatrix4fv(loc.proj, false, proj);
    gl.uniformMatrix4fv(loc.view, false, view);
    gl.uniform1f(loc.alpha, 1);

    gl.enableVertexAttribArray(loc.pos);
    gl.enableVertexAttribArray(loc.nrm);
    gl.enableVertexAttribArray(loc.col);

    bind(groundData, groundBuf);
    gl.drawArrays(gl.TRIANGLES, 0, groundData.length / 9);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    bind(gridData, gridBuf);
    gl.drawArrays(gl.LINES, 0, gridCount);
    gl.disable(gl.BLEND);

    const sig = signature(game);
    if (sig !== worldSig) {
      worldSig = sig;
      rebuildWorld(game);
    }
    if (worldBuf && worldCount) {
      bind(null, worldBuf);
      gl.drawArrays(gl.TRIANGLES, 0, worldCount);
    }

    // Feld unter der Maus hervorheben
    hoverCount = 0;
    if (ctxState && ctxState.hover && ctxState.hover.x >= 0) {
      const { x, y } = ctxState.hover;
      const ok = ctxState.ok;
      const col = ok ? rgb('#38e0b0') : rgb('#ff6b6b');
      const data = [];
      pushBox(data, x + 0.03, 0, y + 0.03, x + 0.97, (HEIGHT[game.cells[y * W + x]] || 0) + 0.12, y + 0.97, col, col);
      if (hoverBuf) gl.deleteBuffer(hoverBuf);
      hoverBuf = makeBuffer(data);
      hoverCount = data.length / 9;
    }

    if (hoverCount) {
      gl.depthMask(false);
      gl.uniform1f(loc.alpha, 0.3);
      bind(null, hoverBuf);
      gl.drawArrays(gl.TRIANGLES, 0, hoverCount);
      gl.uniform1f(loc.alpha, 1);
      gl.depthMask(true);
    }
  }

  // ---------- Maus -> Boden ----------
  // Punkt auf dem Feld unter der Maus (ungerundet).
  function groundPoint(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = 1 - ((clientY - r.top) / r.height) * 2;
    updateCamera();
    perspective(proj, FOV, canvas.width / canvas.height, 0.5, 400);
    multiply(vp, proj, view);
    if (!invert(inv, vp)) return null;

    const un = (z) => {
      const x = inv[0] * nx + inv[4] * ny + inv[8] * z + inv[12];
      const y = inv[1] * nx + inv[5] * ny + inv[9] * z + inv[13];
      const zz = inv[2] * nx + inv[6] * ny + inv[10] * z + inv[14];
      const w = inv[3] * nx + inv[7] * ny + inv[11] * z + inv[15];
      return [x / w, y / w, zz / w];
    };
    const a = un(-1);
    const b = un(1);
    const dirY = b[1] - a[1];
    if (Math.abs(dirY) < 1e-6) return null;
    const t = -a[1] / dirY;
    if (t < 0) return null;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[2] + (b[2] - a[2]) * t };
  }

  function pick(clientX, clientY) {
    const p = groundPoint(clientX, clientY);
    return p ? { x: Math.floor(p.x), y: Math.floor(p.z) } : { x: -1, y: -1 };
  }

  function orbit(dx, dy) {
    cam.yaw -= dx * 0.006;
    // Nicht ganz flach, sonst wird das Feld zur Linie.
    cam.pitch = Math.min(1.35, Math.max(0.55, cam.pitch + dy * 0.005));
  }


  // Zoomt auf die Stelle unter der Maus. Ohne Mausposition auf die Mitte.
  function zoom(factor, clientX, clientY) {
    const before = Number.isFinite(clientX) ? groundPoint(clientX, clientY) : null;
    const z = Math.min(2.4, Math.max(0.42, cam.zoom * factor));
    cam.zoom = z;
    now.zoom = z;
    if (before) {
      const after = groundPoint(clientX, clientY);
      if (after) {
        cam.target[0] += before.x - after.x;
        cam.target[2] += before.z - after.z;
      }
    }
    // Weit herausgezoomt wieder auf die Mitte, sonst bleibt das Feld am Rand.
    const center = now.zoom > 1.2 ? Math.max(0, (1.8 - now.zoom) / 0.6) : 1;
    cam.target[0] = W / 2 + (cam.target[0] - W / 2) * center;
    cam.target[2] = H / 2 + (cam.target[2] - H / 2) * center;
    cam.target[0] = Math.min(W + 2, Math.max(-2, cam.target[0]));
    cam.target[2] = Math.min(H + 2, Math.max(-2, cam.target[2]));
    now.tx = cam.target[0];
    now.tz = cam.target[2];
  }

  return { draw, pick, orbit, zoom };
}
