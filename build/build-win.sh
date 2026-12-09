#!/usr/bin/env bash
# 在 Linux / macOS 上把源码打成 Windows 免安装包（不需要 Windows、不需要 wine）。
#
#   ./build/build-win.sh            # 两个架构都打
#   ./build/build-win.sh x64        # 只打 x64
#   ./build/build-win.sh arm64      # 只打 arm64
#
# 产物：dist/SeatDraw-<版本>-win-<架构>.zip（解压即用，内含 SeatDraw.exe）
#
# 可选环境变量：
#   ELECTRON_VERSION  默认 22.3.27（Electron 22 是最后一个支持 Win7/8 的大版本）
#   ELECTRON_MIRROR   默认 npmmirror；官方源为 https://github.com/electron/electron/releases/download/v
#
set -euo pipefail
cd "$(dirname "$0")/.."

VER="$(node -p "require('./package.json').version")"
EV="${ELECTRON_VERSION:-22.3.27}"
MIRROR="${ELECTRON_MIRROR:-https://registry.npmmirror.com/-/binary/electron}"
TARGET="${1:-both}"

APP_FILES=(main.js index.html menu.html preload.js preload-menu.js package.json)
WORK="build/.work"
DIST="dist"

need() { command -v "$1" >/dev/null 2>&1 || { echo "缺少命令：$1" >&2; exit 1; }; }
need node; need unzip; need zip; need sha256sum

# 图标与版本信息靠纯 JS 的 resedit 改 PE 资源，避免依赖 wine/rcedit
if ! node -e "require.resolve('resedit')" >/dev/null 2>&1; then
  echo "==> 安装 resedit（仅构建期依赖，不进仓库）"
  npm install --no-save --no-audit --no-fund resedit@3.1.1 >/dev/null
fi

mkdir -p "$WORK" "$DIST"

fetch_electron() {
  local arch="$1" name="electron-v${EV}-win32-${1}.zip"
  local zip="$WORK/$name"
  if [ ! -f "$zip" ]; then
    echo "==> 下载 $name" >&2
    curl -fsSL -o "$zip.part" "$MIRROR/$EV/$name"
    mv "$zip.part" "$zip"
  fi
  # Electron 每个版本都发布 SHASUMS256.txt，先核对再用，防止镜像被投毒
  if [ ! -f "$WORK/SHASUMS256.txt" ]; then
    curl -fsSL -o "$WORK/SHASUMS256.txt" "$MIRROR/$EV/SHASUMS256.txt"
  fi
  local want
  want="$(grep -E " \*?$name\$" "$WORK/SHASUMS256.txt" | awk '{print $1}')"
  [ -n "$want" ] || { echo "SHASUMS256.txt 里找不到 $name" >&2; exit 1; }
  local got; got="$(sha256sum "$zip" | awk '{print $1}')"
  if [ "$want" != "$got" ]; then
    echo "校验失败：$name 期望 $want 实际 $got" >&2
    rm -f "$zip"; exit 1
  fi
  echo "    校验通过 ${got:0:16}…" >&2
  echo "$zip"
}

build_one() {
  local arch="$1" zip dir out
  zip="$(fetch_electron "$arch")"
  dir="$WORK/SeatDraw-win-$arch"
  rm -rf "$dir"; mkdir -p "$dir"
  echo "==> 组装 $arch" >&2
  unzip -q "$zip" -d "$dir"
  rm -f "$dir/resources/default_app.asar"
  mkdir -p "$dir/resources/app"
  ( cd . && cp "${APP_FILES[@]}" "$dir/resources/app/" )
  mv "$dir/electron.exe" "$dir/SeatDraw.exe"
  node build/patch-pe.mjs "$dir/SeatDraw.exe" build/icon.ico "$VER"

  out="$DIST/SeatDraw-$VER-win-$arch.zip"
  rm -f "$out"
  ( cd "$dir" && zip -q -r -9 "../../../$out" . )
  echo "==> $out  ($(du -h "$out" | awk '{print $1}'))" >&2
  sha256sum "$out" | awk '{print "    sha256 " $1}' >&2
}

case "$TARGET" in
  x64)   build_one x64 ;;
  arm64) build_one arm64 ;;
  both)  build_one x64; build_one arm64 ;;
  *) echo "用法: $0 [x64|arm64|both]" >&2; exit 2 ;;
esac

echo "完成。产物在 $DIST/"