# ORZ Games — Bộ Tài Liệu Thiết Kế Game (GDD) Redesign

> **Phiên bản:** 1.0  
> **Phạm vi:** Redesign toàn diện 3 tựa game lõi: **Neon Snake**, **Battleship**, và **Othello**  
> **Nền tảng mục tiêu:** ORZ Games Web Arcade (`Vite 6 + React 19 + TypeScript 5.8 + Canvas 2D + Supabase Realtime`)

---

## 1. Mục lục bộ GDD

| # | Tựa game | Slug hiện tại | Thư mục mã nguồn | Tài liệu GDD chi tiết | Điểm nhấn Redesign |
| :-: | --- | --- | --- | --- | --- |
| 0 | **Kiến trúc, UX-UI & Chat 1-1** | — | `src/components/`, `src/lib/` | `docs/gdd/README.md` *(file này)* | Hệ thống Minimalist Layout, Shared 1v1 Lobby, Sync Protocol & **Hệ thống Chat 1-1** |
| 1 | **ASTRAL ARCANA ★ Flagship** | `astral-arcana` | `src/games/astral-arcana/` | [astral-arcana-gdd.md](./astral-arcana-gdd.md) | **Game chủ đạo:** Trải bài Tarot 3D Xuôi/Ngược, chuỗi combo & VFX 12 Cung Hoàng Đạo, **Xây Vòm Trời 12 Cung** dài hạn, Quẻ Ngày & 1v1 Duel of Fate |
| 2 | **ECHO VOYAGER** | `echo-voyager` | `src/games/echo-voyager/` | [echo-voyager-gdd.md](./echo-voyager-gdd.md) | **Game luyện Speaking tiếng Anh:** Nhịp điệu Shadowing sóng âm, Hội thoại nhập vai phân nhánh (Guided & Freestyle), Phản xạ 60s, Xây Sky Lounge 8 thành phố & **1v1 / Co-op Voice qua WebRTC** |
| 3 | **Neon Snake** | `snake` | `src/games/snake/` | [neon-snake-redesign.md](./neon-snake-redesign.md) | Độ khó & Map Classic, Bonus Orb, 1v1 Dual-Arena Sabotage & Shared Arena (Online + Local) |
| 4 | **Battleship** | `battleship` | `src/games/battleship/` | [battleship-redesign.md](./battleship-redesign.md) | Flow `Ready → Setup → OK → Turn Battle`, AI 3 cấp xác suất, **Chế độ Tự Chọn Dạng Thuyền (8-hướng)** |
| 5 | **Othello** | `othelo` | `src/games/othelo/` | [othello-redesign.md](./othello-redesign.md) | Chuẩn luật WOF (Pass đúng luật), AI 4 cấp Minimax/Alpha-Beta, Handicap, 1v1 Online/Local & Flip Animation |
| 6 | **FISHING ISLAND** (đang thiết kế) | `fishing-island` | `src/games/fishing-island/` | [fishing-island-gdd.md](./fishing-island-gdd.md) | **Game 3D đầu tiên:** đảo chung 16 người + đảo riêng theo mã, câu cá gacha theo chất lượng cần/dây/móc/mồi (mồi giả mặc định vĩnh viễn), bán cá/cua/cổ vật đổi Xu, chat bong bóng trên đầu + **spatial voice theo khoảng cách**, tùy chọn nhân vật |

---

## 2. Tầm nhìn Redesign & Vấn đề của bản hiện tại

Cả 3 tựa game hiện đã có mặt trên ORZ Games nhưng mới dừng ở mức prototype sơ khai hoặc thiếu tính năng đối kháng đồng bộ so với chuẩn mới của `Minesweeper` và `Tic-Tac-Toe`:

