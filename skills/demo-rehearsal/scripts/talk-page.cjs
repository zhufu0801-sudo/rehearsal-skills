#!/usr/bin/env node
// 把台词稿变成手机上能练的网页：node talk-page.cjs 稿子.txt 输出.html
// 稿子的写法见 references/talk-page.md。会列出漏标假名的字，和每一节慢慢说要几秒。
'use strict';
const fs = require('fs');
const path = require('path');

const [, , source, output] = process.argv;
if (!source || !output) {
  console.error('用法: node talk-page.cjs 稿子.txt 输出.html');
  process.exit(2);
}

const CHARS_PER_SECOND = 280 / 60; // 日语慢慢说，每分钟约 280 字
const KANJI = '一-龯々〆ヶ';
const KANA = 'ぁ-んァ-ヶー・ ';
const LATIN = '[A-Za-z0-9０-９][A-Za-z0-9０-９.,+#/-]*';
// 汉字[かんじ]、13個[じゅうさんこ]、Node.js[ノード]；｜ 写在哪里，假名就从哪里开始标
const WITH_KANA = new RegExp(`｜([^｜\\[\\]]+)\\[([${KANA}]+)\\]|((?:[${KANJI}]+|${LATIN})+)\\[([${KANA}]+)\\]`, 'g');

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ruby = (s) => escape(s).replace(WITH_KANA, (_, a, b, c, d) => `<ruby>${a || c}<rt>${b || d}</rt></ruby>`);
const plain = (s) => s.replace(WITH_KANA, (_, a, b, c) => a || c);
// 日语 | 中文。全角的 ｜ 前面有空格才算分隔，紧贴着字的是标假名用的
const split = (s) => s.split(/\s*\|\s*|\s+｜\s*/);
const pair = (s, extra = '') => {
  const [ja, zh] = split(s);
  return `<p class="ja ${extra}" lang="ja">${ruby(ja)}</p>${zh ? `<p class="zh">${escape(zh)}</p>` : ''}`;
};

let title = '';
let tip = '';
let html = '';
let list = '';
let inSection = false;
let inMore = false;
const missing = []; // 漏标读法的
const sections = []; // 每一节要背的句子

function closeList() {
  if (list) html += `</${list}>`;
  list = '';
}
function openList(tag, name) {
  if (list === tag) return;
  closeList();
  html += `<${tag} class="${name}">`;
  list = tag;
}
function closeSection() {
  closeList();
  if (inMore) html += '</details>';
  if (inSection) html += '</section>';
  inMore = inSection = false;
}

function checkKana(line, number) {
  const left = split(line)[0]
    .replace(/^(\d+\.|[QAXO□])\s+/, '')
    .replace(WITH_KANA, '');
  const kanji = left.match(new RegExp(`[${KANJI}]+`, 'g'));
  const numbers = left.match(/[0-9０-９][0-9０-９.,]*(?:[A-Za-zμ%％℃]+|つ)?/g);
  if (kanji) missing.push(`${number} 行：汉字没标假名「${kanji.join('、')}」`);
  if (numbers) missing.push(`${number} 行：数字没写读法「${numbers.join('、')}」`);
}

