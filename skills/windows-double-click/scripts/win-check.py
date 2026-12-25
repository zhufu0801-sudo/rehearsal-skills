#!/usr/bin/env python3
"""查给 Windows 用的文件：双击用的 .bat / .cmd、.ps1，和整个文件夹的文件名。几秒，不用 Windows。

    python3 -I win-check.py <文件或文件夹>… [--ps]

    --ps   装上 PowerShell，把 .ps1 照日文、中文 Windows 的读法各解析一次

真的双击一遍用 win-try.sh。
依据（2026-12 查过微软的文档）：PowerShell 5.1 把没有 BOM 的 .ps1 当成本机编码读；
wmic 已从 Windows 11 拿掉；VBScript 从 2027 年的 Windows 11 起默认关掉。
"""

import gzip
import hashlib
import os
import re
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

BOM_UTF8 = b"\xef\xbb\xbf"
BOM_UTF16 = (b"\xff\xfe", b"\xfe\xff")
NOT_ASCII = re.compile(r"[^\x00-\x7f]")
RESERVED = re.compile(r"(?i)^(con|prn|aux|nul|com\d|lpt\d)(\.|$)")
LEVELS = {"错": 0, "改": 1, "看": 2}

found = []


def add(level, path, line, message):
    found.append((level, path, line, message))


# ---- 文字编码 ----


def decode(data):
    for encoding in ("utf-8-sig", "cp932", "gb18030"):
        try:
            return data.decode(encoding), encoding
        except UnicodeDecodeError:
            pass
    return data.decode("latin-1"), "?"


def read_as_ansi(data, codepage):
    """照 Windows 的读法：前半个字节一定连着后一个字节一起吃掉，所以后面的引号会不见。"""
    out = []
    i = 0
    while i < len(data):
        c = data[i]
        lead = (0x81 <= c <= 0x9F or 0xE0 <= c <= 0xFC) if codepage == "cp932" else 0x81 <= c <= 0xFE
        piece = data[i : i + 2] if lead and i + 1 < len(data) else data[i : i + 1]
        try:
            out.append(piece.decode(codepage))
        except UnicodeDecodeError:
            out.append("?")
        i += len(piece)
    return "".join(out)


def split_lines(text):
    return re.split(r"\r\n|\n|\r", text)


# ---- .bat / .cmd ----

# (级别, 正则, 说明)：一行里出现就报
BATCH_LINES = [
    (
        "错",
        r"(?i)\bwmic\b",
        "wmic 已经从 Windows 11 拿掉（24H2／25H2 是 2026-08 起，26H1 是 2026-09 起）。用 powershell 的 Get-CimInstance",
    ),
    (
        "改",
        r"(?i)\.vbs\b|\b[cw]script\b|\bmshta\b",
        "VBScript 从 2027 年的 Windows 11 起默认关掉，以后会拿掉。换成 .ps1",
    ),
    (
        "看",
        r"(?i)\b(rd|rmdir)\s+/s|\bdel\s+(/\w\s+)*/s|\bformat\s+\w:",
        "会整个删掉：变量是空的时候会删到哪里？先判断，再删",
    ),
    ("错", r"(?i)\bsetx\s+path\b", "setx PATH 会把超过 1024 个字的部分切掉，弄坏那台电脑"),
    (
        "看",
        r'(?i)net\s+session|reg\s+add\s+"?HKLM|\bsc\s+create|netsh\s',
        "要管理员权限：普通员工的电脑会失败",
    ),
    ("看", r"(?i)\b[C-Z]:\\(?!windows|program)", "写死了路径，只有这台电脑能用"),
    (
        "错",
        r'(?i)(api_?key|token|password|passwd|secret)\s*=\s*[^\s%"]{8,}|\bsk-[\w-]{12,}',
        "像是把密钥或密码写在文件里",
    ),
]
RUNS_FILE_NEXT_DOOR = re.compile(
    r"(?i)\b(node|python|py|powershell|call|start)\b[^\r\n]*?"
    r'\s"?(?!%|https?:|[A-Z]:)[\w.\-\\]+\.(js|cjs|mjs|py|ps1|bat|cmd|html|exe)\b'
)


