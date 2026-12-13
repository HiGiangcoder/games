# GDD: FISHING ISLAND — Đảo Câu Cá 3D Cùng Bạn Bè

> **Tên tạm:** `fishing-island` ("Đảo Câu Cá") — slug thư mục: `src/games/fishing-island/`
> **Thể loại:** 3D Cozy Fishing MMO-lite · Social Sandbox · Gacha Equipment Progression
> **Nền tảng:** Web Browser — **Desktop only (chuột/phím)** — `React 19 + TypeScript 5.8 + Three.js (WebGL) + Web Audio/WebRTC`
> **Máy chủ:** Backend tự host trên VPS VN (`server/`, nginx `/api` + `/realtime`) — *không dùng Supabase*
> **Ngôn ngữ:** Song ngữ **EN / VI**, toggle ngay trong game, **mặc định EN** (đồng bộ toàn hub)
> **Phiên bản tài liệu:** `1.0` — Concept, Core Loop, Gacha & Kinh tế Xu, Đảo 16 người, Spatial Voice, Chat đầu nhân vật, Tùy chọn nhân vật, Lộ trình MVP

### Trạng thái tài liệu

| Hạng mục | Trạng thái |
|---|---|
| Thiết kế khái niệm (concept, vòng lặp, kinh tế) | ✅ Bản 1.0 này |
| **[BƯỚC 0 — Duyệt trước khi code]** Chốt engine 3D + gói asset CC0 | ⏳ Chờ chủ dự án duyệt |
| Phase 1 — MVP: 1 đảo, đi bộ, câu cá solo, bán cá, nâng cấp 4 món đồ | ⏳ Chưa làm |
| Phase 2 — Multiplayer đảo 16 người + chat đầu nhân vật + spatial voice | ⏳ Chưa làm |
| Phase 3 — Tùy chọn nhân vật, khu vực hiếm, sự kiện thời tiết/ngày đêm | ⏳ Chưa làm |

> **Quyết định đã chốt với chủ dự án:**
> - Engine 3D: **Three.js** (chunk lazy riêng, model low-poly CC0 — Kenney/Quaternius).
> - Đảo: **server tự host 1 đảo chung 16 người** + **đảo riêng tư 8–16 người theo mã mời**.
> - Kinh tế: **xu chỉ kiếm trong game** (bán cá/cua/cổ vật), **không nạp tiền thật**.
> - Giọng ở gần: **không cần người kia đồng ý** (như đời thật — bật mic là người gần nghe thấy).
> - **Có tranh cá**: hai người quăng trúng cùng điểm thì cá thuộc về người giật cần trước.
> - **Cổ vật**: bán lấy xu **hoặc** đem vào khu trưng bày cá nhân để khoe với mọi người trên đảo.
> - **Desktop only**: game chơi trên máy tính (chuột/phím) — không xét mobile.

---

## 1. Tầm Nhìn & Trụ Cột Thiết Kế (Vision & Pillars)

### 1.1. Elevator Pitch

**Fishing Island** là một hòn đảo 3D ấm cúng nơi người chơi tự do đi bộ (WASD/mũi tên), chọn một bãi câu bên hồ/biển, quăng cần và chờ đợi — lắng nghe tiếng sóng, tiếng chim, và tiếng *các bạn câu cá gần mình trò chuyện*. Câu được cá/cua/cổ vật → bán lấy **Xu** → nâng cấp **cần câu, dây cước, móc câu, mồi câu** → câu được loài quý hiếm hơn ở vùng nước khó hơn. Mọi người trên đảo đều tận hưởng nhịp khoan thai đó cùng nhau: gần nhau thì nghe rõ giọng nói, ở xa thì chỉ nghe vọng mơ hồ như thật.

### 1.2. Ba Trụ Cột Cốt Lõi (3 Design Pillars)

1. **Bình Yên Xã Hội (Cozy Social Presence):**
   - Đảo là nơi *ở lại* chứ không phải *thi đấu*. Không có thua/thắng, không có bảng xếp hạng ép buộc.
   - Sự hiện diện của người khác là phần thưởng chính: chat nổi trên đầu, giọng nói theo khoảng cách, cùng ngồi câu một chỗ, cùng reo khi ai đó câu được cá hiếm.
2. **Gacha Trong Suốt & Không Độc Hại (Fair Gacha Progression):**
   - "Gacha" ở đây là **bảng tỉ lệ thả đồ theo chất lượng trang bị**, hiển thị công khai 100% trong game (không hộp mù, không tỉ lệ ngầm).
   - Nâng cấp đồ bằng Xu từ hoạt động câu — tiến bộ chậm mà chắc, **không bao giờ mất đồ, không giới hạn lượt quay trá hình**.
3. **Chậm Mà Chắc (Slow Is The Point):**
   - Câu cá là bộ môn chờ đợi có chủ đích. Mồi giả mặc định: câu vĩnh viễn, chỉ cá nhỏ, lâu cắn — người chơi mới vẫn có cá bán ngay phút đầu.
   - Nhịp chơi 5–15 phút/phiên, rời đi lúc nào cũng được, cá trong túi tự bán khi về quầy.

---

## 2. Thế Giới: Đảo Câu Cá (The Island)

### 2.1. Bố Cục Đảo (Map Layout)

