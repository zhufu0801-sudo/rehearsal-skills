"""公开之前查一遍，只看不改。

  python3 -I scan.py <文件夹> [--words 词表.txt] [--allow 名单.txt]

  --words  不能公开的词，每行一个：公司名、客户名、真名、地点、型号、项目代号。
           日文、罗马字、英文、简称都写上。词表自己放在要公开的文件夹外面。
  --allow  可以公开的文件，每行一条：README.md、src/（整个文件夹）、docs/*.md、!docs/内部.md（除外）。
           不在名单里的都会列出来。git 仓库查的是下次会提交的文件，其他文件夹查全部。

会查：现在的文件、压缩包和 Office 里面、PDF、图片的附带信息、转过码的密钥、git 的全部历史、
提交说明、作者和提交人的邮箱、README 里指向的文件和命令在不在、环境变量写的和用的对不对得上。
查到要处理的，退出码是 1。
"""

import argparse
import base64
import collections
import fnmatch
import html
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import unicodedata
import zipfile

# ---- 找什么 ----

KEYS = {
    "AWS": r"\bAKIA[0-9A-Z]{16}\b",
    "GitHub": r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})",
    "GitLab": r"\bglpat-[\w-]{20,}",
    "Slack": r"\bxox[abprs]-[\w-]{10,}",
    "Google": r"\bAIza[\w-]{35}",
    "Stripe": r"\b[sr]k_live_\w{16,}",
    "Claude": r"\bsk-ant-[\w-]{20,}",
    "OpenAI／DeepSeek": r"\bsk-(?!ant-)[A-Za-z0-9_-]{20,}",
    "HuggingFace": r"\bhf_[A-Za-z0-9]{30,}",
    "npm": r"\bnpm_[A-Za-z0-9]{30,}",
    "私钥": r"-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "网址里的密码": r"\b\w+://[^\s/:@\"']+:[^\s/@\"']{3,}@",
}

# password = "…"、API_KEY: … 这种
ASSIGN = re.compile(
    r"""(?i)\b[\w.-]*(?:passw(?:or)?d|pwd|secret|token(?!s)|api_?key|access_?key)"""
    r"""(?![\w.-]*(?:count|limit|budget|name|path|file|url|label|hint|type))[\w.-]*["']?\s*[:=]\s*"""
    r"""(["'`]?)([^\s"'`,;)}]{6,})"""
)
# 一看就是占位的值
PLACEHOLDER = re.compile(
    r"(?i)x{5,}|^(your|xxx|\*+$|<|\$\{|\$\(|process\.|env\.|os\.|example|sample|dummy|changeme|none$|null$|true$|false$"
    r"|undefined|\[|\{|test|demo)|here$|_only$|^(current|new|confirm)-password$|^max_"
)

INFO = {
    "个人电脑路径": r"(?i)\b[A-Z]:\\+Users\\+(?!public|default)[^\\\s\"']+"
    r"|/(?:Users|home)/(?!user\b|runner\b|node\b)[a-z][\w-]+(?![\w-]*\.\w)",
    "内网地址": r"(?<![\w.-])(?!(?:storage|this|self|example|flags?|opts?|options|args?|config)\b|xn--)"
    r"[\w-]{3,}\.(?:local|internal|lan|intra)\b"
    r"(?!\s*[=(.])|\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b"
    r"|\\\\[A-Za-z0-9][\w-]{2,}\\[\w$-]{2,}",
    "邮箱": r"(?<![\w.+:/-])[\w.+-]+@(?!\w\.|(?:[\w-]+\.)*(?:example|test|invalid|localhost|local)\b"
    r"|users\.noreply\.github\.com|anthropic\.com|[\w-]+\.(?:png|jpe?g|svg|js|css)\b)[\w-]+(?:\.[\w-]+)+",
    "电话": r"(?<![\d.-])(?!0\d{0,3}-(?:1234-5678|0000-0000))0\d{1,4}-\d{1,4}-\d{3,4}(?![\d-])|内線\s*\d+",
    "内部资料字样": r"社外秘|部外秘|取扱注意|関係者外秘|内部资料|严禁外传|\bCONFIDENTIAL\b",
}

