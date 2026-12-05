// 太阳系与太阳邻域尺度的界面文字
/** 太阳系天体的名称（按 scales/solar/bodies.ts 的 id） */
export const BODY_NAMES = {
  sun: '太阳',
  mercury: '水星',
  venus: '金星',
  earth: '地球',
  mars: '火星',
  jupiter: '木星',
  saturn: '土星',
  uranus: '天王星',
  neptune: '海王星',
  pluto: '冥王星',
  moon: '月球',
  io: '木卫一',
  europa: '木卫二',
  ganymede: '木卫三',
  callisto: '木卫四',
  phobos: '火卫一',
  deimos: '火卫二',
  titan: '土卫六',
  enceladus: '土卫二',
  titania: '天卫三',
  oberon: '天卫四',
  triton: '海卫一',
  charon: '卡戎',
  ceres: '谷神星',
  vesta: '灶神星',
  pallas: '智神星',
  haumea: '妊神星',
  makemake: '鸟神星',
  eris: '阋神星',
  sedna: '赛德娜',
  halley: '哈雷彗星',
  arrokoth: '天涯海角',
};

export const BODY_TEXT = {
  sun: '太阳',
};

/** 时间流速的档位（正向；倒流用同样的档位） */
export const TIME_RATES: [number, string][] = [
  [1 / 86400, '实时'],
  [1 / 24, '1 小时/秒'],
  [1, '1 天/秒'],
  [30, '1 月/秒'],
  [365.25, '1 年/秒'],
];

export const SMALL_GROUPS = ['近地小行星', '火星穿越与内主带', '主带小行星', '木星特洛伊群', '半人马型小天体', '海王星外天体'];

/** 时间条 */
export const TIME_UI = {
  paused: '已暂停',
  back: (n: string) => `倒流 · ${n}`,
  slower: '慢一档（再慢就倒流）',
  faster: '快一档',
  play: '播放',
  pause: '暂停',
};
