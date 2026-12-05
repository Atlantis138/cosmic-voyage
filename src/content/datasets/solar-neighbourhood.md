---

id: solar-neighbourhood
title: 太阳周围 100 秒差距内的恒星
kind: measured
scales: [neighbourhood]
order: 2
data: { version: 2026-12-05-5239bd1c }
summary: Gaia DR4 的 100 秒差距亮度与视差筛选样本，共 277,945 个源（G ≥ 7），以及 88 个星座的三维连线。
sources:

- cite: Gaia Collaboration (2026), Gaia Data Release 4
  url: https://www.cosmos.esa.int/web/gaia/dr4
  license: ESA Gaia 数据使用条款（须署名 ESA/Gaia/DPAC）
- cite: van Leeuwen (2007), Hipparcos, the New Reduction（星座连线端点的距离）
  url: https://doi.org/10.1051/0004-6361:20078357
  license: 公开数据
- cite: d3-celestial（Olaf Frohn）星座连线
  url: https://github.com/ofrohn/d3-celestial
  license: BSD 3-Clause

---

## 选星

在 `gaiadr4.gaia_source` 查询 100 秒差距两侧的候选源，再减去 Gaia 为每个源给出的视差零点偏差。近邻层和银河层使用同样的零点处理。按改正后的视差选取距离小于 100 秒差距、视差信噪比大于 10、G ≥ 7 的源；同时要求 RUWE < 1.4，且有 BP−RP 颜色或视差信噪比大于 20。满足这些条件的源有 277,945 个。其中 8,245 个源的颜色由主序的颜色–星等关系补齐，仅用于着色。

同批候选源按上一版发布的筛选口径可复现 273,662 个源。应用逐源视差零点改正后，有 4,283 个源纳入近邻层。查询和构建脚本记录在管线中。[`solar-neighbourhood` 数据管线](https://github.com/Atlantis138/cosmic-voyage/tree/main/pipeline/datasets/solar-neighbourhood)

比 7 等亮的恒星在“Gaia DR4 三维银河”的肉眼亮星层里，两者互不重复。在 100 秒差距的球内，这一数据集取代银河数据集中的抽样恒星。

## 星座连线

连线沿用旧太阳系项目使用的 d3-celestial 星座图，端点恒星按依巴谷新归算的视差放到真实的三维位置（视差差于 50% 的放在 1000 秒差距处）。从太阳看去，它们就是熟悉的星座；离开太阳后，可以看到同一星座的恒星其实远近不一。
