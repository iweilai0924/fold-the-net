import * as THREE from 'three';
import { RoomEnvironment } from './vendor/three/RoomEnvironment.js';
import { FilesetResolver, HandLandmarker } from './vendor/mp/vision_bundle.mjs';
import { Camera2D, HandMask, HandShadow, Confetti, touchShade, setTouch } from './ar.js?v=4';

const CFG = {
  vfov: 42,                                        // 估計的鏡頭視角（度）：橫的畫面，上下看得到多少
  far: .5,                                         // 還沒放到手上時，展開圖浮在鏡頭前多遠（公尺）
  edge: { cube: .066, tetra: .094 }, palmEdge: { cube: .042, tetra: .06 },    // 邊長（公尺）：浮著的時候、在手上的時候
  magnet: 8, finish: 26,                           // 用滑鼠：差幾度以內自動吸到定位（捏著時、放開時）
  handMagnet: 16, handFinish: .4, unlock: 25,      // 用手捏比較不準，放寬：折過四成放開就算折好（打開時反過來，要打開四成）；已經折好的面要拉開 25 度以上才會打開
  lean: .45,                                       // 只剩最後一面時，它自己先彎過來多少（1＝完全折好）
  gripFull: .62,                                   // 握到幾成就完全折好（不用握到底，才看得到它合起來）
  paper: ['#379c39', '#f0e900', '#fce8cf', '#8dc556'], ink: '#3c3c3c',        // 數感的標準色與輔助色；相對的面同色
  catchMs: 220, lostMs: 1100, lostHeldMs: 2600,    // 手打開多久接住；手不見多久放掉（另一隻手正在折的時候等久一點）
  curlStart: .3, curlEnd: .66,                     // 手指彎到什麼程度開始折、完全折好
};
const HAND = { fingerStraight: .88, fingerCurled: .8, pinchOn: .34, pinchOff: .55, matchDist: .45, handMinCutoff: 2, handBeta: 12, grabOnMs: 40, grabOffMs: 110, handKeepMs: 300, holdGraceMs: 700, lostAfterMs: 120 };
const $ = id => document.getElementById(id), DEG = 180 / Math.PI, clamp = THREE.MathUtils.clamp, UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0), V = a => new THREE.Vector3(...a);
const say = t => { if (t) $('msg').textContent = t; $('msg').classList.toggle('off', !t); };
const near = (a, b, dt, rate) => a + (b - a) * (1 - Math.exp(-dt * rate)), ease = k => k * k * (3 - 2 * k);
const phone = matchMedia('(pointer:coarse)').matches;

// ---- 3D 場景（鏡頭在原點，看向 −z，單位公尺）----
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(CFG.vfov, 1, .02, 10);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .38;
const sun = new THREE.DirectionalLight(0xffffff, 1.2), SUN = new THREE.Vector3(-.12, .36, .34); scene.add(sun, sun.target); sun.castShadow = true; sun.shadow.mapSize.setScalar(768); sun.shadow.radius = 7;
Object.assign(sun.shadow.camera, { left: -.2, right: .2, top: .2, bottom: -.2, near: .05, far: 1.2 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .0012;
const obj = new THREE.Group(); obj.position.z = -CFG.far; scene.add(obj);
const cam2d = new Camera2D(scene), hm = new HandMask(cam2d), shapes = hm.hands, front = hm.front.value, shade = new HandShadow(scene, hm), confetti = new Confetti(scene, CFG.paper); scene.add(hm.over);
// 接到手上時的一圈波紋
const ring = new THREE.Mesh(new THREE.RingGeometry(.93, 1, 64), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide })); ring.visible = false; ring.userData.t = 9; scene.add(ring);

// ---- 展開圖 ----
// ang：現在的角度；goal：要去的角度；vel：轉動的速度。紙像有彈性，會晃一下再停
let net, ang = [], goal = [], vel = [], meshes = [], which = { cube: 0, tetra: 0 }, auto = null, done = false, doneAt = 0, party = false, everFolded = false, everFist = false;
const view = { ...Nets.VIEW }, goalView = { ...Nets.VIEW }, off = new THREE.Vector3(), spin = { yaw: 0, v: 0 }; let edge = CFG.edge.cube, hop = 0, wide = [1, 1], folded = 0, lean = 0, flatC = new THREE.Vector3();

