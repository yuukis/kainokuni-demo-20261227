import { Engine, hm, EYE, LIT_MIN } from './engine.js';
import { Scene } from './scene.js';
const $ = (s) => document.querySelector(s), T0 = 540, T1 = 1140;
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const st = { room: '101', date: today(), min: 840, view: 'out', seats: {} };
const get = async (n) => { const r = await fetch(import.meta.env.BASE_URL + 'data/' + n); if (!r.ok) throw new Error(n); return n.endsWith('json') ? r.json() : r.arrayBuffer(); };
let E, S, timer;
const day = (d) => `${+d.slice(5, 7)}月${+d.slice(8)}日`;
const span = (a) => a.map((r) => `${hm(r[0])}〜${hm(r[1])}`);
const WHY = { night: '太陽が沈んでいます', behind: '太陽が窓の反対側にあります', ridge: '太陽が山の稜線に隠れています', near: '近くの建物や樹木の陰です', far: '離れた建物などの陰です' };
const ramp = (v) => { const A = [237, 241, 240], B = [245, 194, 90], C = [168, 84, 0], [p, q, t] = v < .5 ? [A, B, v * 2] : [B, C, v * 2 - 1]; return `rgb(${p.map((x, i) => Math.round(x + (q[i] - x) * t))})`; };
const room = () => E.room(st.room), seat = () => room().cells[st.seats[st.room]];
const tip = (e, t) => { const o = $('#tip'); o.hidden = !t; if (t) { o.textContent = t; o.style.left = Math.min(e.clientX + 12, innerWidth - o.offsetWidth - 8) + 'px'; o.style.top = e.clientY - 34 + 'px'; } };

