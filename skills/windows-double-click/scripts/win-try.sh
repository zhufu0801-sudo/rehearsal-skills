#!/bin/bash
# 在 Linux 上模拟 Windows，把双击用的文件真的跑一遍（Wine 10 ＋ Windows 版 Node ＋ PowerShell）。
#
#   bash win-try.sh setup                               第一次准备，约 3 分钟，之后不用
#   bash win-try.sh run <文件夹> <里面的 .bat> [选项]     中文版和日文版各双击一次，约半分钟
#   bash win-try.sh stop
#
#   --url http://127.0.0.1:8701/   看网页有没有开起来
#   --sec 15                       每次最多看几秒。停在「按任意键」或窗口关了就提早结束（有 --url、--twice 时看满）
#   --twice                        开着的时候再双击一次
#   --no-node                      再试一次电脑上没有 Node 的时候
#   --lang ja|zh|both              只试一种 Windows
#   --keys "字"                    窗口里要打的字
#   --ps-keys "字"                 PowerShell 问话时答的字，几个就用 \n 隔开
#   --env 名=值                    环境变量，可以写几次
#
# 会列出：画面上的字、网页有没有答、浏览器被叫去开哪个网址、窗口有没有停住、多了和少了哪些文件。
# 文件夹会复制到「C:\users\root\OneDrive\デスクトップ\テスト 测试 (1)\」（有日文、中文、空格、括号），原来的不动。
#
# 要 root，会装 debootstrap 和 mingw，所以只在用完就扔的容器里用。模拟系统放在 ~/.cache/win-try（约 2 GB），
# 换地方用环境变量 WIN_ROOT。
# 试不到：蓝色的 SmartScreen 警告、杀毒软件、公司的组策略、真的 Excel、窗口和对话框、在 zip 里直接双击。
# PowerShell 用 7 照 5.1 的编码脾气跑，跑通了仍不等于 5.1 跑通，写法另用 win-check.py --ps 查。
# 这里分大小写，.PDF 和 .pdf 会当成两个。
set -u
here=$(cd "$(dirname "$0")" && pwd)
root=${WIN_ROOT:-${XDG_CACHE_HOME:-$HOME/.cache}/win-try}
drive=$root/w/pfx/drive_c
desktop='OneDrive/デスクトップ/テスト 测试 (1)'
wineserver=/usr/lib/x86_64-linux-gnu/wine/wineserver
stopped='按任意键|何かキーを押し|続行するには|press any key'

fail() {
  echo "$*" >&2
  exit 1
}

usage() { sed -n '2,17s/^# \{0,1\}//p' "$0"; }

# 在模拟系统里跑一句
inside() {
  # shellcheck disable=SC2016
  unshare -m bash -c '
    root=$1; shift
    mount --bind /proc "$root/proc"
    mount --bind /dev "$root/dev"
    mount --bind /dev/pts "$root/dev/pts" 2>/dev/null
    mkdir -p "$root/run/user/0"
    chmod 700 "$root/run/user/0"
    exec chroot "$root" "$@"' _ "$root" "$@"
}

# ---- 准备 ----