const grain = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), d = g.createImageData(256, 256); for (let i = 0; i < d.data.length; i += 4) { const v = 118 + Math.random() * 20; d.data.set([v, v, v, 255], i); } g.putImageData(d, 0, 0); g.globalAlpha = .1; for (let i = 0; i < 260; i++) { g.strokeStyle = i % 2 ? '#fff' : '#000'; g.beginPath(); const x = Math.random() * 256, y = Math.random() * 256, a = Math.random() * 6.3; g.moveTo(x, y); g.quadraticCurveTo(x + 9 * Math.cos(a), y + 9 * Math.sin(a), x + 18 * Math.cos(a + .5), y + 18 * Math.sin(a + .5)); g.stroke(); } return c; })();   // 紙的纖維
const side = new THREE.MeshStandardMaterial({ color: '#efe9dd', roughness: .95, side: THREE.DoubleSide });
function paper(F) {                                 // 一個面：有厚度的紙板；摺線畫虛線，外框畫實線
  const xs = F.poly.map(p => p[0]), zs = F.poly.map(p => p[2]), x0 = Math.min(...xs), z0 = Math.min(...zs), S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), at = p => [(p[0] - x0) * S, (p[2] - z0) * S]; g.fillStyle = CFG.paper[F.color]; g.fillRect(0, 0, S, S); g.globalCompositeOperation = 'overlay'; g.drawImage(grain, 0, 0, S, S); g.globalCompositeOperation = 'source-over'; g.strokeStyle = CFG.ink; g.lineCap = 'butt';
  for (const e of F.edges) { g.setLineDash(e.fold ? [S / 17, S / 17] : []); g.lineWidth = e.fold ? 11 : 16; g.beginPath(); g.moveTo(...at(e.a)); g.lineTo(...at(e.b)); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const T = -.012, n = F.poly.length, pos = [], uv = [], put = (p, y) => { pos.push(p[0], y, p[2]); uv.push(p[0] - x0, 1 - (p[2] - z0)); };
  for (const y of [0, T]) for (let i = 1; i < n - 1; i++) for (const k of [0, i, i + 1]) put(F.poly[k], y); const top = pos.length / 3;
  for (let i = 0; i < n; i++) { const a = F.poly[i], b = F.poly[(i + 1) % n]; put(a, 0); put(b, 0); put(b, T); put(a, 0); put(b, T); put(a, T); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.addGroup(0, top, 0); geo.addGroup(top, pos.length / 3 - top, 1); geo.computeVertexNormals();
  const mat = touchShade(new THREE.MeshStandardMaterial({ map: t, roughness: .92, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0 })), m = new THREE.Mesh(geo, [mat, side]); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData = { flash: 0, hot: 0, drag: 0, last: null }; return m;
}
function load(kind, i) {
  meshes.forEach(m => { m.geometry.dispose(); m.material[0].map.dispose(); m.material[0].dispose(); m.removeFromParent(); }); holds.clear(); auto = null; done = party = false; grip = 'wait'; last = null; left = 0;
  net = Nets.build(kind, i); which[kind] = i; ang = net.faces.map(() => 0); goal = [...ang]; vel = [...ang]; meshes = net.faces.map((F, f) => { const m = paper(F); m.userData.f = f; obj.add(m); return m; });
  Object.assign(goalView, Nets.VIEW); view.yaw = Nets.VIEW.yaw + Math.atan2(Math.sin(view.yaw - Nets.VIEW.yaw), Math.cos(view.yaw - Nets.VIEW.yaw)); hop = 1; flatC = centre(ang); if (!anchor) off.copy(flatC);
  const q = new THREE.Quaternion().setFromAxisAngle(RIGHT, Nets.VIEW.elev).multiply(new THREE.Quaternion().setFromAxisAngle(UP, Nets.VIEW.yaw)), b = new THREE.Box3(); net.faces.forEach(F => F.poly.forEach(p => b.expandByPoint(V(p).applyQuaternion(q)))); wide = [b.max.x - b.min.x, b.max.y - b.min.y];
  for (const k of ['cube', 'tetra']) $(k).classList.toggle('now', k === kind); $('next').textContent = `換一種 ${i + 1}/${Nets.SOLIDS[kind].nets.length}`;
}
const at = (f, p, a = ang) => V(Nets.place(net, a, f, p));
const centre = a => { const b = new THREE.Box3(); net.faces.forEach((F, f) => F.poly.forEach(p => b.expandByPoint(at(f, p, a)))); return b.getCenter(new THREE.Vector3()); };
function shape() {                                  // 把每一面擺到折好的位置
  meshes.forEach((m, f) => { const o = at(f, [0, 0, 0]), x = at(f, [1, 0, 0]).sub(o), y = at(f, [0, 1, 0]).sub(o), z = at(f, [0, 0, 1]).sub(o); m.matrix.makeBasis(x, y, z).setPosition(o); m.matrixWorldNeedsUpdate = true; });
}
const project = v => { const p = v.clone().project(camera); return [(p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight]; };   // 畫面座標（鏡像之前）
const onScreen = (f, p, a) => project(obj.localToWorld(at(f, p, a)));
function fit() {                                    // 邊長：手機螢幕窄，縮到整張展開圖都看得到
  const h = 2 * Math.tan(camera.fov * Math.PI / 360) * CFG.far, [x, y] = done ? [1.9, 1.9] : wide; return Math.min(CFG.edge[net.kind], .84 * h * camera.aspect / x, .56 * h / y);
}
const cellPx = () => innerHeight / 2 / Math.tan(camera.fov * Math.PI / 360) / -obj.position.z * edge;

// ---- 捏：面會沿著摺線轉；捏在中間那一面或旁邊的空白處，整個會跟著轉 ----
const ray = new THREE.Raycaster(), holds = new Map();
function hit(x, y) { ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), camera); const h = ray.intersectObjects(meshes, false)[0]; return h ? { f: h.object.userData.f, g: h.object.worldToLocal(h.point.clone()).setY(0).toArray() } : null; }
function pick(x, y, loose) {                        // 沒捏準也沒關係，附近的面也算；用手捏的時候放得更寬
  const h = hit(x, y); if (loose && !done) {          // 用手捏：還沒折好的面比較容易捏到；正正捏在折好的面或中間那一面上，才算捏那一面
    const rest = net.order.filter(f => goal[f] !== net.max), only = rest.length === 1, far = f => { const q = onScreen(f, net.faces[f].c); return Math.hypot(q[0] - x, q[1] - y) / cellPx(); };
    let b = null, d = h && !rest.includes(h.f) ? far(h.f) + (only ? .3 : .2) : only ? 1.5 : .8; if (h && rest.includes(h.f)) return h; rest.forEach(f => { const e = far(f); if (e < d) { d = e; b = { f, g: net.faces[f].c }; } }); if (b) return b; if (h) return h;
  }
  if (h && !(loose && h.f === net.base)) return h; const R = innerHeight / 810;
  for (const r of loose ? [14, 28] : [14, 30]) for (let k = 0; k < 8; k++) { const q = hit(x + r * R * Math.cos(k * Math.PI / 4), y + r * R * Math.sin(k * Math.PI / 4)); if (q && !(loose && q.f === net.base)) return q; }
  if (h) return h; if (!loose) return null;
  let best = null, d = cellPx() * .95; net.order.forEach(f => { const q = onScreen(f, net.faces[f].c), e = Math.hypot(q[0] - x, q[1] - y); if (e < d) { d = e; best = { f, g: net.faces[f].c }; } }); return best;
}
function near2(x, y) { const c = project(obj.localToWorld(off.clone())), r = Math.max(...net.faces.flatMap((F, f) => F.poly.map(p => { const q = onScreen(f, p); return Math.hypot(q[0] - c[0], q[1] - c[1]); }))); return Math.hypot(x - c[0], y - c[1]) < r * 1.35; }
function grab(id, x, y, fist, loose) {
  if (loose && performance.now() - shutAt < 700) return; let h = pick(x, y, loose); const taken = [...holds.values()].map(o => o.f);
  if (h && loose && taken.includes(h.f)) { const o = net.order.filter(f => !taken.includes(f)).map(f => { const q = onScreen(f, net.faces[f].c); return [Math.hypot(q[0] - x, q[1] - y), f]; }).sort((a, b) => a[0] - b[0])[0]; h = o && o[0] < cellPx() ? { f: o[1], g: net.faces[o[1]].c } : null; }      // 兩隻手捏在同一個地方：第二隻改捏旁邊的面
  if (h && loose && last?.lean && h.f === last.f) { shutLast(); return; }
  if (h && h.f !== net.base && ![...holds.values()].some(o => o.f === h.f)) {
    if (auto) stopAuto(); if (grip === 'fold' || grip === 'open') grip = 'wait'; const g = Nets.lever(net, h.f, loose ? net.faces[h.f].c : h.g), p = onScreen(h.f, g), t = ang[h.f];      // 用手捏的位置本來就不準，一律當作捏在面的中間
    holds.set(id, { f: h.f, g, dx: p[0] - x, dy: p[1] - y, x, y, dir: t < .02 ? 1 : t > net.max - .02 ? -1 : 0, mark: t, loose, lock: loose && goal[h.f] === net.max, t0: goal[h.f], ox: x, oy: y });
    if (loose) { const o = holds.get(id), q = onScreen(h.f, net.faces[h.f].c, held(h.f, o.t0)); o.ox -= q[0]; o.oy -= q[1]; }
  } else if (!fist && !auto && (h || near2(x, y))) holds.set(id, { f: -1, x, y, t: performance.now() });
}
const held = (f, t) => { const a = [...ang]; a[f] = t; return a; };
// 用手折：看手從捏住的地方移動了多少，不看手在哪裡。因為斜著看時，一個面攤平和折起來在畫面上可能是同一個位置，看位置就怎麼拉都不會動
function pull(h, x, y) {
  const c = net.faces[h.f].c, u = cellPx(), s = onScreen(h.f, c, held(h.f, h.t0)), a = onScreen(h.f, c, held(h.f, 0)), b = onScreen(h.f, c, held(h.f, net.max)), dx = (x - h.ox - s[0]) / u, dy = (y - h.oy - s[1]) / u;
  const vx = (b[0] - a[0]) / u, vy = (b[1] - a[1]) / u, L = Math.hypot(vx, vy), clear = THREE.MathUtils.smoothstep(L, .2, .5), along = L > 1e-4 ? (dx * vx + dy * vy) / L : 0, any = Math.max(0, Math.hypot(dx, dy) - .08) * (h.t0 > net.max / 2 ? -1 : 1);       // 折的方向看得清楚就算順著那個方向的量；看不清楚就往哪邊拉都算
  return clamp(h.t0 + net.max * (clear * along + (1 - clear) * any) / Math.max(.68 * L, .38), 0, net.max);
}
function drag(id, x, y, now = performance.now()) {
  const h = holds.get(id); if (!h) return;
  if (h.f < 0) { const dx = (x - h.x) * .008, dt = Math.max(.008, (now - h.t) / 1000); if (anchor) spin.yaw += dx; else { goalView.yaw += dx; view.yaw = goalView.yaw; goalView.elev = clamp(goalView.elev + (y - h.y) * .008, .08, 1.53); view.elev = goalView.elev; } if (dx || dt > .05) spin.v = near(spin.v, dx / dt, dt, 14); h.x = x; h.y = y; h.t = now; return; }
  if (h.stuck) return; h.x = x; h.y = y; const px = x + h.dx, py = y + h.dy, u = cellPx(), a = [...ang];
  const want = h.loose ? pull(h, x, y) : Nets.solve(goal[h.f], h.dir, net.max, t => { a[h.f] = t; const q = onScreen(h.f, h.g, a); return ((q[0] - px) ** 2 + (q[1] - py) ** 2) / u / u; }), M = (h.loose ? CFG.handMagnet : CFG.magnet) / DEG; if (h.lock) { if (want > net.max - CFG.unlock / DEG) return; h.lock = false; }
  const t = want > net.max - M ? net.max : want < M * .6 ? 0 : want; if (Math.abs(t - h.mark) > .05) { h.dir = Math.sign(t - h.mark); h.mark = t; } goal[h.f] = t; if (t > .5) everFolded = true;
  if (h.loose && (t === net.max ? h.t0 < net.max : t === 0 && h.t0 === net.max)) h.stuck = true;      // 用手折到底就卡住，放手離開時才不會又被帶回去；要再動就重新捏一次
}
function release(id) {
  const h = holds.get(id); holds.delete(id); if (!h || h.f < 0) return;
  const need = last?.lean && last.f === h.f ? .3 : h.loose ? (h.t0 > net.max / 2 ? 1 - CFG.handFinish : CFG.handFinish) : 1 - CFG.finish / DEG / net.max;
  if (goal[h.f] > net.max * need) goal[h.f] = net.max; else if (goal[h.f] < CFG.finish / DEG) goal[h.f] = 0;
}
// 只剩最後一面：它先自己彎過來，像盒蓋一樣開著，捏一下（或碰到、或點一下）就合起來。
// 如果是把折好的打開一面，就不要動它，不然一打開又合回去
let last = null, left = 0, shutAt = -1e9;
const shutLast = () => { goal[last.f] = net.max; last = null; shutAt = performance.now(); everFolded = true; };
function lastOne(now) {
  const rest = net.order.filter(f => goal[f] !== net.max), n = rest.length, was = left; left = n;
  if (last && (n !== 1 || rest[0] !== last.f)) { if (n > 1 && last.lean && goal[last.f] === net.max * CFG.lean) goal[last.f] = 0; last = null; }
  if (n !== 1 || auto || grip === 'fold' || grip === 'open' || net.order.length < 3) return; last ??= { f: rest[0], t: now, lean: was > 1, armed: false, touch: 0 }; if (!last.lean) return;
  if ([...holds.values()].some(h => h.f >= 0)) { last.t = now; return; } if (goal[last.f] < net.max * CFG.lean) goal[last.f] = net.max * CFG.lean;
  const mids = net.order.map(f => [f, onScreen(f, net.faces[f].c)]), pts = tips.flatMap(p => [[p.x, p.y], p.poke ?? [p.x, p.y]]).map(p => mids.map(([f, q]) => [Math.hypot(p[0] - q[0], p[1] - q[1]) / cellPx(), f]).sort((a, b) => a[0] - b[0]));
  const d = Math.min(9, ...pts.filter(p => p[0][1] === last.f).map(p => p[0][0]));       // 手指要離最後一面最近才算碰到它，伸手去拉別的面不算
  if (d > 1.1 || now - last.t > 900) last.armed = true; if (last.armed && d < .75 && now - last.t > 350) { last.touch ||= now; if (now - last.touch > 100) shutLast(); } else last.touch = 0;
}
const stopAuto = () => { goal = [...ang]; auto = null; };
function play(dir) { holds.clear(); grip = 'wait'; auto = { dir, t: 0, from: [...ang], order: dir > 0 ? net.order : [...net.order].reverse() }; if (dir < 0) { done = party = false; reset(); } }
const reset = () => { Object.assign(goalView, Nets.VIEW); const T = 2 * Math.PI; goalView.yaw += Math.round((view.yaw - goalView.yaw) / T) * T; };

