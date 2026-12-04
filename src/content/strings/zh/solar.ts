// 太阳系与太阳邻域尺度的界面文字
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