BAD_NAMES = re.compile(
    r"(?i)(^|/)(\.env(\.(?!example|sample|template)[\w.-]+)?|id_(rsa|dsa|ecdsa|ed25519)"
    r"|[^/]*\.(pem|p12|pfx|key|kdbx|db|sqlite3?|log|bak|dump|pcap|rdp|ovpn)|\.DS_Store|Thumbs\.db|\.npmrc|\.netrc"
    r"|credentials(\.(json|csv|txt|ini|ya?ml))?)$"
)
LOCK_FILES = re.compile(r"(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|uv\.lock|poetry\.lock)(:|$)")
CODE_FILES = re.compile(r"\.(m?[jt]sx?|cjs|py|html?|css|vue|java|cs|go|rb|php|json|ya?ml|toml)(:|$)")
TEST_FILES = re.compile(r"(?i)(^|/)(tests?|__tests__|spec|examples?|fixtures?|e2e)/|\.(test|spec)\.")
PICTURES = re.compile(r"\.(png|jpe?g|webp|gif|heic|bmp|mp4|mov|glb)$")
ENV_SAMPLE = re.compile(r"(?i)(^|/)\.env\.(example|sample|template)$|(^|/)env\.example$")
ENV_USED = re.compile(
    r"(?:process\.env|import\.meta\.env|Deno\.env\.get\(|os\.environ|os\.getenv\()"
    r"[.\[(]*(?:get\()?[\"']?([A-Z][A-Z0-9_]{2,})"
)
# 系统或工具自己给的，不用写进说明
ENV_COMMON = re.compile(
    r"^(NODE_ENV|NODE_OPTIONS|PATH|HOME|USER|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|CI|TZ|LANG|SHELL"
    r"|MODE|DEV|PROD|SSR|BASE_URL|GITHUB_\w+|VERCEL\w*|npm_\w+)$"
)
AI_TRACE = re.compile(
    r"(?i)https?://(?:claude\.ai|chatgpt\.com|chat\.openai\.com|cursor\.com|app\.devin\.ai|gemini\.google\.com)/\S+"
    r"|co-authored-by:.*(?:claude|copilot|codex|cursor|gemini|devin|gpt).*|generated with .{0,40}(?:claude|copilot|codex|cursor).*"
)
FONTS_ETC = re.compile(r"\.(woff2?|ttf|otf|wasm|ico)$")
LINE_LIMIT = 20000


def flat(text):
    """全角半角、大小写都当成一样。"""
    return unicodedata.normalize("NFKC", text).casefold()


def hide(secret):
    return secret if len(secret) < 9 else f"{secret[:4]}…{secret[-3:]}"


def randomness(text):
    counts = collections.Counter(text).values()
    return -sum(n / len(text) * math.log2(n / len(text)) for n in counts)


def word_pattern(word):
    word = flat(word)
    before = r"(?<![a-z0-9])" if word[0].isascii() else ""
    after = r"(?![a-z0-9])" if word.isascii() and len(word) < 5 else ""  # 短的英文简称要整个词才算
    return re.compile(before + re.escape(word) + after)


def decode_hidden(line):
    """base64、十六进制里藏的字。"""
    for match in re.finditer(r"(?<![\w+/=-])(?:[A-Za-z0-9+/_-]{20,4000}={0,2})(?![\w+/=])", line):
        body = match[0].rstrip("=")
        padded = body.translate({45: 43, 95: 47}) + "=" * (-len(body) % 4)
        for decode in (lambda p=padded: base64.b64decode(p), lambda b=body: bytes.fromhex(b)):
            try:
                text = decode().decode("utf-8")
            except ValueError:
                continue
            if len(text) > 8 and text.isprintable():
                yield text


