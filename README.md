# 用手折展開圖 Fold the Net

打開鏡頭、張開手，展開圖就落在你的手掌上，跟著手移動和傾斜。慢慢握拳，它就折成立方體或正四面體。全部在瀏覽器裡執行，不用安裝，鏡頭畫面不會上傳。

Open your hand in front of the camera and a paper net lands on your palm. Close your hand slowly to fold it into a cube or a regular tetrahedron. An AR toy that runs entirely in the browser; the camera image never leaves your device.

**直接玩：<https://iweilai0924.github.io/fold-the-net/>**（電腦、手機都可以，請允許使用鏡頭）

![手半握，展開圖跟著折起來](docs/og.jpg)
![張開手，掌心上是折好的立方體](docs/solid.jpg)

## 怎麼玩

| 動作 | 效果 |
|---|---|
| 把手打開 | 展開圖落到手掌上，之後手怎麼動、怎麼傾斜，它就怎麼跟 |
| 慢慢握拳 | 每一面沿著摺線折起來，旁邊顯示兩個面的夾角；還沒折好就張開，會攤回去 |
| 握到大約一半多一點 | 合成立體，不用握到底 |
| 再握一次拳，慢慢張開 | 攤回展開圖 |
| 另一隻手的拇指和食指捏住一個面，往上拉 | 只折那一面；折過將近一半再放手，就會自己折好 |
| 只剩最後一面時，捏它一下，或輕輕握拳 | 合成立體 |
| 用滑鼠或手指在畫面上拉一個面 | 一樣可以折；沒有鏡頭也能玩 |

畫面下方的按鈕可以切換立方體和正四面體、換另一種展開圖、自動折起來、攤開。手機右上方可以換成後鏡頭，一手拿手機、一手托著展開圖。

光線亮一點、背景和膚色差別大一點，效果比較好。

## 可以想一想

- 立方體的展開圖有 11 種，正四面體有 2 種（轉一轉、翻過來一樣的算同一種）。六個正方形連在一起，一定折得成立方體嗎？
- 折之前先猜：哪兩個面會變成相對的面？立方體相對的兩面，顏色是一樣的。
- 立方體折好時，相鄰兩面的夾角是 90°。正四面體是幾度？

## 在自己的電腦上執行

在這個資料夾執行 `python3 -m http.server 8000`，再用瀏覽器開 <http://localhost:8000>。

展開圖的數學寫在 `nets.js`（檢查程式是 `node test/nets.js`），手掌的位置與傾斜在 `palm.js`，手指遮擋、影子和光線在 `ar.js`，操作在 `main.js`。

使用的第三方元件與授權請看 [THIRD-PARTY.md](THIRD-PARTY.md)。
