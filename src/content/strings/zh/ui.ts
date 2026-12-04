// 漫游页（explore）界面上的全部文字。场景里的名称标签与图层说明在 galaxy.ts、cosmic.ts、solar.ts 里。
import type { BrightMode } from '../../../scales/brightness';

export const UI = {
  title: '宇宙漫游',
  home: '← 首页',
  homeTitle: '返回站点首页',
  loading: '正在载入星表…',
  streaming: (pct: number) => `星点陆续传入中 ${pct}%（先到的就是均匀的子样本，画面会逐渐变密）`,
  loadError: (e: string) => `部分数据载入失败：${e}`,
  shown: (stars: string, galaxies: string) =>
    [stars && `${stars} 颗恒星`, galaxies && `${galaxies} 个星系与类星体`].filter(Boolean).join(' · ') || ' ',

  // navigation
  orbit: '◎ 环绕',
  fly: '➤ 漫游',
  orbitTitle: '环绕：围绕一个中心旋转、缩放（F 键切换）',
  flyTitle: '漫游：第一人称飞行，W/S 前后、A/D 平移、拖动转向（F 键切换）',
  slower: '减速（− 键）',
  faster: '加速（+ 键）',
  share: '分享',
  shareTitle: '复制当前视角的网址',
  copied: '已复制',
  panel: '图层与视角',
  verbose: '说明',
  verboseTitle: '显示 / 隐藏各项的说明文字',
  close: '收起面板',
  homeBtn: '把当前尺度的中心（太阳、银心或银河系）移回画面中央，保持距离与方向',
  railUnit: '光年',

  // caption and tours
  minimize: '收起说明',
  expand: '展开说明',
  prev: '上一站（[ 键）',
  next: '下一站（] 键）',
  endTour: '结束导览',
  nextTour: (name: string) => `接着走“${name}” →`,
  fogBack: '✓ 收回：按星系群消除上帝之指',
  fogRelease: '↺ 放开：看原始的红移空间',

  // panel sections
  secTours: '导览',
  secViews: '视角',
  secBright: '亮度',
  secStars: '恒星',
  secGalaxies: '星系',
  secSolar: '太阳系',
  secNb: '太阳邻域',
  secGalaxy: '银河系 · Gaia DR4',
  secCosmic: '宇宙 · 星系巡天',
  secStructure: '结构',
  secDisplay: '显示',
  galaxyHint: '每个点是 Gaia DR4 测到的一颗真实恒星（远处是抽样，一点代表多颗）。点击赫罗图上的区域开关对应的星。',
  cosmicHint: '每个点是一个测到红移的真实星系（或类星体）。各层已互相去重：同一个星系只出现一次。',
  structureHint: '由上面的数据推算或测得的结构：空洞与纤维是巡天团队发布的星表，超星系团轮廓由 2M++ 计算。',

  exposure: '曝光',
  sig: '突出示踪天体',
  sigTitle: '把稀少的变星与星团成员加亮（最多 1000 倍），普通恒星相应调暗',
  method: '按测距方法着色',
  methodTitle: '按测距方法给恒星着色：视差、光谱测光距离、周光关系…',
  lw: '光度加权',
  lwTitle:
    '“光度”模式下星系的亮度依据：0 每个星系一样亮，看星系分布在哪里（原“星系数”）；100% 亮度正比于星系光度，看光与质量集中在哪里',
  comp: '远处补偿',
  compTitle:
    '巡天只能看到足够亮的星系：越远，进入样本的越少。向右按距离加亮远处的星系，补偿这种选择效应（每个巡天按自己的径向密度改正）',
  compDens: '“密度”模式显示原始抽样，不做补偿',
  survey: '按巡天着色',
  surveyTitle: '按所属巡天给星系着色，否则用星系本身的颜色',
  sysStars: '变星归位（星团、矮星系、麦哲伦云）',
  sysStarsTitle:
    '星团、矮星系与麦哲伦云里的变星按单星周光距离会沿视线拉成指向太阳的“针”（也是一种“上帝之指”）；勾选时放回所属系统的距离',
  sysGalaxies: '消除“上帝之指”',
  sysGalaxiesTitle:
    '星系团里的星系各自在团内高速运动，红移把它们沿视线拉成指向我们的“上帝之指”。勾选时按星系群把它们收回团内（星系群表来自各巡天团队）',
  labels: '名称标注',
  spin: '自动旋转',
  sharp: '锐度',
  sharpTitle: '星点的轮廓：向左是柔和的光斑，向右是锐利的点；总亮度不变',
  sharpVal: (v: number) => (v < 0.3 ? '柔和' : v < 0.7 ? '适中' : '锐利'),
  budget: '星点数量',
  budgetTitle: '同时画出的恒星与星系的上限（各自）。手机或集成显卡上调低可以更流畅',
  slab: '切片',
  slabTitle:
    '只显示穿过银河系的一层星系，像经典的巡天“切片图”：所有巡天的观测锥都以银河系为顶点，切片总能切到它们。三维点云叠在一起时，纤维和空洞会被前后的星系填平；切片能让它们清楚地显现出来',
  slabEq: '天赤道切片',
  slabEqTitle: '沿天赤道切开：SDSS 与 DESI 的经典切片，正好穿过北银冠观测锥的中线',
  slabView: '画面视角切片',
  slabViewTitle: '穿过银河系与画面中心、尽量正对屏幕的切片',
  slabW: '切片厚度',
  slabHint: '切片总穿过银河系，固定在空间中；再点一次按钮即关闭',
  sg: '以超星系面为水平面',
  sgTitle: '超星系坐标：以本超星系团所在的平面为水平面。银道坐标：以银河系的盘面为水平面',
  cosmicRings: '距离参考圈（宇宙）',
  galaxyRings: '距离环（银河系）',
  neb: '星云',
  model: '旋臂模型',
  orbits: '轨道',
  small: '小行星与海外天体（约 13.7 万颗）',
  consLines: '星座连线（只在太阳附近看星空时显示）',
  starNames: '亮星名',
  about: '数据与方法 →',
  keys: 'F 切换环绕 / 漫游。环绕：拖动旋转，滚轮或双指缩放，右键或双指拖动平移，双击设中心。漫游：WASD 移动，Q E 升降，方向键转向，Shift 加速，+ − 调速度；触屏用左下角摇杆。[ ] 导览翻页，Esc 结束导览，空格自动旋转。点带圆圈的名称飞过去。',
  scaleNote:
    '太阳系里的天体按示意比例放大（太阳 10 倍、行星与卫星 100 倍，卫星轨道相应拉开），离开太阳系后自动回到真实比例；日心距离始终是真实的。',

  // readout
  dSun: '距太阳',
  dGc: '距银心',
  dMw: '距银河系',
  redshift: (z: string, t: string) => `红移 ${z} · 光行 ${t}`,
  width: (w: string) => `视野宽约 ${w}`,
  speed: (v: number) => `速度档 ${v >= 0 ? '+' : ''}${v}`,
  now: '此刻',
  nowTitle: '回到此刻',
};