$('cube').onclick = () => load('cube', which.cube); $('tetra').onclick = () => load('tetra', which.tetra);
$('next').onclick = () => load(net.kind, (net.i + 1) % Nets.SOLIDS[net.kind].nets.length);
$('fold').onclick = () => play(1); $('flat').onclick = () => play(-1);
let mirror = true, hoverMouse = -1; const X = x => mirror ? innerWidth - x : x;
{ const st = $('stage'), id = e => 'p' + e.pointerId;      // 滑鼠、觸控螢幕也能折；觸控時兩根手指可以各拉一個面
  st.onpointerdown = e => { st.setPointerCapture(e.pointerId); grab(id(e), X(e.clientX), e.clientY, false, e.pointerType !== 'mouse' && !!anchor); };
  st.onpointermove = e => { drag(id(e), X(e.clientX), e.clientY); if (e.pointerType !== 'mouse') return; const h = pick(X(e.clientX), e.clientY); hoverMouse = h ? h.f : -1; st.classList.toggle('hot', !!h); };
  st.onpointerup = st.onpointercancel = e => release(id(e)); }

// ---- 手 ----
let hands, src, W = 1280, H = 720, lastVideoT = -1, tips = [], camError = '', seen = 0, cost = 0;
// anchor：托著紙的那隻手。grip：這隻手握拳折紙的進度（wait 等手張開、idle 可以開始、fold 正在折、shut 折好了還沒張開、open 正在攤開）
let anchor = null, grip = 'idle', from = null, blend = 1, blendT = .45, curl = 0;
const track = HT.createTracker(HAND), was = new Map(), fpx = () => Math.max(W, H * 16 / 9) / 2 / (Math.tan(CFG.vfov * Math.PI / 360) * 16 / 9);
const toScreen = (x, y) => { const k = Math.max(innerWidth / W, innerHeight / H); return [innerWidth / 2 + (x * H - W / 2) * k, innerHeight / 2 + (y * H - H / 2) * k]; };
const dirs = lm => i => [(lm[i].x - .5) * W / fpx(), -(lm[i].y - .5) * H / fpx(), -1];
const start = sec => { from = { p: mid.clone(), q: obj.quaternion.clone(), e: edge }; blend = 0; blendT = sec; };
const palmQ = (up, dir) => { const n = V(up), f = V(dir); f.addScaledVector(n, -f.dot(n)).normalize(); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(n, f), n, f)); };
function bend(w) {                                  // 手指彎的程度：張開約 0.1～0.26，半握約 0.4～0.55，握拳約 0.77。只看手指本身的形狀，手轉到哪個方向都不會誤判；取中間兩根，一根認錯也不影響
  const d = (a, b) => Math.hypot(w[a].x - w[b].x, w[a].y - w[b].y, w[a].z - w[b].z), r = [5, 9, 13, 17].map(m => d(m, m + 3) / Math.max(d(m, m + 1) + d(m + 1, m + 2) + d(m + 2, m + 3), 1e-6)).sort((a, b) => a - b); return Math.sqrt(Math.max(0, 1 - (r[1] + r[2]) / 2));
}
function catchIt(hd, P, now) {                      // 展開圖落到這隻手上
  hd.helper = false; anchor = { id: hd.id, f: new Palm.Lock(), up: P.up, t: now, base: hd.bend, yaw: 0, bend: new Palm.Euro(1.3, 2.5) }; hold(P, now); start(.5); spin.yaw = spin.v = 0; grip = 'wait'; curl = 0;
  const r = RIGHT.clone().applyQuaternion(anchor.q.clone().invert()); anchor.yaw = Math.atan2(-r.z, r.x) + .18; ring.userData.t = 0; hop = 1;      // 接住時，展開圖的橫向對齊畫面的橫向，之後就固定在手上
}
function hold(P, now) { anchor.raw = P.pos; const s = anchor.f.push(P, now, [...holds.values()].some(h => h.f >= 0)); anchor.pos = V(s.pos); anchor.q = palmQ(s.up, s.dir); anchor.up = P.up; anchor.t = now; }
function detect(now) {
  if (!hands || !src || src.readyState < 2 || src.currentTime === lastVideoT) return false; lastVideoT = src.currentTime;
  const t0 = performance.now(), cv = cam2d.grab(src, W, H), r = hands.detectForVideo(cv, now); cost = cost ? cost * .95 + (performance.now() - t0) * .05 : performance.now() - t0; const lit = cam2d.read(now); if (lit) relight();
  let ds = r.landmarks.map((lm, i) => { return { lm, wl: r.worldLandmarks[i], s: Math.hypot((lm[0].x - lm[9].x) * W, (lm[0].y - lm[9].y) * H) }; });
  const same = (a, b) => a.lm.reduce((t, q, k) => t + Math.hypot((q.x - b.lm[k].x) * W, (q.y - b.lm[k].y) * H), 0) / 21 < .3 * Math.max(a.s, b.s);
  ds = ds.filter((d, i) => !ds.some((o, j) => j < i && same(o, d)));                 // 同一隻手有時會被認成兩隻：21 個點幾乎都疊在一起才算。不能只看手掌近不近，不然另一隻手伸到手掌上方時會被丟掉
  track.update(ds.map(d => ({
    x: (d.lm[4].x + d.lm[8].x) / 2 * W / H, y: (d.lm[4].y + d.lm[8].y) / 2,               // 拇指尖和食指尖的中間
    classify: () => { const g = HT.classify(d.wl, d.lm, W, H, false, HAND); d.g = g; return { ...g, closed: g.pinch < HAND.pinchOn ? true : g.pinch > HAND.pinchOff ? false : null }; },
  })), now);
  if (ds.length) seen = now;
  ds.forEach(d => { d.hd = track.hands.find(h => Math.abs(h.rx - (d.lm[4].x + d.lm[8].x) / 2 * W / H) + Math.abs(h.ry - (d.lm[4].y + d.lm[8].y) / 2) < 1e-9); d.P = Palm.solve(d.lm, d.wl, W, H, fpx(), d.hd?.up ?? null); if (d.hd && d.P) { d.hd.up = d.P.up; d.hd.bend = bend(d.wl); d.hd.poke = [d.lm[8].x * W / H, d.lm[8].y]; } });
  ds = ds.filter(d => d.hd && d.P);
  // 托著紙的手換了編號（追丟又回來）：離原來的位置夠近就當成同一隻。捏過紙的那隻不算，不然紙會跳到另一隻手上。模型偶爾會有一格把同一隻手認成兩隻、再丟掉舊的，所以剛出現的手也要算
  if (anchor && !ds.some(d => d.hd.id === anchor.id)) { const d = ds.filter(d => !holds.has(d.hd.id) && !d.hd.helper && (d.hd.born > anchor.t - 400 || d.g.pose === 'open')).map(d => [V(d.P.pos).distanceTo(anchor.pos), d]).sort((a, b) => a[0] - b[0])[0]; if (d && d[0] < .1) { anchor.id = d[1].hd.id; } }
  if (!anchor && ![...holds.keys()].some(k => k[0] === 'h')) for (const d of ds) { if (d.hd.down || d.g.pose !== 'open') { d.hd.openAt = null; continue; } d.hd.openAt ??= now; if (now - d.hd.openAt > CFG.catchMs) { holds.clear(); catchIt(d.hd, d.P, now); break; } }
  let g = 1; const w = [0, 0], used = new Set();
  for (const d of ds) {
    const mine = anchor && d.hd.id === anchor.id, i = mine ? 0 : g ? g-- : 0, G = shapes[i]; if (used.has(G)) continue; used.add(G); G.t = now;
    if (mine) { if (now - anchor.t > 250) start(.22); hold(d.P, now); squeeze(anchor.bend.step(d.hd.bend, now), now); w[0] = THREE.MathUtils.smoothstep(curl, .8, .98); G.pose(dirs(d.lm), i => -d.P.pts[i][2]); }      // 托著的手在紙的下面；握緊了才整隻蓋過去
    else { const z = i => -d.P.pts[i][2], far = !anchor && ![...holds.keys()].includes(d.hd.id) && (z(4) + z(8)) / 2 > -obj.position.z + .12; d.hd.front = near(d.hd.front ?? 1, far ? 0 : 1, .033, 8); w[i] = d.hd.front; G.pose(dirs(d.lm), z); }       // 另一隻手一律在紙的上面；只有紙還沒落到手上時，離紙很遠的手才算在後面
  }
  shapes.forEach((G, i) => { if (used.has(G)) return; if (now - (G.t ?? -1e9) > 260) G.hide(); else w[i] = front.getComponent(i); });       // 偶爾漏認一兩格，先留著上一格的手形，才不會閃
  front.set(w[0], w[1]); setTouch(shapes, anchor ? [0, w[1]] : w, -obj.position.z - .012); return true;
}
function squeeze(b, now) {                          // 托著紙的手慢慢握起來，紙就跟著折；折好後再握一次、張開，就攤平
  const busy = [...holds.values()].some(h => h.f >= 0); anchor.base = b < anchor.base ? b : grip === 'idle' && curl < .08 ? near(anchor.base, b, .033, .25) : anchor.base; const s = clamp(anchor.base + .05, CFG.curlStart, .42);        // 有些人張開手時手指本來就微彎，從那裡開始算
  curl = clamp((b - s) / (CFG.curlEnd - s), 0, 1); if (busy || auto) { grip = 'wait'; return; }
  const full = goal.every((t, f) => f === net.base || t === net.max);
  if (grip === 'wait' && curl < .4) anchor.base = near(anchor.base, b, .033, 1.6);          // 剛用另一隻手折完，托著的手多半微彎：把現在的彎度當成起點
  if (grip === 'wait' && curl < .12) grip = 'idle';
  if (grip === 'shut' && curl < .3) { grip = 'idle'; everFist = true; }
  if (grip === 'idle' && !full && curl > .04) { grip = 'fold'; anchor.from = [...goal]; anchor.few = goal.filter(t => t !== net.max).length <= 2; }      // few：只差最後一面，輕輕一握就合起來
  if (grip === 'idle' && full && curl > .88) grip = 'open';
  if (grip === 'fold') { let p = clamp(curl / (anchor.few ? .35 : CFG.gripFull), 0, 1); if (p > .85) p = 1; net.order.forEach(f => { goal[f] = anchor.from[f] + (net.max - anchor.from[f]) * p; }); if (p === 1) grip = 'shut'; else if (curl < .02) { goal = [...anchor.from]; grip = 'idle'; } }
  if (grip === 'open') { const p = clamp(curl / .82, 0, 1); net.order.forEach(f => { goal[f] = net.max * p; }); if (curl < .03) { goal.fill(0); grip = 'idle'; } }
}
function relight() {                                // 紙的亮度、顏色、光的方向跟著現場
  const L = cam2d.light(), e = clamp((L.lum / .62) ** 1.7, .13, 1), k = .25; sun.intensity += (.84 * e - sun.intensity) * k; scene.environmentIntensity += (.41 * e - scene.environmentIntensity) * k;
  sun.color.lerp(new THREE.Color(...L.tint.map(v => .55 + .45 * v)), k); SUN.x += (clamp(L.gx * 1.6, -.3, .3) - SUN.x) * k;
}
function handsAct(now) {
  if (anchor && now - anchor.t > ([...holds.values()].some(h => h.f >= 0) ? CFG.lostHeldMs : CFG.lostMs)) { anchor = null; curl = 0; grip = 'wait'; start(.7); reset(); view.yaw = goalView.yaw; view.elev = goalView.elev; }
  const ps = track.pointers(now); tips = ps.filter(p => !anchor || p.id !== anchor.id).map(p => { const [x, y] = toScreen(p.x, p.y); const k = track.hands.find(h => h.id === p.id)?.poke; return { id: p.id, x, y, down: p.down, fist: p.pose === 'fist', poke: k && toScreen(...k) }; });
  if (now - seen > 120) { shapes.forEach(G => G.hide()); setTouch(shapes, [0, 0], 1); }
  for (const p of tips) { if (p.down && !was.get(p.id)) { grab(p.id, p.x, p.y, p.fist, true); const hd = track.hands.find(h => h.id === p.id); if (hd && anchor && holds.has(p.id)) hd.helper = true; } else if (p.down) drag(p.id, p.x, p.y, now); else if (was.get(p.id)) release(p.id); was.set(p.id, p.down); }
  for (const id of was.keys()) if (!tips.some(p => p.id === id)) { release(id); was.delete(id); }
}