def check_batch(path, data):
    text, encoding = decode(data)
    lines = split_lines(text)
    batch_encoding(path, data, text, encoding, lines)

    delayed = bool(re.search(r"enabledelayedexpansion", text, re.I))
    changes_folder = False
    code = [i for i, line in enumerate(lines) if line.strip() and not re.match(r"(?i)\s*(@?rem\b|::|@?echo off)", line)]
    # 每进一层括号，记下这层里 set 过的变量
    blocks = [set()]
    for i, line in enumerate(lines):
        if not line.strip() or re.match(r"(?i)@?rem\b|::", line.strip()):
            continue
        no = i + 1
        # 引号里的字换成 x，免得把文件名里的符号当成命令
        bare = re.sub(r'"[^"]*"', lambda m: '"' + "x" * (len(m[0]) - 2) + '"', line)
        if re.search(r'(?i)\b(cd\s+/d|pushd)\s+"?%~dp0', line):
            changes_folder = True
        batch_commands(path, no, bare, is_last=i == code[-1] if code else True)
        batch_line(path, no, line)
        if len(blocks) > 1:
            batch_in_block(path, no, line, bare, blocks[-1], delayed)
        opened = bare.count("(") - bare.count("^(")
        closed = bare.count(")") - bare.count("^)")
        plain_echo = re.match(r"(?i)\s*@?echo\b", bare)
        if not plain_echo or (len(blocks) == 1 and re.search(r"(?i)^\s*(if|for)\b", bare)):
            blocks += [set() for _ in range(max(0, opened - closed))]
            for _ in range(max(0, closed - opened)):
                if len(blocks) > 1:
                    blocks.pop()

    if not changes_folder and RUNS_FILE_NEXT_DOOR.search(text):
        add("改", path, 0, '没有 cd /d "%~dp0"：用管理员身份打开，或从别处叫它，会找不到旁边的文件')
    if not re.search(r"(?i)\b(pause|timeout\s|choice\s|set\s+/p)", text):
        add("改", path, 0, "没有 pause：出错时窗口一闪就没了，用户看不到原因")
    for program in ("node", "python", "py"):
        uses = re.search(rf"(?im)^\s*@?(call\s+)?{program}\s", text)
        checks = re.search(rf"(?i)where\s+{program}\b|{program}\s+(-v|--version)", text)
        if uses and not checks:
            add("改", path, 0, f"用到 {program}，没先看电脑上有没有装：没装时要说清楚去哪装")


def batch_encoding(path, data, text, encoding, lines):
    if data[:3] == BOM_UTF8:
        add("错", path, 1, "开头有 BOM：第一行会报「不是内部或外部命令」。存成没有 BOM 的")
    only_lf = data.count(b"\n") - data.count(b"\r\n")
    if only_lf:
        jumps = re.search(r"(?im)^\s*(:\w|goto|call\s+:)", text)
        add("错" if jumps else "改", path, 0, f"换行是 LF（{only_lf} 行）：cmd 会跳错行、漏字。存成 CRLF")
    first = next((i for i, line in enumerate(lines) if NOT_ASCII.search(line)), None)
    if first is None:
        return
    if encoding == "utf-8-sig":
        chcp = next((i for i, line in enumerate(lines) if re.search(r"chcp\s+65001", line, re.I)), None)
        if chcp is not None and chcp < first:
            level, why = "改", "前面有 chcp 65001，多半能显示，但长一点的文件 cmd 会读错位置。"
        else:
            level, why = "错", "没有先 chcp 65001，会变乱码。"
        add(
            level,
            path,
            first + 1,
            f"里面有中文或日文：{why}最稳的是 .bat 只写英文，要显示的字放到 .js／.ps1 里",
        )
    else:
        if encoding == "cp932":
            level, where = "看", "日文 Windows 上能显示，中文 Windows 上是乱码。只给日文 Windows 的人就不用改"
        else:
            level, where = "改", "只有同一种语言的 Windows 能看"
        add(level, path, first + 1, f"用 {encoding} 存的：{where}")


def batch_commands(path, no, bare, is_last):
    commands = [c.strip().lstrip("@(").strip() for c in re.split(r"&&|\|\||[&|(]|\bdo\b", bare)]
    for command in commands:
        m = re.match(r"(?i)(npm|npx|yarn|pnpm|tsc|vite|code|[\w.\-]+\.(?:bat|cmd))\b", command)
        if m and not is_last:
            add("错", path, no, f"{m[1]} 本身是批处理，前面不写 call 的话，跑完它就结束，后面的行都不执行")
        if re.match(r"(?i)cd\s+(?!/d)[^\s]", command) and not re.match(r"(?i)cd\s+\.\.?", command):
            add("改", path, no, "cd 没有 /d：换不了盘（C: → D:）")


