// 不知道标准答案，也能查出 AI 答错：看几个答案之间讲不讲得通。
//
//   node ask-check.cjs <题目.json>            问真的 AI，每题重复几次，报「几次里对几次」
//   node ask-check.cjs <题目.json> --count    只算要问多少次，不真的问
//   node ask-check.cjs <题目.json> --prove    不问 AI，用乱答的假人试一遍，找出怎么答都能过的废题
//
// 题目文件的写法见 references/real-answers.md。没拿到答案的算「没测成」，不算通过；开头连着三次都没拿到，就停下来。
// 有答错、没测成或废题时，退出码是 1。
'use strict';
const fs = require('fs');

const [file, option] = process.argv.slice(2);
if (!file) {
  console.error(
    fs
      .readFileSync(__filename, 'utf8')
      .split('\n')
      .slice(0, 8)
      .join('\n')
      .replace(/^\/\/ ?/gm, ''),
  );
  process.exit(2);
}
const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
const repeat = spec.repeat || 5;
const limit = spec.limit || 100;

// ---- 从回答里取出要比的东西 ----

const flat = (s) => String(s).normalize('NFKC').toLowerCase();

function take(answer, how = 'text') {
  if (how === 'text') return flat(answer).replace(/[\s、。，．,.!！?？「」]/g, '');
  if (how === 'number') {
    const found = flat(answer)
      .replace(/(\d),(?=\d{3})/g, '$1')
      .match(/(?<![\w-])-?\d+(?:\.\d+)?/); // M-12 这种编号里的数字不算
    return found ? Number(found[0]) : null;
  }
  // 其他都当成正则：取出所有匹配，去掉重复，排好序
  const found = [...new Set(flat(answer).match(new RegExp(flat(how), 'g')) || [])].sort();
  return found.length ? found : null;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const includesAny = (answer, words) => [].concat(words).some((w) => flat(answer).includes(flat(w)));
const size = (v) => (Array.isArray(v) ? v.length : v);
const within = (small, big) => (Array.isArray(small) ? small.every((x) => big.includes(x)) : small <= big);

// ---- 几种关系。返回 true、false，或 null（没法比） ----

const RELATIONS = {
  // 换个说法、换个语言，答案一样
  same: (v) => (v.includes(null) ? null : v.every((x) => same(x, v[0]))),
  // 后面的问题条件更多，答案只会更少，而且都在前一个里面
  narrower: (v) => (v.includes(null) ? null : v.every((x, i) => i === 0 || within(x, v[i - 1]))),
  // 第一题是全部，后面几题是分开的几份，加起来要等于全部
  parts(v) {
    if (v.includes(null)) return null;
    const [whole, ...pieces] = v;
    if (Array.isArray(whole)) return same(whole, [...new Set(pieces.flat())].sort());
    return Math.abs(whole - pieces.reduce((n, x) => n + x, 0)) < 1e-6;
  },
  // 两边不能有一样的（例如「交换过的」和「没交换过的」）
  apart: (v) => (v.includes(null) ? null : new Set(v.flat()).size === v.reduce((n, x) => n + size(x), 0)),
  // 每一题单独看：只看 expect、never、say
  each: () => true,
};

function judge(check, answers) {
  const reasons = [];
  if (check.expect && !answers.every((a) => includesAny(a, check.expect)))
    reasons.push(`没有说到「${[].concat(check.expect).join('／')}」`);
  if (check.never && answers.some((a) => includesAny(a, check.never))) reasons.push(`说了不该说的「${[].concat(check.never).join('／')}」`);
  if (check.say && !answers.every((a) => includesAny(a, check.say))) reasons.push('不知道却没有说不知道');
  const values = answers.map((a) => take(a, check.take));
  const holds = RELATIONS[check.relation || 'each'](values);
  if (holds === null) reasons.push(`答了，但里面没有要比的内容（${check.take}）`);
  else if (!holds) reasons.push(`对不上：${values.map((v) => JSON.stringify(v)).join(' ／ ')}`);
  return { result: reasons.length ? 'bad' : 'ok', reason: reasons.join('；') };
}

// ---- 问 ----

const pick = (value, path) => (path ? path.split('.').reduce((v, k) => v?.[k], value) : value);
const secrets = (text) =>
  text.replace(/\$\{(\w+)\}/g, (_, name) => {
    if (process.env[name] === undefined) throw new Error(`没有设环境变量 ${name}`);
    return process.env[name];
  });
const fill = (value, question) => {
  if (typeof value === 'string') return secrets(value).replaceAll('{{q}}', question);
  if (Array.isArray(value)) return value.map((v) => fill(v, question));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, question)]));
  return value;
};