| Game | Hiện trạng trong repo | Mục tiêu sau Redesign |
| --- | --- | --- |
| **Neon Snake** | Chỉ có Solo 20×20 cứng, 1 mức tốc độ, chưa gắn SFX, chưa có 1v1. | Đủ tùy chọn kinh điển (tốc độ, kích thước lưới, xuyên tường, map chướng ngại, Golden Core) + **Solo vs AI** + **1v1 Local & Online** (2 thể thức: Dual-Arena Race & Shared Arena). |
| **Battleship** | Bàn 8×8 chỉ bấm tìm tàu tĩnh (AI không bắn lại), 1v1 là placeholder hai bảng Solo đặt cạnh nhau. | Trận hải chiến hoàn chỉnh 10×10 / 8×8, AI bắn lại thông minh 3 cấp độ, luồng **1v1 chuẩn `Ready → Đặt tàu đồng thời → OK → Bắn bom theo lượt`**, và chế độ độc đáo **Tự Chọn Dạng Thuyền (8-hướng ngang/dọc/chéo)**. |
| **Othello** | Hiển thị ô vuông thô, **lỗi logic kết thúc sớm khi 1 bên hết nước thay vì Pass**, AI chỉ chọn ô hợp lệ đầu tiên, chưa có Lobby/Ready. | Chuẩn luật Othello quốc tế (Pass mượt, hòa/thắng chính xác), giao diện quân cờ 3D-flip tối giản, AI 4 cấp độ (từ Novice đến Grandmaster Alpha-Beta), Handicap, Opening Variants, 1v1 Online & Local. |

---

## 3. Triết lý UX-UI Tối Giản (Minimum UI Design System)

Toàn bộ 3 game tuân thủ chung một ngôn ngữ giao diện tối giản của ORZ Games (đồng nhất với `src/styles/global.css`, `GameShell`, `TicTacToe`, `Minesweeper`): **"Sân chơi chiếm 75–85% tầm nhìn, điều khiển chỉ hiện đúng thứ cần thiết tại đúng pha chơi."**

### 3.1. Nguyên tắc cốt lõi (4 Luật Minimum UI)

1. **Một bố cục thống nhất (Unified Asymmetric Stage):**
   - Bên ngoài đã có `GameShell` (cột stats hẹp `132px` bên trái + `.game-shell-stage` ở giữa).
   - Bên trong `.game-shell-stage`, mỗi game chia làm đúng **2 vùng**:
     - **Left Control Column (`220px–240px`)**: Chọn Mode (`Solo` / `1v1`), bộ chọn luật nhỏ gọn (Segmented Pills), Lobby/Ready/InvitePanel, Trạng thái lượt hiện tại.
     - **Primary Play Area (`flex: 1`)**: Bàn cờ Canvas 2D độ phân giải cao (`devicePixelRatio`), căn giữa, tự co giãn theo `100dvh` và tự bung tối đa khi bật **Fullscreen**.
2. **Ẩn thông tin thừa theo pha (Progressive Disclosure):**
   - Đang chơi (`running` / `battle`): khóa & thu gọn các tùy chọn cài đặt thành 1 dòng badge ngắn gọn (ví dụ: `10×10 · Custom Shape · Hit-Streak`) để màn hình cực thoáng.
   - Đang ở Lobby (`lobby`): không hiển thị bàn cờ rác, hoặc hiển thị bản xem trước mờ làm nền nhẹ.
3. **Giao tiếp bằng tín hiệu thị giác thay vì văn bản dài:**
   - Dùng **màu ngữ nghĩa**, **chấm trạng thái**, **viền phát sáng (glow)** và **micro-animation** thay cho pop-up hoặc đoạn hướng dẫn dài.
   - Không dùng modal chồng chéo gây đứt mạch — mọi thao tác chọn luật, Ready, đặt tàu, tái đấu đều nằm trực tiếp ngay trong stage.
4. **Hỗ trợ cả Desktop & Mobile (`<= 860px`):**
   - Trên màn hình hẹp (`<= 860px`), cột điều khiển trái tự xếp gọn lên trên (hoặc thanh bar 1 hàng), bàn cờ chiếm `100%` chiều rộng và tương tác cảm ứng trực tiếp (touch/tap/swipe/drag) mà không cần cuộn trang.

