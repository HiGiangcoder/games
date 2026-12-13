# GDD: Battleship Redesign

> **Game ID:** `battleship` (`src/games/battleship/`)  
> **Thể loại:** Strategy · Turn-Based Tactics · Mind Games  
> **Accent Color:** `#38bdf8` (Radar Cyan) · Hit: `#f87171` (Coral Red) · Sunk: `#fbbf24` (Amber)  
> **Tham chiếu hệ thống chung:** [README.md](./README.md)

---

## 1. Tóm tắt & Mục tiêu Redesign

**Bản hiện tại (`Battleship.tsx`):** Mới chỉ là bản thử nghiệm `8×8` đặt tàu ngẫu nhiên một chiều, AI không hề bắn lại, không có pha tự đặt tàu, và tab `1v1` chỉ là placeholder hiển thị 2 bàn Solo độc lập cạnh nhau.

**Tầm nhìn Redesign:** Xây dựng **Battleship** thành tựa game chiến thuật đấu trí hoàn chỉnh nhất trên ORZ Games với:
1. **Luồng trận 1v1 trọn vẹn, chặt chẽ:** `Lobby (2 bên Ready)` → `Đặt thuyền đồng thời (2 bên chọn xong bấm OK)` → `Bắn bom theo lượt (Turn-Based Combat)` → `Lộ diện toàn bộ hạm đội (Post-Match Reveal)`.
2. **Đủ bộ tùy chọn Classic:** Bàn cờ chuẩn `10×10` (hoặc nhanh `8×8`), hạm đội chuẩn 5 tàu `[5, 4, 3, 3, 2]`, 3 luật bắn kinh điển (*Classic 1 phát*, *Hit-Streak trúng bắn tiếp*, *Salvo*), luật khoảng cách tàu, và 3 mức AI bắn lại cực thông minh trong chế độ Solo.
3. **Chế độ đột phá — `Custom Shape Fleet` (Tự Chọn Dạng Thuyền 8-Hướng):** Vẫn giữ nguyên định mức 5 tàu `[5, 4, 3, 3, 2]` (tổng `17` ô HP), nhưng mỗi người chơi được **tự do vẽ/nặn hình dáng từng con tàu** miễn là các ô của cùng một tàu **liền mạch nhau theo cả ngang, dọc và chéo**! Biến mỗi ván Battleship thành một màn đấu trí tâm lý và sáng tạo đội hình cực kỳ bất ngờ.

---

## 2. Cấu trúc Đội Tàu & Hai Chế Độ Hình Dạng Thuyền

### 2.1. Định mức hạm đội chuẩn (5 tàu — Tổng 17 ô HP)

Áp dụng cho **cả Classic Mode lẫn Custom Shape Mode** để đảm bảo cân bằng tuyệt đối:

| # | Mã tàu | Tên tàu | Độ dài ($L$) | Màu sắc phân biệt (khi đặt tàu) |
| :-: | :---: | --- | :-: | --- |
| 1 | `CAR` | **Carrier** (Hàng không mẫu hạm) | **5 ô** | Sky Cyan (`#38bdf8`) |
| 2 | `BAT` | **Battleship** (Thiết giáp hạm) | **4 ô** | Emerald (`#34d399`) |
| 3 | `CRU` | **Cruiser** (Tuần dương hạm) | **3 ô** | Violet (`#a78bfa`) |
| 4 | `SUB` | **Submarine** (Tàu ngầm) | **3 ô** | Amber (`#fbbf24`) |
| 5 | `DES` | **Destroyer** (Khu trục hạm) | **2 ô** | Rose (`#fb7185`) |

> **Lưu ý cho bàn nhanh `8×8`:** Vẫn giữ nguyên 5 tàu `[5, 4, 3, 3, 2]` (17/64 ô ≈ 26.5% mật độ — nhịp giao tranh dày và nhanh) hoặc tùy chọn nhẹ `[4, 3, 3, 2, 2]` nếu muốn; **mặc định dùng đúng `[5, 4, 3, 3, 2]` ở mọi kích thước lưới** để giữ nhất quán luật chơi.

---

### 2.2. Mode 1: `Classic Fleet` (Tàu thẳng cổ điển)
- Mỗi tàu có hình dạng đoạn thẳng `1 × L` đặt **Ngang (Horizontal)** hoặc **Dọc (Vertical)**.
- **Thao tác đặt tàu tối giản:**
  - Chọn 1 tàu từ danh sách sidebar trái (hoặc tự động chuyển sang tàu tiếp theo ngay sau khi đặt xong).
  - Di chuột qua bàn cờ thấy **bóng mờ (ghost preview)** xanh khi hợp lệ, đỏ khi trùng/vượt biên.
  - Bấm chuột trái để đặt; bấm **`R`** / **Chuột phải** / nút **`↻ Rotate`** để xoay ngang-dọc; click vào tàu đã đặt để nhấc lên đặt lại.

