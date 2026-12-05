// 数字、距离与时间的写法（中文按“万”“亿”分组；英文版另写一份）

const f = (v: number) => (v >= 100 ? Math.round(v).toString() : v >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, ''));

/** 距离（输入秒差距）：千米、天文单位或光年 */
export function fmtDist(pc: number): string {
  const ly = pc * 3.26156;
  const au = pc * 206264.806;
  const km = au * 1.495978707e8;
  if (km < 1e4) return `${f(km)} 千米`;
  if (au < 0.1) return `${f(km / 1e4)} 万千米`;
  if (au < 3000) return `${f(au)} 天文单位`;
  if (ly < 1e4) return `${f(ly)} 光年`;
  if (ly < 1e8) return `${f(ly / 1e4)} 万光年`;
  return `${f(ly / 1e8)} 亿光年`;
}

/** 时间（输入十亿年） */
export function fmtGyr(t: number): string {
  if (t < 0.1) return `${(t * 1e5).toFixed(0)} 万年`;
  if (t < 1) return `${(t * 10).toFixed(t < 0.3 ? 1 : 0).replace(/\.0$/, '')} 亿年`;
  return `${(t * 10).toFixed(0)} 亿年`;
}

/** 个数：一万以上写成“万”；`whole` 以上不留小数 */
export function fmtCount(n: number, whole = 1e5): string {
  return n >= 1e4 ? `${(n / 1e4).toFixed(n >= whole ? 0 : 1)} 万` : String(n);
}

/** 宇宙尺度的距离圈 */
export const COSMIC_RINGS: [number, string][] = [
  [1e6, '100 万光年'],
  [1e7, '1000 万光年'],
  [1e8, '1 亿光年'],
  [1e9, '10 亿光年'],
];
/** 红移圈：红移与光走过的时间 */
export const zRing = (z: number, t: string) => `z = ${z} · 光行 ${t}`;

/** 银河系的距离圈（半径 pc） */
export const GALAXY_RINGS: [number, string][] = [
  [8122, '太阳轨道 8.1 kpc'],
  [16000, '16 kpc'],
  [30000, '30 kpc'],
];
