# Ollama context tối đa trên Linux (RTX 3050 Ti Laptop 4 GB)

## Kết quả đã áp dụng

- Model: `oamazonasgabriel/qwen2.5-coder.1.5b-mlx:f16-8gbGPU`
- Context: **31744 token** (31k)
- Chạy: **100% GPU**
- VRAM đã dùng: **~3642 MiB**
- VRAM reserved: **~326 MiB**
- VRAM còn trống: **~129 MiB**
- Tổng ngân sách: **3968 MiB** = 4096 MiB - 128 MiB

Mốc 3.9 GB = 3993.6 MiB, nhưng để chừa đúng 128 MiB thì ngân sách thực tế là
`4096 - 128 = 3968 MiB` (3.875 GiB). Vì vậy chọn 3968 MiB là mốc an toàn hơn.

## File trong thư mục

- `ollama.service.override.conf` — toàn bộ setting thực tế.
- `setup-ollama-context.sh` — script cài setting vào systemd và restart Ollama.

## Cài đặt

```bash
sudo ./setup-ollama-context.sh
```

Script sẽ:

1. Sao lưu `override.conf` cũ.
2. Chép `ollama.service.override.conf` vào
   `/etc/systemd/system/ollama.service.d/override.conf`.
3. `systemctl daemon-reload`.
4. Restart Ollama.

## Kiểm tra

```bash
ollama run oamazonasgabriel/qwen2.5-coder.1.5b-mlx:f16-8gbGPU "hi"
ollama ps
nvidia-smi --query-gpu=memory.total,memory.used,memory.free,memory.reserved --format=csv,noheader
```

Kết quả mong đợi:

```text
... 100% GPU   CONTEXT 31744
4096 MiB, ~3642 MiB, ~129 MiB, ~326 MiB
```

## Vì sao không đặt 32768?

Model này hỗ trợ tối đa 32768 token. Khi thử 32768, VRAM còn trống chỉ còn
khoảng 111 MiB, thấp hơn mức 128 MiB yêu cầu. 31744 là mức cao nhất còn giữ
được khoảng 128 MiB trống và vẫn 100% GPU.

## Các setting quan trọng

```ini
Environment="LLAMA_ARG_FIT_TARGET=128"
Environment="OLLAMA_FLASH_ATTENTION=1"
Environment="OLLAMA_KV_CACHE_TYPE=q8_0"
Environment="OLLAMA_CONTEXT_LENGTH=31744"
Environment="OLLAMA_NUM_PARALLEL=1"
Environment="OLLAMA_MAX_LOADED_MODELS=1"
```

- `LLAMA_ARG_FIT_TARGET=128`: giữ 128 MiB VRAM trống.
- `OLLAMA_KV_CACHE_TYPE=q8_0`: giảm bộ nhớ KV cache, cho phép context lớn hơn.
- `OLLAMA_NUM_PARALLEL=1`: tránh KV cache bị nhân đôi.
- `OLLAMA_MAX_LOADED_MODELS=1`: tránh nhiều model cùng chiếm VRAM.

## Nếu dùng model khác

Context tối đa phụ thuộc kích thước model và kiến trúc. Với model khác, cần đo
lại. Có thể giảm `OLLAMA_CONTEXT_LENGTH` trong file override rồi chạy lại script.
Nếu model nhỏ hơn, có thể tăng; nếu model lớn hơn, phải giảm để tránh tràn VRAM.
