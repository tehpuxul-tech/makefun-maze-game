// Verdant Gate — a hedge-maze race against the clock.
// Explore a procedurally grown hedge maze by lantern light. The golden
// gate's beacon is always visible above the hedges, but the gate stays
// locked until you carry every Sun Key. Gems raise your score, bramble
// patches cost you three seconds, and the parchment map at right fills
// in cell by cell as you walk. Every run is timed and every step counted.
//
// Controls: WASD / arrow keys to walk, mouse hover to preview a route,
// click any reachable cell (in the maze or on the map) to walk there,
// R restarts the level, M mutes, Enter starts / advances.

import { makeRng, DIRS, generateMaze, bfs, pathTo, scatter } from './maze.js';
import { sfx, setMuted, isMuted } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const BASE_SEED = Number(params.get('seed') || 20261212) >>> 0;

let W = 1280, H = 480;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const PANEL_W = 296;
const hash2 = (x, y) => {
  let h = (x * 374761393 + y * 668265263) >>> 0;
  h = (h ^ (h >> 13)) * 1274126177 >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
};
const fmtTime = s => {
  const m = Math.floor(s / 60), sec = Math.floor(s % 60), cs = Math.floor((s % 1) * 100);
  return `${m}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};

const game = {
  state: 'title', // title | playing | complete
  level: 1,
  score: 0,
  totalTime: 0,
  totalSteps: 0,
  message: '',
  messageUntil: 0,
  lastResult: null,
  best: JSON.parse(localStorage.getItem('verdant-gate-best') || '{}'),
};

let L = null; // current level data

function levelSpec(n) {
  return {
    cols: Math.min(21 + (n - 1) * 2, 31),
    rows: Math.min(10 + (n - 1), 15),
    keys: n >= 3 ? 2 : 1,
    gems: 5 + n,
    brambles: 1 + n,
  };
}

function startLevel(n, keepScore = true) {
  const spec = levelSpec(n);
  const rng = makeRng(BASE_SEED + n * 7919);
  const walls = generateMaze(spec.cols, spec.rows, rng);
  const start = [0, spec.rows - 1];
  const { dist, parent } = bfs(walls, spec.cols, spec.rows, start[0], start[1]);
  // Exit: the farthest cell from the start — the gate worth finding.
  let exit = start, bestD = -1;
  for (let x = 0; x < spec.cols; x++) for (let y = 0; y < spec.rows; y++) {
    if (dist[x][y] > bestD) { bestD = dist[x][y]; exit = [x, y]; }
  }
  const taken = new Set([start.join(','), exit.join(',')]);
  const keys = scatter(rng, dist, spec.cols, spec.rows, spec.keys, Math.floor(bestD * 0.45), taken);
  const gems = scatter(rng, dist, spec.cols, spec.rows, spec.gems, 4, taken);
  const brambles = scatter(rng, dist, spec.cols, spec.rows, spec.brambles, 6, taken);
  L = {
    n, ...spec, walls, start, exit, keys, gems, brambles,
    solution: pathTo(parent, start[0], start[1], exit[0], exit[1]) || [],
    par: Math.max(20, Math.round(bestD * 0.5)),
    player: { x: start[0], y: start[1], px: start[0], py: start[1], face: 1 },
    queue: [], hover: null, hoverPath: null,
    explored: new Set(), keysHeld: 0, gemsGot: 0,
    steps: 0, elapsed: 0, penalty: 0, running: false, finished: false,
    flash: 0,
  };
  if (!keepScore) { game.score = 0; game.totalTime = 0; game.totalSteps = 0; }
  game.level = n;
  reveal(start[0], start[1]);
  say(`Level ${n}: find ${spec.keys} Sun Key${spec.keys > 1 ? 's' : ''}, then reach the golden gate.`);
}

function reveal(cx, cy) {
  const R = 3.1;
  for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(L.cols - 1, Math.ceil(cx + R)); x++) {
    for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(L.rows - 1, Math.ceil(cy + R)); y++) {
      if (Math.hypot(x - cx, y - cy) <= R) L.explored.add(x + ',' + y);
    }
  }
}

function say(text) {
  game.message = text;
  game.messageUntil = performance.now() + 4200;
  statusEl.textContent = text;
}

function cellAt(list, x, y) { return list.findIndex(c => c[0] === x && c[1] === y); }

function enterCell(x, y) {
  L.steps++;
  reveal(x, y);
  const gi = cellAt(L.gems, x, y);
  if (gi >= 0) { L.gems.splice(gi, 1); L.gemsGot++; game.score += 100; sfx.gem(); say(`Gem collected! +100  (${L.gemsGot} found)`); }
  const ki = cellAt(L.keys, x, y);
  if (ki >= 0) {
    L.keys.splice(ki, 1); L.keysHeld++; game.score += 250; sfx.key();
    say(L.keysHeld >= L.keysTotal ? 'All Sun Keys held — the golden gate is open!' : `Sun Key ${L.keysHeld} of ${L.keysTotal} — one more to find.`);
  }
  const bi = cellAt(L.brambles, x, y);
  if (bi >= 0) { L.brambles.splice(bi, 1); L.penalty += 3; L.flash = 1; sfx.bramble(); say('Brambles! +3 seconds on the clock.'); }
  if (x === L.exit[0] && y === L.exit[1]) {
    if (L.keysHeld >= L.keysTotal) finishLevel();
    else { sfx.locked(); say(`The gate is locked — ${L.keysTotal - L.keysHeld} Sun Key(s) still hidden in the hedges.`); }
  }
}

function finishLevel() {
  L.finished = true;
  L.queue = [];
  const time = L.elapsed + L.penalty;
  const timeBonus = Math.max(0, Math.round((L.par - time) * 20));
  const gemBonus = L.gemsGot === L.gemsTotal ? 300 : 0;
  game.score += 500 + timeBonus + gemBonus;
  game.totalTime += time;
  game.totalSteps += L.steps;
  const prevBest = game.best[L.n];
  const isBest = !prevBest || time < prevBest;
  if (isBest) { game.best[L.n] = Math.round(time * 100) / 100; localStorage.setItem('verdant-gate-best', JSON.stringify(game.best)); }
  game.lastResult = { level: L.n, time, steps: L.steps, gems: L.gemsGot, gemsTotal: L.gemsTotal, par: L.par, timeBonus, gemBonus, isBest, score: game.score };
  game.state = 'complete';
  sfx.win();
  say(`Level ${L.n} complete in ${fmtTime(time)} with ${L.steps} steps.`);
}

function tryStep(dx, dy) {
  const p = L.player;
  const d = DIRS.find(d => d.dx === dx && d.dy === dy);
  if (L.walls[p.x][p.y] & d.bit) { sfx.bump(); return false; }
  p.x += dx; p.y += dy;
  if (dx) p.face = dx;
  L.running = true;
  enterCell(p.x, p.y);
  return true;
}

function walkTo(tx, ty) {
  if (game.state !== 'playing' || L.finished) return;
  const { parent } = bfs(L.walls, L.cols, L.rows, L.player.x, L.player.y);
  const path = pathTo(parent, L.player.x, L.player.y, tx, ty);
  if (path && path.length) { L.queue = path; L.running = true; }
}

// ---- layout ------------------------------------------------------------
function layout() {
  const mazeW = W - PANEL_W;
  const cell = Math.min((mazeW - 36) / L.cols, (H - 92) / L.rows);
  const ox = (mazeW - cell * L.cols) / 2;
  const oy = 64 + (H - 92 - cell * L.rows) / 2;
  return { mazeW, cell, ox, oy };
}
function mapLayout() {
  const pw = PANEL_W - 36;
  const cell = Math.min(pw / L.cols, 218 / L.rows);
  return { x: W - PANEL_W + 18 + (pw - cell * L.cols) / 2, y: 160, cell };
}

// ---- drawing -----------------------------------------------------------
function drawHedge(x, y, s, bright) {
  const h1 = hash2(x, y), h2 = hash2(y + 40, x + 9);
  const g = bright ? 92 + h1 * 46 : 34 + h1 * 20;
  ctx.fillStyle = `rgb(${g * 0.36 | 0},${g | 0},${g * 0.42 | 0})`;
  ctx.beginPath();
  ctx.roundRect(x + 1, y + 1, s - 2, s - 2, Math.min(7, s * 0.24));
  ctx.fill();
  ctx.fillStyle = bright ? 'rgba(190,255,170,0.20)' : 'rgba(150,220,150,0.07)';
  for (let i = 0; i < 3; i++) {
    const bx = x + s * (0.22 + 0.56 * hash2(x * 3 + i, y));
    const by = y + s * (0.2 + 0.5 * hash2(x, y * 3 + i));
    ctx.beginPath(); ctx.arc(bx, by, s * (0.1 + 0.08 * h2), 0, 7); ctx.fill();
  }
  if (bright && h1 > 0.86) { // tiny blossom
    ctx.fillStyle = '#ffd7ec';
    ctx.beginPath(); ctx.arc(x + s * 0.7, y + s * 0.3, Math.max(1.6, s * 0.06), 0, 7); ctx.fill();
  }
}

function drawHedgeStrip(x, y, w, h, gx, gy, bright) {
  const h1 = hash2(gx, gy);
  const g = bright ? 88 + h1 * 48 : 36 + h1 * 18;
  ctx.fillStyle = `rgb(${g * 0.34 | 0},${g | 0},${g * 0.4 | 0})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(w, h) * 0.45);
  ctx.fill();
  ctx.fillStyle = bright ? 'rgba(195,255,175,0.16)' : 'rgba(150,220,150,0.06)';
  const n = Math.max(2, Math.round(Math.max(w, h) / 11));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    ctx.beginPath();
    ctx.arc(x + w * (w > h ? t : 0.32 + 0.36 * hash2(gx + i, gy)),
            y + h * (h >= w ? t : 0.3 + 0.36 * hash2(gx, gy + i)),
            Math.min(w, h) * 0.24, 0, 7);
    ctx.fill();
  }
}

