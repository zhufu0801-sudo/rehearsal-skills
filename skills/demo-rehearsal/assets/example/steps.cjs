// 步骤文件的例子。原样能跑：node scripts/rehearse.cjs assets/example/steps.cjs /tmp/out --day 2027-01-29
module.exports = {
  title: '在庫を出すと、すぐ数が合う', // 备份 PDF 的封面
  subtitle: '倉庫システム',
  note: 'データはすべて架空の見本です', // 每页下面都有

  // 要开的程序。{port} 会换成空着的端口，{tmp} 换成临时文件夹，别的程序的网址写 {名字.url}。
  // 已经开着的，或者公开的网站，只写 url，不写 start。
  // 只有一个网页文件、没有程序的：site: { url: 'index.html?lang=ja' }，路径从这个文件算起。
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

  // 看不看得见按 1440×810 的画面算。浏览器要放大到 150% 演示的，写 size: { width: 960, height: 540 }（1440×810 除以 1.5）

  // 每一步：点什么、必须看到什么、不该看到什么。
  //   say 是备份 PDF 上的一句话；action 是给人看的「点哪里」；seconds 是这步讲多久；skip 是时间不够时跳过
  //   do 里能用 click、fill、choose、show（滚到看得见）、openTab（点会开新标签页的链接），
  //   或者直接用 page（Playwright）。换页以后，先等一个只有新页才有的字，再做下一个动作
  //   要点的东西最多等 15 秒，see 里的字最多等 8 秒。动画更长的写 within: 40000，不要按这台电脑的速度写死秒数。
  //   字先出来、画面还在动的，写 wait: 2000，停一下再截图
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