---

### 2.3. Mode 2: `Custom Shape Fleet` (Tàu Biến Hình — Tự Chọn Dạng Thuyền 8-Hướng)

Đây là điểm sáng tạo mang lại giá trị chơi lại cực cao cho Battleship!

#### Luật hình học cốt lõi (8-Way Connectivity Rule)
Cho một con tàu có độ dài quy định là $L \in \{5, 4, 3, 3, 2\}$ gồm tập hợp $L$ ô phân biệt $S = \{c_1, c_2, \dots, c_L\}$:
1. **Không chồng lấn:** Không có 2 tàu nào dùng chung 1 ô ($S_i \cap S_j = \emptyset$).
2. **Liên thông 8 hướng (Moore Neighborhood — Ngang, Dọc và Chéo):**
   - Hai ô $u = (x_1, y_1)$ và $v = (x_2, y_2)$ thuộc cùng một tàu được xem là **liền kề hợp lệ** khi và chỉ khi khoảng cách Chebyshev bằng 1:
     $$\max(|x_1 - x_2|,\ |y_1 - y_2|) = 1$$
     *(tức là chạm cạnh ngang/dọc HOẶC chạm góc chéo!)*
   - Xây dựng đồ thị vô hướng $G = (S, E)$ trong đó có cạnh $(u, v) \in E$ nếu $u, v$ liền kề 8 hướng. Con tàu **hợp lệ khi và chỉ khi $G$ là một đồ thị liên thông duy nhất** (duyệt BFS/DFS từ $c_1$ đi tới được đủ $|S| = L$ ô!).
3. **Luật khoảng cách giữa các tàu khác nhau (Tùy chọn ở Lobby):**
   - `Allow Touch` *(mặc định)*: Hai tàu khác nhau có thể đặt cạnh nhau hoặc chạm góc nhau, miễn không đè ô.
   - `No-Touch Buffer`: Hai tàu khác nhau phải cách nhau ít nhất 1 ô nước (không chạm cả cạnh lẫn chéo) — tạo chiến thuật giống *Battleship bản Nga* và giúp việc suy đoán hình tàu đỡ rối hơn cho người mới!

#### Ví dụ trực quan các hình dạng tàu hợp lệ & không hợp lệ

```text
HỢP LỆ (Đều là 1 khối liên thông 8 hướng):

  [Tàu 5 - Tia Sét Chéo]   [Tàu 5 - Chữ X]      [Tàu 4 - Khối 2x2]    [Tàu 3 - Góc Chéo]
    ■ . . . .                ■ . ■                ■ ■                   ■ . .
    . ■ . . .                . ■ .                ■ ■                   . ■ .
    . . ■ . .                ■ . ■                                      . . ■
    . . . ■ .
    . . . . ■               [Tàu 5 - Chữ L]      [Tàu 4 - Zig-Zag]     [Tàu 2 - Chéo]
                             ■ . .                ■ ■ .                 ■ .
                             ■ . .                . . ■                 . ■
                             ■ ■ ■                . . ■

KHÔNG HỢP LỆ (Bị tách rời thành 2 cụm — khoảng cách > 1):
    ■ ■ . . ■    <-- Lỗi! Cụm trái (2 ô) và ô phải cách nhau 2 cột (không chạm cả ngang/dọc/chéo)
```

#### Cơ chế UX "Vẽ tàu trực tiếp" (Direct Sculpting UX) — Cực mượt, không bao giờ gây bối rối
1. **Chọn tàu cần vẽ:** Bấm chọn 1 trong 5 tàu ở sidebar (mặc định tự chọn `Carrier 5/5` trước). Thanh chỉ số hiện `0 / 5 ô`.
2. **Chấm hoặc Kéo để vẽ (`Click / Pointer Drag`):**
   - Bấm vào ô trống đầu tiên để đặt lõi của tàu.
   - Ngay sau đó, hệ thống **tô sáng dịu toàn bộ các ô lân cận 8 hướng hợp lệ** quanh tàu đang vẽ (`valid frontier glow`) để người chơi thấy trực quan mình có thể kéo ngang, dọc, hay bẻ chéo đi đâu!
   - Bấm tiếp hoặc giữ chuột kéo (paint drag) qua các ô để thêm ô cho đến khi đủ $L$ ô.
   - Bấm lại vào ô thuộc tàu hiện tại (hoặc chuột phải) để **gỡ bỏ ô đó**.
