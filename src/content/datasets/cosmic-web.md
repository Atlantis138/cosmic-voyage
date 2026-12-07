---

id: cosmic-web
title: 三维宇宙地图：星系与宇宙网
kind: measured
scales: [local-group, cosmic]
order: 4
data: { version: 2026-12-07-7d6aade4 }
summary: 本星系群、近邻星系、2M++、Cosmicflows-4、SDSS、DESI、BOSS/eBOSS 与类星体约 651 万条天体点记录，以及超星系团轮廓、宇宙纤维、空洞与宇宙微波背景。
sources:

- cite: McConnachie (2012), AJ 144, 4（本星系群）
  url: https://doi.org/10.1088/0004-6256/144/1/4
  license: 公开数据
- cite: Karachentsev, Makarov & Kaisina (2013), AJ 145, 101（近邻星系）
  url: https://doi.org/10.1088/0004-6256/145/4/101
  license: 公开数据
- cite: Lavaux & Hudson (2011), MNRAS 416, 2840（2M++）
  url: https://doi.org/10.1111/j.1365-2966.2011.19233.x
  license: 公开数据
- cite: Tully et al. (2023), ApJ 944, 94（Cosmicflows-4）
  url: https://doi.org/10.3847/1538-4357/ac94d8
  license: 公开数据
- cite: Tempel et al. (2014, 2017)（SDSS 星系群与纤维）
  url: https://doi.org/10.1051/0004-6361/201629633
  license: 公开数据
- cite: DESI Collaboration (2025), DESI DR1
  url: https://data.desi.lbl.gov/doc/releases/dr1/
  license: CC BY 4.0
- cite: SDSS DR17
  url: https://www.sdss4.org/dr17/
  license: 公开数据（须署名 SDSS）
- cite: DESIVAST 空洞星表（DESI DR1）
  url: https://data.desi.lbl.gov/doc/releases/dr1/vac/desivast/
  license: CC BY 4.0
- cite: Planck Collaboration (2020), Planck 2018 SMICA CMB 图
  url: https://pla.esac.esa.int/
  license: ESA Planck 数据使用条款

---

这一数据集来自本站作者此前的“三维宇宙地图”页面（my-pages/cosmic-web/map3d），由 `pipeline/convert_legacy.py` 换算到秒差距并改写为 points@2 格式；2026-12-07 起由 `pipeline/datasets/cosmic-web/retilt.py` 转到全站统一的银心坐标系（补上原先缺的 0.147° 倾角），点按离太阳的距离分组重新存储，没有重新计算。宇宙学参数 H₀ = 70 km/s/Mpc、Ωm = 0.3，距离为共动距离。

## 点数与红移来源

当前版本有约 651 万条天体点记录，每个图层只计一套上帝之指坐标。这一计数也包含单供对照的 Cosmicflows-4 图层，其中有对象与其他巡天重叠。预先生成的备选坐标和用于绘制空洞的点另计。

DESI 亮星系图层使用 DR1 星系群目录。除 DESI 和 SDSS 光谱红移外，该目录也为部分缺少可靠光谱的目标赋予红移，以辅助识别星系群。站点目前的发布数据只保留坐标、颜色和星等。[DESI BGS 星系群目录](https://data.desi.lbl.gov/doc/releases/dr1/vac/bgs-groups/)

## 局限

- 红移巡天按红移换算距离：星系团内部的乱动会把星系团拉成指向我们的“上帝之指”。SDSS、DESI 与 2M++ 提供了星系群改正，默认把成员收回团中心。
- 每个巡天只覆盖部分天区，越远只剩越亮的天体。“远处补偿”按各巡天自己的密度–距离曲线加亮远处的星系，只是部分抵消。
- 超星系团轮廓由 2M++ 的近红外光度平滑后算出，属于**推算**；各大星系的盘面是**示意**。
