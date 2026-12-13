# Hướng dẫn Đóng góp cho ORZ Games

> 🌐 [English](./CONTRIBUTING.md) | **Tiếng Việt** · Quay lại [README](./README.vi.md)

Cảm ơn bạn đã đóng góp cho **ORZ Games** (`https://games.orzntg.id.vn`) — nền tảng web game mô-đun xây dựng bằng **Vite 6 + React 19 + TypeScript 5.8** cùng backend tự chủ **Node.js 22**.

Dù bạn làm game bằng **Unity**, **Godot 4**, **HTML5** hay **React + TypeScript**, việc đưa cả game **Offline** lẫn **Online 1v1** lên web đều được thiết kế đơn giản nhất có thể.

---

## Mục lục

1. [Cách nhanh nhất: Thêm game Unity / Godot / HTML5 WebGL (Chỉ 2 file!)](#cách-nhanh-nhất-thêm-game-unity--godot--html5-webgl-chỉ-2-file)
   - [SDK Offline & Online 1v1 (Tùy chọn)](#sdk-offline--online-1v1-tùy-chọn)
   - [Lưu ý khi Export Unity & Godot 4](#lưu-ý-khi-export-unity--godot-4)
   - [Công cụ CLI 1 lệnh (Tùy chọn)](#công-cụ-cli-1-lệnh-tùy-chọn)
2. [Cách B: Thêm game Native (React + TypeScript)](#cách-b-thêm-game-native-react--typescript)
3. [Chạy phát triển trên máy cá nhân](#chạy-phát-triển-trên-máy-cá-nhân)
4. [Tiêu chuẩn chất lượng & Quy chuẩn code](#tiêu-chuẩn-chất-lượng--quy-chuẩn-code)
5. [Gửi Pull Request](#gửi-pull-request)

---

## Cách nhanh nhất: Thêm game Unity / Godot / HTML5 WebGL (Chỉ 2 file!)

**Không cần viết React. Không cần sửa `registry.ts`, `external.ts`, thậm chí không cần sửa `index.html`. Không bao giờ bị xung đột merge PR.**

1. Export bản WebGL (Godot: **Export → Web**, Unity: **Build → WebGL**) vào thư mục `public/games/<game-id>/` (tên thư mục dạng `kebab-case` chữ thường, ví dụ `space-runner`).
2. Thêm file **`config.yml`** và (tùy chọn) file **`README.md`** ngay trong chính thư mục game đó:

```text
public/games/space-runner/
├── config.yml        <- tên game, thể loại, chế độ offline/online, phím điều khiển (bắt buộc)
├── README.md         <- mô tả / hướng dẫn chơi bằng Markdown (tùy chọn — tự hiển thị dưới khung game!)
├── index.html        <- file WebGL export của bạn (SDK được tự động nhúng!)
└── ...               <- Build/, *.wasm, *.pck, *.data...
```

### Ví dụ `config.yml`

Chỉ cần `title` là chạy được — các mục như `id` (tự lấy theo tên thư mục), `engine` (`Unity`/`Godot`/`HTML5`), `entry` (`index.html`) và `tags` đều được tự động nhận diện!

```yaml
title: Space Runner
tagline: Né thiên thạch và đua tốc độ cùng bạn bè ngoài không gian.
category: arcade          # arcade | puzzle | action | strategy | casual
mode: offline             # offline | online | both
icon: 🚀
accentColor: "#38bdf8"
supportsTouch: true
controls:
  - keys: WASD
    action: Di chuyển
  - keys: Space
    action: Tăng tốc
```

*(Hỗ trợ cả cú pháp rút gọn `- "WASD: Di chuyển"` cho `controls` và vẫn tương thích ngược với `orz-game.json`.)*

### Ví dụ `README.md` (Tùy chọn)

Đặt file `README.md` (hoặc `about.md` / `description.md`) ngay cạnh `config.yml`:

```markdown
## Cách chơi
Né các thiên thạch lao tới và thu thập mảnh sao!

- Ăn **lõi vàng** để nhận điểm thưởng.
- Phá kỷ lục cá nhân hoặc thách đấu bạn bè ở chế độ **1v1 Online**.
```

ORZ Games sẽ tự động hiển thị nội dung `README.md` đẹp mắt ngay bên dưới khung game, đồng thời tự trích đoạn mở đầu làm mô tả thẻ game nếu `config.yml` không ghi `description`.

Xong! Chỉ cần chạy `npm run dev` và mở `http://localhost:5173/play/space-runner` — game sẽ tự có đầy đủ:
- Tự xuất hiện ngoài trang chủ Hub và có đường dẫn `/play/<id>`
- Tự động chèn `<script src="/sdk/orz-sdk.js"></script>` vào `index.html` (cả khi dev lẫn build production)
- Tự động bật header `COOP` / `COEP` (chạy mượt WASM đa luồng / `SharedArrayBuffer`)

---

### SDK Offline & Online 1v1 (Tùy chọn)

ORZ Games tự động nhúng sẵn `/sdk/orz-sdk.js` để game của bạn kết nối với HUD của Hub, lưu save và chơi **Online 1v1 không cần tự dựng server**:

| Tính năng | Chế độ | Bạn nhận được gì |
| --- | --- | --- |
| **SDK Offline** | `mode: offline` | Cập nhật điểm HUD (`setScore`), lưu kỷ lục (`setHighScore`), chỉ số phụ HUD (`setStats`), lưu save bền vững (`storage`), lấy `@username` người chơi (`getPlayer`), phát SFX (`playSfx`). |
| **SDK Online 1v1** | `mode: online` hoặc `both` | Đầy đủ tính năng Offline **cộng thêm** thanh **Tạo phòng & Mời bạn** tích hợp sẵn (`InvitePanel` copy link + mời `@username` qua Chat), phân quyền `host`/`guest` an toàn khi vào lại, lưu trạng thái SQLite (`setState`/`finishMatch`) và kênh truyền **WebRTC P2P ~25ms** (`send`/`sendSnapshot`) tự fallback SSE relay! |

#### Plugin cài sẵn cho từng Engine

- **Godot 4:** Copy [`plugins/godot/addons/orz_sdk/`](./plugins/godot/addons/orz_sdk/README.md) vào `res://addons/orz_sdk/` rồi bật plugin **ORZ Games SDK** → dùng ngay Autoload `OrzSDK` (có fallback an toàn khi chạy trong Godot Editor).
- **Unity WebGL:** Cài [`plugins/unity/OrzGamesSDK/package.json`](./plugins/unity/OrzGamesSDK/README.md) qua Package Manager (hoặc copy vào `Assets/Plugins/OrzGamesSDK/`) → dùng `OrzSDK.Instance` (có fallback an toàn trong Unity Editor) kèm sẵn template `WebGLTemplates/ORZ`.
- **HTML5 / JS / TS:** Gọi trực tiếp `window.ORZ.*` (file khai báo TS tại [`plugins/sdk/orz-sdk.d.ts`](./plugins/sdk/orz-sdk.d.ts)). Xem mẫu chạy thật tại [`public/games/example-webgl/`](./public/games/example-webgl/).

#### Ví dụ nhanh (JS)

```js
// Offline: điểm HUD, kỷ lục, chỉ số phụ, lưu save bền vững
const init = await window.ORZ.ready();
const level = window.ORZ.storage.get('level', 1);
window.ORZ.setScore(120);
window.ORZ.setHighScore(120);
window.ORZ.setStats([{ label: 'Màn', value: String(level) }]);
await window.ORZ.storage.set('level', level + 1);

// Online 1v1 (khi mode: online hoặc both): P2P WebRTC ~25ms + lưu SQLite
window.ORZ.net.onJoined(({ match, transport }) => console.log(match.role, transport));
window.ORZ.net.onMessage(({ from, payload }) => console.log('đối thủ:', from, payload));
window.ORZ.net.send({ type: 'move', x: 3, y: 5 });
window.ORZ.net.finishMatch('host', { winner: 'host' });
```

---

### Lưu ý khi Export Unity & Godot 4

- **Unity WebGL:** Trong **Project Settings → Player → WebGL → Publishing Settings**, hãy đặt **Compression Format = `Disabled`** *(khuyên dùng — Nginx production đã tự nén gzip)* **HOẶC** bật **`Decompression Fallback`** nếu bạn chọn nén Gzip/Brotli.
- **Godot 4 Web:** Cả bản đơn luồng lẫn đa luồng (`SharedArrayBuffer`) đều hoạt động ngay vì `/games/` đã tự gửi header `COOP`/`COEP` khi dev và production.
- **Dung lượng build:** Nên giữ thư mục export dưới **50 MB** để người chơi tải nhanh.
- **Nhúng game host ngoài (như itch.io):** Nếu game đặt trên tên miền HTTPS khác thay vì `public/games/`, hãy thêm một mục vào `src/games/external.ts`.

### Công cụ CLI 1 lệnh (Tùy chọn)

Nếu muốn CLI tự copy thư mục export và tạo sẵn file mẫu `config.yml` + `README.md`:

```bash
npm run game:import -- --src /duong-dan/thu-muc-export --id space-runner --title "Space Runner" --mode both
npm run game:validate
```

---

## Cách B: Thêm game Native (React + TypeScript)

Phù hợp cho game Canvas 2D / SVG / React gọn nhẹ viết trực tiếp trong repo (xem mẫu [`src/games/snake/`](./src/games/snake/) và [`src/games/_template/README.md`](./src/games/_template/README.md)):

1. Sao chép mẫu — `cp -r src/games/_template src/games/<game-id>` — rồi đổi tên `MyGame.tsx`/`MyGame.css` theo game của bạn. Thư mục chứa:
   - `config.yml` — file metadata **duy nhất** (chủ yếu là mô tả: `title`, `tagline`, `description`). Mọi trường khác đều tùy chọn và có mặc định (`id` = tên thư mục, `category` = `casual`, `icon` = 🎮, `accentColor` = `#38bdf8`, `supportsTouch` = `true`, `status` = `playable`, `controls` = không có).
   - `<GameName>.tsx` — **default export** (file `.tsx` duy nhất ở thư mục gốc sẽ được tự nhận).
   - `<GameName>.css` (tùy chọn) — CSS thuần có tiền tố `<game-id>-`.
2. **Điểm số thuộc về game.** Giữ trong state cục bộ, lưu best của chính game qua `createGameStorage('<game-id>')`, và render `<GameHud score={...} best={...} stats={[...]} />` trong layout của chính bạn nếu muốn pill số liệu. Hub không bao giờ thấy điểm của bạn — không còn callback điểm nào nữa.
3. Với game native Online 1v1, tái sử dụng `<InvitePanel />`, `@/lib/multiplayer` và `createMatchFastLink` từ `@/lib/matchTransport`.
4. **Đừng sửa `src/games/registry.ts`.** Game được tự phát hiện từ `config.yml` lúc build (cả thư mục native lẫn drop-in trong `public/games/`), lazy-load từng game để giữ code-splitting.

---

## Chạy phát triển trên máy cá nhân

### Yêu cầu
- **Node.js 22+**, **npm** và **Git**

### Thiết lập & Lệnh chạy

```bash
git clone https://github.com/<username-của-bạn>/games.git
cd games
npm install
npm run dev       # http://localhost:5173
```

Nếu cần test tài khoản, bạn bè, chat, voice hoặc **Online 1v1**, chạy thêm backend Node 22 ở terminal thứ 2:

```bash
npm run dev:api   # http://127.0.0.1:4100 (Vite tự proxy)
```

| Lệnh | Mô tả |
| --- | --- |
| `npm run dev` | Chạy Vite dev server kèm header WebGL `COOP`/`COEP` & tự nhúng SDK |
| `npm run dev:api` | Chạy backend Node 22 + SQLite nội bộ |
| `npm run game:import -- ...` | Copy bản export Unity/Godot/HTML5 và tạo sẵn `config.yml` + `README.md` |
| `npm run game:validate` | Kiểm tra toàn bộ `public/games/*/config.yml` (và `orz-game.json`) |
| `npm run typecheck` | Kiểm tra TypeScript chặt chẽ (`tsc -b --noEmit`) |
| `npm run build` | Kiểm tra type và build production vào `dist/` |
| `npm run preview` | Xem trước bản build production tại `http://127.0.0.1:8067` |

---

## Tiêu chuẩn chất lượng & Quy chuẩn code

- **Độc lập, gọn gàng:** Bản WebGL nằm gọn trong `public/games/<id>/` (kèm `config.yml` + `README.md`); game native nằm gọn trong `src/games/<id>/`.
- **Dọn tài nguyên khi Restart:** Game native phải hủy `requestAnimationFrame`, timer, event listener, audio và WebRTC khi unmount.
- **Chặn cuộn trang ngoài ý muốn:** Gọi `event.preventDefault()` cho các phím điều khiển (`Arrow*`, `Space`).
- **TypeScript chặt chẽ & CSS thuần:** Tránh `any` và biến thừa; dùng lại biến CSS từ `src/styles/global.css`; không thêm Tailwind hay thư viện npm không cần thiết.
- **File deploy được bảo vệ:** Không chỉnh sửa `Dockerfile`, `docker-compose.yml`, `docker/nginx.conf`, hay `.github/workflows/deploy.yml` trừ khi PR dành riêng cho hạ tầng deploy.
- **Bản quyền tài nguyên:** Chỉ dùng tài nguyên tự tạo hoặc tương thích với [MIT License](LICENSE).

---

## Gửi Pull Request

1. Tạo nhánh từ `main` (`feat/add-my-game`, `fix/...`, `docs/...`).
2. Kiểm tra trên máy trước khi push:
   ```bash
   npm run game:validate
   npm run typecheck
   npm run build
   npm run preview
   ```
3. Push nhánh và mở Pull Request vào `main`.

> **Lưu ý:** Merge vào `main` sẽ tự động deploy lên `https://games.orzntg.id.vn` qua `.github/workflows/deploy.yml`.

### Danh sách kiểm tra PR (Checklist)
- [ ] `npm run game:validate` pass với 0 lỗi
- [ ] `npm run typecheck && npm run build` thoát với mã `0`
- [ ] Đã test bằng `npm run preview`, không có lỗi console trình duyệt
- [ ] Đã kiểm tra nút **Restart**, **Fullscreen** và lưu điểm / dữ liệu save
- [ ] Đã test link mời & vào lại trận Online 1v1 trên 2 trình duyệt (nếu `mode: online` hoặc `both`)
- [ ] Không sửa nhầm game khác hoặc file cấu hình deploy

---

## Giấy phép

Khi đóng góp vào ORZ Games, bạn đồng ý mã nguồn đóng góp được phát hành theo [MIT License](LICENSE) của dự án.