3. **Xử lý thông minh khi gỡ ô ở giữa (Bridge Cell Removal):**
   - Nếu người chơi xóa một ô nằm ở giữa làm con tàu bị chia đôi thành 2 mảnh rời nhau:
     - **KHÔNG cấm xóa đột ngột gây ức chế** — vẫn cho phép xóa để người chơi tiện sửa dáng tàu, nhưng lập tức tô viền cảnh báo vàng cam đứt nét quanh các mảnh rời + hiện nhãn ngắn `⚠ Các ô của tàu phải liền nhau`.
     - Nút **`OK / Lock Fleet`** tự động bị khóa cho đến khi cả 5 tàu đều đủ số ô và đạt `isConnected8Way(ship.cells) === true`.
4. **Đường xương kết nối (Neon Spine Rendering — Rất quan trọng về thị giác!):**
   - Trên Canvas, các ô thuộc **cùng một con tàu** được nối với nhau bằng một **đường trục phát sáng mỏng (connector spine)** chạy từ tâm ô này sang tâm ô kế tiếp (kể cả đường chéo 45°!), cộng với cùng 1 tông màu riêng của tàu đó.
   - Nhờ vậy, ngay cả khi 2 tàu biến hình nằm sát cạnh nhau, người chơi chỉ cần liếc mắt 0.1 giây là biết rõ ô nào thuộc tàu nào!
5. **Tiện ích tốc độ cao cho Custom Shape Mode:**
   - Nút **`⚡ Random Shapes`**: Sinh ngẫu nhiên 5 con tàu biến hình đẹp mắt & hợp lệ 100% bằng thuật toán *Randomized 8-Neighbor Spanning Growth* (có trọng số tạo dáng đa dạng: đường chéo, chữ L, chữ Z, chữ T, không toàn hình cục vuông nhàm chán!).
   - Nút **`Mẫu nhanh` (Quick Stamp — tùy chọn 1 chạm cho tàu đang chọn):** `Thẳng` · `Chéo` · `Chữ L` · `Zig-Zag` — click là biến hình ngay nếu lười chấm từng ô!

#### Điểm bùng nổ chiến thuật khi Đánh Chìm (Sunk Reveal)
- Trong lúc chiến đấu, khi bạn bắn trúng 1 ô, bạn **chưa biết tàu địch đang chạy thẳng, bẻ góc L hay chạy chéo** → tâm lý đấu trí căng thẳng hơn Classic gấp nhiều lần!
- Ngay khoảnh khắc bạn bắn nốt ô cuối cùng làm **chìm (Sunk)** một con tàu địch:
  - Radar lập tức **vẽ sáng toàn bộ khung + đường xương nối các ô của con tàu đó** kèm hiệu ứng nổ (`playSfx('explosion')`), giúp bạn "à há!" nhận ra hình thù kỳ dị mà đối thủ vừa giấu!
  - Nếu đang bật luật `No-Touch Buffer`, toàn bộ vòng ô nước bao quanh tàu vừa chìm được tự động đánh dấu chấm mờ (auto-mark water) để tiết kiệm lượt bấm thừa!

---

## 3. Tùy chọn Trận Đấu (Classic & Custom Options)

| Tùy chọn | Giá trị | Mặc định | Áp dụng |
| --- | --- | :---: | --- |
| **Chế độ chơi** | `Solo vs AI` · `1v1 Online` · `1v1 Local` | `Solo vs AI` | Tất cả |
| **Độ khó AI** | `Easy (Recruit)` · `Normal (Commander)` · `Hard (Admiral)` | `Normal` | Chỉ Solo |
| **Kích thước bàn** | `Classic 10×10` · `Quick 8×8` | `10×10` | Solo & 1v1 |
| **Dạng thuyền** | `Classic (Thẳng)` · `Custom Shape (Tự vẽ 8-hướng)` | `Classic` | Solo & 1v1 |
| **Luật bắn (Firing)** | `Classic (1 phát/lượt)` · `Hit Streak (Trúng bắn tiếp)` · `Salvo (Số phát = Số tàu sống)` | `Classic` | Solo & 1v1 |
| **Khoảng cách tàu** | `Allow Touch` · `No-Touch Buffer` | `Allow Touch` | Solo & 1v1 |
| **Thời gian Setup** | `Off` · `60s` · `90s` | `90s` (1v1) / `Off` (Solo) | 1v1 |
| **Thời gian mỗi lượt** | `Off` · `15s` · `30s` | `30s` (1v1) / `Off` (Solo) | 1v1 |

