// 讓紙看起來真的在手上：鏡頭畫面當背景、手指會擋住紙、紙的影子落在手上、手指的影子落在紙上、亮度跟著現場光線
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0), clamp = THREE.MathUtils.clamp;
// 手的骨架：前 15 段是手指，其餘是手掌
const BONES = [[1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16], [17, 18], [18, 19], [19, 20], [0, 1], [0, 5], [0, 9], [0, 13], [0, 17], [5, 9], [9, 13], [13, 17], [1, 5], [0, 21]];
const FAN = [[0, 1, 2], [0, 2, 5], [0, 5, 9], [0, 9, 13], [0, 13, 17]], FAT = 1.35;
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
  at(x, y) { const i = (clamp(Math.round(y * 54 - .5), 0, 53) * 96 + clamp(Math.round(x * 96 - .5), 0, 95)) * 4; return [this.px[i] / 255, this.px[i + 1] / 255, this.px[i + 2] / 255]; }
  light() {                                         // 現場多亮、偏什麼色、光從左邊還是右邊來
    let r = 0, g = 0, b = 0, gx = 0, w = 0; const P = this.px; for (let i = 0, n = 0; i < P.length; i += 4, n++) { r += P[i]; g += P[i + 1]; b += P[i + 2]; const l = P[i] + P[i + 1] + P[i + 2]; gx += l * ((n % 96) / 47.5 - 1); w += l; }
    const n = P.length / 4 * 255, m = Math.max(r, g, b, 1); return { lum: (r * .3 + g * .59 + b * .11) / n, tint: [r / m, g / m, b / m], gx: gx / Math.max(w, 1) };
  }
}