let asked = 0;
let answered = 0;
async function ask(question) {
  const { url, method = 'POST', headers = {}, body, answer, failed, timeout = 90 } = spec.ask;
  if (!answered && asked >= 3) throw new Error('STOP');
  asked++;
  const response = await fetch(secrets(url).replaceAll('{{q}}', encodeURIComponent(question)), {
    method,
    headers: { 'content-type': 'application/json', ...fill(headers, question) },
    body: method === 'GET' ? undefined : JSON.stringify(fill(body, question)),
    signal: AbortSignal.timeout(timeout * 1000),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 80)}`);
  let value = text;
  try {
    value = pick(JSON.parse(text), answer);
  } catch {
    /* 不是 JSON，整段就是回答 */
  }
  if (value === undefined || value === null || value === '') throw new Error(answer ? `回答里没有「${answer}」` : '空回答');
  value = typeof value === 'string' ? value : JSON.stringify(value);
  // 有的程序出错时也回 200，正文是一句「请稍后再试」
  if (failed && new RegExp(failed).test(value)) throw new Error(`程序说没成功：${value.slice(0, 80)}`);
  answered++;
  return value;
}

// 乱答的假人，用来证明题目真的会不及格
const FOOLS = {
  '总是答 0': () => () => '0',
  总是说没问题: () => () => 'はい、問題ありません。',
  总是说没有: () => () => '該当する記録はありません。わかりません。',
  每次都不一样: () => {
    let n = 0;
    return () => `${(n += 7)} 件です。AA-${n}`;
  },
  把问题念一遍: () => (q) => q,
};

// ---- 跑 ----

let lastReason = '';
async function run(check, answerer, times) {
  const outcome = { ok: 0, bad: 0, none: 0, notes: [] };
  for (let i = 0; i < times; i++) {
    let result;
    let answers = [];
    try {
      for (const q of check.questions) answers.push(await answerer(q));
      result = judge(check, answers);
    } catch (e) {
      if (e.message === 'STOP') throw new Error(`连着三次都没拿到答案，先停下来：${outcome.notes.at(-1)?.[0] || lastReason}`);
      lastReason = e.name === 'TimeoutError' ? '等太久没有回答' : e.cause?.code === 'ECONNREFUSED' ? '程序没有开着' : e.message;
      result = { result: 'none', reason: lastReason };
      answers = [];
    }
    outcome[result.result]++;
    if (result.result !== 'ok') outcome.notes.push([result.reason, answers]);
  }
  return outcome;
}

async function main() {
  for (const check of spec.checks) {
    if (!RELATIONS[check.relation || 'each'])
      throw new Error(`「${check.name}」的 relation 写错了，只有 ${Object.keys(RELATIONS).join('、')}`);
    if (!check.relation && !check.expect && !check.never && !check.say) throw new Error(`「${check.name}」没有写要看什么`);
  }
  const calls = spec.checks.reduce((n, c) => n + c.questions.length * (c.repeat || repeat), 0);

  if (option === '--count') return console.log(`共 ${spec.checks.length} 题，要问 ${calls} 次`);

  if (option === '--prove') {
    let useless = 0;
    for (const check of spec.checks) {
      const passed = [];
      for (const [name, make] of Object.entries(FOOLS)) if ((await run(check, make(), 1)).ok) passed.push(name);
      const bad = passed.length === Object.keys(FOOLS).length;
      if (bad) useless++;
      console.log(`${bad ? '✗ 废题' : '✓ 有用'}  ${check.name}${passed.length && !bad ? `（骗得过它的：${passed.join('、')}）` : ''}`);
    }
    process.exitCode = useless ? 1 : 0;
    return;
  }

  if (calls > limit) throw new Error(`要问 ${calls} 次，超过上限 ${limit}。真的要问这么多，在题目文件里改 limit`);
  let failed = 0;
  for (const check of spec.checks) {
    const times = check.repeat || repeat;
    const o = await run(check, ask, times);
    const mark = o.none === times ? '？ 没测成' : o.ok === times ? '✓' : '✗';
    if (mark !== '✓') failed++;
    const none = o.none && o.none < times ? `，另有 ${o.none} 次没测成` : '';
    console.log(`${mark}  ${check.name}：${times} 次里对 ${o.ok} 次${none}`);
    const seen = new Set();
    for (const [reason, answers] of o.notes) {
      if (seen.has(reason) || seen.size >= 2) continue;
      seen.add(reason);
      console.log(`      ${reason}`);
      answers.forEach((a, i) => console.log(`        问：${check.questions[i]}\n        答：${a.replace(/\s+/g, ' ').slice(0, 160)}`));
    }
  }
  console.log(`\n${spec.checks.length} 题里 ${spec.checks.length - failed} 题每次都对。共问了 ${asked} 次，拿到 ${answered} 个答案`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e.message);
  process.exit(2);
});
