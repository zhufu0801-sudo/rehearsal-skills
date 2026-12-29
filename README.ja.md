# rehearsal-skills（先に一度通してみる）

[简体中文](README.md) ｜ **日本語** ｜ [English](README.en.md)

**作ったものを人に見せる前に、Claude に一度通しで確かめてもらうための skill 集です。** skill は、作業の手順（と道具）をまとめたフォルダーです。入れておくと、ふだんの言葉で頼むだけで Claude が手順どおりに進めます。

**ダウンロード**：[8 個まとめて（zip）](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/rehearsal-skills-all.zip)。下の表から 1 個ずつでもダウンロードできます。入れ方は「[入れ方](#入れ方)」をご覧ください。

| skill | すること | 役に立つ場面 |
|---|---|---|
| [scroll-film-page](skills/scroll-film-page/)<br>[ダウンロード](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/scroll-film-page.zip) | スクロールに合わせて映像を動かす、または 3D モデルを部品ごとに分解して見せるページを作る | 機械の中身を、ファイル一つで説明したいとき |
| [windows-double-click](skills/windows-double-click/)<br>[ダウンロード](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/windows-double-click.zip) | ダブルクリックで動く道具を作り、日本語版と中国語版の Windows を再現した環境で実際に動かす | 同僚に配る前に、文字化けや「押しても動かない」を防ぎたいとき |
| [ai-feature-rehearsal](skills/ai-feature-rehearsal/)<br>[ダウンロード](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/ai-feature-rehearsal.zip) | 偽の AI で、残高切れや途中で切れた回答など 24 通りを試し、本物の回答の正しさも調べる | AI 機能が失敗したときの動きと、社外に送る内容を確かめたいとき |
| [web-page-check](skills/web-page-check/)<br>[ダウンロード](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/web-page-check.zip) | 表示崩れ、反応しないボタン、切れたリンク、読みにくい文字、速度などを一度に調べる | Web ページを公開する前 |
| [role-tryout](skills/role-tryout/)<br>[ダウンロード](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/role-tryout.zip) | 上司、新人、現場、お客様になりきり、画面に見えるものだけで最後まで操作する | 使う人がどこで迷うかを知りたいとき |
| [cover-all-angles](skills/cover-all-angles/)<br>[ダウンロード](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/cover-all-angles.zip) | これまでの話を漏れなく集めてから、誰も気づいていない点を探す | 計画や一覧を渡す前の抜け漏れチェック |
| [publish-code-check](skills/publish-code-check/)<br>[ダウンロード](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/publish-code-check.zip) | 鍵、会社名、顧客名、写真の位置情報、古い履歴などを探す | コードを公開する前、社外に渡す前 |
| [demo-rehearsal](skills/demo-rehearsal/)<br>[ダウンロード](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/demo-rehearsal.zip) | デモの操作を自動で通し、当日の日付でも試し、台本と予備の PDF を作る | 人前でデモをする前 |

Web ページやシステムができあがったときは、web-page-check、role-tryout、cover-all-angles の順がおすすめです。小さな直しには要りません。

手順書（SKILL.md）は中国語ですが、日本語で頼めば日本語で答えます。

![左：回せる 3D の分解図。中：同じページをスマートフォンで見たところ。右：Web ページの点検で見つかった問題の一部](docs/examples.jpg)

## 入れ方

**claude.ai のチャットで使う（コマンド不要）**

1. 上の表で、使いたい skill の「ダウンロード」を押します。zip は展開しません。
2. Claude の設定にある Skills で、その zip をアップロードします。
3. あとはふだんの言葉で頼むだけです。チャットではブラウザーなどの道具が動かないことがありますが、手順どおりには進められます。

**自分のパソコンの Claude Code で使う**：[8 個まとめて（rehearsal-skills-all.zip）](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/rehearsal-skills-all.zip) をダウンロードして展開し、中のフォルダーを `~/.claude/skills/`（Windows は `C:\Users\ユーザー名\.claude\skills\`）に入れます。

**Claude の Project で使う**：このリポジトリをプロジェクトのリポジトリ一覧に加えると、次に始める会話から使えます。

別のソフトが必要なものもあり、足りないときはその場で知らせます。

- web-page-check、role-tryout、demo-rehearsal、scroll-film-page：Node.js と Playwright。scroll-film-page は ffmpeg も使います。
- publish-code-check：Python 3.10 以上。
- windows-double-click：Linux コンテナーの中だけで動きます。root 権限と約 2 GB の空きが必要です。

## 困ったとき

まず [Issues](https://github.com/zhufu0801-sudo/rehearsal-skills/issues?q=is%3Aissue) で同じ報告がないか探し、なければ新しく作って、起きたことと再現手順を書いてください。

## ライセンス

[MIT](LICENSE)。参考にした skill は [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) にあります。例に出てくる会社、人名、型番、データはすべて架空です。
