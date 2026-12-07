// 漫游页（explore）界面上的全部文字。场景里的名称标签与图层说明在 galaxy.ts、cosmic.ts、solar.ts 里。
import type { BrightMode } from '../../../scales/brightness';

export const UI = {
  title: '宇宙漫游',
  home: '← 首页',
  homeTitle: '返回站点首页',
  loading: '正在载入星表…',
  streaming: (pct: number) => `星点陆续传入中 ${pct}%`,
  loadError: (e: string) => `部分数据载入失败：${e}`,
  noGlTitle: '这个浏览器打不开三维画面',
  noGlText: '漫游需要 WebGL 2。请换用较新版本的 Chrome、Edge、Firefox 或 Safari，或检查是否关闭了硬件加速。',
  noGlHome: '回到首页',
  noGlLearn: '先读文章',
  glLost: '显卡暂时中断了画面，正在恢复…',
  shown: (stars: string, galaxies: string) =>
    [stars && `${stars} 颗恒星`, galaxies && `${galaxies} 个星系与类星体`].filter(Boolean).join(' · ') || ' ',

  // navigation
  orbit: '◎ 环绕',
  fly: '➤ 漫游',
  orbitTitle: '环绕：绕当前目标转动、靠近或退远（F 键切换）',
  flyTitle: '漫游：第一人称飞行，W/S 前后、A/D 平移、拖动转向（F 键切换）',
  slower: '减速（− 键）',
  faster: '加速（+ 键）',
  share: '分享',
  shareTitle: '分享当前视角的网址',
  copied: '已复制',
  /** ?stats：性能浮层 */
  stats: {
    fps: '帧/秒',
    ms: 'CPU 毫秒/帧',
    points: '绘制点数',
    calls: '绘制调用',
    dpr: '分辨率倍数',
    sky: '星空贴图',
    skyOff: '未用',
    mb: '已下载 MB',
  },
  copyFailed: '没能复制，请从地址栏复制',
  panel: '面板',
  tabScenes: '场景',
  tabLayers: '图层',
  tabSettings: '设置',
  tabSettingsTitle: '画质、视场角、标签与其他设置',
  verbose: '说明',
  verboseTitle: '显示 / 隐藏各项的说明文字',
  close: '收起面板',
  homeBtn: '以太阳为中心归位',
  railUnit: '光年',

  // caption and tours
  minimize: '收起说明',
  expand: '展开说明',
  prev: '上一站（[ 键）',
  next: '下一站（] 键）',
  endTour: '结束导览',
  nextTour: (name: string) => `下一章：${name} →`,
  more: '我们怎么知道',
  railTitle: (title: string, exp: number) => `${title}：约 10^${exp} 光年`,
  playChapter: (name: string) => `从头走一遍“${name}”`,
  fogBack: '✓ 收回：按星系群消除上帝之指',
  fogRelease: '↺ 放开：看原始的红移空间',

  // panel sections
  secTours: '导览',
  secViews: '场景',
  secBright: '亮度',
  secStars: '恒星',
  secGalaxies: '星系',
  secSolar: '太阳系',
  secNb: '太阳近邻',
  secGalaxy: '银河系 · Gaia DR4',
  secCosmic: '宇宙 · 星系巡天',
  secStructure: '结构',
  secDisplay: '显示',
  galaxyHint: '每个点是 Gaia DR4 测到的一颗真实恒星。点击赫罗图上的区域，开关对应的星。',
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
  cmbK: '微波背景亮度',
  compTitle:
    '巡天只能看到足够亮的星系：越远，进入样本的越少。向右按距离加亮远处的星系，补偿这种选择效应（每个巡天按自己的径向密度改正）',
  compDens: '“密度”模式显示原始抽样，不做补偿',
  survey: '按巡天着色',
  surveyTitle: '按所属巡天给星系着色，否则用星系本身的颜色',
  sys: '成员归位（消除“上帝之指”）',
  sysTitle:
    '同属一个系统的天体（星团、矮星系、麦哲伦云里的变星；星系团、星系群里的星系）各自的距离误差或高速运动，会把系统沿视线拉成一根指向我们的“手指”。勾选时把成员放回所属系统的距离（系统表来自各数据源团队）',
  labels: '名称标注',
  spin: '自动旋转',
  sharp: '锐度',
  sharpTitle: '星点的轮廓：向左是柔和的光斑，向右是锐利的点；总亮度不变',
  sharpVal: (v: number) => (v < 0.3 ? '柔和' : v < 0.7 ? '适中' : '锐利'),
  quality: '画质',
  qualityTitle: '同时画出的恒星、星系与小行星的数量，以及画面分辨率。手机或集成显卡上调低更流畅；“自动”按设备选择',
  qualityAuto: (n: string) => `自动（${n}）`,
  fov: '视场角',
  fovTitle: '画面上下张开的角度。环绕与漫游共用，切换时不会忽然拉近拉远',
  labelCount: '标签数量',
  secView: '画面',
  secLabels: '标签',
  secSolarSet: '太阳系',
  secStarsSet: '恒星',
  secMove: '操作',
  schematic: '示意大小（放大天体）',
  schematicTitle: '行星、卫星放大约 100 倍、太阳放大 10 倍，卫星系统相应拉开，便于看清；关掉即真实大小',
  timebar: '时间控制条',
  timebarTitle: '在太阳系里于右下角显示：倒流、暂停、快进、回到此刻',
  near: '突出近邻恒星',
  nearTitle: '在恒星之间近看时：把身边 50 光年内暗弱的红矮星、白矮星提亮，远处背景调暗。“最近的恒星”场景会自动打开',
  sharpStars: '锐度（恒星）',
  sharpGalaxies: '锐度（星系）',
  fineBright: '亮度细调',
  beltSketch: '主带关闭时，以几百个点示意它的位置与宽度',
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
  dm: '暗物质晕',
  dmTitle:
    '按银河系质量模型（McMillan 2017）推算的暗物质分布，画成朦胧的雾：越亮处视线穿过的暗物质越多。在几万秒差距以上的视野里显示',
  orbits: '轨道',
  small: '小行星与海外天体（约 13.7 万颗）',
  consLines: '星座连线（只在太阳附近看星空时显示）',
  starNames: '亮星名',
  derived: '本地泡的泡壁与拉德克利夫波',
  derivedTitle:
    '泡壁：O’Neill 等人（2024）从三维尘埃图测出，越亮处尘埃越多。拉德克利夫波：Konietzka 等人（2024）按分子云与年轻星团拟合的波形',
  illus: '示意结构（日球层、奥尔特云）',
  illusTitle: '按文献画的草图，不是实测数据：形状与大小只是大致的',
  about: '数据与方法 →',
  keys: 'F 切换环绕 / 漫游。环绕：拖动或双指同向拖动可转动视角，滚轮或捏合可靠近与退远，双击天体可换中心。右侧 ⊙ 以太阳为中心归位。漫游：WASD 移动，Q E 升降，方向键转向，Shift 加速，+ − 调速度；触屏用左下角摇杆。[ ] 导览翻页，Esc 结束导览，空格自动旋转。点带圆圈的名称飞过去。',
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

/** 读数里当前所在的尺度 */
export const SCALES = { solar: '太阳系', neighbourhood: '太阳近邻', galaxy: '银河系', cosmic: '宇宙' };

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

export const QUALITY_NAMES = { low: '低', mid: '中', high: '高' } as const;
export const DENSITY_NAMES = { few: '少', mid: '中', many: '多' } as const;