function drawMaze(now) {
  const { cell, ox, oy } = layout();
  const p = L.player;
  // ground
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#12291a'); grad.addColorStop(1, '#0a1c10');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W - PANEL_W, H);
  // path floors + hedges
  for (let x = 0; x < L.cols; x++) for (let y = 0; y < L.rows; y++) {
    const px = ox + x * cell, py = oy + y * cell;
    const seen = L.explored.has(x + ',' + y);
    const dPlayer = Math.hypot(x - p.px, y - p.py);
    const lit = dPlayer <= 3.1;
    if (!seen) {
      ctx.fillStyle = '#08130c';
      ctx.fillRect(px, py, cell, cell);
      drawHedge(px, py, cell, false);
      ctx.fillStyle = 'rgba(4,10,6,0.55)';
      ctx.fillRect(px, py, cell, cell);
      continue;
    }
    // sandy path
    const tone = lit ? 196 : 118;
    ctx.fillStyle = `rgb(${tone},${tone * 0.86 | 0},${tone * 0.58 | 0})`;
    ctx.fillRect(px, py, cell, cell);
    ctx.fillStyle = 'rgba(120,90,40,0.18)';
    ctx.beginPath(); ctx.arc(px + cell * (0.3 + 0.4 * hash2(x, y)), py + cell * 0.65, cell * 0.09, 0, 7); ctx.fill();
    // hedge walls on closed sides
    const w = L.walls[x][y], t = Math.max(5, cell * 0.34);
    if (w & 1) drawHedgeStrip(px - 1, py - t / 2, cell + 2, t, x, y, lit);
    if (w & 4) drawHedgeStrip(px - 1, py + cell - t / 2, cell + 2, t, x, y + 31, lit);
    if (w & 8) drawHedgeStrip(px - t / 2, py - 1, t, cell + 2, x + 57, y, lit);
    if (w & 2) drawHedgeStrip(px + cell - t / 2, py - 1, t, cell + 2, x + 91, y, lit);
    if (!lit) { ctx.fillStyle = 'rgba(6,18,10,0.42)'; ctx.fillRect(px, py, cell, cell); }
  }
  // hover route preview
  if (L.hoverPath && L.hoverPath.length && game.state === 'playing') {
    ctx.fillStyle = 'rgba(255,240,170,0.85)';
    for (const [x, y] of L.hoverPath) {
      ctx.beginPath();
      ctx.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, Math.max(2, cell * 0.09), 0, 7);
      ctx.fill();
    }
  }
  const bob = Math.sin(now / 280) * cell * 0.05;
  // gems
  for (const [x, y] of L.gems) {
    if (!L.explored.has(x + ',' + y)) continue;
    const cx = ox + (x + 0.5) * cell, cy = oy + (y + 0.5) * cell + bob;
    ctx.fillStyle = '#57e6e0';
    ctx.beginPath();
    ctx.moveTo(cx, cy - cell * 0.24); ctx.lineTo(cx + cell * 0.17, cy); ctx.lineTo(cx, cy + cell * 0.24); ctx.lineTo(cx - cell * 0.17, cy);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath(); ctx.arc(cx - cell * 0.05, cy - cell * 0.07, cell * 0.045, 0, 7); ctx.fill();
  }
  // brambles
  for (const [x, y] of L.brambles) {
    if (!L.explored.has(x + ',' + y)) continue;
    const cx = ox + (x + 0.5) * cell, cy = oy + (y + 0.5) * cell;
    ctx.strokeStyle = '#5b2a6e'; ctx.lineWidth = Math.max(1.6, cell * 0.07);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * Math.PI * 2 + hash2(x, y) * 2;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * cell * 0.3, cy - Math.sin(a) * cell * 0.22);
      ctx.quadraticCurveTo(cx, cy - cell * 0.3, cx + Math.cos(a) * cell * 0.3, cy + Math.sin(a) * cell * 0.22);
      ctx.stroke();
    }
    ctx.fillStyle = '#c084fc';
    ctx.beginPath(); ctx.arc(cx, cy, cell * 0.07, 0, 7); ctx.fill();
  }
  // Sun Keys
  for (const [x, y] of L.keys) {
    if (!L.explored.has(x + ',' + y)) continue;
    const cx = ox + (x + 0.5) * cell, cy = oy + (y + 0.5) * cell + bob;
    ctx.strokeStyle = '#ffcf3f'; ctx.lineWidth = Math.max(2.4, cell * 0.1);
    ctx.beginPath(); ctx.arc(cx - cell * 0.13, cy, cell * 0.15, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + cell * 0.3, cy); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + cell * 0.2, cy); ctx.lineTo(cx + cell * 0.2, cy + cell * 0.14); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + cell * 0.3, cy); ctx.lineTo(cx + cell * 0.3, cy + cell * 0.18); ctx.stroke();
  }
  drawGate(ox, oy, cell, now);
  drawPlayer(ox, oy, cell, now);
  // lantern glow + vignette
  const gx = ox + (p.px + 0.5) * cell, gy = oy + (p.py + 0.5) * cell;
  const glow = ctx.createRadialGradient(gx, gy, cell * 0.4, gx, gy, cell * 4.6);
  glow.addColorStop(0, 'rgba(255,214,120,0.20)');
  glow.addColorStop(0.55, 'rgba(255,190,90,0.06)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W - PANEL_W, H);
  if (L.flash > 0) { ctx.fillStyle = `rgba(160,60,200,${L.flash * 0.22})`; ctx.fillRect(0, 0, W - PANEL_W, H); }
}

