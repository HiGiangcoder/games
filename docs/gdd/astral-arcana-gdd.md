# GDD: ASTRAL ARCANA — Vòm Trời 12 Cung Hoàng Đạo

> **Vai trò sản phẩm:** **Flagship Game (Tựa game chủ đạo)** của **ORZ Games** (`https://games.orzntg.id.vn`)  
> **Game ID (slug):** `astral-arcana` (`src/games/astral-arcana/`)  
> **Thể loại:** Interactive Tarot Strategy · Roguelite Combo Engine · Persistent Celestial Sanctuary Builder  
> **Nền tảng:** Web Browser (Desktop & Mobile Touch) — `React 19 + TypeScript 5.8 + High-DPI Canvas 2D + CSS 3D Foil + Web Audio + Supabase Sync`  
> **Bảng màu chủ đạo:** Midnight Sky `#040817` · Celestial Gold `#fcd34d` · Starlight Blue `#7dd3fc` · Eclipse Violet `#a78bfa` · Rose Flare `#fb7185`  
> **Phiên bản tài liệu:** `1.0` — Concept, Core Loop, 12-Zodiac Systems, UX-UI, VFX & Technical Blueprint

---

## 1. Tầm Nhìn & Trụ Cột Thiết Kế (Vision & Pillars)

### 1.1. Elevator Pitch
**ASTRAL ARCANA** là tựa game chủ đạo gắn liền với bản sắc bầu trời chiêm tinh của **ORZ Games**, kết hợp giữa **lối chơi trải bài Tarot tương tác có chiều sâu chiến thuật** (*tương tự tinh thần gây nghiện của Balatro × Slay the Spire × nghệ thuật chiêm tinh*) và **hành trình xây dựng lâu dài một Vòm Trời 12 Cung Hoàng Đạo sống động (Celestial Sanctuary)** qua từng ngày quay lại.

Mỗi lần vào game, người chơi rút và xoay những lá bài Tarot ánh kim lấp lánh (xuôi **Ánh Sáng** hoặc ngược **Nguyệt Thực**), thả chúng lên **Tinh Đồ (Celestial Spread)** để kích hoạt chuỗi phản ứng **12 Cung Hoàng Đạo** ngoạn mục trên bầu trời sao, thu hoạch tinh hoa vũ trụ và **thắp sáng từng chòm sao, xây dựng công trình thiên văn và tinh chỉnh bầu trời đêm của riêng mình**.

### 1.2. Bốn Trụ Cột Cốt Lõi (4 Design Pillars)
1. **Tương Tác Tarot Giàu Xúc Giác (Tactile Tarot Alchemy):**
   - Mỗi lá bài là một tác phẩm nghệ thuật tỉ lệ Tarot chuẩn (`2 : 3.4`), có hiệu ứng **nghiêng 3D theo con trỏ, ánh kim holographic foil** và cơ chế **Xoay Xuôi / Ngược (`Upright` ↔ `Reversed`)** thay đổi hoàn toàn chiến thuật ngay trên tay.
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
Một bộ bài của người chơi (từ `16` đến `28` lá, tùy chỉnh được ở Vòm Trời trước khi vào ván) gồm 3 nhóm:

| Nhóm bài | Số lượng tổng | Vai trò chiến thuật | Cách tương tác |
| --- | :---: | --- | --- |
| **12 Lá Hoàng Đạo (Zodiac Arcana)** | 12 cung (nhiều bậc nâng cấp: *Thường → Ánh Sao → Hoàng Kim*) | Xương sống tạo điểm **Ánh Sao (Starlight)**, mang **Nguyên Tố** (`Hỏa / Thổ / Khí / Thủy`) & **Tính Chất** (`Khởi / Cố / Biến`), kích hoạt hiệu ứng đặc trưng 12 cung | Đặt lên các **Ô Tinh Tú (Star Nodes)**; xoay **Xuôi / Ngược** |
| **10 Lá Ẩn Chính (Major Arcana)** | 10 lá mở khóa dần qua Thiên Cầu Nghi | "Bẻ cong luật bàn chơi": xoay cả tinh đồ, đảo ngược hàng loạt, nhân bản lá kề bên, phá bỏ nguyền rủa | Đặt lên ô hoặc kích hoạt trực tiếp vào bàn (Instant Ritual) |
| **Lá Thiên Tượng (Astral Omens)** | 12 lá hỗ trợ | Nối thêm dây sao (**Star Bridge**), đổi nguyên tố ô, bảo vệ lá khỏi Boss, dồn năng lượng | Thả trực tiếp lên **Dây Liên Kết (Leyline)** hoặc 1 lá đã đặt |

