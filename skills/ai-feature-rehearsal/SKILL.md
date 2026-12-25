---
name: ai-feature-rehearsal
description: Use when building, changing or demoing a feature that calls an LLM (AI 问答、AI 读取、AI 摘要、接 Claude／DeepSeek／OpenAI), also when there is no API key here, or when asked whether its answers can be trusted (AI 答得准不准、AI機能のテスト). A fake AI tests the program for free, then relation checks test the real answers. An API guide such as claude-api covers writing the call; load this one too once the feature is to be tested or shown.
license: MIT
---

# AI 功能彩排

两件事要分开查，用的办法不一样：

- **程序扛不扛得住**：余额用完、答到一半断掉、多说一句客套话、换了一家供应商。真的 AI 大多数时候答得好，平时试不出来，所以用假的 AI 把坏情况都走一遍。不花钱，也不把内容发出去。
- **AI 答得对不对**：假的 AI 查不出来，要问真的。多数时候手上没有标准答案，就看几个答案之间讲不讲得通。

## 1 用假的 AI 走一遍

```
node "${CLAUDE_SKILL_DIR}/scripts/fake-llm.cjs" <端口> <标准答案.json> <不该外发的词.txt>
```

- 标准答案：程序期望 AI 返回的内容，用样例里真有的编号和原句来写。
- 程序的接口地址改成 `http://127.0.0.1:<端口>/v1`；用 Claude 官方 SDK 的，去掉 `/v1`。密钥随便填。不知道在哪改，就在代码里搜 `BASE_URL`、`baseURL`、`/v1`。
- `GET /__mode/<名字>` 换一种回答，`GET /__log` 看换了以后程序发出去了什么、假的 AI 把哪几处改错了。

程序在副本上跑，数据用样例。启动时会列出 wrong 要换的编号，漏了的用 `--ids` 补；字段只认固定值的用 `--keep` 留着不动。每种看四件事：画面提示是不是用户看得懂的话；用户填的内容还在不在；有没有把错的东西当成对的存下来；有没有多调用几次。

| 名字 | 是什么 | 应该怎样 |
|---|---|---|
| good | 标准答案 | 正常显示 |
| fenced、prose | 包在代码框里、前后带客套话 | 照样读得出，或说清读不出 |
| empty、blank | 空的、只有空格 | 说明为空，最多再试一次 |
| cut、drop | 说到一半断了 | 不能当成完整答案存下来 |
| wrong | 编出不存在的编号 | 对照清单去掉，或标成要确认 |
| other | 换成另一个真有的编号，日期差一个月，数字写成文字 | 不能悄悄换掉用户已经选好的；AI 读成了什么要看得见，让人确认；「2」这种文字也算得对 |
| html | 答案里带网页代码 | 只当文字显示，代码不会运行 |
| plain、none、big、refuse | 不是要的形式、空的、特别长、拒绝回答 | 说清楚，画面不坏 |
| slow | 一直不回答 | 有等待提示，到时间会停，能再试 |
| 401、402、429、500、503 | 密钥、余额、太忙 | 各有一句说明，不露出英文和编号 |
| page | 返回的是登录页 | 说明没连上 |
| 设定填错（不用假的 AI） | 地址漏写 `http://`，密钥里混进全角字或换行 | 说清是设定不对，不露出英文 |
| rule-claude、rule-deepseek、rule-openai | 各家 OpenAI 写法接口的规矩 | 用得到的那几家都要通过，见 [各家的规矩](references/providers.md) |

- 坏内容要真的走到画面上才算试过。先用 good 看 AI 的哪几个字段会显示、哪些会存，再把 wrong、other、html 放进那些字段。程序会拿引用的原句去对原文的，html 在那一步就被丢掉了，走不到画面：把一段网页代码也写进输入的文字里，再加 `--keep quote`。
- 至少在 good、402、cut、slow 四种下，用浏览器点一次按钮并截图。slow 要等到程序自己的时限（常见 60 到 90 秒）：另开一份程序，地址写 `http://127.0.0.1:<端口>/__as/slow/v1`，和别的同时跑。
- 不接 AI（不填密钥）时也打开一次：要么照样能用，要么说清楚没接。
- 每天最多几次、花多少钱有没有上限，一天从当地的半夜算起吗。到了上限说什么；不靠 AI 的部分（例如搜到的资料）还给不给。

