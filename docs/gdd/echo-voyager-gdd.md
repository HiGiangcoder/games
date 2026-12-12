# GDD: ECHO VOYAGER — Midnight English Speaking Lounge

> **Game ID (slug):** `echo-voyager` (`src/games/echo-voyager/`)  
> **Thể loại:** Interactive English Speaking · Voice Rhythm & Shadowing · Branching Roleplay · 1v1 Live Voice Practice  
> **Nền tảng mục tiêu:** ORZ Games Web Arcade (`React 19 + TypeScript 5.8 + High-DPI Canvas 2D + Web Speech API + Web Audio DSP + WebRTC Voice`)  
> **Lưu trữ:** `localStorage` (`createGameStorage('echo-voyager')`) + **backend tự host trên VPS VN** (`server/`, nginx `/api` + `/realtime`) — *không dùng Supabase*  
> **Bảng màu chủ đạo:** Midnight Sky `#040817` · Starlight Cyan `#7dd3fc` · Warm Cafe Gold `#fcd34d` · Emerald Accuracy `#34d399` · Violet Wave `#a78bfa` · Rose Miss `#fb7185`  
> **Trình độ mục tiêu:** CEFR **A2 → B1 → B2 → C1** (tự chọn cấp độ, chuyển linh hoạt bất kỳ lúc nào)  
> **Phiên bản tài liệu:** `1.0` — Concept, 4 Core Speaking Modes, Scoring DSP, Persistent Progression, UX-UI & Technical Blueprint

---

## 1. Tầm Nhìn & Vấn Đề Cần Giải Quyết (Vision & Pillars)

### 1.1. Tại Sao Phần Lớn App Luyện Speaking Khiến Người Học Bỏ Cuộc?
1. **Nhàm chán như bài tập về nhà:** Đọc đi đọc lại câu rời rạc không có ngữ cảnh, không có cảm giác "chơi game".
2. **Ngại nói & thói quen dịch trong đầu:** Người học Việt Nam thường bị khựng vì phải dịch Việt → Anh trước khi mở miệng, ít được luyện **nhịp điệu (rhythm)**, **trọng âm (stress)** và **phản xạ dưới áp lực thời gian nhẹ**.
3. **Thiếu tương tác với người thật:** Nói chuyện với máy mãi dễ mất động lực; trong khi ORZ Games **đã có sẵn WebRTC Voice, Live Chat, Online Presence và Invite Link 1v1**!

### 1.2. Elevator Pitch
**ECHO VOYAGER** biến việc luyện nói tiếng Anh mỗi ngày thành một trải nghiệm **game nhịp điệu & nhập vai đối thoại cực cuốn** đặt trong **Đài Phát Thanh Quán Cà Phê Đêm Giữa Bầu Trời Sao (Midnight Sky Lounge)** — đồng bộ hoàn toàn với thẩm mỹ chiêm tinh & bầu trời đêm của **ORZ Games**.

Không dùng từ vựng viễn tưởng sáo rỗng: **100% câu thoại đều là tiếng Anh giao tiếp đời thực** (*gọi cà phê, du lịch, phỏng vấn công việc, kết bạn, tranh luận phim/công nghệ, xử lý tình huống bất ngờ*). Giọng nói của bạn chính là năng lượng phát sóng: mỗi câu nói rõ ràng, trôi chảy sẽ tạo ra **sóng âm ánh sao** trên màn hình Canvas 2D, ghép chuỗi combo, thuyết phục các vị khách ghé quán, mở khóa tần số các thành phố lớn trên thế giới, và còn cho phép **đấu luyện nói 1v1 hoặc đóng vai cùng bạn bè online ngay trên ORZ Games**!

### 1.3. Bốn Trụ Cột Thiết Kế (4 Design Pillars)
1. **Giọng Nói Là Tay Cầm (Voice-First Tactile Feedback):**
   - Tận dụng nền tảng DSP micro sẵn có của ORZ Games (`src/lib/voice.ts`): hiển thị **sóng âm trực tiếp (live waveform)**, **đường cao độ giọng nói**, và **tô màu từng từ theo thời gian thực** (*Xanh ngọc* khi chuẩn, *Vàng* khi gần đúng, *Đỏ san hô* khi sót/lệch).
2. **Học Qua Chơi — 4 Chế Độ Rèn Đủ 4 Kỹ Năng Nói:**
   - *Phát âm & Nhịp điệu* (**Echo Shadow**), *Giao tiếp tình huống* (**Midnight Dialogue**), *Phản xạ nhanh bỏ dịch thầm* (**Speed Signal**), và *Luyện nói với người thật* (**1v1 Voice Duel & Co-op Roleplay**).