### Chi tiết Luật bắn `Salvo` (Biến thể Classic cực hay)
- Ở đầu lượt, số quả bom bạn được chọn bằng **số tàu còn sống của chính bạn** (tối đa 5 bom, giảm dần còn 4, 3, 2, 1 khi tàu mình bị chìm).
- Người chơi click để đánh dấu ghim $K$ ô mục tiêu trên Radar địch (click lại để bỏ ghim), sau đó bấm **`🚀 Khai hỏa (Fire Salvo)`**.
- Các quả bom rơi liên tiếp cách nhau `160ms` tạo cảm giác pháo kích cực đã tai (`impactMetal` / `miss` / `explosion`).

---

## 4. Luồng Trận Đấu 1v1 Chi Tiết (End-to-End Flow)

Đúng chuẩn quy trình **Ready → Đặt thuyền đồng thời → Cả 2 OK → Lần lượt đặt bom**:

```mermaid
sequenceDiagram
    participant H as Host (P1)
    participant S as Supabase Match State
    participant G as Guest (P2)

    Note over H,G: PHASE 1: LOBBY
    H->>S: Tạo phòng + chọn luật (10x10, Custom Shape, Classic Shot...)
    G->>S: Mở link mời -> joinMatch()
    H->>S: Bấm [Ready] (ready.host = true)
    G->>S: Bấm [Ready] (ready.guest = true)
    S-->>H: Cả 2 Ready -> Chuyển pha "setup"
    S-->>G: Cả 2 Ready -> Chuyển pha "setup"

    Note over H,G: PHASE 2: SIMULTANEOUS PLACEMENT (ĐẶT THUYỀN ĐỒNG THỜI)
    par Host đặt 5 tàu
        H->>H: Xếp / Vẽ 5 tàu [5,4,3,3,2] trên bàn riêng
        H->>S: Bấm [OK - Lock Fleet] (setupReady.host = true)
        S-->>G: Hiện badge: "Đối thủ ✓ Đã sẵn sàng"
    and Guest đặt 5 tàu
        G->>G: Xếp / Vẽ 5 tàu [5,4,3,3,2] trên bàn riêng
        G->>S: Bấm [OK - Lock Fleet] (setupReady.guest = true)
        S-->>H: Hiện badge: "Đối thủ ✓ Đã sẵn sàng"
    end
    S-->>H: Cả 2 đã OK -> Chuyển pha "battle" (Lượt: Host)
    S-->>G: Cả 2 đã OK -> Chuyển pha "battle" (Lượt: Host)

    Note over H,G: PHASE 3: TURN-BASED BOMBING (ĐẶT BOM THEO LƯỢT)
    loop Cho đến khi toàn bộ 17 ô tàu của 1 bên bị phá hủy
        H->>S: Bấm thả bom ô (x, y) trên Radar địch
        S-->>H: Phản hồi: Miss / Hit / Sunk Ship (+ lộ hình tàu nếu Sunk)
        S-->>G: Phản hồi trên bàn Own Fleet: Bom địch rơi tại (x, y)
        Note over H,G: Đổi lượt (hoặc bắn tiếp nếu bật Hit-Streak & vừa trúng)
        G->>S: Bấm thả bom ô (x2, y2) trên Radar địch
        S-->>G: Phản hồi: Miss / Hit / Sunk
        S-->>H: Phản hồi trên bàn Own Fleet
    end

    Note over H,G: PHASE 4: DONE & REVEAL
    S-->>H: Kết thúc -> Lộ toàn bộ tàu còn lại của đối thủ + Tỷ lệ chính xác
    S-->>G: Kết thúc -> Lộ toàn bộ tàu còn lại của đối thủ + Nút [Rematch]
```

### Xử lý Edge Cases quan trọng trong luồng 1v1
1. **Hết giờ Setup Timer:** Nếu 1 bên chưa bấm `OK` khi đồng hồ về `0`, hệ thống tự động giữ nguyên các tàu hợp lệ đã đặt, gọi thuật toán `Auto-Place` điền nốt các tàu còn thiếu theo đúng mode (`Classic` hoặc `Custom Shape`) và tự động Lock (`OK`) để trận đấu không bao giờ bị treo!
2. **Hết giờ Turn Timer:** Tự động chọn 1 ô chưa bắn ngẫu nhiên trên Radar địch và khai hỏa (hoặc tự khai hỏa các ô đã ghim trong `Salvo`), tránh người chơi cố tình AFK câu giờ.
3. **1v1 Local (Pass-and-Play trên 1 thiết bị):**
   - Thêm màn hình che toàn phần tối giản **Privacy Interstitial** (`"🛡 Chuyển máy cho Người chơi 2 — Bấm bất kỳ để bắt đầu đặt tàu"`), đảm bảo 2 người chơi chung 1 máy tính/tablet vẫn giữ bí mật vị trí đội tàu tuyệt đối!

---

## 5. Thiết kế AI Thông Minh cho Chế Độ Solo

