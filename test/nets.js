// 展開圖的數學：node test/nets.js
const N = require('../nets.js'), { sub, len, dot, cross, same, mean, add } = N.v; let bad = 0; const ok = (n, v, x = '') => { if (!v) bad++; console.log(v ? '通過' : '失敗', n, x); };
const uniq = ps => ps.reduce((a, p) => a.some(q => same(p, q)) ? a : [...a, p], []);
for (const kind of ['cube', 'tetra']) {
  const S = N.SOLIDS[kind]; let good = 0, fit = 0, col = 0;
  S.nets.forEach((_, i) => {
    const net = N.build(kind, i), full = net.faces.map(() => net.max), V = net.faces.map((F, f) => F.poly.map(p => N.place(net, full, f, p))), all = uniq(V.flat());
    const E = V.flatMap(p => p.map((a, k) => [a, p[(k + 1) % p.length]])), each = E.every(([a, b]) => E.filter(([c, d]) => (same(a, c) && same(b, d)) || (same(a, d) && same(b, c))).length === 2);   // 每條邊剛好兩個面共用
    if (net.faces.length === S.faces && net.order.length === S.faces - 1 && all.length === S.verts && uniq(V.map(mean)).length === S.faces && each) good++; else console.log('  折不起來', kind, i);
    const c = mean(all); if (all.every(p => p[1] > -1e-6) && all.every(p => Math.abs(len(sub(p, c)) - len(sub(all[0], c))) < 1e-6)) fit++;
    const cs = net.faces.map(F => F.color); if (kind === 'cube' ? [0, 1, 2].every(k => cs.filter(c => c === k).length === 2) : new Set(cs).size === 4) col++;
  });
  ok(`${S.name}：${S.nets.length} 種都折得起來，頂點、邊、面都對`, good === S.nets.length && fit === good); ok('　顏色：' + (kind === 'cube' ? '相對的面同色' : '四面不同色'), col === S.nets.length);
}
// 11 種互不相同（旋轉、翻面都算同一種）
const key = cs => { const outs = []; for (let r = 0; r < 4; r++) for (const m of [1, -1]) { let q = cs.map(([x, y]) => { x *= m; for (let k = 0; k < r; k++) [x, y] = [-y, x]; return [x, y]; }); const mx = Math.min(...q.map(p => p[0])), my = Math.min(...q.map(p => p[1])); outs.push(q.map(p => `${p[0] - mx},${p[1] - my}`).sort().join(' ')); } return outs.sort()[0]; };
ok('立方體 11 種互不重複', new Set(N.SOLIDS.cube.nets.map(n => key(n.map(p => p[0])))).size === 11);
ok('正四面體的夾角是 70.53 度', Math.abs(180 - N.SOLIDS.tetra.fold * 180 / Math.PI - 70.5288) < .001);

// 用手指折：模擬鏡頭斜看，捏住每一面，沿著不同路線拉，看折不折得到底
const e = N.VIEW.elev, D = .5 / .058; const cam = yaw => p => { const x = p[0] * Math.cos(yaw) + p[2] * Math.sin(yaw), z = -p[0] * Math.sin(yaw) + p[2] * Math.cos(yaw), y = p[1] * Math.cos(e) - z * Math.sin(e), d = D - (p[1] * Math.sin(e) + z * Math.cos(e)); return [x / d * D, y / d * D]; };
function drag(net, ang, f, path, P, noise = 0) {                                                       // path(k)：k 從 0 到 1，手指的位置
  const F = net.faces[f], g = N.lever(net, f, F.c); let t = ang[f], dir = t < .01 ? 1 : t > net.max - .01 ? -1 : 0, mark = t; const at = a => P(N.place(net, ang.map((v, i) => i === f ? a : v), f, g));
  for (let k = 0; k <= 60; k++) { const q = path(k / 60, at).map(v => v + (Math.random() - .5) * noise); t = N.solve(t, dir, net.max, a => { const s = at(a); return (s[0] - q[0]) ** 2 + (s[1] - q[1]) ** 2; }); if (Math.abs(t - mark) > .05) { dir = Math.sign(t - mark); mark = t; } }
  return t;
}
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
for (const [name, path] of [['沿著弧線', (k, at, m) => at(m * k)], ['直線拉到定位', (k, at, m) => mix(at(0), at(m), k)], ['先往上提再放過去', (k, at, m) => { const top = add([...at(0), 0], [0, .75, 0]).slice(0, 2); return k < .5 ? mix(at(0), top, k * 2) : mix(top, at(m), k * 2 - 1); }]]) {
  let n = 0, hit = 0; const miss = [];
  for (const kind of ['cube', 'tetra']) N.SOLIDS[kind].nets.forEach((_, i) => { const net = N.build(kind, i), P = cam(N.VIEW.yaw), ang = net.faces.map(() => 0); for (const f of net.order) { n++; const t = drag(net, ang, f, (k, at) => path(k, at, net.max), P, .02); if (net.max - t < 18 * Math.PI / 180) hit++; else miss.push(`${kind}${i}-${f}:${(t * 57.3).toFixed(0)}`); ang[f] = net.max; } });
  ok(`手指${name}：每一面都折得到底`, hit === n, `${hit}/${n} ${miss.slice(0, 12).join(' ')}`);
}
{ let n = 0, hit = 0; for (const kind of ['cube', 'tetra']) N.SOLIDS[kind].nets.forEach((_, i) => { const net = N.build(kind, i), P = cam(N.VIEW.yaw), ang = net.faces.map(() => net.max); for (const f of [...net.order].reverse()) { n++; const t = drag(net, ang, f, (k, at) => at(net.max * (1 - k)), P, .02); if (t < .2) hit++; ang[f] = 0; } }); ok('手指往外拉：每一面都攤得平', hit === n, `${hit}/${n}`); }
console.log(bad ? `有 ${bad} 項失敗` : '全部通過'); process.exit(bad ? 1 : 0);
