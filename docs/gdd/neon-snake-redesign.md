# GDD: Neon Snake Redesign

> **Game ID:** `snake` (`src/games/snake/`)  
> **Thể loại:** Arcade · Action · Real-time 1v1  
> **Accent Color:** `#34d399` (Neon Emerald) · P2 Accent: `#38bdf8` (Neon Sky) / `#f472b6` (Neon Rose)  
> **Tham chiếu hệ thống chung:** [README.md](./README.md)

---

## 1. Tóm tắt & Mục tiêu Redesign

**Bản hiện tại (`SnakeGame.tsx`):** Chỉ có 1 chế độ Solo duy nhất trên lưới cố định `20×20`, tường cứng, tốc độ mặc định không đổi được, không có âm thanh (`playSfx`), không có chế độ 1v1.

**Tầm nhìn Redesign:** Biến **Neon Snake** thành trải nghiệm Snake hiện đại mượt 60fps nhưng **giữ trọn linh hồn của bản Classic (Nokia Snake II / Arcade)** — cho phép người chơi tùy chỉnh độ khó, luật tường xuyên biên, bản đồ chướng ngại vật, mồi thưởng đếm ngược — đồng thời bổ sung **chế độ đối kháng 1v1 cực cuốn** (cả **Local 2P chung bàn phím** lẫn **Online 1v1** có thể thức đua điểm phá hoại lẫn đấu trường chung 2 rắn).

---

## 2. Cấu trúc Chế độ chơi (Game Modes)

```mermaid
flowchart LR
    Root["Neon Snake"] --> Solo["Solo Mode"]
    Root --> PvP["1v1 Mode"]
    Solo --> SoloClassic["Classic Endless (Cày kỷ lục)"]
    Solo --> SoloAI["Solo vs AI Bot (Đấu trường chung)"]
    PvP --> OnlineDual["1v1 Online: Mirror Race (Đua điểm + Sabotage)"]
    PvP --> OnlineShared["1v1 Online: Shared Arena (2 rắn 1 sân)"]
    PvP --> LocalShared["1v1 Local: Shared Arena (WASD vs Arrows)"]
```

### 2.1. Solo — Classic Endless (Chơi một mình chuẩn cổ điển)
- Ăn **Energy Orb** (`+1` điểm, rắn dài thêm 1 đốt).
- Tốc độ tăng mượt theo số điểm (hoặc cố định nếu bật tùy chọn *Fixed Speed*).
- **Classic Golden Core (Mồi thưởng Nokia Snake II):** Sau mỗi `5` Energy Orb ăn được, một viên **Golden Core** màu vàng hổ phách (`#fbbf24`) xuất hiện tại ô trống bất kỳ với vòng đếm ngược `6.0 giây`:
  - Điểm thưởng giảm dần theo thời gian còn lại: `floor(3 + 5 * (timeLeft / 6))` → ăn siêu nhanh được **`+8` điểm**, ăn sát giờ được **`+3` điểm**.
  - Chỉ làm rắn dài thêm `1` đốt (nhưng cho điểm cao → tạo nhịp *Risk vs Reward* kinh điển!).
- **Kỷ lục cá nhân (High Score):** Lưu riêng biệt theo tổ hợp `(difficulty, wallMode)` để người chơi không bị "phá bảng điểm" khi đổi giữa *Chill Wrap* và *Insane Solid*, đồng thời báo điểm tổng tốt nhất ra `GameShell`.

### 2.2. Solo vs AI Bot (Luyện tập Đấu trường chung)
- Người chơi (Rắn Xanh `#34d399`) đấu trực diện với **AI Bot** (Rắn Đỏ-Hồng `#fb7185`) trên cùng một bản đồ (`20×20` hoặc `26×26`), thể thức **BO3** (ai thắng 2 ván trước).
- **3 cấp độ AI:**
  - `Easy`: Ưu tiên hướng về mồi theo khoảng cách Manhattan, chỉ tránh va chạm ngay trước mặt (1 bước), hay tự chui vào ngõ cụt.
  - `Medium`: Dùng **BFS** tìm đường ngắn nhất đến mồi tránh tường & thân 2 rắn; nếu không tới được mồi thì chọn nước đi còn ô trống an toàn.
  - `Hard`: Kết hợp **BFS + Flood-Fill Survival Check** (chỉ rẽ vào hướng có số ô liên thông >= chiều dài thân hiện tại để không tự nhốt mình) + **Cutoff Logic** (chặn đầu người chơi khi ở gần mồi chung!).

