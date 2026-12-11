# GDD: Othello (Reversi) Redesign

> **Game ID:** `othelo` *(giữ nguyên slug trong `src/games/othelo/` để tương thích URL `/play/othelo` và dữ liệu `localStorage` cũ)*  
> **Thể loại:** Classic Strategy · Board Game · Mind Sports  
> **Accent Color:** `#34d399` (Emerald) · Dark Disc: `#0f172a` (viền `#38bdf8`) · Light Disc: `#f8fafc` (viền `#f87171`)  
> **Tham chiếu hệ thống chung:** [README.md](./README.md)

---

## 1. Tóm tắt & Mục tiêu Redesign

**Bản hiện tại (`src/games/othelo/Othello.tsx`):**
- Đang mắc **lỗi luật nghiêm trọng ở `checkEnd()`**: hễ 1 bên không còn nước đi hợp lệ là lập tức kết thúc ván và xử bên kia thắng, thay vì cho **Pass (bỏ lượt)** theo luật Othello chuẩn!
- Đồ họa chỉ là ô vuông xanh/đỏ thô không có hình quân cờ tròn, không có tọa độ `A–H / 1–8`, không có hiệu ứng lật quân.
- AI ở Solo chỉ lấy ô hợp lệ đầu tiên từ trên xuống (`findAnyMove()`), không có bất kỳ tư duy chiến thuật hay mức độ khó nào.
- Chế độ 1v1 chưa có hệ thống **Lobby / Ready / Chọn luật / Tái đấu đổi màu quân**.

**Tầm nhìn Redesign:** Tạo ra một phiên bản **Othello tối giản, sang trọng, chuẩn luật giải đấu quốc tế (World Othello Federation — WOF)** với:
1. **Luật chơi chuẩn xác 100%** (Pass tự động có thông báo rõ, phân định thắng/thua/hòa chính xác, tính điểm rõ ràng).
2. **Đầy đủ tùy chọn Classic:** AI 4 cấp độ thực thụ (đến tận thuật toán **Minimax + Alpha-Beta Pruning + Exact Endgame Solver**), chấp góc **Classic Handicap**, biến thể khai cuộc, đồng hồ cờ (Clock), gợi ý nước đi + đếm quân lật, và Undo trong Solo.
3. **1v1 Online & Local hoàn chỉnh** theo chuẩn Lobby → Ready → Đấu → Tái đấu đổi màu quân luân phiên, kèm **Biểu đồ Lật Kèo (Momentum Sparkline)** cuối ván!

---

## 2. Luật Chơi Chuẩn (WOF Standard Rules)

### 2.1. Thiết lập bàn cờ
- Bàn cờ lưới vuông **`8 × 8`** có nhãn tọa độ chuẩn đại số: cột **`A` → `H`**, hàng **`1` → `8`** (tổng 64 ô).
- Khởi đầu tiêu chuẩn (**Classic Cross**): 4 quân ở vùng trung tâm:
  - `D4`, `E5` = **Trắng (Light / `W`)**
  - `E4`, `D5` = **Đen (Dark / `B`)**
- **Đen luôn đi trước** (theo quy chuẩn WOF).

### 2.2. Luật Kẹp Quân & Lật Quân (Outflanking)
- Một nước đi tại ô trống `(x, y)` là hợp lệ khi và chỉ khi nó kẹp ít nhất **1 quân đối thủ liên tiếp** giữa ô vừa đặt và một quân cùng màu đã có sẵn theo ít nhất 1 trong **8 hướng** (ngang, dọc, chéo).
- Toàn bộ các quân đối thủ bị kẹp trên tất cả các tia hợp lệ đều lập tức bị lật sang màu của người vừa đi.