function resize() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); const k = Math.max(w / W, h / H);
  camera.fov = 2 * Math.atan(h / k / 2 / fpx()) * DEG; camera.aspect = w / h; camera.updateProjectionMatrix(); cam2d.u.cover.value.set(w / W / k, h / H / k); renderer.getDrawingBufferSize(cam2d.u.res.value);
}
addEventListener('resize', resize);

// 紙的彈性：每一面都往要去的角度轉。手一動，還沒折好的面會往反方向飄
function flutter(dt) {
  const busy = new Map([...holds.values()].filter(h => h.f >= 0).map(h => [h.f, h])), loose = anchor && blend >= 1 ? 1 : 0;
  const c0 = net.faces.map((F, f) => obj.localToWorld(at(f, F.c)));
  net.order.forEach(f => {
    const u = meshes[f].userData, a = [...ang]; a[f] += .02; const dir = obj.localToWorld(at(f, net.faces[f].c, a)).sub(c0[f]).normalize(); let sag = 0;
    if (u.last && dt > 0) { u.drag = near(u.drag, clamp(c0[f].clone().sub(u.last).dot(dir) / dt, -1.2, 1.2), dt, 13); } u.last = c0[f];
    const locked = goal[f] === net.max || busy.has(f); if (loose && !locked) sag = clamp(-u.drag * .9, -.4, .4) - .05 * dir.y;
    const to = goal[f] + sag, w = busy.has(f) ? 34 : grip === 'fold' || grip === 'open' ? 26 : 19, z = busy.has(f) || grip === 'fold' || grip === 'open' ? 1 : locked ? .62 : .42, n = Math.ceil(dt * 240), h = dt / n;
    for (let i = 0; i < n; i++) { vel[f] += ((to - ang[f]) * w * w - 2 * z * w * vel[f]) * h; ang[f] += vel[f] * h; } if (ang[f] > net.max) { ang[f] = net.max; vel[f] *= -.25; } if (!loose && ang[f] < 0) { ang[f] = 0; vel[f] = 0; }
    if (Math.abs(goal[f] - ang[f]) < .012 && Math.abs(vel[f]) < .3 && !sag) { if (ang[f] !== net.max && goal[f] === net.max && !u.lock) u.flash = 1; ang[f] = goal[f]; vel[f] = 0; } u.lock = ang[f] === net.max;
  });
}

