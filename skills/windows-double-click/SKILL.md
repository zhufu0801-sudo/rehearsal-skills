---
name: windows-double-click
description: Use when making or changing anything people double-click on Windows (.bat、.ps1、启动文件、给同事的小工具), or when 点了没反应. Runs it for real in a simulated Chinese and Japanese Windows first, no Windows PC needed.
license: MIT
---

# Windows 双击工具

用的人不懂命令行，第一次双击就要成。云端是 Linux，平常只能写一句「请先在 Windows 上试」，把麻烦留给用户。这里有一套模拟的 Windows，能把双击以后的事从头看到尾，交付前就跑。

## 1 先定做法

已经有文件、说「点了没反应」的：先不改，用第 4 步照原样双击一次，看到同样的样子再动手，改完再比。

先弄清：给谁的电脑（中文还是日文 Windows）、有没有管理员权限、装了什么。不知道就按最难的算：没有权限，什么都没装。

| 要做的事 | 做法 |
|---|---|
| 打开网页、文件、几个程序 | 一个 .bat |
| 处理文件、CSV | .bat 叫 .ps1。Windows 自带 PowerShell 5.1，不用装东西 |
| 已经有 Node 程序 | .bat 叫 node，先看有没有装 |

不要用（2026-12 查过微软的说明）：.vbs，2027 年的 Windows 11 起默认关掉；wmic，2026 年 8 月起从 Windows 11 拿掉。单独一个 .ps1 双击只会打开记事本。

## 2 .bat 的样子

CRLF 换行，开头没有 BOM。

```
@echo off
if not exist "%~dp0tool\run.ps1" (echo Please extract the zip first. & pause & exit /b 1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tool\run.ps1" %*
pause
```

- 路径用 `%~dp0` 写全，放在共享文件夹 `\\服务器\…` 也能开；`cd /d` 在那里会失败。
- 叫 node：`chcp 65001 >nul`，`pushd "%~dp0"`，再写 `where node >nul 2>nul || (echo Node.js is required: https://nodejs.org/ & pause & exit /b 1)`。成功后自己关的窗口，最后写 `node 文件.js || pause`，出错时要停住。
- 画面的字：只给日文 Windows 的同事，可以存成 Shift_JIS 直接写日语；不确定是哪种 Windows 时，.bat 只写英文，中文、日文放进 .js 或 .ps1。

## 3 .ps1 的样子

带 BOM 的 UTF-8，只用 5.1 有的写法。

- 文件名带 `[1]` 很常见，一律 `-LiteralPath`。不能用的字 `\ / : * ? " < > |` 换成全角。
- 别人给的 CSV 可能是 Shift_JIS，也可能是没有 BOM 的 UTF-8：先严格按 UTF-8 读，读不通再按 932。
  `try { $t = (New-Object Text.UTF8Encoding $false,$true).GetString($b) } catch { $t = [Text.Encoding]::GetEncoding(932).GetString($b) }`
  读进来的第一个字可能是看不见的 BOM，先 `.TrimStart([char]0xFEFF)`，不然第一列的名字对不上。
- 同事在 Excel 里正开着的文件，平常的读法会失败，要写 `[IO.File]::Open($p,'Open','Read','ReadWrite')`。
- 给 Excel 看的 CSV 用 `-Encoding UTF8 -NoTypeInformation`。用户说了文件名就照用；正开着写不进去时，才另存成带日期时间的名字，并在画面上说。
- 合并、汇总的：有一个文件读不懂，就整个停下，说是哪一个，不交出少了一份的结果。
- 会改动文件的：改之前先写记录，一次运行一份；「元に戻す」先列出要还原什么，按 Enter 才动手。双击两次、中途关掉，都不能做两遍。
- 拿不准的（两行变成同一个名字、日期空着）不猜，留着不动，写明是第几行、为什么。

## 4 真的双击一次

```
python3 -I "${CLAUDE_SKILL_DIR}/scripts/win-check.py" <文件夹> --ps
bash "${CLAUDE_SKILL_DIR}/scripts/win-try.sh" run <文件夹> <文件.bat> --twice
```

- 第一条查编码、换行和写法，几秒。
- 第二条在中文版和日文版 Windows 里各双击一次，放在带日文、空格、括号的桌面文件夹，列出画面上的字、窗口有没有停住、多了和少了哪些文件。第一次准备约 3 分钟，要 2 GB，要 root，只在用完就扔的容器里用，不要在用户自己的电脑上跑。改了再试时加 `--lang ja`，几秒就有结果。
- 有网页的加 `--url http://127.0.0.1:<端口>/`；用 node 的加 `--no-node`，看没装时说什么；PowerShell 会问话的加 `--ps-keys "y"`。
- 样例里要有：带 `[ ]` 的名字、重名、少了的文件、空的格、全角数字、令和日期。
- 再试一次「出错时」：端口被占、缺文件、表是空的。窗口停住了吗，写的话看得懂吗？
- 跑不了脚本的地方，就照第 2、3 节逐条看，并写明没跑过。

## 5 交付

一个 zip，里面一个文件夹。要双击的放最外层，名字一看就懂，其余放进子文件夹。说明三行：先解压；双击哪一个；看到什么就是好了。说明和画面上的字，用双击的那个人的语言。

第一次打开可能出现蓝色的「WindowsによってPCが保護されました」：点「詳細情報」再点「実行」。公司电脑不给点，或规定不能跑脚本的，找管电脑的人，不要教人关掉保护。

汇报时写明：在模拟的 Windows 里试过什么；没试到的是真的 Excel、杀毒软件、公司的规定和蓝色警告。

---
全部是自己写的。GitHub 上没找到能在 Linux 上真的双击一次的 skill。模拟用的是 Wine、Windows 版 Node.js 和 PowerShell，安装时从各自的官网下载，这里不附带。
