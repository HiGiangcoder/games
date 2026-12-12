# Hướng dẫn Đóng góp cho ORZ Games

> 🌐 [English](./CONTRIBUTING.md) | **Tiếng Việt** · Quay lại [README](./README.vi.md)

Cảm ơn bạn đã quan tâm đóng góp cho **ORZ Games** (`https://games.orzntg.id.vn`) — nền tảng web game mô-đun xây dựng bằng **Vite 6 + React 19 + TypeScript 5.8** cùng backend tự chủ **Node.js 22**.

Dù bạn làm game bằng **Unity**, **Godot 4**, **HTML5** hay **React + TypeScript**, bạn đều có thể đưa cả game **Offline (Chơi đơn)** lẫn **Online 1v1** lên ORZ Games mà không cần tự thuê server game riêng.

---

## Mục lục

1. [Các hình thức đóng góp](#các-hình-thức-đóng-góp)
2. [Thiết lập môi trường](#thiết-lập-môi-trường)
3. [Cấu trúc dự án](#cấu-trúc-dự-án)
4. [Cách thêm game mới](#cách-thêm-game-mới)
   - [Cách A — Export WebGL từ Unity / Godot 4 / HTML5 (Offline & Online 1v1)](#cách-a--export-webgl-từ-unity--godot-4--html5-offline--online-1v1)
   - [Cách B — Game Native (React + TypeScript)](#cách-b--game-native-react--typescript)
5. [Tiêu chuẩn thiết kế & chất lượng game](#tiêu-chuẩn-thiết-kế--chất-lượng-game)
6. [Quy chuẩn code](#quy-chuẩn-code)
7. [Gửi Pull Request](#gửi-pull-request)
8. [Báo lỗi & Đề xuất tính năng](#báo-lỗi--đề-xuất-tính-năng)

---

## Các hình thức đóng góp

- **Đóng góp game Unity / Godot 4 / HTML5 WebGL** (Offline hoặc Online 1v1) vào `public/games/<game-id>/` — tự động nhận diện qua `orz-game.json`, không gây xung đột merge!
- **Phát triển game Native bằng React/TypeScript** trong `src/games/<game-id>/`
- **Cải thiện các game hiện có** (cân bằng gameplay, đồ họa, điều khiển cảm ứng trên di động, hiệu năng, âm thanh)
- **Nâng cấp Hub, khung chat/voice/kết bạn hoặc SDK plugin** (`src/pages/`, `src/components/`, `plugins/`, `scripts/`)
- **Báo lỗi hoặc đề xuất ý tưởng game mới** tại [GitHub Issues](https://github.com/HiGiangcoder/games/issues)

---

## Thiết lập môi trường

### Yêu cầu

- **Node.js 22+** (để dùng `node:sqlite` tích hợp trong `server/` và khớp với `Dockerfile`)
- **npm** và **Git**

### Chạy dự án trên máy cá nhân

1. Fork kho mã nguồn trên GitHub và clone về máy:

   ```bash
   git clone https://github.com/<username-của-bạn>/games.git
   cd games
   git remote add upstream https://github.com/HiGiangcoder/games.git
   ```

2. Cài đặt thư viện:

   ```bash
   npm install
   ```

3. Khởi chạy server phát triển:

   ```bash
   # Chỉ chạy frontend (test game offline, UI, bản export WebGL):
   npm run dev

   # Tùy chọn — mở thêm terminal thứ 2 nếu muốn test tài khoản, kết bạn, chat, voice & Online 1v1:
   npm run dev:api
   ```

   Vite chạy tại `http://localhost:5173` và tự động proxy `/api` cùng `/realtime` sang `http://127.0.0.1:4100`.

### Các lệnh hữu ích

| Lệnh | Mục đích |
| --- | --- |
| `npm run dev` | Khởi chạy Vite dev server (`http://localhost:5173`), tự bật header `COOP`/`COEP` cho `/games/` |
| `npm run dev:api` | Khởi chạy backend Node 22 nội bộ (`http://127.0.0.1:4100`, SQLite tại `./data/orz-games.sqlite`) |
| `npm run game:import -- ...` | Import bản export Unity / Godot / HTML5 vào `public/games/<id>/` và tự tạo `orz-game.json` |
| `npm run game:validate` | Kiểm tra toàn bộ manifest `public/games/*/orz-game.json`, file entry và cảnh báo nén Unity |
| `npm run typecheck` | Kiểm tra TypeScript chặt chẽ (`tsc -b --noEmit`) |
| `npm run build` | Kiểm tra type và build production vào `dist/` |
| `npm run preview` | Xem trước bản build production tại `http://127.0.0.1:8067` |

---

## Cấu trúc dự án

```text
├── plugins/                      # Bộ SDK cắm-là-chạy cho contributor
│   ├── godot/addons/orz_sdk/     # Plugin Godot 4 + Autoload OrzSDK (Offline & Online 1v1)
│   ├── unity/OrzGamesSDK/        # Gói Unity UPM (OrzSDK.cs, .jslib, WebGL Template ORZ)
│   └── sdk/orz-sdk.d.ts          # Khai báo TypeScript cho /sdk/orz-sdk.js
├── public/
│   ├── sdk/orz-sdk.js            # SDK trình duyệt dùng chung tại /sdk/orz-sdk.js
│   └── games/                    # Thư mục chứa game WebGL export (tự nhận diện qua orz-game.json)
│       └── example-webgl/        # Demo sống cho cả Offline và Online 1v1
├── scripts/
│   ├── vite-orz-games-plugin.ts  # Plugin Vite tự quét orz-game.json + gắn header COOP/COEP
│   └── orz-game-cli.mjs          # CLI cho lệnh `npm run game:import` & `npm run game:validate`
├── server/                       # Backend Node 22 + SQLite (auth, chat, friends, matches, SSE)
└── src/
    ├── components/               # Header, GameShell, InvitePanel, ChatDock, ErrorBoundary
    ├── games/
    │   ├── types.ts              # Kiểu dữ liệu GameMeta, GameComponentProps, GameDefinition
    │   ├── registry.ts           # Hợp nhất game native + game WebGL tự nhận diện
    │   ├── external.ts           # Danh sách thủ công tùy chọn cho game nhúng HTTPS ngoài (itch.io...)
    │   ├── EmbeddedGame.tsx      # Khung iframe WebGL + cầu nối Offline/Online 1v1 postMessage
    │   └── <game-id>/            # Các game viết trực tiếp bằng React/TypeScript
    ├── lib/                      # storage.ts, multiplayer.ts, matchTransport.ts (WebRTC P2P), auth.ts
    └── styles/global.css         # Biến CSS và class dùng chung
```

Alias `@/` trỏ thẳng vào thư mục `src/`.

---

## Cách thêm game mới

> Website **không có nút tải game trực tiếp trên giao diện**. Việc thêm game thực hiện thông qua Pull Request vào kho mã nguồn này.
> Chọn **Cách A** nếu bạn dùng **Unity, Godot hoặc HTML5 WebGL**, hoặc **Cách B** nếu viết game trực tiếp bằng **React + TypeScript**.

---

### Cách A — Export WebGL từ Unity / Godot 4 / HTML5 (Offline & Online 1v1)

Bạn **không cần viết React** và **không cần sửa `src/games/registry.ts` hay `src/games/external.ts`**. Mọi thư mục trong `public/games/<game-id>/` có file `orz-game.json` sẽ được Vite **tự động phát hiện** và hiển thị lên Hub.

#### Bước 1: Cài plugin SDK vào Engine của bạn

<details open>
<summary><strong>Godot 4</strong> (<code>plugins/godot/addons/orz_sdk/</code>)</summary>

1. Copy thư mục `plugins/godot/addons/orz_sdk` vào project Godot tại `res://addons/orz_sdk/`.
2. Bật plugin: **Project → Project Settings → Plugins → Enable `ORZ Games SDK`**. Plugin sẽ tự đăng ký singleton `OrzSDK`.
3. Trong **Project → Export → Web → HTML → Head Include**, thêm dòng:
   ```html
   <script src="/sdk/orz-sdk.js"></script>
   ```
   *(Nếu bạn dùng lệnh `npm run game:import`, thẻ script này sẽ được tự động chèn sẵn.)*
4. Xem ví dụ GDScript đầy đủ tại [plugins/godot/addons/orz_sdk/README.md](./plugins/godot/addons/orz_sdk/README.md).

</details>

<details open>
<summary><strong>Unity WebGL</strong> (<code>plugins/unity/OrzGamesSDK/</code>)</summary>

1. Cài qua **Window → Package Manager → `+` → Add package from disk…** rồi chọn `plugins/unity/OrzGamesSDK/package.json` *(hoặc copy thư mục vào `Assets/Plugins/OrzGamesSDK/`)*.
2. *(Khuyên dùng)* Copy `plugins/unity/OrzGamesSDK/WebGLTemplates/ORZ` vào `Assets/WebGLTemplates/ORZ`, sau đó chọn template **ORZ** trong **Project Settings → Player → WebGL → Resolution and Presentation → WebGL Template**.
3. **Cấu hình nén quan trọng** (**Project Settings → Player → WebGL → Publishing Settings**):
   - Chọn **Compression Format = `Disabled`** *(khuyên dùng — Nginx production đã tự nén gzip)*, **HOẶC** tick chọn **`Decompression Fallback`** nếu bạn bật nén Gzip/Brotli.
4. Xem ví dụ C# đầy đủ tại [plugins/unity/OrzGamesSDK/README.md](./plugins/unity/OrzGamesSDK/README.md).

</details>

<details>
<summary><strong>HTML5 / Phaser / Pixi / Construct</strong> (<code>/sdk/orz-sdk.js</code>)</summary>

Chèn `<script src="/sdk/orz-sdk.js"></script>` vào `index.html` và gọi `window.ORZ.*`. File khai báo TypeScript nằm ở [plugins/sdk/orz-sdk.d.ts](./plugins/sdk/orz-sdk.d.ts). Tham khảo demo đầy đủ tại [public/games/example-webgl/index.html](./public/games/example-webgl/index.html).

</details>

#### Bước 2: Tích hợp tính năng Offline (Điểm, Kỷ lục, Chỉ số HUD, Lưu Save)

Cả 3 nền tảng (`window.ORZ`, Godot `OrzSDK`, Unity `OrzSDK.Instance`) đều dùng chung bộ API và tự fallback an toàn khi bạn chạy thử trên Editor/máy cá nhân:

- **Điểm & Kỷ lục HUD:** `setScore(n)` / `setHighScore(n)` (tự lưu kỷ lục theo namespace riêng của game).
- **Chỉ số phụ trên thanh HUD:** `setStats([{ label: 'Wave', value: '3' }])` (tối đa 6 thẻ trong `GameShell`).
- **Lưu dữ liệu save bền vững:** `storage.set(key, value)` / `storage.get(key, fallback)` (tối đa 64 key / 64 KB mỗi game, lưu an toàn qua Hub).
- **Thông tin người chơi & SFX của Hub:** `getPlayer()` (`username`, `displayName`, `avatar`) và `playSfx('collect' | 'win' | 'gameover' | ...)`.

**Ví dụ HTML5 / JS:**
```js
const init = await window.ORZ.ready();
const savedLevel = window.ORZ.storage.get('level', 1);

window.ORZ.setScore(150);
window.ORZ.setHighScore(150);
window.ORZ.setStats([{ label: 'Màn', value: String(savedLevel) }]);
await window.ORZ.storage.set('level', savedLevel + 1);
```

#### Bước 3: Tích hợp Online 1v1 (Tùy chọn — Không cần tự dựng server!)

Khi khai báo `"multiplayer": { "mode": "online" }` hoặc `"both"`, ORZ Games tự cung cấp toàn bộ hạ tầng chơi mạng:
- Thanh **Tạo phòng & Mời bạn** tích hợp sẵn (`InvitePanel`: copy link hoặc gửi lời mời trực tiếp qua Chat tới `@username`).
- Tự động vào lại đúng vai trò **`host` / `guest`** khi bấm link `/play/<id>?match=<matchId>&mode=online` (không bị cướp chỗ khi F5 hay bấm lại link).
- Kênh truyền **WebRTC P2P DataChannel độ trễ thấp (~25ms)** (`ORZ.net.send` / `ORZ.net.sendSnapshot`), tự động chuyển sang SSE relay nếu mạng chặn UDP.
- Lưu trạng thái ván đấu bền vững trong SQLite (`ORZ.net.setState` / `ORZ.net.finishMatch`).

| API | Chức năng |
| --- | --- |
| `ORZ.net.onJoined(({ match, transport }) => ...)` | Kích hoạt khi vào/vào lại phòng (`match.role` là `'host'` hoặc `'guest'`). |
| `ORZ.net.onMatch((match) => ...)` | Kích hoạt khi đối thủ tham gia hoặc `match.state` trên server thay đổi. |
| `ORZ.net.send(payload)` | Gửi gói tin tức thời qua P2P/relay (nước đi, input, hành động). |
| `ORZ.net.sendSnapshot(channel, payload)` | Gửi snapshot tần suất cao có gộp gói (an toàn 15–30 Hz khi chạy relay). |
| `ORZ.net.onMessage(({ from, payload }) => ...)` | Nhận gói tin tức thời từ đối thủ. |
| `ORZ.net.setState(patch, opts)` | Gộp nguyên tử trạng thái vào SQLite để khôi phục khi reload/rejoin. |
| `ORZ.net.finishMatch(winnerRole, finalPatch)` | Kết thúc trận đấu (`'host'`, `'guest'` hoặc `'draw'`). |

#### Bước 4: Import & Kiểm tra chỉ với 1 lệnh

Sau khi export bản Web từ Unity hoặc Godot, chạy lệnh:

```bash
# Game Offline
npm run game:import -- --src /duong-dan/thu-muc-export --id my-game --title "My Game" --category arcade --mode offline

# Game Online 1v1 (hoặc vừa Solo vừa Online 1v1)
npm run game:import -- --src /duong-dan/thu-muc-export --id my-game --title "My Game" --category action --mode both
```

Lệnh này tự động copy build vào `public/games/my-game/`, nhận diện engine, chèn `/sdk/orz-sdk.js` vào `index.html`, kiểm tra lỗi nén Unity và tạo file `public/games/my-game/orz-game.json`.

Chỉnh sửa thông tin hiển thị trong `public/games/my-game/orz-game.json` (phím điều khiển, mô tả, icon, tag):

```json
{
  "id": "my-game",
  "title": "My Game",
  "tagline": "Một câu giới thiệu ngắn gọn trên thẻ game.",
  "description": "Mô tả chi tiết hiển thị bên dưới khung game.",
  "category": "arcade",
  "tags": ["unity", "webgl", "multiplayer"],
  "accentColor": "#38bdf8",
  "icon": "🚀",
  "engine": "Unity",
  "source": "webgl",
  "entry": "index.html",
  "status": "playable",
  "supportsTouch": true,
  "muteBackgroundMusic": true,
  "controls": [
    { "keys": "WASD", "action": "Di chuyển" },
    { "keys": "Space", "action": "Nhảy" }
  ],
  "multiplayer": {
    "mode": "both",
    "showInviteBar": true
  }
}
```

Kiểm tra và chạy thử:

```bash
npm run game:validate
npm run dev
# (chạy thêm `npm run dev:api` ở terminal thứ 2 nếu test Online 1v1)
```

Mở `http://localhost:5173/play/my-game`. Cả `npm run dev` lẫn Nginx production đều tự cấp header `COOP`/`COEP` cho `/games/` để chạy mượt WASM đa luồng (`SharedArrayBuffer`).

> **Nhúng game host ngoài (như itch.io):** Nếu game được host ở tên miền HTTPS khác thay vì đặt trong `public/games/`, hãy thêm một mục vào `src/games/external.ts`.

---

### Cách B — Game Native (React + TypeScript)

Phù hợp cho game Canvas 2D / SVG / React gọn nhẹ viết trực tiếp trong repo (tham khảo `src/games/snake/`, `src/games/battleship/` và `src/games/_template/README.md`).

1. Tạo thư mục `src/games/<game-id>/` với slug `kebab-case` chữ thường duy nhất:
   - `meta.ts` — export `GameMeta` (`category`: `'arcade' | 'puzzle' | 'action' | 'strategy' | 'casual'`, `status`: `'playable' | 'beta' | 'coming-soon'`).
   - `<GameName>.tsx` — **default export** component React nhận `GameComponentProps` (`onScoreChange`, `onHighScoreChange`, `onExtraStatsChange`).
   - `<GameName>.css` (tùy chọn) — CSS thuần có tiền tố `<game-id>-` để tránh đụng style toàn cục.
2. Luôn dùng `createGameStorage('<game-id>')` từ `@/lib/storage` để lưu điểm cao và cài đặt.
3. Với game native **Online 1v1**, tái sử dụng `<InvitePanel />`, `enterMatchAsParticipant` / `updateMatchState` / `subscribeToMatch` (`@/lib/multiplayer`) và `createMatchFastLink` (`@/lib/matchTransport`) để truyền P2P ~25ms.
4. Đăng ký game vào `BUILTIN_GAMES` trong `src/games/registry.ts` bằng **lazy dynamic import** (không import tĩnh component ngoài hàm `load()`):

   ```ts
   import { myGameMeta } from './my-game/meta';

   // trong BUILTIN_GAMES:
   { ...myGameMeta, load: () => import('./my-game/MyGame') },
   ```

---

## Tiêu chuẩn thiết kế & chất lượng game

- **Độc lập, gọn gàng:** Toàn bộ mã nguồn game native nằm gọn trong `src/games/<game-id>/`; bản export WebGL nằm gọn trong `public/games/<game-id>/` kèm `orz-game.json`.
- **Dọn tài nguyên khi Restart:** Nút **Restart** trên `GameShell` sẽ remount component bằng React `key` mới. Luôn hủy `requestAnimationFrame`, timer, event listener, observer, audio context và kết nối WebRTC trong `useEffect` cleanup.
- **Không gọi trực tiếp `localStorage`:** Game native dùng `createGameStorage('<game-id>')`; game WebGL dùng `ORZ.storage`.
- **Chặn cuộn trang ngoài ý muốn:** Gọi `event.preventDefault()` cho các phím điều khiển (`Arrow*`, `Space`) khi đang chơi.
- **Tương thích di động & toàn màn hình:** Hiển thị đẹp trong `.game-shell-stage` (desktop, mobile `<= 640px` và Fullscreen) và scale `<canvas>` theo `window.devicePixelRatio`.
- **Dung lượng gọn nhẹ:** Tối ưu texture/âm thanh WebGL (nên `< 50 MB` mỗi bản export) và hạn chế thêm gói npm mới nếu không thật sự cần thiết.
- **Bản quyền tài nguyên:** Chỉ sử dụng tài nguyên tự tạo hoặc có giấy phép tương thích với [MIT License](LICENSE) của dự án.

---

## Quy chuẩn code

- **TypeScript nghiêm ngặt:** `tsconfig.app.json` bật `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`. Tránh dùng `any`.
- **Chỉ dùng CSS thuần:** Tái sử dụng biến và class từ `src/styles/global.css` (`--bg-surface`, `--text-primary`, `--accent-primary`, `.btn`, `.btn-primary`, `.kbd`). Không thêm Tailwind hoặc CSS-in-JS.
- **Không sửa file deploy được bảo vệ:** Không chỉnh sửa `Dockerfile`, `docker-compose.yml`, `docker/nginx.conf`, hay `.github/workflows/deploy.yml` trừ khi PR dành riêng cho hạ tầng deploy.
- **Mỗi PR tập trung 1 việc:** Mỗi Pull Request chỉ nên thêm 1 game, 1 tính năng hoặc 1 bản sửa lỗi.

---

## Gửi Pull Request

1. Đồng bộ nhánh `main` từ `upstream` và tạo nhánh mới:

   ```bash
   git checkout main
   git pull upstream main
   git checkout -b feat/add-my-game
   ```

   Tiền tố nhánh gợi ý: `feat/`, `fix/`, `docs/`, `refactor/`, `chore/`.

2. Chạy đầy đủ kiểm tra trên máy trước khi push:

   ```bash
   npm run game:validate
   npm run typecheck
   npm run build
   npm run preview
   ```

3. Push nhánh lên fork và mở Pull Request vào `main`.

> **Lưu ý:** Merge vào `main` sẽ tự động chạy `.github/workflows/deploy.yml` để build Docker và deploy thẳng lên `https://games.orzntg.id.vn`. Hãy kiểm tra kỹ trước khi gửi PR.

### Danh sách kiểm tra PR (Checklist)

- [ ] `npm run game:validate` pass không lỗi (bắt buộc với game WebGL)
- [ ] `npm run typecheck` và `npm run build` đều thoát với mã `0`
- [ ] Đã test bằng `npm run preview` và không có lỗi trên console trình duyệt
- [ ] Đã kiểm tra nút **Restart**, **Fullscreen** và bật/tắt **Controls** trong `GameShell`
- [ ] Đã kiểm tra lưu điểm cao / dữ liệu save sau khi tải lại trang
- [ ] Đã test link mời & vào lại trận Online 1v1 trên 2 cửa sổ trình duyệt (nếu có multiplayer)
- [ ] Đã kiểm tra giao diện mobile/cảm ứng (khi `supportsTouch: true`)
- [ ] Không thay đổi ngoài ý muốn ở các game khác hoặc file deploy

---

## Báo lỗi & Đề xuất tính năng

Tạo issue tại [GitHub Issues](https://github.com/HiGiangcoder/games/issues) kèm:
- **Báo lỗi:** Game/trang gặp lỗi, các bước tái hiện, kết quả mong muốn vs thực tế, trình duyệt/hệ điều hành/thiết bị, ảnh chụp màn hình hoặc log console.
- **Ý tưởng game / tính năng:** Vòng lặp gameplay chính, chế độ Offline hay Online 1v1, điều khiển desktop/mobile và engine dự kiến dùng.

---

## Giấy phép

Khi đóng góp vào ORZ Games, bạn đồng ý mã nguồn đóng góp được phát hành theo [MIT License](LICENSE) của dự án.