### 2.3. Luật Bỏ Lượt (Pass Rule — Sửa dứt điểm lỗi bản cũ)
1. Sau khi người chơi $A$ đi xong, kiểm tra danh sách nước đi hợp lệ của đối thủ $B$:
   - Nếu $B$ có ít nhất 1 nước hợp lệ → Chuyển lượt sang $B$.
   - Nếu $B$ **không có nước hợp lệ nào**, kiểm tra lại xem $A$ có nước hợp lệ không:
     - Nếu $A$ vẫn đi được → Hiển thị thông báo mảnh **`"Trắng không còn nước đi — Bỏ lượt! Đến lượt Đen"`** (`1.1 giây`, `playSfx('switch')`), giữ lượt tiếp tục cho $A$.
     - Nếu **cả $A$ lẫn $B$ đều không còn nước hợp lệ** → Kết thúc ván đấu!

### 2.4. Điều kiện Kết thúc & Cách Tính Điểm
- Ván đấu kết thúc khi xảy ra 1 trong 3 trường hợp:
  1. Bàn cờ đầy đủ `64 / 64` quân.
  2. Cả 2 người chơi liên tiếp không còn nước đi hợp lệ.
  3. Một bên bị lật sạch còn `0` quân (*Wipeout*).
- **Kết quả:** So sánh tổng số quân `Black` vs `White` trên bàn cờ:
  - Bên nhiều quân hơn thắng; bằng nhau là **Hòa (Draw)** (ví dụ `32 — 32`).
- **Tùy chọn Classic Tournament Scoring:** Khi ván kết thúc sớm mà vẫn còn ô trống, hỗ trợ bật/tắt tùy chọn WOF: cộng các ô trống còn lại cho người thắng (mặc định **Tắt** để người chơi phổ thông dễ hiểu tỷ số thực trên bàn cờ).
- **Tính điểm gửi `GameShell` (`onScoreChange`):**
  - Trong trận: `myDiscs` (số quân hiện tại của mình).
  - Kết thúc thắng: `myDiscs + (myDiscs - oppDiscs) + 100` (cộng thưởng chênh lệch để khuyến khích thắng đậm và lưu kỷ lục theo độ khó AI!).

---

## 3. Tùy Chọn Classic (Classic Options & Variants)

| Tùy chọn | Giá trị | Mặc định | Áp dụng | Mô tả |
| --- | --- | :---: | --- | --- |
| **Chế độ chơi** | `Solo vs AI` · `1v1 Online` · `1v1 Local` | `Solo vs AI` | Tất cả | Chơi với máy, đấu online qua link/inbox, hoặc chuyền tay 1 máy |
| **Độ khó AI** | `Easy` · `Medium` · `Hard` · `Expert` | `Medium` | Chỉ Solo | 4 cấp trí tuệ rõ rệt (xem Mục 4) |
| **Màu quân (Solo)** | `Black (Đi trước)` · `White (Đi sau)` · `Random` | `Black` | Chỉ Solo | Chọn đi trước hay đi sau |
| **Khai cuộc (Opening)** | `Classic Cross` · `Parallel` · `Random 4-Move` | `Classic Cross` | Solo & 1v1 | *Parallel*: 2 Đen trên, 2 Trắng dưới (kiểu Reversi cổ); *Random 4-Move*: tự đi 4 nước mở đầu cân bằng để chống đánh thuộc bài |
| **Chấp góc (Handicap)** | `0` · `2 Corners` · `4 Corners` | `0` | Solo & 1v1 | Kinh điển của Othello Nhật Bản: bên yếu hơn (hoặc người chơi ở Solo) được đặt sẵn 2 hoặc 4 quân cố định ở các góc (`A1, H8` hoặc cả 4 góc)! |
| **Gợi ý (Move Hints)** | `Off` · `Dots` · `Dots + Flip Count` | `Dots` | Solo & 1v1 | Hiện chấm ô hợp lệ, hoặc hover xem trước các quân sẽ lật & `+N` |
| **Đồng hồ (Clock)** | `Off` · `Blitz 3m` · `Rapid 5m` · `20s / Turn` | `Off` (Solo) / `Rapid 5m` (1v1) | Solo & 1v1 | Hết giờ = thua theo đồng hồ (Time Flag) |
| **Hoàn tác (Undo)** | `1 bước (Undo cả lượt AI)` | Có sẵn | Chỉ Solo | Gắn nhãn nhẹ `Assisted` lên kết quả cuối nếu có dùng Undo |