### 3.2. Cơ Chế Chữ Ký: Xoay Bài Xuôi / Ngược (`Upright` ↔ `Reversed`)
Mọi lá bài Tarot trên tay người chơi đều có thể **xoay 180°** bất kỳ lúc nào trước khi đặt (bấm **`R`**, **Chuột phải**, nút **`↻ Flip`** trên lá, hoặc **cử chỉ vuốt xoay / chạm đúp** trên mobile):

- **Thuận Chiều (`Upright` — Viền Vàng Ánh Trăng `#fcd34d`):**
  - Nguồn sáng ổn định, cộng hưởng hài hòa, tạo khiên/lá mới, tăng hệ số an toàn cho đồng minh cùng nguyên tố.
- **Ngược Chiều (`Reversed` — Viền Tím Nguyệt Thực `#a78bfa`):**
  - Nguồn năng lượng đảo nghịch **rủi ro cao — phần thưởng lớn**: hy sinh điểm một lá để nhân ba lá đối xứng, phá hủy trạng thái xấu để đổi thành hệ số nhân, hút năng lượng từ các ô xung quanh, hoặc mở khóa combo **Nguyệt Thực Đối Xung (`Perfect Eclipse`)**!
- **Tính trực quan UX:** Khi xoay, toàn bộ mặt lá xoay mượt 3D `rotateZ(180deg)`, đổi hào quang viền giữa **Vàng Mặt Trăng ↔ Tím Nhật Thực**, và dòng mô tả ngắn trên lá lập tức đổi sang hiệu ứng tương ứng — người chơi hiểu ngay lập tức mà không cần đọc bảng tra cứu.

### 3.3. Bàn Trải Bài (Celestial Spreads) & Góc Chiếu Chiêm Tinh (Astrological Aspects)
Mỗi tầng trong phiên chơi mở ra một **Tinh Đồ** gồm các **Ô Tinh Tú (Nodes)** nối nhau bằng **Dây Tinh Tú (Leylines)**:

```text
TẦNG I: HOÀNG HÔN (3 Ô — Tam Giác Định Mệnh)       TẦNG II: NỬA ĐÊM (5 Ô — Ngôi Sao Chiêm Tinh)
                                                             [2: Thiên Đỉnh]
            [1: Hiện Tại]                                       /       \
             /         \                             [1: Đông]---[3: Tâm]---[4: Tây]
    [0: Quá Khứ]-----[2: Tương Lai]                             \       /
                                                             [5: Vực Sâu]

TẦNG III: THIÊN ĐỈNH (7 Ô — Vương Miện Tinh Tú) — Có 3 trục Đối Xung (Opposite Pairs) xuyên tâm!
```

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

## 7. Hướng Thiết Kế Mỹ Thuật, UX-UI & Hiệu Ứng (Art Direction & Juiciness)

> **Mục tiêu thẩm mỹ:** *"Bước vào ASTRAL ARCANA phải giống như mở một cuốn sách chiêm tinh mạ vàng giữa đài thiên văn đêm đầy sao — thanh thoát, huyền bí, mượt 60fps ngay trên trình duyệt, không rườm rà."*

