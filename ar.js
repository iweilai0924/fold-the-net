// 讓紙看起來真的在手上：鏡頭畫面當背景、捏紙的手會蓋在紙上、紙的影子落在手上、手指的影子落在紙上、亮度跟著現場光線
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0), clamp = THREE.MathUtils.clamp;
// 手的骨架：前 15 段是手指，其餘是手掌
const BONES = [[1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16], [17, 18], [18, 19], [19, 20], [0, 1], [0, 5], [0, 9], [0, 13], [0, 17], [5, 9], [9, 13], [13, 17], [1, 5], [0, 21]];
const FAN = [[0, 1, 2], [0, 2, 5], [0, 5, 9], [0, 9, 13], [0, 13, 17]], FAT = 1.1;
const RADIUS = Array.from({ length: 22 }, (_, i) => i === 21 ? .03 : i === 0 ? .024 : i % 4 === 0 ? .0072 : i % 4 === 1 && i > 1 ? .0105 : i <= 2 ? .0105 : .0085);   // 每個關節的粗細（公尺）；第 21 點是自己補的前臂

// 鏡頭畫面。先把這一格存下來、拿同一格去找手，再把同一格畫出來，紙和手才不會錯開
export class Camera2D {
  constructor(scene) {
    this.cv = document.createElement('canvas'); this.g = this.cv.getContext('2d'); this.small = document.createElement('canvas'); this.small.width = 96; this.small.height = 54; this.sg = this.small.getContext('2d', { willReadFrequently: true });
    this.u = { map: { value: null }, cover: { value: new THREE.Vector2(1, 1) }, res: { value: new THREE.Vector2(1, 1) } };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.u, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 s; void main(){ s = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: 'uniform sampler2D map; uniform vec2 cover; varying vec2 s; void main(){ gl_FragColor = vec4(texture2D(map, .5 + (s - .5) * cover).rgb, 1.); }' }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -10; this.mesh.visible = false; scene.add(this.mesh); this.px = null; this.pxAt = -1e9;
  }
  grab(video, W, H) {
    if (this.cv.width !== W || this.cv.height !== H || !this.tex) { this.cv.width = W; this.cv.height = H; this.tex?.dispose(); this.tex = new THREE.CanvasTexture(this.cv); this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter; this.tex.colorSpace = THREE.NoColorSpace; this.u.map.value = this.tex; }
    this.g.drawImage(video, 0, 0, W, H); this.tex.needsUpdate = true; this.mesh.visible = true; return this.cv;
  }
  read(now) { if (now - this.pxAt < 160) return false; this.pxAt = now; this.sg.drawImage(this.cv, 0, 0, 96, 54); this.px = this.sg.getImageData(0, 0, 96, 54).data; return true; }   // 縮小成 96×54 讀顏色
  light() {                                         // 現場多亮、偏什麼色、光從左邊還是右邊來
    let r = 0, g = 0, b = 0, gx = 0, w = 0; const P = this.px; for (let i = 0, n = 0; i < P.length; i += 4, n++) { r += P[i]; g += P[i + 1]; b += P[i + 2]; const l = P[i] + P[i + 1] + P[i + 2]; gx += l * ((n % 96) / 47.5 - 1); w += l; }
    const n = P.length / 4 * 255, m = Math.max(r, g, b, 1); return { lum: (r * .3 + g * .59 + b * .11) / n, tint: [r / m, g / m, b / m], gx: gx / Math.max(w, 1) };
  }
}

// 手的形狀：把手的骨架畫成一張小圖（紅＝第一隻手、綠＝第二隻手），再柔化邊緣。
// 不拿手和紙比前後深度，因為鏡頭估的深度會抖，一比就會互相戳破；誰在上面由 main.js 決定，整隻手一起算
const SOFT = `uniform sampler2D mask; uniform vec2 res; vec2 hand(){ vec2 q = gl_FragCoord.xy / res, e = 3.2 / vec2(textureSize(mask, 0)); vec2 s = texture2D(mask, q).rg * 2.;
  for (int i = 0; i < 8; i++) { float a = float(i) * .7854; s += texture2D(mask, q + e * vec2(cos(a), sin(a)) * (i % 2 == 0 ? .5 : 1.)).rg; } return s / 10.; }`;
