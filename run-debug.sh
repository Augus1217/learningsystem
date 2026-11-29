#!/usr/bin/env bash
# 編譯 debug 版並直接執行（可獨立執行，不需要 dev server）
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"

cargo tauri build --debug --no-bundle
exec src-tauri/target/debug/learningsystem
