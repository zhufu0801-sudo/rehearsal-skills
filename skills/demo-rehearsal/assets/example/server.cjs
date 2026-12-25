// 例子：一个很小的仓库程序。只用来试彩排脚本，数据都是编的。
const http = require('http');
const fs = require('fs');
const path = require('path');

const file = path.join(process.env.DATA_DIR || '.', 'stock.json');
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const load = () => {
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  return [
    { id: 'A-01', name: 'パッキン', count: 13, due: day(12) },
    { id: 'B-07', name: 'ベルト', count: 0, due: day(3) },
  ];
};
const page = (body) => `<!doctype html><html lang="ja"><meta charset="utf-8"><title>倉庫</title>
<style>body{font-family:sans-serif;margin:40px;font-size:20px}td,th{padding:10px 24px;text-align:left;border-bottom:1px solid #ccc}button{font-size:18px;padding:8px 18px}</style>
<main><h1>倉庫</h1><p>今日は ${day(0)}</p>${body}</main></html>`;

http
  .createServer((request, response) => {
    const stock = load();
    const taken = request.method === 'POST' && stock.find((s) => `/out/${s.id}` === request.url);
    if (taken && taken.count > 0) {
      taken.count--;
      fs.writeFileSync(file, JSON.stringify(stock));
      return response.writeHead(303, { location: `/?done=${taken.id}` }).end();
    }
    const done = stock.find((s) => request.url === `/?done=${s.id}`);
    const rows = stock.map((s) => {
      const button = s.count ? `<form method="post" action="/out/${s.id}"><button>${s.name}を出す</button></form>` : `次の入荷 ${s.due}`;
      return `<tr><td>${s.id}</td><td>${s.name}</td><td>${s.count} 個</td><td>${button}</td></tr>`;
    });
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(
      page(
        `${done ? `<p>${done.name}を1個出しました</p>` : ''}<table><tr><th>品番</th><th>品名</th><th>在庫</th><th></th></tr>${rows.join('')}</table>`,
      ),
    );
  })
  .listen(process.env.PORT || 3000);
