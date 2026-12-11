# Constellation Canvas (Web local đơn giản)

Một web app nhỏ chạy local bằng **Python standard library** (không cần cài thêm package).  
Bạn có thể click để tạo các ngôi sao, nối thành chòm sao, đổi màu, và lưu ảnh PNG.

## Cấu trúc dự án

```text
.
├── app.py                  # Server local (stdlib) + API đọc/ghi config
├── config.json             # Cài đặt của app (được lưu trong chính folder này)
├── templates/
│   └── index.html          # Giao diện web
├── static/
│   ├── style.css           # Style
│   ├── app.js              # Logic tương tác canvas + audio
│   └── audio/              # Sound effect (tải sẵn, lưu trong folder)
│       ├── star_twinkle.mp3
│       ├── constellation_burst.mp3
│       ├── magic_reveal.mp3
│       ├── star_place.mp3
│       └── SOURCES.md
├── run.sh                  # Script chạy nhanh
├── requirements.txt        # Ghi chú phụ thuộc (không bắt buộc cho bản stdlib này)
└── HOSTING_INSTRUCTIONS.md
```

## Chạy trên localhost

```bash
python3 app.py
```

Mặc định chạy tại: http://127.0.0.1:5000 (đọc từ `config.json`).

Hoặc dùng script:

```bash
./run.sh
```

## Đổi host/port

### Cách 1: Sửa `config.json`
Chỉnh các trường:

```json
{
  "host": "127.0.0.1",
  "port": 5000
}
```

### Cách 2: Ghi đè bằng biến môi trường (không cần sửa file)

```bash
HOST=127.0.0.1 PORT=8080 python3 app.py
```

## Mở cho máy khác trong cùng mạng LAN

```bash
HOST=0.0.0.0 PORT=5000 python3 app.py
```

Sau đó truy cập từ máy khác: `http://<IP-may-ban>:5000`

## Ghi chú

- Mọi tài nguyên và cài đặt đều nằm trong thư mục dự án này.
- Cài đặt giao diện (tên app, màu sao, số sao tối đa) có thể bấm **"Lưu cài đặt vào folder"** để ghi trực tiếp vào `config.json`.
- Nhạc nền vũ trụ (cosmic drone, hợp theme chiêm tinh) được tổng hợp bằng Web Audio trong `static/app.js`.
- Sound effect lấy từ Mixkit (asset game/dev miễn phí, phổ biến), tải sẵn trong `static/audio/` (xem `SOURCES.md`).
- Không cần môi trường ảo hay cài Flask cho phiên bản này.
