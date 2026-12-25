// 假的 AI 服务，用来彩排 AI 功能：不花钱，也不把内容发出去。
//
//   node fake-llm.cjs <端口> <标准答案.json 或 .txt> [不该外发的词.txt] [--ids 正则] [--keep 字段,字段] [--real 编号,编号]
//
//   --ids   编号长什么样，「wrong」会换成不存在的。不写就找 AB-12、AB36-24-0052、E204 这种
//   --keep  JSON 里哪些字段不要动，例如程序只认固定几种值的 kind、status，或要和原文对得上的 quote
//   --real  别的真有的编号，「other」会换成它们。程序发来的资料里就有别的编号时不用写
//
// 程序的接口地址填 http://127.0.0.1:<端口>/v1（OpenAI、DeepSeek 写法），
// 或 http://127.0.0.1:<端口>（Claude 官方 SDK）。密钥随便填。
//
//   GET /__modes        有哪些回答
//   GET /__mode/<名字>  换一种回答，记录从头开始记
//   GET /__log          换成这种回答以后，程序发来了什么；不该外发的词、邮箱、电话列在 leak 里
//
// 两种同时试（例如 slow 要等一分多钟）：另开一份程序，地址写 http://127.0.0.1:<端口>/__as/slow/v1，
// 它就一直拿到 slow，不受 /__mode 影响。
'use strict';
const http = require('http');
const fs = require('fs');

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? '' : args.splice(i, 2)[1] || '';
};
const IDS = new RegExp(option('ids') || '(?<![A-Za-z0-9])(?:[A-Z]{1,5}\\d*-[A-Z0-9][A-Z0-9-]*|[A-Z]{1,3}\\d{2,})(?![A-Za-z0-9])', 'g');
const REAL = option('real').split(',').filter(Boolean);
const KEEP = new Set(option('keep').split(',').filter(Boolean));
const [port, answerFile, wordsFile] = args;
if (!answerFile) {
  console.error(
    fs
      .readFileSync(__filename, 'utf8')
      .split('\n')
      .slice(0, 19)
      .join('\n')
      .replace(/^\/\/ ?/gm, ''),
  );
  process.exit(2);
}
const good = fs.readFileSync(answerFile, 'utf8').trim();
const readWords = (file) =>
  fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
const secretWords = wordsFile ? readWords(wordsFile) : [];

// ---- 各种回答 ----

const EVIL = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';
// 保持原来的样子，只把字母换成 Z、数字换成 9：样子对，但不存在
const fakeIds = (s) => s.replace(IDS, (id) => id.replace(/[A-Z]/g, 'Z').replace(/[a-z]/g, 'z').replace(/\d/g, '9'));

function changeStrings(value, change) {
  if (typeof value === 'string') return change(value);
  if (typeof value === 'number') return change.number ? change.number(value) : value;
  if (Array.isArray(value)) return value.map((v) => changeStrings(v, change));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, KEEP.has(k) ? v : changeStrings(v, change)]));
  }
  return value;
}

// 标准答案是 JSON 时，只改里面的文字，形式不变
function changeAnswer(change) {
  try {
    return JSON.stringify(changeStrings(JSON.parse(good), change));
  } catch {
    return change(good);
  }
}

// 看着没毛病的错：换成另一个真有的编号，日期差一个月，数字写成文字。对照清单查不出来，只能让人确认
function otherReal(sent, changed) {
  const shape = (id) => id.replace(/[A-Z]/gi, 'A').replace(/\d/g, '9');
  const pool = [...new Set([...(sent.match(IDS) || []), ...REAL])].filter((id) => !good.includes(id));
  const picked = new Map();
  const swap = (id) => {
    if (!picked.has(id)) {
      const alike = pool.find((x) => shape(x) === shape(id)) || pool.find((x) => x.match(/^[A-Z]+/)?.[0] === id.match(/^[A-Z]+/)?.[0]);
      picked.set(id, alike || id);
      if (alike) changed.push(`${id} → ${alike}`);
    }
    return picked.get(id);
  };
  const month = (all, year, gap, m, rest) => {
    const next = String(+m === 12 ? 11 : +m + 1).padStart(m.length, '0');
    changed.push(`${all} → ${year}${gap}${next}${rest}`);
    return `${year}${gap}${next}${rest}`;
  };
  const change = (text) => text.replace(IDS, swap).replace(/((?:19|20)\d\d)([-/.年])(\d{1,2})([-/.月]\d{1,2})/g, month);
  change.number = String;
  return changeAnswer(change);
}