let prev = performance.now(); const times = [], qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), mid = new THREE.Vector3(0, .004, -CFG.far), LIE = new THREE.Quaternion().setFromAxisAngle(RIGHT, -Math.PI / 2); let ready = false;
function frame(now) {
  requestAnimationFrame(frame); const dt = clamp((now - prev) / 1000, 0, .1); prev = now; times.push(dt); if (times.length > 120) times.shift();
  try { detect(now); handsAct(now); } catch (e) { console.error(e); }
  lastOne(now);
  // 自動折／攤開：一面接一面
  if (auto) { auto.t += dt; let live = false; auto.order.forEach((f, i) => { const k = clamp((auto.t - i * .24) / .4, 0, 1), to = auto.dir > 0 ? net.max : 0; if (k < 1) live = true; goal[f] = auto.from[f] + (to - auto.from[f]) * ease(k); }); if (!live) auto = null; }
  const busy = [...holds.values()].some(h => h.f >= 0), full = net.order.every(f => goal[f] === net.max && net.max - ang[f] < .02);
  if (full && !done && !(auto && auto.dir < 0)) { done = true; party = true; doneAt = now; everFolded = true; goalView.elev = .5; }
  if (party && (grip !== 'shut' || curl < .45 || (now - doneAt > 350 && curl < .78))) { party = false; doneAt = now; hop = 1; confetti.burst(obj.localToWorld(new THREE.Vector3(0, .5, 0)), edge); meshes.forEach(m => m.userData.flash = 1); }          // 握著折好的，等手張開再慶祝
  if (!full && done && !busy && !auto) { done = party = false; if (!anchor) reset(); }
  // 位置：在手上就完全跟著手；不在手上就浮在畫面中間
  const turning = [...holds.values()].some(h => h.f < 0); if (!turning) { spin.v *= Math.exp(-dt * 2.6); if (Math.abs(spin.v) < .02) spin.v = 0; if (anchor) spin.yaw += spin.v * dt; else { goalView.yaw += spin.v * dt; view.yaw += spin.v * dt; } }          // 轉完放手還會慢慢滑一下
  if (done && !anchor && !holds.size && now - doneAt > 900) goalView.yaw += dt * .7;
  if (!busy) { view.yaw = near(view.yaw, goalView.yaw, dt, 9); view.elev = near(view.elev, goalView.elev, dt, 7); }
  hop = Math.max(0, hop - dt / .55); blend = Math.min(1, blend + dt / blendT); const k = ease(blend), kind = net.kind;
  folded = clamp(net.order.reduce((s, f) => s + ang[f], 0) / net.order.length / net.max, 0, 1);
  if (!busy) { const c = anchor ? flatC.clone().multiplyScalar(1 - folded) : centre(ang); off.lerp(c, 1 - Math.exp(-dt * 9)); }
  let P, E; if (anchor) { qa.copy(anchor.q).multiply(qb.setFromAxisAngle(UP, anchor.yaw + spin.yaw)); E = CFG.palmEdge[kind] * (1 - .6 * THREE.MathUtils.smoothstep(curl, .8, .98)); const n = UP.clone().applyQuaternion(anchor.q);
    // 手掌正對鏡頭時，折好的立體只看得到一面，所以讓它在掌心上微微側過來
    lean = near(lean, THREE.MathUtils.smoothstep(folded, .55, 1) * THREE.MathUtils.smoothstep(n.dot(anchor.pos.clone().normalize().negate()), .72, .97) * (1 - THREE.MathUtils.smoothstep(curl, .3, .7)), dt, 5); if (lean > .002) qa.premultiply(qb.setFromAxisAngle(RIGHT, .5 * lean)).premultiply(qb.setFromAxisAngle(UP, -.5 * lean)); P = anchor.pos.clone().addScaledVector(n, .01 + E * (.012 + .3 * lean)); }
  else { qa.setFromAxisAngle(RIGHT, view.elev).multiply(qb.setFromAxisAngle(UP, view.yaw)); E = fit(); P = new THREE.Vector3(0, .004 + .0025 * Math.sin(now / 700), -CFG.far); }
  if (blend < 1) { mid.lerpVectors(from.p, P, k); mid.y += .03 * Math.sin(Math.PI * k) * (blendT > .4 ? 1 : 0); obj.quaternion.slerpQuaternions(from.q, qa, k); edge = from.e + (E - from.e) * k; } else { mid.copy(P); obj.quaternion.copy(qa); edge = anchor ? E : near(edge, E, dt, 8); }
  obj.scale.setScalar(edge * (1 + .14 * Math.sin(Math.PI * hop)));
  obj.position.copy(off).multiplyScalar(-obj.scale.x).applyQuaternion(obj.quaternion).add(mid); obj.updateMatrixWorld(true);
  flutter(dt); shape(); obj.updateMatrixWorld(true);
  const rg = ring.userData; rg.t += dt; ring.visible = !!anchor && rg.t < .75; if (ring.visible) { const t = rg.t / .75; ring.position.copy(anchor.pos); ring.quaternion.copy(anchor.q).multiply(LIE); ring.scale.setScalar(.03 + .1 * (1 - (1 - t) ** 3)); ring.material.opacity = .85 * (1 - t); }
  if (anchor && shapes[0].on) shade.put(anchor.pos, qb.copy(anchor.q).multiply(LIE), blend * (1 - .6 * THREE.MathUtils.smoothstep(curl, .4, .8)), edge * .95, .3 * folded); else shade.m.visible = false;
  confetti.step(dt);
  // 被指到的面亮一點；折到定位閃一下
  const hot = new Set([...holds.values()].map(h => h.f)); if (!holds.size) { tips.forEach(p => { const h = pick(p.x, p.y, true); if (h && h.f !== net.base) hot.add(h.f); }); if (hoverMouse !== net.base) hot.add(hoverMouse); }
  meshes.forEach((m, f) => { const u = m.userData; u.flash = Math.max(0, u.flash - dt / .5); u.hot = near(u.hot, hot.has(f) ? 1 : 0, dt, 14); m.material[0].emissiveIntensity = .13 * u.hot + .4 * u.flash; });
  sun.target.position.copy(obj.position); sun.position.copy(obj.position).add(SUN); marks(kind); hm.draw(renderer, camera); renderer.render(scene, camera);
  document.querySelectorAll('.tip').forEach((el, i) => { const p = tips[i]; el.className = 'tip' + (p ? ' on' + (p.down ? ' down' : '') : ''); if (p) el.style.transform = `translate(${p.x}px,${p.y}px)`; });
  if (ready) say(camError || hint(now));
}
function hint(now) {
  if (done && !party && now - doneAt < 6000) return anchor ? everFist ? '折好了！再握一次拳，就會攤開' : '折好了！' : src ? '折好了！把手打開，接住它' : '折好了！';
  if ([...holds.values()].some(h => h.f >= 0)) return ''; if (last?.lean) return !src ? '點一下最後一面，就合起來' : anchor ? '捏一下最後一面，或輕輕握拳，就合起來' : '捏一下最後一面，就合起來';      // 說「捏」不說「碰」：手疊在手掌上時，捏的手勢認得比單伸一根手指準
  if (!src) return everFolded ? '' : '拉住一個面，往上折'; if (!anchor) return done ? '' : '把手打開，接住展開圖';
  return !everFist && !done ? '慢慢握拳，把它折起來' : !everFolded || (everFist && now - doneAt < 16000 && !done) ? '也可以用另一隻手，捏住一個面折' : '';
}
function marks(kind) {                              // 正在折的面旁邊標出夾角；握拳折的時候標一個就好
  let fs = [...holds.values()].filter(h => h.f >= 0).map(h => h.f); if (!fs.length && anchor && (grip === 'fold' || grip === 'open') && curl > .06 && curl < .9) fs = [net.order[0]];
  document.querySelectorAll('.deg').forEach((el, i) => {
    const f = fs[i]; el.classList.toggle('on', f !== undefined); if (f === undefined) return; const F = net.faces[f], deg = 180 - ang[f] * DEG, full = goal[f] === net.max && net.max - ang[f] < .02, far = Math.max(...F.poly.map(p => V(p).sub(V(F.a)).dot(V(F.out))));
    const c = V(F.c), q = onScreen(f, c.addScaledVector(V(F.out), far * 1.28 - c.clone().sub(V(F.a)).dot(V(F.out))).toArray()); el.classList.toggle('full', full); el.textContent = `${full && kind === 'tetra' ? deg.toFixed(1) : Math.round(deg)}°`;      // 放在這一面的外側，不蓋住紙
    el.style.transform = `translate(${clamp(X(q[0]), 50, innerWidth - 50)}px,${clamp(q[1], 60, innerHeight * .8)}px) translate(-50%,-50%)`;
  });
}