### 3.2. Khung bố cục chuẩn (Desktop & Mobile)

```text
DESKTOP (inside .game-shell-stage)
+----------------------+----------------------------------------------------+
| SLIM SIDEBAR (230px) |              PRIMARY PLAY AREA (flex: 1)           |
|                      |                                                    |
| [ Solo ]  [ 1v1 ]    |                                                    |
| -------------------- |                                                    |
| Panel: Rules / Mode  |                 +----------------------+           |
| (Segmented pills)    |                 |                      |           |
| -------------------- |                 |   HIGH-DPI CANVAS    |           |
| Panel: Status / Turn |                 |   (Auto-fit Stage)   |           |
| & Player Roster      |                 |                      |           |
| -------------------- |                 +----------------------+           |
| [ Primary Action ]   |                                                    |
| (Ready / OK / Start) |           [ Optional Slim HUD / Tab Bar ]          |
+----------------------+----------------------------------------------------+

MOBILE (<= 860px)
+------------------------------------------+
| [ Solo ] [ 1v1 ]   [ Compact Rule Pill ] |
+------------------------------------------+
|  Status Bar: Your Turn / Timer / Score   |
+------------------------------------------+
|                                          |
|           FULL-WIDTH CANVAS              |
|            (Touch Ready)                 |
|                                          |
+------------------------------------------+
| [ Action Bar / D-Pad / Board Tab Toggle ]|
+------------------------------------------+
```

### 3.3. Bảng màu & Token chung (Kế thừa `src/styles/global.css`)

| Vai trò | Token / Mã màu | Ứng dụng trong 3 game |
| --- | --- | --- |
| Nền sân đấu Canvas | `#070b14` | Nền bảng Snake, Radar Battleship, khung viền Othello |
| Nền bề mặt panel | `rgba(15, 23, 42, 0.72)` | Panel sidebar, thẻ người chơi, thanh trạng thái |
| Viền mảnh tinh tế | `--border-subtle` (`rgba(148,163,184,0.14)`) | Kẻ lưới mờ, khung panel không gây rối mắt |
| Người chơi 1 / Host / Tích cực | `#34d399` (Emerald) / `#38bdf8` (Sky) | Rắn P1, Tàu bản thân, Quân Đen-Cyan, Trạng thái Ready |
| Người chơi 2 / Guest / Đối thủ | `#fb7185` (Rose) / `#f87171` (Coral) | Rắn P2, Đạn trúng tàu địch, Quân Trắng-Coral |
| Điểm nhấn đặc biệt / Cảnh báo | `#fbbf24` (Amber) | Golden Core (Snake), Cảnh báo ô tàu chưa liền (Battleship), Pass Turn (Othello) |
| Phản hồi phụ / Nước đi hợp lệ | `#a855f7` (Purple) / `rgba(56,189,248,0.22)` | Ghost preview, gợi ý ô hợp lệ, hiệu ứng combo |

---

## 4. Kiến trúc Chế độ 1v1 & Đồng bộ Realtime chung

Cả 3 game dùng chung hạ tầng multiplayer sẵn có tại `src/lib/multiplayer.ts`, `src/components/InvitePanel.tsx`, và bảng `matches` trong `server/src/db.mjs` (kèm fallback localStorage khi chạy offline).

### 4.1. Luồng vòng đời trận đấu 1v1 chuẩn (Shared Match State Machine)

```mermaid
stateDiagram-v2
    [*] --> Idle: Chọn tab 1v1
    Idle --> WaitingGuest: Host tạo link / gửi Invite
    WaitingGuest --> Lobby: Guest mở link ?match=ID&mode=online
    Lobby --> Lobby: Host chỉnh Rules / 2 bên bấm Ready
    Lobby --> SetupPhase: "Cả 2 Ready (Chỉ Battleship)"
    Lobby --> Running: "Cả 2 Ready (Snake / Othello)"
    SetupPhase --> Running: "Cả 2 hoàn tất đội hình & bấm OK"
    Running --> Done: Có người thắng / Hòa / Đầu hàng / Hết giờ
    Done --> Lobby: Bấm Tái đấu (Đổi lượt đi trước, reset Ready)
```