install_system() {
  local log=$root.log
  command -v debootstrap >/dev/null || (apt-get update -qq && apt-get install -y -qq debootstrap) >"$log" 2>&1
  [ -e /usr/share/debootstrap/scripts/resolute ] || ln -s gutsy /usr/share/debootstrap/scripts/resolute
  echo '1/4 准备系统（约 1 分钟）'
  debootstrap --variant=minbase --components=main,universe resolute "$root" http://archive.ubuntu.com/ubuntu >>"$log" 2>&1 ||
    fail "$(tail -3 "$log")"
  cp /etc/resolv.conf "$root/etc/"
  cp /etc/apt/apt.conf.d/*prox* "$root/etc/apt/apt.conf.d/" 2>/dev/null
  echo '2/4 装 Wine（约 1 分钟）'
  inside bash -c '
    export DEBIAN_FRONTEND=noninteractive
    echo "deb http://archive.ubuntu.com/ubuntu resolute main universe" > /etc/apt/sources.list
    apt-get update -qq
    apt-get install -y -qq --no-install-recommends wine64 wine locales bsdutils
    locale-gen ja_JP.UTF-8 zh_CN.UTF-8' >>"$log" 2>&1 || fail "$(tail -3 "$log")"
  echo '127.0.0.1 localhost' >"$root/etc/hosts"
  touch "$root/ok"
}

install_node() {
  local version sum zip
  zip=$(mktemp)
  version=$(curl -s -m 30 https://nodejs.org/dist/index.json |
    python3 -I -c 'import json, sys; print(next(v["version"] for v in json.load(sys.stdin) if v["lts"]))')
  curl -s -m 200 -o "$zip" "https://nodejs.org/dist/$version/node-$version-win-x64.zip"
  sum=$(curl -s -m 30 "https://nodejs.org/dist/$version/SHASUMS256.txt" | grep " node-$version-win-x64.zip$" | cut -d' ' -f1)
  [ -n "$sum" ] && echo "$sum  $zip" | sha256sum -c --quiet || fail 'Node 下载不完整'
  python3 -I -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])' "$zip" "$root/w/node"
  rm -f "$zip"
}

# Wine 自带的 where、powershell、tar 是空壳，换成自己编译的替身
install_stand_ins() {
  local gcc=x86_64-w64-mingw32-gcc system=$drive/windows/system32
  command -v $gcc >/dev/null || (apt-get update -qq && apt-get install -y -qq gcc-mingw-w64-x86-64-win32) >/dev/null 2>&1
  command -v $gcc >/dev/null || fail '装不上 mingw（编译 Windows 程序用的）'
  mkdir -p "$system/WindowsPowerShell/v1.0" "$root/w/ps"
  $gcc -O2 -s -municode -o "$system/where.exe" "$here/windows/where.c" &&
    $gcc -O2 -s -municode -o "$system/tar.exe" "$here/windows/powershell.c" &&
    cp "$system/tar.exe" "$system/WindowsPowerShell/v1.0/powershell.exe" || fail '替身没编译成'
}

setup() {
  [ "$(id -u)" = 0 ] || fail '要用 root 跑'
  mkdir -p "$(dirname "$root")"
  [ -e "$root/ok" ] || install_system
  mkdir -p "$root/w/pfx" "$root/w/node"
  if ! ls "$root"/w/node/*/node.exe >/dev/null 2>&1; then
    echo '3/4 下载 Windows 版 Node'
    install_node
  fi
  # 浏览器的替身：只记下要打开的网址
  printf '#!/bin/sh\nprintf "%%s\\n" "$*" >> /w/opened.txt\n' >"$root/w/browser.sh"
  chmod +x "$root/w/browser.sh"
  cat >"$root/w/env.sh" <<'ENV'
export HOME=/root USER=root XDG_RUNTIME_DIR=/run/user/0 TERM=xterm
export WINEPREFIX=/w/pfx WINEDEBUG=-all WINEDLLOVERRIDES='mscoree,mshtml='
ENV
  if [ ! -e "$drive/windows/system32/cmd.exe" ]; then
    echo '4/4 准备 Windows 的文件夹'
    inside bash -c ". /w/env.sh
      timeout 100 wineboot -i
      wine reg add 'HKCU\Software\Wine\WineBrowser' /v Browsers /t REG_SZ /d /w/browser.sh /f
      for kind in .html .htm .pdf .png .jpg .mp4; do wine reg add \"HKCR\\\\\$kind\" /ve /d w_open /f; done
      wine reg add 'HKCR\w_open\shell\open\command' /ve /d 'C:\windows\system32\winebrowser.exe \"%1\"' /f
      $wineserver -k" >/dev/null 2>&1
  fi
  install_stand_ins
  touch "$root/ready"
  echo "准备好了：$(ls "$root/w/node" | head -1)，Wine $(inside wine --version 2>/dev/null | tail -1)"
}

