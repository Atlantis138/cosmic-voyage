---

id: gaia-dr4-galaxy
title: Gaia DR4 三维银河
kind: measured
scales: [neighbourhood, galaxy]
order: 3
data: { version: 2026-12-07-f784f841 }
summary: 约 417 万个真实恒星点：比 7 等亮的全部恒星、O、B 型星、主序星、红巨星、白矮星、造父变星、RR 天琴变星、球状星团与麦哲伦云成员。
sources:

- cite: Gaia Collaboration (2026), Gaia Data Release 4
  url: https://www.cosmos.esa.int/web/gaia/dr4
  license: ESA Gaia 数据使用条款（须署名 ESA/Gaia/DPAC）
- cite: van Leeuwen (2007), Hipparcos, the New Reduction of the Raw Data
  url: https://doi.org/10.1051/0004-6361:20078357
  license: 公开数据
- cite: Reid et al. (2019), ApJ 885, 131（旋臂示意所用的对数螺旋参数）
  url: https://doi.org/10.3847/1538-4357/ab4a11
  license: 论文参数
- cite: Harris (1996, 2010 版) 银河系球状星团星表
  url: https://physics.mcmaster.ca/~harris/mwgc.dat
  license: 公开数据
- cite: McConnachie (2012), AJ 144, 4（矮星系的距离）
  url: https://doi.org/10.1088/0004-6256/144/1/4
  license: 论文数据

---

2026-12-07 起，这一数据集与“太阳周围 100 秒差距内的恒星”由同一套管线一次生成（`pipeline/datasets/gaia-dr4-galaxy/`：`fetch.py` 下载、`build.py` 构建），每颗星只出现一次，发布前由 `pipeline/audit.py` 核对。更早的版本来自本站作者此前的“三维银河”页面。

## 图层与测距方法

- **O、B 型星、A–K 型主序星、M 型矮星、红巨星、白矮星**：按（消光改正后的）赫罗图位置分开，每类一个开关，管这一类的所有恒星：
  - 比 7 等亮的全部恒星（20,914 颗）：Gaia DR4 视差，过亮或缺测的用依巴谷新归算补齐，按观测到的颜色与亮度画，从太阳附近看就是真实的夜空；
  - 100 秒差距内的恒星：一星一点，见“太阳周围 100 秒差距内的恒星”；
  - 温度高于 15 000 K 的热星：视差信噪比大于 10 的全部收录（114,774 颗）；
  - 其余普通恒星是抽样：视差信噪比大于 10 的一点代表约 67 颗；更远处用 BP/RP 光谱推算的 GSP-Phot 距离，一点代表约 333 颗，只取与视差在 3 倍误差内一致的（不一致的多是拥挤天区里受干扰的星，曾在画面上排成一道指向银心的假“射线”）。
- **造父变星、RR 天琴变星**：周光关系测距，关系式在大麦哲伦云中标定、用银河系内有精确视差的变星校准零点。
- **球状星团成员**：按自行挑选的成员星，放在星团的已知距离上。矮星系的成员放在文献距离上（McConnachie 2012），与“宇宙网”数据集里的同一个矮星系重合。
- **麦哲伦云成员**：2% 的均匀样本，大麦云按倾斜圆盘模型、小麦云按平均距离放置。

坐标是全站统一的银心坐标系。点按离太阳的远近分组存储，从太阳看去，每颗星的方向误差不超过 0.015°，亮星的名字与星座连线都落在星点上。

## 局限

- 星际尘埃挡住了银盘方向的远处，画面中的暗带与空洞多半是尘埃造成的，而不是没有恒星。
- 视差误差会把星团沿视线方向拉长，形成指向太阳的放射状条纹。
- 旋臂与银棒是根据文献参数画的**示意**，不是 Gaia 数据。
