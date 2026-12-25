"""win-try.sh 用的：接住模拟 Windows 里叫 powershell 的请求，用 Linux 版 PowerShell 7 跑，尽量照 5.1 的脾气。

    python3 -I bridge.py <模拟系统的文件夹> <932|936> [PowerShell 问话时答的字，用 \\n 隔开]

照 5.1 的地方：没有 BOM 的 .ps1 当成本机编码读；-Encoding Default 是 932／936；
-Encoding UTF8 写出 BOM；Out-File 是 UTF-16；Export-Csv 是 ASCII。
没写 -ExecutionPolicy Bypass 的 .ps1 会被拦下：Windows 平常的设定就是不让跑脚本。
试不到：COM（Excel、Shell）、窗口和对话框、注册表。
[IO.File] 里直接写 \\ 的路径在这里也会失败，真的 Windows 不会。
"""

import glob
import os
import re
import subprocess
import sys
import time
import zipfile

ROOT, CODEPAGE = sys.argv[1], sys.argv[2]
ANSWERS = sys.argv[3] if len(sys.argv) > 3 else ""
REQUESTS = f"{ROOT}/w/ps"
C_DRIVE = f"{ROOT}/w/pfx/drive_c"
LOCALE = "ja_JP.UTF-8" if CODEPAGE == "932" else "zh_CN.UTF-8"


def linux_path(path, folder=None):
    """C:\\… 换成 Linux 上的位置，大小写不一样也找得到。"""
    path = path.replace("/", "\\")
    drive = re.match(r"([A-Za-z]):\\?(.*)", path, re.S)
    if drive:
        place = C_DRIVE if drive[1].lower() == "c" else ROOT
        rest = drive[2]
    elif folder:
        place, rest = linux_path(folder), path
    else:
        return path
    for part in rest.split("\\"):
        if part in ("", "."):
            continue
        if part == "..":
            place = os.path.dirname(place)
            continue
        exact = os.path.join(place, part)
        if not os.path.exists(exact) and os.path.isdir(place):
            same = (os.path.join(place, n) for n in os.listdir(place) if n.lower() == part.lower())
            exact = next(same, exact)
        place = exact
    return place


def read_as_ansi(data):
    codec = "cp932" if CODEPAGE == "932" else "gbk"
    out = []
    i = 0
    while i < len(data):
        c = data[i]
        lead = (0x81 <= c <= 0x9F or 0xE0 <= c <= 0xFC) if CODEPAGE == "932" else 0x81 <= c <= 0xFE
        piece = data[i : i + 2] if lead and i + 1 < len(data) else data[i : i + 1]
        try:
            out.append(piece.decode(codec))
        except UnicodeDecodeError:
            out.append("?")
        i += len(piece)
    return "".join(out)


def rewrite_like_51(path):
    """把副本里的 .ps1 改成在 7 上也照 5.1 的编码跑。"""
    with open(path, "rb") as f:
        data = f.read()
    if data[:3] == b"\xef\xbb\xbf":
        text = data.decode("utf-8-sig")
    elif data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        text = data.decode("utf-16")
    else:
        text = read_as_ansi(data)
    text = re.sub(r"(?i)(-Encoding[ \t]+)(['\"]?)Default\2", rf"\g<1>{CODEPAGE}", text)
    text = re.sub(r"(?i)(-Encoding[ \t]+)(['\"]?)UTF8\2(?![\w])", r"\1utf8BOM", text)
    encoding = f"[System.Text.Encoding]::GetEncoding({CODEPAGE})"
    text = re.sub(r"(?i)\[(System\.)?Text\.Encoding\]::Default\b", encoding, text)
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        f.write(text)


def quote(text):
    return "'" + text.replace("'", "''") + "'"


DEFAULTS_OF_51 = (
    "$global:PSDefaultParameterValues = @{"
    "'Out-File:Encoding' = 'unicode'; 'Export-Csv:Encoding' = 'ascii'; "
    f"'Set-Content:Encoding' = {CODEPAGE}; 'Add-Content:Encoding' = {CODEPAGE}; 'Get-Content:Encoding' = {CODEPAGE}"
    "}; $global:OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); "
)


def understand(arguments, folder):
    """照 powershell.exe 的参数写法，分出要跑的文件、它的参数，或者一句命令。"""
    takes_value = ("executionpolicy", "windowstyle", "version")
    i = 0
    while i < len(arguments):
        argument = arguments[i]
        name = argument.lower().lstrip("-/")
        if argument[:1] in "-/" and name:
            if "file".startswith(name):
                file = linux_path(arguments[i + 1], folder) if i + 1 < len(arguments) else ""
                return file, arguments[i + 2 :], None
            if "command".startswith(name):
                return None, [], " ".join(arguments[i + 1 :])
            short = name in ("ep", "ex", "exec", "inputformat", "outputformat")
            i += 2 if short or any(word.startswith(name) for word in takes_value) else 1
        elif argument.lower().endswith(".ps1"):
            return linux_path(re.sub(r"^\.\\", "", argument), folder), arguments[i + 1 :], None
        else:
            return None, [], " ".join(arguments[i:])
    return None, [], ""