// 看不見的手：只留下深度，紙在它後面的部分就不畫
export class GhostHand {
  constructor(scene, cam, id) {
    this.skin = { value: new THREE.Vector4(0, 0, 0, 0) }; const skin = this.skin, u = cam.u;
    this.mat = new THREE.ShadowMaterial({ transparent: false, colorWrite: false, stencilWrite: true, stencilRef: id, stencilZPass: THREE.ReplaceStencilOp });
    // 骨架比真的手指粗一點，粗出來的那一圈只留下「顏色像這隻手」的地方，邊緣才會貼著真的手指
    this.mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, { skin, vmap: u.map, cover: u.cover, res: u.res });
      s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 gN, gP;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\n gN = transformedNormal; gP = mvPosition.xyz;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec3 gN, gP; uniform vec4 skin; uniform sampler2D vmap; uniform vec2 cover, res;
        vec2 chroma(vec3 c){ return vec2(c.r - c.g, c.g - c.b) / (c.r + c.g + c.b + .15); }
        void main() {
          bool rim = abs(dot(normalize(gN), normalize(gP))) < .72;
          if (rim && skin.a < .5) discard;
          if (skin.a > .5) {
            vec2 q = .5 + (gl_FragCoord.xy / res - .5) * cover, e = vec2(.0012, .002);
            vec3 c = (texture2D(vmap, q).rgb * 2. + texture2D(vmap, q + e).rgb + texture2D(vmap, q - e).rgb) * .25;
            if (distance(chroma(c), skin.xy) + .12 * max(rim ? skin.z - dot(c, vec3(.333)) : 0., dot(c, vec3(.333)) - skin.z) > (rim ? .072 : .1)) discard;
          }`);
    };
    const mk = (geo, n) => { const m = new THREE.InstancedMesh(geo, this.mat, n); m.frustumCulled = false; m.renderOrder = -2; m.visible = false; scene.add(m); return m; };
    this.rods = mk(new THREE.CylinderGeometry(1, 1, 1, 14, 1, true), BONES.length); this.balls = mk(new THREE.SphereGeometry(1, 14, 10), 22);
    this.palm = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(FAN.length * 9), 3)), this.mat.clone()); this.palm.material.onBeforeCompile = this.mat.onBeforeCompile; this.palm.material.side = THREE.DoubleSide;
    this.palm.geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(FAN.length * 9), 3)); this.palm.frustumCulled = false; this.palm.renderOrder = -2; this.palm.visible = false; scene.add(this.palm);
    this.pts = Array.from({ length: 22 }, () => new THREE.Vector3()); this.on = false;
  }
  hide() { this.on = this.rods.visible = this.balls.visible = this.palm.visible = false; }
  sample(cam, lm) {                                 // 這隻手的顏色
    let r = 0, g = 0, b = 0, n = 0; for (const i of [5, 6, 9, 10, 13, 14, 17, 2, 3]) { const p = lm[i]; if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) continue; const c = cam.at(p.x, p.y); r += c[0]; g += c[1]; b += c[2]; n++; } if (n < 3) return;
    r /= n; g /= n; b /= n; const s = r + g + b + .15, v = this.skin.value, k = v.w ? .3 : 1; v.set(v.x + ((r - g) / s - v.x) * k, v.y + ((g - b) / s - v.y) * k, v.z + ((r + g + b) / 3 - v.z) * k, 1);
  }
  // ray(i)：第 i 個關節在畫面上的方向（z＝−1）；depth(i)：要放在離鏡頭多遠；real(i)：實際離鏡頭多遠（移近移遠時粗細要跟著縮放，畫面上才會一樣粗）
  pose(ray, depth, real) {
    const { pts, rods, balls } = this, M = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(), size = [];
    for (let i = 0; i < 22; i++) { if (i < 21) pts[i].set(...ray(i)).multiplyScalar(depth(i)); else pts[21].copy(pts[0]).multiplyScalar(1.9).addScaledVector(v.copy(pts[9]).multiplyScalar(pts[0].z / pts[9].z), -.9); const r = RADIUS[i] * FAT * (size[i] = i < 21 ? -pts[i].z / real(i) : size[0]); balls.setMatrixAt(i, M.makeScale(r, r, r).setPosition(pts[i])); }
    BONES.forEach(([a, b], k) => { v.copy(pts[b]).sub(pts[a]); const L = Math.max(v.length(), 1e-5), r = (RADIUS[a] * size[a] + RADIUS[b] * size[b]) / 2 * FAT * (k > 14 && k < 24 ? 1.3 : 1); q.setFromUnitVectors(UP, v.divideScalar(L)); M.compose(new THREE.Vector3().addVectors(pts[a], pts[b]).multiplyScalar(.5), q, s.set(r, L, r)); rods.setMatrixAt(k, M); });
    const P = this.palm.geometry.attributes.position, N = this.palm.geometry.attributes.normal; FAN.forEach((t, k) => { t.forEach((i, j) => P.setXYZ(k * 3 + j, pts[i].x, pts[i].y, pts[i].z)); const n = new THREE.Vector3().crossVectors(v.copy(pts[t[1]]).sub(pts[t[0]]), s.copy(pts[t[2]]).sub(pts[t[0]])).normalize(); if (n.z < 0) n.negate(); for (let j = 0; j < 3; j++) N.setXYZ(k * 3 + j, n.x, n.y, n.z); });
    P.needsUpdate = N.needsUpdate = rods.instanceMatrix.needsUpdate = balls.instanceMatrix.needsUpdate = true; this.on = rods.visible = balls.visible = this.palm.visible = true;
  }
}

// 紙落在手上的影子：在手掌的位置放一片平面接影子，只留下真的有手的地方，影子才會完整又柔和
export class HandShadow {
  constructor(scene, id) {
    const spot = this.spot = { value: new THREE.Vector3(0, .02, 0) }; const m = new THREE.ShadowMaterial({ opacity: .55, color: 0x1f0d05, transparent: false, depthTest: false, depthWrite: false, side: THREE.DoubleSide, stencilWrite: true, stencilRef: id, stencilFunc: THREE.EqualStencilFunc, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    m.onBeforeCompile = s => {
      s.uniforms.spot = spot;
      s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec2 gL;\nvoid main() {').replace('#include <begin_vertex>', '#include <begin_vertex>\n gL = position.xy;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec2 gL; uniform vec3 spot;\nvoid main() {').replace('opacity * ( 1.0 - getShadowMask() )', `(1. - (1. - opacity * (1. - getShadowMask())) * (1. - spot.z * exp(-dot(gL, gL) / (spot.y * spot.y)))) * spot.x`);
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
export function setTouch(ghosts, weight) { ghosts.forEach((G, h) => { for (let k = 0; k < 15; k++) { const a = touch.a.value[h * 15 + k], b = touch.b.value[h * 15 + k]; if (!G.on || weight[h] <= 0) { a.w = 0; continue; } a.set(...G.pts[BONES[k][0]].toArray(), weight[h]); b.set(...G.pts[BONES[k][1]].toArray(), 0); } }); }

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
