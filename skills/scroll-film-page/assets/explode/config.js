// 内容都在这里改；网页标题（title）、画面说明（canvas 的 aria-label）和最下面的说明在 index.html。
// 例子是代码搭的电机；换成自己的模型时，把 model 写成 'model.glb'。
export const PAGE = {
  model: null,
  srgbColors: false, // 颜色发白、像蒙了一层雾时改成 true（有的软件导出的颜色没有换算）
  bg: '#eceae5',
  dark: false, // 深色的底要改成 true，字才会变成浅色
  view: { wide: [0.42, 0.34, 1], tall: [1, 0.55, 0.8] }, // 从哪个方向看：[左右, 上下, 前后]。竖屏斜一点，长的东西才放得下
  zoom: 1, // 机器在画面里的大小，1.2 是大两成
  room: 0.28, // 电脑上拆开以后，两边给标注留的地方。零件斜着排、角上本来就空时写 0，机器会更大

  // 零件。左边写模型里那一块的名字；没有名字的块、几块合成一个零件的，左边随便起，另写 nodes: ['#12', '#15']。
  // 编号和样子用 scripts/parts.cjs 看。
  //   stage    拆的先后：0 先动。按真的拆机顺序：外壳和盖子 → 轴承、固定的部分 → 里面会转的
  //   explode  拆开后挪多远 [左右, 上下, 前后]。整台最长的那边算 1
  //   shell    外壳：透视时变半透明，剖开时被切掉一半
  //   anchor   标注指在零件外框的哪里 [左右, 下上, 后前]，都是 0～1；不写是上面正中间
  //   side     标注排在画面的 'left' 还是 'right'；不写就看零件在哪边
  //   at       标注固定在画面的哪个高度，0 最上 1 最下。线从别的零件上穿过去时用
  //   label    写 false 就不标，点到才显示名字。左右对称的两个只标一个
  //   small    写 true 就在手机上不编号。小零件挤在一起时用
  //   color    换颜色，例如 '#8b9097'；metal、rough 是金属感和粗糙度，0～1。设计软件导出的颜色常常是乱的
  // 手机放不下标注，会改成零件上的编号和下面的名单，编号按拆的先后，同名的用同一个
  parts: {
    housing: { name: 'ハウジング', note: '冷却フィン付きの外枠', stage: 0, explode: [0, 0.52, 0], shell: true, anchor: [0.5, 0.9, 0.7] },
    'front shield': { name: '前側カバー', note: '軸受を支える', stage: 0, explode: [1.35, 0, 0], shell: true, anchor: [0.5, 0.92, 0.7] },
    'rear shield': { name: '後側カバー', stage: 0, explode: [-0.52, 0, 0], shell: true, anchor: [0.5, 0.08, 0.7] },
    'fan cover': { name: 'ファンカバー', stage: 0, explode: [-1, 0, 0], shell: true },
    fan: { name: '冷却ファン', note: 'フィンに風を送る', stage: 1, explode: [-0.75, 0, 0] },
    'front bearing': { name: '軸受', note: '回転軸の位置を保つ', stage: 1, explode: [0.96, 0, 0] },
    'rear bearing': { stage: 1, explode: [-0.35, 0, 0] },
    stator: { name: '固定子', note: '銅の巻線で磁界を作る', stage: 1, explode: [0, 0, 0], anchor: [0.7, 0.92, 0.7], side: 'right' },
    rotor: { name: '回転子', note: '磁界に引かれて回る', stage: 2, explode: [0.68, 0, 0], anchor: [0.4, 0.97, 0.5] },
  },

  // 滚动：screens 滚几屏；keys 是「滚到哪里 → 拆开多少」，0 装好，1 全拆开。同一个数写两次就停住。
  overlap: 0.5, // 前一批动到一半，后一批就开始
  oneByOne: null, // 要一批一批拆、每批停一下，写 [0.05, 0.6]：滚到 0.05 开始，0.6 拆完。keys 只看后面的，screens 写批数加 4
  screens: 6,
  // prettier-ignore
  keys: [[0, 0], [0.12, 0], [0.5, 1], [0.72, 1], [0.86, 0], [1, 0]],
  labels: [0.48, 0.74], // 标注什么时候出现
  xray: null, // 什么时候透视，例如 [.84, .97]
  cut: [0.86, 1], // 什么时候剖开外壳，切掉对着镜头的一半。要切别的地方，加一行 cutNormal: [0, 0, -1]，这是切掉朝 +Z 的一半

  // 说明：at 是从滚到哪里显示到哪里。用了 oneByOne 时也可以写 stage: 0，跟着那一批出现
  captions: [
    { at: [0, 0.1], html: '<h1>モーターの中身</h1><p>スクロールすると分解します。横に動かすと回せます。</p>' },
    { at: [0.16, 0.46], html: '<h2>外側から順番に</h2><p>カバー、軸受、回転子。実際に分解する順番です。</p>' },
    { at: [0.86, 1], html: '<h2>組み立てた状態で、中を見る</h2>' },
  ],
};