Một hòn đảo đơn hình oval, chia 3 vành tự nhiên — vòng ngoài là vùng câu phổ thông, vòng trong sâu hơn là vùng quý hiếm:

```text
                    N
        ┌───────────────────────────────┐
        │  🏪 Khu chợ trại: Shop đồ      │ ← mua cần/dây/móc/mồi
        │            + Quầy bán cá (xu)│ ← bán cá/cua/cổ vật ngay cạnh shop
        │  🖼️ Khu trưng bày cá nhân     │ ← cổ vật đã trưng bày, ai vào đảo cũng thấy
        │        🌲 Rừng rậm                │
        │   ┌─────────────────────┐       │
        │   │  🏞️ Hồ trong (giữa đảo)   │ ← vùng nước sâu: cá quý + cổ vật │
        │   │   bãi đá · cầu gỗ   │       │
        │   └─────────────────────┘       │
        │  🌊 Bãi biển vòng quanh đảo     │ ← vùng câu phổ thông (mặc định) │
        └───────────────────────────────┘
                    S
```

| Khu vực | Nước | Loài vật mong đợi | Yêu cầu mở khóa |
|---|---|---|---|
| **Bãi biển** (vành ngoài) | Nông | Cá nhỏ phổ thông, cua, tôm, sao biển | Mặc định |
| **Hồ trong** (giữa đảo) | Sâu | Cá vừa→lớn, cá chép, cá hiếm theo mùa | Cần ≥ bậc 2 **hoặc** dây ≥ bậc 2 |
| **Bãi đá / Cầu gỗ** (khu câu đặc biệt trên hồ) | Sâu+ | Cổ vật, cá hiếm theo mùa, “cá vua” của đảo | Cần ≥ bậc 3 + mồi thật |

Ranh giới khu vực **không khóa cứng** bằng cửa: người chơi đi tới đâu cũng câu được, chỉ là *bảng tỉ lệ* thay đổi theo vùng. Muốn câu hồ mà cần còn yếu → vẫn câu được, chỉ toàn cá nhỏ và hay đứt dây — cảm giác rất thật và khuyến khích nâng cấp.

### 2.1b. Khu Chợ Trại & Khu Trưng Bày (Market Row & Personal Showcase)

Đi bộ về phía bắc trại là **khu chợ** — hai quầy nằm **cạnh nhau** để vòng lặp mua/bán liền mạch trong một lần ghé:

| Quầy | Vị trí | Chức năng |
|---|---|---|
| **Shop đồ câu** | Trại, phía trái | Mua cần/dây/móc theo bậc, mua mồi thật (gói 10/50 lần quăng). Bảng % tỉ lệ hiển thị ngay trong panel mua (§5.3) |
| **Quầy bán cá** | Ngay bên phải shop | Bán cá/cua/tôm/cổ vật lấy Xu (§5.4, §5.5). Giá theo loài + cân nặng, hiện trước khi xác nhận bán |
| **Khu trưng bày cá nhân** | Bên cạnh quầy, trong trại | **Kệ trưng bày của riêng mỗi người chơi** (§6.2): cổ vật đã đặt lên kệ hiện 3D tại đây cho *mọi người trên đảo* tới xem, kèm biển tên chủ kệ |

- Chạy tới trước quầy (trong bán kính tương tác ~3m) → panel quầy tự mở phía dưới màn hình; rời xa → tự đóng. Không có menu teleport: muốn mua đồ là phải đi bộ tới chợ — đây cũng là chỗ nóng gặp nhau/nghe giọng nhau trên đảo.
- Người mới spawn ngay cạnh khu chợ: mua được mồi giả (mặc định đã có sẵn), bán mẻ cá đầu tiên trong 2 phút đầu mà không cần học đường.

### 2.2. Hai Loại Đảo (Server Worlds)

| Loại | Cách vào | Sức chứa | Mục đích |
|---|---|---|---|
| **Đảo chung** | Nút "Vào đảo chung" — server tự host, luôn mở | **16 người** | Gặp người lạ, câu thư giãn, khoe cá |
| **Đảo riêng** | Tạo đảo / nhập mã mời (link `/play/fishing-island?island=CODE`) | **8–16 người** (chủ đảo chọn khi tạo) | Nhóm bạn, gia đình, lớp học |

Quy tắc đảo:
- Đảo chung đầy (16) → người chơi tiếp theo được đưa sang "đảo chung 2" (ánh xạ cùng bản đồ, dữ liệu tiến trình cá nhân dùng chung toàn cục). Người chơi không bao giờ bị từ chối vào chỉ vì đông.
- Đảo riêng: ai có mã là vào được; chủ đảo có thể đóng/mở đảo, đá người gây rối (báo cáo qua hệ thống chat sẵn có).
- **Chủ đảo rời đảo = mọi người tự out (đã chốt):** đảo riêng do chính người chơi host chạy trong phiên của chủ đảo (không phải thuê server riêng). Chủ đảo rời/trang đóng → đảo kết thúc, toàn bộ thành viên bị đưa về đảo chung (hoặc trang chọn đảo) kèm thông báo “Chủ đảo đã rời — đảo đã đóng”. Tiến trình cá nhân (xu/đồ/sổ tay) lưu server nên không mất gì; chỉ mất phiên hiện tại.
- **Không cần đăng nhập vẫn vào được đảo** (như các game khác của hub), nhưng **mua bán/nâng cấp đồ và lưu tiến trình yêu cầu tài khoản** (xem §5.4) để chống gian lận xu.