### 2.3. 1v1 Mode — Ba trải nghiệm đối kháng sắc nét

#### Thể thức A: Online 1v1 — Mirror Race (Mặc định cho Online — Mượt tuyệt đối bất chấp ping!)
Giải quyết triệt để bài toán độ trễ mạng trong game hành động tốc độ cao bằng cơ chế thi đấu hai sân song song đồng bộ (tương tự *Tetris 99 / Minesweeper 1v1*):
- **Công bằng tuyệt đối (Seeded Food Stream):** Cả 2 người chơi dùng chung 1 `seed` sinh tọa độ mồi (`Mulberry32 PRNG`) và cùng cấu hình map/tốc độ.
- **Điều kiện thắng (Host chọn ở Lobby):**
  - `Score Attack 90s`: Sau 90 giây ai nhiều điểm hơn thắng; nếu chết giữa chừng bị phạt `-5` điểm và hồi sinh ngắn sau `1.5s` với độ dài cơ bản `3` (giữ nhịp trận đấu không kết thúc cụt ngủn ở giây thứ 5!).
  - `Last Snake Standing`: Chết là thua ngay; nếu cả 2 cùng sống qua 120s, ai điểm cao hơn thắng.
  - `First to 25`: Ai đạt 25 điểm trước thắng ngay lập tức.
- **Cơ chế tương tác `Sabotage Pulse` (Tùy chọn ON/OFF — Mặc định ON):**
  - Khi bạn ăn được **Golden Core** hoặc đạt chuỗi **3 mồi liên tiếp trong 6 giây (Speed Streak)**, bạn bắn 1 xung nhiễu sang sân đối thủ!
  - Hiệu ứng lên sân địch: Xuất hiện **2 ô Glitch Block (`#a855f7`)** tồn tại trong `8 giây`.
  - **Luật công bằng chống "chết oan":** Glitch Block KHÔNG bao giờ rơi vào bán kính 4 ô tính từ đầu rắn địch, và có **1.5 giây cảnh báo nhấp nháy mờ (Telegraph)** trước khi hóa rắn thực sự!
- **Hiển thị trực tiếp:** Bản đồ của bạn lớn ở trung tâm (`70%`), bên cạnh là **Mini Radar trực tiếp** của đối thủ (`30%`) cập nhật mượt mỗi `180ms` qua Supabase Realtime Broadcast.

#### Thể thức B: Shared Arena 1v1 (2 Rắn 1 Đấu Trường — Local & Online)
Hai con rắn cùng tranh mồi và cắt đầu nhau trên **cùng một bản đồ** (`22×22` hoặc `26×26`)!
- **Local 1v1 (Same Keyboard):** P1 dùng `W A S D`, P2 dùng `↑ ↓ ← →` (60fps zero-latency ngay trên 1 máy!).
- **Online 1v1 (Host-Authoritative Broadcast):**
  - Guest gửi gói tin input `{ dir, seq }` qua Supabase Realtime Broadcast channel `snake-arena:<matchId>`.
  - Host chạy fixed-tick (mặc định `120ms` ở Normal để đảm bảo ping `< 100ms` vẫn phản hồi cực ngọt) và phát trạng thái 2 con rắn + mồi về cho Guest, kèm client-side smooth interpolation!
- **Luật chiến đấu Shared Arena:**
  - Trên sân luôn có **2 Energy Orb** cùng lúc (tăng nhịp tranh chấp) + 1 Golden Core định kỳ ở vùng trung tâm.
  - **Đâm tường (nếu Solid) hoặc đâm thân mình / thân đối thủ** → Thua ván đó!
  - **Đâm đầu đối đầu (Head-on Collision):**
    - Rắn **dài hơn thắng ngay** (tạo động lực ăn mồi để áp đảo kích thước!).
    - Nếu **bằng chiều dài** → Hòa ván (Draw Round), chơi lại ván mới không cộng điểm.
  - **Thể thức:** `BO3` (First to 2) hoặc `BO5` (First to 3).

---

## 3. Tùy chọn Classic (Game Configuration)

Mọi tùy chọn đều hiển thị bằng **Segmented Pills** tối giản — thay đổi được trong 1 cú click mà không mở menu con rườm rà.