Trong chế độ Solo, người chơi cũng trải qua **Pha Đặt Thuyền (`setup`) → Bấm `OK` → Pha Chiến Đấu (`battle`)** (hoặc bấm 1 nút `Auto & Fight` để vào bắn ngay trong 1 giây!). AI cũng tự đặt đủ 5 tàu hợp lệ theo đúng mode đang chọn (`Classic` hoặc `Custom Shape`) và bắn trả theo lượt:

| Độ khó AI | Chiến thuật trong `Classic Mode` | Chiến thuật trong `Custom Shape Mode` |
| --- | --- | --- |
| **Easy (Recruit)** | Bắn hoàn toàn ngẫu nhiên trên các ô chưa bắn; khi bắn trúng chỉ có 40% xác suất đuổi theo ô kề. | Bắn ngẫu nhiên; ít khi lần ra nhánh chéo của tàu biến hình. |
| **Normal (Commander)** | **Hunt & Target:** Khi `Hunt`, bắn ngẫu nhiên. Khi có `Hit` chưa chìm, đẩy 4 ô lân cận thẳng (`N, S, E, W`) vào hàng đợi `Target`; khi có >= 2 `Hit` cùng trục, khóa bắn dọc theo trục đó tới khi tàu chìm. | **8-Way Hunt & Target:** Khi có `Hit` chưa chìm, đẩy cả **8 ô lân cận (ngang, dọc, và 4 ô chéo!)** vào hàng đợi ưu tiên; loại bỏ ngay các ô thuộc tàu đã xác nhận chìm. |
| **Hard (Admiral)** | **Probability Density Heatmap + Checkerboard Parity:** Với mỗi tàu địch còn sống, thử trượt tất cả các vị trí ngang/dọc hợp lệ qua các ô chưa bắn (trừ ô `Miss` và vùng đệm nếu bật `No-Touch`), cộng trọng số xác suất vào từng ô. Khi đang có `Hit` chưa chìm, tăng trọng số ×10 cho các vị trí tàu đi qua cụm `Hit` đó → cực kỳ thông minh, bắn sắc như cao thủ! | **8-Way Cluster Heatmap:** Trong chế độ `Hunt`, rải đạn theo lưới thưa cách đều để bao phủ không gian nhanh nhất (tránh bắn cụm sát nhau lãng phí). Ngay khi có `Hit`, tính mật độ kết nối 8 hướng quanh mọi ô `Hit` chưa thuộc tàu chìm, ưu tiên ô tiếp giáp nhiều `Hit` nhất và tuân thủ biên `No-Touch` nếu đang bật! |

---

## 6. Thiết kế UX-UI Tối Giản (Minimum UI)

Mục tiêu tối thượng: **Dù có tới 2 bàn cờ và chế độ tự vẽ hình tàu, giao diện vẫn phải siêu sạch, nhìn vào biết cách bấm ngay mà không cần đọc sách hướng dẫn!**

### 6.1. Phase 1 — Lobby (Gọn gàng, tập trung cấu hình)

```text
+-----------------------+---------------------------------------------------+
| [ Solo ]   [ 1v1* ]   |                                                   |
| Sub: Online* | Local  |            BATTLESHIP — 1v1 LOBBY                 |
|                       |                                                   |
| [ InvitePanel ]       |    ● host_player       ✓ Ready                    |
| 🔗 Copy invite link   |    ● guest_player      … Waiting                  |
| [ Friend username ]   |                                                   |
|                       |    RULES (Host configures)                        |
|                       |    Grid:    [ 10×10* ] [ 8×8 ]                    |
|                       |    Fleet:   [ Classic ] [ ★ Custom Shape* ]       |
|                       |    Firing:  [ 1 Shot* ] [ Streak ] [ Salvo ]      |
|                       |    Spacing: [ Allow Touch* ] [ No-Touch ]         |
|                       |    Timers:  Setup [90s*] · Turn [30s*]            |
|                       |                                                   |
|                       |              [  ✓ READY TO DEPLOY  ]              |
+-----------------------+---------------------------------------------------+
```

### 6.2. Phase 2 — Setup Phase (Chỉ hiện 1 Bàn Cờ Lớn Duy Nhất!)

Thay vì hiển thị 2 bàn cờ nhỏ xíu ngay từ lúc đặt tàu, pha Setup **dành trọn 100% khu vực sân đấu cho bàn cờ của chính bạn** — giúp thao tác đặt/vẽ tàu bằng chuột hay ngón tay cực kỳ chính xác!