const X = (m) => 4 + (m - T0) / (T1 - T0) * 352;
function drawDay() {
  const r = room(), a = E.roomRanges(r, st.date);
  $('#ans').innerHTML = a.length ? span(a).map((t) => `<span>${t}</span>`).join('') : '日は入りません';
  $('#ansSub').textContent = a.length ? `${day(st.date)}、${r.name}に直射日光が入る時間帯` : `${day(st.date)}の${r.name}`;
  let p = `M${X(T0)} 62`; for (let m = T0; m <= T1; m += 4) p += `L${X(m).toFixed(1)} ${(62 - 52 * E.windowLit(r, E.sun(st.date, m)).lit).toFixed(1)}`;
  let g = `<line x1="4" x2="356" y1="62" y2="62" stroke="#a9b7ba"/><path d="${p}L${X(T1)} 62Z" fill="#f5c25a"/><path d="${p}" fill="none" stroke="#a85400" stroke-width="1.5"/>`;
  for (let h = 9; h <= 19; h += 2) g += `<text x="${X(h * 60)}" y="78" font-size="11" fill="#566870" text-anchor="${h === 9 ? 'start' : h === 19 ? 'end' : 'middle'}">${h}時</text>`;
  $('#day').innerHTML = g + '<line id="cur" y1="4" y2="66" stroke="#175e6b" stroke-width="2"/>';
}
function drawPlan() { // 窓を左にして描く
  const r = room(), pts = r.poly, f = (p) => [-(p[0] - r.a[0]) * r.n[0] - (p[1] - r.a[1]) * r.n[1], -(p[0] - r.a[0]) * r.t[0] - (p[1] - r.a[1]) * r.t[1]];
  const q = pts.map(f), x0 = Math.min(...q.map((p) => p[0])), x1 = Math.max(...q.map((p) => p[0])), y0 = Math.min(...q.map((p) => p[1])), y1 = Math.max(...q.map((p) => p[1]));
  const d = (a) => 'M' + a.map((p) => f(p).map((v) => v.toFixed(3)).join(' ')).join('L');
  const svg = $('#plan'); svg.setAttribute('viewBox', `${x0 - .5} ${y0 - .3} ${x1 - x0 + .8} ${y1 - y0 + .6}`);
  svg.innerHTML = r.cells.map((c, i) => `<path data-i="${i}" d="${d(c.q)}Z" stroke="#fff" stroke-width=".04"/>`).join('') + `<path d="${d([r.a, r.b])}" stroke="#175e6b" stroke-width=".16" fill="none"/><circle id="me" r=".2" fill="none" stroke="#1b2a30" stroke-width=".1" pointer-events="none"/>`;
}
function drawSeat() {
  const c = seat(), r = room(), k = [(c.c[0] - r.a[0]) * r.n[0] + (c.c[1] - r.a[1]) * r.n[1], (c.c[0] - r.a[0]) * r.t[0] + (c.c[1] - r.a[1]) * r.t[1]];
  $('#me').setAttribute('cx', -k[0]); $('#me').setAttribute('cy', -k[1]);
  const a = E.seatRanges(r, c.c, st.date);
  $('#seat').innerHTML = `<strong>${a.length ? span(a).join('<br>') : '眩しくなりません'}</strong>${a.length ? '選んだ席で、目に直射日光が当たる時間帯。' : '選んだ席の目の高さには日が届きません。'}図の席をクリックすると変えられます。左端の線が窓です。`;
}
let yearJob = 0; const cols = 74, rows = 60;
async function drawYear() {
  const id = ++yearJob, r = room(), y = st.date.slice(0, 4), c = $('#year'), g = c.getContext('2d', { willReadFrequently: true }), W = 672, Hh = 356, x0 = 44;
  g.clearRect(0, 0, 720, 400); g.fillStyle = '#edf1f0'; g.fillRect(x0, 4, W, Hh);
  g.fillStyle = '#566870'; g.font = '21px "Noto Sans CJK JP",sans-serif'; g.textAlign = 'right';
  for (let h = 9; h <= 19; h += 2) g.fillText(h, 36, 4 + Hh * (h - 9) / 10 + (h === 9 ? 16 : 7));
  g.textAlign = 'center'; for (let m = 0; m < 12; m += 1) g.fillText(m + 1 + (m ? '' : '月'), x0 + W * (m + .5) / 12, 392);
  const n = (Date.UTC(+y + 1, 0) - Date.UTC(+y, 0)) / 864e5;
  drawYear.date = (f) => new Date(Date.UTC(+y, 0) + Math.min(n - 1, Math.floor(f * n)) * 864e5).toISOString().slice(0, 10);
  for (let i = 0; i < cols; i++) {
    if (i % 12 === 0) { await new Promise((f) => setTimeout(f)); if (id !== yearJob) return; }
    const d = drawYear.date((i + .5) / cols);
    for (let j = 0; j < rows; j++) { const v = E.windowLit(r, E.sun(d, T0 + (j + .5) * 10)).lit; if (v) { g.fillStyle = ramp(v); g.fillRect(x0 + W * i / cols, 4 + Hh * j / rows, W / cols + .6, Hh / rows + .6); } }
  }
  drawYear.img = g.getImageData(0, 0, 720, 400); mark();
  $('#tbl tbody').innerHTML = Array.from({ length: 12 }, (_, m) => { const d = `${y}-${String(m + 1).padStart(2, '0')}-15`; return `<tr><td>${day(d)}</td><td>${span(E.roomRanges(r, d)).join('、') || 'なし'}</td></tr>`; }).join('');
}
function mark() {
  if (!drawYear.img) return; const g = $('#year').getContext('2d'), y = +st.date.slice(0, 4); g.putImageData(drawYear.img, 0, 0);
  const f = (Date.parse(st.date) - Date.UTC(y, 0)) / (Date.UTC(y + 1, 0) - Date.UTC(y, 0)), x = 44 + 672 * f, t = 4 + 356 * (st.min - T0) / 600;
  g.strokeStyle = '#175e6b'; g.lineWidth = 3; g.beginPath(); g.moveTo(x, 4); g.lineTo(x, 360); g.stroke(); g.beginPath(); g.arc(x, t, 8, 0, 7); g.fillStyle = '#fff'; g.fill(); g.stroke();
}
function tick() {
  const r = room(), s = E.sun(st.date, st.min), w = E.windowLit(r, s);
  $('#time').value = st.min; $('#cur').setAttribute('x1', X(st.min)); $('#cur').setAttribute('x2', X(st.min));
  let k = 0; const lit = r.cells.map((c) => E.pointLit(r, ...c.c, EYE, s)); $('#plan').querySelectorAll('[data-i]').forEach((p, i) => { k += lit[i]; p.setAttribute('fill', lit[i] ? '#f0a62b' : '#dfe6e5'); });
  $('#now').textContent = `${hm(st.min)}　` + (w.lit >= LIT_MIN ? `窓の${Math.round(w.lit * 100)}%に日が当たり、座った目の高さでは部屋の${Math.round(k / lit.length * 100)}%で眩しくなります。` : w.lit > 0 ? '窓の一部にだけ日が当たっています。' : WHY[w.why] + '。') + (s.el > 0 ? `太陽の高さ ${s.el.toFixed(0)}°` : '');
  S.setSun(s, E); mark();
}
function refresh(what) {
  document.querySelectorAll('#rooms button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.r === st.room));
  document.querySelectorAll('.views button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.view === st.view));
  $('#date').value = st.date; $('#src').textContent = `${room().name}の窓位置: ${room().source}`;
  S.view = st.view; S.setRoom(room(), seat().c);
  if (what === 'room') drawPlan();
  drawDay(); drawSeat(); if (what === 'room' || drawYear.y !== st.date.slice(0, 4)) { drawYear.y = st.date.slice(0, 4); drawYear.img = null; drawYear(); }
  if (what !== 'date') S.setView(st.view, E.sun(st.date, st.min));
  tick();
}
const stop = () => { clearInterval(timer); timer = 0; $('#play').textContent = '再生'; };

(async () => {
  const [meta, near, base, far, disp, points] = await Promise.all(['meta.json', 'near.bin', 'base.bin', 'far.bin', 'disp.bin', 'points.bin'].map(get));
  E = new Engine(meta, new Uint16Array(near), new Uint16Array(base), new Uint16Array(far));
  S = new Scene($('#gl'), meta, points, new Uint16Array(disp)); $('#load').remove();
  for (const r of E.rooms) { st.seats[r.id] = Math.floor(r.nv / 2) * r.nu + Math.min(3, r.nu - 1); const b = document.createElement('button'); b.dataset.r = r.id; b.innerHTML = `${r.id}<small>${r.storey}階</small>`; b.onclick = () => { st.room = r.id; refresh('room'); }; $('#rooms').append(b); }
  document.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => { st.view = b.dataset.view; refresh('view'); });
  document.querySelectorAll('[data-d]').forEach((b) => b.onclick = () => { st.date = b.dataset.d === 'today' ? today() : st.date.slice(0, 5) + b.dataset.d; refresh('date'); });
  $('#date').onchange = (e) => { if (e.target.validity.valid) st.date = e.target.value; refresh('date'); };
  $('#time').oninput = (e) => { stop(); st.min = +e.target.value; tick(); };
  $('#play').onclick = () => { if (timer) return stop(); if (st.min >= T1 - 10) st.min = 720; $('#play').textContent = '停止'; timer = setInterval(() => { st.min += 4; if (st.min >= T1) { st.min = T1; stop(); } tick(); }, 60); };
  $('#plan').onclick = (e) => { const i = e.target.dataset.i; if (i === undefined) return; st.seats[st.room] = +i; drawSeat(); if (st.view === 'in') refresh('view'); };
  $('#day').onpointermove = (e) => { const b = e.currentTarget.getBoundingClientRect(), m = Math.min(T1, Math.max(T0, Math.round((T0 + ((e.clientX - b.left) / b.width * 360 - 4) / 352 * 600) / 2) * 2)); tip(e, `${hm(m)}　窓の${Math.round(E.windowLit(room(), E.sun(st.date, m)).lit * 100)}%`); };
  const yp = (e) => { const b = $('#year').getBoundingClientRect(), fx = ((e.clientX - b.left) / b.width * 720 - 44) / 672, fy = ((e.clientY - b.top) / b.height * 400 - 4) / 356; return fx < 0 || fx >= 1 || fy < 0 || fy > 1 ? null : [drawYear.date(fx), Math.round((T0 + fy * 600) / 2) * 2]; };
  $('#year').onpointermove = (e) => { const v = yp(e); tip(e, v && `${day(v[0])} ${hm(v[1])}　窓の${Math.round(E.windowLit(room(), E.sun(...v)).lit * 100)}%`); };
  $('#year').onclick = (e) => { const v = yp(e); if (v) { stop();[st.date, st.min] = v; refresh('date'); } };
  $('#day').onpointerleave = $('#year').onpointerleave = (e) => tip(e);
  refresh('room');
})().catch((e) => { console.error(e); const l = $('#load') || $('.views'); l.textContent = 'データを読み込めませんでした。tools/build_data.py で public/data を作成してください。'; });