3. **Nghe Lại Giọng Mình Tức Thì & Kho Từ Hay Vấp (Real Learning Loop):**
   - Mỗi lượt nói đều cho bấm **`▶ Hear Yourself`** so sánh ngay giọng bản thân với giọng mẫu (lưu tạm trong RAM, **tuyệt đối không upload lên server**), đồng thời tự gom những từ bạn hay phát âm trượt vào **Echo Vault** để ôn nhanh trong 60 giây.
4. **Quay Lại Mỗi Ngày Để Xây Đài Phát Thanh Bầu Trời (Cozy Long-Term Meta):**
   - Thu thập **Âm Hưởng (`♪ Resonance`)** và **Tinh Thể Sóng (`◈ Signal`)** để mở khóa **8 Tần Số Thành Phố** (*London, New York, Sydney, San Francisco, Toronto, Singapore, Dublin, Tokyo-Expat*), nâng cấp không gian quán cà phê đêm, và theo dõi **Biểu Đồ Giọng Nói 4 Trục** (*Accuracy · Fluency · Pace · Confidence*) tiến bộ từng tuần.

---

## 2. Vòng Lặp Trò Chơi (Core & Meta Game Loops)

```mermaid
flowchart LR
    A["1. Khởi Động 3 Phút Mỗi Ngày\n(Warmup Luyện Lưỡi + Idiom Ngày)"] --> B["2. Chọn Chế Độ Nói\n(Shadow · Dialogue · Speed · 1v1)"]
    B --> C["3. Nghe Mẫu & Nói Vào Mic\n(Live Waveform · Tô Màu Từng Từ · Combo)"]
    C --> D["4. Phản Hồi Tức Thì\n(Điểm 4 Trục · Nghe Lại Giọng Mình · Lưu Từ Vấp)"]
    D --> E["5. Nâng Cấp Đài Phát Thanh\n(Mở Tần Số Thành Phố · Trang Trí Lounge · Radar Giọng Nói)"]
    E --> F["Mở Khóa Kịch Bản Mới (A2→C1),\nGiọng Đọc Anh-Mỹ-Úc & Danh Hiệu"]
    F --> B
    E -.-> G["Cộng Đồng ORZ Games:\n1v1 Echo Duel · Co-op Roleplay qua WebRTC Voice"]
```

### Ba Nhịp Luyện Nói Tự Nhiên
| Nhịp chơi | Thời lượng | Hoạt động chính | Kỹ năng được rèn |
| --- | :---: | --- | --- |
| **Vòng ngắn (1 lượt nói)** | 8–20 giây | Nghe câu mẫu → Nói vào mic theo nhịp sóng → Xem từng từ bật sáng xanh + nghe lại giọng mình nếu cần | Chuẩn phát âm, trọng âm câu, nối âm cơ bản |
| **Vòng trung (1 phiên chơi)** | 3–5 phút | Chơi trọn 1 tập **Dialogue** (5–6 lượt đối thoại phân nhánh) hoặc 1 chuỗi **Shadowing** (6 câu) hoặc 60s **Speed Signal** | Trôi chảy (fluency), phản xạ tự nhiên, dùng từ đúng ngữ cảnh |
| **Vòng dài (Daily / Weekly)** | 5–10 phút/ngày | Hoàn thành **Daily 3-Min Warmup**, dọn sạch **Echo Vault**, mở 8 thành phố, nâng cấp Sky Lounge, rủ bạn chơi **1v1 / Co-op** | Tạo thói quen mở miệng nói tiếng Anh mỗi ngày không áp lực |

---

## 3. Chi Tiết 4 Chế Độ Chơi Cốt Lõi (Core Modes)

### 3.1. Mode 1: `Echo Shadow` — Nhịp Điệu & Shadowing (2–4 phút)
> *Cảm giác chơi giống game nhịp điệu kết hợp phương pháp Shadowing kinh điển.*

1. **Hiển thị câu & đường sóng trọng âm:** Trên sân khấu Canvas 2D hiện một câu tiếng Anh tự nhiên (độ dài tăng dần theo cấp `A2 → C1`), trong đó **các âm tiết nhấn trọng âm (stressed syllables)** sáng vàng lớn hơn và có **đường sóng ngữ điệu (intonation curve)** lượn phía trên.
2. **Nhịp `Listen → Echo`:**
   - **Pha Nghe:** Giọng mẫu phát câu chuẩn (tùy chọn `0.8× Chậm`, `1.0× Tự nhiên`, `1.15× Nhanh`; chọn giọng `US / UK / AU`).
   - **Pha Nói:** Người chơi bấm giữ **`Space`** / bấm nút **🎙** (hoặc bật chế độ rảnh tay *Auto-Listen*) và lặp lại câu.
   - **Phản hồi thời gian thực:**
     - Sóng giọng nói thật của bạn vẽ đè lên đường sóng chuẩn bằng màu cyan `#7dd3fc`.
     - Từng từ bạn phát âm đúng bật sáng **Xanh ngọc (`#34d399`)** kèm hạt sao nhỏ; từ hơi lệch sáng **Vàng cam (`#fbbf24`)**; từ bỏ sót/sai hiện **San hô (`#fb7185`)** kèm phiên âm **IPA** khi bấm vào!