### 4.2. Quy tắc phân vai & đồng bộ dữ liệu

| Cơ chế | Chi tiết kỹ thuật |
| --- | --- |
| **Tạo & Vào phòng** | Host gọi `InvitePanel` -> `createMatch(gameId, initialState)` tạo URL `/play/<gameId>?match=<id>&mode=online`. Guest mở link hoặc chấp nhận từ `InboxModal` -> `joinMatch(matchId, guestUsername)`. |
| **Phân quyền chỉnh luật** | Chỉ **Host** được thay đổi cấu hình phòng ở pha `lobby` (lưới, độ khó/biến thể, timer). Khi Host đổi luật, **trạng thái `ready` của cả 2 tự reset về `false`** để tránh trường hợp Host lén đổi luật sau khi Guest đã bấm Ready! |
| **Tương tác xã hội** | Tích hợp trực tiếp với **Hệ thống Chat 1-1** (Mục 5): gắn `<ChatTrigger username={opponentName} userId={opponentUserId} />` ngay trên tên đối thủ trong Lobby/bảng tỷ số để mở nhanh khung chat 1-1 mà không rời trận. |
| **Mất kết nối / Rời phòng** | Lưu `lastHeartbeat` hoặc dùng Supabase Realtime Presence; nếu đối thủ mất tín hiệu quá `30s` trong pha đang chơi, hiện banner nhẹ `"Đối thủ đang mất kết nối (20s)..."` và cho phép **Nhận thắng (Claim Win)** hoặc tiếp tục chờ. |
| **Đổi lượt công bằng khi Rematch** | Lưu `round: number` và `firstPlayer: 'host' | 'guest'`. Mỗi khi chuyển từ `done` về `lobby` cho ván mới, tự động đảo `firstPlayer` để không bên nào bị thiệt đi sau liên tục. |
| **Tối ưu độ trễ theo thể loại** | **Turn-based (Battleship, Othello):** Ghi trực tiếp vào `matches.state` JSONB với optimistic UI + stale check trước khi commit (giống `TicTacToe.tsx`).<br>**Realtime Action (Neon Snake):** Kết hợp `matches.state` cho trạng thái Lobby/Kết quả + **Supabase Realtime Broadcast channel** (`snake-live:<matchId>`) cho gói tin vị trí/input độ trễ thấp (50–150ms, không ghi DB liên tục mỗi tick). |

### 4.3. Hỗ trợ Local 1v1 (2 người chơi chung thiết bị)

Bên cạnh **1v1 Online**, người chơi có thể chọn nhanh **1v1 Local** ngay trong tab `1v1` mà không cần tạo link hay đăng nhập:
- **Neon Snake Local 1v1:** 2 người dùng chung bàn phím (`WASD` vs `Arrow Keys`) trên cùng 1 đấu trường 60fps — cực kỳ vui khi ngồi cạnh bạn bè!
- **Othello Local 1v1:** Chơi chuyền tay (Pass-and-Play) trực tiếp trên 1 bàn cờ duy nhất.
- **Battleship Local 1v1:** Chế độ Pass-and-Play có **màn hình che trung gian (Privacy Shield: "Đưa máy cho Người chơi 2 — Bấm để tiếp tục")** giữa giai đoạn Đặt tàu P1 → Đặt tàu P2 và giữa các lượt bắn!

---

## 5. Hệ thống Chat 1-1 Toàn Cục (Direct Message System)

> **Mã nguồn nền tảng:** `src/lib/chat.ts`, `src/components/chat/ChatProvider.tsx`, `src/components/chat/ChatDock.tsx`, `src/components/chat/ChatTrigger.tsx`, bảng `chat_messages` trong `server/src/db.mjs`.