### 2.3. Chu Kỳ Ngày / Đêm & Thời Tiết (Phase 3)

- Đảo dùng giờ thật của người chơi: ban ngày sáng xanh, hoàng hôn cam, ban đêm trời sao + đèn lồng trại.
- Một số loài chỉ cắn vào hoàng hôn/đêm (cá mặt trăng, tôm hùm đèn). Ghi rõ trong sổ tay loài ("Chỉ cắn lúc hoàng hôn").
- Phase 1–2: cố định ban ngày. Phase 3 mới thêm chu kỳ.

---

## 3. Vòng Lặp Trò Chơi (Core Loops)

```mermaid
flowchart LR
    A["1. Chọn nhân vật\n& vào đảo (16 người)"] --> B["2. Đi dạo tìm bãi câu\n(gần người khác = nghe giọng/chat)"]
    B --> C["3. Quăng cần & chờ\n(thả mồi, phao nhấp nháy)"]
    C --> D["4. Cá cắn! Mini-game\nkéo thả / giữ nhịp"]
    D --> E["5. Thu hoạch\n(cá · cua · tôm · cổ vật)"]
    E --> F["6. Về khu chợ trại\nbán cá lấy Xu (quầy cạnh shop)"]
    F --> G["7. Liền bên: mua/nâng cấp đồ\n(cần · dây · móc · mồi)"]
    G --> H["8. Vùng nước sâu hơn\nLoài quý hiếm hơn"]
    H --> C
    C -.-> I["Xã hội: chat đầu nhân vật\nspatial voice theo khoảng cách"]
```

### Ba Nhịp Chơi

| Nhịp | Thời lượng | Hành động chính | Cảm giác |
|---|---|---|---|
| **Micro — 1 lần quăng** | 5–40 giây | Chọn điểm quăng → chờ phao → cá cắn → giữ/kéo/giật đúng nhịp | Hồi hộp ngắn, tay có việc làm |
| **Session — buổi câu** | 5–15 phút | Đi quanh đảo, đổi bãi, trò chuyện, bán cá, mua 1 món đồ | Thư thả, gắn kết xã hội |
| **Meta — tuần/tháng** | 15–30 phút/ngày | Đủ xu nâng bậc đồ, mở vùng hồ/cầu gỗ, săn “cá vua”, sưu tầm cổ vật | Tiến bộ rõ ràng, có mục tiêu dài hạn |

---

## 4. Cơ Chế Câu Cá Cốt Lõi (Fishing Core)

### 4.1. Chu Trình Một Lần Câu (Cast → Wait → Bite → Fight → Catch)

1. **Quăng cần (Cast):** Bấm chuột/phím `Space` (hoặc chạm nút) — phao bay theo quỹ đạo, rơi xuống mặt nước. Điểm rơi quyết định vùng nước (bãi biển/hồ/bãi đá) theo vị trí nhân vật + khoảng quăng.
2. **Chờ cá cắn (Wait):** Phao nhấp nháy nhẹ; thỉnh thoảng cá nhỏ đớp thử (phao rung nhẹ, *không* giật). Thời gian chờ cơ bản phụ thuộc **mồi** (§6.4) và vùng nước.
3. **Cá cắn (Bite!):** Phao chìm hẳn + tiếng “bõm” + `!` trên đầu nhân vật. Người chơi có **1.2 giây** để giật cần (`Space`/chạm nút). Trễ → cá đớp mất mồi, quay lại bước chờ. Cửa sổ giật rộng dần theo bậc dây (dây xịn rung báo sớm hơn).
4. **Giằng co (Fight):** Mini-game 3–8 giây tùy độ to của cá:
   - Giữ `Space`/giữ nút = kéo cần lên.
   - Cá có nhịp giãy (tùy loài): lúc giãy mạnh phải thả lỏng, lúc cá đuối thì kéo.
   - Thanh **độ căng dây (Tension)** 0–100%: chạm đỏ quá lâu → đứt dây (mất mồi, cá chạy); để tuột quá lâu → cá thoát.
   - Bậc dây/móc cao hơn → thanh căng khoan dung hơn, cá lớn giãy ngắn hơn.
5. **Thu hoạch (Catch):** Hiện thẻ cá 3D quay quanh nhân vật + tên loài + cân nặng + độ hiếm ★. Cá vào **túi đồ** (giới hạn 20 ô mặc định, nâng cấp bằng xu ở Phase 3 hoặc tự động bán khi đầy — xem §6.5).

### 4.2. Điều Khiển & Di Chuyển (Desktop Only)

Game chỉ chơi trên máy tính bằng chuột/phím — không thiết kế điều khiển cảm ứng/mobile.

| Hành động | Phím |
|---|---|
| Đi bộ | `WASD` / phím mũi tên |
| Quăng / Giật cần | `Space` hoặc click chuột trái |
| Kéo khi giằng co | Giữ `Space` / giữ chuột trái |
| Thả cần / Thu dây | `Shift` hoặc click lại |
| Mở túi / Bán nhanh | `B` |

