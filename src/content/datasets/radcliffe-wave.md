---

id: radcliffe-wave
title: 拉德克利夫波的波形
kind: derived
scales: [neighbourhood]
order: 3
data: { version: 2026-12-05-04b17b45 }
summary: Konietzka 等人（2024）按沿波分布的分子云与年轻星团的位置和运动，拟合出的拉德克利夫波三维波形。
sources:

- cite: Konietzka, Goodman, Zucker et al. (2024), The Radcliffe Wave is oscillating, Nature 628, 62
  url: https://doi.org/10.1038/s41586-024-07127-3
  license: CC0 1.0（Harvard Dataverse doi:10.7910/DVN/F98QHY）
- cite: Alves et al. (2020), A Galactic-scale gas wave in the solar neighbourhood, Nature 578, 237（发现与命名）
  url: https://doi.org/10.1038/s41586-019-1874-z
  license: 论文

---

## 波形怎么得到

2020 年 Alves 等人用三维尘埃图与分子云的距离，发现太阳附近的一串恒星摇篮连成一道细长、上下起伏的“波”。Konietzka 等人（2024）把这道波当作一个整体：用一条沿银盘延伸、上下振荡并逐渐衰减的正弦曲线，同时拟合分子云的位置、一氧化碳气体的视向速度，以及沿波分布的年轻星团（Gaia 测出的位置与三维运动）。这里画的就是他们发表的最佳拟合模型。

## 这里的处理

原表沿波给出 1500 个点（日心银道直角坐标）及每点现在的上下运动速度。这里每 5 个点取 1 个，换算到全站统一的坐标轴，相对太阳存放，共 300 个点。拟合的波全长约 2960 秒差距（约 9600 光年），离太阳 259 到 1499 秒差距，在银盘上下 −185 到 +62 秒差距之间起伏。每点的上下速度也一并存放，目前没有画出来。

## 局限

- 这是一条拟合曲线，表示波的中脊：真实的分子云散在它两侧几十秒差距内，并不都落在线上。
- 模型的形式（衰减的正弦波）是作者选定的；两端离太阳较远、示踪天体少，那里的波形不确定性较大。

正式规格见 `docs/DATA-FORMAT.md`（`cosmic-voyage/curve@1`）。