// 每种开头怎么变成网页，从上往下试
const RULES = [
  [/^title:\s*(.+)/, (m) => void (title = m[1])],
  [/^tip:\s*(.+)/, (m) => void (tip = m[1])],
  [
    /^# (.+?)(\s*\{hide\})?$/,
    (m) => {
      closeSection();
      html += `<section${m[2] ? ' class="say"' : ''}><h2>${ruby(m[1])}</h2>`;
      inSection = true;
      sections.push({ name: plain(m[1]), lines: [] });
    },
  ],
  [/^## (.+)/, (m) => block(`<h3>${ruby(m[1])}</h3>`)],
  [
    /^more:\s*(.+)/,
    (m) => {
      block(`${inMore ? '</details>' : ''}<details><summary>${escape(m[1])}</summary>`);
      inMore = true;
    },
  ],
  [
    /^(\d+)\.\s+(.+)/,
    (m) => {
      openList('ol', 'line');
      html += `<li><span class="no">${m[1]}</span><div>${pair(m[2])}</div></li>`;
      sections.at(-1)?.lines.push(plain(split(m[2])[0]));
    },
  ],
  [
    /^□\s*(.+)/,
    (m) => {
      openList('ul', 'did');
      html += `<li><div>${pair(m[1])}</div></li>`;
    },
  ],
  [/^-- (.+)/, (m) => block(`<p class="cut">${escape(m[1])}</p>`)],
  [
    /^- □\s*(.+)/,
    (m) => {
      openList('ul', 'todo');
      html += `<li><label><input type="checkbox"><span>${ruby(m[1])}</span></label></li>`;
    },
  ],
  [
    /^- (.+)/,
    (m) => {
      openList('ul', 'plain');
      html += `<li>${ruby(m[1])}</li>`;
    },
  ],
  [
    /^([QAXO])\s+(.+)/,
    (m) => {
      const tag = { Q: '问', A: '答', X: '别说', O: '改成' }[m[1]];
      block(`<div class="row ${m[1]}"><span class="tag">${tag}</span><div>${pair(m[2], m[1] === 'X' ? 'mute' : '')}</div></div>`);
    },
  ],
  [/^※\s*(.+)/, (m) => block(`<p class="note">${ruby(m[1])}</p>`)],
  [
    /^!\s*([^|｜]+?)(?:\s*[|｜]\s*(.+))?$/,
    (m) => {
      const file = path.resolve(path.dirname(source), m[1]);
      const kind = /png$/i.test(file) ? 'png' : /webp$/i.test(file) ? 'webp' : 'jpeg';
      const note = escape(m[2] || '');
      const data = fs.readFileSync(file).toString('base64');
      block(
        `<figure><img alt="${note}" src="data:image/${kind};base64,${data}">${note ? `<figcaption>${note}</figcaption>` : ''}</figure>`,
      );
    },
  ],
];
function block(text) {
  closeList();
  html += text;
}

for (const [i, raw] of fs.readFileSync(source, 'utf8').split(/\r?\n/).entries()) {
  const line = raw.trim();
  if (!line) continue;
  if (/^(\d+\.|[QAXO□])\s/.test(line)) checkKana(line, i + 1);
  const rule = RULES.find(([pattern]) => pattern.test(line));
  if (rule) rule[1](line.match(rule[0]));
  else block(`<p>${ruby(line)}</p>`);
}
closeSection();

const css = `
:root { --ink: #15211f; --soft: #56635f; --line: #d8dfdc; --accent: #0a6273; --pale: #e7f1f3; --bad: #b23a08 }
* { box-sizing: border-box }
body { margin: 0; background: #f3f5f4; color: var(--ink); -webkit-text-size-adjust: 100%;
  font: 16px/1.75 "PingFang SC", "Microsoft YaHei", "Noto Sans SC", "WenQuanYi Zen Hei", sans-serif }
[lang=ja] { font-family: "Hiragino Sans", "Yu Gothic UI", Meiryo, "Noto Sans JP", "IPAPGothic", sans-serif }
main { max-width: 760px; margin: 0 auto; padding: 28px 16px 56px }
h1 { font-size: 1.5rem; margin: 0 0 6px }
h2 { font-size: 1.22rem; margin: 0 0 10px }
h3 { font-size: 1rem; margin: 20px 0 4px }
p { margin: 0 0 10px }
section { background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 20px 20px 14px; margin: 18px 0 }
rt { font-size: .58em; color: var(--soft) }
.ja { font-size: 1.14rem; line-height: 2.05; margin: 0 }
.zh { color: var(--soft); font-size: .93rem; line-height: 1.65; margin: 0 0 6px }
.note { font-size: .88rem; color: var(--soft); border-left: 3px solid var(--line); padding-left: 10px }
.cut { padding: 6px 12px; background: var(--pale); border-radius: 8px; font-size: .9rem; margin: 8px 0 }
ol, ul { list-style: none; margin: 0; padding: 0 }
li { padding: 8px 0; border-top: 1px solid var(--line) }
li:first-child { border-top: 0 }
.line li, .did li, .row { display: grid; grid-template-columns: 44px 1fr }
.row { padding-top: 6px }
.row.Q, .row.X { border-top: 1px solid var(--line); margin-top: 8px }
.no { width: 25px; height: 25px; border-radius: 50%; background: #10272c; color: #fff; font: 700 .85rem/25px sans-serif;
  text-align: center; margin-top: 12px }
.did li:before { content: ""; width: 18px; height: 18px; border: 2px solid var(--soft); border-radius: 4px; margin-top: 13px }
.todo label { display: grid; grid-template-columns: 34px 1fr; align-items: start; cursor: pointer }
.todo input { width: 20px; height: 20px; margin: 4px 0 0; accent-color: var(--accent) }
.todo input:checked + span { color: var(--soft) }
.tag { font-size: .82rem; font-weight: 700; color: var(--accent); margin-top: 12px }
.Q .ja { font-weight: 700; color: var(--accent) }
.X .tag, .X .ja { color: var(--bad) }
.X .ja { text-decoration: line-through }
figure { margin: 12px 0 }
img { display: block; width: 100%; border: 1px solid var(--line); border-radius: 8px }
figcaption { font-size: .88rem; color: var(--soft) }
details { border-top: 1px solid var(--line); margin-top: 14px; padding-top: 12px }
summary { cursor: pointer; font-weight: 700; color: var(--accent) }
button { font: inherit; cursor: pointer; border: 1px solid var(--accent); color: var(--accent); background: #fff }
.hear { padding: 1px 11px; border-radius: 99px; font-size: .8rem; margin-right: 8px }
.toggle { padding: 5px 16px; border-radius: 8px; background: var(--accent); color: #fff; font-size: .92rem; margin-bottom: 6px }
.hide .ja { filter: blur(8px); cursor: pointer; user-select: none }
.hide .ja.on { filter: none }
@media (max-width: 480px) { main { padding: 18px 10px 40px } section { padding: 16px 14px 12px } }
@media print {
  body { background: #fff } section { border: 0; padding: 0 } button { display: none !important }
  .hide .ja { filter: none } .row, li, figure { break-inside: avoid }
}`;

// 在网页里跑的
function practice() {
  for (const section of document.querySelectorAll('.say')) {
    const button = document.createElement('button');
    button.className = 'toggle';
    const name = () => (button.textContent = section.classList.contains('hide') ? '显示日语' : '遮住日语，自己说一遍');
    button.onclick = () => {
      section.classList.toggle('hide');
      for (const shown of section.querySelectorAll('.on')) shown.classList.remove('on');
      name();
    };
    name();
    section.querySelector('h2').after(button);
    section.onclick = (e) => {
      if (!e.target.closest('button')) e.target.closest('.ja')?.classList.toggle('on');
    };
  }
  // 打过的勾下次打开还在
  const boxes = [...document.querySelectorAll('.todo input')];
  const key = `todo ${document.title}`;
  try {
    const done = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    boxes.forEach((box) => (box.checked = done.has(box.nextSibling.textContent)));
    const save = () => localStorage.setItem(key, JSON.stringify(boxes.filter((b) => b.checked).map((b) => b.nextSibling.textContent)));
    boxes.forEach((box) => (box.onchange = save));
  } catch {
    // 不让存的浏览器，勾只留到关掉为止
  }
  addEventListener('beforeprint', () => document.querySelectorAll('details').forEach((d) => (d.open = true)));

  // 手机里有日语语音时，每句加一个「听」
  const speech = window.speechSynthesis;
  let ready = false;
  const addButtons = () => {
    const voices = speech.getVoices().filter((v) => /^ja/i.test(v.lang));
    if (ready || !voices.length) return;
    ready = true;
    for (const line of document.querySelectorAll('p.ja:not(.mute)')) {
      const button = document.createElement('button');
      button.className = 'hear';
      button.textContent = '听';
      button.onclick = () => {
        const copy = line.cloneNode(true);
        for (const e of copy.querySelectorAll('rt, button')) e.remove();
        const words = new SpeechSynthesisUtterance(copy.textContent);
        words.lang = 'ja-JP';
        words.voice = voices.find((v) => v.localService) || voices[0];
        words.rate = 0.85;
        speech.cancel();
        speech.speak(words);
      };
      const next = line.nextElementSibling;
      if (next?.classList.contains('zh')) next.prepend(button);
      else line.append(button);
    }
  };
  if (!speech) return;
  addButtons();
  speech.addEventListener?.('voiceschanged', addButtons);
}

fs.writeFileSync(
  output,
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(plain(title))}</title><style>${css}</style></head><body><main><h1>${ruby(title)}</h1>
${tip ? `<p>${escape(tip)}</p>` : ''}${html}</main><script>(${practice})()</script></body></html>`,
);

const seconds = (lines) => Math.round(lines.join('').length / CHARS_PER_SECOND);
console.log(`写好 ${output}（${Math.round(fs.statSync(output).size / 1024)} KB）`);
for (const { name, lines } of sections.filter((s) => s.lines.length)) {
  const first = lines.length > 4 ? `，前四句约 ${seconds(lines.slice(0, 4))} 秒` : '';
  console.log(`  ${name}：${lines.length} 句，慢慢说约 ${seconds(lines)} 秒${first}`);
}
if (missing.length) console.log(`要补读法的：\n  ${missing.join('\n  ')}`);