3. **Hệ thống Combo & Resonance:**
   - Nói trôi chảy đạt `≥ 80%` liên tiếp sẽ tăng chuỗi **`Streak ×1 → ×2 → ×3 → ×5`**, nền bầu trời sáng rực thêm tia sóng âm và phát tiếng đàn chuông tăng bậc.
   - Hoàn thành 6 câu (1 phiên) nhận bảng tổng kết 4 chỉ số + nút **`🔁 Luyện lại các từ vấp`** + **`▶ Nghe lại giọng mình`**.

---

### 3.2. Mode 2: `Midnight Dialogue` — Hội Thoại Nhập Vai Phân Nhánh (3–5 phút)
> *Nói chuyện với các vị khách ghé quán cà phê bầu trời trong những tình huống đời thực 100%.*

1. **6 Bộ Kịch Bản Đời Thực (Mỗi bộ 4 tập, tổng 24 tập mở dần theo thành phố):**
   | Bộ kịch bản | Cấp CEFR | Chủ đề thực tế | Thành phố gắn liền |
   | --- | :---: | --- | --- |
   | **Cafe & Daily Life** | `A2` | Gọi đồ uống, hỏi đường, trò chuyện nhẹ với người mới quen | London · Dublin |
   | **Airport & Travel** | `A2–B1` | Check-in hành lý, trễ chuyến bay, đặt phòng khách sạn, hỏi gợi ý ăn uống | Sydney · Singapore |
   | **Small Talk & Friends** | `B1` | Rủ đi chơi cuối tuần, nói về sở thích, khen ngợi, từ chối khéo | New York · Toronto |
   | **Work & Tech Interview** | `B1–B2` | Giới thiệu bản thân, giải thích dự án, thương lượng deadline, phỏng vấn xin việc | San Francisco |
   | **Movies, Games & Debates** | `B2` | Nêu quan điểm đồng tình/phản đối lịch sự, review phim/game, kể lại sự cố | Tokyo-Expat |
   | **Crisis & Negotiation** | `B2–C1` | Xử lý đơn hàng sai, thuyết phục khách khó tính, trình bày giải pháp nhanh | Tất cả (Mastery) |

2. **Cơ chế chọn nhánh bằng GIỌNG NÓI (Spoken Branching RPG):**
   - Nhân vật khách nói 1 lượt (hỗ trợ 3 mức phụ đề: **`Full Subtitle`** / **`Keywords Only`** / **`Audio Only — Hard`** để luyện luôn kỹ năng nghe!).
   - Hiện **2 hoặc 3 hướng trả lời** với sắc thái khác nhau (*Thân thiện / Hài hước / Thẳng thắn*). **Người chơi không chọn bằng cách bấm — mà bằng cách ĐỌC hoặc TỰ NÓI theo nhánh mình muốn!**
   - **Hai chế độ độ khó hội thoại:**
     - **`Guided` (A2–B1):** Hiện nguyên câu trả lời gợi ý kèm đánh dấu trọng âm → đọc tự nhiên để khóa nhánh đó.
     - **`Freestyle Mission` (B2–C1):** Không hiện nguyên văn, chỉ đưa **Nhiệm vụ + 2–3 Từ khóa mục tiêu** *(VD: "Từ chối khéo lời mời tối nay, dùng từ `actually` hoặc `rain check`, và hẹn sang cuối tuần")* → người chơi **tự diễn đạt theo ý mình**! Hệ thống chấm dựa trên độ phủ từ khóa/ý định, độ dài câu hợp lý (`≥ 8 từ`), nhịp WPM tự nhiên và ít khoảng ngập ngừng dài!
3. **Kết quả phân nhánh:** Mỗi lựa chọn thay đổi phản ứng của khách, tăng **Độ Thân Thiết (Trust Stars ★★★)** và mở khóa câu chuyện nền của nhân vật trong **Traveler Logbook**.

---

### 3.3. Mode 3: `Speed Signal` — Phản Xạ Nói 60 Giây (1–2 phút)
> *Chế độ arcade tốc độ cao giúp đập tan thói quen "nghĩ tiếng Việt rồi mới dịch".*