export class HandMask {
  constructor(cam) {
    this.scene = new THREE.Scene(); this.rt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, samples: 4 }); this.u = { mask: { value: this.rt.texture }, res: cam.u.res }; this.hands = [0xff0000, 0x00ff00].map(c => new HandShape(this.scene, c)); this.clear = new THREE.Color();
    // 把鏡頭裡真正的手，蓋回紙的上面。front：兩隻手各蓋多少（0～1）
    this.front = { value: new THREE.Vector2(0, 0) };
    this.over = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { ...this.u, map: cam.u.map, cover: cam.u.cover, front: this.front }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 s; void main(){ s = uv; gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `varying vec2 s; uniform sampler2D map; uniform vec2 cover, front; ${SOFT} void main(){ vec2 h = smoothstep(.5, .86, hand()) * front; gl_FragColor = vec4(texture2D(map, .5 + (s - .5) * cover).rgb, max(h.x, h.y)); }` }));
    this.over.frustumCulled = false; this.over.renderOrder = 50; this.over.visible = false;
  }
  draw(renderer, camera) {
    const w = Math.ceil(this.u.res.value.x / 3), h = Math.ceil(this.u.res.value.y / 3); if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h); this.over.visible = this.hands.some((H, i) => H.on && this.front.value.getComponent(i) > .01);
    const a = renderer.getClearAlpha(); renderer.getClearColor(this.clear); renderer.setRenderTarget(this.rt); renderer.setClearColor(0, 1); renderer.clear(); if (this.hands.some(H => H.on)) renderer.render(this.scene, camera); renderer.setRenderTarget(null); renderer.setClearColor(this.clear, a);
  }
}
class HandShape {
  constructor(scene, color) {
    this.mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, toneMapped: false });
    const mk = (geo, n) => { const m = new THREE.InstancedMesh(geo, this.mat, n); m.frustumCulled = false; m.visible = false; scene.add(m); return m; };
    this.rods = mk(new THREE.CylinderGeometry(1, 1, 1, 12, 1, true), BONES.length); this.balls = mk(new THREE.SphereGeometry(1, 14, 10), 22);
    this.palm = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(FAN.length * 9), 3)), this.mat); this.palm.frustumCulled = false; this.palm.visible = false; scene.add(this.palm);
    this.pts = Array.from({ length: 22 }, () => new THREE.Vector3()); this.on = false;
  }
  hide() { this.on = this.rods.visible = this.balls.visible = this.palm.visible = false; }
  // ray(i)：第 i 個關節在畫面上的方向（z＝−1）；depth(i)：離鏡頭多遠
  pose(ray, depth) {
    const { pts, rods, balls } = this, M = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = 0; i < 22; i++) { if (i < 21) pts[i].set(...ray(i)).multiplyScalar(depth(i)); else pts[21].copy(pts[0]).multiplyScalar(1.9).addScaledVector(v.copy(pts[9]).multiplyScalar(pts[0].z / pts[9].z), -.9); const r = RADIUS[i] * FAT; balls.setMatrixAt(i, M.makeScale(r, r, r).setPosition(pts[i])); }
    BONES.forEach(([a, b], k) => { v.copy(pts[b]).sub(pts[a]); const L = Math.max(v.length(), 1e-5), r = (RADIUS[a] + RADIUS[b]) / 2 * FAT * (k > 14 && k < 24 ? 1.25 : 1); q.setFromUnitVectors(UP, v.divideScalar(L)); M.compose(new THREE.Vector3().addVectors(pts[a], pts[b]).multiplyScalar(.5), q, s.set(r, L, r)); rods.setMatrixAt(k, M); });
    const P = this.palm.geometry.attributes.position; FAN.forEach((t, k) => t.forEach((i, j) => P.setXYZ(k * 3 + j, pts[i].x, pts[i].y, pts[i].z)));
    P.needsUpdate = rods.instanceMatrix.needsUpdate = balls.instanceMatrix.needsUpdate = true; this.on = rods.visible = balls.visible = this.palm.visible = true;
  }
}