### 7.1. Kiến Trúc Giao Diện 3 Màn Hình Trong 1 Không Gian Liên Mạch (Seamless Stage)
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
--------------------------------------------------------------------------------
  Tầng II: Nửa Đêm  |  Đích: 680 / 1,100 ✨   |  Lượt: 1/2  |  Đảo bài: 2
  Boss: "Sao Thủy Nghịch Hành" (1 lá khóa Ngược)          [ Bộ bài: 14 ]
--------------------------------------------------------------------------------
                             [ Node 2: 🔥 Hỏa ]
                              /              \
         [ Node 1 ] -------- [ Node 3: ✦ Tâm ] -------- [ Node 4: 🌙 Thực ]
                              \              /
                             [ Node 5: 💨 Khí ]
                 (Nền Canvas 2D vẽ chòm sao & hiệu ứng nổ combo!)
--------------------------------------------------------------------------------
  [ ↻ Xoay (R) ]                                    [ ✨ KHAI MỞ TINH ĐỒ ]
            /---------\  /---------\  /---------\  /---------\  /---------\
           |   ARIES   ||    LEO    ||  AQUARIUS ||   LIBRA   ||  THE MOON |
           |  ✦ Xuôi   ||  ✦ Xuôi   ||  ☾ Ngược  ||  ✦ Xuôi   ||  Ẩn Chính |
            \---------/  \---------/  \---------/  \---------/  \---------/
              (Xòe quạt 3D mượt · Hover nổi lên & ánh kim lấp lánh!)
================================================================================
```

### 7.2. Thiết Kế Lá Bài Tarot "Đẹp Không Tì Vết" Không Cần File Ảnh Nặng
Để đạt chất lượng nghệ thuật chuẩn game indie cao cấp mà **tải tức thì dưới 1 giây** trên web (tuân thủ nguyên tắc ít dependency của `AGENTS.md`):
- **Khung Tarot Art-Nouveau SVG:** Các góc hoa văn đường cong thiên văn, ký hiệu nguyên tố, số La Mã (`I`–`XII`), đường viền hai lớp vàng mảnh (`#fde68a`) trên nền đêm sâu (`#070f26 → #131c3d`).
- **Tranh Chòm Sao Động Ở Giữa Lá:** Sử dụng trực tiếp dữ liệu tọa độ sao thật của 12 cung (đồng bộ với `src/components/ZodiacMarquee.tsx`!), vẽ bằng SVG/Canvas mini với các điểm sao lấp lánh xanh-trắng, nét nối mảnh ánh vàng, và quầng tinh vân dịu theo màu nguyên tố!
- **Hiệu Ứng Ánh Kim 3D (`CSS 3D Tilt + Holographic Foil`):**
  - Khi di chuột/chạm lên lá bài, tính tọa độ tương đối `(nx, ny)` trong `[-1, 1]` để áp `perspective(900px) rotateX(...) rotateY(...)`.
  - Lớp phủ `::after` dùng `linear-gradient` ánh ngọc trai / vàng kim + `mix-blend-mode: color-dodge` di chuyển ngược góc nghiêng — lá **Ánh Sao (Tier 2)** ánh lấp lánh xanh lam, lá **Hoàng Kim (Tier 5)** ánh vàng cầu vồng cực sang!
- **Phản Hồi Kéo-Thả & Phóng Đại Cảm Xúc (Game Feel / Juiciness):**
  - Nhấc bài lên: bóng đổ tách sâu khỏi bàn, lá nghiêng nhẹ theo vận tốc kéo, các **Ô Tinh Tú hợp lệ phát nhịp sáng** và hiện trước **nhãn Combo dự kiến** *(VD: `+ Tam Hợp Hỏa ×3!`, `+ Nguyệt Thực ×4!`)* giúp người chơi tự tin ra quyết định!
  - Thả bài xuống ô: cú **snap từ tính** nhẹ, vòng sóng sao tỏa ra 180ms, âm thanh chạm bài giấy + chuông sao giòn.
  - Khai mở Tinh Đồ: từng lá bật sáng tuần tự `240ms/nhịp`, đường dây sao chạy tia sáng sang lá kế tiếp, **chòm sao thật của cung đó bung lớn trên nền Canvas 2D**, bộ đếm điểm quay số nhanh kèm rung nhẹ (`micro screen-shake`) ở các combo `×3` trở lên!