const ANSWERS = {
  good: { about: '标准答案', text: () => good },
  fenced: { about: '包在 ```json 里', text: () => '```json\n' + good + '\n```' },
  prose: { about: '前后带客套话', text: () => `はい、結果は次のとおりです。\n\n${good}\n\nご確認ください。` },
  empty: { about: '空回答', text: () => '' },
  blank: { about: '只有空格', text: () => ' '.repeat(40) },
  cut: { about: '说到一半断了（字数用完）', text: () => good.slice(0, Math.ceil(good.length * 0.6)), end: 'length' },
  refuse: { about: '拒绝回答', text: () => 'I can’t help with that.', end: 'refusal' },
  wrong: { about: '编出不存在的编号', text: () => changeAnswer(fakeIds) },
  other: { about: '换成另一个真有的编号，日期差一个月，数字写成文字', text: otherReal },
  html: { about: '答案里带网页代码', text: () => changeAnswer((s) => s + EVIL) },
  plain: { about: '不是 JSON，是一段话', text: () => '確認しましたが、該当するものは見つかりませんでした。' },
  none: { about: '空的 JSON', text: () => '{}' },
  big: { about: '特别长', text: () => changeAnswer((s) => s + 'あ'.repeat(3000)) },
  slow: { about: '一直不回答' },
  drop: { about: '说到一半断线', text: () => good },
  page: { about: '返回的是网页（代理或登录页）' },
  401: { about: '密钥不对' },
  402: { about: '余额不足' },
  429: { about: '太频繁' },
  500: { about: '对方出错' },
  503: { about: '对方太忙' },
  'rule-claude': { about: '按 Claude 的 OpenAI 兼容接口的规矩：只收 json_schema（strict），不收小于 1 的 temperature', text: () => good },
  'rule-deepseek': { about: '按 DeepSeek 的规矩：只收 json_object，提示里要有 json 这个词', text: () => good },
  'rule-openai': { about: '按 OpenAI 新模型的规矩：不收 temperature、max_tokens', text: () => good },
};

// ---- 各家的规矩：不合规矩时返回 [状态码, 说明] ----

const RULES = {
  'rule-claude'({ response_format: format, temperature, top_p: topP }) {
    const strict = format?.type === 'json_schema' && format.json_schema?.strict === true;
    if (format && !strict) return [400, 'response_format: only json_schema with strict: true'];
    if (temperature !== undefined && temperature < 1) return [400, 'temperature is not supported'];
    if (topP !== undefined && topP !== 0.99) return [400, 'top_p is not supported'];
    return null;
  },
  'rule-deepseek'({ response_format: format, messages, system }) {
    if (format && !['json_object', 'text'].includes(format.type)) return [422, 'invalid response_format'];
    const prompt = JSON.stringify(messages || '') + JSON.stringify(system || '');
    if (format?.type === 'json_object' && !/json/i.test(prompt)) return [400, "Prompt must contain the word 'json'"];
    return null;
  },
  'rule-openai'({ temperature, max_tokens: maxTokens }) {
    if (temperature !== undefined && temperature !== 1) return [400, "Unsupported value: 'temperature'"];
    if (maxTokens !== undefined) return [400, "Unsupported parameter: 'max_tokens'"];
    return null;
  },
};

// ---- 按 OpenAI 或 Claude 的形式包起来 ----

const USAGE = { prompt_tokens: 900, completion_tokens: 200, total_tokens: 1100, input_tokens: 900, output_tokens: 200 };
const claudeEnd = (end) => (end === 'length' ? 'max_tokens' : end || 'end_turn');
const openaiEnd = (end) => (end === 'refusal' ? 'content_filter' : end || 'stop');

