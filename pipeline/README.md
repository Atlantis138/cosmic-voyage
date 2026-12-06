# 数据管线

把外部星表变成站点使用的数据文件（格式见 [docs/DATA-FORMAT.md](../docs/DATA-FORMAT.md)）。原始下载与构建产物都不进本仓库；发布的数据在 `data` 分支上，更新流程见 [docs/MAINTENANCE.md](../docs/MAINTENANCE.md) 第 4 节。

```sh
python -m venv .venv && . .venv/bin/activate
pip install -r pipeline/requirements.txt
```

以下命令都在 `pipeline/` 目录下运行。每个数据集分“下载”和“构建”两步：下载结果留在本地的工作目录，构建可以离线反复重跑。构建脚本把结果写到 `<输出目录>/<数据集 id>/<日期>-<内容哈希>/`，并打印这个版本号；把它填进 `src/content/datasets/<id>.md` 的 `data.version`。

| 数据集 | 下载 | 构建 |
|---|---|---|
| `small-bodies` 小行星与外海王星天体（JPL 小天体数据库） | `sh datasets/small-bodies/fetch.sh <工作目录>` | `python datasets/small-bodies/build.py <工作目录> <输出目录>` |
| `solar-ephemeris` 矮行星、小天体与卫星的星历（JPL Horizons，1900–2100） | `python datasets/solar-ephemeris/fetch.py <工作目录>`（约 50 次请求，已下载的文件会跳过） | `python datasets/solar-ephemeris/build.py <工作目录> <输出目录>`（同时与 Horizons 逐个核对，超差即失败；另写出 `<工作目录>/fallback.txt`，即 `src/scales/solar/bodies.ts` 里的备用根数） |
| `open-clusters` 疏散星团（Hunt & Reffert 2023，VizieR） | `sh datasets/open-clusters/fetch.sh <hr23.tsv>` | `python datasets/open-clusters/build.py <hr23.tsv> <输出目录>` |
| `local-bubble` 本地泡泡壁（O’Neill 等 2024，Harvard Dataverse） | `sh datasets/local-bubble/fetch.sh <lb.fits>` | `python datasets/local-bubble/build.py <lb.fits> <输出目录>`（另需 astropy、healpy） |
| `radcliffe-wave` 拉德克利夫波波形（Konietzka 等 2024，Harvard Dataverse） | `sh datasets/radcliffe-wave/fetch.sh <rw.csv>` | `python datasets/radcliffe-wave/build.py <rw.csv> <输出目录>` |
| `pulsars` 脉冲星（ATNF 脉冲星星表） | `sh datasets/pulsars/fetch.sh <psrcat.db>`（总是最新版，版本号在文件第一行） | `python datasets/pulsars/build.py <psrcat.db> <输出目录>` |
| `black-holes` 沉睡黑洞（Gaia DR4 `bh_two_body_orbit`） | `sh datasets/black-holes/fetch.sh <bh.csv>`（Gaia 档案库，126 行） | `python datasets/black-holes/build.py <bh.csv> <输出目录>`（只取可信度 1 级） |
| `solar-neighbourhood` 100 pc 内恒星（Gaia DR4） | `python datasets/solar-neighbourhood/tap.py datasets/solar-neighbourhood/query.sql <gaia100.csv>`（按 source_id 分段请求 Gaia 档案库） | `python datasets/solar-neighbourhood/build.py <gaia100.csv> <输出目录> [<hip.csv> <constellations.json> <real_stars.json>]`（只更新恒星层时，加 `--sky <上一版的 sky.json>` 复用星座数据） |
| `gaia-dr4-galaxy` 三维银河、`cosmic-web` 宇宙网 | 来自此前的两个页面，原始脚本已迁入 `datasets/gaia-dr4-galaxy/legacy/`、`datasets/cosmic-web/legacy/`（见各自的 README） | 先用旧脚本构建（或直接用 my-pages 里已发布的旧格式数据），再 `python convert_legacy.py <my-pages 检出目录> <输出目录>`：数据块原样复制，只重写清单 |

`cvlib/` 是公共函数：坐标换算到全站统一的银心坐标系（秒差距）、位置量化、写记录与清单、按内容哈希发布版本。
