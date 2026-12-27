import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sunPosition, jst } from '../src/sun.js';
import { Engine, hm } from '../src/engine.js';
const rd = (n) => { const b = fs.readFileSync(new URL('../public/data/' + n, import.meta.url)); return new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
const meta = JSON.parse(fs.readFileSync(new URL('../public/data/meta.json', import.meta.url)));
const E = new Engine(meta, rd('near.bin'), rd('base.bin'), rd('far.bin'));
const flat = (v, near = v) => { const e = new Engine(meta, rd('near.bin'), rd('base.bin'), rd('far.bin')); e.near.fill(near); e.base.fill(0); e.far.fill(v); e.meta = { ...meta, horizon: Array(720).fill(0) }; return e; };

test('太陽位置: 南中高度は 90-緯度±23.44、方位は南、時刻は均時差と一致', () => {
  for (const [d, dec, noon] of [['2026-06-21', 23.44, 11 * 60 + 47.5], ['2026-12-22', -23.44, 11 * 60 + 44]]) {
    let b = { el: -9 }; for (let m = 600; m < 840; m += .25) { const s = sunPosition(jst(d, m), meta.lat, meta.lon); if (s.el > b.el) b = { ...s, m }; }
    assert.ok(Math.abs(b.el - (90 - meta.lat + dec)) < .05, `${d} ${b.el}`); assert.ok(Math.abs(b.az - 180) < .3); assert.ok(Math.abs(b.m - noon) < 1.5, `${d} ${hm(b.m)}`);
  }
});
test('太陽位置: 春分の日没は真西付近、18時ごろ', () => {
  const s = sunPosition(jst('2026-03-20', 17 * 60 + 53), meta.lat, meta.lon); assert.ok(Math.abs(s.az - 270) < 1.2 && Math.abs(s.el) < .8, JSON.stringify(s));
});
test('障害物がなければ、日が入り始めるのは太陽が窓の正面側へ回ったとき', () => {
  const e = flat(210); for (const r of e.rooms) { const x = e.roomRanges(r, '2026-12-27'); assert.equal(x.length, 1); const s = e.sun('2026-12-27', x[0][0]); assert.ok(Math.abs(s.az - (r.normalAz - 90)) < 2.5, `${r.id} ${s.az} ${r.normalAz}`); }
});
test('窓の前に高い壁があれば日は入らず、午前中も入らない', () => {
  const e = flat(400); e.meta = { ...e.meta, near: { ...meta.near, max: 400 }, far: { ...meta.far, max: 400 } };
  assert.deepEqual(e.roomRanges(e.rooms[0], '2026-12-27'), []);
  for (const r of E.rooms) assert.equal(E.windowLit(r, E.sun('2026-06-21', 600)).lit, 0);
});
test('室内の点: 日差しの届く奥行きは 高さ差/tan(高度) と一致', () => {
  const e = flat(210), r = e.room('102'), n = r.n, el = 30 * Math.PI / 180, s = { el: 30, az: r.normalAz, dir: [n[0] * Math.cos(el), n[1] * Math.cos(el), Math.sin(el)] };
  const mid = [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2], reach = r.head / Math.tan(el);
  assert.ok(e.pointLit(r, mid[0] - n[0] * (reach - .1), mid[1] - n[1] * (reach - .1), 0, s)); assert.ok(!e.pointLit(r, mid[0] - n[0] * (reach + .1), mid[1] - n[1] * (reach + .1), 0, s));
});
test('席に日が当たるなら窓にも日が当たっている', () => {
  for (const r of E.rooms) for (let m = 720; m < 1140; m += 20) { const s = E.sun('2026-12-27', m); if (r.cells.some((c) => E.pointLit(r, ...c.c, 1.2, s))) assert.ok(s.el > E.ridge(s.az)); }
});
test('実データ: 2階の201は真下の101より日の入る時間が長い (遮蔽物は地上から立つため)', () => {
  const sum = (id, d) => E.roomRanges(E.room(id), d).reduce((a, [x, y]) => a + y - x, 0);
  for (const d of ['2026-12-27', '2027-03-20', '2027-06-21']) assert.ok(sum('201', d) >= sum('101', d), d);
});
test('結果の一覧 (参考出力)', () => {
  for (const d of ['2026-12-27', '2027-03-20', '2027-06-21', '2027-09-23']) for (const r of E.rooms) {
    const why = {}; for (let m = 720; m < 1140; m += 10) { const w = E.windowLit(r, E.sun(d, m)); if (w.lit < .1) why[w.why] = (why[w.why] || 0) + 10; }
    console.log(d, r.id, E.roomRanges(r, d).map((x) => x.map(hm).join('-')).join(' ') || 'なし', '遮蔽[分]', JSON.stringify(why));
  }
});
