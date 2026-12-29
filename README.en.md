# rehearsal-skills

[简体中文](README.md) ｜ [日本語](README.ja.md) ｜ **English**

Eight skills for Claude. Before you show your work to anyone, Claude clicks through it, checks it and walks through it once, so you find the problems first.

A skill is a folder with instructions for one job, sometimes with tools. Once installed, just talk as usual, for example "check this page before I publish it", and Claude picks the right one.

**Download**: [all eight (zip)](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/rehearsal-skills-all.zip), or one at a time from the table below. See [Install](#install) for how to install.

![Left: a 3D model you can turn and take apart. Middle: the same page on a phone. Right: some of the problems the page check found](docs/examples.jpg)

| Skill | What it does | When it helps |
|---|---|---|
| [scroll-film-page](skills/scroll-film-page/)<br>[Download](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/scroll-film-page.zip) | Makes a page that plays like a film as you scroll, or takes a 3D model apart piece by piece | Explain what is inside a machine with one file |
| [windows-double-click](skills/windows-double-click/)<br>[Download](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/windows-double-click.zip) | Makes tools that start with a double-click and really runs them in a simulated Chinese and Japanese Windows | Avoid garbled text and "nothing happens" before colleagues get it |
| [ai-feature-rehearsal](skills/ai-feature-rehearsal/)<br>[Download](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/ai-feature-rehearsal.zip) | Uses a fake AI to play out 24 failures (no credit left, answer cut off, invented numbers), then checks real answers | Know how your program behaves when the AI fails, and what it sends out |
| [web-page-check](skills/web-page-check/)<br>[Download](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/web-page-check.zip) | One command checks layout, dead buttons, broken links, contrast, speed and sharing | Before publishing a web page |
| [role-tryout](skills/role-tryout/)<br>[Download](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/role-tryout.zip) | Acts as boss, newcomer, shop floor or customer and uses only what is visible on screen | Find where people get stuck |
| [cover-all-angles](skills/cover-all-angles/)<br>[Download](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/cover-all-angles.zip) | Collects everything already said, then looks for what nobody thought of | Before handing over a plan or list |
| [publish-code-check](skills/publish-code-check/)<br>[Download](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/publish-code-check.zip) | Finds keys, company and customer names, photo locations and old history | Before making code public |
| [demo-rehearsal](skills/demo-rehearsal/)<br>[Download](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/demo-rehearsal.zip) | Clicks through the whole demo, tries it with the date of the day, writes a script and a backup PDF | Before a live demo |

For a finished page or system, use web-page-check, then role-tryout, then cover-all-angles. Small fixes need none of them.

The instructions (SKILL.md) are written in Chinese, but Claude answers in the language you use.

## Install

**In claude.ai chat (no command line)**

1. Click "Download" under the skill you want. Do not extract the zip.
2. Open Skills in Claude's settings and upload it.
3. Talk as usual. Tools that need a browser may not run in chat, but the steps still work.

**In Claude Code on your computer**: download [all eight (rehearsal-skills-all.zip)](https://github.com/zhufu0801-sudo/rehearsal-skills/releases/latest/download/rehearsal-skills-all.zip), extract it, and put the folders into `~/.claude/skills/` (on Windows `C:\Users\your name\.claude\skills\`).

**In a Claude Project**: add this repository to the project's repository list. New conversations will have the skills.

Some need other programs and will tell you if one is missing:

- web-page-check, role-tryout, demo-rehearsal, scroll-film-page: Node.js and Playwright; scroll-film-page also needs ffmpeg.
- publish-code-check: Python 3.10 or later.
- windows-double-click: runs only in a Linux container, with root and about 2 GB of space.

## Problems?

Search the [Issues](https://github.com/zhufu0801-sudo/rehearsal-skills/issues?q=is%3Aissue) first. If it is not there, open a new one and say what happened and how to reproduce it.

## License

[MIT](LICENSE). Skills we learned from are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Companies, people, model numbers and data in the examples are made up.
