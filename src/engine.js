import { sunPosition, jst } from './sun.js';
const R = Math.PI / 180;
export const EYE = 1.2; // 着席時の目の高さ[m]
const NX = 6, NZ = 4;   // 窓面のサンプル数

export class Engine {
  constructor(meta, near, base, far) {
    this.meta = meta;
    const f = (a, z) => Float32Array.from(a, (v) => (z && v === 0 ? 0 : v / 100 + 200));
    this.near = f(near); this.base = f(base, true); this.far = f(far);
    // 平面直角座標の北と真北のずれ
    this.conv = (meta.lon - 138.5) * Math.sin(meta.lat * R);
    this.rooms = meta.rooms.map((r) => prepRoom(r));
  }
  room(id) { return this.rooms.find((r) => r.id === id); }
  sun(date, min) {
    const { lat, lon } = this.meta, s = sunPosition(jst(date, min), lat, lon);
    const a = (s.az - this.conv) * R, e = s.el * R;
    return { ...s, dir: [Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)] };
  }
  ridge(az) { const h = this.meta.horizon, i = az * 2, k = Math.floor(i) % 720, t = i % 1; return h[k] * (1 - t) + h[(k + 1) % 720] * t; }

  // 窓の外の点から太陽へ向かう光線が遮られるか。 'ridge' | 'near' | 'far' | null
  blocked(x, y, z, s) {
    if (s.el <= this.ridge(s.az)) return 'ridge';
    const [dx, dy, dz] = s.dir, h = Math.hypot(dx, dy), ux = dx / h, uy = dy / h, m = dz / h;
    const { near: n, far: f } = this.meta;
    let d = 0.4;
    for (; ; d += 0.35) {
      const zz = z + d * m; if (zz > n.max) break;
      const i = Math.floor((x + ux * d - n.x0) / n.cell), j = Math.floor((y + uy * d - n.y0) / n.cell);
      if (i < 0 || j < 0 || i >= n.w || j >= n.h) break;
      const k = j * n.w + i;
      if (zz < this.near[k] && zz > this.base[k]) return 'near';
    }
    for (; ; d += 0.8) {
      const zz = z + d * m; if (zz > f.max) return null;
      const i = Math.floor((x + ux * d - f.x0) / f.cell), j = Math.floor((y + uy * d - f.y0) / f.cell);
      if (i < 0 || j < 0 || i >= f.w || j >= f.h) return null;
      if (zz < this.far[j * f.w + i]) return 'far';
    }
  }
  // 窓面のうち直射日光が当たる割合 (0-1) と、当たらない主な理由
  windowLit(room, s) {
    if (s.el <= 0) return { lit: 0, why: 'night' };
    if (s.dir[0] * room.n[0] + s.dir[1] * room.n[1] <= 0.02) return { lit: 0, why: 'behind' };
    let c = 0; const w = {};
    for (const p of room.samples) { const b = this.blocked(p[0], p[1], p[2], s); if (b) w[b] = (w[b] || 0) + 1; else c++; }
    return { lit: c / room.samples.length, why: Object.keys(w).sort((a, b) => w[b] - w[a])[0] || null };
  }
  // 室内の点 (高さ h) に、窓を通して直射日光が届くか
  pointLit(room, x, y, h, s) {
    if (s.el <= 0) return false;
    const { a, n, t, len } = room, dn = s.dir[0] * n[0] + s.dir[1] * n[1];
    if (dn <= 0.02) return false;
    const k = ((a[0] - x) * n[0] + (a[1] - y) * n[1]) / dn; if (k < 0) return false;
    const px = x + s.dir[0] * k, py = y + s.dir[1] * k, pz = h + s.dir[2] * k;
    const q = (px - a[0]) * t[0] + (py - a[1]) * t[1];
    if (q < 0 || q > len || pz < room.sill || pz > room.head) return false;
    return !this.blocked(px, py, room.floor + pz, s);
  }
  // 1日の連続した時間帯 [[開始分, 終了分], ...]
  ranges(test, step = 2, from = 540, to = 1170) {
    const out = []; let st = null;
    for (let m = from; m <= to; m += step) { const v = test(m); if (v && st === null) st = m; if (!v && st !== null) { out.push([st, m]); st = null; } }
    if (st !== null) out.push([st, to]);
    // 細い電柱や枝による数分の途切れはまとめる
    return out.reduce((o, r) => { const l = o[o.length - 1]; if (l && r[0] - l[1] <= 10) l[1] = r[1]; else o.push(r); return o; }, []);
  }
  roomRanges(room, date) { return this.ranges((m) => this.windowLit(room, this.sun(date, m)).lit >= LIT_MIN); }
  seatRanges(room, seat, date) { return this.ranges((m) => this.pointLit(room, seat[0], seat[1], EYE, this.sun(date, m))); }
}
export const LIT_MIN = 0.1; // 窓の1割以上に日が当たれば「日が入る」とみなす

function prepRoom(r) {
  const [a, b] = r.window, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-t[1], t[0]]; // a=南端 b=北端、n=屋外側
  const samples = [];
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const q = (i + .5) / NX * len, h = r.sill + (j + .5) / NZ * (r.head - r.sill);
    samples.push([a[0] + t[0] * q, a[1] + t[1] * q, r.floor + h]);
  }
  // 0.5m間隔の座席候補。室内側へ2辺の補間で並べる
  const [p0, p1, p2, p3] = r.poly, L = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  const D = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const nu = Math.round((D(p0, p1) + D(p3, p2)) / 2 / .5), nv = Math.round((D(p0, p3) + D(p1, p2)) / 2 / .5), cells = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const g = (u, v) => L(L(p0, p1, u / nu), L(p3, p2, u / nu), v / nv);
    cells.push({ c: g(i + .5, j + .5), q: [g(i, j), g(i + 1, j), g(i + 1, j + 1), g(i, j + 1)] });
  }
  return { ...r, a, b, t, n, len, samples, cells, nu, nv };
}
export const hm = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