- Màn hình radar phát liên tiếp các tín hiệu ngắn với vòng đếm ngược **8 giây / tín hiệu** (tổng quỹ thời gian 60 giây, trả lời tốt cộng thêm `+3s` đến `+5s`!):
  1. **Quick Answer:** *"Name two things you always carry in your bag!"* (nói ≥ 4 từ tự do đúng chủ đề)
  2. **Opposite Flash:** Hiện *"It's boiling hot today!"* → Nói nhanh câu trái nghĩa (*"It's freezing cold today!"*)
  3. **Finish the Sentence:** *"If I had a free weekend, I would..."* → Nói nối tiếp tự do trong 5 giây!
  4. **Tongue-Twister Surge (Bonus ×2):** *"She sells seashells by the seashore"* / *"Red lorry, yellow lorry"*!
- Đo riêng chỉ số **Reaction Time (ms từ lúc tín hiệu hiện đến khi bạn bật âm đầu tiên)** — giúp người chơi thấy rõ phản xạ tiếng Anh của mình nhanh lên từng ngày!

---

### 3.4. Mode 4: `1v1 Voice Duel` & `Co-op Roleplay` (Luyện Nói Với Người Thật Qua WebRTC)
> *Tận dụng trực tiếp `src/lib/multiplayer.ts` và `VoiceRoomSession` (`src/lib/voice.ts`) đã hoạt động ổn định trên ORZ Games!*

1. **Sub-mode A — `Echo Duel` (1v1 Online & Local Pass-the-Mic):**
   - Tạo phòng hoặc gửi Invite Link (`?match=ID&mode=online`) qua Inbox/Chat giống Snake, Battleship, Othello.
   - 5 vòng đấu xen kẽ lượt (`Shadowing` → `Tongue Twister` → `Speed Prompt` → `Intonation Match` → `Final Boss Phrase`).
   - Khi P1 nói, **P2 nghe trực tiếp giọng P1 qua WebRTC** và xem thanh sóng + điểm nhảy theo thời gian thực (có thể thả emoji cổ vũ `👏 🔥 ✨`), sau đó đổi lượt! Ai có tổng **Resonance** cao hơn thắng ván.
2. **Sub-mode B — `Co-op Roleplay Studio` (2 người luyện nói thật không áp lực điểm số):**
   - Hai bạn bè vào cùng phòng voice WebRTC, chọn 1 thẻ tình huống đời thực (*Interviewer & Candidate*, *Barista & Customer*, *Travel Agent & Tourist*, *Two Friends Catching Up*).
   - Mỗi người nhận **Thẻ Vai Trò riêng** trên màn hình (gồm 3 mục tiêu hội thoại + 5 cụm từ/idiom gợi ý — bấm vào cụm từ để đánh dấu đã dùng được trong lúc nói!).
   - Có đồng hồ nhẹ `3 phút` + nút **`🔄 Đổi vai (Swap Roles)`** để cả hai đều được luyện cả 2 phía!

---

## 4. Bộ Máy Chấm Điểm & Xử Lý Giọng Nói (Speech & Audio Engine)

> **Nguyên tắc kỹ thuật cốt lõi:** Hoạt động mượt ngay trên trình duyệt **không cần API key trả phí**, phản hồi tức thì dưới `200ms`, công bằng với giọng người châu Á/Việt Nam (không bắt bẻ quá khắt khe giọng địa phương nhưng bắt chuẩn âm cuối, từ bị nuốt, tốc độ ngập ngừng).

### 4.1. Kiến Trúc Kết Hợp 2 Lớp (Dual-Layer Client Speech Engine)
| Lớp xử lý | Công nghệ trình duyệt | Dữ liệu đo được | Vai trò trong game |
| --- | --- | --- | --- |
| **Lớp 1: Nhận diện từ (ASR)** | `SpeechRecognition` / `webkitSpeechRecognition` (`lang: 'en-US' | 'en-GB'`, `interimResults: true`) | Chuỗi từ theo thời gian thực + độ tin cậy (`confidence`) | Tô màu từng từ đúng/gần đúng/thiếu, kiểm tra từ khóa Freestyle, phát hiện nhánh Dialogue |
| **Lớp 2: Phân tích âm học (Web Audio DSP)** | `AudioContext` + `AnalyserNode` (tái sử dụng cấu trúc lọc nhiễu từ `src/lib/voice.ts`) + `MediaRecorder` | Sóng âm trực tiếp, cường độ nhấn trọng âm (RMS energy envelope), tốc độ nói (WPM), thời lượng ngập ngừng (pause gaps), clip nghe lại trong RAM | Chấm **Fluency**, **Pace**, **Confidence/Stress**, vẽ sóng âm 60fps, và phát lại giọng bản thân (`▶ Hear Yourself`) |