---

## 4. Thiết kế AI 4 Cấp Độ (Solo Mode Engine)

Othello là trò chơi mà chiến thuật thực sự **đi ngược trực giác người mới** (ăn nhiều quân sớm lại thường thua vì mất khả năng di chuyển — *Mobility*!). Hệ thống AI 4 cấp độ được thiết kế để người chơi cảm nhận rõ sự tiến bộ của bản thân:

| Cấp độ | Tên gọi | Thuật toán | Độ sâu / Thời gian | Đặc trưng lối chơi |
| :---: | --- | --- | :---: | --- |
| **1** | **Easy (Novice)** | Greedy ngẫu nhiên nhẹ (70% ăn nhiều quân nhất, 30% chọn ngẫu nhiên) | `1 ply` (~250ms delay tự nhiên) | Hay mắc bẫy ăn quá nhiều quân sớm và lỡ tay đi vào ô `X-square` (`B2, G2, B7, G7`), rất thích hợp người mới. |
| **2** | **Medium (Club)** | Static Positional Evaluation + 2-ply Minimax | `2 ply` (< 20ms) | Biết ưu tiên chiếm 4 Góc (`A1, H1, A8, H8`), biết né ô X/C sát góc trống, chơi chặt chẽ mức câu lạc bộ. |
| **3** | **Hard (Master)** | **Minimax + Alpha-Beta Pruning** với hàm đánh giá động 3 giai đoạn + Move Ordering | `5 ply` (< 120ms) + **Exact Solver ở `<= 10` ô trống** | Biết ép đối thủ ít nước đi (*Mobility*), kiểm soát vùng trung tâm (*Quiet Moves*), giữ quân ổn định (*Corner Stability*), và không bao giờ tính sai 10 nước cuối! |
| **4** | **Expert (Grandmaster)** | **Iterative Deepening Alpha-Beta** + Transposition Table + Exact Endgame Solver | `6–7 ply` (budget `400ms`, chạy async/Worker) + **Exact Solver ở `<= 12` ô trống** | Thử thách thực sự cho cao thủ; không gây đơ khung hình nhờ chạy trong Web Worker (có fallback chunked async). |

### Ma trận trọng số vị trí kinh điển (Positional Weight Table — dùng cho Medium/Hard/Expert)

```text
   A    B    C    D    E    F    G    H
1  120  -20   20    5    5   20  -20  120
2  -20  -40   -5   -5   -5   -5  -40  -20
3   20   -5   15    3    3   15   -5   20
4    5   -5    3    3    3    3   -5    5
5    5   -5    3    3    3    3   -5    5
6   20   -5   15    3    3   15   -5   20
7  -20  -40   -5   -5   -5   -5  -40  -20
8  120  -20   20    5    5   20  -20  120
```

> **Tinh chỉnh động (Dynamic Corner Adjustment):** Ngay khi một Góc (ví dụ `A1`) đã bị chiếm, trọng số âm của 3 ô xung quanh (`A2, B1, B2`) lập tức được lật thành giá trị dương (vì không còn rủi ro tặng góc nữa!). Đồng thời hàm đánh giá cho Hard/Expert kết hợp thêm:
> - **Mobility Score:** `100 * (myMoves - oppMoves) / (myMoves + oppMoves + 1)` *(trọng số cao ở đầu & giữa ván)*
> - **Frontier Penalty:** Phạt các quân nằm sát ô trống (dễ bị đối thủ lật lại)
> - **Parity / Disc Count:** Chỉ tăng trọng số đếm quân mạnh ở giai đoạn cuối ván (`moves >= 46`).

---

## 5. Luồng Trận Đấu 1v1 (Online & Local)

### 5.1. State Machine cho 1v1 Online

```mermaid
stateDiagram-v2
    [*] --> Lobby: Tạo phòng hoặc mở link ?match=ID&mode=online
    Lobby --> Lobby: Host chọn Opening / Handicap / Clock / Hints
    Lobby --> Running: Cả 2 bấm Ready (Host = Đen ván 1, luân phiên ván sau)
    Running --> Running: Đi quân hợp lệ -> Cập nhật board & đổi lượt (hoặc Pass)
    Running --> Done: Đầy 64 ô / Cả 2 hết nước / Wipeout / Resign / Hết giờ
    Done --> Lobby: Bấm [Rematch] (Đổi màu Đen/Trắng, reset Ready)
```

