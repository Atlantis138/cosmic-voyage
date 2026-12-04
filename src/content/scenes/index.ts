// 全部场景、章节与导览。每一章就是一条分尺度导览（从小到大、从近到远）；主线导览从各章精选。
import { GALAXY_SCENES } from './galaxy';
import { LOCAL_SCENES } from './local';
import { SOLAR_SCENES } from './solar';
import type { Chapter, ChapterId, Scene } from './types';
import { GROUP_SCENES, WEB_SCENES } from './universe';

export type { Chapter, ChapterId, Scene } from './types';

export const SCENES: Scene[] = [...SOLAR_SCENES, ...LOCAL_SCENES, ...GALAXY_SCENES, ...GROUP_SCENES, ...WEB_SCENES];

export const SCENE_BY_ID: Record<string, Scene> = Object.fromEntries(SCENES.map((s) => [s.id, s]));

export const CHAPTERS: Chapter[] = [
  { id: 'solar', name: '太阳系', blurb: '从地球到奥尔特云' },
  { id: 'local', name: '太阳近邻', blurb: '最近的恒星、星团、本地泡与恒星摇篮' },
  { id: 'galaxy', name: '银河系', blurb: '银盘、旋臂、核球、晕与卫星星系' },
  { id: 'group', name: '近邻宇宙', blurb: '本星系群到拉尼亚凯亚' },
  { id: 'web', name: '宇宙大尺度', blurb: '超星系团、宇宙网到宇宙微波背景' },
];

export type TourId = 'grand' | ChapterId;

export interface Tour {
  id: TourId;
  name: string;
  blurb: string;
  scenes: string[];
}

const GRAND = [
  'earth',
  'inner',
  'outer',
  'kuiper',
  'helio',
  'oort',
  'nearby',
  'hyades',
  'nb100',
  'bubble',
  'wave',
  'sunhood',
  'arms',
  'face',
  'halo',
  'mc',
  'lg',
  'lv',
  'virgo',
  'lan',
  'web',
  'deep',
  'cmb',
];

export const TOURS: Record<TourId, Tour> = {
  grand: { id: 'grand', name: '宇宙漫游', blurb: `${GRAND.length} 站，从地球一路放大到宇宙微波背景`, scenes: GRAND },
  ...(Object.fromEntries(
    CHAPTERS.map((c) => [
      c.id,
      { id: c.id, name: c.name, blurb: c.blurb, scenes: SCENES.filter((s) => s.chapter === c.id).map((s) => s.id) },
    ]),
  ) as Record<ChapterId, Tour>),
};

/** 尺度栏：每个 10 的幂（光年）一格，指向那个尺度的场景 */
export const RAIL: { exp: number; scene: string }[] = [
  { exp: -4, scene: 'inner' },
  { exp: -3, scene: 'outer' },
  { exp: -2, scene: 'helio' },
  { exp: -1, scene: 'hills' },
  { exp: 0, scene: 'oort' },
  { exp: 1, scene: 'nearby' },
  { exp: 2, scene: 'hyades' },
  { exp: 3, scene: 'bubble' },
  { exp: 4, scene: 'wave' },
  { exp: 5, scene: 'face' },
  { exp: 6, scene: 'lg' },
  { exp: 7, scene: 'lv' },
  { exp: 8, scene: 'virgo' },
  { exp: 9, scene: 'web' },
  { exp: 10, scene: 'deep' },
];