```text
+-----------------------+---------------------------------------------------+
| PHASE: DEPLOY FLEET   |  ⏱ 01:14        Opponent: … Placing ships         |
| Mode: ★ Custom 8-Way  |                                                   |
|                       |          A   B   C   D   E   F   G   H   I   J    |
| FLEET ROSTER (3/5)    |      1 [ . | . | . | . | . | . | . | . | . | . ]  |
| > [CAR] ●●●●●  5/5 ✓  |      2 [ . | ■━■ . | . | . | . | . | . | . | . ]  |
|   [BAT] ●●●●   4/4 ✓  |      3 [ . | . | ╲ | . | . | . | . | . | . | . ]  |
|   [CRU] ●●○    2/3    |      4 [ . | . | . ■━■ | . | . | . | . | . | . ]  |
|   [SUB] ○○○    0/3    |      5 [ . | . | . | . | . | . | ■ | . | . | . ]  |
|   [DES] ○○     0/2    |      6 [ . | . | . | . | . | ╱ | . | . | . | . ]  |
|                       |      7 [ . | . | . | . | ■ | . | . | . | . | . ]  |
| [ ⚡ Random Shapes ]  |      8 [ . | . | . | . | . | . | . | . | . | . ]  |
| [ ↺ Clear Ship    ]   |      9 [ . | . | . | . | . | . | . | . | . | . ]  |
|                       |     10 [ . | . | . | . | . | . | . | . | . | . ]  |
| [   OK · LOCK (3/5) ] |   Tip: Click/drag adjacent cells (horiz/vert/diag)|
+-----------------------+---------------------------------------------------+
```

- Khi chuyển sang **Classic Mode**, dòng tip đổi thành `Click to place · Press R or Right-Click to rotate` và nút `Random Shapes` đổi thành `⚡ Auto-Place` + `↻ Rotate`.
- Ngay khi bấm **`OK · LOCK FLEET`**:
  - Bàn cờ khóa chỉnh sửa, hiện lớp phủ kính mỏng tinh tế phía trên: `✓ Đã khóa đội hình — Đang chờ đối thủ bấm OK...`.
  - Không thể sửa tàu sau khi đã bấm OK (đảm bảo công bằng tuyệt đối).

### 6.3. Phase 3 — Battle Phase (Desktop Asymmetric Dual-Board & Mobile Tab)

Trên **Desktop**, bàn **Radar Địch (nơi bạn click thả bom)** lớn hơn rõ rệt (`~62%`), còn **Bàn Hạm Đội Của Mình** đặt gọn bên cạnh (`~38%`) để nhìn ngay tàu nào vừa trúng đạn:

```text
+--------------------+----------------------------------+----------------------+
| TURN INDICATOR     |    🎯 ENEMY RADAR (Your Target)  |  🛡 YOUR FLEET       |
| ● YOUR TURN (24s)  |   +----------------------------+ | +------------------+ |
| Firing: Classic    |   | A B C D E F G H I J        | | |  Own ships with  | |
|                    |   | 1 · · ○ · · · · · · ·      | | |  spine & enemy   | |
| ENEMY FLEET (3/5)  |   | 2 · ×━━×━━× · · · · · (S!) | | |  hits/misses     | |
|  [CAR 5] ■■■■■     |   | 3 · · · · · · ✕ · · ·      | | |  live markers    | |
|  [BAT 4] ■■■■      |   | 4 · · · · · · · · · ·      | | +------------------+ |
|  [CRU 3] ✕✕✕ SUNK  |   | ...                        | |                      |
|  [SUB 3] ■■■       |   |          [Hover Crosshair] | |  YOUR HP: 14 / 17    |
|  [DES 2] ✕✕  SUNK  |   +----------------------------+ |  ACCURACY: 44%       |
|                    |                                  |  [ 💬 Chat Rival ]   |
| [ 🏳 Resign ]      |   Last: You hit G3! · Enemy: B7  |                      |
+--------------------+----------------------------------+----------------------+
```

Trên **Mobile (`<= 860px`)**:
- Không ép 2 bàn cờ bé xíu cạnh nhau!
- Hiển thị **1 bàn cờ lớn toàn màn hình** cùng thanh chuyển tab cực gọn ngay phía trên:
  - `[ 🎯 Radar Địch (Bắn) ]`  |  `[ 🛡 Tàu Của Tôi (14/17) ]`
- Khi tới lượt địch bắn: Tự động hiện banner ngắn 1 giây `"Địch bắn D4 — TRÚNG!"` (kèm chấm đỏ nhấp nháy trên tab `Tàu Của Tôi`) hoặc tự trượt nhẹ sang xem nếu người dùng bật tuỳ chọn *Auto-Peek*.

### 6.4. Hệ thống ký hiệu Canvas & Âm thanh (Visual & Audio Feedback)

