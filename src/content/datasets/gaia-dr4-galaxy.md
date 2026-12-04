---

id: gaia-dr4-galaxy
title: Gaia DR4 三维银河
kind: measured
scales: [neighbourhood, galaxy]
order: 3
data: { version: 2026-12-04-08b61c75 }
summary: 约 520 万个真实恒星点：肉眼亮星、O、B 型星、主序星、红巨星、白矮星、造父变星、RR 天琴变星、球状星团与麦哲伦云成员。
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

---

这一数据集来自本站作者此前的“三维银河”页面（my-pages/gaia-dr4/galaxy3d），由 `pipeline/convert_legacy.py` 换算到秒差距并改写为 points@2 格式，原始的查询与构建脚本保存在 my-pages 仓库的 `gaia-dr4/galaxy3d/scripts/` 下。

## 图层与测距方法

- **肉眼亮星**：比 7 等亮的全部恒星，Gaia DR4 视差，过亮或缺测的用依巴谷新归算补齐，保留观测到的颜色与亮度。
- **O、B 型星、A–K 型主序星、M 型矮星、红巨星、白矮星**：按（消光改正后的）赫罗图位置分开。太阳附近用视差，较远处用 BP/RP 光谱推算的 GSP-Phot 距离；普通恒星是抽样，一点代表约 67 颗（GSP-Phot 部分约 333 颗）。
- **造父变星、RR 天琴变星**：周光关系测距，关系式在大麦哲伦云中标定、用银河系内有精确视差的变星校准零点。
- **球状星团成员**：按自行挑选的成员星，放在星团的已知距离上。
- **麦哲伦云成员**：2% 的均匀样本，大麦云按倾斜圆盘模型、小麦云按平均距离放置。

## 局限

- 星际尘埃挡住了银盘方向的远处，画面中的暗带与空洞多半是尘埃造成的，而不是没有恒星。
- 视差误差会把星团沿视线方向拉长，形成指向太阳的放射状条纹。
- 旋臂与银棒是根据文献参数画的**示意**，不是 Gaia 数据。