// 紙落在手上的影子：在手掌的位置放一片平面接影子，只畫在手的範圍裡
export class HandShadow {
  constructor(scene, hm) {
    const spot = this.spot = { value: new THREE.Vector3(0, .02, 0) }; const m = new THREE.ShadowMaterial({ opacity: .55, color: 0x1f0d05, transparent: false, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, hm.u, { spot }); s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec2 gL;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n gL = position.xy;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec2 gL; uniform vec3 spot; ${SOFT}\nvoid main() {`).replace('opacity * ( 1.0 - getShadowMask() )', '(1. - (1. - opacity * (1. - getShadowMask())) * (1. - spot.z * exp(-dot(gL, gL) / (spot.y * spot.y)))) * spot.x * smoothstep(.62, .98, hand().x)');
    };
    this.m = new THREE.Mesh(new THREE.PlaneGeometry(.6, .6), m); this.m.receiveShadow = true; this.m.renderOrder = -1; this.m.frustumCulled = false; this.m.visible = false; scene.add(this.m);
  }
  put(pos, q, k, size, contact) { this.m.visible = k > .01; this.m.position.copy(pos); this.m.quaternion.copy(q); this.spot.value.set(k, size, contact); }
}

// 手指靠近紙的時候，紙上會暗一塊
export const touch = { a: { value: Array.from({ length: 30 }, () => new THREE.Vector4()) }, b: { value: Array.from({ length: 30 }, () => new THREE.Vector4()) } };
export function touchShade(mat) {
  mat.onBeforeCompile = s => {
    s.uniforms.ta = touch.a; s.uniforms.tb = touch.b;
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform vec4 ta[30], tb[30];\nvoid main() {').replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 p = -vViewPosition + vec3(-.004, .009, .006); float o = 1.; for (int i = 0; i < 30; i++) { if (ta[i].w <= 0.) continue; vec3 d = tb[i].xyz - ta[i].xyz, e = p - ta[i].xyz; float k = clamp(dot(e, d) / max(dot(d, d), 1e-9), 0., 1.); o = min(o, 1. - .5 * ta[i].w * (1. - smoothstep(.006, .026, length(e - d * k)))); } diffuseColor.rgb *= o; }`);
  };
  return mat;
}
// z：紙離鏡頭多遠。手指一律當作剛好在紙的上方，不用估出來的深度
export function setTouch(shapes, weight, z) { shapes.forEach((G, h) => { for (let k = 0; k < 15; k++) { const a = touch.a.value[h * 15 + k], b = touch.b.value[h * 15 + k]; if (!G.on || weight[h] <= 0) { a.w = 0; continue; } const p = G.pts[BONES[k][0]], q = G.pts[BONES[k][1]]; a.set(p.x * z / -p.z, p.y * z / -p.z, -z, weight[h]); b.set(q.x * z / -q.z, q.y * z / -q.z, -z, 0); } }); }

// 折好時飛出來的碎紙：會落下、翻滾，也會被手擋住
export class Confetti {
  constructor(scene, colors, n = 46) {
    this.n = n; this.m = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .9 }), n); this.m.frustumCulled = false; this.m.visible = false; this.m.castShadow = true; scene.add(this.m);
    const c = new THREE.Color(); for (let i = 0; i < n; i++) this.m.setColorAt(i, c.set(colors[i % colors.length])); this.p = []; this.t = 9;
  }
  burst(at, size) { this.t = 0; this.p = Array.from({ length: this.n }, () => { const a = Math.random() * 6.283, r = .12 + Math.random() * .26; return { x: at.clone(), v: new THREE.Vector3(Math.cos(a) * r, .38 + Math.random() * .42, Math.sin(a) * r * .8), r: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6), w: new THREE.Vector3().randomDirection().multiplyScalar(5 + Math.random() * 8), s: size * (.1 + Math.random() * .1) }; }); this.m.visible = true; }
  step(dt) {
    if (!this.m.visible) return; this.t += dt; if (this.t > 2.4) { this.m.visible = false; return; } const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3();
    this.p.forEach((o, i) => { o.v.y -= 1.5 * dt; o.v.multiplyScalar(Math.exp(-dt * 2.1)); o.x.addScaledVector(o.v, dt); o.r.addScaledVector(o.w, dt); const k = o.s * clamp((2.4 - this.t) / .5, 0, 1); this.m.setMatrixAt(i, M.compose(o.x, q.setFromEuler(e.set(o.r.x, o.r.y, o.r.z)), s.set(k, k * 1.3, k))); }); this.m.instanceMatrix.needsUpdate = true;
  }
}