| Trạng thái ô | Biểu diễn đồ họa trên Canvas 2D | Âm thanh (`playSfx`) |
| --- | --- | --- |
| Ô chưa bắn (Fog) | Nền `#0b1324`, viền lưới siêu mảnh `rgba(56,189,248,0.12)` | — |
| Hover mục tiêu (Lượt mình) | Viền phát sáng `#38bdf8` + tâm ngắm chữ thập mảnh ở 4 góc ô + highlight nhãn hàng/cột (`G`, `3`) | `tick` *(rất nhẹ, optional)* |
| **Miss (Bắn trượt)** | Chấm tròn xám-xanh `#64748b` + vòng sóng nước tỏa nhẹ 250ms | `miss` / `impactSoft` |
| **Hit (Bắn trúng)** | Chấm lửa đỏ `#f87171` + dấu `✕` phát sáng + tia lửa ngắn | `impactMetal` |
| **Sunk (Đánh chìm tàu)** | Toàn bộ các ô của tàu chuyển nền đỏ-hổ phách đậm `#7f1d1d`, vẽ **đường xương (spine) vàng-cam `#fbbf24`** nối liền đúng hình dáng con tàu (ngang/dọc/chéo!) | `explosion` |
| Đặt/Vẽ 1 ô tàu hợp lệ | Khối bo góc màu riêng của tàu + nối spine mượt sang ô kề | `select` / `drop` |
| Lỗi đặt tàu (trùng / tách rời) | Chớp viền đỏ/vàng cam + rung nhẹ 2px | `error` |
| Bấm `OK / Lock Fleet` | Khóa bảng + hiệu ứng quét radar ngang qua bàn cờ | `confirmation` |
| Thắng / Thua trận | Lộ toàn bộ tàu đối thủ chưa bị tìm thấy (màu xám-cyan mờ) + bảng thống kê `Hits / Shots / Accuracy` | `win` / `gameover` |

---

## 7. Kiến trúc Dữ liệu & Chống Gian Lận (Fog of War & State Sync)

### 7.1. Cấu trúc dữ liệu cốt lõi

```ts
type ShipId = 'CAR' | 'BAT' | 'CRU' | 'SUB' | 'DES';

interface CellCoord {
  x: number;
  y: number;
}

interface PlacedShip {
  id: ShipId;
  length: 5 | 4 | 3 | 2;
  cells: CellCoord[]; // Đã kiểm duyệt liên thông 8-hướng (hoặc thẳng ở Classic)
}

interface BattleshipRules {
  gridSize: 10 | 8;
  fleetMode: 'classic' | 'custom-8way';
  firingMode: 'classic' | 'hit-streak' | 'salvo';
  noTouchBuffer: boolean;
  setupTimerSec: 0 | 60 | 90;
  turnTimerSec: 0 | 15 | 30;
}

interface ShotRecord {
  x: number;
  y: number;
  by: 'host' | 'guest';
  result: 'miss' | 'hit' | 'sunk';
  sunkShip?: PlacedShip; // Chỉ gắn vào shot khi con tàu bị đánh chìm hoàn toàn!
  turnIndex: number;
}

interface BattleshipMatchState {
  lobby: {
    owner: string;
    phase: 'lobby' | 'setup' | 'battle' | 'done';
    round: number;
    firstPlayer: 'host' | 'guest';
    ready: { host: boolean; guest: boolean };
    setupLocked: { host: boolean; guest: boolean };
    setupStartedAt: number | null;
    turnStartedAt: number | null;
    rules: BattleshipRules;
    result: {
      winner: 'host' | 'guest';
      reason: 'sunk-all' | 'resign' | 'forfeit';
    } | null;
  };
  battle: {
    turn: 'host' | 'guest';
    shots: ShotRecord[];
    sunkCounts: { host: number; guest: number };
  };
  // Xem mục 7.2 về cơ chế bảo mật tọa độ tàu!
  fleets: {
    hostCommitHash: string | null;
    guestCommitHash: string | null;
    hostFleetReveal?: PlacedShip[];  // Chỉ ghi đầy đủ khi phase === 'done'
    guestFleetReveal?: PlacedShip[]; // Chỉ ghi đầy đủ khi phase === 'done'
  };
}
```