Chat 1-1 hoạt động xuyên suốt mọi trang (từ trang chủ Hub cho tới khi đang ở trong phòng chơi Snake, Battleship, Othello), thiết kế theo phong cách **tối giản, nổi gọn ở cạnh phải** để không che khuất bàn cờ.

### 5.1. Hai chức năng cốt lõi

1. **Bắt đầu chat 1-1 bằng Username:**
   - Ngay đầu bảng Chat có ô nhập nhanh **`Nhập username (ví dụ: alice hoặc @alice)`** + nút **`Chat`** (hoặc bấm `Enter`).
   - **Quy trình xử lý:**
     1. Tự động chuẩn hóa chuỗi nhập: cắt khoảng trắng hai đầu và bỏ tiền tố `@` nếu người dùng gõ `@username`.
     2. Kiểm tra hợp lệ bằng `validateUsername()` và chặn trường hợp tự chat với chính mình (hiện thông báo lỗi mảnh ngay dưới ô nhập: `"Bạn không thể tự nhắn tin với chính mình."`).
     3. Tra cứu `resolveChatPeer(username)` trong bảng `profiles` (online) hoặc tạo peer cục bộ (offline fallback). Nếu không tìm thấy tài khoản online → báo rõ `"Không tìm thấy người chơi có username này."`.
     4. Hợp lệ → **mở ngay cửa sổ chat 1-1** với người đó đồng thời **ghim họ xuất hiện ngay trong danh sách user đang chat** (kể cả trước khi gửi tin nhắn đầu tiên!).
   - Ngoài việc nhập tay username, người chơi cũng có thể bấm trực tiếp vào tên đối thủ (`<ChatTrigger>`) trong Lobby hoặc màn hình 1v1 của cả 3 game để mở ngay khung chat 1-1 tương ứng.

2. **Hiển thị Danh sách các User bạn đang chat (Active & Recent Chat List):**
   - Bảng Chat trượt từ cạnh phải hiển thị **danh sách toàn bộ user mà bạn đang có đoạn chat 1-1**, tổng hợp từ:
     - **Các cuộc chat đang mở hiện tại (`openChats`)** — kể cả cuộc chat vừa nhập username bắt đầu và chưa gửi tin nào.
     - **Các cuộc chat đã lưu trữ (`conversations`)** — tự động đồng bộ realtime khi có tin nhắn mới đến.
   - **Sắp xếp thông minh:** Ưu tiên theo thời điểm hoạt động gần nhất (`lastAt` mới nhất lên đầu; cuộc chat vừa khởi tạo đứng đầu cho tới khi có hoạt động mới).
   - **Thông tin tối giản trên mỗi dòng user:**
     - **Avatar chữ cái đầu** (hình tròn gradient gọn `30px`) + chấm xanh nhỏ nếu cửa sổ chat của user đó đang mở.
     - **Username** (in đậm khi có tin chưa đọc).
     - **Dòng xem trước (Preview):** Tin nhắn gần nhất (cắt gọn 1 dòng) hoặc `"Bắt đầu trò chuyện..."` nếu vừa mới mở.
     - **Metadata phải:** Giờ tin cuối (`HH:mm`) + **Badge số tin chưa đọc** (`1..9+`).
   - Bấm vào bất kỳ user nào trong danh sách sẽ lập tức **mở rộng / focus** cửa sổ chat 1-1 với người đó (nếu đang thu gọn thì bung ra ngay).

### 5.2. Wireframe UX-UI Tối Giản của Chat 1-1

