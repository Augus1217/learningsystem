#!/usr/bin/env bash
# 打包發行版（.deb / AppImage）。release 編譯較重，建議機器空閒時執行。
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"

command -v pdftotext >/dev/null || {
  echo "缺少 pdftotext，請先安裝 poppler-utils：sudo apt install poppler-utils"
  exit 1
}

echo "開始打包（release 編譯，可能需要幾分鐘）…"
cargo tauri build

echo
echo "打包完成，產物："
ls -lh src-tauri/target/release/bundle/deb/*.deb 2>/dev/null || true
ls -lh src-tauri/target/release/bundle/appimage/*.AppImage 2>/dev/null || true