### 5.2. Cơ chế đồng bộ chống xung đột (Turn-Based Sync)
- Kế thừa hoàn toàn mẫu đã kiểm chứng của `TicTacToe.tsx`:
  - Khi người chơi tới lượt bấm vào ô `(x, y)` hợp lệ:
    1. Áp dụng **Optimistic Update** + phát animation lật quân ngay lập tức trên máy mình để cảm giác không hề có độ trễ.
    2. Đọc lại `fresh = await getMatch(id)`, kiểm tra `parsed.board.moves === expectedMoves && parsed.board.turn === myColor` (stale guard).
    3. Ghi `updateMatchState(id, { state, turnUserId, status, winnerUserId })`.
  - Hỗ trợ đầy đủ **Resign (Đầu hàng)**, **Pass Notification sync** (`lastPass: { color, atMove }` để cả 2 bên đều thấy rõ banner khi có người bị mất lượt!), và **ChatTrigger** trên tên đối thủ.

---

## 6. Thiết kế UX-UI Tối Giản (Minimum UI)

### 6.1. Giao diện Desktop — Tinh gọn, tương phản cao

```text
+-----------------------+---------------------------------------------------+
| [ Solo ]   [ 1v1 ]    |   ● Black (You) 22  [█████░░░░░]  18 White (AI) ○ |
| Sub: AI* | Online     |   ⏱ 04:18                              ⏱ 04:42    |
|                       |                                                   |
| AI: [E][M*][H][Ex]    |          A   B   C   D   E   F   G   H            |
| Side: [●][○][?]       |      1 +---+---+---+---+---+---+---+---+          |
| Opening: Classic*     |      2 |   |   | · |   |   |   |   |   |          |
| Handicap: [0*][2][4]  |      3 |   |   | ○ | ● | · |   |   |   |          |
| Hints: [Off][•*][+N]  |      4 |   | · | ● | ● | ● | ○ |   |   |          |
| Clock: [Off*][3m][5m] |      5 |   |   | ○ | ● | ○ | ○ |   |   |          |
|                       |      6 |   |   |   | · | ○ |   |   |   |          |
| --------------------- |      7 |   |   |   |   |   |   |   |   |          |
| STATUS                |      8 +---+---+---+---+---+---+---+---+          |
| ● Your Turn (Black)   |                                                   |
| 4 legal moves         |   Last: D3 (+3 flipped)    [ ↩ Undo ]  [ 🏳 Resign]|
|                       |                                                   |
| Last Moves:           |                                                   |
| 1. D3  2. C3  3. C4   |                                                   |
+-----------------------+---------------------------------------------------+
```

### 6.2. Các chi tiết thị giác tối giản nhưng "đáng tiền" (Visual Craft)

1. **Tông bàn cờ Dark Emerald Matte (`#0b1f1c` / `#0e2722`):**
   - Giữ nét nhận diện kinh điển của bàn Othello xanh rêu nhưng hạ bão hòa sâu để hòa hợp tuyệt đối với nền `#090d16` của ORZ Games (không chói mắt khi chơi ban đêm!).
   - Kẻ lưới mảnh `1px` màu `rgba(52, 211, 153, 0.16)`, có **4 chấm định vị nhỏ (Star Points)** tại giao điểm 4 góc vùng `4×4` trung tâm (`C3, G3, C7, G7`) giống hệt bàn cờ Othello vật lý thật!