```text
DESKTOP (Nổi gọn phía phải, không che sân game)
                                      +------------------------+  +----+
                                      | Chats               [✕]|  | 💬 | <- Rail nút nổi
                                      | Tin nhắn được lưu trữ theo chính sách lưu trữ|  | (3)|    (Tổng unread)
                                      |------------------------|  +----+
                                      | [ @username... ] [Chat]|  <- Nhập username bắt đầu 1-1
                                      |------------------------|
                                      | ĐANG CHAT (3)          |  <- List user đang chat
  +------------------------+          | ● [A] alice       19:42|
  | [A] alice        ▾  ✕  |          |       "Ván nữa nhé!" (2)|
  |------------------------|          |   [B] bob         19:15|
  |  Hey, chơi Battleship? |          |       "Tàu chữ Z ác!"  |
  |                19:40   |          | ● [C] charlie      Mới |
  |         Ok tạo phòng!  |          |       "Bắt đầu chat..."|
  |                19:41   |          |                        |
  |------------------------|          |------------------------|
  | [ Nhắn tin... ] [ Gửi ]|          | Lưu trữ có kiểm soát (RLS) |
  +------------------------+          +------------------------+
  ^ Cửa sổ chat 1-1 (tối đa 3 cửa sổ song song, thu gọn thành thanh mảnh khi đang tập trung chơi)
```

- **Trên Mobile (`<= 640px`):** Nút rail `💬` giữ gọn bên mép phải; khi mở danh sách hoặc khung chat 1-1, chỉ hiển thị **1 bảng/cửa sổ duy nhất** vừa màn hình để không vỡ layout, đóng lại bằng 1 chạm `✕` để quay ngay về bàn cờ.

### 5.3. Quy chuẩn tương tác giữa Chat 1-1 và 3 Game Redesign

| Quy tắc | Yêu cầu chi tiết |
| --- | --- |
| **Cô lập phím tắt (Input Focus Guard)** | Toàn bộ listener bàn phím trong **Neon Snake** (`Arrow*`, `WASD`, `Space`, `P`, `Enter`), **Battleship** (`R`), và **Othello** PHẢI bỏ qua sự kiện khi `document.activeElement` nằm trong `input`, `textarea`, hoặc `[contenteditable]` → người chơi gõ chat trong trận tuyệt đối không làm rắn rẽ hay xoay tàu ngoài ý muốn! |
| **Thu gọn nhanh khi đang đấu** | Cửa sổ chat hỗ trợ bấm `▾` thu gọn xuống chỉ còn thanh tiêu đề mảnh ở mép dưới phải (vẫn hiện badge tin chưa đọc) để vừa theo dõi tin nhắn từ bạn bè vừa giữ thoáng 100% bàn cờ. |
| **Chính sách lưu trữ & Bảo mật** | Mọi tin nhắn chỉ 2 bên tham gia đọc được (RLS `sender_id` / `recipient_id`) và được lưu trữ lâu dài có kiểm soát: không tự xóa theo thời gian; chỉ xóa khi hết căn cứ lưu trữ, theo yêu cầu hợp lệ của người dùng hoặc yêu cầu của cơ quan có thẩm quyền. |
| **Trạng thái chưa đăng nhập** | Khi chưa đăng nhập, vẫn hiển thị nút `💬` kèm thông báo gọn `"Đăng nhập để nhắn tin 1-1 với người chơi khác"` (hoặc mở nhanh `AuthModal`) thay vì ẩn hoàn toàn gây khó hiểu. |

### 5.4. Các điểm nâng cấp cần bổ sung vào `ChatDock.tsx` / `ChatProvider.tsx` hiện tại

Khi triển khai redesign, tinh chỉnh nhẹ 4 điểm sau trên hệ thống chat sẵn có để khớp 100% trải nghiệm trên:
1. **Chuẩn hóa `@username`:** Tự động cắt dấu `@` ở đầu chuỗi nhập trong `handleStartChat` (vì placeholder gợi ý `Message @username` nhưng `validateUsername` hiện từ chối ký tự `@`).
2. **Hiển thị ngay user vừa bắt đầu chat trong danh sách:** Hợp nhất `openChats` vào danh sách hiển thị của `ChatDock` để ngay khi nhập username và bấm `Chat`, user đó hiện ngay trong list "Đang chat" chứ không phải đợi gửi xong tin nhắn đầu tiên.
3. **Thông báo lỗi tự chat rõ ràng:** Hiển thị thông báo cụ thể khi người dùng nhập trùng username của chính mình thay vì im lặng xóa ô nhập.
4. **Đánh dấu cuộc chat đang mở (`active`):** Thêm chấm trạng thái / viền nhẹ trên dòng user tương ứng trong danh sách khi cửa sổ chat 1-1 của người đó đang mở trên màn hình.

