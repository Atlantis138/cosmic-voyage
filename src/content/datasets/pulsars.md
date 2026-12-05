---

id: pulsars
title: 脉冲星
kind: measured
scales: [neighbourhood, galaxy]
order: 3
data: { version: 2026-12-05-57143fa0 }
summary: ATNF 脉冲星星表（v2.9.0）中 4332 颗有距离的脉冲星，每点一颗。
sources:

- cite: Manchester, Hobbs, Teoh & Hobbs (2005), The ATNF Pulsar Catalogue, AJ 129, 1993（星表 v2.9.0）
  url: https://www.atnf.csiro.au/research/pulsar/psrcat/
  license: 免费使用，须引用 Manchester et al. (2005) 并注明星表网址
- cite: Yao, Manchester & Wang (2017), A new electron-density model for estimation of pulsar and FRB distances, ApJ 835, 29（YMW16 电子密度模型）
  url: https://doi.org/10.3847/1538-4357/835/1/29
  license: 论文

---

## 是什么

脉冲星是大质量恒星爆发成超新星后留下的中子星：直径约 20 千米，比太阳重，每秒自转几次到几百次，磁极发出的射电束扫过地球时就是一次脉冲。ATNF 星表收录所有已发表的转动供能脉冲星，按季度更新；这里用的 v2.9.0 共 4503 颗。

## 距离怎么来

每颗脉冲星按下面的顺序取距离（与星表自己的做法一致）：

1. **独立测距**（508 颗）：射电干涉或脉冲计时测出的视差，或者所在球状星团、超新星遗迹、麦哲伦云的距离，或者中性氢吸收。其中视差要求不低于 3 倍误差。
2. **色散量**（3824 颗）：射电脉冲穿过星际电子时，低频比高频晚到；晚多少（色散量）说明路上有多少电子，再按 YMW16 银河电子密度模型换算成距离。YMW16 在少数方向给不出距离（返回 25 千秒差距上限），这时改用 NE2001 模型的距离。

171 颗两种距离都没有，没有画出。

## 局限

- 色散量距离依赖电子密度模型，单颗误差常有 20% 到 50%，个别方向会差得更多；所以大部分脉冲星的位置是大致的，整体分布（集中在银盘、偏向太阳附近）是可靠的。
- 射电巡天在不同天区的深度不同（例如中国天眼 FAST 只看得到北天与赤道附近），画面里的疏密有一部分来自巡天覆盖。
- 每点画成同样亮的标记：脉冲星几乎都不发可见光，亮度不代表任何物理量。颜色表示自转周期，毫秒脉冲星偏白。