export const MODE_NAMES: Record<BrightMode, string> = { auto: '自动', eye: '肉眼', lum: '光度', dens: '密度' };

export const MODE_TITLES: Record<BrightMode, string> = {
  auto: '靠近太阳时按肉眼所见，离远后按光度，两者平滑过渡',
  eye: '从当前位置看去的视亮度：近亮远暗',
  lum: '按天体发出的光：远观一个星系或星系群时，画面均匀',
  dens: '每个星表记录一样亮：看数据源的抽样',
};

export const MODE_HINT: Record<BrightMode, string> = {
  auto: '自动：靠近太阳（几百秒差距内）时按“肉眼”所见，离远后按“光度”显示，中间平滑过渡。星系始终按“光度”。',
  eye: '肉眼：从当前位置看去的视亮度，近亮远暗，像眼睛和照片一样。恒星永远是点，不随距离变大；更暗的星汇成弥漫的银河。“曝光”调的是极限星等，视野越大，极限星等越深。',
  lum: '光度：亮度只取决于天体本身，不论远近。恒星按它发出的光（代表的星数 × 光度），比画面中心更近的不会更亮；星系按“光度加权”在“每个一样亮”与“按光度”之间取舍，并按“远处补偿”补上巡天漏掉的暗星系。远观银河系或星系群时画面均匀。',
  dens: '密度：每个星表记录画成一样亮的点，不论远近与光度，画面就是数据源的抽样：Gaia 在太阳附近测得最密，巡天在近处密、远处稀，天区之外一片空白。',
};

/** 刻度栏：每一级的视角与 10 的幂（光年） */
export const RAIL: { view: string; exp: number; title: string }[] = [
  { view: 'inner', exp: -4, title: '内太阳系：约 10⁻⁴ 光年（几个天文单位）' },
  { view: 'kuiper', exp: -3, title: '柯伊伯带：约 10⁻³ 光年（几十个天文单位）' },
  { view: 'nearby', exp: 1, title: '近邻恒星：约 10 光年' },
  { view: 'nb100', exp: 2, title: '100 秒差距内：约 300 光年' },
  { view: 'sunhood', exp: 4, title: '太阳周围：约 1 万光年' },
  { view: 'overview', exp: 5, title: '银河系：约 10 万光年' },
  { view: 'lg', exp: 6, title: '本星系群：约 300 万光年' },
  { view: 'lv', exp: 7, title: '近邻星系：约 3000 万光年' },
  { view: 'virgo', exp: 8, title: '本超星系团：约 3 亿光年' },
  { view: 'web', exp: 9, title: '宇宙网：约 30 亿光年' },
  { view: 'deep', exp: 10, title: '深空：约 300 亿光年' },
];

export const HR_NAMES: Record<string, string> = {
  ob: 'O、B',
  ms: '主序 A–K',
  md: 'M 矮星',
  gi: '巨星',
  wd: '白矮星',
  rr: 'RR',
  cep: '造父',
};
export const HR_AXES = { title: '赫罗图图例', x: '蓝 ← 本征颜色 → 红', y: '亮 ↑' };
