---

id: solar-neighbourhood
title: 太阳周围 100 秒差距内的恒星
kind: measured
scales: [neighbourhood]
order: 2
data: { version: 2026-12-04-33c62443 }
summary: Gaia DR4 测得视差的 100 秒差距内恒星约 27 万颗（比 7 等暗），以及 88 个星座的三维连线。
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

查询 `gaiadr4.gaia_source` 中视差大于 10 毫角秒（距离小于 100 秒差距）、视差信噪比大于 10、G ≥ 7 的源（见 `pipeline/datasets/solar-neighbourhood/query.sql`），共 186 万个。其中大多数是没有 BP−RP 颜色的暗源，主要是拥挤天区里的虚假视差。参照 Gaia 近邻星表（GCNS, Gaia Collaboration 2021）的做法，只保留 RUWE < 1.4、且有 BP−RP 颜色或视差优于 5% 的源，剩下 273 662 颗。少数没有颜色的星按主序的颜色–星等关系补一个颜色，仅用于着色。

比 7 等亮的恒星在“Gaia DR4 三维银河”的肉眼亮星层里，两者互不重复。在 100 秒差距的球内，这一数据集取代银河数据集中的抽样恒星。

## 星座连线

连线沿用旧太阳系项目使用的 d3-celestial 星座图，端点恒星按依巴谷新归算的视差放到真实的三维位置（视差差于 50% 的放在 1000 秒差距处）。从太阳看去，它们就是熟悉的星座；离开太阳后，可以看到同一星座的恒星其实远近不一。