2. **Quân cờ độ tương phản cực cao (Tactile Discs):**
   - **Quân Đen (`Black`):** Lõi `#0f172a` với đổ bóng chìm và vòng sáng viền mỏng `#38bdf8` (Sky Cyan) giúp quân đen nổi bật rõ ràng trên nền tối mà vẫn giữ đúng cảm giác "quân đen".
   - **Quân Trắng (`White`):** Lõi `#f8fafc` với gradient ngọc trai nhẹ xuống `#cbd5e1` và viền mảnh `#f87171` (khi đến lượt Trắng) hoặc `#94a3b8`.
   - **Đánh dấu nước vừa đi (Last Move Marker):** Một chấm nhỏ đường kính `4px` màu `#fbbf24` ở đúng tâm quân cờ vừa đặt xuống → không bao giờ bị mất dấu đối thủ vừa đi đâu!
3. **Hiệu ứng Lật Quân Chuỗi (Staggered 3D-Flip Animation trên Canvas 2D):**
   - Không vẽ lật tức thì khô cứng!
   - Khi đặt quân tại `(x, y)` lật ra $k$ quân theo khoảng cách tia $d = 1, 2, 3\dots$:
     - Mỗi quân có độ trễ bắt đầu `delay = (d - 1) * 45ms`, thời lượng `240ms`.
     - Trong nửa đầu (`t = 0 → 0.5`): `scaleX = cos(t * π)` co ngang về `0` với màu cũ.
     - Tại `t = 0.5`: đổi sang màu mới.
     - Trong nửa sau (`t = 0.5 → 1`): `scaleX = |cos(t * π)|` bung ngang ra `1` kèm ánh sáng phản chiếu nhẹ!
   - Tạo hiệu ứng domino lật quân liên hoàn cực kỳ mãn nhãn và thỏa mãn!
4. **Thanh Cán Cân Quân Số (Live Disc Balance Bar):**
   - Một thanh mảnh cao `6px` bo tròn đặt ngay phía trên bàn cờ, chia trực tiếp tỷ lệ `blackCount / (blackCount + whiteCount)` với transition CSS mượt `300ms`.
5. **Hover Flip Preview (khi bật `Hints: Dots + Flip Count`):**
   - Hover chuột lên 1 ô hợp lệ:
     - Hiện bóng quân mờ tại ô đó kèm số nhỏ `+3` ở giữa.
     - Toàn bộ các quân đối thủ **sẽ bị lật** đồng loạt sáng vòng viền nét đứt màu `#fbbf24`!
   - Trên mobile (không có hover): Chạm lần 1 vào ô hợp lệ có thể xác nhận ngay (mặc định 1 chạm nhanh), hoặc chọn tuỳ chọn *Tap to preview, tap again to confirm*.
6. **Biểu đồ Lật Kèo cuối ván (End-Game Momentum Sparkline):**
   - Lưu mảng lịch sử `diffHistory: number[]` (`blackCount - whiteCount`) sau mỗi nước đi.
   - Khi hết ván (`done`), vẽ một đồ thị đường mini (cao `48px`) ngay trong thẻ kết quả overlay: đường nằm trên trục là Đen dẫn, dưới trục là Trắng dẫn — giúp 2 người chơi cười ồ lên khi nhìn lại pha lật kèo kinh điển cuối trận!

### 6.3. Âm thanh (`playSfx`)

| Sự kiện | Âm thanh (`SfxName`) | Ghi chú |
| --- | --- | --- |
| Đặt quân hợp lệ | `impactWood` | Cảm giác đặt quân cờ lên bàn gỗ/nỉ rất thật |
| Chuỗi lật nhiều quân (`>= 4` quân) | `collect` *(hoặc `drop` nhẹ theo nhịp)* | Nhấn mạnh cú ăn lớn |
| Bấm vào ô không hợp lệ | `error` | Kèm nháy viền đỏ ngắn 150ms trên ô đó |
| Bị Pass (Không còn nước đi) | `switch` | Kèm toast banner vàng cam `1.1s` |
| Đồng hồ còn `< 10s` | `tick` | Nhắc nhẹ mỗi giây cuối |
| Thắng / Thua / Hòa | `win` / `gameover` / `bong` | — |

---

## 7. Cấu trúc Dữ liệu & Lưu trữ

### 7.1. State 1v1 Online trong `matches.state`