| Tùy chọn | Các mức giá trị | Mặc định | Ghi chú gameplay |
| --- | --- | :---: | --- |
| **Độ khó (Speed)** | `Easy` · `Normal` · `Hard` · `Insane` | `Normal` | Xem bảng thông số tốc độ bên dưới |
| **Kích thước lưới** | `15×15` · `20×20` · `26×26` | `20×20` | Shared Arena 1v1 mặc định `22×22` |
| **Luật tường (Walls)** | `Solid` (Chết) · `Wrap` (Xuyên tường) | `Solid` | Wrap chuẩn Nokia Snake II, vẽ viền nét đứt cyan |
| **Bản đồ (Maze)** | `Open` · `Corners` · `Cross` · `Corridors` | `Open` | Vật cản đối xứng tâm để công bằng cho 1v1 |
| **Bonus Orb** | `On` · `Off` | `On` | Mồi vàng đếm ngược 6s sau mỗi 5 mồi thường |
| **Thể thức 1v1** *(tab 1v1)* | `Mirror Race` · `Shared Online` · `Local 2P` | `Mirror Race` | Host chọn ở Lobby; Local 2P vào chơi ngay |
| **Sabotage** *(Mirror Race)* | `On` · `Off` | `On` | Gửi khối nhiễu tạm thời khi ăn Golden Core |

### Bảng thông số tốc độ & tăng tốc theo độ khó

| Độ khó | Base Tick (ms) | Min Tick (ms) | Giảm mỗi 2 điểm | Hệ số điểm (Score Mult) |
| --- | :---: | :---: | :---: | :---: |
| **Easy** | `165 ms` | `105 ms` | `-2 ms` | `×1` |
| **Normal (Classic)** | `125 ms` | `65 ms` | `-3 ms` | `×1` |
| **Hard** | `92 ms` | `52 ms` | `-3 ms` | `×1.5` |
| **Insane** | `72 ms` | `46 ms` | `-2 ms` | `×2` |

---

## 4. Cơ chế Gameplay & Tinh chỉnh Cảm giác Chơi (Game Feel)

1. **Input Buffer thông minh (2-Step Turn Queue):**
   - Giữ & nâng cấp hàng đợi tối đa 2 hướng (`queueRef.current.length < 2`) từ bản hiện tại, ngăn lỗi tự quay đầu 180° chết oan khi bấm nhanh 2 phím trong cùng 1 tick (ví dụ đang đi Phải, bấm `Lên` rồi `Trái` thật nhanh sẽ rẽ mượt chữ U thay vì đâm ngược thân!).
2. **Smooth 60fps Interpolation trên Fixed Logic Tick:**
   - Logic game vẫn chạy ở chu kỳ cố định (`tickMs`), nhưng vòng `requestAnimationFrame` nội suy vị trí đầu & đuôi rắn theo tỷ lệ `alpha = (now - lastTick) / tickMs` (`0..1`).
   - Kết quả: Rắn trườn cực mượt như lụa ở 60–120Hz dù tốc độ logic là `Easy (165ms)` hay `Normal (125ms)`!
   - Lưu ý khi `Wrap` xuyên biên: Không nội suy kéo ngang màn hình khi tọa độ nhảy từ `x = 19` sang `x = 0` (chỉ vẽ tách 2 nửa ở 2 mép tường).
3. **Spawn Safety (Bảo vệ khi xuất hiện):**
   - Mồi mới không bao giờ spawn trùng tường Maze, thân rắn, hoặc khối Glitch.
   - Ở Shared Arena 1v1, 2 rắn xuất phát đối xứng (`(4, mid)` hướng Phải vs `(cols-5, mid)` hướng Trái) với đếm ngược `3 · 2 · 1` ngay trên Canvas.
4. **Cảnh báo góc nhìn (Visual Clarity):**
   - Khi bật **Wrap Walls**, viền khung Canvas đổi từ đường liền màu xám sang **đường nét đứt phát sáng cyan nhẹ** để người chơi nhìn là nhận ra ngay có thể đi xuyên tường.
   - Khi còn `< 1.5s` trước khi Glitch Block rơi xuống trong Mirror Race, ô mục tiêu hiện hình vuông đứt nét nhấp nháy tím + thanh đếm nhỏ.

---

## 5. Thiết kế UX-UI Tối Giản (Minimum UI)

