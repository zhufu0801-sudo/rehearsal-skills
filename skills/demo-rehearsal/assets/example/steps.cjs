// 步骤文件的例子。原样能跑：node scripts/rehearse.cjs assets/example/steps.cjs /tmp/out --day 2027-01-29
module.exports = {
  title: '在庫を出すと、すぐ数が合う', // 备份 PDF 的封面
  subtitle: '倉庫システム',
  note: 'データはすべて架空の見本です', // 每页下面都有

  // 要开的程序。{port} 会换成空着的端口，{tmp} 换成临时文件夹，别的程序的网址写 {名字.url}。
  // 已经开着的，或者公开的网站，只写 url，不写 start。
  apps: {
    stock: {
      cwd: '.', // 相对这个文件
      start: 'node server.cjs',
      env: { PORT: '{port}', DATA_DIR: '{tmp}' },
      url: 'http://localhost:{port}/',
    },
  },

  // 演示时不走、但对方可能要求点开的页，拿来比两天有没有变：程序的名字 → 地址
  pages: { stock: ['/'] },

  // 浏览器要放大到 150% 演示的，写 size: { width: 960, height: 540 }（1440×810 除以 1.5）

  // 每一步：点什么、必须看到什么、不该看到什么。
  //   say 是备份 PDF 上的一句话；action 是给人看的「点哪里」；seconds 是这步讲多久；skip 是时间不够时跳过
  //   do 里能用 click、fill、choose、show（滚到看得见）、openTab（点会开新标签页的链接），
  //   或者直接用 page（Playwright）。换页以后，先等一个只有新页才有的字，再做下一个动作
  steps: [
    {
      title: '在庫を見る',
      say: 'いまある数と、次の入荷日が一画面で分かります。',
      action: '不用点，指着「次の入荷」',
      seconds: 25,
      do: async ({ show }) => show('パッキン'),
      see: ['13 個', '次の入荷'],
    },
    {
      title: '1個出す',
      say: 'ボタンを押すと、在庫がその場で1個減ります。',
      action: 'パッキン那一行的「出す」',
      seconds: 20,
      do: async ({ click }) => click('パッキンを出す'),
      see: ['パッキンを1個出しました', '12 個'],
      gone: ['13 個'],
    },
    {
      title: '在庫がないものは出せない',
      say: '在庫が0のものは、ボタンではなく入荷日が出ます。',
      skip: true,
      do: async ({ show }) => show('ベルト'),
      see: [/ベルト\s+0 個\s+次の入荷/],
    },
  ],
};