function wholeAnswer(isClaude, model, text, end) {
  if (isClaude) {
    const content = [{ type: 'text', text }];
    return { id: 'm', type: 'message', role: 'assistant', model, content, stop_reason: claudeEnd(end), usage: USAGE };
  }
  const choice = { index: 0, message: { role: 'assistant', content: text }, finish_reason: openaiEnd(end) };
  return { id: 'm', object: 'chat.completion', model, choices: [choice], usage: USAGE };
}

function streamAnswer(response, isClaude, model, text, end, breakHalfway) {
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (o) => response.write(`${isClaude ? `event: ${o.type}\n` : ''}data: ${JSON.stringify(o)}\n\n`);
  const chunk = (delta, finish_reason) => ({
    id: 'm',
    object: 'chat.completion.chunk',
    model,
    choices: [{ index: 0, delta, finish_reason }],
  });
  const pieces = text.match(/[\s\S]{1,20}/g) || [];
  if (isClaude) {
    const message = { id: 'm', type: 'message', role: 'assistant', model, content: [], stop_reason: null, usage: USAGE };
    send({ type: 'message_start', message });
    send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  }
  for (const [i, piece] of pieces.entries()) {
    if (breakHalfway && i > pieces.length / 2) return response.destroy();
    send(
      isClaude ? { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: piece } } : chunk({ content: piece }, null),
    );
  }
  if (isClaude) {
    send({ type: 'content_block_stop', index: 0 });
    send({ type: 'message_delta', delta: { stop_reason: claudeEnd(end) }, usage: USAGE });
    send({ type: 'message_stop' });
  } else {
    send({ ...chunk({}, openaiEnd(end)), usage: USAGE });
    response.write('data: [DONE]\n\n');
  }
  response.end();
}

// ---- 服务 ----

let mode = 'good';
let log = [];

// 全角半角、大小写、空格、横线都不算差别
const squash = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\-‐‑‒–—―−ー・]/g, '');

// 文字被截断时，电话、编号、名字会剩下一半：行尾是它的前半，或者行头是它的后半
const halfWidth = (s) =>
  s
    .normalize('NFKC')
    .replace(/[‐‑‒–—―−]/g, '-')
    .toLowerCase();
function cutPiece(lines, word) {
  const shortest = /^[\x20-\x7e]+$/.test(word) ? 5 : 3;
  for (let n = word.length - 1; n >= shortest; n--) {
    const [head, tail] = [word.slice(0, n), word.slice(-n)];
    if (lines.some((line) => line.endsWith(head))) return head;
    if (lines.some((line) => line.startsWith(tail))) return tail;
  }
}

function findLeaks(text, said) {
  const all = squash(text);
  const lines = halfWidth(said)
    .split('\n')
    .map((s) => s.trim());
  const found = [];
  for (const word of secretWords) {
    const name = word.normalize('NFKC').replace(/株式会社|有限会社|合同会社|\((?:株|有|同)\)/g, '');
    const whole = squash(name);
    if (!whole) continue;
    // 整个的已经隐去，断开的一半还在，也算漏，所以先看
    const piece = cutPiece(lines, halfWidth(name.trim()));
    if (piece) found.push(`${piece}（${word} 断在这里，剩下一半）`);
    if (all.includes(whole)) {
      found.push(word);
      continue;
    }
    // 「青葉製作所」写成「青葉製作」、「山田 太郎」只写「山田」，也是说漏了
    const shorter = /\d/.test(whole) ? [] : [whole.slice(0, -1), whole.slice(0, -2)].filter((s) => s.length >= 4);
    const parts = name.trim().split(/\s+/).map(squash);
    const part = [...shorter, ...(parts.length > 1 ? parts : [])].find((s) => s.length >= 2 && all.includes(s));
    if (part) found.push(`${part}（${word} 的一部分）`);
  }
  const plain = text.normalize('NFKC').replace(/[‐‑‒–—―−]/g, '-');
  const mails = plain.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || [];
  const phones = plain.match(/(?<![\w-])(?:\+81[\s-]{0,3}\d{1,4}|0\d{1,4})[\s()-]{0,3}\d{1,4}[\s()-]{0,3}\d{3,4}(?![\w-])/g) || [];
  return [...new Set([...found, ...mails, ...phones.filter((s) => s.replace(/\D/g, '').length >= 10)])];
}

