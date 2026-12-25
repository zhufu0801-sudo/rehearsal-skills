---
name: publish-code-check
description: Use before making a GitHub repo public, pushing to a public repo, or sending a project folder to someone outside (公开仓库、开源、上传 GitHub、把代码发给外面的人、公開前チェック). Finds keys, company and customer names, hidden metadata and old history, keeps to an allow-list, and rehearses a fresh install.
license: MIT
---

# 公开代码前检查

公开以后，删掉也可能已经被别人存下来，所以每次推送前都查，不只第一次。最容易漏的不在代码里：旧的提交记录、压缩包里的 .env、Excel 的隐藏工作表、照片里的拍摄地点、截图上的公司名。

顺序不能倒：先查，再在自己这边从头装一遍，最后才推。推之前哪一步失败都没有代价。

## 1 先看能不能公开

- 上班时写的、用了公司或客户资料的，先请用户确认公司同意。隐去名字不等于可以公开。没确认前设成 Private；Private 再邀请外面的人看，也是给外人看，一样要先确认。
- 用了别人的代码和素材，看许可允不允许。字体、图片、音乐、3D 模型的许可常和代码不一样，分开写。来历不明的拿掉。
- 许可证由用户选。没选之前先不放，并说明后果：没有许可证，别人看得到但不能用。package.json 写了 MIT、却没有 LICENSE 全文的，也要补齐或改掉。

## 2 在副本上做，写一份可以公开的名单

原来的文件夹不动，复制到新文件夹再改。旧的提交记录一律不带，从一次干净的提交开始，推到新建的仓库，不把原来的仓库改成公开。

**名单写可以公开的，不写要删的。** 要删的永远列不全，新加的草稿也会漏进去。不能用 `git add -A`，照 [干净的提交](references/clean-commit.md) 只放名单里的。

## 3 跑脚本（几秒）

```
python3 -I "${CLAUDE_SKILL_DIR}/scripts/scan.py" <文件夹> --words <词表.txt> --allow <名单.txt>
```

词表每行一个不能公开的词：公司名、客户名、同事和用户的真名、地点、型号、内部项目名、内部网址，日文、罗马字、英文、简称都写。先把数据文件、表格、说明翻一遍再列，只凭印象会漏掉客户名。词表放在要公开的文件夹外面。

| 查到什么 | 怎么办 |
|---|---|
| 真的密钥、密码 | 拿掉，换成从 .env 读；请用户去对应网站作废，给出链接。推没推过都要作废。网页里的程序读不了 .env，要改成由服务器去调用 |
| 公司、客户、真名 | 换成一看就是编的名字，数据也重新编，不是只打码。用户自己的名字换成 GitHub 账号名 |
| 电脑路径、内部网址 | 换成 `<项目文件夹>` 这种带尖括号的写法，不要换成另一个像真的名字 |
| 数据库、日志、安装包、内部脚本 | 拿掉，写进 .gitignore |
| 图片、视频 | 每张打开看：公司名、人脸、地址、别人的画面。去掉附带信息 |
| 作者、提交人的邮箱 | 换成 GitHub 的 noreply 邮箱（数字ID+账号名@users.noreply.github.com，在 github.com/settings/emails 看得到） |
| 环境变量对不上 | 代码会读的写进 .env.example，没用到的拿掉 |
| 提交说明里的对话网址、AI 署名 | 公开后别人看得到，问用户留不留 |
| 测试文件里编的密钥 | 确认是编的就留着；最好在运行时拼出来，免得每次都被报 |

改完再跑，到「没有查到要处理的」为止。换别人的名字时，顺手看有没有把原作者要求保留的署名也换掉。

## 4 首页让人一眼看懂

README 开头依次写：一句话是什么、给谁用、有什么用；一张真的画面（样例数据）；怎么开；哪些功能去掉了、数据是编的；许可证。写到的功能，代码里都要找得到；做不到的不写。画面和说明里不留「公開版」「社内用」这种字，会让人知道还有一份内部的。别人的牌子只写「能配合 X 使用」，不放人家的标志。

## 5 当一次陌生人

在一个空文件夹里重新下载一份，照 README 一字不差地装、开、跑测试，用真的浏览器打开看一眼，不只看网页有没有回应。有自动测试的，用同样的步骤先在自己这边跑通。

## 6 推送

- 推到哪个仓库、公开还是不公开，先说清，等用户同意。改成公开由用户自己点。
- 推完用不登录的方式再下载一份，跑一次脚本，看首页图片出不出来。
- 要打版本号，等自动测试变绿以后再打；打过的不改，改动发下一个版本。
- 以后每次更新都从第 3 步开始。

## 7 汇报

先说能不能公开，再说拿掉和改掉了什么。要用户做的事（作废密钥、点公开、填一句话简介）单独列出来。脚本看不出的（画面、归属、合同）写明是怎么确认的。

---
来源：`scan.py` 和第 1、3、7 步是自己做的。名单和暂存清单核对、先清空索引、在自己这边预演、变绿再打版本号参考 [sxie19300-create/dsh-skill-github-open-source-release](https://github.com/sxie19300-create/dsh-skill-github-open-source-release)（MIT，© 2026 sxie19300-create）；首页写法参考 [aakashjariwala/shipshape](https://github.com/aakashjariwala/shipshape)（MIT，© Aakash Jariwala）；保留必须的署名参考 [opspot-ai/opensource-release](https://github.com/opspot-ai/opensource-release)（MIT，© Colton Harris）。没有拷贝它们的代码。