def batch_line(path, no, line):
    m = re.search(r'(?i)\bstart\s+(?:/\w+\s+)*("[^"]*")\s*$', line)
    if m and len(m[1]) > 2:
        add(
            "错",
            path,
            no,
            f'start 的第一个引号是窗口标题：start {m[1]} 只会开一个空窗口。写成 start "" {m[1]}',
        )
    if re.search(r'"[^"]*%~dp0"', line) and not re.search(r"(?i)\b(cd|pushd|set)\b", line):
        add("改", path, no, '"%~dp0" 末尾是反斜杠，会把后面的引号吃掉。写成 "%~dp0."')
    if re.search(r"%[0-9A-Fa-f]{2}(?![%\w]*%)", line) and re.search(r"https?://", line):
        add("错", path, no, "网址里的 % 在 .bat 里要写两个（%%20）")
    if re.search(r'https?://[^\s"]*&', re.sub(r'"[^"]*"', "", line)):
        add("错", path, no, "网址里有 &，没加引号会被切断")
    if re.search(r"(?i)\bpowershell(\.exe)?\b", line):
        if re.search(r"(?i)-f(ile)?\b|\.ps1", line) and not re.search(r"(?i)-ex\w*\s+bypass", line):
            add("错", path, no, "没写 -ExecutionPolicy Bypass：一般电脑默认不让跑 .ps1")
        if not re.search(r"(?i)-nop\w*", line):
            add("看", path, no, "建议加 -NoProfile：不受那台电脑个人设置影响，也快")
    for level, pattern, message in BATCH_LINES:
        if re.search(pattern, line):
            add(level, path, no, message)


def batch_in_block(path, no, line, bare, changed, delayed):
    """括号里面：变量在进括号时就已经换成旧值了。"""
    for name in re.findall(r"%(\w+)%", line):
        errorlevel = name.lower() == "errorlevel"
        if name.lower() in changed or errorlevel:
            fix = f"用 !{name}!" if delayed else f"开头加 setlocal enabledelayedexpansion，写成 !{name}!"
            also = "，或 if errorlevel 1" if errorlevel else ""
            add("错", path, no, f"括号里的 %{name}% 在进括号时就已经换好了，拿到的是旧值。{fix}{also}")
    m = re.search(r'(?i)\becho\b[^"]*?[^\^(]\)\s*\S', re.sub(r"\^\)", "", bare))
    if m and "(" in m[0]:
        add("改", path, no, "括号里面 echo 的字带 )，会提前结束这个括号。写成 ^)")
    changed.update(v.lower() for v in re.findall(r'(?i)\bset\s+"?(\w+)=', line))


# ---- .ps1 ----

FILE_COMMANDS = r"(?i)\b(Rename-Item|Move-Item|Copy-Item|Remove-Item|Get-Item|Test-Path|Get-Content|Get-ChildItem)\b"

# (级别, 要有, 不能有, 说明)
POWERSHELL_LINES = [
    (
        "错",
        r'\?\?=?|\?\.\w|(?<![\w"])\S+\s+\?\s+\S+\s+:\s+\S',
        r"\|\s*\?\s|\|\s*%",
        "像是 PowerShell 7 才有的写法（?? ／ ?. ／ 条件 ? 甲 : 乙）",
    ),
    ("错", r"&&|\|\|", None, "&& 和 || 是 PowerShell 7 才有的，自带的 5.1 会报错"),
    (
        "错",
        r"(?i)utf8NoBOM|-AsHashtable|-AsByteStream|ForEach-Object\s+-Parallel|\$IsWindows|Test-Json|Get-Error\b",
        None,
        "自带的 5.1 没有这个参数或变量",
    ),
    (
        "错",
        r"(?i)Export-Csv",
        r"(?i)-Enc",
        "Export-Csv 没写 -Encoding：5.1 默认是 ASCII，日文全变成 ?。写 -Encoding UTF8（带 BOM，Excel 能直接打开）",
    ),
    ("改", r"(?i)Export-Csv", r"(?i)-NoType", "加 -NoTypeInformation：5.1 会在第一行多写一行 #TYPE"),
    (
        "看",
        r"(?i)(Out-File|Set-Content|Add-Content)\b",
        r"(?i)-Enc",
        "没写 -Encoding：5.1 的 Out-File 是 UTF-16，Set-Content 是本机编码",
    ),
    ("看", r"(?<![\w\-])\d?>{1,2}\s*[^&\s$]", r"(?i)\$null|function|=>|<#|#>", "用 > 写文件：5.1 写出来是 UTF-16"),
    (
        "看",
        r"(?i)Get-Content\b",
        r"(?i)-Enc",
        "Get-Content 没写 -Encoding：5.1 把没有 BOM 的文件当本机编码读",
    ),
    ("看", r"(?i)Remove-Item\b.*-Recurse", None, "会整个删掉：变量是空的时候会删到哪里？"),
]