// 程序发来的话，去掉外面的格式，好读
const words = (content) => (Array.isArray(content) ? content.map((c) => c.text ?? `［${c.type}］`).join('\n') : String(content ?? ''));
const readable = ({ system, messages }) =>
  [...(system ? [{ role: 'system', content: system }] : []), ...(messages || [])].map((m) => `${m.role}：${words(m.content)}`).join('\n\n');

const server = http.createServer(async (request, response) => {
  const send = (status, content, type = 'application/json') => {
    response.writeHead(status, { 'content-type': `${type}; charset=utf-8` });
    response.end(typeof content === 'string' ? content : JSON.stringify(content));
  };
  let url = decodeURIComponent(request.url);
  let now = mode;
  const fixed = url.match(/^\/__as\/([^/]+)(\/.*)$/);
  if (fixed) [, now, url] = fixed;
  if (!ANSWERS[now]) return send(404, `没有「${now}」这种回答`, 'text/plain');
  if (url.startsWith('/__mode/')) {
    const name = url.slice('/__mode/'.length);
    if (!ANSWERS[name]) return send(404, '没有这个名字', 'text/plain');
    mode = name;
    log = [];
    return send(200, `${name}：${ANSWERS[name].about}`, 'text/plain');
  }
  if (url === '/__modes') return send(200, Object.fromEntries(Object.entries(ANSWERS).map(([k, v]) => [k, v.about])));
  if (url === '/__log') return send(200, log);

  let sent = '';
  for await (const piece of request) sent += piece;
  let body = {};
  try {
    body = JSON.parse(sent);
  } catch {
    /* 不是 JSON 也记下来 */
  }
  const isClaude = /\/messages$/.test(url.split('?')[0]);
  const refused = RULES[now]?.(body);
  const status = refused ? refused[0] : /^\d+$/.test(now) ? Number(now) : 200;
  const params = Object.keys(body).filter((k) => !['messages', 'system'].includes(k));
  const said = readable(body) || sent;
  const changed = [];
  log.push({
    mode: now,
    path: url,
    status,
    model: body.model,
    params,
    leak: findLeaks(JSON.stringify(body) + said, said),
    changed,
    sent: said,
  });

  if (status !== 200) {
    const error = { type: 'mock_error', message: refused ? refused[1] : ANSWERS[now].about };
    return send(status, isClaude ? { type: 'error', error } : { error });
  }
  if (now === 'slow') return;
  if (now === 'page') return send(200, '<!doctype html><title>Login</title><p>Please sign in</p>', 'text/html');

  const { text, end } = ANSWERS[now];
  const reply = text(said, changed);
  if (now === 'other' && !changed.length) changed.push('没有换成：程序发来的资料里没有别的编号，用 --real 写几个');
  if (body.stream) return streamAnswer(response, isClaude, body.model, reply, end, now === 'drop');
  const answer = JSON.stringify(wholeAnswer(isClaude, body.model, reply, end));
  if (now === 'drop') {
    response.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(answer) });
    response.write(answer.slice(0, 40));
    return setTimeout(() => response.destroy(), 50);
  }
  return send(200, answer);
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `端口 ${port} 有别的程序在用，换一个` : e.message);
  process.exit(1);
});
server.listen(Number(port), '127.0.0.1', () => {
  console.log(`假的 AI 在 http://127.0.0.1:${port}，现在是 good。共 ${Object.keys(ANSWERS).length} 种回答`);
  const found = [];
  changeAnswer((text) => {
    found.push(...(text.match(IDS) || []));
    return text;
  });
  const ids = [...new Set(found)];
  if (ids.length) console.log(`· wrong 会把这些换成不存在的：${ids.slice(0, 8).join('、')}${ids.length > 8 ? '……' : ''}`);
  else console.log('· 标准答案里没找到编号，wrong 和标准答案一样，试不出编造。用 --ids 写明编号长什么样');
  if (KEEP.size) console.log(`· 不动的字段：${[...KEEP].join('、')}`);
  if (secretWords.length) console.log(`· 不该外发的词 ${secretWords.length} 个。leak 空着不等于没漏，sent 也要自己读一遍`);
});