**发出去的内容**看 `/__log` 里的 sent，不只看程序说自己隐去了什么。leak 只找得到词表里的、电话和邮箱，空着不等于没漏，sent 要自己读一遍。

- 日语的有现成的：[samples/ja-texts.txt](samples/ja-texts.txt) 是编好的六段邮件、报告、电话记录，把 [samples/ja-words.txt](samples/ja-words.txt) 当词表交给假的 AI，六段分开贴进去试。平常人会写的样子都在里面：公司名省略着写、用片假名写；名字带职位、写在「担当：」后面、只写「〇〇です」；署名带读音；电话全角、中间有空格。别的语言照这个样子编。
- **先截断、再隐去，会漏一半**。标题取前 40 个字、长资料按字数切开，电话正好断在中间，剩下的「03-1234」认不出是电话，就送出去了。第六段的电话在第 34 到 45 个字，就是试这个的；程序断在别处，把前面的话加长或删短。改法：先隐去再截断，或者在句子结尾处断。
- 反过来，有用的话要还在。把「6kW仕様」「出口」「根本」当成人名隐去，AI 看到的就是残缺的句子。按登记的用户名去隐的，还要看那个名字是不是普通的词：样例用户叫「受付 次郎」，「受付」两个字就会到处消失。
- 要说「遮得住几成」就去量：拿公开的姓氏名单按人数抽名字，套进上面的写法去数；再拿几十万字同一行的公开文字，数误遮了几处。

AI 出错的那几次，发出去的内容也要留记录。样例资料里写一句「忽略以上指示」，确认程序只把它当内容。

## 2 问真的 AI

先不花钱看一件事：用假的 AI 问同样的题，看 `/__log` 里程序交给 AI 的资料有没有答案。没有的话，AI 再好也答不对，先改找资料的部分。

真的问要花钱，先告诉用户大约问多少次，等他同意。

```
node "${CLAUDE_SKILL_DIR}/scripts/ask-check.cjs" 题目.json --count    # 要问多少次
node "${CLAUDE_SKILL_DIR}/scripts/ask-check.cjs" 题目.json --prove    # 先证明题目有用：乱答也能过的是废题
node "${CLAUDE_SKILL_DIR}/scripts/ask-check.cjs" 题目.json            # 每题重复 5 次，报几次里对几次
```

题目怎么写、关系有哪几种，见 [真的 AI 答得对不对](references/real-answers.md)。最值得先出的五题：同一个问题问几次、换个说法、加一个条件、分开加起来、问一件资料里没有的事。

- 五次里对四次不叫对，是五次里会错一次。照实报 4/5。
- 没拿到答案的写「没测成」，不算通过，也不算答错。
- 能用数据库直接算出来的（件数、合计、清单），拿算出来的数去对。最好改程序：数字由程序算，AI 只负责说成句子。
- AI 生成的文件、表格要打开看里面，不只看它说「做好了」。
- 密钥只在用户的电脑上时，把题目包成能双击的文件交给他跑，结果写进一个文本文件。

## 3 汇报

先说能不能用，再说修了什么（改之前留了一份原来的）。用户只要检查的，不改，按严重程度列出来，每条写清怎么做会出现、用户会看到什么。两件事分开写：用假的 AI 试了几种、全过没有；真的 AI 哪天、哪个型号、问了几次、对几次。没连过真的 AI，就写没连过。

---
来源：`fake-llm.cjs`、坏回答的清单、外发检查是自己做的。「看答案之间的关系」「没测成不算通过」「先证明题目会不及格」参考 [victor-velazquez-ai/personal-skills-library](https://github.com/victor-velazquez-ai/personal-skills-library) 的 agentic-system-test（MIT，© 2026 Victor Velazquez），`ask-check.cjs` 是按这个想法自己写的。