### 5.1. Bố cục màn hình Solo & 1v1 Shared Arena (Desktop)

```text
+-----------------------+---------------------------------------------------+
| [ Solo ]   [ 1v1 ]    |                                                   |
|                       |           P1 ● 14   |   01:12   |   11 ● P2       |
| Mode: Classic | vs AI |      +-------------------------------------+      |
|                       |      |                                     |      |
| Speed                 |      |         ~~~O        *               |      |
| [E] [N*] [H] [I]      |      |                                     |      |
|                       |      |                  ★ (4.2s)           |      |
| Grid     Walls        |      |                                     |      |
| [15][20*][26] [S*][W] |      |               O~~~                  |      |
|                       |      +-------------------------------------+      |
| Maze: Open | Cross... |                                                   |
| [✓] Golden Core       |        [ Hover/Paused: Slim Glass Overlay ]       |
|                       |                                                   |
| [   Start / Ready   ] |                                                   |
+-----------------------+---------------------------------------------------+
```

### 5.2. Bố cục màn hình 1v1 Online — Mirror Race

```text
+-----------------------+-----------------------------------+---------------+
| [ Solo ]   [ 1v1* ]   |     YOUR ARENA (Primary 70%)      | OPPONENT 30%  |
|                       |   +---------------------------+   | +-----------+ |
| Lobby / Players       |   |                           |   | |  Mini     | |
| ● You       ✓ Ready   |   |      Full 60fps Canvas    |   | |  Live     | |
| ● rival     ✓ Ready   |   |      + Smooth Lerp        |   | |  Board    | |
|                       |   |      + Sabotage Alerts    |   | +-----------+ |
| Format: 90s Race      |   |                           |   | Score: 12     |
| Speed: Normal · Open  |   +---------------------------+   | Len: 15       |
| Sabotage: ON          |    [ ████░░░░ ] Streak 2/3        | [💬 Chat]     |
+-----------------------+-----------------------------------+---------------+
```

### 5.3. Điều khiển cảm ứng (Mobile `<= 860px`)
- **Vuốt trực tiếp trên Canvas (Swipe Gesture)** nhạy ngay khi kéo `>= 18px` (kích hoạt trong `touchmove` thay vì chờ `touchend` như bản cũ → giảm độ trễ phản hồi cảm ứng đi một nửa!).
- **Compact D-Pad** tùy chọn ẩn/hiện bằng nút nhỏ phía dưới bàn cờ cho người quen bấm nút.
- Khi chơi **Mirror Race** trên mobile: Mini board đối thủ thu gọn thành **1 thanh tiến độ nhỏ phía trên sân đấu** (`rival: 12 pts · Len 15 · Alive`) với nút mở rộng xem nhanh nếu muốn — giữ trọn 100% chiều rộng cho sân rắn của mình!

### 5.4. Trạng thái & Phản hồi (Micro-feedback & Audio)

| Sự kiện | Hiệu ứng hình ảnh (Canvas 2D) | Âm thanh (`playSfx`) |
| --- | --- | --- |
| Đếm ngược bắt đầu (`3-2-1`) | Số mờ phóng to nhẹ ở tâm sân | `tick` → `start` |
| Ăn Energy Orb | 6 hạt sáng neon bắn tỏa nhẹ 200ms + popup `+1` mờ dần | `collect` |
| Ăn Golden Core | Vòng tròn shockwave màu vàng `#fbbf24` + `+N` | `bong` |
| Kích hoạt Sabotage gửi đi | Viền khung chớp tím nhẹ 180ms + icon `⚡` bay sang mini-board địch | `laser` |
| Nhận cảnh báo Glitch Block | 2 ô nhấp nháy đứt nét tím 1.5s trước khi khóa cứng | `switch` |
| Va chạm / Thua | Rung canvas nhẹ 3px trong 90ms, đốt đầu rắn chớp đỏ | `boom` / `gameover` |
| Thắng 1v1 / Kỷ lục mới | Overlay kính mờ tối giản (`You Win!` / `★ New Best`) + nút `Rematch` | `win` |

---

## 6. Luồng Người Dùng & Đồng Bộ 1v1 Online

