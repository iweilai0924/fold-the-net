// 從 MediaPipe 的手部 21 點，算出手掌在鏡頭前的 3D 位置與朝向
// 輸出座標：公尺，x 向右、y 向上、z 朝向鏡頭（three.js 的習慣）
(function (root) {
  'use strict';
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(...a) || 1e-9; return a.map(v => v / l); };

  // lm：影像座標 0–1；wl：以手為中心的公尺座標（方向已對齊鏡頭）；f：焦距（像素）
  // 求平移 t，使 wl + t 投影後最接近 lm（線性最小平方）
  // prevUp：上一次的朝上方向；手背朝上也可以，朝上的那一面就是站的地方
  function solve(lm, wl, W, H, f, prevUp) {
    const p = fit(lm, wl, W, H, f, prevUp); if (!p) return null;
    // 只看平面影像時「前高後低」和「前低後高」分不出來，模型有時會猜反。
    // 朝上的那一面既然拍得到，就一定朝著鏡頭；算出來背對鏡頭時，把前後深度翻過來重算。
    if (p.up[0] * p.pos[0] + p.up[1] * p.pos[1] + p.up[2] * p.pos[2] <= 0) return p;
    return fit(lm, wl.map(q => ({ x: q.x, y: q.y, z: -q.z })), W, H, f, prevUp) || p;
  }
  function fit(lm, wl, W, H, f, prevUp) {
    let a = 0, b = 0, c = 0, d = 0, e = 0, g = 0; const n = lm.length;
    for (let i = 0; i < n; i++) {
      const u = (lm[i].x - .5) * W / f, v = (lm[i].y - .5) * H / f, { x, y, z } = wl[i];
      // tx − u·tz = u·z − x；ty − v·tz = v·z − y
      a += u; b += v; c += u * u + v * v; d += u * z - x; e += v * z - y; g -= u * (u * z - x) + v * (v * z - y);
    }
    const det = c - (a * a + b * b) / n; if (Math.abs(det) < 1e-9) return null;
    const tz = (g + (a * d + b * e) / n) / det, tx = (d + a * tz) / n, ty = (e + b * tz) / n;
    if (!(tz > .08 && tz < 4)) return null;
    const pts = wl.map(p => [p.x + tx, -(p.y + ty), -(p.z + tz)]);
    const across = sub(pts[17], pts[5]), along = sub(pts[9], pts[0]);
    let up = norm(cross(along, across));
    // 不看左右手（模型在手放平時常認錯），改用「哪一面朝上」；手轉到側立時沿用上一次的那一面，避免忽上忽下
    const side = Math.abs(up[1]) > .35 || !prevUp ? up[1] : up[0] * prevUp[0] + up[1] * prevUp[1] + up[2] * prevUp[2];
    if (side < 0) up = up.map(v => -v);
    const pos = [0, 1, 2].map(k => (pts[0][k] + pts[5][k] + pts[9][k] + pts[13][k] + pts[17][k]) / 5 + up[k] * .012);
    return { pos, up, dir: norm(along), pts };
  }

  // One Euro：不動時穩、動得快時跟得上
  class Euro {
    constructor(min, beta, dead = 0) { this.min = min; this.beta = beta; this.dead = dead; this.t = null; }   // dead：比這個還慢就當作沒在動
    step(x, t) {
      if (this.t === null) { this.t = t; this.x = x; this.dx = 0; return x; }
      const dt = Math.max((t - this.t) / 1000, 1e-3), al = c => 1 / (1 + 1 / (2 * Math.PI * c * dt)); this.t = t;
      this.dx += al(1) * ((x - this.x) / dt - this.dx); this.x += al(this.min + this.beta * Math.max(0, Math.abs(this.dx) - this.dead)) * (x - this.x); return this.x;
    }
  }
  class Filter {
    constructor() { this.reset(); }
    reset() { const mk = (m, b) => [0, 1, 2].map(() => new Euro(m, b)); this.pos = mk(1.6, 12); this.up = mk(.9, 1.2); this.dir = mk(.9, 1.2); }
    push(p, t) { const go = k => p[k].map((v, i) => this[k][i].step(v, t)); return { pos: go('pos'), up: norm(go('up')), dir: norm(go('dir')) }; }
  }
  // 把東西固定在手上：畫面位置幾乎不平滑（才不會和手錯開），遠近和傾斜比較會抖，多平滑一點
  class Lock {
    constructor() { this.u = new Euro(1.3, 90, .03); this.v = new Euro(1.3, 90, .03); this.z = new Euro(1.3, 5); this.up = [0, 1, 2].map(() => new Euro(1.3, 4)); this.dir = [0, 1, 2].map(() => new Euro(1.3, 4)); }
    // calm：另一隻手正在折，手掌常被擋到，傾斜就先少跟一點
    push(p, t, calm) {
      const m = calm ? .5 : 1.3, b = calm ? 1.5 : 4; for (const e of [...this.up, ...this.dir]) { e.min = m; e.beta = b; } const d = Math.exp(this.z.step(Math.log(-p.pos[2]), t)), u = this.u.step(p.pos[0] / -p.pos[2], t), v = this.v.step(p.pos[1] / -p.pos[2], t);
      return { pos: [u * d, v * d, -d], up: norm(p.up.map((x, i) => this.up[i].step(x, t))), dir: norm(p.dir.map((x, i) => this.dir[i].step(x, t))) };
    }
  }
  const Palm = { solve, Filter, Euro, Lock };
  if (typeof module !== 'undefined' && module.exports) module.exports = Palm; else root.Palm = Palm;
})(typeof self !== 'undefined' ? self : this);
