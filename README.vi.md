# ORZ Games

> 🌐 [English](./README.md) | **Tiếng Việt** · 📖 [Hướng dẫn đóng góp](./CONTRIBUTING.vi.md)

Nền tảng web game mô-đun xây dựng với **Vite 6 + React 19 + TypeScript 5.8** và backend tự chủ **Node.js 22**, triển khai tại **`https://games.orzntg.id.vn`**.

## Tính năng nổi bật

- **Kho game tích hợp sẵn:** Astral Arcana, Neon Snake (Solo + Online đấu chung sân Shared Arena & Mirror Race), Battleship (đặt thuyền cổ điển & tự vẽ dáng 8 hướng), Othello, Block Stack, Minesweeper, Tic-Tac-Toe và Echo Voyager.
- **Chơi mạng 1v1 độ trễ thấp:** Tích hợp sẵn link mời, gửi lời mời qua Chat, bảo vệ vai trò Host/Guest khi vào lại phòng, lưu trạng thái SQLite và truyền gói tin ~25ms qua **WebRTC P2P DataChannel** (tự fallback SSE relay).
- **Cộng đồng & Chat:** Tài khoản người chơi, thanh taskbar **Friends / Recent / Online**, chat 1-1 & nhóm (gửi ảnh/file mã hóa tới 100 MB), voice chat WebRTC (lọc ồn + chỉnh âm lượng từng người 0%–200%) và chia sẻ màn hình kèm âm thanh hệ thống.
- **Đóng góp game Unity & Godot 4 cực đơn giản:** Chỉ cần bỏ thư mục WebGL export vào `public/games/<game-id>/` kèm file **`config.yml`** và (tùy chọn) **`README.md`** — Vite sẽ tự nhận diện game, hiển thị Markdown hướng dẫn, tự nhúng SDK Offline + Online 1v1 (`/sdk/orz-sdk.js`) và tự gắn header `COOP`/`COEP`! Xem **[Hướng dẫn Đóng góp](./CONTRIBUTING.vi.md#cách-nhanh-nhất-thêm-game-unity--godot--html5-webgl-chỉ-2-file)**.

## Kiến trúc dự án

Các game native nằm tách biệt trong `src/games/<game-id>/` (lazy-load qua `src/games/registry.ts`). Các bản export WebGL từ Unity/Godot/HTML5 nằm trong `public/games/<game-id>/` và được **tự động nhận diện** qua `config.yml` (+ `README.md` tùy chọn) bởi `scripts/vite-orz-games-plugin.ts`.

```text
├── .github/workflows/deploy.yml  # Build Docker image -> GHCR -> SSH deploy lên VPS
├── docker/nginx.conf             # Nginx SPA fallback, gzip, header COOP/COEP cho /games/, proxy /api & /realtime
├── Dockerfile                    # Multi-stage Node 22 build -> Nginx Alpine serve
├── docker-compose.yml            # Chạy games-web (127.0.0.1:8067:80) + orz-api nội bộ
├── plugins/                      # SDK sẵn cho contributor (Godot 4 addon, Unity UPM package, khai báo TS)
├── public/
│   ├── sdk/orz-sdk.js            # SDK trình duyệt dùng chung cho Offline & Online 1v1 (tự động nhúng)
│   └── games/                    # Thư mục game WebGL export (chỉ cần thêm config.yml + README.md!)
├── scripts/
│   ├── simple-yaml.mjs           # Bộ parse YAML không phụ thuộc ngoài cho config.yml
│   ├── orz-manifest.mjs          # Bộ đọc config.yml + README.md & tự nhận diện engine
│   ├── vite-orz-games-plugin.ts  # Tự quét game, tự nhúng SDK, bật header COOP/COEP
│   └── orz-game-cli.mjs          # CLI tùy chọn cho `npm run game:import` & `npm run game:validate`
├── server/                       # Backend tự chủ Node 22 + node:sqlite (auth, chat, friends, matches, SSE)
└── src/
    ├── components/               # Header, GameCard, GameShell, SimpleMarkdown, InvitePanel, ChatDock
    ├── games/
    │   ├── types.ts              # Giao diện kiểu GameMeta / GameComponentProps / GameDefinition
    │   ├── registry.ts           # Hợp nhất game native + game WebGL tự nhận diện + external.ts
    │   ├── EmbeddedGame.tsx      # Khung iframe WebGL + cầu nối SDK Offline/Online 1v1
    │   ├── external.ts           # Danh sách thủ công tùy chọn cho game nhúng HTTPS ngoài (itch.io...)
    │   └── <game-id>/            # Các game viết trực tiếp bằng React/TS
    ├── lib/                      # storage.ts, multiplayer.ts, matchTransport.ts, voice.ts, friends.ts, chat.ts
    ├── pages/                    # HomePage (/), GamePage (/play/:gameId), Settings, Privacy, Admin, 404
    └── styles/global.css         # Biến giao diện bầu trời & style dùng chung
```

## Chạy môi trường phát triển

```bash
npm install
npm run dev
```

Nếu muốn test tài khoản, kết bạn, chat, voice hoặc phòng Online 1v1 trên máy cá nhân, mở thêm terminal thứ 2 và chạy backend Node 22:

```bash
npm run dev:api
```

Các lệnh thường dùng:

- `npm run dev` — Khởi chạy Vite dev server (`http://localhost:5173`) kèm header WebGL `/games/`, tự nhúng SDK và proxy `/api`, `/realtime`
- `npm run dev:api` — Chạy backend tự chủ nội bộ (`http://127.0.0.1:4100`)
- `npm run game:import -- --src <thư-mục> --id <slug> --mode offline|online|both` — Tùy chọn giúp copy bản export và sinh sẵn `config.yml` + `README.md`
- `npm run game:validate` — Kiểm tra toàn bộ `public/games/*/config.yml` và cảnh báo build
- `npm run typecheck` — Kiểm tra TypeScript chặt chẽ (`tsc -b --noEmit`)
- `npm run build` — Kiểm tra type và build production ra `dist/`
- `npm run preview` — Xem trước bản production tại `http://127.0.0.1:8067`

## Mở rộng & Thêm game mới

Bạn muốn đóng góp game mới hoặc đưa game export từ Unity/Godot lên ORZ Games? Xem hướng dẫn chi tiết tại **[CONTRIBUTING.vi.md](./CONTRIBUTING.vi.md)**!

### Tóm tắt nhanh

1. **Game WebGL export từ Unity / Godot 4 / HTML5 (Offline & Online 1v1)** — **[Xem hướng dẫn WebGL đầy đủ →](./CONTRIBUTING.vi.md#cách-nhanh-nhất-thêm-game-unity--godot--html5-webgl-chỉ-2-file)**
   - Chỉ cần đặt bản export WebGL vào `public/games/<game-id>/` cùng 1 file **`config.yml`** gọn nhẹ và (tùy chọn) **`README.md`** (không cần viết React, không cần sửa `index.html` hay `registry.ts`!).
   - Đặt `mode: offline`, `mode: online` hoặc `mode: both` trong `config.yml`.
   - Plugin SDK cài sẵn cho điểm HUD, lưu save và Online 1v1 WebRTC P2P ~25ms: [`plugins/godot/addons/orz_sdk/`](./plugins/godot/addons/orz_sdk/README.md) (Godot 4), [`plugins/unity/OrzGamesSDK/`](./plugins/unity/OrzGamesSDK/README.md) (Unity WebGL) hoặc [`/sdk/orz-sdk.js`](./plugins/README.md).
   - Mẫu chạy thật: [`public/games/example-webgl/`](./public/games/example-webgl/).

2. **Game Native (React + TypeScript)** — **[Xem hướng dẫn Game Native →](./CONTRIBUTING.vi.md#cách-b-thêm-game-native-react--typescript)**
   - Sao chép `src/games/_template/` thành `src/games/<game-id>/` và mô tả game trong `config.yml` (chủ yếu là phần mô tả) — game tự được phát hiện, không cần sửa registry.
   - Mẫu tham khảo: [`src/games/_template/README.md`](./src/games/_template/README.md).

Xem quy trình gửi PR, quy chuẩn code và checklist kiểm tra tại **[CONTRIBUTING.vi.md](./CONTRIBUTING.vi.md#gửi-pull-request)**.

## Docker & Triển khai (Deployment)

Push lên nhánh `main` (hoặc chạy thủ công **Build & Deploy to VPS** qua `workflow_dispatch`) sẽ kích hoạt `.github/workflows/deploy.yml`:

1. Build multi-stage Docker image trên GitHub Actions và đẩy lên `ghcr.io/higiangcoder/games` (tag `:sha-<short>` và `:latest`).
2. Kết nối tới VPS qua **Cloudflare Tunnel** (`cloudflared access ssh`) bằng các secret `HOST`, `USER`, `KEY` (cùng `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` nếu bật Cloudflare Access).
3. Đồng bộ `docker-compose.yml` tới `/mnt/SSD2/games/docker-compose.yml`, pull image mới, khởi động lại `games-web` tại `127.0.0.1:8067:80` và kiểm tra `http://127.0.0.1:8067/health`.

### Chạy thử Docker tại máy

```bash
docker compose up -d --build
curl http://127.0.0.1:8067/health
```

## Backend tự chủ (VPS)

Dữ liệu người dùng (tài khoản, tin nhắn & tệp đính kèm mã hóa, bạn bè, phòng đấu 1v1, trạng thái online và nhật ký truy cập) được lưu trực tiếp trên máy chủ riêng thông qua dịch vụ `orz-api`, không phụ thuộc cơ sở dữ liệu bên ngoài.

- `server/` — API Node 22 chỉ dùng các module có sẵn (`node:http`, `node:sqlite`, `node:crypto`). Dữ liệu SQLite lưu trong volume `DATA_DIR`.
- `docker-compose.yml` — khởi chạy `games-web` (frontend tĩnh) và `orz-api` (nội bộ); Nginx proxy `/api` và `/realtime` (SSE) tới `orz-api`.
- Tạo file `.env` cạnh `docker-compose.yml` trên VPS với tối thiểu các biến sau:

```dotenv
DATA_DIR=/opt/orz-games/data
ADMIN_BOOTSTRAP_USERNAME=username_admin_cua_ban
SESSION_COOKIE_SECURE=true
```

- Đăng nhập lần đầu bằng tài khoản `ADMIN_BOOTSTRAP_USERNAME` để được cấp quyền `admin` và truy cập `/admin`.
- Sao lưu định kỳ file SQLite bằng lệnh `.backup` của SQLite và giữ tối thiểu 2 bản sao gần nhất.