async function loadHands() {
  const fs = await FilesetResolver.forVisionTasks('vendor/mp/wasm');
  const make = delegate => HandLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: 'models/hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .3 });
  try { return await make('GPU'); } catch { return make('CPU'); }
}
async function openCam(facing) {
  const v = $('cam'); src = null; v.srcObject?.getTracks().forEach(t => t.stop());
  const st = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: facing }, audio: false }); v.srcObject = st; await v.play();
  mirror = st.getVideoTracks()[0]?.getSettings?.().facingMode !== 'environment'; $('stage').classList.toggle('mirror', mirror);                           // 後鏡頭不要左右相反
  const dim = () => { if (v.videoWidth) { const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight)); W = Math.round(v.videoWidth * k); H = Math.round(v.videoHeight * k); resize(); } }; dim(); v.onresize = dim; lastVideoT = -1; src = v;      // 手機轉向時，鏡頭畫面的寬高會對調
}
const failed = e => { console.error(e); camError = e.name === 'NotAllowedError' ? '鏡頭沒有打開。可以直接在畫面上拉著折，或允許鏡頭後重新整理' : '找不到鏡頭，可以直接在畫面上拉著折'; setTimeout(() => camError = '', 7000); };
let facing = 'user'; $('flip').onclick = async () => { const to = facing === 'user' ? 'environment' : 'user'; $('flip').disabled = true; try { await openCam(to); facing = to; } catch { try { await openCam(facing); } catch (e) { failed(e); } } $('flip').disabled = false; anchor = null; track.clear(); };