- Nhân vật **không chạy** (chỉ đi bộ tốc độ cố định) — giữ nhịp thư thả, tránh biến đảo thành sàn đua.
- Đang câu thì **không di chuyển được**; muốn đổi bãi phải thu dây trước (1 thao tác, không mất mồi nếu là mồi giả).

### 4.3. Tranh Cá (Contested Bite — Đã Chốt: Có)

Hai người có thể quăng trúng **cùng một điểm** trên mặt nước. Cơ chế tranh giành:

- Server đảo đánh dấu mỗi **điểm quăng (spot)** thuộc về người quăng đầu tiên; phao của người thứ hai cắm vào cùng vùng sẽ hiện viền vàng “đang tranh”.
- Khi cá cắn, **chỉ người giật cần trước** (phản ứng nhanh nhất trong cửa sổ Bite §4.1 bước 3) giữ được cá; người còn lại phao nổi lên vô hại (“câu hụt vì chậm tay”), không mất mồi.
- Nếu hai người cùng khung giật (±80ms), cá tính cho người có **độ căng dây đang ổn định hơn** tại thời điểm đó; vẫn hòa thì cá sổng cả hai — khoảnh khắc gây tranh cãi vui nhộn thay vì cay cú.
- **Không giới hạn số người tranh một điểm (đã chốt)** — bao nhiêu người quăng trúng cùng vùng đều tranh được; người thứ ba trở đi chỉ nhận cảnh báo nhẹ “chỗ này đông” chứ không bị chặn.
- Tranh cá là điểm vui xã hội chủ đích: rủ bạn đứng cạnh câu cùng một bãi, nghe nhau reo/gào qua spatial voice ngay tại chỗ.

---

## 5. Hệ Thống Trang Bị & Gacha Trong Suốt (Equipment Gacha)

> “Gacha” ở đây = **bảng tỉ lệ xuất hiện loài vật**, được quyết định bởi **4 món trang bị**. Không có hộp mù, không quay ngẫu nhiên tốn xu: người chơi **mua thẳng** món đồ ở quầy nâng cấp bằng Xu (giá cố định hiển thị rõ), và *chính bảng tỉ lệ câu* mới là phần “gacha” — minh bạch 100% ngay trong giao diện chọn đồ.

### 5.1. Bốn Món Trang Bị

| Món | Vai trò | Thuộc tính chính |
|---|---|---|
| **Cần câu (Rod)** | Tầm quăng + sức kéo | Bậc càng cao: quăng xa hơn (vào vùng sâu), cá lớn giãy yếu hơn |
| **Dây cước (Line)** | Độ bền khi giằng co | Bậc càng cao: cửa sổ Tension rộng hơn, đứt dây ít hơn, báo cắn sớm hơn |
| **Móc câu (Hook)** | Tỉ lệ giữ cá + tốc độ cắn | Bậc càng cao: cá lớn khó sổng hơn, cá cắn nhanh hơn |
| **Mồi câu (Bait)** | Nhịp chờ + loài thu hút | Mồi giả (mặc định): vĩnh viễn nhưng lâu cắn, chỉ cá nhỏ. Mồi thật: cắn nhanh, thu hút loài theo hệ sinh thái, **tiêu hao mỗi lần quăng** |

Mỗi món có **5 bậc**: `Thường → Tốt → Xịn → Cao cấp → Huyền thoại`. Trang bị **không hỏng, không rơi**, mua rồi là sở hữu vĩnh viễn (trừ mồi thật tiêu hao).

### 5.2. Mồi Giả Mặc Định (Bait Mặc Định — Trái Tim Của Người Mới)

- **Vĩnh viễn, không tốn xu mỗi lần quăng**, không bao giờ hết.
- Đổi lại: thời gian chờ cắn **lâu gấp ~3 lần** mồi thật, và **chỉ thu hút loài nhỏ ở vùng nông** (bảng tỉ lệ bị “kẹp” ở nhóm phổ thông bất kể cần/dây tốt tới đâu — muốn cá lớn phải dùng mồi thật phù hợp).
- Đây là thiết kế có chủ đích: người mới câu ngay được, có cá bán lấy xu đầu tiên trong phút đầu, rồi tự nhiên muốn mua mồi thật để câu nhanh và đa dạng hơn.

### 5.3. Công Thức Tỉ Lệ (Gacha Math — Minh Bạch)

Mỗi lần “cá cắn” đều qua 3 lớp quyết định độc lập, mọi lớp đều hiển thị % trong game:

**Lớp 1 — Có cắn không & bao lâu:** thời gian chờ ~ phân phối theo mồi + vùng nước.
Giả định mồi thật: bãi biển 6–14s, hồ 8–18s, bãi đá 10–22s. Mồi giả nhân hệ số ×3.

**Lớp 2 — Nhóm độ hiếm:** trọng số = `base[nhóm][vùng] × hệ số trang bị`.

| Nhóm | Bãi biển | Hồ | Bãi đá/Cầu gỗ | Hệ số cần | Hệ số dây | Hệ số móc |
|---|---|---|---|---|---|---|
| Phổ thông (cá nhỏ, cua, tôm nhỏ) | 78% | 45% | 30% | — | — | — |
| Quý (cá vừa, tôm hùm, sò ngọc) | 18% | 40% | 42% | +4%/bậc | +2%/bậc | +3%/bậc |
| Hiếm (cá lớn theo mùa, cổ vật vụn) | 3.5% | 12% | 20% | +6%/bậc | +3%/bậc | +5%/bậc |
| Huyền thoại (“cá vua”, cổ vật nguyên vẹn) | 0.5% | 3% | 8% | +10%/bậc | +4%/bậc | +8%/bậc |

