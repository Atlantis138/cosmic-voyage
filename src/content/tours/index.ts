// 全部导览：主线（距离阶梯，贯穿所有尺度）与两条分尺度导览。
import { COSMIC_TOUR } from './cosmic';
import { GALAXY_TOUR } from './galaxy';
import { GRAND_TOUR } from './grand';
import type { Tour, TourId } from './types';

export type { Tour, TourId, TourStep } from './types';

export const TOURS: Record<TourId, Tour> = {
  grand: { id: 'grand', name: '距离阶梯', blurb: '19 站，从地球一路走到宇宙微波背景', steps: GRAND_TOUR },
  galaxy: { id: 'galaxy', name: '银河导览', blurb: '8 站，Gaia DR4 眼中的银河系', steps: GALAXY_TOUR },
  cosmic: { id: 'cosmic', name: '宇宙导览', blurb: '12 站，从本星系群到宇宙微波背景', steps: COSMIC_TOUR },
};