class Scan:
    def __init__(self, root, words):
        self.root = root
        self.words = [(w, word_pattern(w)) for w in sorted(set(words), key=len, reverse=True)]
        self.must = {}  # 要处理的：{种类: {内容: [在哪, …]}}
        self.look = {}  # 看一眼再判断的
        self.pictures = []
        self.code = []  # 现在的代码，拿来对环境变量
        self.env_samples = {}

    @staticmethod
    def add(box, kind, where, what=""):
        box.setdefault(kind, {}).setdefault(what, []).append(where)

    # ---- 一段文字 ----

    def text(self, where, content):
        test = bool(TEST_FILES.search(where))
        for number, line in enumerate(content.split("\n"), 1):
            self.line(where, f"{where}:{number}", line[:LINE_LIMIT], test)

    def line(self, where, at, line, test):
        secret_box = self.look if test else self.must
        code = CODE_FILES.search(where)
        lock = LOCK_FILES.search(where)

        for hidden in () if lock else decode_hidden(line):
            if self.is_secret(hidden):
                self.add(secret_box, "转过码的密钥或词（解开才看得到）", at, hide(hidden))

        found_key = False
        for kind, pattern in KEYS.items():
            for match in re.finditer(pattern, line):
                found_key = True
                title = "测试文件里的密钥样子的字（确认是编的）" if test else "密钥"
                self.add(secret_box, title, at, f"{kind} {hide(match.group())}")

        for match in () if found_key or lock else ASSIGN.finditer(line):
            quote, value = match.groups()
            if code and not quote or PLACEHOLDER.search(value):
                continue
            if value.isdigit() and "pass" not in match.group().lower():
                continue
            if re.search(r"[({]|=>|\|\||^[a-z]+(\.[a-zA-Z]+)+$|^/|^https?:", value):
                continue
            if re.search(r"\d|[^\w.]", value) or randomness(value) > 3.6:
                title = "测试文件里像密码的值（确认是编的）" if test else "像密码或密钥的值"
                self.add(secret_box, title, at, "" if test else hide(value))

        for kind, pattern in INFO.items():
            if kind == "内部资料字样" and code or kind == "邮箱" and lock:
                continue
            for match in re.finditer(pattern, line):
                box = self.must if kind == "内部资料字样" else self.look
                self.add(box, kind + ("（测试文件）" if test else ""), at, "" if test else match.group()[:50])

        if self.words:
            plain = flat(line)
            for word, pattern in self.words:
                if pattern.search(plain):
                    self.add(self.must, "不能公开的词", at, word)

    def is_secret(self, text):
        if any(re.search(p, text) for p in KEYS.values()):
            return True
        match = ASSIGN.search(text)
        if match and not PLACEHOLDER.search(match[2]):
            return True
        return any(p.search(flat(text)) for _, p in self.words)

    # ---- 一个文件 ----

    def file(self, where, data, depth=0):
        low = where.lower()
        if BAD_NAMES.search(where):
            self.add(self.must, "不该公开的文件", where)
        if any(p.search(flat(where.split("›")[-1])) for _, p in self.words):
            self.add(self.must, "文件名里有不能公开的词", where)

        if data[:4] == b"PK\x03\x04" and depth < 3:
            self.zip(where, data, depth)
        elif data[:4] == b"%PDF":
            self.pdf(where, data)
        elif PICTURES.search(low):
            self.picture(where, data)
        elif b"\0" in data[:4000]:
            if len(data) < 5e6 and not FONTS_ETC.search(low):
                strings = re.findall(rb"[\x20-\x7e\x80-\xff]{6,}", data)
                self.text(f"{where}（二进制）", "\n".join(s.decode("utf8", "ignore") for s in strings))
        else:
            if re.search(r"\.min\.(js|css)$|/vendor/", low):
                if not re.search(rb"(?i)licen[cs]e|copyright|\(c\)", data[:3000] + data[-600:]):
                    self.add(self.look, "第三方文件没写许可", where)
            for encoding in ("utf8", "cp932", "gb18030"):
                try:
                    return self.text(where, data.decode(encoding))
                except UnicodeDecodeError:
                    pass

    def zip(self, where, data, depth):
        try:
            archive = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile:
            return self.add(self.look, "打不开的压缩包", where)
        office = re.search(r"\.(xlsx|docx|pptx|xlsm)$", where.lower())
        for item in archive.infolist():
            if item.is_dir() or item.file_size > 30e6:
                continue
            content = archive.read(item)
            if office:
                self.office_part(where, item.filename, content.decode("utf8", "ignore"))
            else:
                self.file(f"{where}›{item.filename}", content, depth + 1)

    def office_part(self, where, name, content):
        if name == "xl/workbook.xml":
            for match in re.finditer(r'<sheet [^>]*name="([^"]+)"[^>]*state="(?:hidden|veryHidden)"', content):
                self.add(self.must, "隐藏的工作表", where, html.unescape(match[1]))
        if re.search(r"comments\d*\.xml$", name):
            self.add(self.look, "有批注", where)
        if name == "word/document.xml" and re.search(r"<w:(ins|del) ", content):
            self.add(self.look, "有修订记录", where)
        if name.startswith("docProps/"):
            for match in re.finditer(r"<(dc:creator|cp:lastModifiedBy|Company|Manager)>([^<]+)<", content):
                self.add(self.look, "文件属性里的名字", where, html.unescape(match[2]))
        if name.endswith(".xml"):
            self.text(f"{where}›{name}", html.unescape(re.sub(r"<[^>]+>", "\n", content)))

    def pdf(self, where, data):
        content = ""
        if shutil.which("pdftotext"):
            result = subprocess.run(["pdftotext", "-layout", "-", "-"], input=data, capture_output=True)
            if b"Missing language pack" not in result.stderr:
                content = result.stdout.decode("utf8", "ignore")
        if len(content.strip()) < 20:
            try:
                from pdfminer.high_level import extract_text

                content = extract_text(io.BytesIO(data))
            except Exception:  # 没装 pdfminer，或者文件坏了：下面会提醒打开看
                pass
        if len(content.strip()) < 5:
            self.add(self.look, "PDF 读不出字，要打开看", where)
        if shutil.which("pdfinfo"):
            info = subprocess.run(["pdfinfo", "-"], input=data, capture_output=True).stdout.decode("utf8", "ignore")
            wanted = r"(Title|Author|Subject|Keywords|Creator):\s*\S"
            content += "\n" + "\n".join(line for line in info.splitlines() if re.match(wanted, line))
        self.text(where, content)

    def picture(self, where, data):
        self.pictures.append(where)
        try:
            from PIL import Image

            image = Image.open(io.BytesIO(data))
            exif = image.getexif()
        except Exception:  # 视频、没装 Pillow：只提醒用眼睛看
            return
        for key, value in image.info.items():
            if isinstance(value, str) and value.strip():
                self.add(self.look, "图片里带的文字", where, f"{key}：{value[:50]}")
                self.text(f"{where}（图片附带）", value)
        if exif.get_ifd(0x8825):
            self.add(self.must, "图片里有拍摄地点", where)
        for tag in (0x10E, 0x13B, 0x8298, 0x10F, 0x110):  # 说明、作者、版权、相机厂商、相机型号
            if exif.get(tag):
                self.add(self.look, "图片里的拍摄信息", where, str(exif[tag])[:40])

    # ---- 整个文件夹 ----

    def folder(self):
        for folder, subfolders, names in os.walk(self.root):
            if ".git" in subfolders:
                subfolders.remove(".git")
            if "node_modules" in subfolders:
                subfolders.remove("node_modules")
                self.add(self.look, "有 node_modules", os.path.relpath(folder, self.root))
            for name in names:
                path = os.path.join(folder, name)
                where = os.path.relpath(path, self.root)
                if os.path.islink(path) or os.path.getsize(path) > 60e6:
                    self.add(self.look, "太大或是链接，没有查", where)
                    continue
                with open(path, "rb") as f:
                    data = f.read()
                self.file(where, data)
                if ENV_SAMPLE.search(where):
                    self.env_samples[where] = data.decode("utf8", "ignore")
                elif len(data) < 3e6 and b"\0" not in data[:4000]:
                    self.code.append((where, data.decode("utf8", "ignore")))

    def git(self, *command):
        command = ["git", "-c", "core.quotepath=off", "-C", self.root, *command]
        return subprocess.run(command, capture_output=True).stdout

    def history(self):
        if not os.path.isdir(os.path.join(self.root, ".git")):
            return
        rows = (line.split() for line in self.git("ls-tree", "-r", "HEAD").decode("utf8", "ignore").splitlines())
        current = {row[2] for row in rows if len(row) > 2}
        checked = 0
        for line in self.git("rev-list", "--objects", "--all").decode("utf8", "ignore").splitlines():
            sha, _, path = line.partition(" ")
            if path and sha not in current and self.git("cat-file", "-t", sha).strip() == b"blob":
                checked += 1
                self.file(f"历史里的 {path}", self.git("cat-file", "blob", sha))
        log = self.git("log", "--all", "--format=%h%x01%an <%ae>%x01%cn <%ce>%x01%B%x02").decode("utf8", "ignore")
        for entry in log.split("\x02"):
            if entry.count("\x01") != 3:
                continue
            sha, author, committer, message = entry.strip().split("\x01")
            self.text(f"提交说明 {sha}", message)
            for kind, person in {"提交作者的邮箱会公开": author, "提交人的邮箱会公开": committer}.items():
                if not re.search(r"noreply|anthropic\.com", person) and (kind[2] == "作" or committer != author):
                    self.add(self.look, kind, sha, person)
            for trace in AI_TRACE.findall(message):
                self.add(self.look, "提交说明里的 AI 署名或对话网址（公开后看得到）", sha, trace[:80])
        with open(os.path.join(self.root, ".git", "config"), encoding="utf8", errors="ignore") as f:
            self.text(".git/config（不会上传，但里面的密钥要作废）", f.read())
        commits = self.git("rev-list", "--all", "--count").decode().strip()
        print(f"git：{commits} 次提交，另查了 {checked} 个历史文件")

    # ---- 只放名单里的文件 ----

    def allowed(self, rules):
        if os.path.isdir(os.path.join(self.root, ".git")):
            files = self.git("ls-files", "--cached").decode("utf8", "ignore").splitlines()
        else:
            files = [
                os.path.relpath(os.path.join(folder, name), self.root).replace(os.sep, "/")
                for folder, _, names in os.walk(self.root)
                for name in names
            ]

        def matches(rule, path):
            return path.startswith(rule) if rule.endswith("/") else fnmatch.fnmatch(path, rule)

        keep = [r for r in rules if not r.startswith("!")]
        drop = [r[1:] for r in rules if r.startswith("!")]
        for path in files:
            if not any(matches(r, path) for r in keep) or any(matches(r, path) for r in drop):
                self.add(self.must, "不在可以公开的名单里", path)
        for rule in keep:
            if not any(matches(rule, path) for path in files):
                self.add(self.look, "名单里写了，实际没有这个文件", rule)
        print(f"名单：{len(files)} 个文件里核对了 {len(rules)} 条规则")

    # ---- 环境变量：写的和用的 ----

    def environment(self):
        everything = "\n".join(content for where, content in self.code if not where.lower().endswith(".md"))
        written = "\n".join([*self.env_samples.values(), *(c for w, c in self.code if w.lower().endswith(".md"))])
        for where, content in self.env_samples.items():
            for name in re.findall(r"(?m)^\s*#?\s*(?:export\s+)?([A-Z][A-Z0-9_]{2,})\s*=", content):
                if not re.search(rf"\b{name}\b", everything):
                    self.add(self.look, "环境变量写了，代码里没有用到", where, name)
        for where, content in self.code:
            if where.lower().endswith(".md") or TEST_FILES.search(where):
                continue
            for name in set(ENV_USED.findall(content)):
                if not ENV_COMMON.match(name) and not re.search(rf"\b{name}\b", written):
                    self.add(self.look, "代码会读的环境变量，README 和 .env.example 都没写", where, name)

    # ---- README 说的和实际有的 ----

    def readme(self):
        scripts = {}
        package = os.path.join(self.root, "package.json")
        if os.path.exists(package):
            try:
                with open(package, encoding="utf8") as f:
                    scripts = json.load(f).get("scripts", {})
            except ValueError:
                self.add(self.must, "package.json 读不了", "package.json")
        for name in sorted(os.listdir(self.root)):
            if not re.match(r"(?i)readme.*\.md$", name):
                continue
            with open(os.path.join(self.root, name), encoding="utf8", errors="ignore") as f:
                content = f.read()
            links = re.findall(r"!?\[[^\]]*\]\(<?([^)\s>]+)", content) + re.findall(r'(?:src|href)="([^"]+)"', content)
            for link in links:
                target = link.split("#")[0].split("?")[0]
                if not target or re.match(r"[a-z]+:|//", target):
                    continue
                if not os.path.exists(os.path.join(self.root, target)):
                    self.add(self.must, "README 指向的文件不存在", name, link)
            for script in re.findall(r"\bnpm (?:run )?(start|test|run-script \S+|(?<=run )[\w:-]+)", content):
                if script not in scripts:
                    self.add(self.must, "README 写的命令，package.json 里没有", name, f"npm run {script}")
            for path in re.findall(r"(?m)^\s*(?:\$ )?(?:node|python3?|bash|sh)\s+([\w./-]+\.\w+)", content):
                if not os.path.exists(os.path.join(self.root, path)):
                    self.add(self.look, "README 里的命令找不到这个文件", name, path)