### 4.2. Công Thức Chấm Điểm 4 Trục Minh Bạch (`0–100`)
1. **Accuracy (Độ chính xác từ — trọng số 40%):**
   - Chuẩn hóa văn bản (bỏ dấu câu, quy đổi viết tắt `don't ↔ do not`, số `2 ↔ two`).
   - So khớp chuỗi tối ưu (Weighted Word Alignment + **Fuzzy Phonetic Match** bằng biến thể Soundex/Levenshtein để phân biệt: *Khớp chuẩn = 1.0*, *Gần đúng/lệch nhẹ âm cuối = 0.65*, *Sai/sót = 0*).
   - Các từ bị điểm `≤ 0.65` sẽ được **đánh dấu IPA** và tự động thêm vào **Echo Vault** nếu trượt ≥ 2 lần.
2. **Fluency (Độ trôi chảy — trọng số 25%):**
   - Đo tỉ lệ khoảng lặng dài bất thường giữa câu (`pause > 900ms`) và phát hiện từ đệm lặp (`um, uh, er`). Ít ngắt quãng vô lý → điểm Fluency cao.
3. **Pace (Nhịp nói tự nhiên — trọng số 20%):**
   - So sánh WPM thực tế với dải tự nhiên của tiếng Anh giao tiếp (**110–165 WPM**, nới rộng theo cấp `A2: 90–145`, `B2+: 120–170`). Nói quá chậm rề rà hoặc quá gấp nuốt chữ đều có chỉ báo trực quan (*Too Slow / Sweet Spot / Too Fast*).
4. **Confidence & Stress (Độ rõ & Nhấn trọng âm — trọng số 15%):**
   - Đo độ ổn định âm lượng giọng nói (không lí nhí quá nhỏ so với nền) và sự tương phản năng lượng giữa âm tiết nhấn và không nhấn.

### 4.3. Xử Lý Tương Thích Trình Duyệt & Fallback (Cực Kỳ Quan Trọng!)
- **Chrome / Edge / Safari (Desktop & Mobile):** Hỗ trợ đầy đủ cả Lớp 1 (`SpeechRecognition`) + Lớp 2 (Web Audio DSP + Self-Replay).
- **Firefox / Trình duyệt chưa bật Web Speech API:** Tự động chuyển sang chế độ **`Studio Shadow Mode`** (không báo lỗi chết game!):
  - Vẫn thu âm thật bằng `MediaRecorder` + chấm **Pace / Fluency / Energy / Rhythm** bằng Web Audio DSP.
  - Sau khi nói, tự phát nút **`▶ Compare with Native`** và cho người chơi tự chấm nhanh 3 mức (*Nailed it / Almost / Retry*) + chọn nhánh Dialogue bằng 1 chạm sau khi nói xong.
- **Tích hợp âm thanh với ORZ Games:**
  - Tự động gọi `setMusicAutoMuted('echo-voyager', true)` từ `src/lib/audioAssets.ts` mỗi khi đang bật mic thu âm hoặc phát giọng đọc mẫu để nhạc nền web không lọt vào mic.
- **Quyền riêng tư (Privacy-First):**
  - Mọi bản ghi `MediaRecorder` dùng cho `▶ Hear Yourself` chỉ giữ trong bộ nhớ RAM (`URL.createObjectURL`) và gọi `URL.revokeObjectURL` ngay khi qua câu mới hoặc thoát game — **không bao giờ lưu xuống đĩa hay gửi ra ngoài**.

---

## 5. Tiến Trình Xây Dựng Dài Hạn (Persistent Meta-Building & Retention)

Để người chơi thích quay lại mở miệng nói tiếng Anh mỗi ngày như xây một không gian thân thuộc:

### 5.1. Đài Phát Thanh & Bản Đồ Tần Số Thế Giới (`Sky Lounge & World Tuner`)
- **8 Tần Số Thành Phố (Mở khóa tuần tự bằng `♪ Resonance` & `◈ Signal Crystals`):**
  1. **London (`88.5 FM`)** — *Mở sẵn* · Giọng Anh-Anh ấm · Bộ *Cafe & Daily Life*
  2. **New York (`92.3 FM`)** — Giọng Anh-Mỹ tự nhiên · Bộ *Small Talk & Friends*
  3. **Sydney (`95.1 FM`)** — Giọng Anh-Úc thân thiện · Bộ *Airport & Travel*
  4. **San Francisco (`98.7 FM`)** — Giọng Mỹ hiện đại · Bộ *Work & Tech Interview*
  5. **Tokyo-Expat (`101.4 FM`)** — Tiếng Anh quốc tế đa sắc thái · Bộ *Movies, Games & Debates*
  6. **Toronto (`103.9 FM`)** — Giao tiếp lịch thiệp Bắc Mỹ · *Storytelling & Opinions*
  7. **Singapore (`106.2 FM`)** — Nhịp nhanh thực dụng · *Business & Quick Decisions*
  8. **Dublin (`108.0 FM`)** — Thành ngữ & hài hước · *Mastery & Idiom Showcase*
