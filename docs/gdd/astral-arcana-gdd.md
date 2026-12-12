# GDD: ASTRAL ARCANA — Vòm Trời 12 Cung Hoàng Đạo

> **Vai trò sản phẩm:** **Flagship Game (Tựa game chủ đạo)** của **ORZ Games** (`https://games.orzntg.id.vn`)  
> **Game ID (slug):** `astral-arcana` (`src/games/astral-arcana/`)  
> **Thể loại:** Interactive Tarot Strategy · Roguelite Combo Engine · Persistent Celestial Sanctuary Builder  
> **Nền tảng:** Web Browser (Desktop & Mobile Touch) — `React 19 + TypeScript 5.8 + High-DPI Canvas 2D + CSS 3D Foil + Web Audio`  
> **Lưu trữ:** `localStorage` (`createGameStorage('astral-arcana')`) + **backend tự host trên VPS VN** (`server/`, nginx `/api` + `/realtime`) — *không dùng Supabase*  
> **Bảng màu chủ đạo:** Midnight Sky `#040817` · Celestial Gold `#fcd34d` · Starlight Blue `#7dd3fc` · Eclipse Violet `#a78bfa` · Rose Flare `#fb7185`  
> **Ngôn ngữ:** Song ngữ **EN / VI**, toggle ngay trong game, **mặc định EN**  
> **Phiên bản tài liệu:** `1.1` — Core Loop, Cascade & Combo, Void Economy, Placement Sparks, Tier Objectives, Lore/Codex/Story, Technical Blueprint

### Trạng thái triển khai

| Hạng mục | Trạng thái |
| --- | --- |
| Phase 1 — Core Tarot Engine, 3D Foil, Tinh Đồ 3/5/7, 5 Góc Chiếu | ✅ Hoàn thành |
| Phase 2 — Vòm Trời 12 Cung, Thiên Cầu Nghi, Sương Sao, Grimoire | ✅ Hoàn thành |
| Phase 3 — Quẻ Ngày, mùa/trăng thật, Hero Flagship (tiếng Anh) | ✅ Hoàn thành |
| Phase 4 — Duel of Fate Local + Online (invite link) | ✅ Hoàn thành |
| Cascade theo từng lá + Void Economy + Placement Sparks + Tier Objectives | ✅ Hoàn thành |
| Hệ thống Cốt truyện (Lore trên lá · Codex · Story Beats) | ✅ Hoàn thành |
| Thăm Vòm Trời bạn bè / Gửi Sao Ước / Cloud sync đa thiết bị | ⏳ Chưa làm (cần endpoint sanctuary ở backend) |

---

## 1. Tầm Nhìn & Trụ Cột Thiết Kế (Vision & Pillars)

### 1.1. Elevator Pitch
**ASTRAL ARCANA** là tựa game chủ đạo gắn liền với bản sắc bầu trời chiêm tinh của **ORZ Games**, kết hợp giữa **lối chơi trải bài Tarot tương tác có chiều sâu chiến thuật** (*tương tự tinh thần gây nghiện của Balatro × Slay the Spire × nghệ thuật chiêm tinh*) và **hành trình xây dựng lâu dài một Vòm Trời 12 Cung Hoàng Đạo sống động (Celestial Sanctuary)** qua từng ngày quay lại.

Mỗi lần vào game, người chơi rút và xoay những lá bài Tarot ánh kim lấp lánh (xuôi **Ánh Sáng** hoặc ngược **Nguyệt Thực**), thả chúng lên **Tinh Đồ (Celestial Spread)** để kích hoạt chuỗi phản ứng **12 Cung Hoàng Đạo** ngoạn mục trên bầu trời sao, thu hoạch tinh hoa vũ trụ và **thắp sáng từng chòm sao, xây dựng công trình thiên văn và tinh chỉnh bầu trời đêm của riêng mình**.

### 1.2. Bốn Trụ Cột Cốt Lõi (4 Design Pillars)
1. **Tương Tác Tarot Giàu Xúc Giác (Tactile Tarot Alchemy):**
   - Mỗi lá bài là một tác phẩm nghệ thuật tỉ lệ **`2 : 2.3`** (rộng hơn Tarot cổ điển `2 : 3.4` để chứa đủ mô tả hiệu ứng + dòng lore mà **không tràn ra ngoài layer**), có hiệu ứng **nghiêng 3D theo con trỏ, ánh kim holographic foil** và cơ chế **Xoay Xuôi / Ngược (`Upright` ↔ `Reversed`)** thay đổi hoàn toàn chiến thuật ngay trên tay. Kích thước theo `clamp(124px, min(13vw, 20vh), 168px)` để lá luôn to hơn bản cũ `148px`.
   - Kéo-thả mượt lên bàn tinh đồ với dây sao phát sáng (magnetic constellation threads) nối tự động đến các ô tương thích.
2. **Hiệu Ứng 12 Cung Hoàng Đạo Làm Linh Hồn (Living 12-Zodiac Spectacle):**
   - 12 cung không phải lớp vỏ trang trí — mỗi cung sở hữu **1 bản sắc cơ chế riêng**, **1 hiệu ứng thuận chiều**, **1 hiệu ứng ngược chiều**, **1 công trình thiên văn riêng**, và **1 hoạt ảnh chòm sao Canvas 2D độc bản** vẽ đúng tọa độ các ngôi sao thật của cung đó.
3. **Lối Chơi Chiến Thuật Gây Nghiện Cao (Deep & Juicy Core Loop):**
   - Mỗi phiên trải bài dài **4–7 phút**, cấu trúc 3 tầng (*Hoàng Hôn → Nửa Đêm → Thiên Đỉnh*) với hệ thống **Góc Chiếu Chiêm Tinh (Tam Hợp, Hợp Tinh, Nguyệt Thực Đối Xung, Đại Thập Tự)** tạo chuỗi nhân điểm & kích hoạt liên hoàn (chain cascades) cực đã mắt và đã tai.
4. **Quay Lại Mỗi Ngày Để Kiến Tạo Bầu Trời Riêng (Meaningful Long-Term Building):**
   - Mọi ván chơi (dù thắng hay dừng giữa chừng) đều mang tài nguyên về **Vòm Trời Riêng (Personal Celestial Dome)** để nâng cấp 12 Thánh Địa Hoàng Đạo (5 bậc/cung) và Thiên Cầu Nghi Trung Tâm (10 bậc).
   - Đồng bộ với **lịch thực tế (Cung Hoàng Đạo theo tháng & Chu kỳ Mặt Trăng thật)**, **Quẻ Bài Định Mệnh Hằng Ngày**, **Sương Sao tích lũy tối đa 24h**, **Thăm Vòm Trời bạn bè qua Chat**, và **Đấu Bài Định Mệnh 1v1**.

---

## 2. Vòng Lặp Trò Chơi (Core & Meta Game Loops)

```mermaid
flowchart LR
    A["1. Nghi Thức Hằng Ngày\n(Thu Sương Sao & Rút Quẻ Ngày)"] --> B["2. Phiên Trải Bài Tarot\n(4-7 phút · 3 Tầng Trời)"]
    B --> C["3. Kéo / Xoay Xuôi-Ngược\n& Nổ Combo 12 Cung"]
    C --> D["4. Thu Hoạch Tinh Hoa\n(Bụi Sao · 4 Nguyên Tố · Mảnh Trăng)"]
    D --> E["5. Xây & Nâng Cấp\nVòm Trời 12 Cung (Celestial Dome)"]
    E --> F["Mở Khóa Lá Bài Mới, Lá Ánh Kim,\nThánh Vật & Thiên Cầu Cao Hơn"]
    F --> B
    E -.-> G["Xã Hội ORZ Games:\nThăm Vòm Trời Bạn · Gửi Sao Ước · 1v1"]
```

### Ba Nhịp Quay Lại Tự Nhiên (Không FOMO Độc Hại)
| Nhịp chơi | Thời lượng | Hoạt động chính | Cảm giác mang lại |
| --- | :---: | --- | --- |
| **Vòng ngắn (Micro — 1 lượt)** | 10–25 giây | Chọn lá Tarot → Xoay Xuôi/Ngược → Đặt lên Tinh Đồ → Xem dây sao nối & nổ combo chòm sao | Xúc giác mượt, suy tính ngắn gọn, phản hồi hình-âm bùng nổ |
| **Vòng trung (Session — 1 lần trải bài)** | 4–7 phút | Vượt 3 tầng Tinh Đồ (`3 → 5 → 7 ô`), chọn thêm lá bài & Thánh Vật giữa các tầng, đánh bại Thiên Tượng Boss | Kịch tính kiểu roguelite deckbuilder, mỗi ván một build combo khác nhau |
| **Vòng dài (Daily / Seasonal Meta)** | 2–15 phút/ngày | Gặt Sương Sao, rút Quẻ Bài Ngày, leo Bảng Xếp Hạng Quẻ Ngày, thắp sáng & nâng cấp 12 Cung lên Bậc 5, trang trí Vòm Trời | Cảm giác nuôi dưỡng một bầu trời sống động lớn lên thấy rõ từng ngày |

---

## 3. Cơ Chế Gameplay Cốt Lõi: Nghệ Thuật Trải Bài Tinh Tú (Interactive Tarot Engine)