---

## 6. Quy chuẩn Kỹ thuật chung (Tương thích tuyệt đối với ORZ Games)

1. **Tích hợp `GameShell` (`GameComponentProps`):**
   - **Điểm số thuộc về game, không phải hub.** Game tự giữ điểm trong state, tự lưu best qua `createGameStorage('<game-id>')`, và tự render HUD của mình (`<GameHud score best stats />` từ `@/components/GameHud`) trong layout riêng. Hub không còn nhận/báo điểm (`onScoreChange`/`onHighScoreChange`/`onExtraStatsChange` đã bị loại bỏ); thẻ hub không còn badge `Best`.
   - Xuất tối đa **2–3 chỉ số gọn nhất** vào `GameHud` (ví dụ: Timer, Round, Fleet HP / Discs).
2. **Dọn dẹp vòng đời khi Restart:**
   - Vì nút `↻ Restart` của `GameShell` remount component (`sessionKey++`), mọi game **bắt buộc** cleanup `requestAnimationFrame`, `setInterval`, `setTimeout`, `ResizeObserver`, keyboard/pointer listeners, Web Worker (nếu dùng cho AI Othello), và Supabase Realtime channels trong `useEffect` cleanup.
3. **Âm thanh (`src/lib/audioAssets.ts`):**
   - Tận dụng 100% bộ `SfxName` có sẵn (`click`, `select`, `drop`, `error`, `confirmation`, `switch`, `tick`, `impactMetal`, `impactWood`, `impactSoft`, `explosion`, `boom`, `collect`, `bong`, `move`, `rotate`, `miss`, `win`, `gameover`) — không tăng bundle size, không cần tải asset ngoài.
4. **Phạm vi CSS & TypeScript:**
   - Plain CSS với prefix theo game (`snake-*`, `battleship-*`, `othelo-*`), tuyệt đối không đụng global selector.
   - TypeScript strict (`noUnusedLocals`, `noUnusedParameters`, không dùng `any`).
   - Game được tự phát hiện từ `config.yml` trong thư mục game (native: `src/games/<game-id>/config.yml`); lazy-load qua `import.meta.glob` trong `src/games/registry.ts` — không cần đăng ký tay, không còn `meta.ts`.

---

## 7. Lộ trình Triển khai Đề xuất (Implementation Roadmap)

| Giai đoạn | Hạng mục | Độ phức tạp | Lý do ưu tiên |
| --- | --- | :---: | --- |
| **Phase 1** | **Othello Redesign** (`src/games/othelo/`) | Trung bình | Sửa ngay bug luật Pass nghiêm trọng của bản cũ; cơ chế turn-based khớp 100% với hạ tầng `matches.state` đã chạy ổn ở `TicTacToe`. |
| **Phase 2** | **Battleship Redesign** (`src/games/battleship/`) | Cao | Trọng tâm sáng tạo nhất (Placement Phase đồng thời + Custom 8-Way Ship Shapes + AI xác suất + Fog of War). |
| **Phase 3** | **Neon Snake Redesign** (`src/games/snake/`) | Trung bình - Cao | Nâng cấp mượt 60fps interpolation, Classic Options, Local 1v1 Shared Arena, và Online 1v1 (Dual-Arena Sabotage + Broadcast Shared Arena). |
| **Phase 4** | **Tinh chỉnh Chat 1-1 & Cross-Game QA** | Thấp | Bổ sung 4 tinh chỉnh UX của Chat 1-1 (`@username`, hiển thị user đang mở chat trong list, input focus guard), kiểm tra responsive mobile (`<= 640px`), Fullscreen mode, và `npm run typecheck && npm run build`. |