*(Bảng trên là neo thiết kế Phase 1; con số thật nằm trong `data/rarities.ts` và được hiển thị nguyên văn trong UI — sửa số là sửa cả UI, không có tỉ lệ ngầm.)*

**Lớp 3 — Loài cụ thể trong nhóm:** chọn đều trong nhóm theo vùng + mùa, trừ khi mồi thật có “sở thích” (ví dụ mồi tôm → +tỉ trọng loài giáp xác; mồi trái cây → cá hồ). Mồi giả ép Lớp 3 về nhóm Phổ thông của bãi biển ở *bất kỳ* vùng nước nào.

**Đứt dây / Sổng cá:** xác suất thất bại khi giằng co = `f(cỡ cá, bậc dây, bậc móc, thao tác người chơi)`. Người chơi giỏi giữ Tension đúng nhịp gần như không đứt; nhấn giữ vô tội vạ thì dây Thường đứt ở cá vừa.

### 5.4. Kinh Tế Xu (Coins Economy)

- **Xu chỉ có một nguồn:** bán cá/cua/tôm/cổ vật ở quầy (giá theo loài + cân nặng; cá hiếm được giá cao bất thường để tạo khoảnh khắc “trúng số”).
- **Xu chỉ có ba nơi tiêu:** nâng cấp cần/dây/móc (mua đứt theo bậc), mua mồi thật (theo gói 10/50 lần quăng), mở rộng túi đồ (Phase 3).
- **Không nạp tiền thật, không xu mua bằng tiền, không vật phẩm bán bằng tiền** (đã chốt).
- **Chống gian lận:** số xu + cấp trang bị lưu **trên server** (bảng mới `fishing_profiles`, xem §9.3), mọi giao dịch mua/bán qua API server kiểm tra giá. Client chỉ hiển thị. Người chơi guest (không đăng nhập) câu/bán/xã hội bình thường, nhưng mua đồ nâng cấp cần tài khoản (hiện thông báo mời đăng nhập khi bấm mua lần đầu).
- Giá tham chiếu (neo cân bằng, sẽ tinh chỉnh sau playtest): bán cá phổ thông 5–15 Xu, cá quý 40–120 Xu, cá hiếm 300–900 Xu, huyền thoại 2.500+ Xu. Nâng cấp bậc 1→2 ≈ 150 Xu/món, 2→3 ≈ 600, 3→4 ≈ 2.000, 4→5 ≈ 6.000. Mồi thật: gói 10 lần ≈ 30 Xu.

### 5.5. Túi Đồ & Bán Nhanh

- Túi mặc định 20 ô. Đầy → không quăng tiếp được cho tới khi bán bớt (trừ mồi giả vẫn câu được nhưng cá mới không chứa nổi → tự bán ngay ở giá quầy, hiện thông báo).
- Nút “Bán tất cả” ở quầy bán cá và phím `B` ngoài quầy: bán toàn bộ túi theo giá quầy (trừ cổ vật muốn giữ làm sưu tầm — đánh dấu “giữ” từng món).

### 5.6. Cổ Vật: Bán Hay Trưng Bày (Relics — Sell or Display)

Cổ vật là phần thưởng “trúng số” khi câu ở bãi đá/cầu gỗ. Mỗi cổ vật có hai lựa chọn tại quầy:

| Lựa chọn | Kết quả |
|---|---|
| **Bán** | Nhận Xu theo giá cổ vật (cao hơn cá thường cùng độ hiếm) |
| **Trưng bày** | Đặt lên **kệ trưng bày cá nhân** của mình ở khu chợ trại (§2.1b) — mô hình 3D hiện tại trại cho mọi người trên đảo tới xem, kèm biển tên người sở hữu; **không bán được nữa khi đang trưng bày** (gỡ xuống túi mới bán lại được) |

- Kệ mặc định 6 ô, mở rộng bằng Xu ở Phase 3. Cổ vật trưng bày không bị mất/trộm; người khác chỉ xem và chat/khen được.
- Đây là sink khoe thành tựu xã hội thay cho bảng xếp hạng: thay vì đua điểm, người chơi xây “bảo tàng” nhỏ của riêng mình ngay giữa trại.

---

## 6. Sinh Vật & Cổ Vật (Creatures & Relics) — Nội Dung Gacha

Mỗi loài là 1 bản ghi dữ liệu: tên EN/VI, mô hình 3D low-poly, nhóm hiếm, vùng xuất hiện, mùa, giá bán cơ bản, cân nặng dải, câu lore ngắn (hiện trên thẻ thu hoạch + sổ tay).

