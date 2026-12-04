// 导览的数据结构（文字之外的部分由界面与场景模块解释）。
import type { BrightMode } from '../../scales/brightness';

export interface TourStep {
  /** 视角 id */
  view: string;
  title: string;
  text: string;
  /** 小标题：距离阶梯上的测距方法，或这一站的主题 */
  rung?: string;
  /** 只显示这些星表图层（银河或宇宙尺度的图层 id）；不写则全部显示 */
  layers?: string[];
  /** 这一站使用的亮度模式（离开导览时恢复） */
  mode?: BrightMode;
  /** 说明卡片里的按钮：fog = 收回/放开上帝之指 */
  fig?: 'fog';
  /** 结尾链接到另一条导览 */
  next?: TourId;
}

export type TourId = 'grand' | 'galaxy' | 'cosmic';

export interface Tour {
  id: TourId;
  name: string;
  /** 一句话简介（导览菜单里） */
  blurb: string;
  steps: TourStep[];
}