load('cube', 0); resize(); edge = fit(); requestAnimationFrame(frame);
const FLOOD = new THREE.MeshBasicMaterial({ color: 0xff00ff, side: THREE.DoubleSide });
window.__net = { state: () => ({ kind: net.kind, i: net.i, ang: ang.map(a => a * DEG), goal: goal.map(a => a * DEG), max: net.max * DEG, base: net.base, order: net.order, done, palm: !!anchor, grip, curl, holds: [...holds.values()].map(h => h.f), tips, yaw: anchor ? spin.yaw : view.yaw, elev: view.elev, pos: mid.toArray(), raw: anchor?.raw, on: anchor?.pos?.toArray(), quat: obj.quaternion.toArray(), edge, blend, everFolded, cost, fps: times.length / times.reduce((a, b) => a + b, 0), msg: $('msg').className === 'off' ? '' : $('msg').textContent, deg: [...document.querySelectorAll('.deg.on')].map(e => e.textContent) }),
  // 測試用：面 f 的施力點，折到 t（0～1）時在畫面的哪裡（鏡像之前）；fake：換成假的手部資料
  spot: (f, t) => { const a = [...ang]; if (t !== undefined) a[f] = t * net.max; return onScreen(f, Nets.lever(net, f, net.faces[f].c), a); }, pull: (f, dx, dy) => { const q = onScreen(f, net.faces[f].c, held(f, 0)); return pull({ f, t0: 0, ox: 0, oy: 0 }, q[0] + dx, q[1] + dy) / net.max; }, pick, load, set: (f, t) => { goal[f] = t * net.max; }, dbg: { view: cam2d.cv }, project: a => project(V(a)), flood: on => { net.faces.forEach((_, f) => { const m = meshes[f]; if (on) { m.userData.keep = m.material; m.material = [FLOOD, FLOOD]; } else m.material = m.userData.keep; }); hm.draw(renderer, camera); renderer.render(scene, camera); }, real: () => hands, fake: h => { hands = h; },
  box: () => { const q = net.faces.flatMap((F, f) => F.poly.map(p => onScreen(f, p))), x = q.map(p => p[0]), y = q.map(p => p[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; } };
try { hands = await loadHands(); say('請允許使用鏡頭（畫面不會上傳）'); await openCam('user'); $('flip').classList.toggle('on', phone); } catch (e) { failed(e); }
ready = true;
