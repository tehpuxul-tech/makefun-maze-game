// Seeded maze generation and pathfinding for Verdant Gate.
// A maze is a grid of cells; walls[x][y] is a bitmask of closed sides
// (1=N, 2=E, 4=S, 8=W). Generation is a recursive backtracker with a
// few braided loops knocked through so runs have route choices.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rng() {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

export const DIRS = [
  { dx: 0, dy: -1, bit: 1, opp: 4, name: 'north' },
  { dx: 1, dy: 0, bit: 2, opp: 8, name: 'east' },
  { dx: 0, dy: 1, bit: 4, opp: 1, name: 'south' },
  { dx: -1, dy: 0, bit: 8, opp: 2, name: 'west' },
];

export function generateMaze(cols, rows, rng, braid = 0.12) {
  const walls = Array.from({ length: cols }, () => new Array(rows).fill(15));
  const seen = Array.from({ length: cols }, () => new Array(rows).fill(false));
  const stack = [[0, 0]];
  seen[0][0] = true;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const options = DIRS.filter(d => {
      const nx = x + d.dx, ny = y + d.dy;
      return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[nx][ny];
    });
    if (!options.length) { stack.pop(); continue; }
    const d = options[Math.floor(rng() * options.length)];
    const nx = x + d.dx, ny = y + d.dy;
    walls[x][y] &= ~d.bit;
    walls[nx][ny] &= ~d.opp;
    seen[nx][ny] = true;
    stack.push([nx, ny]);
  }
  // Braid: open some dead ends into loops.
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    const closed = DIRS.filter(d => (walls[x][y] & d.bit) &&
      x + d.dx >= 0 && y + d.dy >= 0 && x + d.dx < cols && y + d.dy < rows);
    const openCount = 4 - DIRS.filter(d => walls[x][y] & d.bit).length;
    if (openCount === 1 && closed.length && rng() < braid) {
      const d = closed[Math.floor(rng() * closed.length)];
      walls[x][y] &= ~d.bit;
      walls[x + d.dx][y + d.dy] &= ~d.opp;
    }
  }
  return walls;
}

// Breadth-first distances / parent map from a start cell.
export function bfs(walls, cols, rows, sx, sy) {
  const dist = Array.from({ length: cols }, () => new Array(rows).fill(-1));
  const parent = new Map();
  const queue = [[sx, sy]];
  dist[sx][sy] = 0;
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const d of DIRS) {
      if (walls[x][y] & d.bit) continue;
      const nx = x + d.dx, ny = y + d.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || dist[nx][ny] >= 0) continue;
      dist[nx][ny] = dist[x][y] + 1;
      parent.set(nx + ',' + ny, [x, y]);
      queue.push([nx, ny]);
    }
  }
  return { dist, parent };
}

export function pathTo(parent, sx, sy, tx, ty) {
  if (sx === tx && sy === ty) return [];
  if (!parent.has(tx + ',' + ty)) return null;
  const path = [];
  let cur = [tx, ty];
  while (!(cur[0] === sx && cur[1] === sy)) {
    path.push(cur);
    cur = parent.get(cur[0] + ',' + cur[1]);
    if (!cur) return null;
  }
  return path.reverse();
}

// Pick spread-out cells far from the start for keys, gems and brambles.
export function scatter(rng, dist, cols, rows, count, minDist, taken) {
  const cells = [];
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    if (dist[x][y] >= minDist && !taken.has(x + ',' + y)) cells.push([x, y, dist[x][y]]);
  }
  cells.sort((a, b) => b[2] - a[2]);
  const pool = cells.slice(0, Math.max(count * 6, count));
  const picked = [];
  while (picked.length < count && pool.length) {
    const i = Math.floor(rng() * pool.length);
    const [x, y] = pool.splice(i, 1)[0];
    if (picked.some(p => Math.abs(p[0] - x) + Math.abs(p[1] - y) < 3)) continue;
    picked.push([x, y]);
    taken.add(x + ',' + y);
  }
  return picked;
}