# ---- 双击一次 ----

# 停在「按任意键」或窗口已经关了，就不用再等。要打的字先打完
stop_when_done() {
  local file=$1 count
  count=$(printf '%s' "$keys" | grep -c '')
  sleep $((count + 3))
  until tail -c 300 "$file" | grep -qiE "$stopped|^\[WINDOW-CLOSED\]"; do sleep 0.5; done
  sleep 1
  stop
  : >"$root/w/enough"
}

# 用法：double_click <记录的名字> <语言> <秒> <Windows 路径> <yes|no 有没有 Node> [early 提早结束]
double_click() {
  local name=$1 locale=$2 seconds=$3 target=$4 has_node=$5 early=${6:-} bridge='' watcher='' node_path codepage
  local raw=$root/w/raw-$1.txt
  node_path='Z:\w\node\'$(ls "$root/w/node" | head -1)
  [ "$has_node" = no ] && node_path='C:\none'
  [ "$locale" = ja_JP.UTF-8 ] && codepage=932 || codepage=936
  rm -f "$root"/w/ps/*
  if [ -x /usr/bin/pwsh ]; then
    python3 -I "$here/windows/bridge.py" "$root" $codepage "$ps_keys" &
    bridge=$!
  fi
  printf '%s' "$keys" >"$root/w/keys.txt"
  printf '%s\n' "${variables[@]:-}" >"$root/w/envs.txt"
  # 在资源管理器里双击时，当前文件夹就是那个文件所在的地方
  printf '@echo off\r\ncd /d "%%WD%%"\r\ncall "%%WT%%"\r\necho [WINDOW-CLOSED] %%errorlevel%%\r\n' >"$drive/go-$name.bat"
  : >"$raw"
  rm -f "$root/w/enough"
  if [ -n "$early" ]; then
    stop_when_done "$raw" &
    watcher=$!
  fi
  # 窗口关掉以后也等到时间，看后台的程序还在不在
  inside bash -c '
    . /w/env.sh
    export LC_ALL=$1 LANG=$1 WINEPATH=$3 WT=$4 WD=${4%\\*}
    while IFS= read -r line; do [ -n "$line" ] && export "$line"; done < /w/envs.txt
    (
      sleep 2
      while IFS= read -r line || [ -n "$line" ]; do printf "%s\r" "$line"; sleep 1; done < /w/keys.txt
      for ((i = 0; i < $2; i++)); do
        [ -e /w/enough ] && break
        sleep 1
      done
    ) | script -qc "timeout $2 wine cmd /c \"C:\\\\go-$5.bat\"" /dev/null' \
    _ "$locale" "$seconds" "$node_path" "$target" "$name" >"$raw" 2>&1
  sed 's/\x1b\[[?0-9;]*[a-zA-Z]//g; s/\x1b\][^\x07]*\x07//g; s/\r//g' "$raw" >"$root/w/out-$name.txt"
  if [ -n "$watcher" ]; then
    kill "$watcher" 2>/dev/null
    wait "$watcher" 2>/dev/null
  fi
  if [ -n "$bridge" ]; then
    kill "$bridge"
    wait "$bridge" 2>/dev/null
  fi
  return 0
}

show() {
  local file=$root/w/out-$1.txt
  echo "── $2"
  grep -v '^\[WINDOW-CLOSED\]' "$file" | sed '/^$/d' | head -n "${LINES_MAX:-14}" | cut -c1-200 | sed 's/^/   /'
  if grep -q '^\[WINDOW-CLOSED\]' "$file"; then
    if grep -qiE "$stopped" "$file"; then
      echo '   ▸ 窗口会自己关掉'
    else
      echo '   ▸ 窗口会自己关掉，中间没有停过：最后的字用户来不及看'
    fi
  elif tail -c 200 "$file" | grep -qiE "$stopped"; then
    echo '   ▸ 停在「按任意键」'
  else
    echo '   ▸ 到时间还开着（一直在运行，或在等人输入）'
  fi
}

answer_of() { curl -s -o /dev/null -m 2 -w '%{http_code}' "$1"; }

list_files() { (cd "$1" && find . -type f | sort); }

# ---- 两种语言各试一遍 ----

run() {
  [ $# -ge 2 ] || { usage; exit 1; }
  local source=$1 batch=$2
  shift 2
  url='' keys='' ps_keys='' variables=()
  local seconds=15 twice='' no_node='' languages='zh ja'
  while [ $# -gt 0 ]; do
    case $1 in
      --url) url=$2; shift ;;
      --sec) seconds=$2; shift ;;
      --twice) twice=1 ;;
      --no-node) no_node=1 ;;
      --lang) [ "$2" = both ] || languages=$2; shift ;;
      --keys) keys=$2; shift ;;
      --ps-keys) ps_keys=$2; shift ;;
      --env) variables+=("$2"); shift ;;
      *) fail "不认识 $1" ;;
    esac
    shift
  done
  [ -f "$source/$batch" ] || fail "没有 $source/$batch"
  [ -e "$root/ready" ] || setup
  if [ ! -x /usr/bin/pwsh ] && grep -qri powershell --include='*.bat' --include='*.cmd' "$source"; then
    python3 -I "$here/win-check.py" --install-ps
  fi
  if [ -n "$url" ] && curl -s -o /dev/null -m 2 "$url"; then
    fail "$url 现在就有程序在答，先换一个端口（--env PORT=…）"
  fi

  local folder copy target before language
  folder=$(basename "$(cd "$source" && pwd)")
  copy=$drive/users/root/$desktop/$folder
  target="C:\\users\\root\\$(printf '%s' "$desktop/$folder/$batch" | tr / '\\')"
  before=$(mktemp)
  for language in $languages; do
    try_language "$language"
  done
  rm -f "$before"
  if [ -n "$no_node" ]; then
    double_click c zh_CN.UTF-8 6 "$target" no early
    echo
    show c '电脑上没有 Node 时'
  fi
  stop
  echo
  echo "副本在 $copy"
}

# 用 run 里的变量
try_language() {
  local locale=zh_CN.UTF-8 title='中文 Windows（936）' answer='' window i
  [ "$1" = ja ] && locale=ja_JP.UTF-8 title='日文 Windows（932）'
  rm -rf "$copy"
  mkdir -p "$copy"
  (cd "$source" && tar cf - --exclude='*.zip' --exclude='.git' .) | tar xf - -C "$copy"
  list_files "$copy" >"$before"
  : >"$root/w/opened.txt"

  local early=''
  [ -n "$url$twice" ] || early=early
  double_click a $locale "$seconds" "$target" yes $early &
  window=$!
  if [ -n "$url" ]; then
    for ((i = 0; i < seconds - 2; i++)); do
      sleep 1
      answer=$(answer_of "$url") && [ "$answer" != 000 ] && break
    done
  fi
  if [ -n "$twice" ]; then
    [ -n "$url" ] || sleep 5
    double_click b $locale 7 "$target" yes
  fi
  wait $window

  echo
  echo "■ $title"
  show a "双击 $batch"
  if [ -n "$url" ]; then
    if [ -n "$answer" ] && [ "$answer" != 000 ]; then
      echo "   ▸ $url 有回答（$answer）"
    else
      echo "   ▸ $url 没有回答"
    fi
  fi
  [ -n "$twice" ] && show b '开着的时候再双击一次'
  sed 's/^/   ▸ 打开浏览器：/' "$root/w/opened.txt"
  list_files "$copy" | comm -3 "$before" - |
    awk -F'\t' '{ print (NF > 1 ? "   ▸ 多了 " $2 : "   ▸ 少了 " $1) }' | sort -r | head -n "${FILES_MAX:-24}"
}

stop() { inside bash -c ". /w/env.sh; $wineserver -k" 2>/dev/null; }

case ${1:-} in
  setup) setup ;;
  run) shift; run "$@" ;;
  stop) stop ;;
  *) usage ;;
esac