def refusal(arguments, script):
    """真的 Windows 会不会拦下这个 .ps1，会的话说什么。"""
    policy = ""
    for name, value in zip(arguments, arguments[1:], strict=False):
        name = name.lower().lstrip("-/")
        if name in ("ep", "ex") or (len(name) > 1 and "executionpolicy".startswith(name)):
            policy = value.lower()
    if policy in ("bypass", "unrestricted"):
        return ""
    # 从网上下载的 zip 解压出来的，RemoteSigned 也会拦
    unsigned = policy in ("remotesigned", "allsigned")
    link = "https://go.microsoft.com/fwlink/?LinkID=135170"
    if CODEPAGE == "932":
        if unsigned:
            return (
                f"ファイル {script} を読み込めません。ファイル {script} はデジタル署名されていません。"
                "このスクリプトは現在のシステムでは実行できません。\n"
            )
        return (
            f"このシステムではスクリプトの実行が無効になっているため、ファイル {script} を読み込むことができません。"
            f"詳細については、「about_Execution_Policies」({link}) を参照してください。\n"
        )
    if unsigned:
        return f"无法加载文件 {script}。未对文件 {script} 进行数字签名。无法在当前系统上运行该脚本。\n"
    return (
        f"无法加载文件 {script}，因为在此系统上禁止运行脚本。"
        f"有关详细信息，请参阅 {link} 中的 about_Execution_Policies。\n"
    )


def finish(base, code):
    with open(base + ".done-tmp", "w") as f:
        f.write(str(code))
    os.rename(base + ".done-tmp", base + ".done")


def unpack(base, folder, arguments):
    """Windows 自带的 tar 会解 zip。这里只管 tar -xf 文件 [-C 文件夹]。"""
    message, code = "", 0
    try:
        archive = next(a for a in arguments if a.lower().endswith(".zip"))
        target = linux_path(arguments[arguments.index("-C") + 1], folder) if "-C" in arguments else linux_path(folder)
        zipfile.ZipFile(linux_path(archive, folder)).extractall(target)
    except Exception as e:
        message, code = f"tar: {e}\n", 1
    with open(base + ".out", "w") as f:
        f.write(message)
    finish(base, code)


def windows_path(match):
    return "C:" + match[1].replace("/", "\\")


def handle(request):
    base = request[: -len(".req")]
    with open(request, encoding="utf-8") as f:
        me, folder, *arguments = f.read().split("\n")[:-1]
    if me.lower() == "tar.exe":
        unpack(base, folder, arguments)
        return
    file, extra, command = understand(arguments, folder)
    shown = (file or "").replace(C_DRIVE, "C:").replace("/", "\\")
    called = re.search(r"(?i)(?:^|[&;|{(.]\s*)['\"]?([^'\"|;&]*\.ps1)\b", command or "")
    blocked = refusal(arguments, shown or called[1]) if shown or called else ""
    with open(base + ".out", "wb") as out:
        if blocked:
            out.write(blocked.encode())
            finish(base, 1)
            return
        if command is None:
            if not os.path.isfile(file):
                out.write(f"指定されたファイルが見つかりません: {shown}\n".encode())
                finish(base, 1)
                return
            rewrite_like_51(file)
            passed = " ".join(a if re.match(r"-[A-Za-z]\w*(:.*)?$", a) else quote(a) for a in extra)
            command = f"& {quote(file)} {passed}; if (!$? -and !$LASTEXITCODE) {{ exit 1 }}; exit $LASTEXITCODE"
        code = run_powershell(command, linux_path(folder), out)
    finish(base, code)


def run_powershell(command, folder, out):
    env = {
        **os.environ,
        "NO_COLOR": "1",
        "TERM": "dumb",
        "POWERSHELL_TELEMETRY_OPTOUT": "1",
        "POWERSHELL_UPDATECHECK": "Off",
        "LANG": LOCALE,
        "LC_ALL": LOCALE,
    }
    process = subprocess.Popen(
        ["/usr/bin/pwsh", "-NoLogo", "-NoProfile", "-Command", DEFAULTS_OF_51 + command],
        cwd=folder if os.path.isdir(folder) else "/",
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        env=env,
    )
    try:
        process.stdin.write(ANSWERS.replace("\\n", "\n").encode() + b"\n" * 3)
        process.stdin.close()
    except OSError:
        pass  # 它没等输入就结束了
    for line in process.stdout:
        text = re.sub(r"\x1b\[[?0-9;]*[a-zA-Z]", "", line.decode("utf-8", "replace"))
        text = re.sub(re.escape(C_DRIVE) + r"(/[^'\"：:\r\n]*)", windows_path, text)
        out.write(text.encode())
        out.flush()
    return process.wait()


def main():
    done = set()
    while True:
        for request in glob.glob(REQUESTS + "/*.req"):
            if request not in done:
                done.add(request)
                handle(request)
        time.sleep(0.1)


main()
