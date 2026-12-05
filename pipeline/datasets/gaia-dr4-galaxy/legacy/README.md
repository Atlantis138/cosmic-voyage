# 三维银河：数据管线

所有数据都来自 ESA Gaia 档案库（`gaiadr4`），查询要通过 TAP 异步服务提交。发布期间匿名队列常常排满，最好登录后再查。

在一个工作目录（下称 `work/`）里依次执行：

```bash
export REQUESTS_CA_BUNDLE=...            # 如有代理
# 1. 按 source_id 分块下载（模板里的 {lo}/{hi} 由 chunks2.py 填入）
python chunks2.py cep.tpl 4  cep          # 经典、II 型、反常造父变星（约 1.9 万）
python chunks2.py rr.tpl  8  rr           # RR 天琴变星（约 24.6 万）
python chunks2.py disk.tpl 24 disk        # 全体恒星：random_index < 3000 万中视差信噪比 > 9 的星，
                                          # 加上 random_index < 600 万中视差信噪比 > 4.5 或 GSP-Phot 距离 < 4 kpc 的星
python chunks2.py hot.tpl 24 hot2         # Teff > 10 000 K，视差信噪比 > 5（构建时再收紧到 > 15 000 K、> 10）
python tap.py mc_sample.sql mc_s.csv      # 麦哲伦云成员表与主表联查，random_index < 4000 万（2%）
# 2. 球状星团成员（星表来自 Baumgardt & Vasiliev），红化取自 Harris (2010)
mkdir -p ext && curl -o ext/gc_orbits.txt https://people.smp.uq.edu.au/HolgerBaumgardt/globular/orbits_table.txt
curl -o ext/mwgc.dat https://physics.mcmaster.ca/~harris/mwgc.dat
python gc_members.py ext/gc_orbits.txt gc  # 每团随机取至多 3000 颗
python gc_counts.py ext/gc_orbits.txt gc   # 达到上限的星团补查完整成员数，写入 gc/counts.csv
# 3. 肉眼亮星（G < 7）：Gaia 亮星、亮星专用天体测量表、依巴谷星表及官方交叉匹配
mkdir -p bright
python tap.py bright_gaia.sql bright/gaia_bright.csv   # gaia_source 中 G < 7.2
python tap.py bright_bsa.sql  bright/bsa.csv           # bright_source_astrometry
python tap.py bright_hip.sql  bright/hip_bright.csv    # 依巴谷 V < 7.5，经 DR3 最佳邻居 → DR4 邻域表连到 DR4 source_id
# 4. 生成浏览器用的二进制分块与 manifest.json
python build_galaxy.py . ../data
```

## 关键处理

- **视差零点**：DR4 类星体的平均视差约为 −0.05 mas，所有视差都先减去逐星给出的 `tentative_parallax_bias`（缺失时取 −0.05）。
- **周光关系**：使用 Wesenheit 星等 W = G − 1.90 (BP − RP)，按类型拟合 W 与 log P 的线性关系。
  - 斜率由大麦云成员确定，大麦云距离模数取 18.477。
  - 零点再用银河系内视差信噪比大于 10 的同类变星重新定标（视差先做零点改正）。
  - 麦哲伦云内的变星保留大麦云标定。
  - 拟合结果写在 `manifest.json` 的 `fits` 字段里。
- **麦哲伦云**：
  - 大麦云按倾斜圆盘放置：i = 34.7°，节线方位角 Θ = 122.5°，D₀ = 49.59 kpc。
  - 小麦云全部放在平均距离 62.44 kpc。
- **坐标**：astropy `Galactocentric` 默认参数（R₀ = 8.122 kpc，z☉ = 20.8 pc）。输出轴为 (X, Z, −Y)，所以 three.js 的 y 轴指向银河北极。
- **图层互不重复**：每颗星只出现在一层。变星、球状星团成员、热 O、B 星先各自全量收录，再从两份随机样本中剔除。
  - 普通恒星来自三组样本：① 1.5% 样本中零点改正后视差信噪比 > 10 的星（视差距离，每点约 67 颗）；② 0.3% 样本中其余的星（GSP-Phot 距离 ≤ 4 kpc，麦哲伦云天区内不用；否则视差信噪比 > 5 的视差距离；每点约 333 颗）；③ Teff > 15 000 K、视差信噪比 > 10 的热星全量（每点 1 颗）。
  - 再按 (BP−RP)₀ 与 M_G 在赫罗图上分成五层：O、B 型星（ob）、A–K 主序星（ms）、M 矮星（md）、红巨星（gi）、白矮星与热亚矮星（wd）。界线见 `classify()`，以 Pecaut & Mamajek 主序为参照。白矮星只从视差信噪比 > 10 的样本里取。
  - 每层由若干 part 组成，同一 part 内的点有相同的权重（每点代表的星数）和测距方法（parallax / gspphot / pl / cluster / geometry）。
  - 以 RR 天琴变星的周光距离为标尺，GSP-Phot 距离在 4 kpc 内偏差 1–2%，更远处系统性偏短（10–20 kpc 偏短约 20%，麦哲伦云成员被放到约 8 kpc），所以截在 4 kpc。
  - 构建时还用 ① 组画出图例用的小赫罗图 `hrd_legend.png`，分类边界多边形写进 manifest 的 `hrd` 字段。
