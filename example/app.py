#!/usr/bin/env python3
"""Simple local web app server (stdlib only).

- Serves the static frontend
- Reads/writes config.json in this same folder
Run:
  python3 app.py
"""

from __future__ import annotations

import json
import mimetypes
import os
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

mimetypes.add_type("audio/ogg", ".ogg")
mimetypes.add_type("audio/mpeg", ".mp3")
mimetypes.add_type("audio/wav", ".wav")

BASE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config.json"
STATIC_DIR = BASE_DIR / "static"
TEMPLATES_DIR = BASE_DIR / "templates"
INDEX_PATH = TEMPLATES_DIR / "index.html"

DEFAULT_CONFIG = {
    "host": "127.0.0.1",
    "port": 5000,
    "app_title": "Constellation Canvas",
    "default_star_color": "#ffd86b",
    "max_stars": 120,
    "bgm_enabled": False,
    "sfx_enabled": True,
    "volume": 0.6,
}


def load_config() -> dict:
    if not CONFIG_PATH.exists():
        save_config(DEFAULT_CONFIG)
        return DEFAULT_CONFIG.copy()
    try:
        data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except Exception:
        data = {}
    merged = DEFAULT_CONFIG.copy()
    if isinstance(data, dict):
        merged.update({k: v for k, v in data.items() if k in DEFAULT_CONFIG})
    # ensure types/ranges
    merged["host"] = str(merged.get("host", DEFAULT_CONFIG["host"])) or DEFAULT_CONFIG["host"]
    try:
        merged["port"] = int(merged.get("port", DEFAULT_CONFIG["port"]))
    except Exception:
        merged["port"] = DEFAULT_CONFIG["port"]
    merged["port"] = max(1, min(65535, merged["port"]))
    merged["app_title"] = str(merged.get("app_title", DEFAULT_CONFIG["app_title"]))[:60]
    color = str(merged.get("default_star_color", DEFAULT_CONFIG["default_star_color"]))
    if not (isinstance(color, str) and color.startswith("#") and len(color) in (4, 7)):
        color = DEFAULT_CONFIG["default_star_color"]
    merged["default_star_color"] = color
    try:
        merged["max_stars"] = int(merged.get("max_stars", DEFAULT_CONFIG["max_stars"]))
    except Exception:
        merged["max_stars"] = DEFAULT_CONFIG["max_stars"]
    merged["max_stars"] = max(10, min(500, merged["max_stars"]))
    merged["bgm_enabled"] = bool(merged.get("bgm_enabled", DEFAULT_CONFIG["bgm_enabled"]))
    merged["sfx_enabled"] = bool(merged.get("sfx_enabled", DEFAULT_CONFIG["sfx_enabled"]))
    try:
        merged["volume"] = float(merged.get("volume", DEFAULT_CONFIG["volume"]))
    except Exception:
        merged["volume"] = DEFAULT_CONFIG["volume"]
    merged["volume"] = max(0.0, min(1.0, round(merged["volume"], 2)))
    return merged


def save_config(cfg: dict) -> None:
    CONFIG_PATH.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


class Handler(BaseHTTPRequestHandler):
    server_version = "ConstellationCanvas/1.0"

    def _send_json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_bytes(self, data: bytes, content_type: str, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _serve_file(self, path: Path) -> None:
        if not path.exists() or not path.is_file():
            self._send_json({"error": "Not found"}, status=404)
            return
        # prevent path traversal
        try:
            path.resolve().relative_to(BASE_DIR.resolve())
        except Exception:
            self._send_json({"error": "Forbidden"}, status=403)
            return
        ctype, _ = mimetypes.guess_type(str(path))
        data = path.read_bytes()
        self._send_bytes(data, ctype or "application/octet-stream")

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        p = parsed.path
        if p == "/":
            return self._serve_file(INDEX_PATH)
        if p == "/api/config":
            return self._send_json(load_config())
        if p == "/api/health":
            return self._send_json({"ok": True})
        if p.startswith("/static/"):
            rel = p.removeprefix("/static/")
            return self._serve_file(STATIC_DIR / rel)
        # allow favicon etc (none)
        self._send_json({"error": "Not found"}, status=404)

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        if parsed.path != "/api/config":
            return self._send_json({"error": "Not found"}, status=404)
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(max(0, min(length, 1024 * 64)))
        try:
            payload = json.loads(raw.decode("utf-8") or "{}")
        except Exception:
            return self._send_json({"error": "Invalid JSON"}, status=400)
        if not isinstance(payload, dict):
            return self._send_json({"error": "Invalid payload"}, status=400)

        cfg = load_config()
        # only allow safe keys
        for key in ("app_title", "default_star_color", "max_stars", "host", "port", "bgm_enabled", "sfx_enabled", "volume"):
            if key in payload:
                cfg[key] = payload[key]
        # normalize via save/load roundtrip logic
        save_config(cfg)
        cfg = load_config()
        return self._send_json({"ok": True, "config": cfg})

    def log_message(self, fmt: str, *args) -> None:
        # quieter logs
        print(f"[web] {self.address_string()} - {fmt % args}")


def main() -> None:
    cfg = load_config()
    host = os.environ.get("HOST", cfg["host"])
    port_raw = os.environ.get("PORT", str(cfg["port"]))
    try:
        port = int(port_raw)
    except Exception:
        port = cfg["port"]
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"{cfg['app_title']} running at http://{host}:{port}")
    print(f"Config file: {CONFIG_PATH}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        print("\nServer stopped.")


if __name__ == "__main__":
    main()