- **Trang Trí Quán Cà Phê Đêm (`Sky Lounge Upgrades` — hiển thị trực tiếp trên Canvas 2D sảnh chính):**
  - Đèn bàn cổ điển → Máy pha Espresso bốc khói → Đĩa than Lo-fi → Kính thiên văn ngắm mưa sao băng → Cửa sổ mưa đêm → Ăng-ten Sao Băng (tăng `+15%` Resonance).
- **Biểu Đồ Giọng Nói Cá Nhân (`Voice Constellation`):**
  - Biểu đồ 4 cánh sao phát sáng (*Accuracy · Fluency · Pace · Confidence*) lưu lịch sử 14 ngày gần nhất để người chơi **thấy rõ sự tiến bộ của chính mình bằng mắt thường**.

### 5.2. Nghi Thức Hằng Ngày Không Áp Lực (Daily 3-Min Ritual)
1. **Daily Warmup (3 phút):** 1 câu luyện lưỡi (Tongue Twister) + 1 Thành ngữ của ngày (*Idiom of the Day* kèm ví dụ dùng thật) + 1 tình huống mini 2 lượt.
2. **Streak & 1-Day Shield:** Giữ chuỗi ngày luyện nói; mỗi 5 ngày tích được 1 **Khiên Bảo Vệ Chuỗi** (tự động đỡ nếu 1 ngày bận không vào kịp — tạo động lực tích cực, không gây nản).
3. **Echo Vault (Kho Từ Hay Nói Vấp):** Tự lưu tối đa 25 từ bạn hay phát âm lệch gần đây (kèm phiên âm IPA, nút nghe chậm `0.75×`, và nút **`⚡ 60s Clear Vault`** — nói đúng 3 lần là "giải phóng" từ đó thành bụi sao!).

---

## 6. Thiết Kế UX-UI Tối Giản (Tuân Thủ Chuẩn ORZ Games)

Thiết kế vừa vặn bên trong `.game-shell-stage`, bung toàn bộ đẹp mắt ở chế độ **Fullscreen**, dùng chung bảng màu trời đêm của `src/styles/global.css` và prefix CSS `.ev-`:

```text
DESKTOP (inside .game-shell-stage)
+----------------------+----------------------------------------------------+
| SLIM SIDEBAR (236px) |              PRIMARY SPEAKING STAGE (flex: 1)      |
|                      |                                                    |
| [ Echo ] [ Dialogue ]|   ● London 88.5 FM · Level B1 · Streak 🔥 5        |
| [ Speed ] [ 1v1 ]    | -------------------------------------------------- |
| -------------------- |                                                    |
| Level: A2 B1 B2 C1   |     [ NPC / Scenario Header + Audio Controls ]     |
| Voice: US · UK · AU  |       "Would you like to grab a coffee later?"     |
| Sub: Full|Key|Blind  |                                                    |
| -------------------- |     ~~~~~~~ LIVE VOICE WAVEFORM CANVAS ~~~~~~~     |
| Voice Radar (4-axis) |      (Đường sóng mẫu vàng + sóng giọng bạn xanh)   |
|  Acc 88% · Flu 84%   |                                                    |
|  Pace OK · Conf 90%  |   [ I'd LOVE to, AC-tually! How about FIVE? ]      |
| -------------------- |      ✓    ✓    ✓      ✓       ✓    ✓     ?         |
| ◈ Echo Vault (4 từ)  |                                                    |
| 🏙 Sky Lounge (3/8)  |   [ 🔊 Listen 1.0x ]  [ 🎙 HOLD / TAP TO SPEAK ]   |
|                      |   [ 🐢 0.8x ]         [ ▶ Hear Yourself ]          |
+----------------------+----------------------------------------------------+

MOBILE (<= 860px)
+------------------------------------------+
| [ Echo ] [ Dialogue ] [ Speed ] [ 1v1 ]  |
| London FM · B1 · Sub: Full · 🔥 5        |
+------------------------------------------+
|     NPC Prompt / Target Sentence         |
|     ~~~~ Live Waveform Canvas ~~~~       |
|   Word-by-word Live Accuracy Chips       |
+------------------------------------------+
| [ 🔊 1x ] [ 🎙 TAP TO SPEAK ] [ ▶ Play ] |
+------------------------------------------+
```

### Quy Tắc UX Chống Ngại & Tránh Frustration
- **Không bao giờ "khóa chết" người chơi vì mic nhận sai 1 từ:** Sau 2 lần thử, luôn có nút **`▸ Skip / Accept`** nhẹ nhàng để giữ nhịp mạch cảm xúc — mục tiêu là **nói nhiều và tự tin**, không phải bị phạt ức chế.
- **Phím tắt Desktop siêu mượt:** `Space` giữ hoặc bấm để nói (`e.preventDefault()` tránh cuộn trang), `L` nghe lại câu mẫu, `R` nghe lại giọng bản thân, `Enter` qua câu kế tiếp.
- **Ngưỡng chấm có chế độ *Encouraging (Khích lệ)* vs *Strict (Khắt khe IELTS)*:** Mặc định *Encouraging* cho người mới đỡ nản, người luyện thi có thể bật *Strict*!