```ts
type Disc = 'B' | 'W'; // Đổi từ 'X'/'O' sang 'B'/'W' rõ nghĩa (có mapper tương thích ngược nếu cần)
type Cell = Disc | null;

interface OthelloRules {
  opening: 'classic' | 'parallel' | 'random-4';
  handicap: 0 | 2 | 4;              // 0, 2 góc, hoặc 4 góc cho bên đi sau / người chọn
  handicapTarget: 'none' | 'host' | 'guest';
  hints: 'off' | 'dots' | 'preview';
  clockMode: 'off' | 'blitz-3m' | 'rapid-5m' | 'turn-20s';
  tournamentScoring: boolean;
}

interface OthelloMoveRecord {
  x: number;
  y: number;
  color: Disc;
  flippedCount: number;
  notation: string; // ví dụ "D3"
}

interface OthelloMatchState {
  lobby: {
    owner: string;
    phase: 'lobby' | 'running' | 'done';
    round: number;
    hostColor: Disc;                // Mặc định 'B' ở ván 1, tự đảo 'W' ở ván 2!
    ready: { host: boolean; guest: boolean };
    startedAt: number | null;
    rules: OthelloRules;
    result: {
      winner: 'host' | 'guest' | 'draw';
      reason: 'board-full' | 'no-moves' | 'wipeout' | 'resign' | 'timeout';
      blackScore: number;
      whiteScore: number;
    } | null;
  };
  game: {
    board: Cell[][];
    turn: Disc;
    moves: number;
    lastMove: OthelloMoveRecord | null;
    lastPass: { color: Disc; atMove: number } | null;
    clockMs: { B: number; W: number };
    turnStartedAt: number | null;
    history: OthelloMoveRecord[];
    diffHistory: number[];          // Phục vụ Momentum Sparkline cuối ván
  };
}
```

### 7.2. Kỷ lục cá nhân (`createGameStorage('othelo')`)
- Lưu kỷ lục điểm cao nhất (`saveHighScore`) và bảng thống kê gọn theo từng mức AI (`wins / losses / draws / bestMargin` cho `easy`, `medium`, `hard`, `expert`).
- Nếu người chơi dùng **Undo** hoặc **Handicap > 0** trong Solo, ván đó vẫn lưu lịch sử nhưng hiển thị nhãn nhỏ `Assisted` và không ghi đè kỷ lục thuần (Pure Best) ở cấp `Hard/Expert`.

---

## 8. Danh sách Edge Cases & Tiêu chí Nghiệm thu (QA Checklist)

- [ ] **Sửa triệt để lỗi Pass của bản cũ:** Khi 1 bên không có nước đi hợp lệ nhưng bên kia vẫn còn, hiển thị thông báo Pass rõ ràng và trả lượt cho bên còn nước — TUYỆT ĐỐI không kết thúc sớm!
- [ ] Ván đấu chỉ kết thúc khi cả 2 bên cùng hết nước đi, bàn đủ 64 ô, một bên còn 0 quân, đầu hàng, hoặc hết giờ.
- [ ] Hòa (`32 — 32` hoặc bằng điểm khi hết nước) được hiển thị chính xác trạng thái **Draw**, không xử ép 1 bên thắng.
- [ ] Animation lật quân không chặn người dùng thao tác hoặc gây lệch trạng thái khi AI/đối thủ phản hồi nhanh (luôn đọc từ logical board state, animation chỉ là lớp render).
- [ ] AI `Hard` và `Expert` không làm đơ giao diện (`0 dropped frames` khi tính toán nước đi nhờ async/Worker + time budget `<= 400ms`).
- [ ] Trong 1v1 Online, khi Host bấm `Rematch` từ màn `done` về `lobby`, màu quân `hostColor` tự động luân phiên (`B ↔ W`) để 2 bên lần lượt được đi trước.
- [ ] Giữ nguyên đường dẫn `/play/othelo` và export mặc định của `src/games/othelo/Othello.tsx` tương thích hoàn toàn với `src/games/registry.ts`.
- [ ] Xuất `onExtraStatsChange` gọn gồm `Black`, `White`, và `Turn` (hoặc `Clock` khi bật đồng hồ).