| Nhóm | Ví dụ loài (Phase 1: ~18 loài) | Ghi chú |
|---|---|---|
| Cá phổ thông | Cá rô nhỏ, chép con, cá bống, cá trê con | Nhẹ, bán xu nhanh, dễ câu |
| Giáp xác | Cua biển, tôm sú, tôm hùm nhỏ | Hay ở bãi biển; mồi tôm tăng tỉ trọng |
| Cá quý | Cá chép vua, cá lóc, cá chẽm | Cần dây ≥ bậc 2 để giữ nổi cá lớn |
| Cá hiếm theo mùa | Cá hồi mùa xuân, cá ngừ mùa hè… | Đổi theo tháng thật (đồng bộ §2.3) |
| Cá vua của đảo | “Vua Hồ Sâu”, “Ngài Râu Dài” | Huyền thoại, mỗi đảo có 1 loài biểu tượng |
| Cổ vật | Bình gốm vỡ, đồng xu cổ, chìa khóa rỉ, tượng đá nhỏ | Câu lên như “trúng số” ở bãi đá; bán giá cao hoặc trưng bày ở trại |

**Sổ tay loài (Fishdex):** liệt kê mọi loài đã câu được/tìm thấy, tỉ lệ % hiển thị theo đúng bảng §5.3 — mục tiêu thu thập dài hạn thay cho bảng xếp hạng đối kháng.

---

## 7. Xã Hội Trên Đảo: Chat, Voice Theo Khoảng Cách, Bạn Bè

### 7.1. Chat Trên Đầu Nhân Vật (Proximity Chat Bubble)

- Gõ chữ (Enter) → bong bóng chat hiện **trên đầu nhân vật** của người gửi, tự mờ sau ~6 giây, tối đa 2 bong bóng xếp chồng.
- Chỉ người trong **bán kính nghe (~18m)** nhìn thấy bong bóng; xa hơn nhìn thấy chấm “…” mờ hoặc không thấy gì — tạo cảm giác không gian thật.
- Lịch sử chat gồm 2 kênh:
  - **Kênh gần (Nearby):** mọi tin nhắn thấy được bong bóng (kể cả khi đang nhìn ra chỗ khác — kèm số đếm ở góc màn hình).
  - **Kênh toàn đảo (Island/Global):** tab riêng trong khung chat, ai trên đảo cũng đọc được (không bong bóng).
- Tái dụng hạ tầng chat hiện có: `ChatMessage` + topic broadcast nội bộ đảo (§9.2); chat DM/group toàn hub (`src/lib/chat.ts`) hoạt động *song song như cũ* bên ngoài đảo — không thay thế.

### 7.2. Voice Theo Khoảng Cách (Spatial Voice) — Tái Dụng `VoiceRoomSession`

Đã có hạ tầng WebRTC voice theo phòng (`src/lib/voice.ts`, `VoiceRoomSession`, `voiceSettings.ts` với mic gain, noise gate, per-user volume). Đảo câu cá dùng lại nguyên bộ đó, chỉ thêm **lớp khoảng cách**:

- Mỗi người trên đảo là 1 “peer” trong cùng voice room của đảo (`voice-island:<islandId>`), mic bật/tắt theo nút mic quen thuộc của hub.
- **Không cần người kia đồng ý (đã chốt):** bật mic là người ở gần nghe thấy ngay, đúng như đời thật. Người nghe tự bảo vệ mình bằng cách đi xa, mute theo người (`userVolumes`/nút mute sẵn có), hoặc tắt speaker của phòng đảo. Không có cơ chế xin/phê duyệt để “nói với nhau”.
- **Âm lượng nhận tính theo khoảng cách 3D thực tế:** trong bán kính `R_near` (6m) nghe rõ 100%, tụt dần tới `R_far` (24m) về 0%, xa hơn nữa inaudible. Cập nhật theo vị trí mỗi ~150ms (đủ mượt, rẻ băng thông).
- **Hiệu ứng “nói ở xa”:** ngoài tụt volume, áp low-pass filter (cắt tần cao theo tỉ lệ khoảng cách) qua Web Audio graph trước khi phát — giọng xa nghe trầm/mờ đúng như thật, không chỉ nhỏ đi. Pan trái/phải theo phương vị tương đối với camera (StereoPanner).
- Người ở xa không tự nghe thấy mình bị nghe trộm: mic vẫn gửi tín hiệu tới room, nhưng client nhận sẽ tự mute theo khoảng cách ở phía nhận. Ai cũng điều khiển được bằng `userVolumes` sẵn có (chỉnh to nhỏ từng người) + nút mute theo người.
- Giới hạn 16 người/đảo giữ WebRTC mesh ở mức chịu được (~15 kết nối/người); đảo riêng tĩnh hơn, đảo chung đông hơn vẫn trong ngưỡng.

### 7.3. Bạn Bè & Hiện Diện

- Hệ thống bạn bè/lời mời kết bạn sẵn có (`src/lib/friends.ts`, bảng `friendships`) dùng nguyên: trong đảo, bấm vào nhân vật người khác → mở hồ sơ nhỏ (tên, “Kết bạn”, “Nhắn tin”, “Mời vào đảo riêng”).
- Gate cũ giữ nguyên: chưa kết bạn → chat text được, **không gửi file/ảnh, không bật mic 1-1** (voice đảo theo khoảng cách là kênh riêng, không phá gate DM).
- Danh sách người trên đảo hiển thị ở panel phải (tên + chấm online + khoảng cách ước lượng “cách bạn ~12m”) — dữ liệu từ presence snapshot mở rộng (§9.2).

---

