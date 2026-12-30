#!/usr/bin/env bash
# 在 Linux / macOS 上把源码打成 Windows 免安装包（不需要 Windows、不需要 wine）。
#
#   ./build/build-win.sh                      # 新版(Win10/11) 两个架构都打
#   ./build/build-win.sh x64                  # 只打 x64
#   EDITION=legacy ./build/build-win.sh x64   # 教学版(Win7 SP1/8.1/10/11)
#   EDITION=all    ./build/build-win.sh       # 两条线一起打
#
# 两条产品线，代码同一份，只换 Electron 运行时：
#   新版   Electron 45 —— 支持 Win10 1809+ / Win11，Chromium 与安全补丁跟得上
#   教学版 Electron 22 —— 最后一个支持 Win7/8 的大版本，同时兼容 Win10/11；
#                        给还在跑 Win7 的机房、教学演示用（Chromium 108，已 EOL）
#
# 产物：
#   dist/SeatDraw-<版本>-win-<架构>.zip           新版
#   dist/SeatDraw-<版本>-legacy-win7-<架构>.zip   教学版
#
# 可选环境变量：
#   EDITION           modern(默认) | legacy | all
#   ELECTRON_VERSION  覆盖 Electron 版本（默认 modern=45.7.0，legacy=22.3.27）
#   ELECTRON_MIRROR   默认 npmmirror；官方源为 https://github.com/electron/electron/releases/download/v
#
set -euo pipefail
cd "$(dirname "$0")/.."

VER="$(node -p "require('./package.json').version")"
MIRROR="${ELECTRON_MIRROR:-https://registry.npmmirror.com/-/binary/electron}"
TARGET="${1:-both}"
EDITION="${EDITION:-modern}"

APP_FILES=(main.js index.html menu.html preload.js preload-menu.js package.json pool.js)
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
  local ev="$1" arch="$2" name="electron-v${1}-win32-${2}.zip"
  local zip="$WORK/$name"
  if [ ! -f "$zip" ]; then
    echo "==> 下载 $name" >&2
    curl -fsSL -o "$zip.part" "$MIRROR/$ev/$name"
    mv "$zip.part" "$zip"
  fi
  # Electron 每个版本都发布 SHASUMS256.txt，先核对再用，防止镜像被投毒
  if [ ! -f "$WORK/SHASUMS256-$ev.txt" ]; then
    curl -fsSL -o "$WORK/SHASUMS256-$ev.txt" "$MIRROR/$ev/SHASUMS256.txt"
  fi
  local want
  want="$(grep -E " \*?$name\$" "$WORK/SHASUMS256-$ev.txt" | awk '{print $1}')"
  [ -n "$want" ] || { echo "SHASUMS256.txt 里找不到 $name" >&2; exit 1; }
  local got; got="$(sha256sum "$zip" | awk '{print $1}')"
  if [ "$want" != "$got" ]; then
    echo "校验失败：$name 期望 $want 实际 $got" >&2
    rm -f "$zip"; exit 1
  fi
  echo "    校验通过 ${got:0:16}…" >&2
  echo "$zip"
}

build_edition() {
  local ed="$1" arch="$2" ev desc suffix
  if [ "$ed" = legacy ]; then
    ev="${ELECTRON_VERSION:-22.3.27}"; desc='Seat Draw Widget (抽取座号 · 教学版 Win7/8/10)'; suffix='legacy-win7'
  else
    ev="${ELECTRON_VERSION:-45.7.0}";    desc='Seat Draw Widget (抽取座号)'; suffix='win'
  fi
  local zip dir out
  zip="$(fetch_electron "$ev" "$arch")"
  dir="$WORK/SeatDraw-$ed-win-$arch"
  rm -rf "$dir"; mkdir -p "$dir"
  echo "==> 组装 $ed / $arch (Electron $ev)" >&2
  unzip -q "$zip" -d "$dir"
  rm -f "$dir/resources/default_app.asar"
  mkdir -p "$dir/resources/app"
  ( cd . && cp "${APP_FILES[@]}" "$dir/resources/app/" )
  mv "$dir/electron.exe" "$dir/SeatDraw.exe"
  node build/patch-pe.mjs "$dir/SeatDraw.exe" build/icon.ico "$VER" "$desc"

  out="$DIST/SeatDraw-$VER-$suffix-$arch.zip"
  rm -f "$out"
  ( cd "$dir" && zip -q -r -9 "../../../$out" . )
  echo "==> $out  ($(du -h "$out" | awk '{print $1}'))" >&2
  sha256sum "$out" | awk '{print "    sha256 " $1}' >&2
}

run_target() {
  case "$TARGET" in
    x64)   build_edition "$1" x64 ;;
    arm64) build_edition "$1" arm64 ;;
    both)  build_edition "$1" x64; build_edition "$1" arm64 ;;
    *) echo "用法: $0 [x64|arm64|both]" >&2; exit 2 ;;
  esac
}

case "$EDITION" in
  modern) run_target modern ;;
  legacy) run_target legacy ;;
  # 教学版只出 x64：Win7/8 没有 ARM64 版本，Win10 ARM64 用新版即可
  all)    run_target modern; build_edition legacy x64 ;;
  *) echo "EDITION 只能是 modern / legacy / all" >&2; exit 2 ;;
esac

echo "完成。产物在 $DIST/"