---

## 7. Kiến Trúc Kỹ Thuật & Tích Hợp Vào ORZ Games (Technical Blueprint)

Tuân thủ 100% quy ước trong `AGENTS.md`:
- Module độc lập lazy-loaded tại `src/games/echo-voyager/`, chỉ import `meta.ts` trong `src/games/registry.ts`.
- Không cài thêm thư viện npm nặng — tận dụng thuần Web Speech API, Web Audio API, `MediaRecorder`, Canvas 2D, và hạ tầng multiplayer + WebRTC có sẵn của ORZ Games.
- Dọn dẹp triệt để `SpeechRecognition.abort()`, `MediaStreamTrack.stop()`, `AudioContext.close()`, `URL.revokeObjectURL()`, `requestAnimationFrame`, và `setMusicAutoMuted('echo-voyager', false)` trong cleanup `useEffect`.

### 7.1. Cấu Trúc Thư Mục Đề Xuất
```text
src/games/echo-voyager/
├── meta.ts                         # GameMeta (category: 'casual', accentColor: '#7dd3fc', supportsTouch: true)
├── EchoVoyager.tsx                 # Root switcher: Lounge ↔ Echo Shadow ↔ Dialogue ↔ Speed Signal ↔ 1v1
├── EchoVoyager.css                 # Scoped `.ev-*` plain CSS (responsive desktop + <= 640px mobile)
├── data/
│   ├── phrases.ts                  # Kho câu Shadowing & Tongue Twisters theo cấp A2/B1/B2/C1 + IPA + stress map
│   ├── dialogues.ts                # 6 bộ kịch bản đời thực × 5 tập (nhánh Guided & Freestyle keywords)
│   ├── dialogues-extra.ts          # Tập bổ sung cho từng bộ kịch bản (gộp vào dialogues.ts)
│   ├── sampleAudio.ts              # Chỉ mục audio mẫu đã thu sẵn theo giọng US/UK/AU (khoá = câu đã chuẩn hoá)
│   ├── speedPrompts.ts             # Bộ thẻ phản xạ nhanh 60s (Quick Answer, Opposite, Finish Sentence)
│   └── cities.ts                   # 8 tần số thành phố, giọng đọc ưu tiên, vật phẩm trang trí Sky Lounge
├── engine/
│   ├── types.ts                    # Strict TS types cho SpeechResult, WordMatch, VaultEntry, LoungeState
│   ├── speechCapture.ts            # Wrapper Web Speech API + Web Audio prosody analyser + MediaRecorder RAM clip
│   ├── scoring.ts                  # Word alignment + Soundex/Levenshtein fuzzy match + Fluency/Pace/Stress 4-axis
│   ├── tts.ts                      # Phát audio mẫu neural, fallback speechSynthesis chọn giọng en-US/en-GB/en-AU, chia câu dài + chỉnh tốc độ 0.55x–1.4x
│   ├── lounge.ts                   # Kinh tế Resonance/Signal, mở khóa thành phố, Daily Warmup seed, Echo Vault
│   └── duelEngine.ts               # Đồng bộ 1v1 Echo Duel & Co-op Roleplay qua src/lib/multiplayer.ts + voice.ts
├── renderer/
│   ├── WaveformCanvas.tsx          # Canvas 2D vẽ sóng giọng trực tiếp, đường ngữ điệu chuẩn & hạt combo ánh sao
│   ├── SkyLoungeCanvas.tsx         # Canvas 2D không gian quán cà phê bầu trời nâng cấp được + radio dial
│   └── soundEngine.ts              # Web Audio SFX nhẹ (word chime ngũ cung, streak chord, radio static tune)
├── components/
│   ├── EchoShadowView.tsx          # Chế độ Shadowing & chấm từng từ + IPA tooltip + Hear Yourself
│   ├── DialogueView.tsx            # Chế độ hội thoại phân nhánh (Guided + Freestyle Mission)
│   ├── SpeedSignalView.tsx         # Chế độ phản xạ nhanh 60s
│   ├── DuelVoiceView.tsx           # Chế độ 1v1 Echo Duel & Co-op Roleplay Studio (dùng VoiceRoomSession)
│   └── EchoVaultDrawer.tsx         # Kho từ hay nói vấp + bài tập 60s Clear Vault
└── storage.ts                      # Lưu tiến độ bằng createGameStorage('echo-voyager')
```

