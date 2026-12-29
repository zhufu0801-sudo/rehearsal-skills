# 先走一遍 · rehearsal-skills

**简体中文** ｜ [日本語](README.ja.md) ｜ [English](README.en.md)

给 Claude 用的 8 个 skill。东西做好了、还没拿给别人看之前，让 Claude 真的点一遍、查一遍、走一遍，有问题自己先发现。

skill 就是一个文件夹，里面写着一件事该怎么做，有的还带着工具。装上以后像平常一样说话就行，例如「这个网页上线前帮我检查一下」，Claude 会自己找到对应的那个照着做。

**下载**：[全部 8 个（zip）](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/rehearsal-skills-all.zip)，或在下面的表里单独下载某一个。装法见「[怎么装](#怎么装)」。

![左：能转的三维拆解；中：同一页在手机上；右：网页检查找出来的一部分问题](docs/examples.jpg)

## 每个做什么，有什么用

**做的时候**

| skill | 做什么 | 有什么用 |
|---|---|---|
| [scroll-film-page](skills/scroll-film-page/)<br>[下载](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/scroll-film-page.zip) | 往下滚，画面像电影一样走；或者把三维模型一件一件拆开，每个零件标上名字 | 不用装软件，发一个文件就能让人看懂机器里面是什么 |
| [windows-double-click](skills/windows-double-click/)<br>[下载](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/windows-double-click.zip) | 做双击就能用的小工具，先在模拟的中文、日文 Windows 里真的双击一次 | 同事拿到手第一次就能用，不会点了没反应，也不会一屏乱码 |
| [ai-feature-rehearsal](skills/ai-feature-rehearsal/)<br>[下载](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/ai-feature-rehearsal.zip) | 用假的 AI 把余额用完、答到一半断掉、编造编号等 24 种情况走一遍，再查真的 AI 答得对不对 | 不花钱就知道 AI 出错时程序会不会坏，客户的名字有没有被发出去 |

**给别人看之前**

| skill | 做什么 | 有什么用 |
|---|---|---|
| [web-page-check](skills/web-page-check/)<br>[下载](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/web-page-check.zip) | 一条命令查网页：排版、按了没反应的按钮、打不开的链接、看不清的字、速度、转发时的样子 | 手机上显示不对、网页太慢这类问题，自己先发现，不用等别人来说 |
| [role-tryout](skills/role-tryout/)<br>[下载](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/role-tryout.zip) | 扮成老板、新人、现场的人、客户，只点看得见的东西，把一件事从头办到尾 | 知道别人会卡在哪一步、哪个词看不懂 |
| [cover-all-angles](skills/cover-all-angles/)<br>[下载](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/cover-all-angles.zip) | 先把说过的都收进来，再用四种看法找谁都没想到的 | 清单和方案不会漏掉说过的事，也能提前看到以后才会出的问题 |
| [publish-code-check](skills/publish-code-check/)<br>[下载](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/publish-code-check.zip) | 公开代码前，找出密钥、公司名、客户名、照片里的拍摄地点、旧的提交记录 | 不该公开的东西不会传到网上。传上去以后再删，就来不及了 |
| [demo-rehearsal](skills/demo-rehearsal/)<br>[下载](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/demo-rehearsal.zip) | 把演示的每一步自动点一遍，再把时钟拨到上台那天走一次，写出讲稿、当天清单和断网时用的 PDF | 提前知道那天哪些数字会变；电脑出毛病也能接着讲 |

做完一个网页或系统、几个都用得上时，按这个先后：先网页检查，再换身份试用，最后考虑全面。小改动一个都不用。

**给谁用**：用 Claude 做网页、系统、小工具，然后要拿给公司、同事或客户看的人。不会写代码也能用。

## 怎么装

**在 claude.ai 的聊天里用（不用命令行）**

1. 在上面的表格里，点要用的那个 skill 下面的「下载」，得到一个 zip，不用解压。
2. 在 Claude 的设置里找到 Skills，把 zip 传上去。
3. 像平常一样说话就行。聊天里开不了浏览器的，工具跑不了，步骤仍然能照着做。

**在自己电脑上的 Claude Code 里用**：下载 [全部 8 个（rehearsal-skills-all.zip）](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/rehearsal-skills-all.zip)，解压后把里面的文件夹放进 `~/.claude/skills/`（Windows 是 `C:\Users\你的用户名\.claude\skills\`）。

也可以用命令：

```
git clone https://github.com/zhufu0801-sudo/rehearsal-skills
mkdir -p ~/.claude/skills
cp -r rehearsal-skills/skills/* ~/.claude/skills/
```

Windows 的 PowerShell 里，后两行换成：

```
New-Item -ItemType Directory -Force $HOME\.claude\skills
Copy-Item -Recurse rehearsal-skills\skills\* $HOME\.claude\skills\
```

**在 Claude 的 Project 里用**：把这个仓库加进项目的仓库列表，之后新开的对话都会自动带上。

有几个要用到别的程序，没有时会说清楚缺什么：

- web-page-check、role-tryout、demo-rehearsal、scroll-film-page：Node.js 和 Playwright（Claude 的云端环境里已经有）。scroll-film-page 还要 ffmpeg。
- publish-code-check：Python 3.10 以上。装了 pdftotext 和 Pillow，查 PDF 和图片会更准。
- windows-double-click：只能在 Linux 容器里跑，要 root 和约 2 GB 空间。

## 试过什么，没试过什么

2026 年 12 月 25 日，每个 skill 都交给一个没见过它的 Claude，照着说明真的做完一件事，再按它卡住的地方改过一遍。滚动大片、演示彩排、AI 功能彩排这三个改得最多，又各换一个新的 Claude 试了一次，再改过。

没有试过的：真的 Windows 和 Windows PowerShell 5.1（用的是模拟环境）、真的手机（用的是浏览器模拟）、收费的 AI 接口（只用假的 AI 试过程序本身）。查网页和查代码的工具只能找到机器看得出的问题，图片和文字的意思仍要人看。

## 出了问题

先在 [Issues](https://github.com/zhufu0801-sudo/rehearsal-skills/issues?q=is%3Aissue) 里搜一下有没有一样的；没有就新建一条，写清楚发生了什么、怎么做会出现。

## 来源和许可

除了 windows-double-click，每个 skill 都是自己写的，再加进 GitHub 上一个互补的 skill 的长处。借了谁的、借了什么，写在各自的 `SKILL.md` 最后和 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

[MIT](LICENSE)。例子里的公司、人名、型号和数据都是编的。