### 3.1. Ba Nhóm Bài Trong Bộ Bài Tarot
Một bộ bài của người chơi (tối thiểu `24` lá, tối đa `28` lá, tùy chỉnh được ở Grimoire trước khi vào ván) gồm 3 nhóm:

| Nhóm bài | Số lượng | Vai trò chiến thuật | Cách tương tác |
| --- | :---: | --- | --- |
| **12 Lá Hoàng Đạo (Zodiac Arcana)** | 12 cung (luôn có mặt, thêm bản sao nếu bật trong Grimoire) | Xương sống tạo điểm **Ánh Sao (Starlight)**, mang **Nguyên Tố** (`Hỏa / Thổ / Khí / Thủy`) & **Tính Chất** (`Khởi / Cố / Biến`), kích hoạt hiệu ứng đặc trưng 12 cung | Đặt lên các **Ô Tinh Tú (Star Nodes)**; xoay **Xuôi / Ngược** |
| **10 Lá Ẩn Chính (Major Arcana)** | 10 lá mở khóa dần qua Thiên Cầu Nghi | "Bẻ cong luật bàn chơi": rút thêm bài, cộng điểm tức thì, mở Ô Phong Ấn | Đặt lên ô hoặc kích hoạt trực tiếp vào bàn (Instant Ritual) |
| **Lá Thiên Tượng (Astral Omens)** | 12 lá hỗ trợ | Nối thêm dây sao (**Star Bridge**), đổi nguyên tố ô, bảo vệ lá khỏi Boss, dồn năng lượng | Thả trực tiếp lên **Dây Liên Kết (Leyline)** hoặc 1 lá đã đặt |

**Cơ chế bộ bài kiểu Deckbuilder:**
- **Tay bài mở đầu = 7 lá** (mỗi tầng cũng rút bổ sung 7 lá, mỗi lượt giữa tầng rút `+1`).
- Có **đống Discard**: sau mỗi lần Khai Mở, lá đã đặt chuyển vào Discard; khi **Đụng bốc** (`deck` rỗng) thì **xáo lại Discard** thành bộ bốc — bộ bài không bao giờ cạn ở Tầng III.
- **Placement Spark** (mục 3.5) có thể rút bài ngay trong lúc đặt, nên tay bài luôn động.

### 3.2. Cơ Chế Chữ Ký: Xoay Bài Xuôi / Ngược (`Upright` ↔ `Reversed`) — Kèm Rủi Ro Void
Mọi lá bài Tarot trên tay người chơi đều có thể **xoay 180°** bất kỳ lúc nào trước khi đặt (bấm **`R`**, **Chuột phải**, nút **`↻ Flip`** trên lá, hoặc **cử chỉ vuốt xoay / chạm đúp** trên mobile):

- **Thuận Chiều (`Upright` — Viền Vàng Ánh Trăng `#fcd34d`):**
  - Nguồn sáng ổn định, cộng hưởng hài hòa, tạo khiên/lá mới, tăng hệ số an toàn cho đồng minh cùng nguyên tố.
- **Ngược Chiều (`Reversed` — Viền Tím Nguyệt Thực `#a78bfa`):**
  - Nguồn năng lượng đảo nghịch **rủi ro cao — phần thưởng lớn**: mỗi lá Ngược trên bàn là **1 Dấu Void**.
- **Tính trực quan UX:** Khi xoay, toàn bộ mặt lá xoay mượt 3D `rotateZ(180deg)`, đổi hào quang viền giữa **Vàng Mặt Trăng ↔ Tím Nhật Thực**, và dòng mô tả ngắn trên lá lập tức đổi sang hiệu ứng tương ứng — người chơi hiểu ngay lập tức mà không cần đọc bảng tra cứu.

#### Void Economy — Cược thật khi xoay Ngược (xem chi tiết tại mục 3.2)
Thanh **Void** hiện ngay trên thanh trạng thái bàn (`☾ Void: n/3`):

| Dấu Void (số lá Ngược trên bàn) | Hệ số khi Khai Mở | Ý nghĩa |
| :---: | :---: | --- |
| `0` | **`×1.10` Radiant Purity** | Thưởng cho phe toàn Xuôi — an toàn tuyệt đối |
| `1–2` | `×1.00` | Vùng an toàn, vẫn hưởng bonus lớn của lá Ngược |
| `≥ 3` | **`×0.85` Void Backlash** | **Mất điểm** — giá thật của việc lạm dụng Ngược |

- **Boss `lockFactor`** (nguyên nhân "khoá lá"): Boss có `reversed` sẽ **cắt 50% base** của mọi lá Ngược; Boss `upright` cắt 50% của lá Xuôi — gắn trực tiếp với quyết định xoay bài.
- Hệ số Void được cộng vào `bossMultiplier` trong công thức tổng, hiện rõ trong breakdown (`Radiant Purity ×1.10` / `Void Backlash ×0.85`).

#### Cosmic Reroll — Đảo Bài tốn tài nguyên
- Nút **`↻ Cosmic Reroll`** bên cạnh nút Khai Mở: bỏ toàn bộ tay bài, rút 7 lá mới.
- **Chi phí:** `40 + 20 × (số lần đã dùng)` **Bụi Sao** (trừ trực tiếp từ tài nguyên Vòm Trời) — hoặc dùng **1 Lượt Reroll Miễn Phí** nếu Taurus Spark đang có.
- Tạo áp lực kinh tế thật: đổi bài tốt hay giữ Bụi Sao để nâng cấp cung.

### 3.3. Bàn Trải Bài (Celestial Spreads) & Góc Chiếu Chiêm Tinh (Astrological Aspects)
Mỗi tầng trong phiên chơi mở ra một **Tinh Đồ** gồm các **Ô Tinh Tú (Nodes)** nối nhau bằng **Dây Tinh Tú (Leylines)**:

```text
TẦNG I: HOÀNG HÔN (3 Ô — Tam Giác Định Mệnh)       TẦNG II: NỬA ĐÊM (5 Ô — Ngôi Sao Chiêm Tinh)
                                                             [1: Thiên Đỉnh  ← so le trái]
            [1: Hiện Tại]                                       /       \
             /         \                             [0: Đông]---[2: Tâm]---[3: Tây]
    [0: Quá Khứ]-----[2: Tương Lai]                             \       /
                                                             [4: Vực Sâu → so le phải]

TẦNG III: THIÊN ĐỈNH (7 Ô — Vương Miện Tinh Tú) — Có 3 trục Đối Xung (Opposite Pairs) xuyên tâm!
```

> **Lưu ý bố cục:** Ba ô dọc của Tầng II (Thiên Đỉnh / Tâm / Vực Sâu) cố tình **so le ngang** (`x = 0.36 / 0.50 / 0.64`) thay vì thẳng hàng, để **không bao giờ chồng nhau** khi bàn chơi bị rút ngắn trên màn hình hẹp. Kích thước ô được tính bằng container query theo kích thước bàn (`min(11cqw, 43cqh)`), và toạ độ `y` được nén vào dải `[0.27, 0.73]` để mọi ô luôn nằm trọn trong bàn.

Mỗi ô trên Tinh Đồ có thể mang một **Thuộc Tính Nhà (House Modifier)**:
- **Ô Khế Ước Nguyên Tố** (*Hỏa / Thổ / Khí / Thủy*): Đặt đúng nguyên tố cộng `+50%` Ánh Sao gốc.
- **Ô Nhật Thực (Eclipse Node):** Tự động kích hoạt hiệu ứng **Ngược Chiều** mạnh thêm `+1` lần.
- **Ô Khuếch Đại (Prism Node):** Nhân đôi hệ số của dây liên kết đi qua ô này.
- **Ô Phong Ấn (Sealed Node — từ Tầng II):** Phải kích hoạt một lá kề bên trước để mở khóa.

#### Năm Phản Ứng Góc Chiếu Chiêm Tinh (Astrological Combo Engine)
Khi người chơi đặt bài xong lượt và bấm **`✨ Khai Mở Tinh Đồ (Resolve Spread)`** (hoặc khi đặt đủ số ô của lượt), hệ thống chạy **Chuỗi Kích Hoạt Liên Hoàn (Cascade Resolution)** từ trái qua phải, tính công thức:

$$\text{Tổng Ánh Sao} = \left(\sum \text{Base Starlight} + \text{Bonus}\right) \times \left(1 + \sum \text{Aspect Multipliers}\right) \times \prod \text{Relic Multipliers}$$

