# 数据格式

网页只读取已经发布好的静态文件：每个数据集一个目录 `<id>/<版本>/`，里面一份 `manifest.json` 加若干二进制块。版本 = 构建日期 + 内容哈希的前 8 位（例如 `2026-12-04-33c62443`），发布后永不修改，浏览器可以长期缓存。站点通过数据集登记文件（`src/content/datasets/<id>.md` 的 `data.version`）决定读哪个版本。

发布的文件放在本仓库的孤立分支 `data` 上，部署工作流把它复制到站点的 `/cosmic-voyage/data/` 下（见 `ARCHITECTURE.md` §8）。本地开发时把 `public/data` 链接到 `data` 分支的一个工作树：

```sh
git worktree add ../cv-data data
ln -s ../../cv-data public/data   # public/data 已在 .gitignore 中
```

Python 写入工具在 `pipeline/cvlib/`，各数据集的下载与构建脚本在 `pipeline/datasets/<id>/`。

## 通用约定

- **坐标系**：astropy 的银心坐标系（`Galactocentric` 默认参数，带倾角：人马座 A* 在原点，太阳在 (−8121.97, 20.8, 0) pc），three.js 轴向为 (X, Z, −Y)：X 从太阳指向银心，Y 指向银心坐标系的北极（与北银极差 0.147°）。单位 pc。管线一律用 `cvlib` 的换算函数（`galactic_to_frame`、`heliocentric_to_frame`、`galactic_vec_to_frame`），不自己写旋转（D65）。“相对太阳”的数据（`sun-relative`）用同一套轴向，只是原点在太阳。
- 太阳系内的数据（小天体轨道、星历）用日心黄道 J2000 坐标系（卫星用母行星中心的 ICRF 轴向），单位 AU，由前端换算。
- 清单里的 `schema` 字段标明格式与版本；读取器遇到不认识的主版本号应报错，而不是猜。

## `cosmic-voyage/points@2`：点云

用于恒星（Gaia）与星系（红移巡天）。

### 清单

```jsonc
{
  "schema": "cosmic-voyage/points@2",
  "frame": "galactocentric",
  "unit": "pc",
  "id": "solar-neighbourhood",
  "record": {
    "stride": 8,
    "color": { "name": "bp_rp", "min": -0.6, "max": 4.5 },   // 颜色码 0–255 线性对应 min–max
    "mag": { "name": "M_G", "at0": 16, "at1": -10 }          // 星等码 0–255 线性对应 at0–at1
  },
  "layers": {
    "nb": {
      "parts": [
        {
          "weight": 1.0,          // 每个点代表的真实天体数
          "count": 273662,
          "lo": [x, y, z], "hi": [x, y, z],   // 包围盒（pc）
          "files": [["nb_00.bin", 10000], ["nb_01.bin", 50000], ...],
          "method": "parallax",   // 测距方法：parallax / gspphot / pl / z ...
          "kind": "measured",     // measured / derived / illustrative
          "lmean": 0.116,         // 平均光度（以太阳为 1），用于亮度归一
          "role": "census",       // 可选，恒星数据集：bright / census / single / sample（见下）
          "shell": [30, 100]      // 可选：part 里的点离太阳的距离范围（pc，上限 null 表示不限）
        }
      ],
      "meta": { ... }             // 图层的选样条件等，读取器不依赖
    }
  },
  "extras": { ... }               // 数据集特有的附加信息（标注、视角、附表文件名）
}
```

一个图层（layer）对应界面上的一个开关，可以由几个 part 组成（例如不同测距方法、不同权重的子样本）。一个图层也可以分在几个数据集里：同一 id 的图层由界面一起开关（恒星的类型图层就分在 `gaia-dr4-galaxy` 与 `solar-neighbourhood` 两处）。

**一星一条（D66）**：恒星数据集里每颗星只写一次。`role` 说明 part 里是什么：`bright` 比 G = 7 亮的全部恒星（实测颜色与亮度），`census` 100 pc 普查的全部恒星，`single` 其他整套收录的单颗星（温度高于 15 000 K 的热星），`sample` 抽样（每点代表 `weight` 颗星）。界面只在 `sample` 的点里挖掉 100 pc 内的部分（那里由普查代替），`bright` 与 `census` 不受点数预算限制。

**按距离分壳（D66）**：一组点按离太阳的距离分成几个 part（`cvlib.shell_parts`，恒星数据集用 0、5、30、100、200、2000、1 万、5 万 pc 为界），每个 part 有自己的包围盒，从太阳看出去的方向误差不超过约 0.015°。