def show(title, box):
    print(f"\n{title}")
    for kind, items in box.items():
        for what, places in items.items():
            more = f" 等 {len(places)} 处" if len(places) > 4 else ""
            detail = f"  {what}" if what else ""
            print(f"  {kind}{detail}  ← {'、'.join(places[:4])}{more}")


def read_lines(path):
    with open(path, encoding="utf8") as f:
        lines = (line.strip() for line in f)
        return [line for line in lines if line and not line.startswith("#")]


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder")
    parser.add_argument("--words")
    parser.add_argument("--allow")
    options = parser.parse_args()
    if not os.path.isdir(options.folder):
        sys.exit(f"没有这个文件夹：{options.folder}")

    scan = Scan(os.path.abspath(options.folder), read_lines(options.words) if options.words else [])
    scan.folder()
    scan.history()
    if options.allow:
        scan.allowed(read_lines(options.allow))
    scan.readme()
    scan.environment()

    if scan.must:
        show("要处理：", scan.must)
    if scan.look:
        show("看一眼，判断要不要处理：", scan.look)
    if scan.pictures:
        names = "、".join(scan.pictures[:30])
        print(f"\n图片和视频要用眼睛看（画面里的公司名、人脸、地址脚本看不出）：{len(scan.pictures)} 个\n  {names}")
    if not any(re.match(r"(?i)licen[cs]e", name) for name in os.listdir(scan.root)):
        package = next((c for w, c in scan.code if w == "package.json"), "")
        said = re.search(r'"license"\s*:\s*"(?!UNLICENSED)([^"]+)"', package)
        print("\n没有 LICENSE 文件：" + (f"package.json 写了 {said[1]}，但没有全文" if said else "别人不知道能不能用"))
    if not scan.words:
        print("\n没有给词表：公司名、客户名、真名没有查")
    total = sum(len(items) for items in scan.must.values())
    print(f"\n有 {total} 项要处理" if total else "\n没有查到要处理的（图片仍要看）")
    sys.exit(1 if total else 0)


if __name__ == "__main__":
    main()