### 7.3. Thiết Kế Âm Thanh (Celestial Soundscape)
Tích hợp trực tiếp vào `src/lib/audioAssets.ts` sẵn có (tự động tắt nhạc nền khi bật voice chat, hỗ trợ nhạc nền chiêm tinh đang có trên ORZ Games):
- **Nhạc nền:** Dùng bộ OST chiêm tinh CC0 hiện có (`Sparkling Cosmic Dust`, `Moongate`, `Celestial Peace`...), tự dịu nhẹ hơn khi vào màn Vòm Trời.
- **SFX Tổng Hợp (Procedural Web Audio — sắc nét, không độ trễ):**
  - *Rút / lật bài:* Tiếng lướt giấy mềm (filtered pink noise) + lách tách tinh thể cao.
  - *Xoay Xuôi ↔ Ngược:* Âm thanh đồng hồ thiên văn xoay nhẹ (Xuôi: hợp âm trưởng sáng; Ngược: hợp âm thứ trầm huyền bí).
  - *Chuỗi Combo Cascade:* Thang âm Ngũ Cung (*Pentatonic Harp*: `C5 → D5 → E5 → G5 → A5 → C6 → D6 → E6`) tăng dần cao độ sau mỗi nhịp kích hoạt — tạo cảm giác hưng phấn giống *Balatro*!
  - *Nguyệt Thực / Thăng Hoa Chòm Sao:* Tiếng chuông đồng ngân sâu + sóng hài tinh vân kéo dài `1.6s`.

### 7.4. Vị Trí Flagship Trên Trang Chủ ORZ Games (`HomePage.tsx`)
Để khẳng định **ASTRAL ARCANA** là tựa game chủ đạo của web:
- Đặt 1 **Featured Flagship Banner Card** nổi bật ngay đầu trang chủ (phía trên lưới game arcade thường, vẫn hài hòa chìm-nổi với dải 12 cung hoàng đạo và bầu trời sao):
  - Hiển thị tiến độ sống của chính người chơi ngay trên thẻ *(VD: `Vòm Trời: 4/12 Cung đã thắp sáng · Quẻ Ngày hôm nay sẵn sàng ✨`)* kèm nút **`Tiếp Tục Vòm Trời`**!
  - Nằm ở vị trí đầu tiên trong `src/games/registry.ts` với huy hiệu **`★ Flagship`**.

---

## 8. Kiến Trúc Kỹ Thuật & Lưu Trữ Dữ Liệu (Technical Blueprint)

Tuân thủ 100% quy ước của `AGENTS.md`:
- Lazy-loaded module cô lập tại `src/games/astral-arcana/`, không static import component game trong `registry.ts`.
- Không thêm thư viện nặng bên ngoài (chạy thuần React 19 + TypeScript strict + Canvas 2D + SVG + Web Audio).
- Dọn dẹp triệt để mọi `requestAnimationFrame`, timer, event listener, audio node khi unmount / restart (`sessionKey`).