### 二进制记录

小端序，每条 8 字节：

| 偏移 | 类型 | 内容 |
|---|---|---|
| 0 | int16 ×3 | 位置，在 part 的包围盒内量化：`p = lo + (q / 32767 × 0.5 + 0.5) × (hi − lo)` |
| 6 | uint8 | 颜色码 |
| 7 | uint8 | 星等码 |

量化步长是包围盒边长的 1/65535；例如 200 pc 的盒子约 0.003 pc。要给某个点配标签时，用 `cvlib.dequantize` 算出它解码后的位置写进附表，标签就正好落在点上。

### 前缀即样本

每个 part 在写入前**整体随机打乱**，再按 `files` 的顺序切块（第一块通常较小，便于快速出图）。因此读取任意前 N 个点，都是整个 part 的一个均匀随机子样本：点数预算就是绘制数量，远处或低配设备只读前几块即可。按预算缩减时，每点代表的天体数相应放大（`weight × count / drawn`）。

## `cosmic-voyage/orbits@1`：轨道根数

用于太阳系小天体，在顶点着色器里解开普勒方程得到当前时刻的位置（二体近似，几十年内够用）。

```jsonc
{
  "schema": "cosmic-voyage/orbits@1",
  "frame": "heliocentric-ecliptic-j2000",
  "unit": "AU",
  "record": { "stride": 32, "fields": ["a", "e", "i", "node", "peri", "M", "epoch_jd_minus_2451545", "group"] },
  "groups": [{ "id": 0, "name": "近地小行星", "count": 97 }, ...],
  "count": 136898,
  "files": [["sb_00.bin", 20000], ...]
}
```

每条记录 8 个 float32（小端）：半长轴 a（AU）、偏心率 e、倾角 i、升交点黄经 Ω、近日点幅角 ω、平近点角 M（以上角度单位为度）、历元（儒略日 − 2451545）、类别编号。与点云一样，文件整体随机打乱。

## `cosmic-voyage/ephemeris@1`：太阳系天体星历

用于 astronomy-engine 不覆盖的矮行星、小天体与卫星（数据集 `solar-ephemeris`，来自 JPL Horizons；读取器 `scales/solar/ephemeris.ts`，D64）。一份 `manifest.json` 加一个节点文件：

```jsonc
{
  "schema": "cosmic-voyage/ephemeris@1",
  "frame": "heliocentric-ecliptic-j2000; moons: parent-centred ICRF",
  "unit": "AU",
  "id": "solar-ephemeris",
  "kind": "measured",
  "time": "TDB",                       // 所有时刻为儒略日（TDB）
  "range": [2415020.5, 2488069.5],     // 1900-01-01 – 2100-01-01
  "file": "nodes.bin",
  "fields": ["a", "e", "i", "node", "peri", "M", "n"],
  "helio": {                           // 绕太阳的天体：日心黄道 J2000
    "ceres": { "t0": 2415020.5, "step": 40, "count": 1828, "offset": 0 }, ...
  },
  "moons": {                           // 卫星：母行星中心，ICRF 轴向
    "phobos": {
      "parent": "mars",
      "pole": [x, y, z],               // 参考面的极（ICRF 单位矢量）；面内 x 轴 = 它在 ICRF 赤道上的升交点
      "a": 6.27e-5, "e": 0.0151, "i": 1.076,     // AU、度（相对参考面）
      "node": [Ω0, Ω1],                // 升交点经度 = Ω0 + Ω1·T，T 为距 J2000 的儒略世纪数，度
      "peri": [ϖ0, ϖ1],                // 近点经度（Ω + ω），同上
      "lam": [λ0, λ1, λ2]              // 平经度 = λ0 + λ1·T + λ2·T²
    }, ...
  },
  "audit": { "ceres": { "samples": 1975, "max_arcsec": 0.44, "rms_arcsec": 0.11 }, "phobos": { "max_deg": 0.1, ... }, ... },
  "source": "..."
}
```

节点文件是小端 float32，每个节点 7 个数：半长轴 a（AU）、偏心率 e、倾角 i、升交点黄经 Ω、近日点幅角 ω、平近点角 M（度）、平均运动 n（度/日），都是 Horizons 在该时刻的日心密切根数。天体的第 k 个节点从第 `offset + 7k` 个数开始，时刻为 `t0 + k·step`。