function drawGate(ox, oy, cell, now) {
  const [ex, ey] = L.exit;
  const cx = ox + (ex + 0.5) * cell, cy = oy + (ey + 0.5) * cell;
  const open = L.keysHeld >= L.keysTotal;
  // beacon of light, visible above the hedges from anywhere
  const beam = ctx.createLinearGradient(0, cy - cell * 5.2, 0, cy);
  beam.addColorStop(0, 'rgba(255,205,70,0)');
  beam.addColorStop(1, `rgba(255,205,70,${0.34 + 0.12 * Math.sin(now / 420)})`);
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(cx - cell * 0.16, cy); ctx.lineTo(cx - cell * 0.55, cy - cell * 5.2);
  ctx.lineTo(cx + cell * 0.55, cy - cell * 5.2); ctx.lineTo(cx + cell * 0.16, cy);
  ctx.closePath(); ctx.fill();
  const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, cell * 1.5);
  halo.addColorStop(0, 'rgba(255,220,110,0.75)'); halo.addColorStop(1, 'rgba(255,220,110,0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(cx, cy, cell * 1.5, 0, 7); ctx.fill();
  if (!L.explored.has(ex + ',' + ey)) {
    ctx.fillStyle = '#ffe9a3';
    ctx.font = `bold ${Math.max(13, cell * 0.62)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText('★', cx, cy - cell * 0.75 + Math.sin(now / 420) * 2);
    return;
  }
  // the golden gate itself
  const w = cell * 0.78, h = cell * 0.92;
  ctx.fillStyle = open ? '#fff3c4' : '#8a6a20';
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, cy + h / 2);
  ctx.lineTo(cx - w / 2, cy - h * 0.08);
  ctx.quadraticCurveTo(cx, cy - h * 0.72, cx + w / 2, cy - h * 0.08);
  ctx.lineTo(cx + w / 2, cy + h / 2);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#ffcf3f'; ctx.lineWidth = Math.max(2.5, cell * 0.1); ctx.stroke();
  ctx.strokeStyle = 'rgba(140,100,20,0.8)'; ctx.lineWidth = Math.max(1.4, cell * 0.05);
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath(); ctx.moveTo(cx + i * w * 0.26, cy - h * 0.3); ctx.lineTo(cx + i * w * 0.26, cy + h / 2); ctx.stroke();
  }
  if (!open) { // padlock
    ctx.fillStyle = '#3a2c08';
    ctx.beginPath(); ctx.roundRect(cx - cell * 0.15, cy - cell * 0.02, cell * 0.3, cell * 0.26, 3); ctx.fill();
    ctx.strokeStyle = '#3a2c08'; ctx.lineWidth = Math.max(2, cell * 0.07);
    ctx.beginPath(); ctx.arc(cx, cy - cell * 0.02, cell * 0.11, Math.PI, 0); ctx.stroke();
  } else {
    ctx.fillStyle = '#b8860b';
    ctx.font = `bold ${Math.max(11, cell * 0.42)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText('EXIT', cx, cy + cell * 0.14);
  }
}

function drawPlayer(ox, oy, cell, now) {
  const p = L.player;
  const cx = ox + (p.px + 0.5) * cell;
  const moving = Math.hypot(p.x - p.px, p.y - p.py) > 0.02;
  const cy = oy + (p.py + 0.5) * cell + (moving ? Math.abs(Math.sin(now / 90)) * -cell * 0.05 : 0);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(cx, cy + cell * 0.34, cell * 0.26, cell * 0.1, 0, 0, 7); ctx.fill();
  // cloak
  ctx.fillStyle = '#c2452d';
  ctx.beginPath();
  ctx.moveTo(cx, cy - cell * 0.18);
  ctx.quadraticCurveTo(cx + cell * 0.3, cy + cell * 0.1, cx + cell * 0.24, cy + cell * 0.36);
  ctx.lineTo(cx - cell * 0.24, cy + cell * 0.36);
  ctx.quadraticCurveTo(cx - cell * 0.3, cy + cell * 0.1, cx, cy - cell * 0.18);
  ctx.fill();
  // head + explorer hat
  ctx.fillStyle = '#f2c79b';
  ctx.beginPath(); ctx.arc(cx, cy - cell * 0.22, cell * 0.17, 0, 7); ctx.fill();
  ctx.fillStyle = '#8a5a2b';
  ctx.beginPath(); ctx.ellipse(cx, cy - cell * 0.32, cell * 0.3, cell * 0.09, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.roundRect(cx - cell * 0.17, cy - cell * 0.52, cell * 0.34, cell * 0.22, cell * 0.08); ctx.fill();
  // lantern in hand
  const lx = cx + p.face * cell * 0.34, ly = cy + cell * 0.12;
  ctx.fillStyle = '#ffd76a';
  ctx.beginPath(); ctx.arc(lx, ly, cell * 0.1, 0, 7); ctx.fill();
  ctx.strokeStyle = '#5a3a12'; ctx.lineWidth = 1.6;
  ctx.strokeRect(lx - cell * 0.09, ly - cell * 0.13, cell * 0.18, cell * 0.26);
}

function drawPanel(now) {
  const x0 = W - PANEL_W;
  ctx.fillStyle = '#10231a';
  ctx.fillRect(x0, 0, PANEL_W, H);
  ctx.strokeStyle = '#2c5a3a'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x0 + 1, 0); ctx.lineTo(x0 + 1, H); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffe9a3';
  ctx.font = 'bold 21px Georgia, serif';
  ctx.fillText('VERDANT GATE', x0 + 18, 34);
  ctx.fillStyle = '#a9cbb2';
  ctx.font = '12.5px Georgia, serif';
  ctx.fillText(`Level ${L.n} · hedge maze ${L.cols}×${L.rows} · par ${fmtTime(L.par)}`, x0 + 18, 54);
  // clock + counters
  const time = L.elapsed + L.penalty;
  ctx.fillStyle = '#0a1a10';
  ctx.beginPath(); ctx.roundRect(x0 + 18, 66, PANEL_W - 36, 64, 10); ctx.fill();
  ctx.strokeStyle = '#2c5a3a'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#8fd0a0'; ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillText('⏱ TIME', x0 + 30, 86);
  ctx.fillText('👣 STEPS', x0 + 176, 86);
  ctx.fillStyle = time > L.par ? '#ff9d7a' : '#ffffff';
  ctx.font = 'bold 24px ui-monospace, monospace';
  ctx.fillText(fmtTime(time), x0 + 30, 118);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(L.steps), x0 + 176, 118);
  // parchment map that fills as you go
  ctx.fillStyle = '#ffe9a3'; ctx.font = 'bold 12px Georgia, serif';
  const pct = Math.round(L.explored.size / (L.cols * L.rows) * 100);
  ctx.fillText(`MAP — ${pct}% explored`, x0 + 18, 150);
  const m = mapLayout();
  ctx.fillStyle = '#e8d9ae';
  ctx.beginPath(); ctx.roundRect(m.x - 6, m.y - 6, m.cell * L.cols + 12, m.cell * L.rows + 12, 8); ctx.fill();
  ctx.strokeStyle = '#b39b5e'; ctx.stroke();
  for (let x = 0; x < L.cols; x++) for (let y = 0; y < L.rows; y++) {
    const px = m.x + x * m.cell, py = m.y + y * m.cell;
    if (!L.explored.has(x + ',' + y)) {
      ctx.fillStyle = 'rgba(160,135,80,0.35)';
      ctx.fillRect(px + 0.5, py + 0.5, m.cell - 1, m.cell - 1);
      continue;
    }
    ctx.fillStyle = '#f7ecc8';
    ctx.fillRect(px, py, m.cell, m.cell);
    ctx.strokeStyle = '#3d6b45'; ctx.lineWidth = Math.max(1.4, m.cell * 0.22);
    const w = L.walls[x][y];
    ctx.beginPath();
    if (w & 1) { ctx.moveTo(px, py); ctx.lineTo(px + m.cell, py); }
    if (w & 4) { ctx.moveTo(px, py + m.cell); ctx.lineTo(px + m.cell, py + m.cell); }
    if (w & 8) { ctx.moveTo(px, py); ctx.lineTo(px, py + m.cell); }
    if (w & 2) { ctx.moveTo(px + m.cell, py); ctx.lineTo(px + m.cell, py + m.cell); }
    ctx.stroke();
  }
  const dot = (cx, cy, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(m.x + (cx + 0.5) * m.cell, m.y + (cy + 0.5) * m.cell, r, 0, 7); ctx.fill();
  };
  for (const [x, y] of L.gems) if (L.explored.has(x + ',' + y)) dot(x, y, '#18a8a2', Math.max(2, m.cell * 0.2));
  for (const [x, y] of L.keys) if (L.explored.has(x + ',' + y)) dot(x, y, '#e0a800', Math.max(2.6, m.cell * 0.28));
  // exit star on the map once its corner is explored, faint beacon otherwise
  const [ex, ey] = L.exit;
  ctx.fillStyle = L.explored.has(ex + ',' + ey) ? '#d48800' : 'rgba(212,136,0,0.45)';
  ctx.font = `bold ${Math.max(11, m.cell * 1.15)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('★', m.x + (ex + 0.5) * m.cell, m.y + (ey + 0.85) * m.cell);
  dot(L.player.x, L.player.y, '#c2452d', Math.max(3, m.cell * 0.34));
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(m.x + (L.player.x + 0.5) * m.cell, m.y + (L.player.y + 0.5) * m.cell, Math.max(3, m.cell * 0.34), 0, 7); ctx.stroke();
  // inventory + score
  const iy = m.y + m.cell * L.rows + 26;
  ctx.textAlign = 'left';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillStyle = '#ffd76a';
  ctx.fillText(`🔑 Sun Keys  ${L.keysHeld}/${L.keysTotal}`, x0 + 18, iy);
  ctx.fillStyle = '#7de8e2';
  ctx.fillText(`◆ Gems  ${L.gemsGot}/${L.gemsTotal}`, x0 + 158, iy);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 17px system-ui, sans-serif';
  ctx.fillText(`Score  ${game.score}`, x0 + 18, iy + 28);
  const best = game.best[L.n];
  ctx.fillStyle = '#a9cbb2'; ctx.font = '12.5px system-ui, sans-serif';
  ctx.fillText(best ? `Best: ${fmtTime(best)}` : 'Best: —', x0 + 176, iy + 28);
  ctx.fillStyle = '#7fa58c'; ctx.font = '12px system-ui, sans-serif';
  ctx.fillText('WASD / arrows walk · click a cell to', x0 + 18, H - 38);
  ctx.fillText('walk there · R restart · M mute', x0 + 18, H - 20);
}

function drawHud(now) {
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(6,20,11,0.72)';
  ctx.beginPath(); ctx.roundRect(14, 12, 560, 42, 10); ctx.fill();
  ctx.fillStyle = '#ffe9a3'; ctx.font = 'bold 17px Georgia, serif';
  ctx.fillText(`Level ${L.n}`, 28, 39);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 17px ui-monospace, monospace';
  ctx.fillText(`⏱ ${fmtTime(L.elapsed + L.penalty)}`, 108, 39);
  ctx.fillText(`👣 ${L.steps}`, 252, 39);
  ctx.fillStyle = '#ffd76a'; ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(`🔑 ${L.keysHeld}/${L.keysTotal}`, 348, 39);
  ctx.fillStyle = '#7de8e2';
  ctx.fillText(`◆ ${L.gemsGot}/${L.gemsTotal}`, 430, 39);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`Score ${game.score}`, 492, 39);
  if (game.message && now < game.messageUntil) {
    ctx.font = '14.5px system-ui, sans-serif';
    const w = Math.min(W - PANEL_W - 28, ctx.measureText(game.message).width + 30);
    ctx.fillStyle = 'rgba(6,20,11,0.78)';
    ctx.beginPath(); ctx.roundRect(14, H - 48, w, 34, 9); ctx.fill();
    ctx.fillStyle = '#eaf5e4';
    ctx.fillText(game.message, 28, H - 26);
  }
}

function overlayBox(w, h) {
  ctx.fillStyle = 'rgba(5,16,9,0.62)';
  ctx.fillRect(0, 0, W - PANEL_W, H);
  const x = (W - PANEL_W - w) / 2, y = (H - h) / 2;
  ctx.fillStyle = 'rgba(13,34,20,0.96)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 16); ctx.fill();
  ctx.strokeStyle = '#ffcf3f'; ctx.lineWidth = 2; ctx.stroke();
  return { x, y };
}

function drawTitle() {
  const { x, y } = overlayBox(620, 330);
  ctx.textAlign = 'center';
  const cx = x + 310;
  ctx.fillStyle = '#ffe9a3'; ctx.font = 'bold 44px Georgia, serif';
  ctx.fillText('VERDANT GATE', cx, y + 66);
  ctx.fillStyle = '#cfe8d2'; ctx.font = '16.5px Georgia, serif';
  ctx.fillText('A hedge-maze race against the clock.', cx, y + 96);
  ctx.font = '15px system-ui, sans-serif'; ctx.fillStyle = '#eaf5e4';
  const lines = [
    'Follow the golden beacon to the gate — but it stays locked',
    'until you carry every 🔑 Sun Key hidden in the hedges.',
    '◆ Gems are worth 100 · purple brambles cost +3 seconds.',
    'Your parchment map fills in as you explore.',
    '',
    'WASD / arrows to walk · hover to preview a route ·',
    'click any cell in the maze or on the map to walk there.',
  ];
  lines.forEach((s, i) => ctx.fillText(s, cx, y + 132 + i * 23));
  ctx.fillStyle = '#ffcf3f'; ctx.font = 'bold 19px system-ui, sans-serif';
  ctx.fillText('Press ENTER or click to start Level 1', cx, y + 308);
}

function drawComplete() {
  const r = game.lastResult;
  const { x, y } = overlayBox(540, 320);
  const cx = x + 270;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9a3'; ctx.font = 'bold 36px Georgia, serif';
  ctx.fillText('🏆 GATE OPENED!', cx, y + 58);
  ctx.fillStyle = '#cfe8d2'; ctx.font = '16px Georgia, serif';
  ctx.fillText(`Level ${r.level} complete${r.isBest ? ' — a new best time!' : ''}`, cx, y + 88);
  ctx.font = '17px ui-monospace, monospace'; ctx.fillStyle = '#ffffff';
  const rows = [
    `⏱ Time      ${fmtTime(r.time)}   (par ${fmtTime(r.par)})`,
    `👣 Steps     ${r.steps}`,
    `◆ Gems      ${r.gems}/${r.gemsTotal}${r.gemBonus ? '  (+300 sweep!)' : ''}`,
    `⚡ Time bonus +${r.timeBonus}`,
    `★ Score     ${r.score}`,
  ];
  rows.forEach((s, i) => ctx.fillText(s, cx, y + 128 + i * 30));
  ctx.fillStyle = '#ffcf3f'; ctx.font = 'bold 18px system-ui, sans-serif';
  ctx.fillText(`Press ENTER for Level ${r.level + 1} — a bigger maze`, cx, y + 296);
}

// ---- update ------------------------------------------------------------
let lastT = performance.now();
const held = new Set();
function update(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (game.state === 'playing' && L && !L.finished) {
    if (L.running) L.elapsed += dt;
    if (L.flash > 0) L.flash = Math.max(0, L.flash - dt * 1.6);
    const p = L.player;
    // glide toward the current cell, then take the next queued step
    const dx = p.x - p.px, dy = p.y - p.py;
    const dist = Math.hypot(dx, dy);
    const speed = 8.5 * dt;
    if (dist > 0.001) {
      const move = Math.min(dist, speed);
      p.px += dx / dist * move; p.py += dy / dist * move;
    } else {
      p.px = p.x; p.py = p.y;
      if (L.queue.length) {
        const [nx, ny] = L.queue.shift();
        if (!tryStep(nx - p.x, ny - p.y)) L.queue = [];
        else sfx.step();
      } else if (held.size) {
        const key = [...held].pop();
        const d = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[key];
        if (d && tryStep(d[0], d[1])) sfx.step();
        else held.delete(key);
      }
    }
  }
}

function frame(now) {
  update(now);
  if (L) {
    drawMaze(now);
    drawPanel(now);
    drawHud(now);
    if (game.state === 'title') drawTitle();
    if (game.state === 'complete') drawComplete();
  }
  requestAnimationFrame(frame);
}

// ---- input -------------------------------------------------------------
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
window.addEventListener('keydown', e => {
  if (KEYMAP[e.code]) {
    e.preventDefault();
    if (game.state === 'playing') { held.add(KEYMAP[e.code]); L.queue = []; }
  } else if (e.code === 'Enter' || e.code === 'Space') {
    e.preventDefault();
    advance();
  } else if (e.code === 'KeyR' && game.state === 'playing') {
    startLevel(L.n); say(`Level ${L.n} restarted — clock reset.`);
  } else if (e.code === 'KeyM') {
    setMuted(!isMuted()); say(isMuted() ? 'Sound off.' : 'Sound on.');
  }
});
window.addEventListener('keyup', e => { if (KEYMAP[e.code]) held.delete(KEYMAP[e.code]); });

function advance() {
  if (game.state === 'title') { game.state = 'playing'; sfx.click(); say('Find the Sun Key, then follow the golden beacon to the gate!'); }
  else if (game.state === 'complete') { startLevel(game.lastResult.level + 1); game.state = 'playing'; }
}

function eventCell(e) {
  const { cell, ox, oy } = layout();
  const x = Math.floor((e.clientX - ox) / cell), y = Math.floor((e.clientY - oy) / cell);
  if (x >= 0 && y >= 0 && x < L.cols && y < L.rows) return [x, y];
  const m = mapLayout();
  const mx = Math.floor((e.clientX - m.x) / m.cell), my = Math.floor((e.clientY - m.y) / m.cell);
  if (mx >= 0 && my >= 0 && mx < L.cols && my < L.rows) return [mx, my];
  return null;
}
canvas.addEventListener('mousemove', e => {
  if (!L || game.state !== 'playing') return;
  const c = eventCell(e);
  L.hover = c;
  if (c && L.explored.has(c[0] + ',' + c[1])) {
    const { parent } = bfs(L.walls, L.cols, L.rows, L.player.x, L.player.y);
    L.hoverPath = pathTo(parent, L.player.x, L.player.y, c[0], c[1]);
  } else L.hoverPath = null;
});
canvas.addEventListener('click', e => {
  if (game.state !== 'playing') { advance(); return; }
  const c = eventCell(e);
  if (c) walkTo(c[0], c[1]);
});

// ---- boot + screenshot staging -----------------------------------------
startLevel(1, false);
L.keysTotal = L.keys.length; L.gemsTotal = L.gems.length;
const origStart = startLevel;
startLevel = function (n, keep) { origStart(n, keep); L.keysTotal = L.keys.length; L.gemsTotal = L.gems.length; };

function simulateWalk(cells) {
  // Walk the real game logic cell by cell (used to stage screenshots).
  for (const [x, y] of cells) {
    L.player.x = x; L.player.y = y; L.player.px = x; L.player.py = y;
    L.running = true;
    enterCell(x, y);
    if (L.finished) break;
  }
}
function detourTo(targets) {
  // Route: start -> each target in turn, via real BFS paths.
  let cur = [L.player.x, L.player.y];
  const route = [];
  for (const t of targets) {
    const { parent } = bfs(L.walls, L.cols, L.rows, cur[0], cur[1]);
    const path = pathTo(parent, cur[0], cur[1], t[0], t[1]) || [];
    route.push(...path);
    cur = t;
  }
  return route;
}

if (SHOT) {
  if (SHOT === 'start') {
    game.state = 'title';
    // reveal a welcoming patch around the start and along the first corridors
    simulateWalk(L.solution.slice(0, 7));
    L.steps = 0; L.elapsed = 0; L.running = false; game.score = 0; L.gemsGot = 0;
    L.player.x = L.start[0]; L.player.y = L.start[1]; L.player.px = L.start[0]; L.player.py = L.start[1];
  } else if (SHOT === 'play') {
    game.state = 'playing';
    const keyCell = L.keys[0];
    const toKey = detourTo([keyCell]);
    simulateWalk(toKey);
    const { parent: p2 } = bfs(L.walls, L.cols, L.rows, L.player.x, L.player.y);
    const toward = pathTo(p2, L.player.x, L.player.y, L.exit[0], L.exit[1]) || [];
    simulateWalk(toward.slice(0, Math.max(0, Math.min(10, toward.length - 8))));
    L.elapsed = 28.64;
    // show a hover route preview toward the gate
    const { parent } = bfs(L.walls, L.cols, L.rows, L.player.x, L.player.y);
    L.hoverPath = pathTo(parent, L.player.x, L.player.y, L.exit[0], L.exit[1]);
    say('Sun Key held — follow the dotted route to the golden gate!');
  } else if (SHOT === 'map') {
    startLevel(3);
    game.state = 'playing';
    const firstLeg = detourTo([L.keys[0]]);
    simulateWalk(firstLeg);
    const secondLeg = detourTo([L.gems[0], L.keys[1] || L.exit]);
    simulateWalk(secondLeg.slice(0, Math.floor(secondLeg.length * 0.45)));
    L.elapsed = Math.max(20, L.par - 16.52);
    say('Level 3: two Sun Keys, a bigger maze — the map fills as you go.');
  } else if (SHOT === 'end') {
    game.state = 'playing';
    const route = detourTo([...L.keys, L.gems[0], L.gems[1], L.exit]);
    simulateWalk(route.slice(0, -1));
    L.elapsed = Math.max(9, L.par - 14.25);
    simulateWalk(route.slice(-1));
  }
  game.messageUntil = performance.now() + 60000;
}

window.__verdant = { game, get level() { return L; }, startLevel, walkTo, advance };
requestAnimationFrame(frame);
