// 展開圖的數學：有哪些面、沿哪條摺線接在一起、折起來之後每一點在哪裡（邊長＝1）
// 展開圖平放在 y = 0 的平面，(u, v) 對應到 (u, 0, −v)；折的時候往上（+y）立起來
(function (root) {
  'use strict';
  const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), mul = (a, k) => a.map(v => v * k);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const mean = ps => mul(ps.reduce(add), 1 / ps.length), same = (a, b) => len(sub(a, b)) < 1e-6;

  // 立方體的 11 種：每種六格 [x, y]
  const row = [[0, 1], [1, 1], [2, 1], [3, 1]], CUBE = [
    ...[[1, 1], [1, 2], [0, 0], [0, 1], [0, 2], [0, 3]].map(([a, b]) => [...row, [a, 2], [b, 0]]),      // 中間一排四格
    ...[1, 0, 2].map(a => [[0, 1], [1, 1], [2, 1], [2, 0], [3, 0], [a, 2]]),                            // 中間一排三格
    [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2]],                                                   // 階梯：2-2-2
    [[0, 0], [1, 0], [2, 0], [2, 1], [3, 1], [4, 1]],                                                   // 3-3
  ].map(cs => cs.map(([x, y]) => [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]]));
  // 正四面體的 2 種：大三角形、長條
  const h = Math.sqrt(3) / 2, TETRA = [
    [[[.5, h], [1, 0], [1.5, h]], [[0, 0], [1, 0], [.5, h]], [[1, 0], [2, 0], [1.5, h]], [[.5, h], [1.5, h], [1, 2 * h]]],
    [[[0, 0], [1, 0], [.5, h]], [[1, 0], [1.5, h], [.5, h]], [[1, 0], [2, 0], [1.5, h]], [[2, 0], [2.5, h], [1.5, h]]],
  ];
  const SOLIDS = { cube: { name: '立方體', nets: CUBE, fold: Math.PI / 2, faces: 6, verts: 8 }, tetra: { name: '正四面體', nets: TETRA, fold: Math.PI - Math.acos(1 / 3), faces: 4, verts: 4 } };

  function build(kind, i) {
    const S = SOLIDS[kind], polys = S.nets[i].map(p => p.map(([u, v]) => [u, 0, -v])), n = polys.length;
    const shared = (a, b) => { const c = polys[a].filter(p => polys[b].some(q => same(p, q))); return c.length === 2 ? c : null; };
    const near = polys.map((_, a) => polys.map((_, b) => b).filter(b => b !== a && shared(a, b)));
    const walk = r => { const par = Array(n).fill(-1), dep = Array(n).fill(-1), order = [r]; dep[r] = 0; for (const a of order) for (const b of near[a]) if (dep[b] < 0) { dep[b] = dep[a] + 1; par[b] = a; order.push(b); } return { r, par, dep, order }; };
    // 底面：選最中間的那一面，折起來最順手
    const mid = mean(polys.map(mean)), T = polys.map((_, r) => walk(r)).sort((a, b) => Math.max(...a.dep) - Math.max(...b.dep) || len(sub(mean(polys[a.r]), mid)) - len(sub(mean(polys[b.r]), mid)))[0];
    const o = mean(polys[T.r]), P = polys.map(p => p.map(q => sub(q, o)));
    const faces = P.map((poly, f) => {
      const c = mean(poly), edges = poly.map((a, k) => { const b = poly[(k + 1) % poly.length]; return { a, b, fold: near[f].some(g => P[g].some(q => same(q, a)) && P[g].some(q => same(q, b))) }; });
      if (f === T.r) return { poly, c, edges, parent: -1 };
      const [a, b] = poly.filter(p => P[T.par[f]].some(q => same(p, q))); let axis = mul(sub(b, a), 1 / len(sub(b, a))); if (cross(axis, sub(c, a))[1] < 0) axis = mul(axis, -1);
      const w = sub(c, a), out = sub(w, mul(axis, dot(w, axis)));                                        // out：從摺線指向面的中心
      return { poly, c, edges, parent: T.par[f], a, axis, out: mul(out, 1 / len(out)), depth: T.dep[f] };
    });
    const net = { kind, i, base: T.r, order: T.order.slice(1), faces, max: S.fold };
    // 折好以後互相平行（相對）的面給同一個顏色編號；正四面體沒有相對的面，四面各一色
    const full = faces.map(() => net.max), nor = faces.map((F, f) => { const [p, q, r] = F.poly.map(v => place(net, full, f, v)); const m = cross(sub(q, p), sub(r, p)); return mul(m, 1 / len(m)); });
    let k = 0; faces.forEach((F, f) => { const g = faces.findIndex((_, g) => g < f && Math.abs(dot(nor[f], nor[g])) > .999); F.color = g >= 0 ? faces[g].color : k++; });
    return net;
  }
  function turn(p, a, k, t) { const v = sub(p, a), c = Math.cos(t), s = Math.sin(t); return add(a, add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)))); }
  // 面 f 上的一點 p（展開圖上的座標），在每條摺線折了 ang[] 之後的位置
  function place(net, ang, f, p) { while (net.faces[f].parent >= 0) { const F = net.faces[f]; p = turn(p, F.a, F.axis, ang[f]); f = F.parent; } return p; }

  // 手指在畫面上的位置 → 折幾度：找出讓「捏住的那一點」最靠近手指的角度
  // err(t)：折到 t 時的距離平方（面的大小＝1）；cur 現在的角度；dir 剛才往哪個方向折（+1／−1／0）
  // 從斜上方看，同一個高度常常有「還沒立起來」和「已經倒過去」兩個答案，這時順著剛才的方向走
  function solve(cur, dir, max, err) {
    let best = cur, bc = Infinity; const N = 60, s = max / N, cost = t => { const d = t - cur; return err(t) + .01 * Math.abs(d) + (d * dir < 0 ? .03 : 0); };
    const tryAt = t => { const c = cost(t); if (c < bc) { bc = c; best = t; } };
    tryAt(cur); for (let i = 0; i <= N; i++) tryAt(i * s); const b = best; for (let k = -7; k <= 7; k++) tryAt(Math.min(max, Math.max(0, b + k * s / 8)));
    return best;
  }
  // 捏得太靠近摺線時手一抖角度就亂跳，所以把施力點往外推到面的七成處
  function lever(net, f, g) { const F = net.faces[f], far = Math.max(...F.poly.map(p => dot(sub(p, F.a), F.out))); return add(g, mul(F.out, Math.max(0, .7 * far - dot(sub(g, F.a), F.out)))); }
  const VIEW = { elev: 58 * Math.PI / 180, yaw: .5 };   // 掃描過各種角度，這個角度每一面折之前和折之後在畫面上都分得開
  const Nets = { SOLIDS, VIEW, build, place, solve, lever, v: { add, sub, mul, dot, cross, len, mean, same } };
  if (typeof module !== 'undefined' && module.exports) module.exports = Nets; else root.Nets = Nets;
})(typeof self !== 'undefined' ? self : this);