读取方法：时刻 t 落在节点 j、j+1 之间时，分别从两个节点按二体运动推算到 t（M = M₀ + n·Δt），再按 w = (t − t_j)/step 线性混合两个位置；在范围之外，从最近一端的节点推算。卫星的位置由上面的平均轨道直接算出（M = λ − ϖ，ω = ϖ − Ω），再从参考面转到 ICRF。`audit` 是构建时与 Horizons 独立样本比较的结果（从太阳或母行星看的角度偏差），读取器不依赖。

## `cosmic-voyage/shell@1`：围绕太阳的封闭面

用于本地泡的泡壁。一份 `manifest.json` 加一个二进制文件：

```jsonc
{
  "schema": "cosmic-voyage/shell@1",
  "frame": "sun-relative",          // 相对太阳的位置，三维引擎轴向（同 sky.json）
  "unit": "pc",
  "id": "local-bubble",
  "kind": "derived",
  "grid": { "lon": 180, "lat": 89, "step": 2, "poles": true },
  "record": { "stride": 8, "quantum": 0.025, "wall": { "name": "log10_Ag", "min": -3, "max": 0 }, "thick": { "name": "thickness_pc" } },
  "file": "shell.bin",
  "count": 16022,                   // lon × lat + 2
  "meta": { ... }                   // 来源、平滑尺度等，读取器不依赖
}
```

顶点顺序：第 0 个是银河南极方向，然后从南到北 `lat` 行（银纬 −90 + step、−90 + 2 step……，不含两极），每行 `lon` 个顶点（银经 0、step、2 step……，绕一圈不重复），最后一个是北极方向。三角形由读取器按这个网格连接（`scales/neighbourhood/shellGrid.ts`）。

每条记录 8 字节，小端序：

| 偏移 | 类型 | 内容 |
|---|---|---|
| 0 | int16 ×3 | 相对太阳的位置 × `quantum`（pc） |
| 6 | uint8 | 泡壁强度码，0–255 线性对应 `wall.min`–`wall.max` |
| 7 | uint8 | 泡壁厚度（pc，最多 255），读取器目前不用 |

## `cosmic-voyage/curve@1`：一条曲线

用于拉德克利夫波。只有一份 `manifest.json`，点列直接写在里面：

```jsonc
{
  "schema": "cosmic-voyage/curve@1",
  "frame": "sun-relative",          // 相对太阳的位置，三维引擎轴向（同 sky.json）
  "unit": "pc",
  "id": "radcliffe-wave",
  "kind": "derived",
  "columns": ["x", "y", "z", "vz_kms"],   // 位置（pc）之后可以带每点的附加量，读取器只依赖前三列
  "points": [[x, y, z, vz], ...],          // 沿曲线的顺序
  "meta": { ... }
}
```

## 附表

- 太阳邻域的 `sky.json`（相对太阳，pc；位置取自星点本身解码后的坐标，D66）：
  - 星座连线 `constellations[{id, lines: [[x1,y1,z1,x2,y2,z2], ...], hips: [[HIP, HIP], ...], label: [x,y,z]}]`：连线来自 d3-celestial，顶点按依巴谷编号对到星点；少数没有星点的暗星用依巴谷位置；
  - 亮星 `stars[[HIP, x, y, z, V], ...]`（V ≤ 6.5）：名字不在数据里，界面按 HIP 查 `src/content/strings/zh/stars.ts`；
  - 近邻恒星 `near[[id, x, y, z, G], ...]`：20 pc 内的全部单颗星，id 是 Gaia DR4 source_id（字符串；只有依巴谷的写 `hip:<编号>`），名字在 `NEAR_STARS`；
  - 疏散星团 `clusters[[名称, x, y, z], ...]`：Hunt & Reffert (2023) 中 500 pc 内的疏散星团（与 `open-clusters` 用同一组数值）。
- 黑洞数据集清单的 `extras.systems`：每个系统 `[Gaia 名, x, y, z, 距离 pc, 黑洞质量 M☉, 轨道周期 天]`（位置为统一坐标系，pc），目前前端不读。
- 宇宙网数据集的等值面、纤维、空洞等附加几何体，文件名写在清单的 `extras` 中。

## 发布

`cvlib.publish` 把构建好的暂存目录按内容哈希移到 `<id>/<日期>-<哈希>/`；同样内容的版本已经存在时直接跳过，从不覆盖已发布的文件。之后在 `data` 分支提交、推送，并把新版本号写进登记文件。

自动校验（记录数与清单一致、坐标落在包围盒内、已知天体落在预期位置）计划在 M5 与 `cvlib` 一起补上。