def check_powershell(path, data):
    has_bom = data[:3] == BOM_UTF8 or data[:2] in BOM_UTF16
    text = data.decode("utf-16") if data[:2] in BOM_UTF16 else decode(data)[0]
    lines = split_lines(text)
    first = next((i + 1 for i, line in enumerate(lines) if NOT_ASCII.search(line)), None)
    if first and not has_bom:
        add(
            "错",
            path,
            first,
            "有中文或日文，但没有 BOM：Windows 自带的 PowerShell 5.1 会当成本机编码读，字变乱码，"
            "常常整个跑不起来。存成「带 BOM 的 UTF-8」",
        )
    for i, line in enumerate(lines):
        if line.strip().startswith("#"):
            continue
        bare = re.sub(r"'[^']*'|\"[^\"]*\"", '""', line)
        for level, wanted, unwanted, message in POWERSHELL_LINES:
            if re.search(wanted, bare) and not (unwanted and re.search(unwanted, bare)):
                add(level, path, i + 1, message)
        safe = r"(?i)-LiteralPath|\|\s*(Rename|Move|Copy|Remove)-Item|\$PSScriptRoot|\$env:"
        if re.search(FILE_COMMANDS, bare) and "$" in bare and not re.search(safe, bare):
            add("看", path, i + 1, "文件名带 [ ] 时会找不到（被当成通配符）。换成 -LiteralPath")
    if not re.search(r"(?i)\bcatch\b|\btrap\b|ErrorActionPreference", text):
        add("改", path, 0, "没有处理出错：一个文件失败时，后面会怎样、用户看得到吗")
    if not started_by_batch(path):
        add("改", path, 0, "双击 .ps1 只会用记事本打开。旁边放一个 .bat 来叫它")


def started_by_batch(path):
    folder = os.path.dirname(os.path.abspath(path))
    for place in (folder, os.path.dirname(folder)):
        for name in os.listdir(place):
            near = os.path.join(place, name)
            if os.path.splitext(name)[1].lower() in (".bat", ".cmd") and os.path.isfile(near):
                with open(near, "rb") as f:
                    if os.path.basename(path).lower() in decode(f.read())[0].lower():
                        return True
    return False


def find_powershell():
    """找 PowerShell 7；没有就从微软的仓库装一个（校验过再装）。"""
    for path in ("/usr/bin/pwsh", "/opt/microsoft/powershell/7/pwsh"):
        if os.path.exists(path):
            return path
    base = "https://packages.microsoft.com/ubuntu/24.04/prod/"
    try:
        index = urllib.request.urlopen(base + "dists/noble/main/binary-amd64/Packages.gz", timeout=60).read()
        entries = gzip.decompress(index).decode().split("\n\n")
        entry = [e for e in entries if e.startswith("Package: powershell\n")][-1]
        package = urllib.request.urlopen(base + re.search(r"Filename: (.*)", entry)[1], timeout=200).read()
        if hashlib.sha256(package).hexdigest() != re.search(r"SHA256: (.*)", entry)[1]:
            raise ValueError("下载的文件校验不对")
        with tempfile.TemporaryDirectory() as folder:
            deb = os.path.join(folder, "pwsh.deb")
            with open(deb, "wb") as f:
                f.write(package)
            subprocess.run(["dpkg", "--force-depends", "-i", deb], capture_output=True)
        return "/usr/bin/pwsh"
    except Exception as e:
        print("PowerShell 装不上：", str(e)[:120])
        return None


def parse_like_windows(scripts):
    pwsh = find_powershell()
    if not pwsh:
        return
    for path, data in scripts:
        utf16 = data[:2] in BOM_UTF16
        text = data.decode("utf-16") if utf16 else decode(data)[0]
        ways = [("照原样", text)]
        if data[:3] != BOM_UTF8 and not utf16 and NOT_ASCII.search(text):
            ways.append(("日文 Windows", read_as_ansi(data, "cp932")))
            ways.append(("中文 Windows", read_as_ansi(data, "gbk")))
        for way, source in ways:
            for line, message in syntax_errors(pwsh, source):
                add("错", path, line, f"{way}读这个文件时语法不通：{message[:110]}")


