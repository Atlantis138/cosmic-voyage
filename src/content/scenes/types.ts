// 场景：导览的每一站与自由浏览的每个视角都是一个场景。场景写明画面里显示什么（图层、重点、亮度模式、叠加物），
// 让画面与文字对得上；画面里颜色、标记的含义写在 legend。
import type { BrightMode } from '../../scales/brightness';

export type ChapterId = 'solar' | 'local' | 'galaxy' | 'group' | 'web';

export interface Scene {
  id: string;
  chapter: ChapterId;
  /** 相机视角 id；不写则与场景 id 相同 */
  view?: string;
  title: string;
  /** 这个尺度上有什么结构（主线）。只讲天文事实，不讲画面怎么画 */
  text: string;
  /** 图例：画面里的颜色、标记各是什么，哪些是示意（说明卡标题下的一小行） */
  legend?: string;
  /** 我们怎么知道：科学上的测量方法与历史（展开阅读） */
  more?: string;
  /** 只显示这些星表图层（银河或宇宙尺度的图层 id）；不写则显示默认图层 */
  layers?: string[];
  /** 在默认图层之外再打开这些图层 */
  extra?: string[];
  /** 画面的重点：其余可见图层调暗（只用于银河尺度）；'nb' 表示 100 秒差距内的全部单颗恒星（不分类型） */
  focus?: string[];
  /** 这一场景的亮度模式；不写则用读者自己选的 */
  mode?: BrightMode;
  /** 银河尺度的设置 */
  galaxy?: { sig?: number; lumEx?: number; model?: boolean; neb?: boolean };
  /** 突出近邻恒星（暗的近邻恒星提亮、背景调暗）；不写则用读者自己的设置 */
  near?: boolean;
  /** 太阳系尺度的设置：groups = 打开这些小天体星表分组（0 近地、1 内主带、2 主带、3 特洛伊、4 半人马、5 海外天体） */
  solar?: { groups?: number[] };
  /** 示意结构（日球层、奥尔特云）是这一场景的主题：强制显示 */
  illus?: boolean;
  /** 由数据推算的结构（本地泡泡壁、拉德克利夫波）是这一场景的主题：强制显示 */
  derived?: boolean;
  /** 这一场景讲的是谁：这些名字的标签优先显示，铭文也写得醒目些 */
  labels?: string[];
  /** 说明卡片里的按钮：fog = 收回/放开上帝之指 */
  fig?: 'fog';
}

export interface Chapter {
  id: ChapterId;
  name: string;
  blurb: string;
}