| Góc Chiếu (Aspect) | Điều kiện hình học trên bàn | Phần thưởng cơ chế | Hiệu ứng thị giác (VFX) |
| --- | --- | --- | --- |
| **Hợp Tinh (`Conjunction`)** | 2 lá nối dây trực tiếp có **cùng Nguyên Tố** hoặc là **2 cung kề nhau** trên vòng hoàng đạo | Kích hoạt lặp lại (`Retrigger +1`) hiệu ứng của lá đứng sau | Tia sáng nối 2 lá rung lên, chòm sao lóe sáng 2 nhịp liên tiếp |
| **Tam Hợp (`Grand Trine`)** | Có đủ **3 cung cùng Nguyên Tố** trên cùng Tinh Đồ *(VD: Bạch Dương + Sư Tử + Nhân Mã)* | **Nhân `×3.0` Tổng Ánh Sao** + sinh thêm `+2` Tinh Hoa nguyên tố đó cho Vòm Trời | Vẽ tam giác ánh sáng vàng/nguyên tố khổng lồ bao trùm bàn, mưa sao nguyên tố tràn màn hình |
| **Nguyệt Thực Đối Xung (`Perfect Eclipse`)** | 2 cung **đối xứng nhau** trên vòng hoàng đạo *(VD: Bạch Dương ↔ Thiên Bình, Sư Tử ↔ Bảo Bình)* đặt ở **2 ô đối diện qua tâm**, trong đó **1 lá Xuôi & 1 lá Ngược** | **Nhân `×4.0` Tổng Ánh Sao** + rơi **Mảnh Ánh Trăng (Moonlight Shard)** hiếm! | Bầu trời sẫm lại 0.8s, nhật thực vành khuyên vàng-tím bung sóng xung kích khắp bàn |
| **Tam Giác Khởi–Cố–Biến (`Modality Triad`)** | 3 lá nối nhau mang đủ 3 tính chất *Cardinal + Fixed + Mutable* | Mở thêm `+1` lượt đặt bài bổ sung (`Echo Turn`) trong tầng hiện tại | Vòng tròn thiên cầu quay một vòng, tặng thêm 1 lá Tarot từ bộ bài |
| **Đại Thập Tự (`Grand Cross`)** | Tinh đồ chứa đủ cả **4 Nguyên Tố** (`Hỏa + Thổ + Khí + Thủy`) cùng cộng hưởng | Giải trừ toàn bộ lời nguyền Boss + **Nhân `×2.5`** + tặng `+1` Rương Thánh Vật | Sóng cực quang 4 màu quét qua 12 chòm sao mờ phía nền |

### 3.4. Tiến Trình Một Phiên Chơi (3-Phase Run Structure)
1. **Chọn Chế Độ Vào Ván:**
   - **Quẻ Bài Hằng Ngày (`Daily Prophecy`):** 1 seed chung toàn server mỗi ngày (đồng bộ theo ngày thực), có bảng xếp hạng điểm ngày & thưởng gấp đôi tài nguyên lần đầu.
   - **Thám Hiểm Tinh Tú (`Starlight Expedition`):** Chơi tự do bất kỳ lúc nào, chọn độ khó/Chòm Sao mục tiêu muốn farm tinh hoa (`Tầng Chuẩn` / `Nguyệt Thực — Khó` / `Vô Tận — Endless`).
2. **Vượt 3 Tầng Tinh Đồ:**
   - **Tầng I (Hoàng Hôn — 3 ô, 2 lượt trải):** Mục tiêu Ánh Sao nhẹ (`350`), làm nóng bộ bài.
   - **Tầng II (Nửa Đêm — 5 ô, 2 lượt trải):** Mục tiêu trung bình (`1,100`), xuất hiện **1 Thiên Tượng Cản Trở** (*VD: Sao Thủy Nghịch Hành — 1 lá rút lên bị khóa Ngược chiều*).
   - **Tầng III (Thiên Đỉnh — 7 ô, 3 lượt trải):** Mục tiêu cao (`3,200+`) cùng **Boss Thiên Tượng** (*Nguyệt Thực Máu*, *Vành Đai Thổ Tinh*, *Hố Đen Hư Không*, *Bão Mặt Trời*) đòi hỏi xoay bài Xuôi/Ngược và ghép Góc Chiếu chuẩn xác.
3. **Nâng Cấp Giữa Các Tầng (Roguelite Draft):**
   - Sau Tầng I và Tầng II, bàn bài mở ra **3 Lá Bài Ẩn Số / Thánh Vật Tinh Tú** bay lơ lửng — chọn 1 để lắp vào ván hiện tại (tạo cảm giác "phá game" cực sướng khi ghép đúng build!).
4. **Nghiệm Thu Về Vòm Trời:**
   - Toàn bộ **Bụi Sao**, **4 Tinh Hoa Nguyên Tố**, và **Mảnh Ánh Trăng** tích được trong ván bay thành luồng ánh sáng đổ thẳng về **Vòm Trời Riêng** (thắng Tầng III nhận thêm rương **Tinh Hạch Hoàng Đạo**).

### 3.5. Placement Spark — Lá Bài Kích Hoạt Ngay Khi Đặt
Thay vì chỉ chờ tới lúc Khai Mở, **mỗi lá làm một việc ngay khi thả xuống ô** — khiến việc chọn vị trí/thứ tự đặt thành quyết định thật sự:

| Cung / Loại lá | Spark khi đặt |
| --- | --- |
| **Aries** | `+30` Ánh Sao tức thì vào thanh Đích |
| **Taurus** | `+1` **Lượt Reroll Miễn Phí** |
| **Gemini** | Rút `1` lá ngay |
| **Cancer** | Rút `1` lá **+ hoá 1 Dấu Void** |
| **Leo** | `+40` Ánh Sao tức thì |
| **Virgo** | Mở 1 **Ô Phong Ấn** kề bên (hết thì rút 1 lá) |
| **Libra** | Cân 1 lá **Ngược → Xuôi** trên bàn (hết thì rút 1 lá) |
| **Scorpius** | **Đích tầng −10%** (cộng dồn mỗi lần đặt) |
| **Sagittarius** | Mở 1 **Ô Phong Ấn** bất kỳ (hết thì rút 1 lá) |
| **Capricorn** | `+1` lượt đặt **Echo** |
| **Aquarius** | Rút `2` lá |
| **Pisces** | Đảo chiều 1 lá ngẫu nhiên trên tay |
| **Major Arcana** | Rút `2` lá + `+40` Ánh Sao |
| **Astral Omen** | Mở 1 Ô Phong Ấn (hết thì rút 1 lá) |

- Hiện **toast** `✦ Spark` ngay trên bàn (`aa-spark-toast`, tự biến mất ~2.4s), kèm tiếng `place`.
- Ô Phong Ấn giờ có điều kiện mở: **đã có lá kề** *hoặc* **đã bị Spark mở** (`run.unsealedNodes`).

### 3.6. Mục Tiêu Tầng (Tier Objectives)
Mỗi tầng nhận **1 mục tiêu ngẫu nhiên có seed** (sinh bằng `mulberry32(seed + tier)` nên mỗi ván ổn định), hiện ngay dưới thanh trạng thái:

| Kiểu mục tiêu | Ví dụ | Thưởng |
| --- | --- | --- |
| Góc chiếu cụ thể | `Tạo 1 Tam Hợp`, `Kích hoạt Nguyệt Thực Đối Xung`, `Hoàn thành Đại Thập Tự`, `Tạo 2 Hợp Tinh` | `40–80 ✨` + `1–2 🌙` + tinh hoa |
| Tổng số góc chiếu | `Kích hoạt 2 / 3 góc chiếu` | `50–65 ✨` |
| Điểm lượt | `Đạt ít nhất 900 / 2.400 điểm lượt này` | `55–80 ✨` |

- Hiện trạng thái `◈ Mục tiêu: …` và chuyển xanh + `✓` khi hoàn thành (`aa-objective-done`), kèm chuông `objectiveChime`.
- Thưởng cộng thẳng vào tài nguyên Vòm Trời **ngay lúc cascade kết thúc**.

### 3.7. Cascade Resolution — Khai Mở Từng Lá (Trung Tâm Hoạt Hình)
Thay vì nhảy 1 con số lớn, `✨ Khai Mở Tinh Đồ` chạy **chuỗi kích hoạt theo từng lá, từ trái sang phải** (`engine/cascade.ts`):

1. **Xếp lá theo trục X của ô** (tie-break theo `nodeId`) → `buildCascade()` cắt `ResolveBreakdown` thành các bước:
   - **Card step** (`240ms`): lá bật sáng (viền trắng + glow), **chòm sao thật của cung được vẽ ra bằng `stroke-dashoffset`**, burst sóng sao tại ô, banner hiện `tên lá ☾ base +bonus → tổng đang chạy`.
   - **Aspect step** (`650ms`, Nguyệt Thực/Đại Thập Tự `900ms`): góc chiếu **nổ đúng lúc lá làm nó hoàn thành** (ví dụ Tam Hợp bùng khi lá thứ 3 cùng nguyên tố đặt xuống). `AspectHit.firstSatisfiedAt` được tính bằng cách duyệt các subset lá tăng dần, nên tập aspect **giống hệt** khi tính trên bàn đầy đủ.
   - **Objective step** (`750ms`) nếu mục tiêu xong.
   - **Final step** (`700ms`) ép `displayTotal = breakdown.total` — **tổng điểm giữ nguyên 100%** vì cascade chỉ là lớp trình chiếu.
2. **Điểm nhảy mượt**: thanh Đích dùng `requestAnimationFrame` lerp (`useAnimatedNumber`) thay vì nhảy số.
3. **Có thể tua**: bấm nút **`Skip ▸▸`** hoặc **nhấp vào bàn** để nhảy ngay tới cuối.
4. **VFX theo bước** (`ConstellationVfxCanvas`): Hợp Tinh → beam vàng nhấp nháy; Tam Hợp → tam giác tự vẽ + mưa sao; Nguyệt Thực → nền tối + vành khuyên vàng-tím bung sóng; Tam Giác Khởi–Cố–Biến → vòng thiên cầu xoay; Đại Thập Tự → quét cực quang 4 màu. Nền có **sao băng lướt định kỳ** (tắt khi `prefers-reduced-motion`).
5. **Âm thanh**: mỗi lá một nốt ngũ cung (`cascadeCard`), combo chuông tăng dần (`aspectBell`), Nguyệt Thực chuông đồng ngân sâu, mục tiêu chuông `objectiveChime`.

