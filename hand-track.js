// 空中七巧板：手勢判定與手的追蹤（瀏覽器與 Node 共用）
// 做法沿用「舉手煙火」（handsup/index.html 的 handPose、settle、updateHands、One Euro），再加上：
//   1. 抓／放的門檻遲滯（抓著的手要「明顯張開」才算放）
//   2. 抓著東西的手追丟時，有較長的寬限時間（板子不會掉）
(function (root) {
  'use strict';

  // One Euro 濾波：靜止時多平滑一點（不抖），動得快時少平滑一點（不拖）
  class OneEuro {
    constructor(minCutoff = 1, beta = 0, dCutoff = 1) { this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; }
    static alpha(cutoff, dt) { return 1 / (1 + 1 / (2 * Math.PI * cutoff) / dt); }
    reset() { this.t = undefined; }
    filter(x, t) {
      if (this.t === undefined || t - this.t > 500) { this.t = t; this.x = x; this.dx = 0; return x; } // 太久沒更新就重來
      const dt = Math.max((t - this.t) / 1000, 1e-3); this.t = t;
      this.dx += OneEuro.alpha(this.dCutoff, dt) * ((x - this.x) / dt - this.dx);
      this.x += OneEuro.alpha(this.minCutoff + this.beta * Math.abs(this.dx), dt) * (x - this.x);
      return this.x;
    }
  }

  // 手勢：看每根手指是伸直還是彎曲。wl：MediaPipe 的 3D 世界座標；lm：影像座標（0–1）；w、h：影像寬高
  // wasClosed：這隻手現在是不是「抓著」的狀態（遲滯用：抓著時要明顯張開才算放）
  // 回傳 closed：true 抓／false 放／null 看不出來（維持原狀）
  function classify(wl, lm, w, h, wasClosed, cfg) {
    const d3 = (a, b) => Math.hypot(wl[a].x - wl[b].x, wl[a].y - wl[b].y, wl[a].z - wl[b].z);
    const d2 = (a, b) => Math.hypot((lm[a].x - lm[b].x) * w, (lm[a].y - lm[b].y) * h);
    const ratio = (d, m, p, q, t) => d(m, t) / Math.max(d(m, p) + d(p, q) + d(q, t), 1e-9); // 1＝完全伸直，握拳約 0.5
    const F = [[5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
    // 3D 與 2D 各算一次：3D 有時把伸直估得偏彎，2D 怕手指正對鏡頭，所以一起看（舉手煙火的實測結論）
    const f = F.map(j => ratio(d3, ...j)), f2 = F.map(j => ratio(d2, ...j));
    const S = cfg.fingerStraight, C = cfg.fingerCurled;
    const straight = i => Math.max(f[i], f2[i]) > S;              // 任一個說伸直就算伸直
    const curled = i => Math.min(f[i], f2[i]) < C && f[i] < 0.86; // 任一個說彎曲、而且 3D 沒有明確說伸直
    const nStraight = [0, 1, 2, 3].filter(straight).length, nCurled = [0, 1, 2, 3].filter(curled).length;
    const pinch = d2(4, 8) / Math.max(d2(0, 9), 1e-9);              // 拇指尖到食指尖 ÷ 手掌長
    const fist = !straight(0) && nCurled === 4;
    const open = straight(0) && straight(1) && (straight(2) || straight(3));
    const pose = fist ? 'fist' : open ? 'open' : pinch < cfg.pinchOn ? 'pinch' : null;
    let closed;
    if (wasClosed) closed = open || (pinch > cfg.pinchOff && nCurled <= 1) ? false : null;           // 抓著：要明顯張開才放
    else closed = fist || pinch < cfg.pinchOn || (nCurled >= 3 && nStraight === 0) ? true : open ? false : null; // 沒抓：握拳或捏住就抓
    return { closed, pose, pinch, f, f2, nStraight, nCurled };
  }

  // 手勢要持續一段時間才算數（去抖動）；want：true／false／null（看不出來，維持原狀）
  function settle(hd, key, want, now, onMs, offMs) {
    const pk = 'pend_' + key, p = hd[pk];
    if (want === null || want === hd[key]) hd[pk] = null;
    else if (!p || p.v !== want) hd[pk] = { v: want, t: now };
    else if (now - p.t >= (want ? onMs : offMs)) { hd[key] = want; hd[pk] = null; }
  }

  // 手的追蹤：跨畫面認同一隻手、平滑位置、手勢去抖動、追丟寬限
  // 座標單位：「畫面高」（x 在 0～寬高比之間，y 在 0～1）
  function createTracker(cfg) {
    let seq = 1;
    const T = { hands: [] };
    // dets：[{ x, y, closedFn(wasClosed) → classify 結果 }]；closedFn 讓遲滯能依每隻手目前的狀態判定
    T.update = function (dets, now) {
      const used = new Set();
      // 先配對抓著東西的手（它們最重要），再配對其他的
      const pairs = [];
      for (const d of dets) for (const hd of T.hands) pairs.push([Math.hypot(hd.rx - d.x, hd.ry - d.y), d, hd]);
      pairs.sort((a, b) => a[0] - b[0]);
      const taken = new Set(), match = new Map();
      for (const [dist, d, hd] of pairs) {
        if (taken.has(d) || used.has(hd) || dist > cfg.matchDist) continue;
        taken.add(d); used.add(hd); match.set(d, hd);
      }
      for (const d of dets) {
        let hd = match.get(d);
        if (!hd) { hd = { id: 'h' + seq++, down: false, fx: new OneEuro(cfg.handMinCutoff, cfg.handBeta), fy: new OneEuro(cfg.handMinCutoff, cfg.handBeta), born: now }; T.hands.push(hd); }
        hd.rx = d.x; hd.ry = d.y;
        if (now - (hd.seen ?? now) > 300) { hd.fx.reset(); hd.fy.reset(); } // 追丟很久後重新出現：直接跳到新位置，不要慢慢滑過去
        hd.x = hd.fx.filter(d.x, now); hd.y = hd.fy.filter(d.y, now);
        const g = d.classify(hd.down);
        hd.pose = g.pose; hd.pinch = g.pinch; hd.g = g;
        settle(hd, 'down', g.closed, now, cfg.grabOnMs, cfg.grabOffMs);
        hd.seen = now;
      }
    };
    // 給遊戲用的指標清單；追丟的手：張開的留 handKeepMs、抓著的留 holdGraceMs（位置停在最後一刻）
    T.pointers = function (now) {
      T.hands = T.hands.filter(hd => now - hd.seen < (hd.down ? cfg.holdGraceMs : cfg.handKeepMs));
      return T.hands.map(hd => ({ id: hd.id, x: hd.x, y: hd.y, down: hd.down, lost: now - hd.seen > cfg.lostAfterMs, pose: hd.pose }));
    };
    T.clear = () => { T.hands = []; };
    return T;
  }

  // 手掌中心（手腕＋四個指根的平均）：握拳、張手時位置幾乎不變，比指尖穩
  const PALM = [0, 5, 9, 13, 17];
  function palmCenter(lm) { let x = 0, y = 0; for (const k of PALM) { x += lm[k].x / 5; y += lm[k].y / 5; } return [x, y]; }

  const HT = { OneEuro, classify, settle, createTracker, palmCenter };
  if (typeof module !== 'undefined' && module.exports) module.exports = HT; else root.HT = HT;
})(typeof self !== 'undefined' ? self : this);