### 7.2. Cơ chế Bảo mật Vị trí Tàu (Anti-Peek Fog of War)
Vì `matches.state` mặc định đọc được bởi cả 2 client (lưu tại cột `state_json` trong `server/src/db.mjs`), tài liệu thiết kế 2 tầng triển khai rõ ràng:
- **Tầng 1 (Tương thích ngay lập tức với schema hiện tại + không cần sửa DB):**
  - Ở pha `setup` và `battle`, tọa độ tàu đầy đủ chỉ lưu ở biến state/storage riêng của chủ nhân (`host`/`guest`) hoặc mã hóa kèm salt riêng + gửi **Commit Hash `SHA-256(fleetJson + salt)`** lên `matches.state`.
  - Khi P1 bắn ô `(x, y)`, P1 ghi `pendingShot: { x, y, seq }` lên `matches.state` (hoặc broadcast); client của P2 nhận sự kiện và tự động trả lời `{ result: 'miss' | 'hit' | 'sunk', sunkShip? }`.
  - Khi kết thúc trận (`done`), cả 2 công bố `fleetJson + salt`; mỗi client kiểm tra lại `SHA-256(fleetJson + salt) === commitHash` để **chứng minh 100% không ai gian lận đổi vị trí tàu giữa trận** (Cryptographic Commit-Reveal — hoạt động ngay cả với khách không cần tài khoản!).
- **Tầng 2 (Nâng cấp Production bằng Supabase RPC — khuyến nghị khi siết RLS):**
  - Thêm bảng `match_private_fleets(match_id, role, user_id, fleet_json)` với RLS chỉ chủ nhân đọc được, và 1 hàm SQL `rpc('battleship_fire_shot', ...)` chạy `security definer` để kiểm tra trúng/trượt/chìm phía server → không cần chờ đối thủ online mới phản hồi phát bắn và chống soi DevTools tuyệt đối!

---

## 8. Thuật toán Kiểm tra Tàu Biến Hình 8-Hướng (Core Spec cho Dev)

```ts
/** Kiểm tra một tập ô của tàu có liên thông 8 hướng (ngang, dọc, chéo) không. */
function isConnected8Way(cells: CellCoord[]): boolean {
  if (cells.length <= 1) return true;
  const key = (c: CellCoord) => `${c.x},${c.y}`;
  const cellSet = new Set(cells.map(key));
  const visited = new Set<string>();
  const queue: CellCoord[] = [cells[0]];
  visited.add(key(cells[0]));

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nk = `${cur.x + dx},${cur.y + dy}`;
        if (cellSet.has(nk) && !visited.has(nk)) {
          visited.add(nk);
          queue.push({ x: cur.x + dx, y: cur.y + dy });
        }
      }
    }
  }
  return visited.size === cells.length;
}
```

**Thuật toán vẽ đường xương (Spine Graph) tối giản & đẹp mắt:**
- Thay vì nối tất cả các cặp cạnh tạo thành mạng nhện rối mắt (ví dụ khối 2×2 sẽ bị chéo chữ X), xây dựng **Minimum Spanning Tree (ưu tiên cạnh ngang/dọc trọng số `1`, cạnh chéo trọng số `1.4`)** trên các ô của từng con tàu và chỉ vẽ nét nối trên các cạnh thuộc cây khung đó!
- Kết quả: Khối `2×2` nối gọn thành khung vuông sạch sẽ, hình tia sét chéo nối gọn thành dải zigzag 45° cực kỳ thẩm mỹ!

---

## 9. Danh sách Edge Cases & Tiêu chí Nghiệm thu (QA Checklist)

- [ ] Luồng 1v1 đi đúng 4 pha `lobby` → `setup` → `battle` → `done`; không thể bắn khi đối thủ chưa bấm `OK`.
- [ ] Ở `Custom Shape Mode`, không thể bấm `OK` nếu thiếu tàu, thiếu ô, chồng ô, vi phạm `No-Touch` (nếu bật), hoặc có tàu nào không thỏa `isConnected8Way()`.
- [ ] Gỡ 1 ô cầu nối ở giữa tàu biến hình hiện cảnh báo trực quan ngay lập tức và hướng dẫn nối lại mà không làm mất toàn bộ tàu.
- [ ] Khi đánh chìm tàu địch ở `Custom Shape Mode`, đường xương (spine) hiện rõ hình thù thật của con tàu vừa chìm.
- [ ] AI Solo ở `Custom Shape Mode` tự sinh tàu biến hình hợp lệ và biết đuổi theo cả 8 hướng (bao gồm ô chéo) sau khi bắn trúng.
- [ ] Hết `Setup Timer` tự động xếp nốt tàu hợp lệ và Lock; hết `Turn Timer` tự động bắn ô trống hợp lệ.
- [ ] Responsive mượt trên mobile `<= 640px` với tab chuyển giữa Radar Địch và Tàu Của Tôi; hỗ trợ kéo ngón tay vẽ tàu (`touch-action: none` trên canvas khi đang vẽ).
- [ ] Xuất `onExtraStatsChange` gồm `Enemy Ships` (ví dụ `3/5`), `Accuracy` (`46%`), và `Turn` / `Round`.
