# 先走一遍 · rehearsal-skills

给 Claude 用的 8 个 skill。东西做好了、还没拿给别人看之前，让 Claude 真的点一遍、查一遍、走一遍，有问题自己先发现。

skill 就是一个文件夹，里面写着一件事该怎么做，有的还带着工具。装上以后像平常一样说话就行，例如「这个网页上线前帮我检查一下」，Claude 会自己找到对应的那个照着做。

![左：能转的三维拆解；中：同一页在手机上；右：网页检查找出来的一部分问题](docs/examples.jpg)

## 每个做什么，有什么用

**做的时候**

| skill | 做什么 | 有什么用 |
|---|---|---|
| [scroll-film-page](skills/scroll-film-page/) | 往下滚，画面像电影一样走；或者把三维模型一件一件拆开，每个零件标上名字 | 不用装软件，发一个文件就能让人看懂机器里面是什么 |
| [windows-double-click](skills/windows-double-click/) | 做双击就能用的小工具，先在模拟的中文、日文 Windows 里真的双击一次 | 同事拿到手第一次就能用，不会点了没反应，也不会一屏乱码 |
| [ai-feature-rehearsal](skills/ai-feature-rehearsal/) | 用假的 AI 把余额用完、答到一半断掉、编造编号等 24 种情况走一遍，再查真的 AI 答得对不对 | 不花钱就知道 AI 出错时程序会不会坏，客户的名字有没有被发出去 |

**给别人看之前**

| skill | 做什么 | 有什么用 |
|---|---|---|
| [web-page-check](skills/web-page-check/) | 一条命令查网页：排版、按了没反应的按钮、打不开的链接、看不清的字、速度、转发时的样子 | 手机上显示不对、网页太慢这类问题，自己先发现，不用等别人来说 |
| [role-tryout](skills/role-tryout/) | 扮成老板、新人、现场的人、客户，只点看得见的东西，把一件事从头办到尾 | 知道别人会卡在哪一步、哪个词看不懂 |
| [cover-all-angles](skills/cover-all-angles/) | 先把说过的都收进来，再用四种看法找谁都没想到的 | 清单和方案不会漏掉说过的事，也能提前看到以后才会出的问题 |
| [publish-code-check](skills/publish-code-check/) | 公开代码前，找出密钥、公司名、客户名、照片里的拍摄地点、旧的提交记录 | 不该公开的东西不会传到网上。传上去以后再删，就来不及了 |
| [demo-rehearsal](skills/demo-rehearsal/) | 把演示的每一步自动点一遍，再把时钟拨到上台那天走一次，写出讲稿、当天清单和断网时用的 PDF | 提前知道那天哪些数字会变；电脑出毛病也能接着讲 |

做完一个网页或系统、几个都用得上时，按这个先后：先网页检查，再换身份试用，最后考虑全面。小改动一个都不用。

**给谁用**：用 Claude 做网页、系统、小工具，然后要拿给公司、同事或客户看的人。不会写代码也能用。

## 日本語

**作ったものを人に見せる前に、Claude に一度通しで確かめてもらうための skill 集です。** skill は、作業の手順（と道具）をまとめたフォルダーです。入れておくと、ふだんの言葉で頼むだけで Claude が手順どおりに進めます。

| skill | すること | 役に立つ場面 |
|---|---|---|
| scroll-film-page | スクロールに合わせて映像を動かす、または 3D モデルを部品ごとに分解して見せるページを作る | 機械の中身を、ファイル一つで説明したいとき |
| windows-double-click | ダブルクリックで動く道具を作り、日本語版と中国語版の Windows を再現した環境で実際に動かす | 同僚に配る前に、文字化けや「押しても動かない」を防ぎたいとき |
| ai-feature-rehearsal | 偽の AI で、残高切れや途中で切れた回答など 24 通りを試し、本物の回答の正しさも調べる | AI 機能が失敗したときの動きと、社外に送る内容を確かめたいとき |
| web-page-check | 表示崩れ、反応しないボタン、切れたリンク、読みにくい文字、速度などを一度に調べる | Web ページを公開する前 |
| role-tryout | 上司、新人、現場、お客様になりきり、画面に見えるものだけで最後まで操作する | 使う人がどこで迷うかを知りたいとき |
| cover-all-angles | これまでの話を漏れなく集めてから、誰も気づいていない点を探す | 計画や一覧を渡す前の抜け漏れチェック |
| publish-code-check | 鍵、会社名、顧客名、写真の位置情報、古い履歴などを探す | コードを公開する前、社外に渡す前 |
| demo-rehearsal | デモの操作を自動で通し、当日の日付でも試し、台本と予備の PDF を作る | 人前でデモをする前 |

Web ページやシステムができあがったときは、web-page-check、role-tryout、cover-all-angles の順がおすすめです。小さな直しには要りません。

手順書（SKILL.md）は中国語ですが、日本語で頼めば日本語で答えます。

## 怎么装

**在 Claude 的 Project 里用**：把这个仓库加进项目的仓库列表，之后新开的对话都会自动带上。

**在自己电脑上的 Claude Code 里用**：下载后，把 `skills/` 里要用的文件夹放进 `~/.claude/skills/`。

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

**在 claude.ai 的聊天里用**：把一个 skill 的文件夹压成 zip，在设置的 Skills 里上传。聊天里开不了浏览器的，工具跑不了，步骤仍然能照着做。

有几个要用到别的程序，没有时会说清楚缺什么：

- web-page-check、role-tryout、demo-rehearsal、scroll-film-page：Node.js 和 Playwright（Claude 的云端环境里已经有）。scroll-film-page 还要 ffmpeg。
- publish-code-check：Python 3.10 以上。装了 pdftotext 和 Pillow，查 PDF 和图片会更准。
- windows-double-click：只能在 Linux 容器里跑，要 root 和约 2 GB 空间。

## 试过什么，没试过什么

2026 年 12 月 25 日，每个 skill 都交给一个没见过它的 Claude，照着说明真的做完一件事，再按它卡住的地方改过一遍。滚动大片、演示彩排、AI 功能彩排这三个改得最多，又各换一个新的 Claude 试了一次，再改过。

没有试过的：真的 Windows 和 Windows PowerShell 5.1（用的是模拟环境）、真的手机（用的是浏览器模拟）、收费的 AI 接口（只用假的 AI 试过程序本身）。查网页和查代码的工具只能找到机器看得出的问题，图片和文字的意思仍要人看。

## 来源和许可

除了 windows-double-click，每个 skill 都是自己写的，再加进 GitHub 上一个互补的 skill 的长处。借了谁的、借了什么，写在各自的 `SKILL.md` 最后和 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

[MIT](LICENSE)。例子里的公司、人名、型号和数据都是编的。