def syntax_errors(pwsh, source):
    with tempfile.TemporaryDirectory() as folder:
        copy = os.path.join(folder, "script.txt")
        with open(copy, "w", encoding="utf-8", newline="") as f:
            f.write(source)
        command = (
            "$errors = $null; $tokens = $null;"
            f"$text = [IO.File]::ReadAllText('{copy}');"
            "[void][System.Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errors);"
            '$errors | Select-Object -First 2 | ForEach-Object { "$($_.Extent.StartLineNumber)`t$($_.Message)" }'
        )
        env = {**os.environ, "NO_COLOR": "1", "POWERSHELL_TELEMETRY_OPTOUT": "1"}
        run = subprocess.run(
            [pwsh, "-NoProfile", "-NonInteractive", "-Command", command], capture_output=True, text=True, env=env
        )
    for row in run.stdout.strip().splitlines():
        line, _, message = row.partition("\t")
        yield (int(line) if line.isdigit() else 0), message


# ---- 文件名和压缩包 ----


def check_names(names):
    seen = {}
    for name in names:
        for part in name.split("/"):
            if re.search(r'[<>:"|?*\\]', part) or part != part.rstrip(" ."):
                add("错", name, 0, "文件名里有 Windows 不允许的字符，或以空格、点结尾")
            if RESERVED.match(part):
                add("错", name, 0, "Windows 不能用这个名字")
        other = seen.setdefault(name.lower(), name)
        if other != name:
            add("错", name, 0, f"和 {other} 只差大小写，Windows 上会互相覆盖")
        if len(name) > 150:
            add("看", name, 0, f"路径有 {len(name)} 个字：放进桌面文件夹后可能超过 260")


def check_zip(path):
    try:
        items = zipfile.ZipFile(path).infolist()
    except zipfile.BadZipFile:
        add("错", path, 0, "压缩包坏了")
        return
    if any(not (item.flag_bits & 0x800) and NOT_ASCII.search(item.filename) for item in items):
        add("改", path, 0, "压缩包里的文件名没标 UTF-8，解压后可能乱码")
    batch = [item.filename for item in items if item.filename.lower().endswith(".bat")]
    if batch:
        add(
            "看",
            path,
            0,
            f"里面有 {batch[0]}：有人会不解压直接双击。开头判断一下旁边的文件在不在，不在就说「先解压」",
        )


# ---- 开始 ----


def list_files(target):
    files = []
    for folder, folders, names in os.walk(target):
        folders[:] = [f for f in folders if f not in ("node_modules", ".git")]
        files += [os.path.join(folder, name) for name in names]
    return files


def main():
    targets = [a for a in sys.argv[1:] if not a.startswith("--")]
    if "--install-ps" in sys.argv:
        print(find_powershell())
        return
    if not targets:
        print(__doc__)
        return
    files = []
    for target in targets:
        if os.path.isdir(target):
            inside = list_files(target)
            check_names([os.path.relpath(f, target) for f in inside])
            files += inside
        else:
            files.append(target)

    checked = 0
    scripts = []
    for path in files:
        kind = os.path.splitext(path)[1].lower()
        if kind in (".bat", ".cmd", ".ps1"):
            checked += 1
            with open(path, "rb") as f:
                data = f.read()
            if kind == ".ps1":
                check_powershell(path, data)
                scripts.append((path, data))
            else:
                check_batch(path, data)
        elif kind in (".vbs", ".vbe", ".wsf", ".hta"):
            checked += 1
            add("改", path, 0, "VBScript 从 2027 年的 Windows 11 起默认关掉，以后会拿掉。换成 .ps1 加一个 .bat")
        elif kind == ".zip":
            check_zip(path)
    if "--ps" in sys.argv and scripts:
        parse_like_windows(scripts)

    if len(targets) == 1 and os.path.isdir(targets[0]):
        root = targets[0]
        found[:] = [
            (level, p[len(root) :].lstrip("/") if p.startswith(root) else p, n, text) for level, p, n, text in found
        ]
    for level, path, line, message in sorted(dict.fromkeys(found), key=lambda x: (LEVELS[x[0]], x[1], x[2])):
        print(f"[{level}] {path}{f':{line}' if line else ''}　{message}")
    counts = {level: sum(f[0] == level for f in found) for level in LEVELS}
    result = f"错 {counts['错']}，改 {counts['改']}，看一眼 {counts['看']}。" if found else "没有查到问题。"
    print(f"查了 {checked} 个脚本。{result}")


main()