## 8. Tùy Chọn Nhân Vật (Character Customization)

### 8.1. Các Hạng Mục Tùy Chọn

Vào đảo lần đầu → màn hình chọn nhân vật (có thể đổi lại bất cứ lúc nào ở trại/gương):

| Hạng mục | Lựa chọn Phase 1 |
|---|---|
| Kiểu người | 4 mẫu cơ thể low-poly (giọng/tai có thể chọn độc lập) |
| Màu da | 8 tone |
| Tóc | 10 kiểu × 12 màu |
| Trang phục | Theo bậc trang bị đang mặc (áo/mũ cần câu thay đổi theo bậc cần — phần thưởng nhìn thấy được) |
| Phụ kiện | Mũ lưỡi trai, kính râm, nón lá… (mở khóa theo thành tựu sổ tay loài) |

### 8.2. Nguyên Tắc

- Tùy chọn là **miễn phí toàn bộ**, lưu server cùng hồ sơ câu cá (`fishing_profiles.appearance_json`) để bạn bè/copy link hồ sơ nhìn thấy đúng người.
- Không bán ngoại hình bằng tiền thật; phụ kiện kiếm bằng thành tựu (câu đủ loài, bán đủ xu tích lũy…).
- Nhân vật là **mặt tiền xã hội**: bong bóng chat lấy màu theo trang phục đang mặc để nhận diện nhanh từ xa.

---

## 9. Kiến Trúc Kỹ Thuật (Technical Blueprint)

### 9.1. Client — `src/games/fishing-island/`

```text
fishing-island/
├── config.yml            # mô tả + window + music playlist (tự phát hiện, không sửa registry)
├── FishingIsland.tsx     # default export: canvas 3D + điểm vào các hệ thống dưới
├── engine/
│   ├── IslandScene.ts    # Three.js scene: đảo, nước, cây, trại, cầu gỗ (asset CC0 low-poly)
│   ├── PlayerController.ts (di chuyển WASD/mũi tên, va chạm bờ, camera đi sau)
│   ├── FishingSystem.ts  # vòng câu: quăng/chờ/cắn/giằng co/thu hoạch
│   ├── GachaTable.ts     # bảng tỉ lệ §5.3 (dữ liệu thuần, hiển thị % lên UI)
│   ├── IslandNet.ts      # đồng bộ vị trí/trạng thái người chơi qua topic đảo
│   └── CharacterFactory.ts # dựng nhân vật 3D từ appearance đã lưu
├── data/
│   ├── creatures.ts      # loài vật, cổ vật, giá, mùa, vùng
│   ├── equipment.ts      # cần/dây/móc/mồi theo bậc + giá xu
│   └── appearances.ts    # tùy chọn nhân vật
└── components/
    ├── FishingHud.tsx    # xu, túi đồ, nút Câu (tự vẽ — điểm thuộc game, không báo hub)
    ├── ShopPanel.tsx     # quầy bán + nâng cấp đồ (bảng % minh bạch)
    ├── ChatBubbles.tsx   # bong bóng chat trên đầu nhân vật 3D
    ├── CharacterCreator.tsx
    └── FishdexPanel.tsx  # sổ tay loài
```

Quy tắc bắt buộc như mọi game native (AGENTS.md): default export duy nhất ở gốc thư mục, cleanup mọi rAF/WebGL context/listener/audio khi unmount, CSS prefix `fishing-island-`, điểm số tự quản qua `createGameStorage` + server profile (xu/đồ là dữ liệu server — xem §9.3), không báo điểm lên hub.

**Dependency mới duy nhất: `three` (+ `@types/three`).** Đây là ngoại lệ có chủ đích đã chốt; chunk game vẫn lazy-load riêng (~600KB gzip) nên hub không nặng thêm khi không vào game.

### 9.2. Mạng — Tái Dụng Hạ Tầng Sẵn Có

| Việc | Cơ chế dùng lại | Mở rộng mới |
|---|---|---|
| Hiện diện đảo | `presence` topic sẵn có | Thêm snapshot theo đảo: người + vị trí + trạng thái |
| Đồng bộ vị trí | SSE topic mới `island:<id>:presence` (throttle 10Hz/người, server fan-out) | Client lerp vị trí người khác cho mượt |
| Chat gần/toàn đảo | `ChatMessage`/envelope hiện có | Topic `island:<id>:chat`; bong bóng chỉ là cách render |
| Voice | `VoiceRoomSession` (WebRTC mesh) + `voiceSettings` | Topic `voice-island:<id>`; lớp khoảng cách (volume + lowpass + pan) ở §7.2 |
| Đảo riêng | `invites` + link `?island=CODE` như match link hiện tại | Mã đảo 6 ký tự, chủ đảo quản lý thành viên |
| Kết bạn/nhắn tin | `friendships`, DM/group chat cũ | Nguyên vẹn, không thay đổi gate |

Server-side cần thêm vào `canSubscribeTopic` (`server/src/index.mjs`): các topic `island:*` / `voice-island:*` (đối chiếu mẫu `match:*`, `voice-group:*` hiện tại). Đồng bộ vị trí chỉ là **thông báo hiển thị** (client-authoritative movement) — chấp nhận được cho game thư thả; **xu và trang bị tuyệt đối không client-authoritative** (§9.3).

