import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EYE } from './engine.js';
const V = (e, n, z) => new THREE.Vector3(e, z, -n); // x=東, y=上, z=南

export class Scene {
  constructor(canvas, meta, points, disp) {
    this.meta = meta; this.canvas = canvas; this.view = 'out';
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(50, 1, .1, 3000);
    this.ctl = new OrbitControls(this.cam, canvas); this.ctl.addEventListener('change', () => this.draw());
    const n = meta.points.n, pos = new Uint16Array(points, 0, n * 3), col = new Uint8Array(points, n * 6, n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    const h = new Float32Array(disp.length); for (let i = 0; i < h.length; i++) h[i] = disp[i] / 100 + 200;
    const D = meta.disp, tex = new THREE.DataTexture(h, D.w, D.h, THREE.RedFormat, THREE.FloatType); tex.needsUpdate = true;
    this.u = { off: { value: new THREE.Vector3(...meta.points.off) }, sc: { value: meta.points.scale }, H: { value: tex }, box: { value: new THREE.Vector4(D.x0, D.y0, D.w, D.h) }, hmax: { value: D.max },
      sun: { value: new THREE.Vector3(0, 0, 1) }, day: { value: 1 }, px: { value: 1 }, clip: { value: 0 }, wa: { value: new THREE.Vector2() }, wn: { value: new THREE.Vector2() } };
    const mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: `
      uniform vec3 off, sun; uniform float sc, hmax, day, px, clip; uniform sampler2D H; uniform vec4 box; uniform vec2 wa, wn;
      attribute vec3 color; varying vec3 c;
      void main(){
        vec3 p = position*sc+off; float lit = day;
        if (day > 0.) { float d = 1.5; vec2 k = normalize(sun.xy); float m = sun.z/length(sun.xy);
          for (int i=0;i<90;i++){ float z = p.z+.35+d*m; if (z>hmax) break; vec2 q = p.xy+k*d-box.xy;
            if (q.x<0.||q.y<0.||q.x>=box.z||q.y>=box.w) break;
            if (z < texelFetch(H, ivec2(q), 0).r) { lit = 0.; break; } d += max(.9, d*.03); } }
        vec3 b = pow(color, vec3(.72))*1.12;
        c = mix(b*vec3(.30,.38,.50), b*vec3(1.12,1.04,.90), lit);
        vec4 mv = viewMatrix*vec4(p.x, p.z, -p.y, 1.); gl_Position = projectionMatrix*mv;
        gl_PointSize = clamp(px*.42/-mv.z, 1.4, 9.);
        if (clip>.5 && dot(p.xy-wa, wn) < .6) gl_Position = vec4(2.,2.,2.,1.);
      }`, fragmentShader: 'varying vec3 c; void main(){ gl_FragColor = vec4(c,1.); }' });
    const pts = new THREE.Points(g, mat); pts.frustumCulled = false; this.scene.add(pts);
    // 点の隙間を埋める下地。DSM をそのまま面にする
    const sg = new THREE.PlaneGeometry(1, 1, D.w - 1, D.h - 1), sp = sg.attributes.position;
    for (let j = 0; j < D.h; j++) for (let i = 0; i < D.w; i++) sp.setXYZ(j * D.w + i, D.x0 + i + .5, h[j * D.w + i] - .35, -(D.y0 + j + .5));
    this.base = new THREE.Mesh(sg, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: this.u, vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 p; uniform float day; void main(){
        vec3 n = normalize(cross(dFdx(p), dFdy(p))); gl_FragColor = vec4(mix(vec3(.13,.18,.22), vec3(.36,.38,.37), .25+.75*abs(n.y)) * (.6+.4*day), 1.); }` }));
    this.base.frustumCulled = false; this.scene.add(this.base);
    // 席からの視点では DSM の面だと街路樹が錐形になるため、平らな地面だけを敷く
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#4c5557' })); this.floor.position.y = meta.ground - .12; this.scene.add(this.floor);
    this.roomG = new THREE.Group(); this.beam = new THREE.Group(); this.scene.add(this.roomG, this.beam);
    this.sunBall = new THREE.Mesh(new THREE.SphereGeometry(7, 24, 16), new THREE.MeshBasicMaterial({ color: '#ffd35a' })); this.scene.add(this.sunBall);
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement); this.resize();
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement; if (!w || !h) return;
    this.gl.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    this.u.px.value = h * this.gl.getPixelRatio() / (2 * Math.tan(this.cam.fov * Math.PI / 360)); this.draw();
  }
  draw() { if (this.q) return; this.q = requestAnimationFrame(() => { this.q = 0; this.gl.render(this.scene, this.cam); }); }
  setRoom(r, seat) {
    this.room = r; this.seat = seat; const inside = this.view === 'in';
    this.roomG.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); this.roomG.clear();
    this.base.visible = !inside; this.floor.visible = inside;
    this.u.clip.value = +inside; this.u.wa.value.set(...r.a); this.u.wn.value.set(...r.n);
    const F = r.floor, P = r.poly, top = F + r.head + .05;
    const quad = (a, b, c, d, m, uv) => { const g = new THREE.BufferGeometry().setFromPoints([a, b, c, d]); g.setIndex([0, 1, 2, 0, 2, 3]); if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); const o = new THREE.Mesh(g, m); this.roomG.add(o); return o; };
    const mat = (color, opacity) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: !inside, opacity: inside ? 1 : opacity, depthTest: inside, depthWrite: inside });
    const w = this.fw = r.nu * 3, h = this.fh = r.nv * 3; this.fbuf = new Uint8Array(w * h * 4); this.ftex?.dispose(); this.ftex = new THREE.DataTexture(this.fbuf, w, h); this.ftex.magFilter = THREE.LinearFilter; this.ftex.colorSpace = THREE.SRGBColorSpace;
    const fm = mat('#ffffff', .95); fm.map = this.ftex;
    quad(...P.map((p) => V(...p, F + .01)), fm, true).renderOrder = 2;
    if (inside) {
      quad(...P.map((p) => V(...p, top)), mat('#dfe3e1'));
      [[0, 1, '#cfd5d3'], [1, 2, '#c3cac8'], [2, 3, '#d5dad8']].forEach(([a, b, c]) => quad(V(...P[a], F), V(...P[b], F), V(...P[b], top), V(...P[a], top), mat(c)));
      for (const [a, b] of [[P[0], r.a], [r.b, P[3]]]) quad(V(...a, F), V(...b, F), V(...b, top), V(...a, top), mat('#d9dedc'));
      const k = Math.round(r.len / 1.45);
      for (let i = 0; i <= k; i++) { const q = (o) => [r.a[0] + r.t[0] * (r.len * i / k + o), r.a[1] + r.t[1] * (r.len * i / k + o)]; quad(V(...q(-.03), F), V(...q(.03), F), V(...q(.03), top), V(...q(-.03), top), mat('#7c898c')); }
    } else {
      const L = []; for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; L.push(V(...a, F), V(...b, F), V(...a, top), V(...b, top), V(...a, F), V(...a, top)); }
      const l = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(L), new THREE.LineBasicMaterial({ color: '#9fe8f2', depthTest: false, transparent: true })); l.renderOrder = 4; this.roomG.add(l);
      quad(V(...r.a, F + r.sill), V(...r.b, F + r.sill), V(...r.b, F + r.head), V(...r.a, F + r.head), mat('#9fe8f2', .35)).renderOrder = 3;
    }
    this.draw();
  }
  setSun(s, engine) {
    const r = this.room, up = s.el > 0 && s.el > engine.ridge(s.az);
    this.u.sun.value.set(...s.dir); this.u.day.value = up ? 1 : 0;
    this.scene.background = new THREE.Color(s.el < 0 ? '#17252c' : '#3d5a68').lerp(new THREE.Color('#a9c9d6'), Math.min(1, Math.max(0, s.el / 25)));
    const c = V(...r.a, r.floor); this.sunBall.position.copy(c).add(V(...s.dir).multiplyScalar(this.view === 'in' ? 900 : 260)); this.sunBall.scale.setScalar(this.view === 'in' ? 1.6 : 1); this.sunBall.visible = up;
    // 床の日だまり
    const { fw: w, fh: h, fbuf: b } = this, [p0, p1, p2, p3] = r.poly;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const u = (i + .5) / w, v = (j + .5) / h, k = (j * w + i) * 4, g = (n) => (p0[n] * (1 - u) + p1[n] * u) * (1 - v) + (p3[n] * (1 - u) + p2[n] * u) * v;
      const on = engine.pointLit(r, g(0), g(1), 0, s); b.set(on ? [255, 214, 110, 255] : [143, 112, 78, 255], k);
    }
    this.ftex.needsUpdate = true;
    this.beam.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); this.beam.clear();
    if (this.view !== 'in' && s.el > 0 && s.dir[0] * r.n[0] + s.dir[1] * r.n[1] > .02) {
      const L = []; for (const p of r.samples) if (!engine.blocked(...p, s)) {
        const a = V(...p); L.push(a, a.clone().add(V(...s.dir).multiplyScalar(45)));
      }
      const m = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(L), new THREE.LineBasicMaterial({ color: '#ffd35a', transparent: true, opacity: .75, depthTest: false })); m.renderOrder = 5; this.beam.add(m);
    }
    this.draw();
  }
  setView(v, s) {
    this.view = v; const r = this.room, c = [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2], n = r.n;
    this.ctl.enableZoom = this.ctl.enablePan = v !== 'in'; this.ctl.rotateSpeed = v === 'in' ? -.35 : 1; this.cam.fov = v === 'in' ? 72 : 50; this.ctl.maxPolarAngle = v === 'in' ? Math.PI : 1.5;
    if (v === 'in') {
      const e = V(...this.seat, r.floor + EYE), f = r.n[0] * s.dir[0] + r.n[1] * s.dir[1] > .2 && s.el > 0 ? V(s.dir[0], s.dir[1], s.dir[2] * .7) : V(...n, .05);
      this.cam.position.copy(e); this.ctl.target.copy(e).add(f.normalize().multiplyScalar(.1));
    } else if (v === 'top') { this.cam.position.copy(V(c[0], c[1] - 1, r.floor + 120)); this.ctl.target.copy(V(...c, r.floor)); }
    else { this.cam.position.copy(V(c[0] + n[0] * 36 + r.t[0] * 16, c[1] + n[1] * 36 + r.t[1] * 16, r.floor + 40)); this.ctl.target.copy(V(c[0] + n[0] * 5, c[1] + n[1] * 5, r.floor + 3)); }
    this.ctl.update(); this.resize();
  }
}
