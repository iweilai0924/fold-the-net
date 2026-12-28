# 用手折展開圖 Fold the Net

打開鏡頭，用手指捏住展開圖的一個面往上折，折成立方體或正四面體，再把手打開接住它。全部在瀏覽器裡執行，不用安裝，鏡頭畫面不會上傳。

Pinch a face of a paper net in front of your webcam and fold it up into a cube or a regular tetrahedron, then open your hand to catch it. Runs entirely in the browser; the camera image never leaves your device.

**直接玩：<https://iweilai0924.github.io/fold-the-net/>**（電腦、手機都可以，請允許使用鏡頭）

![用手指捏住一個面往上折](docs/og.jpg)

## 怎麼玩

| 動作 | 效果 |
|---|---|
| 拇指和食指捏住一個面，往上拉 | 沿著摺線折起來，旁邊會顯示兩個面的夾角 |
| 兩隻手各捏一個面 | 兩個面同時折 |
| 捏住中間那一面，或旁邊的空白處，再移動 | 整個轉過來看 |
| 全部折好後，把手打開 | 立體落到手掌上 |
| 握拳 | 放掉手上的立體 |

沒有鏡頭也能玩：用滑鼠或手指直接在畫面上拉。

畫面下方的按鈕可以切換立方體和正四面體、換另一種展開圖、自動折起來、攤開。

## 可以想一想

- 立方體的展開圖有 11 種，正四面體有 2 種（轉一轉、翻過來一樣的算同一種）。六個正方形連在一起，一定折得成立方體嗎？
- 折之前先猜：哪兩個面會變成相對的面？立方體相對的兩面，顏色是一樣的。
- 立方體折好時，相鄰兩面的夾角是 90°。正四面體是幾度？

## 在自己的電腦上執行

在這個資料夾執行 `python3 -m http.server 8000`，再用瀏覽器開 <http://localhost:8000>。

展開圖的數學寫在 `nets.js`，檢查程式是 `node test/nets.js`。

使用的第三方元件與授權請看 [THIRD-PARTY.md](THIRD-PARTY.md)。