### 9.3. Lưu Trữ Server — Hồ Sơ Câu Cá

Bảng mới trong `server/src/db.mjs` (theo mẫu `friendships`/`matches` hiện có):

```sql
CREATE TABLE IF NOT EXISTS fishing_profiles (
  user_id TEXT PRIMARY KEY,
  coins INTEGER NOT NULL DEFAULT 0,
  rod_tier INTEGER NOT NULL DEFAULT 0,    -- 0..4
  line_tier INTEGER NOT NULL DEFAULT 0,
  hook_tier INTEGER NOT NULL DEFAULT 0,
  bait_stock INTEGER NOT NULL DEFAULT 0,  -- số lần quăng mồi thật còn lại
  appearance_json TEXT NOT NULL DEFAULT '{}',
  dex_json TEXT NOT NULL DEFAULT '{}',    -- loài đã câu được
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

API mới (cạnh các route chat/friends trong `handleChat`):
- `GET /api/fishing/profile` — xu, bậc đồ, mồi còn lại, ngoại hình, sổ tay.
- `POST /api/fishing/sell` — `{ catches: [{creatureId, weightKg}] }` → server tự định giá theo `data/creatures` phía server (mirror dữ liệu), cộng xu, trả số dư.
- `POST /api/fishing/buy` — `{ item: 'rod'|'line'|'hook'|'bait', tier?|pack? }` → kiểm tra giá, trừ xu, tăng bậc/cộng mồi.
- `POST /api/fishing/catch-log` — (tùy chọn, chống gian lận nhẹ) ghi nhận lần câu hợp lệ: server chỉ chấp nhận tần suất hợp lệ theo thời gian chờ tối thiểu của mồi/vùng.

Khách (guest local) chơi offline đầy đủ phần câu/xã hội cục bộ; mua/bán qua API hiển thị mời đăng nhập khi chạm nút mua.

### 9.4. Âm Thanh Riêng Của Game

- Khai báo `music: [track-ids]` trong `config.yml` của game (cơ chế đã có từ đợt thiết kế lại nhạc): vào đảo → nhạc hub tắt, phát playlist riêng theo mức âm lượng **của game này** trong panel ⚙.
- Đề xuất mood: ban ngày — cozy puzzle/in-game; đêm — mystical piano/celestial. (Playlist cố định theo game ở Phase 1; đổi nhạc theo ngày/đêm là Phase 3.)

---

## 10. Lộ Trình Triển Khai (Roadmap)

| Phase | Nội dung | Xong khi |
|---|---|---|
| **0. Duyệt** | Chốt GDD này + chọn gói asset 3D CC0 (Kenney Nature Kit / Quaternius) + thêm `three` | Chủ dự án gật đầu |
| **1. MVP Solo** | Đảo 1 người (offline/local): đi bộ, quăng/cắn/giằng co, 18 loài, bán cá, nâng cấp 4 món đồ, xu lưu local tạm | Câu được cá, bán được cá, mua được dây bậc 2 trong 1 buổi chơi |
| **2. Đảo chung 16 người** | Server đảo + đồng bộ vị trí + chat đầu nhân vật + spatial voice + tranh cá + đảo riêng theo mã mời + khu chợ (shop/quầy bán) & kệ trưng bày | Hai trình duyệt vào cùng đảo thấy nhau, nghe giọng theo khoảng cách, chat bong bóng đúng bán kính, tranh cá đúng luật (§4.3), cổ vật trưng bày hiện cho cả đảo |
| **3. Chiều sâu** | Tùy chọn nhân vật đầy đủ, ngày/đêm + loài theo mùa, mở rộng kệ trưng bày/túi đồ, sự kiện “cá vua cuối tuần” | — |
| **4. Tinh chỉnh** | Cân bằng giá/tỉ lệ theo dữ liệu thật, chống gian lận bán cá, tối ưu hiệu năng 16 người (máy tính tầm trung) | Qua playtest nội bộ |

## 11. Quyết Định Đã Chốt (Resolved Decisions)

1. **Giọng ở gần không cần người kia đồng ý.** Bật mic là người trong bán kính nghe thấy (§7.2).
2. **Có tranh cá.** Cùng điểm quăng thì người giật trước thắng; hòa khung thì so độ căng dây (§4.3).
3. **Cổ vật: bán lấy Xu hoặc trưng bày cá nhân.** Kệ ở khu chợ trại, hiện cho mọi người trên đảo (§5.6).
4. **Desktop only.** Game chơi trên máy tính (chuột/phím) — không thiết kế mobile (§4.2). Yêu cầu hiệu năng vì thế neo theo máy tính tầm trung.
5. **Tranh cá không giới hạn số người.** Bao nhiêu người quăng trúng cùng điểm đều tranh được (§4.3).
6. **Chủ đảo rời = mọi người tự out.** Đảo riêng do người chơi host; chủ rời thì đảo đóng, thành viên bị đưa về đảo chung. Tiến trình cá nhân lưu server nên không mất (§2.2).

### Câu hỏi mở còn lại

Chưa có — cả 4 điểm lớn và 2 điểm nhỏ đều đã chốt. Khi bắt đầu Phase 1 sẽ phát sinh câu hỏi cân bằng (giá/tỉ lệ) cần số liệu thật để quyết.