### 8.1. Cấu Trúc Thư Mục Đề Xuất
```text
src/games/astral-arcana/
├── meta.ts                         # GameMeta (category: 'strategy', accentColor: '#fcd34d', supportsTouch: true)
├── AstralArcana.tsx                # Default export root (View switcher: Sanctuary ↔ Table ↔ Grimoire ↔ 1v1)
├── AstralArcana.css                # Scoped `.aa-*` CSS (3D Tarot foil, responsive mobile layout)
├── data/
│   ├── zodiacs.ts                  # Dữ liệu 12 cung (tọa độ sao, Upright/Reversed, công trình, màu nguyên tố)
│   ├── majorArcana.ts              # 10 lá Ẩn Chính + 12 lá Thiên Tượng + 24 Thánh Vật Tinh Tú
│   ├── spreads.ts                  # Định nghĩa các Tinh Đồ (3/5/7/12 ô, tọa độ, leylines, cặp đối xứng)
│   └── bosses.ts                   # Thiên Tượng Boss & hiệu ứng pha Mặt Trăng / mùa Hoàng Đạo thực
├── engine/
│   ├── types.ts                    # Strict TS types cho Card, Spread, RunState, SanctuaryState
│   ├── resolver.ts                 # Bộ máy tính Góc Chiếu (Trine, Conjunction, Eclipse, Cross) & chuỗi Cascade
│   ├── runManager.ts               # Quản lý phiên 3 tầng, seed Quẻ Ngày (Mulberry32 PRNG), Draft phần thưởng
│   ├── sanctuary.ts                # Kinh tế nâng cấp 12 Cung (T0-T5), Thiên Cầu Nghi (T1-T10), tính Sương Sao 24h
│   ├── astronomy.ts                # Tính cung đương mùa & pha Mặt Trăng thực theo ngày hiện tại
│   └── duelEngine.ts               # Luật 1v1 Duel of Fate đồng bộ qua src/lib/multiplayer.ts
├── renderer/
│   ├── SanctuaryCanvas.tsx         # Canvas 2D vẽ Vòm Trời 12 Cung, Thiên Cầu Nghi, hành tinh quay & Sương Sao
│   ├── ConstellationVfxCanvas.tsx  # Canvas 2D vẽ 12 hoạt ảnh chòm sao độc bản & hiệu ứng Nguyệt Thực/Tam Hợp
│   └── soundEngine.ts              # Web Audio procedural SFX (thang âm combo ngũ cung, lật bài, chuông sao)
├── components/
│   ├── TarotCard.tsx               # Lá bài Tarot 3D tilt + holographic foil + hoạt ảnh xoay Xuôi/Ngược
│   ├── TarotTableView.tsx          # Bàn trải bài tương tác (kéo-thả desktop + chạm-đặt mobile)
│   ├── DailyProphecyModal.tsx      # Nghi thức rút Quẻ Bài Hằng Ngày
│   ├── ZodiacUpgradeDrawer.tsx     # Panel nâng cấp chi tiết từng cung hoàng đạo
│   └── GrimoireView.tsx            # Sổ tay bộ sưu tập bài, tùy biến bộ bài & Thánh Vật
└── storage.ts                      # Lưu trữ qua createGameStorage('astral-arcana') + đồng bộ cloud Supabase
```

### 8.2. Lưu Trữ Bền Vững (Offline Local + Cloud Sync)
- **Mọi người chơi (kể cả Guest):** Lưu tức thời qua `createGameStorage('astral-arcana')` (key `orz-games:astral-arcana:sanctuary-v1`) để không bao giờ mất tiến độ ngay cả khi offline.
- **Tài khoản đã đăng nhập (Supabase Cloud Sync):** Thêm 1 bảng nhẹ `public.astral_sanctuaries` (`user_id uuid primary key`, `state jsonb`, `dome_level int`, `daily_best int`, `daily_date date`, `updated_at timestamptz`) kèm RLS cho phép chính chủ ghi và mọi người đọc (phục vụ tính năng **Thăm Vòm Trời bạn bè** & **Bảng Xếp Hạng Quẻ Ngày**!).
- **Tương thích `GameShell`:**
  - `onScoreChange`: gửi **Điểm Ánh Sao** hiện tại trong ván (hoặc tổng **Cấp Vòm Trời** khi ở Sanctuary).
  - `onHighScoreChange`: ghi nhận kỷ lục điểm 1 ván cao nhất.

### 8.3. Tối Ưu Cho Mobile (`<= 640px`)
- Không bắt buộc kéo-thả khó bấm trên màn nhỏ: hỗ trợ song song cả **Kéo-Thả (Drag)** lẫn **Chạm-Chọn Bài → Chạm Ô Tinh Tú (Tap-to-Place)**.
- Xoay Xuôi/Ngược trên mobile bằng 1 nút **`↻`** gọn ngay trên lá đang chọn (hoặc chạm đúp vào lá).
- Xòe bài dạng vòng cung gọn sát đáy màn hình, kéo ngang mượt nếu có nhiều hơn 5 lá.