### 7.2. Tích Hợp `GameShell` & Lưu Trữ
- **`onScoreChange`:** Điểm Resonance của phiên đang chơi (hoặc tổng điểm phiên gần nhất).
- **`onHighScoreChange`:** Lưu kỷ lục điểm cao nhất qua `createGameStorage('echo-voyager')`.
- **`onExtraStatsChange`:** Hiển thị gọn `Level (B1)` · `Streak (🔥 5)` · `Accuracy (88%)` (chỉ cập nhật theo giá trị primitive để tối ưu render).
- **Backend tự host (`server/` — tùy chọn mở rộng Phase 4):**
  - 1v1 `Echo Duel` & `Co-op Roleplay` dùng luôn `/api/matches` + `/realtime/stream` + `/realtime/publish` sẵn có (không cần sửa server!).
  - Nếu về sau muốn nâng cấp nhận diện giọng nói siêu chuẩn cả trên Firefox hoặc chấm hội thoại mở bằng AI, có thể gắn thêm 1 endpoint tùy chọn `POST /api/speaking/transcribe` (chạy Whisper local trên VPS).

---

## 8. Lộ Trình Triển Khai 4 Giai Đoạn (Phased Roadmap)

| Giai đoạn | Phạm vi bàn giao | Tiêu chí hoàn thành (Done Definition) |
| --- | --- | --- |
| **Phase 1 — Core Voice Engine & Echo Shadow** | `speechCapture.ts` (Web Speech + Web Audio + MediaRecorder + fallback Firefox) + `scoring.ts` (chấm 4 trục + tô màu từng từ + IPA) + `tts.ts` + `WaveformCanvas` + chế độ **Echo Shadow** (`A2–C1`) + `▶ Hear Yourself` + auto-mute nhạc nền | Bấm mic nói tiếng Anh thấy sóng âm thật, từng từ sáng xanh tức thì, chấm điểm công bằng và nghe lại giọng mình mượt trên Desktop & Mobile |
| **Phase 2 — Midnight Dialogue & Speed Signal** | 6 bộ kịch bản đời thực (**Guided** + **Freestyle Mission**), tùy chọn phụ đề (`Full / Key / Blind`), chế độ **Speed Signal 60s** đo Reaction Time, và **Echo Vault** (lưu từ hay vấp + bài tập 60s) | Luyện được cả 3 kỹ năng phát âm – hội thoại – phản xạ nhanh trong 1 game thống nhất |
| **Phase 3 — Sky Lounge Builder & Daily Warmup** | `SkyLoungeCanvas` tương tác + 8 tần số thành phố + vật phẩm nâng cấp quán + biểu đồ **Voice Constellation 4 trục** (lịch sử 14 ngày) + **Daily 3-Min Warmup** & Streak Shield | Vòng lặp quay lại mỗi ngày hoàn chỉnh, lưu tiến độ bền vững qua `createGameStorage('echo-voyager')` |
| **Phase 4 — 1v1 Echo Duel & Co-op Roleplay** | Kết nối `src/lib/multiplayer.ts` + `VoiceRoomSession` (`src/lib/voice.ts`) cho **1v1 Echo Duel** (nghe trực tiếp đối thủ nói) và **Co-op Roleplay Studio** (thẻ vai trò + mục tiêu + nút Swap Roles) | Chơi & luyện nói tiếng Anh trực tiếp cùng bạn bè online ngay trên ORZ Games |

---

## 9. Câu Hỏi Chốt Trước Khi Triển Khai (Open Decisions)

Trước khi bắt đầu code **Phase 1**, bạn có thể chốt nhanh 3 điểm theo gu mong muốn:
1. **Giọng đọc mẫu (Audio):** Khởi đầu dùng **Web Speech Synthesis** (miễn phí, nhẹ 0 MB, đủ giọng US/UK/AU, chạy tức thì) hay bạn muốn chuẩn bị sẵn bộ file audio `.ogg` đọc mẫu tự nhiên cho các bài luyện chính? *(Khuyến nghị: Web Speech Synthesis trước ở Phase 1–2, thiết kế sẵn interface `tts.ts` để dễ thay file `.ogg` chất lượng cao sau).*
2. **Trọng tâm nội dung tiếng Anh:** Bạn muốn ưu tiên mảng nào nhiều kịch bản nhất ở bản đầu — **Giao tiếp đời sống & Du lịch**, **Tiếng Anh công việc / IT & Phỏng vấn**, hay **Cân bằng đều 6 chủ đề**?
3. **Ngôn ngữ hướng dẫn UI trong game:** Để **Tiếng Anh toàn bộ** (giữ môi trường đắm chìm + đồng bộ web), hay có **nút bật dịch nghĩa tiếng Việt** cho câu thoại/từ vựng khó khi người chơi ở mức A2–B1 cần tra nhanh? *(Khuyến nghị: UI tiếng Anh + nút `🇻🇳 Hint` ẩn/hiện nghĩa tiếng Việt ngay trên câu đang luyện!).*
