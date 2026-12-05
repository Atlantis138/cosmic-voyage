---

id: black-holes
title: Gaia DR4 沉睡黑洞
kind: measured
scales: [neighbourhood, galaxy]
order: 3
data: { version: 2026-12-05-16079ce8 }
summary: Gaia DR4 在双星中发现的 26 个可靠的恒星级黑洞（Gaia BH1–BH26），每点一个，位置来自 Gaia 视差。
sources:

- cite: "Gaia Collaboration (2026), Gaia Data Release 4: Dormant black holes discovered in binaries（Gaia 档案库表 gaiadr4.bh_two_body_orbit）"
  url: https://www.cosmos.esa.int/web/gaia/dr4-black-holes
  license: ESA Gaia 数据使用条款（须署名 ESA/Gaia/DPAC）

---

## 是什么

大多数恒星级黑洞不吞噬物质，也就不发 X 射线，几乎无法察觉。Gaia 换了一种办法：它测出一颗普通恒星在天上画出小椭圆，说明它绕着一个看不见的伴天体转；由轨道大小、周期和距离定出伴天体的质量，比任何中子星都重、又不发光，就只能是黑洞。

Gaia DR4（2026 年 12 月）发布的黑洞表共 126 行，按可信度分三级。这里只取第 1 级、论文列为可靠的 26 个（Gaia BH1 到 BH26），黑洞质量 6 到 37 倍太阳质量，离太阳 200 到 3100 秒差距。最近的 Gaia BH21（约 200 秒差距，伴星是一颗白矮星）是已知离地球最近的黑洞；最重的 Gaia BH15 约 37 倍太阳质量。

## 这里的处理

每个点是双星的位置（黑洞与伴星相距只有几个天文单位）。距离 = 1 / 视差，视差先按 Gaia DR4 的逐源零点改正（与其他 Gaia DR4 图层相同）。每点画成同样亮的标记，亮度不代表任何物理量。

## 局限

- 这是 Gaia 能找到的那一类：伴星较亮、轨道周期几个月到十几年。离得远、伴星暗、或者正在吞噬物质的黑洞（X 射线双星）不在这里。
- 第 2、3 级的候选（不确定或已被否定）没有画出。数据刚发布，个别系统的参数以后可能修订。
