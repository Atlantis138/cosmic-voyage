// 宇宙尺度的界面文字。文案来自 my-pages/cosmic-web/map3d。
export const LAYER_TEXT: Record<string, { name: string; src: string; dist: string; desc: string }> = {
  lg: {
    name: '本星系群',
    src: 'McConnachie (2012)',
    dist: '直接测距',
    desc: '银河系周围约 300 万光年内的一百个星系：仙女座星系、三角座星系、麦哲伦云和众多矮星系，距离来自造父变星、红巨星支顶端等方法。',
  },
  lv: {
    name: '近邻星系',
    src: 'Karachentsev 等 (2013)',
    dist: '直接测距为主',
    desc: '11 Mpc（3600 万光年）内的星系表，约七成有红巨星支顶端、造父变星、塔利–费舍尔关系等直接测距。',
  },
  mpp: {
    name: '2M++ 全天星系',
    src: 'Lavaux & Hudson (2011)',
    dist: '红移，近处按测距修正',
    desc: '2MASS 近红外选出的 7.3 万个亮星系，红移来自 2MRS、6dFGS 与 SDSS。近红外几乎不受尘埃影响，是覆盖最完整的全天红移巡天，深约 2 亿秒差距。',
  },
  cf4: {
    name: 'Cosmicflows-4 测距星系',
    src: 'Tully 等 (2023)',
    dist: '直接测距（单星误差约 20%）',
    desc: '不靠红移、直接测距的 5.6 万个星系（塔利–费舍尔、基本面、Ia 型超新星等）。默认关闭，用来与红移距离对照：它们揭示了本动速度，也带着较大的测距误差。',
  },
  sdss: {
    name: 'SDSS 主样本',
    src: 'Tempel 等 (2017)',
    dist: '红移，星系群改正',
    desc: '斯隆数字巡天 DR12 主星系样本（r < 17.77），北银冠约 9000 平方度，z < 0.2。与 DESI 重复的星系只保留在 DESI 层。',
  },
  desi: {
    name: 'DESI 亮星系巡天',
    src: 'DESI DR1',
    dist: '红移，星系群改正',
    desc: '暗能量光谱仪 DESI 第一期数据（2025 年发布）中的亮星系巡天（r < 19.5），222 万个星系，带官方星系群表。',
  },
  boss: {
    name: 'BOSS / eBOSS 星系',
    src: 'SDSS DR17',
    dist: '红移',
    desc: 'SDSS 第三、四期为测重子声学振荡选出的亮红星系与发射线星系，z = 0.15–1。抽样 100 万个，已剔除 DESI 重复观测的。',
  },
  lrg: {
    name: 'DESI 亮红星系',
    src: 'DESI DR1 LSS',
    dist: '红移',
    desc: '大质量、已停止形成恒星的红色星系，z = 0.4–1.1（光行 40–80 亿年）。DR1 聚类星表中的 214 万个，抽样 120 万。',
  },
  elg: {
    name: 'DESI 发射线星系',
    src: 'DESI DR1 LSS',
    dist: '红移',
    desc: '正在活跃形成恒星的星系，靠氧离子发射线测红移，z = 0.8–1.6。DR1 聚类星表中的 243 万个，抽样 80 万。',
  },
  qso: {
    name: '类星体',
    src: 'DESI DR1 + SDSS DR17',
    dist: '红移',
    desc: '星系中心吸积物质的超大质量黑洞，最远到 z ≈ 5.5（宇宙约 10 亿岁时）。DESI 聚类星表与 SDSS 全部类星体合并去重，共 172 万，抽样 70 万。',
  },
  void: {
    name: '宇宙空洞',
    src: 'DESIVAST (DESI DR1)',
    dist: '空洞星表',
    desc: 'DESI 第一期数据中找到的三千多个空洞，画成蓝色的雾。',
  },
};

export const OVERLAY_TEXT: Record<string, string> = {
  iso: '超星系团轮廓（由 2M++ 光度推算）',
  fil: '宇宙纤维（Tempel 等 2014）',
  void: '宇宙空洞（DESIVAST）',
  cmb: '宇宙微波背景（Planck）',
  zoa: '银道遮挡带',
  sg: '超星系坐标（超星系面水平）',
  slab: '切片：只看穿过银河系的一层',
};

// 视角的名称（说明文字在 src/content/scenes 里）
export const VIEWS: Record<string, { name: string }> = {
  lg: { name: '本星系群' },
  lv: { name: '近邻星系' },
  virgo: { name: '本超星系团' },
  lan: { name: '拉尼亚凯亚' },
  zoa: { name: '银道遮挡带' },
  sc: { name: '近邻超星系团' },
  web: { name: '宇宙网' },
  fog: { name: '上帝之指' },
  voids: { name: '宇宙空洞' },
  deep: { name: '深空与类星体' },
  cmb: { name: '宇宙微波背景' },
};

export const MW_NAME = '银河系';
export const CMB_NAME = '宇宙微波背景（最后散射面）';
export const ZOA_NAME = '银道遮挡带';