### 6.1. User Flow 1v1 Online
1. Người chơi A chuyển sang tab `1v1`, chọn `Online` (`Mirror Race` hoặc `Shared Arena`), cấu hình Speed / Grid / Walls / Maze / Format.
2. A bấm `Copy invite link` hoặc nhập username gửi lời mời qua `InvitePanel`.
3. Người chơi B mở link `?match=<id>&mode=online` → tự động vào Lobby, thấy toàn bộ cấu hình (chỉ đọc) của phòng.
4. Cả A và B bấm **Ready**. Nếu A đổi luật lúc B đã Ready, trạng thái Ready của cả 2 tự đặt lại thành chưa sẵn sàng (`false`).
5. Khi `ready.host && ready.guest`:
   - Host sinh `seed` ngẫu nhiên và ghi `phase: 'running', startedAt: Date.now()` vào `matches.state`.
   - Cả 2 màn hình chạy đếm ngược `3 → 2 → 1 → GO!`.
6. Trong trận:
   - **Mirror Race:** Mỗi client tự chạy vòng game cục bộ 60fps; mỗi `180ms` (hoặc ngay khi ăn mồi / chết / gửi sabotage) gửi gói `broadcast` nhẹ lên channel `snake-live:<matchId>`. Khi kết thúc, cập nhật kết quả cuối cùng vào `matches.state` (`phase: 'done'`).
   - **Shared Arena Online:** Host chạy tick logic, Guest gửi `input` qua `broadcast`; Host broadcast snapshot `{ tick, p1, p2, foods, scores }` sau mỗi tick.
7. Hết trận (`done`): Hiện bảng so sánh ngắn gọn (`Score · Max Length · Orbs · Winner`), bấm **Back to Lobby / Rematch** để đấu tiếp ván mới!

### 6.2. Cấu trúc State lưu trong `matches.state` (Supabase JSONB)

```ts
interface SnakeOnlineMatchState {
  lobby: {
    owner: string;
    phase: 'lobby' | 'running' | 'done';
    ready: { host: boolean; guest: boolean };
    round: number;
    startedAt: number | null;
    seed: number;
    rules: {
      variant: 'mirror-race' | 'shared-arena';
      difficulty: 'easy' | 'normal' | 'hard' | 'insane';
      gridSize: 15 | 20 | 26;
      walls: 'solid' | 'wrap';
      maze: 'open' | 'corners' | 'cross' | 'corridors';
      bonusOrb: boolean;
      sabotage: boolean;          // chỉ dùng cho mirror-race
      winCondition: 'time-90' | 'last-standing' | 'first-25' | 'bo3' | 'bo5';
    };
    result: {
      winner: 'host' | 'guest' | 'draw';
      reason: 'score' | 'crash' | 'target' | 'rounds' | 'forfeit';
      hostScore: number;
      guestScore: number;
    } | null;
  };
}

// Gói tin Realtime Broadcast (không ghi DB mỗi tick)
interface SnakeMirrorBroadcast {
  role: 'host' | 'guest';
  seq: number;
  score: number;
  alive: boolean;
  snake: number[];          // mã hóa gọn: y * gridSize + x
  food: number;
  goldenFood: number | null;
  sabotageSentCount: number; // tăng lên khi bắn 1 đợt Glitch Block
}
```

---

## 7. Danh sách Edge Cases & Tiêu chí Nghiệm thu (QA Checklist)

- [ ] Phím `Arrow*` và `Space` gọi `e.preventDefault()` trong mọi pha chơi để trang web không bị cuộn; không bắt phím khi người dùng đang gõ trong input `InvitePanel` hoặc ô chat!
- [ ] Ở `Local 2P Shared Arena`, bàn phím xử lý đồng thời phím `WASD` (P1) và `Arrow Keys` (P2) độc lập với 2 input queue riêng biệt.
- [ ] Khi bật `Wrap Walls`, phép nội suy 60fps không vẽ vệt kéo ngang toàn màn hình lúc rắn chui qua cạnh.
- [ ] Trong `Mirror Race`, nếu 1 bên gửi Sabotage đúng lúc đối thủ sắp đi vào ô trống, ô Glitch Block luôn cách đầu rắn đối thủ ít nhất `Manhattan >= 4` và báo trước `1.5s`.
- [ ] Khi bấm nút `↻ Restart` của `GameShell` hoặc rời trang, toàn bộ `requestAnimationFrame`, timer, key listener và Supabase channel được dọn dẹp sạch.
- [ ] Xuất `onExtraStatsChange` gọn gồm `Length`, `Speed` (Solo) hoặc `Round`, `Timer` (1v1).
