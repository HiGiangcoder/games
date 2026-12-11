#!/usr/bin/env bash
set -euo pipefail

# Cài đặt context length tối đa cho Ollama trên Linux.
# Chạy: sudo ./setup-ollama-context.sh
#
# Cấu hình thực tế nằm trong ollama.service.override.conf cùng thư mục.

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$ROOT/ollama.service.override.conf"
DEST_DIR="/etc/systemd/system/ollama.service.d"
DEST="$DEST_DIR/override.conf"

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Cần chạy bằng sudo: sudo $0" >&2
  exit 1
fi

if [[ ! -f "$SRC" ]]; then
  echo "Không tìm thấy $SRC" >&2
  exit 1
fi

install -d -m 755 "$DEST_DIR"

if [[ -f "$DEST" ]]; then
  backup="$DEST.bak.$(date +%Y%m%d-%H%M%S)"
  cp -a "$DEST" "$backup"
  echo "Đã sao lưu cấu hình cũ: $backup"
fi

install -m 644 "$SRC" "$DEST"
systemctl daemon-reload
systemctl restart ollama

sleep 2

if ! systemctl is-active --quiet ollama; then
  echo "Ollama không khởi động được. Xem log:" >&2
  echo "  journalctl -u ollama -n 80 --no-pager" >&2
  exit 1
fi

echo
echo "Đã áp dụng cấu hình:"
systemctl show ollama -p Environment --no-pager \
  | tr ' ' '\n' \
  | grep -E 'OLLAMA_(CONTEXT_LENGTH|KV_CACHE_TYPE|FLASH_ATTENTION|NUM_PARALLEL|MAX_LOADED_MODELS)|LLAMA_ARG_FIT_TARGET' \
  | sort

echo
echo "Kiểm tra bằng:"
echo "  ollama run oamazonasgabriel/qwen2.5-coder.1.5b-mlx:f16-8gbGPU 'hi'"
echo "  ollama ps"
echo "  nvidia-smi --query-gpu=memory.total,memory.used,memory.free,memory.reserved --format=csv,noheader"