---

## 4. Thiết Kế Chi Tiết 12 Cung Hoàng Đạo (Bộ Bài, Hiệu Ứng & Công Trình)

Mỗi cung trong 12 cung hoàng đạo có **bản sắc lối chơi không trùng lặp**, **hiệu ứng Canvas 2D riêng**, và **1 Thánh Địa trong Vòm Trời**:

| # | Cung Hoàng Đạo | Nguyên Tố · Tính Chất | Hiệu Ứng Thuận Chiều (`Upright` — Ánh Sáng) | Hiệu Ứng Ngược Chiều (`Reversed` — Nguyệt Thực) | Hiệu Ứng Hình Ảnh Chòm Sao (Canvas 2D VFX) | Công Trình Vòm Trời (Tier 4 Wonder) |
| :-: | --- | :---: | --- | --- | --- | --- |
| 1 | **Aries** *(Bạch Dương)* | 🔥 Hỏa · Khởi | **Tiên Phong:** Nếu là lá đầu tiên đặt trong lượt, `+120` Ánh Sao & `+0.6×` cho mọi lá Hỏa đặt sau | **Thiêu Đốt:** Đốt 1 lá ngẫu nhiên trên tay để nhân **`×2.2`** điểm của chính Bạch Dương | Vòng cung sừng cừu rực lửa vàng-đỏ nổ tia than hồng xuyên ngang ô | **Lò Rèn Thái Dương** *(Solar Forge)* |
| 2 | **Taurus** *(Kim Ngưu)* | 🌿 Thổ · Cố | **Bền Vững:** Giữ nguyên trên bàn sang lượt kế tiếp (không bị dọn) & cộng dồn `+80` mỗi lượt | **Hóa Tinh Thể:** Khóa chặt ô hiện tại và chuyển toàn bộ điểm của lá kề bên thành **Bụi Sao thưởng** | Lưới lục giác ngọc lục bảo lan từ chòm Kim Ngưu, tinh thể vàng mọc sáng | **Đền Tinh Thể Cổ** *(Emerald Monolith)* |
| 3 | **Gemini** *(Song Tử)* | 💨 Khí · Biến | **Phản Chiếu:** Sao chép hiệu ứng Thuận Chiều của lá nằm gần nhất bên trái | **Phân Thân Nghịch:** Hoán đổi trạng thái Xuôi ↔ Ngược của 2 lá nối dây và rút thêm `2` lá | Hai dải lụa sao xanh-vàng song song xoắn kép bay giữa 2 ô | **Tháp Gương Song Tinh** *(Twin Spire)* |
| 4 | **Cancer** *(Cự Giải)* | 🌊 Thủy · Khởi | **Triều Trăng:** Bảo vệ toàn bộ lá liền kề khỏi hiệu ứng Boss & cộng `+50` cho mỗi lá Xuôi trên bàn | **Thủy Triều Rút:** Thu hồi 1 lá đã đặt về tay (giữ lại 50% điểm đã cộng) để đặt lại vị trí khác | Vầng trăng bạc loang sóng nước phát quang dịu hình vòng tròn đồng tâm | **Hồ Nguyệt Triều** *(Lunar Tidepool)* |
| 5 | **Leo** *(Sư Tử)* | 🔥 Hỏa · Cố | **Vương Miện Mặt Trời:** Cộng `+45` Ánh Sao cho mỗi lá nằm trên đường nối với Sư Tử; nếu đặt ở **Ô Tâm**, nhân đôi hiệu ứng | **Kiêu Hãnh Nhật Thực:** Hấp thụ `+40%` Ánh Sao của mọi lá không phải Hỏa để dồn thành **`+1.5×`** siêu nổ | Quầng nhật hoa hoàng kim bùng nổ từ chòm Sư Tử, bắn tia sáng tỏa 8 hướng | **Thành Quách Thái Dương** *(Sunlion Citadel)* |
| 6 | **Virgo** *(Xử Nữ)* | 🌿 Thổ · Biến | **Chỉnh Đốn Tinh Đồ:** Nâng cấp bậc tạm thời cho 2 lá liền kề (`+60` gốc) & thanh tẩy 1 lời nguyền | **Phân Tách Tinh Khiết:** Nếu không có 2 lá trùng nguyên tố kề nhau, cộng **`+1.2×`** hệ số toàn bàn | Các vòng thước đo thiên văn (astrolabe rings) xoay chính xác rồi khóa sáng trắng-vàng | **Vườn Thiên Văn Học** *(Astral Conservatory)* |
| 7 | **Libra** *(Thiên Bình)* | 💨 Khí · Khởi | **Cân Bằng Tuyệt Đối:** Nâng điểm Ánh Sao của lá nối dây yếu hơn lên bằng đúng lá mạnh hơn | **Phá Vỡ Cán Cân:** Nếu số lá Xuôi bằng đúng số lá Ngược trên bàn, kích hoạt **`×2.5`** toàn bàn | Chùm sáng vàng vẽ hai đĩa cân thiên thể chao nhẹ rồi thăng bằng lóe sáng | **Thiên Xứng Pha Lê** *(Crystal Astrolabe)* |
| 8 | **Scorpio** *(Bọ Cạp)* | 🌊 Thủy · Cố | **Ám Tinh Tích Lũy:** Gắn dấu *Nọc Sao* lên Boss (giảm `12%` ngưỡng điểm cần vượt của tầng) | **Đâm Xuyên Bóng Tối:** Chuyển mọi dấu tiêu cực/khóa trên bàn thành **`+0.8×` mỗi dấu** | Chòm Bọ Cạp bùng sắc tím-đỏ sẫm, đường đuôi sao quất tia chớp xuống mục tiêu | **Thánh Điện Hắc Nguyệt** *(Obsidian Sanctum)* |
| 9 | **Sagittarius** *(Nhân Mã)* | 🔥 Hỏa · Biến | **Mũi Tên Xuyên Tinh:** Kích hoạt thêm 1 lần toàn bộ các lá nằm cùng một đường thẳng với Nhân Mã | **Bắn Lệch Định Mệnh:** Bắn ngẫu nhiên 3 mũi tên sao vào 3 ô bất kỳ (mỗi mũi `+90` & mở Ô Phong Ấn) | Mũi tên ánh sao vàng rực vẽ cung chòm Nhân Mã lao xé qua toàn bộ tinh đồ | **Cung Đài Sao Băng** *(Comet Archway)* |
| 10 | **Capricorn** *(Ma Kết)* | 🌿 Thổ · Khởi | **Đỉnh Núi Thời Gian:** Mỗi lượt đã trôi qua trong ván, Ma Kết được cộng thêm `+45` Ánh Sao vĩnh viễn cho ván đó | **Khế Ước Thổ Tinh:** Bỏ qua `1` lần Đảo Bài (Redraw) để nhận ngay **`+1.4×`** cho tầng hiện tại | Trụ sao đá hắc diện-vàng dựng đứng từ chòm Ma Kết kèm vòng sáng Thổ Tinh | **Đài Đá Thổ Tinh** *(Saturn Obelisk)* |
| 11 | **Aquarius** *(Bảo Bình)* | 💨 Khí · Cố | **Dòng Chảy Tinh Vân:** Biến mọi ô kề bên thành **liên kết toàn cầu** (mọi lá Khí trên bàn đều tính như đang nối dây) | **Nghịch Lý Vũ Trụ:** Đảo ngược thứ tự kích hoạt bàn (phải → trái) & kích hoạt lại lá cuối cùng `2` lần | Tia điện tinh vân xanh lam-tím nhảy lách tách nối mọi ngôi sao trong chòm Bảo Bình | **Tháp Tinh Vân** *(Nebula Conduit)* |
| 12 | **Pisces** *(Song Ngư)* | 🌊 Thủy · Biến | **Giấc Mơ Đại Dương:** Rút ngay `1` lá Ẩn Chính ảo (Ethereal Major Arcana) dùng trong lượt này | **Hòa Tan Vào Sao:** Biến thành **Nguyên Tố Bất Kỳ (Wildcard)** để tự động hoàn thiện *Tam Hợp* hoặc *Đại Thập Tự* | Hai luồng cá sao phát quang xanh-vàng bơi xoắn vòng tạo xoáy bụi sao lấp lánh | **Đầm Mộng Tinh Tú** *(Dreamer's Lagoon)* |

### Ví Dụ Một Combo Đỉnh Cao Khiến Người Chơi "Vỡ Òa"
> Trên Tinh Đồ Tầng III (7 ô): Người chơi đặt **Leo (Xuôi)** ở Ô Tâm, đặt **Aries (Xuôi)** và **Sagittarius (Xuôi)** nối vào Leo → Kích hoạt **Tam Hợp Hỏa (`×3.0`)** + Nhân Mã bắn xuyên kích hoạt lại Leo thêm 1 lần! Sau đó đặt **Aquarius (Ngược)** ở ô đối diện với **Leo (Xuôi)** → Nổ **Nguyệt Thực Đối Xung (`×4.0`)** + Bảo Bình đảo chiều kích hoạt lại mũi tên Nhân Mã! Toàn bộ màn hình tối dịu đi cho nhật thực vành khuyên bung sáng, các đường chòm sao Sư Tử – Bạch Dương – Nhân Mã – Bảo Bình sáng rực nối thành mạng lưới ánh sao, điểm nhảy `340 → 1,890 → 7,560 → 14,200` kèm âm thanh đàn hạc thăng bậc!

---

## 5. Hệ Thống Xây Dựng Lâu Dài: Vòm Trời 12 Cung Hoàng Đạo (The Celestial Dome)

Đây là **đích đến bền vững** khiến người chơi muốn quay lại ORZ Games mỗi ngày để ngắm và phát triển công trình của riêng mình.

### 5.1. Vòm Trời Riêng Là Gì?
Ngay tại sảnh chính của **ASTRAL ARCANA**, phông nền tương tác chiếm toàn bộ không gian chính là **Vòm Trời Hoàng Đạo của cá nhân người chơi** (Interactive Pan/Zoom Canvas 2D — xoay nhẹ theo con trỏ như đang ngước nhìn thiên cầu thật):
- **Vòng Ngoài (12 Khu Vực Hoàng Đạo):** 12 vị trí tương ứng 12 cung hoàng đạo, ban đầu tối mờ chỉ có vài chấm bụi sao.
- **Tâm Vòm Trời (Thiên Cầu Nghi — The Astral Orrery):** Cỗ máy đồng hồ thiên văn bằng đồng ánh kim và tinh thể sao, nâng cấp từ **Bậc 1 → Bậc 10**.

### 5.2. Lộ Trình Xây Dựng Từng Cung Hoàng Đạo (Tier 0 → Tier 5)

| Bậc | Tên Giai Đoạn | Biến đổi hình ảnh trên Vòm Trời | Phần thưởng lối chơi mở khóa |
| :-: | --- | --- | --- |
| **0** | *Giấc Ngủ Đông* | Chỉ thấy đường nét mờ ảo của chòm sao | Chưa mở khóa công trình; lá cơ bản đã có sẵn |
| **1** | **Thắp Sao (Ignition)** | Các ngôi sao chính bừng sáng xanh-trắng, đường nối vàng xuất hiện | Mở khóa khả năng tùy biến lá cung này trong bộ bài; tăng sản lượng **Sương Sao** |
| **2** | **Đền Thánh (Sanctuary)** | Hiện biểu tượng đền nhỏ phát sáng & quầng tinh vân màu nguyên tố quanh cung | Nâng cấp lá Tarot của cung lên **Bản Ánh Sao (`Starfoil`, `+25%` chỉ số)** |
| **3** | **Quỹ Đạo Hành Tinh (Orbit)** | Hành tinh chủ quản *(Sao Hỏa, Kim Tinh, Thổ Tinh, Mặt Trăng…)* bắt đầu quay thật quanh Thiên Cầu Nghi! | Mở khóa **1 Thánh Vật độc quyền** của cung này rơi trong các ván Tarot |
| **4** | **Kỳ Quan Thiên Văn (Wonder)** | Công trình kỳ quan *(VD: Lò Rèn Thái Dương, Hồ Nguyệt Triều)* xuất hiện lung linh trên bầu trời | Mở khóa **Tinh Thông Ngược Chiều (`Reversed Mastery`)** — hiệu ứng Ngược mạnh thêm & giảm rủi ro |
| **5** | **Chòm Sao Thăng Hoa (Ascended)** | Chòm sao hóa ánh kim hoàng đạo rực rỡ, thỉnh thoảng tự thả mưa sao băng mini trong Vòm Trời | Lá bài hóa **Bản Hoàng Kim (`Gilded Foil` — hiệu ứng cực đẹp)** + mở **Huy Hiệu Chòm Sao** trưng bày trên hồ sơ ORZ! |

### 5.3. Hệ Thống Tài Nguyên & Kinh Tế Gọn Gàng (Không Rối Rắm)
Chỉ dùng đúng **3 loại tài nguyên dễ hiểu**, mọi nguồn đều minh bạch:
1. **Bụi Sao (`Stardust` ✨):** Tiền tệ phổ thông — kiếm từ mọi ván trải bài & gặt **Sương Sao** hằng ngày. Dùng nâng cấp Thiên Cầu Nghi và các bậc cơ bản.
2. **4 Tinh Hoa Nguyên Tố (`Hỏa 🔥 / Thổ 🌿 / Khí 💨 / Thủy 🌊`):** Rơi tương ứng với các cung bạn dùng nhiều hoặc các combo *Tam Hợp* bạn tạo được trong ván! *(Muốn nâng cấp Sư Tử → chơi deck Hỏa hoặc chọn Thám Hiểm Hỏa!)*
3. **Mảnh Ánh Trăng (`Moonlight Shards` 🌙):** Tài nguyên quý — nhận từ **Quẻ Bài Ngày**, **Nguyệt Thực Đối Xung**, đánh bại **Boss Tầng III**, hoặc khi bạn bè gửi **Sao Ước**. Dùng mở khóa **Lá Ẩn Chính (Major Arcana)**, **Bậc 4–5 Thăng Hoa**, và **Phông Nền / Kỳ Quan Trang Trí Vòm Trời**.

### 5.4. Cơ Chế Giữ Chân Tinh Tế & Thư Giãn (Daily Rituals & Real-World Sky)
- **Gặt Sương Sao (Starlight Dew Harvest — Tối đa tích 24h):**
  - Mỗi khi quay lại sau vài giờ, các chòm sao bạn đã xây sẽ đọng những giọt sáng vàng-lam lơ lửng.
  - Người chơi **quét chuột / vuốt tay qua bầu trời** để thu gom toàn bộ thành luồng sao bay về Thiên Cầu Nghi kèm tiếng chuông pha lê leng keng cực thư giãn!
- **Quẻ Bài Định Mệnh Hằng Ngày (Daily Tarot Draw):**
  - Mỗi ngày mới (`00:00` theo giờ địa phương hoặc UTC), 3 lá Tarot úp xoay chậm mời người chơi chọn 1 lá.
  - Lật lá với hoạt ảnh 3D sáng rực → hiện **Thông điệp chiêm tinh ngắn thú vị** + ban **Phước Lành Ngày** *(VD: "Ngày Cự Giải Thuận: Mọi lá Thủy hôm nay +30% Ánh Sao")* + mở khóa **Thử Thách Quẻ Ngày** chung toàn web!
- **Đồng Bộ Bầu Trời Thực Tế:**
  - **Mùa Hoàng Đạo Thực:** Tự động tính theo ngày hiện tại trên lịch — cung đương mùa có vương miện vàng tỏa sáng trên Vòm Trời và thưởng `+25%` Tinh Hoa cung đó.
  - **Pha Mặt Trăng Thực:** Tính chính xác chu kỳ âm lịch (Trăng Non → Bán Nguyệt → **Trăng Tròn**). Vào những đêm **Trăng Tròn (Full Moon)**, toàn bộ bàn chơi tắm ánh trăng vàng và tỉ lệ rơi **Mảnh Ánh Trăng** tăng `+50%`!

---

## 6. Chế Độ Xã Hội & Đối Kháng 1v1 (Gắn Kết Cộng Đồng ORZ Games)

Tận dụng trực tiếp hạ tầng đã có trên ORZ Games (`Chat`, `Online Presence`, `User Profiles`, `src/lib/multiplayer.ts`):

1. **Thăm Vòm Trời Bạn Bè (`Visit Sanctuary`) & Gửi Sao Ước (`Send Wish Star`):**
   - Trong danh sách **Online / Recent Chats** hoặc qua nút **Share Dome Link**, người chơi có thể ghé thăm Vòm Trời 12 Cung của bạn bè để chiêm ngưỡng các chòm sao họ đã thắp sáng.
   - Mỗi ngày được thả **1 Ngôi Sao Ước** bay qua bầu trời của bạn bè — khi bạn đó đăng nhập sẽ thấy sao băng mang tên `@username` của bạn kèm quà nhỏ `+1 Mảnh Ánh Trăng` cho cả hai!
2. **Đấu Bài Định Mệnh 1v1 (`Duel of Fate` — Online & Local):**
   - **Công bằng tuyệt đối (Fair Competitive Pool):** Trong chế độ 1v1, hai người chơi dùng **chung một kho bài Tarot chuẩn hóa** (mỹ phẩm Ánh Kim/Hoàng Kim bạn mở ở Vòm Trời vẫn được giữ nguyên để "khoe độ đẹp", nhưng chỉ số cân bằng 100% — không pay-to-win, không chênh lệch cấp độ!).
   - **Thể thức 5 Lượt Draft & Tranh Ô trên Vòng Hoàng Đạo Chung (6 Ô Đối Xứng):**
     - Mỗi vòng, giữa bàn mở ra `4` lá Tarot chung. Hai người lần lượt chọn 1 lá, tự quyết định đặt **Xuôi hay Ngược** vào một trong 6 ô trên **Vòng Tròn Định Mệnh Chung**.
     - **Điểm đấu trí đỉnh cao:** Bạn vừa phải ghép *Tam Hợp / Hợp Tinh* cho phe mình, vừa có thể **đặt 1 lá Ngược đối diện lá chủ lực của đối thủ** để cướp hiệu ứng **Nguyệt Thực** hoặc phá chuỗi Tam Hợp của họ!
     - Sau 5 vòng, hệ thống khai mở toàn bộ vòng tròn theo chuỗi cascade rực rỡ; ai đạt tổng **Ánh Sao** cao hơn chiến thắng!

---

## 7. Hệ Thống Cốt Truyện & Codex (Lore · Story)

Cốt truyện đi qua **4 kênh**, nội dung **mở dần theo tiến trình** (không mở khóa ngay từ đầu — tạo động lực quay lại và cảm giác khám phá). Nguồn dữ liệu: `data/lore.ts`.

### 7.1. Bốn Kênh Kể Chuyện

| # | Kênh | Vị trí hiển thị | Nội dung |
| :-: | --- | --- | --- |
| 1 | **Lore trên mặt lá bài** | Dòng italic `.aa-tarot-flavor` ngay dưới mô tả hiệu ứng | Lá cung → 1 câu cổ tích ngắn đổi theo **Xuôi/Ngược**; Major/Omen → 1 câu định mệnh. Chỉ hiện khi đã mở khóa. |
| 2 | **Tab Codex trong Grimoire** | `GrimoireView` có 2 tab: `Bộ bài · n/28` và `✦ Codex` | 34 mục: **12 Cung** (cổ tích + ý nghĩa chiêm tinh), **10 Major Arcana** (Hành trình Kẻ Khờ + ý nghĩa bói), **12 Astral Omen**. Mục chưa mở hiện `???` + hint. |
| 3 | **Câu chuyện giữa các tầng** | Banner trượt `.aa-story` dưới thanh trạng thái (không modal) | Lời dẫn Tầng I/II/III, **thoại Boss** riêng cho 4 Thiên Tượng. Tự biến mất ~6.5s, có nút `▸` tua, xếp hàng chờ nếu có beat nối tiếp. |
| 4 | **Khung truyện đầu–cuối ván** | Cùng banner story | **Mở đầu:** bạn là nhà thiên văn cuối cùng của Đài Thiên Văn ORZ. **Kết:** hồi kết thắng/thua. |

### 7.2. Điều Kiện Mở Khóa (Progressive Unlock)

| Loại | Mở khóa khi |
| --- | --- |
| **Cung Hoàng Đạo** | Thắp sáng cung đó lên **Bậc 1** *hoặc* **gặp/giữ lá đó trong một ván** (`seenZodiacs`) |
| **Major Arcana** | Gặp lá đó trong tay bài, khi đặt, hoặc khi chọn trong Draft (`seenMajors`) |
| **Astral Omen** | Tương tự Major (`seenOmens`) |

- `isZodiacLoreUnlocked()` / `isMajorLoreUnlocked()` / `isOmenLoreUnlocked()` trong `data/lore.ts` dùng chung cho cả mặt lá và Codex.
- Tiến độ Codex hiện ở đầu trang: `♈ n/12 · ♀ n/10 · ☄ n/12`.
- Legend của trang Codex ghi rõ bằng tiếng EN/VI: *"Myths and divination reveal themselves gradually: light a sign to Tier 1, or meet a Major/Omen card in a run, to unlock its entry."*

### 7.3. Cấu trúc Story Beat
```ts
type StoryBeatWhen = 'run-start' | 'tier-1' | 'tier-2' | 'tier-3' | 'boss' | 'win' | 'lose';
interface StoryBeat { id: string; when: StoryBeatWhen; bossId?: string; text: LocalizedText }
```
- Kích hoạt: `startRun` → `run-start`; `finishCascade` khi qua tầng → `tier-N` (Tầng III nối tiếp `boss`); thắng/thua → `win` / `lose`.
- Hàng đợi: `pushStory()` / `dismissStory()` — beat sau chỉ hiện khi beat trước đóng.

---

## 8. Hướng Thiết Kế Mỹ Thuật, UX-UI & Hiệu Ứng (Art Direction & Juiciness)

> **Mục tiêu thẩm mỹ:** *"Bước vào ASTRAL ARCANA phải giống như mở một cuốn sách chiêm tinh mạ vàng giữa đài thiên văn đêm đầy sao — thanh thoát, huyền bí, mượt 60fps ngay trên trình duyệt, không rườm rà."*

### 8.1. Kiến Trúc Giao Diện 3 Màn Hình Trong 1 Không Gian Liên Mạch (Seamless Stage)
Toàn bộ game chạy gọn đẹp bên trong `.game-shell-stage` (và bung hết cỡ cực kỳ choáng ngợp ở chế độ **Fullscreen**!). Không đổi trang giật cục — chuyển cảnh bằng hiệu ứng **camera trượt giữa Bầu Trời (Observatory) ↔ Bàn Trải Bài (Tarot Table)** mượt mà:

```text
================================================================================
[ TRANG CHỦ TRONG GAME: VÒM TRỜI HOÀNG ĐẠO (SANCTUARY VIEW) ]
--------------------------------------------------------------------------------
  ✨ 1,240   🔥18 🌿12 💨21 🌊15   🌙 6        [ 🔮 Quẻ Ngày ]  [ ⚔️ 1v1 ]  [ 📖 Bộ Bài ]
--------------------------------------------------------------------------------
                       ✦           .         *
            .     *   (Leo ★★★)       (Virgo ★★)     *
                         \   .  *  /
         (Cancer ★★★★) ---- [ ❂ THIÊN CẦU NGHI ] ---- (Libra ★)
                         /   *  .  \
            *     (Gemini ★★)        (Scorpio ★★★★★)  .
                                  
         (Nhấp trực tiếp vào bất kỳ chòm sao nào để xem/nâng cấp ngay!)
--------------------------------------------------------------------------------
   [ ✦ Gặt Sương Sao (+180 ✨) ]          [ 🃏 BẮT ĐẦU TRẢI BÀI TAROT (PLAY) ]
================================================================================

================================================================================
[ MÀN HÌNH CHƠI CHÍNH: BÀN TRẢI BÀI TAROT (TAROT TABLE VIEW) ]
---------------------------------------------------------------------------------
  ✦ Astral Arcana  ✨1,448  🔥17 🌿8 💨9 🌊12  🌙0   [VI][🔮 Quẻ Ngày][📖 Grimoire][⚔️ 1v1]
---------------------------------------------------------------------------------
  Dusk Triangle · Tier I · 3 nodes | Goal: 0/350 ✨ | Round: 1/2 | Deck: 17 | ☾ Void: 0/3 ✦
  ◈ Objective: Activate a Modality Triad
---------------------------------------------------------------------------------
                             [ Present ]
                              /      \
         [ Past ] --------------------- [ Future · 🔥 +50% ]
                 (Bàn Canvas 2D — nén theo chiều cao, không cuộn)
---------------------------------------------------------------------------------
  ─ ─ ─ ─ ─ ─ ─ khay bài trải FULL WIDTH bên ngoài khung bàn ─ ─ ─ ─ ─ ─ ─
           /--------\ /--------\ /--------\ /--------\ /--------\ /--------\
           | SAGITT.| | GEMINI | | PISCES | | ARIES   | | LIBRA  | |SCORPIUS|
           | ✦ Xuôi | | ✦ Xuôi | | ☾ Ngược| | ✦ Xuôi  | | ✦ Xuôi | | ✦ Xuôi |
            \--------/ \--------/ \--------/ \--------/ \--------/ \--------/
              (7 lá ĐÈ LÊN NHAU — không cuộn ngang · dạng minimal)
---------------------------------------------------------------------------------
   [ ? Hướng dẫn ]   [ ↻ Cosmic Reroll (-40 ✨) ]        [ ✨ KHAI MỞ (2) ]
================================================================================
```

> **Bố cục “không cuộn chuột” (đã triển khai):** `.aa-root` được thiết kế **vừa khít `.game-shell-stage`** với `overflow: hidden`, nên toàn bộ ván chơi nằm gọn trong một màn hình:
> - **Khay bài nằm NGOÀI khung bàn** (kẻ đứt phân cách), trải full-width ở đáy — không phải cuộn xuống để thấy bài.
> - **Khay bài xếp chồng (`.aa-hand-slot + .aa-hand-slot { margin-inline-start: -52px }`, `-92px` ở ≤900px, `-34px` ở ≤640px)** — 7 lá luôn nằm trọn trong khay, **không còn thanh cuộn ngang** trên desktop (`scrollWidth === clientWidth`). `.aa-hand` đổi sang `overflow: visible` để lá đang hover được nhấc ra khỏi dải.
> - **Trạng thái mặc định = Minimal:** ẩn mô tả hiệu ứng + dòng lore (`.aa-tarot-effect`, `.aa-tarot-flavor { display: none }`), chỉ giữ medallion + glyph + chòm sao + tên + dải nguyên tố — gọn, đẹp và **không bao giờ tràn layer**.
> - **Khi trỏ chuột vào:** lá được **`translateY(-34px) scale(1.22)`**, `z-index: 60` (cần `!important` vì z-index của fan đặt inline), viền vàng phát sáng, **hiện thêm mô tả hiệu ứng + lore**. Chiều cao lá giữ nguyên nhờ `aspect-ratio`, chòm sao tự thu về `18px` để nhường chỗ → **không dịch chuyển layout**. Chỉ áp dụng lift ở `min-width: 641px` (mobile có `overflow-y: hidden` riêng).
> - **Khối `status`** (tiêu đề + Đích + Lượt + Bộ bài + Void + Mục tiêu) gộp thành 1–2 dòng.
> - **Bàn (`flex: 1`)** absorbs hết không gian còn lại; trên mobile bị **cap chiều cao** (`clamp(104px, 13vh, 240px)`) để nút Resolve luôn trong tầm nhìn.
> - **Draft “chọn 1 trong 3”** và **panel kết thúc ván** thay thế luôn khay bài theo **hàng ngang full-width** — không đẩy nội dung xuống dưới.
> - Nút **`?`** mở modal **Hướng dẫn cách chơi** (`HowToPlayModal`, 9 mục).
> - Nghiệm thu: `1280×800` → trang `scrollHeight === clientHeight` và `scrollWidth === clientWidth` của khay; `390×844` → nút Resolve trong viewport, 0 lá bị cắt, 0 node chồng.

### 8.2. Thiết Kế Lá Bài Tarot "Đẹp Không Tì Vết" Không Cần File Ảnh Nặng
Để đạt chất lượng nghệ thuật chuẩn game indie cao cấp mà **tải tức thì dưới 1 giây** trên web (tuân thủ nguyên tắc ít dependency của `AGENTS.md`):
- **Khung Tarot Art-Nouveau SVG:** Các góc hoa văn đường cong thiên văn (`CornerFlourish` — 1 path vẽ 1 góc rồi lặp 4 hướng), ký hiệu nguyên tố, số La Mã (`I`–`XII`), đường viền hai lớp vàng mảnh (`#fde68a`) trên nền đêm sâu (`#070f26 → #131c3d`).
- **Medallion Số La Mã:** Số đặt trong vòng tròn viền kép góc trên trái (`.aa-tarot-medallion`) thay vì chữ trần.
- **Nền Nebula theo Nguyên Tố:** Lớp `radial-gradient` 2 lớp nhuộm màu nguyên tố (`--aa-accent`) phía sau nội dung (`.aa-tarot-nebula`).
- **Ký Hiệu Cung Lớn Có Glow:** Glyph phóng to kèm `filter: drop-shadow(0 0 7px currentColor)`.
- **Tranh Chòm Sao Động Ở Giữa Lá:** Sử dụng trực tiếp dữ liệu tọa độ sao thật của 12 cung (đồng bộ với `src/components/ZodiacMarquee.tsx`!), vẽ bằng SVG/Canvas mini với các điểm sao lấp lánh xanh-trắng, nét nối mảnh ánh vàng, và quầng tinh vân dịu theo màu nguyên tố!
- **Dải Nguyên Tố (`.aa-tarot-ribbon`):** Thay cho dải chip rời rạc — gộp Nguyên Tố + Tính Chất + `✨ base` + tag `Starfoil/Gilded` thành 1 ribbon bo tròn phía dưới.
- **Dòng Lore (`.aa-tarot-flavor`):** Câu cổ tích italic màu tím nhạt dưới mô tả hiệu ứng — chỉ hiện khi entry đã mở khóa (mục 7).
- **Chống tràn chữ:** mọi khối chữ trong lá có `overflow: hidden` + `overflow-wrap: anywhere` + `-webkit-line-clamp` (hiệu ứng 3 dòng, lore 2 dòng), tiêu đề dùng `text-overflow: ellipsis`; `.aa-tarot-frame` cắt theo bo góc nên **không có chữ nào lòi ra ngoài khung**.
- **Lá mini trên ô (`aa-tarot-compact`):** ẩn chòm sao/hiệu ứng/lore, chỉ giữ medallion + glyph + tên + ribbon, và dùng container query (`cqh`) để chữ tự co theo kích thước ô — luôn nằm trọn trong ô kể cả khi bàn rút ngắn.
- **Hiệu Ứng Ánh Kim 3D (`CSS 3D Tilt + Holographic Foil`):**
  - Khi di chuột/chạm lên lá bài, tính tọa độ tương đối `(nx, ny)` trong `[-1, 1]` để áp `perspective(900px) rotateX(...) rotateY(...)`.
  - Lớp phủ `::after` dùng `linear-gradient` ánh ngọc trai / vàng kim + `mix-blend-mode: color-dodge` di chuyển ngược góc nghiêng — lá **Ánh Sao (Tier 2)** ánh lấp lánh xanh lam, lá **Hoàng Kim (Tier 5)** ánh vàng cầu vồng cực sang!
- **Phản Hồi Kéo-Thả & Phóng Đại Cảm Xúc (Game Feel / Juiciness):**
  - Nhấc bài lên: bóng đổ tách sâu khỏi bàn, lá nghiêng nhẹ theo vận tốc kéo, các **Ô Tinh Tú hợp lệ phát nhịp sáng** và hiện trước **nhãn Combo dự kiến** *(VD: `+ Tam Hợp Hỏa ×3!`, `+ Nguyệt Thực ×4!`)* giúp người chơi tự tin ra quyết định!
  - Thả bài xuống ô: cú **snap từ tính** nhẹ, vòng sóng sao tỏa ra 180ms, âm thanh chạm bài giấy + chuông sao giòn.
  - Khai mở Tinh Đồ: chuỗi **Cascade từng lá** (`240ms/nhịp` — xem mục 3.7), chòm sao thật được vẽ ra bằng `stroke-dashoffset`, bộ đếm điểm quay số mượt bằng RAF lerp, kèm rung nhẹ (`micro screen-shake`) ở các combo `×3` trở lên.

### 8.3. Thiết Kế Âm Thanh (Celestial Soundscape)
Tích hợp trực tiếp vào `src/lib/audioAssets.ts` sẵn có (tự động tắt nhạc nền khi bật voice chat, hỗ trợ nhạc nền chiêm tinh đang có trên ORZ Games):
- **Nhạc nền:** Dùng bộ OST chiêm tinh CC0 hiện có (`Sparkling Cosmic Dust`, `Moongate`, `Celestial Peace`...), tự dịu nhẹ hơn khi vào màn Vòm Trời.
- **SFX Tổng Hợp (Procedural Web Audio — sắc nét, không độ trễ):**
  - *Rút / lật bài:* Tiếng lướt giấy mềm (filtered pink noise) + lách tách tinh thể cao.
  - *Xoay Xuôi ↔ Ngược:* Âm thanh đồng hồ thiên văn xoay nhẹ (Xuôi: hợp âm trưởng sáng; Ngược: hợp âm thứ trầm huyền bí).
  - *Chuỗi Combo Cascade:* Thang âm Ngũ Cung (*Pentatonic Harp*: `C5 → D5 → E5 → G5 → A5 → C6 → D6 → E6`) tăng dần cao độ sau mỗi nhịp kích hoạt — tạo cảm giác hưng phấn giống *Balatro*!
  - *Nguyệt Thực / Thăng Hoa Chòm Sao:* Tiếng chuông đồng ngân sâu + sóng hài tinh vân kéo dài `1.6s`.

### 8.4. Vị Trí Flagship Trên Trang Chủ ORZ Games (`HomePage.tsx`)
Để khẳng định **ASTRAL ARCANA** là tựa game chủ đạo của web:
- Đặt 1 **Featured Flagship Banner Card** nổi bật ngay đầu trang chủ (phía trên lưới game arcade thường, vẫn hài hòa chìm-nổi với dải 12 cung hoàng đạo và bầu trời sao):
  - Component `AstralFlagshipHero.tsx` — **toàn bộ nội dung tiếng Anh** (badge `★ FLAGSHIP`, title `Astral Arcana — The 12-Zodiac Sanctuary`, CTA `Enter Sanctuary →`).
  - Hiển thị tiến độ sống đọc trực tiếp từ storage (`Dome: n/12 signs · Astral Orrery Tier n · Daily prophecy ready/claimed · Best n`) — không static-import component game.
  - Nằm ở vị trí đầu tiên trong `src/games/registry.ts` với huy hiệu **`★ Flagship`**.

---

## 9. Kiến Trúc Kỹ Thuật & Lưu Trữ Dữ Liệu (Technical Blueprint)

Tuân thủ 100% quy ước của `AGENTS.md`:
- Lazy-loaded module cô lập tại `src/games/astral-arcana/`, không static import component game trong `registry.ts`.
- Không thêm thư viện nặng bên ngoài (chạy thuần React 19 + TypeScript strict + Canvas 2D + SVG + Web Audio).
- Dọn dẹp triệt để mọi `requestAnimationFrame`, timer, event listener, audio node khi unmount / restart (`sessionKey`).

### 9.1. Cấu Trúc Thư Mục (Đã Triển Khai)
```text
src/games/astral-arcana/
├── meta.ts                         # GameMeta (category: 'strategy', accentColor: '#fcd34d', supportsTouch: true)
├── AstralArcana.tsx                # Root: view switcher + cascade timeline driver + story queue + rewards
├── AstralArcana.css                # Scoped `.aa-*` CSS (3D foil, cascade, void, story, codex, responsive)
├── i18n.ts                         # Dictionary EN/VI cho toàn bộ chuỗi UI trong game (mặc định EN)
├── storage.ts                      # createGameStorage('astral-arcana') + load/merge SanctuaryState
├── data/
│   ├── zodiacs.ts                  # 12 cung (tọa độ sao thật, Upright/Reversed, công trình, màu)
│   ├── majorArcana.ts              # 10 Major + 12 Astral Omen + 6 Thánh Vật
│   ├── spreads.ts                  # 3 Tinh Đồ (3/5/7 ô, covenant/eclipse/prism/sealed, cặp đối xứng)
│   ├── bosses.ts                   # 4 Thiên Tượng (scoreMultiplier + lockFactor) & cản trở Tầng II
│   └── lore.ts                     # ★ MỚI — 12 cổ tích cung + 10 Major + 12 Omen + StoryBeat + helper mở khóa
├── engine/
│   ├── types.ts                    # Strict TS types (RunState, SanctuaryState, AspectHit, TierObjective…)
│   ├── random.ts                   # ★ MỚI — mulberry32 + shuffle dùng chung (tránh vòng import)
│   ├── resolver.ts                 # Tính Góc Chiếu + perCard + increment + firstSatisfiedAt + Void + Boss lock
│   ├── cascade.ts                  # ★ MỚI — buildCascade(): cắt breakdown thành timeline từng lá
│   ├── objectives.ts               # ★ MỚI — pool mục tiêu tầng (seeded) + evaluateObjective
│   ├── placement.ts                # ★ MỚI — placeCard() với Placement Spark + flipPlaced() cập nhật Void
│   ├── runManager.ts               # Ván 3 tầng, deck 24 + discard reshuffle, draft, reroll, resolveCurrentTier
│   ├── sanctuary.ts                # Kinh tế 12 Cung (T0–T5), Thiên Cầu Nghi (T1–T10), Sương Sao 24h
│   ├── astronomy.ts                # Cung đương mùa & pha Mặt Trăng theo ngày thật
│   └── duelEngine.ts               # Luật 1v1 Duel of Fate (5 vòng, xen kẽ lượt chọn, ô nhận 1 lá/người)
├── renderer/
│   ├── SanctuaryCanvas.tsx         # Canvas 2D Vòm Trời, hành tinh quay, click chọn cung
│   ├── ConstellationVfxCanvas.tsx  # ★ VẼ THEO TỪNG BƯỚC CASCADE + sao băng nền + aspect VFX riêng
│   └── soundEngine.ts              # cascadeCard / aspectBell / objectiveChime / voidWarning / reroll
├── components/
│   ├── TarotCard.tsx               # 3D tilt + foil + CornerFlourish + medallion + nebula + ribbon + lore
│   ├── TarotTableView.tsx          # Bàn chơi: kéo-thả/tap, void meter, objective, cascade HUD, reroll, skip
│   ├── StoryBanner.tsx             # ★ MỚI — banner truyện trượt (queue, tự tắt 6.5s)
│   ├── CodexView.tsx               # ★ MỚI — Codex 34 mục với trạng thái khóa/mở
│   ├── GrimoireView.tsx            # Sổ tay có tab Bộ bài ↔ Codex
│   ├── DailyProphecyModal.tsx      # Quẻ Bài Hằng Ngày
│   ├── ZodiacUpgradeDrawer.tsx     # Panel nâng cấp chi tiết từng cung
│   └── DuelView.tsx                # Duel of Fate Local pass-and-play + Online invite
└── components/…, renderer/…        # (xem trên)
```

### 9.2. Lưu Trữ Bền Vững (Offline Local + Backend Tự Host)
> **Lưu ý:** GDD bản 1.0 ghi "Supabase Cloud Sync". Repo đã **chuyển hoàn toàn sang backend tự host trên VPS cá nhân tại VN** — Supabase đã bị gỡ khỏi `package.json`. Game này **không** dùng Supabase.

- **Mọi người chơi (kể cả Guest):** Lưu tức thời qua `createGameStorage('astral-arcana')` (key `orz-games:astral-arcana:sanctuary-v1`) — không bao giờ mất tiến độ khi offline.
- **Bản sao đa thiết bị (chưa làm):** dự kiến thêm bảng `astral_sanctuaries` + endpoint `GET/PUT /api/astral/sanctuary` trên backend tự host (nginx `/api` → `orz-api`), cho phép **đọc chung** (Thăm Vòm Trời bạn bè) nhưng **chỉ chủ sở hữu ghi**. Client vẫn giữ local làm cache, đồng bộ nền khi đăng nhập.
- **Tương thích `GameShell`:**
  - `onScoreChange`: **Điểm Ánh Sao** hiện tại trong ván (hoặc **Tổng Cấp Vòm Trời** khi ở Sanctuary).
  - `onHighScoreChange`: kỷ lục điểm 1 ván cao nhất.
  - `onExtraStatsChange`: `Dome n/12 · Lv n`, `Moon %`, hoặc `Tier · goal`, `Deck`.

### 9.3. Tối Ưu Cho Mobile (`<= 640px`)
- Không bắt buộc kéo-thả khó bấm trên màn nhỏ: hỗ trợ song song cả **Kéo-Thả (Drag)** lẫn **Chạm-Chọn Bài → Chạm Ô Tinh Tú (Tap-to-Place)**.
- Xoay Xuôi/Ngược trên mobile bằng 1 nút **`↻`** gọn ngay trên lá đang chọn (hoặc chạm đúp vào lá).
- Xòe bài dạng vòng cung gọn sát đáy màn hình, kéo ngang mượt (7 lá trên desktop, cuộn ngang trên mobile).
- Đã kiểm tra ở `390×844`: không tràn ngang (`scrollWidth === clientWidth`), bàn + khay bài cuộn được.

---

## 10. Lộ Trình Triển Khai 4 Giai Đoạn (Phased Roadmap)

| Giai đoạn | Phạm vi bàn giao | Trạng thái |
| --- | --- | --- |
| **Phase 1 — Core Tarot Engine & Visual Craft** | Bộ 12 lá Hoàng Đạo + `TarotCard` 3D Foil & Xoay Xuôi/Ngược + Tinh Đồ 3/5/7 ô + Bộ máy Combo (Hợp Tinh, Tam Hợp, Nguyệt Thực, Đại Thập Tự) + 12 hoạt ảnh chòm sao + Web Audio SFX | ✅ Hoàn thành |
| **Phase 2 — Vòm Trời 12 Cung (Sanctuary Builder)** | `SanctuaryCanvas` tương tác + Nâng cấp 12 Cung (Bậc 0→5) + Thiên Cầu Nghi (Bậc 1→10) + Sương Sao 24h + 10 lá Ẩn Chính + 6 Thánh Vật + Grimoire & tùy biến bộ bài | ✅ Hoàn thành |
| **Phase 3 — Daily Sky & Flagship Showcase** | Quẻ Bài Hằng Ngày (seed theo ngày) + Mùa Hoàng Đạo & Pha Mặt Trăng thật + Featured Banner tiếng Anh trên `HomePage` | ✅ Hoàn thành |
| **Phase 4 — Social Dome & 1v1 Duel of Fate** | Duel of Fate **Local pass-and-play** + **Online qua invite link** (`src/lib/multiplayer.ts`) | ✅ Hoàn thành |
| **Phase 5 — Juice & Depth** | Cascade từng lá + score ticker + Void Economy + Cosmic Reroll + Placement Sparks + Tier Objectives | ✅ Hoàn thành |
| **Phase 6 — Narrative** | Lore trên mặt lá + Codex 34 mục + Story Beat 4 kênh + mở khóa dần | ✅ Hoàn thành |
| **Phase 7 — Social Dome đầy đủ** | Thăm Vòm Trời bạn bè + Gửi Sao Ước + Cloud sync đa thiết bị | ⏳ Chưa làm — cần endpoint sanctuary ở backend tự host |

---

## 11. Câu Hỏi Chốt (Open Decisions — ĐÃ CHỐT)

Ba lựa chọn thiết kế đã được chốt trước khi code (áp dụng ngay trong bản này):

1. **Nhịp độ ván chơi mặc định:** ✅ **3 tầng chuẩn** (`Hoàng Hôn → Nửa Đêm → Thiên Đỉnh`, ~4–7 phút). Chế độ 5 tầng/Endless **không** làm ở bản này.
2. **Mức độ trưng bày trên Trang Chủ:** ✅ **Hero Featured lớn** ngay đầu trang chủ (banner `★ FLAGSHIP` + tiến độ sống + nút `Enter Sanctuary →`), **và** game đứng đầu `src/games/registry.ts` với badge Flagship.
3. **Ngôn ngữ hiển thị trong game:** ✅ **Song ngữ EN / VI** có toggle trong game, **mặc định EN** — dictionary tập trung tại `i18n.ts`. (Hero flagship trên trang chủ để **tiếng Anh**.)

### Câu hỏi còn mở (chưa quyết)
1. **Đa thiết bị:** có cần sync Sanctuary lên backend (endpoint `/api/astral/sanctuary`) để chơi tiếp trên máy khác, hay local là đủ?
2. **Bảng xếp hạng Quẻ Ngày:** có muốn seed daily chung server + leaderboard không? (hiện seed theo ngày nhưng chưa có bảng xếp hạng)
3. **Thăm Vòm Trời bạn bè / Sao Ước:** cần backend endpoint đọc sanctuary người khác + inbox quà; bạn có muốn làm Phase 7 không?
