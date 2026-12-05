// 银河尺度的界面文字（图层、测距方法、视角说明）。文案来自 my-pages/gaia-dr4/galaxy3d，单位改为秒差距。
export const METHOD: Record<string, { name: string; color: string }> = {
  parallax: { name: '视差', color: '#e6ebf5' },
  gspphot: { name: 'GSP-Phot', color: '#5fd38f' },
  pl: { name: '周光关系', color: '#ffc24a' },
  hip: { name: '依巴谷视差', color: '#7fb8ff' },
  cluster: { name: '星团距离', color: '#ff8fb8' },
  geometry: { name: '几何模型', color: '#c8a2ff' },
};

export const LAYER_TEXT: Record<string, { name: string; desc: string }> = {
  ocy: {
    name: '年轻星团',
    desc: 'Hunt & Reffert (2023) 用 Gaia DR3 找出的疏散星团中，年龄不到 4000 万年的 1103 个，每点一个星团。它们刚从分子云里诞生，还留在母云附近，勾出了太阳附近的旋臂、拉德克利夫波与古德带。颜色表示年龄。',
  },
  oco: {
    name: '年老星团',
    desc: '同一星表中年龄超过 4000 万年的 4114 个疏散星团。它们已绕银心转了许多圈，散布在银盘各处。颜色表示年龄（越红越老）。',
  },
  nb: {
    name: '100 秒差距内的恒星',
    desc: '太阳周围 100 秒差距（326 光年）内 Gaia DR4 测得视差的全部恒星（比 7 等暗的约 27 万颗，每点一颗），按 RUWE 与颜色剔除了可疑的视差。更亮的星在“肉眼亮星”层里。在这个范围内，它们取代了其余各层的抽样星。',
  },
  br: {
    name: '肉眼亮星',
    desc: '地球夜空中比 7 等亮的全部恒星（约两万颗，每点一颗）：Gaia DR4 视差，过亮或缺测的用依巴谷星表补齐。保留观测到的颜色与亮度（不扣除消光），从太阳看出去就是真实的星空。',
  },
  ob: {
    name: 'O、B 型星',
    desc: '主序上端的炽热大质量星。温度高于 15 000 K、视差信噪比高于 10 的全部收录；它们只活几千万年，聚在星协里标出旋臂。',
  },
  ms: {
    name: 'A–K 型主序星',
    desc: '太阳这样的主序星（含略微演化的亚巨星），数量与光都占大头。远处是抽样，一点约代表 67 颗星。',
  },
  md: { name: 'M 型矮星', desc: '银河系里最多的恒星，但很暗，只在太阳附近几百秒差距内看得到。' },
  gi: { name: '红巨星', desc: '比同色主序星亮 2.5 等以上的演化晚期恒星。数量少，却贡献了太阳附近的大部分星光，也最远可见。' },
  wd: { name: '白矮星与热亚矮星', desc: '主序下方的致密星，只取视差信噪比高于 10 的；都在一两百秒差距内。' },
  cep: { name: '经典造父变星', desc: '年轻的脉动巨星，周光关系测距，精度约 3%。能看到几万秒差距外的银盘与它的翘曲。' },
  rr: {
    name: 'RR 天琴变星等老年脉动星',
    desc: '一百多亿岁的老年星，周光关系测距，精度约 8%。描出核球、恒星晕、人马座矮星系与麦哲伦云。',
  },
  gc: {
    name: '球状星团成员',
    desc: '149 个球状星团中按自行挑出的成员星，放在星团的已知距离上。为了好找，画成加大、加亮 5 倍的点（“肉眼”模式下按真实亮度）。',
  },
  mc: {
    name: '大、小麦哲伦云成员',
    desc: 'DR4 成员星表中的 2% 均匀样本。五六万秒差距外视差已不可用，按倾斜圆盘模型（大麦云）和平均距离（小麦云）放置。',
  },
};

export const MASER_LAYER = 'VLBI 脉泽测距点';

export const ARM_NAMES = ['矩尺–外臂', '外臂', '盾牌–半人马臂', '人马–船底臂', '本地臂（猎户臂）', '英仙臂'];

export const GC_NAMES: Record<string, string> = {
  NGC_5139: 'ω 半人马座',
  NGC_104: '杜鹃座 47',
  NGC_6121: 'M4',
  NGC_6205: 'M13',
  NGC_6656: 'M22',
  NGC_2419: 'NGC 2419',
  NGC_7078: 'M15',
  NGC_5272: 'M3',
  NGC_6715: 'M54（人马座矮星系核心）',
};

export const DWARF_NAMES: Record<string, string> = {
  Sculptor: '玉夫座矮星系',
  Fornax: '天炉座矮星系',
  Draco: '天龙座矮星系',
  'Ursa Minor': '小熊座矮星系',
  Carina: '船底座矮星系',
  Sextans: '六分仪座矮星系',
  'Bootes I': '牧夫座矮星系 I',
};

export const PLACE_NAMES: Record<string, string> = {
  sun: '太阳',
  gc: '银心 · 人马座 A*',
  lmc: '大麦哲伦云',
  smc: '小麦哲伦云',
  sgrStream: '人马座星流',
  orion: '猎户座星协',
  carina: '船底座 OB 星协',
  cygnus: '天鹅座 OB 星协',
  scocen: '天蝎–半人马星协',
  pleiades: '昴星团',
  bar: '银棒',
};

// 视角的名称（说明文字在 src/content/scenes 里）
export const VIEWS: Record<string, { name: string }> = {
  overview: { name: '银河全景' },
  sunhood: { name: '太阳邻域' },
  face: { name: '俯视银盘' },
  arms: { name: '旋臂近景' },
  edge: { name: '侧看银盘' },
  bulge: { name: '银心与核球' },
  halo: { name: '晕与人马座星流' },
  mc: { name: '麦哲伦云' },
};

export const MODE_HINT = {
  eye: '肉眼：从当前位置看去的视亮度。恒星永远是点，不随距离变大；亮度按近似对数的曲线压缩，像眼睛和照片一样。更暗的星汇成弥漫的银河。“亮度”滑块调的是极限星等。',
  lum: '光度：每个点的亮度 = 它代表的星数 × 光度，按距离平方变暗，像长时间曝光的照片：光主要来自少数明亮的大质量星与巨星。',
  count: '星数：每个点的亮度只取决于它代表的星数，相当于恒星普查：数量最多的是暗弱的主序星与 M 矮星。',
};