- **肉眼亮星（br 层）**：G < 7 的星每颗一个点，不进随机样本（样本里剔除这些 source_id 和 G < 7 的星）。
  - 依巴谷星优先用官方交叉匹配（DR3 `hipparcos2_best_neighbour` → DR4 `dr3_neighbourhood`），没有的再按 60″ 内、|ΔG| < 1 位置匹配。source_id 必须按 Int64 读入，按浮点读会丢精度、匹配数减半。
  - 视差取 Gaia 与依巴谷（van Leeuwen 2007）中相对误差小的一个；信噪比 < 3 时距离取 1/(3σ)，并截在 1.3 pc – 20 kpc。
  - Gaia 测不了的最亮星（天狼星、织女星、心宿二等 138 颗）用依巴谷的位置与视差，G 由 V 和 B−V 换算（Riello et al. 2021），BP−RP 由 B−V 插值。
  - 保留**观测**颜色与视星等推得的绝对星等（不扣红化），让“肉眼”模式下看到的颜色与夜空一致。part 按测距方法分为 parallax 与 hip。
  - manifest 的 `stars` 是 21 颗命名亮星（名称、位置、V 星等），`nebulae` 是十个著名电离氢区的示意（名称、位置、大小，文献距离），`places.pleiades` 是昴星团。
- **变星归位**：球状星团（Baumgardt 星表）与经典矮星系中，天球位置、自行与大致距离相符的 RR 天琴变星，以及大、小麦哲伦云的 RR 天琴变星与造父变星，各写两份 part：`alt: "raw"`（单星周光距离）与 `alt: "sys"`（星团 / 矮星系：成员周光距离中位数加按投影大小缩小的纵深；麦哲伦云：几何模型加截断、缩小的残差，见 `mc_settle()`）。浏览器按“变星归位”开关二选一。星团与矮星系的中位距离与文献相符到几个百分点，列在 manifest 的 `systems` 字段。
- **本征颜色与光度**：
  - 普通恒星用 DR4 的 E(BP−RP) 扣除红化，A_G = 1.90 E(BP−RP)。
  - 变星的本征颜色由周期–颜色关系给出（RR 天琴变星、II 型与反常造父变星用 |b| > 45° 的银河系星并假定 E(BP−RP) = 0.03；经典造父变星用大麦云成员并假定 0.12），绝对星等 M_G = M_W + 1.90 (BP−RP)₀。
  - 麦哲伦云取平均红化 0.12 / 0.06；球状星团取 Harris 星表的 E(B−V) × 1.339。E(B−V) > 1.5 的星团未收录，比红巨星支顶端还亮（M_G < −4）的成员视为前景星剔除。
  - 检验：逐团累加的光度与 Harris 星表总星等相比，中位数暗 0.4 等，与 Gaia 漏掉最暗成员相符。
- **数据格式**：每颗星 8 字节，依次是 int16 ×3（在本 part 包围盒内量化的位置）、uint8 本征颜色码、uint8 绝对星等码。manifest 的 `layers.<层>.parts[]` 里，`w` 是每点代表的真实星数，`method` 是测距方法，`lmean` 是每点的平均光度，`files` 是分块列表。每个 part 整体随机打乱后切块：第一块 1 万条（让每层都能很快先画出来），之后每块 5 万条（400 kB），所以任意前缀都是均匀子样本，浏览器只下载点数预算需要的那几块。
- **银盘结构示意**（前端可选图层，不是 Gaia 数据）：旋臂用 Reid et al. (2019) 表 2 的对数螺线参数，在浏览器里画到画布纹理上；银棒（半长 5 kpc、27°）与指数盘（标长 2.6 kpc）取文献典型值。
- **两种移动方式**（`app.js` 的 navigation 一节）：“沙盘”用 OrbitControls 围绕中心旋转、缩放，双击时取光标附近已绘制星点的距离中位数作为新中心；“漫游”是无滚转的第一人称飞行（偏航 + 俯仰，视场角放宽到 68°，近处星点的最大像素尺寸同时缩小），速度为到最近地标（太阳、银心、大小麦哲伦云、人马座矮星系）距离的 0.4 倍每秒，再乘速度档。鼠标、键盘、触屏（摇杆、单指环顾、双指滑行、双击）的对应关系写在页面“数据与方法 → 操作”里。导览最后一站“从太阳看星空”进入漫游模式并缓慢扫过全天。
- **肉眼模式与锐度**（着色器 `VS` 的 uEye 分支）：从镜头位置算每点的视星等，相对极限星等（亮度滑块，6.5 + 2.5 × 滑块值）换算成亮度；单星画成锐利的点，越亮越大并带柔光，代表多颗星的样本点画成同样锐利的小点，暗星的光叠加成银河光带。锐度滑块改变点的轮廓（高斯核宽度），亮度按总光量守恒重新缩放，核心不细于约一个像素；分布图（显著度拉满）下不做缩放，保持每点同样的峰值。
- **标注调度**（`placeLabels()`）：每个标注有优先级与出现距离（相对太阳 `home`、相对天体本身 `obj`，或大尺度地标的近 / 远距离），每帧按优先级排序、去掉互相重叠的，再限制总数（桌面 14、手机 9）和亮星 / 星云的各自上限。
- **前端依赖**：three.js r147 与 OrbitControls 放在 `vendor/`（自托管，国内访问 CDN 较慢）。

## 发布

每次改动 `app.js`、`style.css` 或重新生成 `data/` 后，把 `app.js` 里的 `VER` 和 `index.html` 中两处 `?v=` 改成同一个新值。GitHub Pages 允许浏览器把文件缓存 10 分钟，不改版本号的话，新页面可能和旧脚本或旧数据块混在一起。