---

## 9. Lộ Trình Triển Khai 4 Giai Đoạn (Phased Roadmap)

Để đảm bảo vừa ra mắt sớm chơi đã tay, vừa hoàn thiện độ bóng bẩy đúng chuẩn game chủ đạo:

| Giai đoạn | Phạm vi bàn giao | Tiêu chí hoàn thành (Done Definition) |
| --- | --- | --- |
| **Phase 1 — Core Tarot Engine & Visual Craft** | Bộ 12 lá Hoàng Đạo + `TarotCard` 3D Foil & Xoay Xuôi/Ngược + Tinh Đồ 3/5/7 ô + Bộ máy Combo (Hợp Tinh, Tam Hợp, Nguyệt Thực, Đại Thập Tự) + 12 hoạt ảnh chòm sao cơ bản + Web Audio SFX | Chơi trọn 1 ván 3 tầng mượt 60fps trên Desktop & Mobile, cảm giác lật bài và nổ combo cực kỳ đã tay |
| **Phase 2 — Vòm Trời 12 Cung (Sanctuary Builder)** | `SanctuaryCanvas` tương tác + Nâng cấp 12 Cung (Bậc 0→5) + Thiên Cầu Nghi (Bậc 1→10) + Sương Sao 24h + 10 lá Ẩn Chính + 24 Thánh Vật + Sổ tay Grimoire & Tùy chỉnh bộ bài | Người chơi hoàn toàn có vòng lặp *Chơi Tarot → Gặt Tinh Hoa → Xây Vòm Trời đẹp lên từng ngày* lưu bền vững |
| **Phase 3 — Daily Sky, Cloud Sync & Flagship Showcase** | Quẻ Bài Hằng Ngày (seed chung) + Đồng bộ Pha Mặt Trăng & Mùa Hoàng Đạo thực + Lưu Cloud Supabase + Bảng Xếp Hạng Quẻ Ngày + Featured Banner nổi bật trên `HomePage` | Trở thành tâm điểm trang chủ ORZ Games, đồng bộ tiến độ đa thiết bị |
| **Phase 4 — Social Dome & 1v1 Duel of Fate** | Ghé thăm Vòm Trời bạn bè từ khung Chat/Online + Gửi Sao Ước hằng ngày + Chế độ đối kháng **1v1 Duel of Fate** (Online & Local) | Hoàn thiện trọn vẹn trải nghiệm cộng đồng chiêm tinh trên ORZ Games |

---

## 10. Câu Hỏi Chốt Trước Khi Bắt Đầu Code (Open Decisions)

Trước khi triển khai **Phase 1**, có 3 lựa chọn thiết kế ngắn để bạn chốt theo gu riêng:
1. **Nhịp độ ván chơi mặc định:** Bạn thích một ván trải bài ngắn gọn **~3–5 phút (3 tầng)** để chơi nhanh mỗi ngày, hay sâu hơn **~8–12 phút (5 tầng kiểu Balatro)**? *(Khuyến nghị: 3 tầng chuẩn + mở chế độ Endless cho ai muốn chơi dài).*
2. **Mức độ trưng bày trên Trang Chủ:** Bạn muốn **ASTRAL ARCANA** có một **khối Hero Featured lớn** ngay đầu trang chủ (trên dải các game arcade khác), hay giữ dạng card đồng đều nhưng gắn nhãn `★ Flagship` ở vị trí #1?
3. **Ngôn ngữ hiển thị trong game:** Giữ **Tiếng Anh** đồng bộ với toàn bộ UI hiện tại của ORZ Games (kèm thuật ngữ chiêm tinh quốc tế), hay làm **song ngữ Việt / Anh**?
