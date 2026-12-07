# gaia-dr4-galaxy

2026-12-07 起，这个数据集与 `solar-neighbourhood` 由 `fetch.py`（下载）和 `build.py`（构建）一起生成，每颗星只写一次（D66）。用法见 [pipeline/README.md](../../README.md) 与两个脚本开头的说明。

`legacy/` 是原始下载与构建脚本，2026-12-05 从 my-pages 仓库（提交 6d39847）原样迁入。现在只有球状星团成员的两个脚本（`gc_members.py`、`gc_counts.py`）和外部星表的下载说明（`gc_orbits.txt`、`mwgc.dat`）还在用；其余脚本留作 2026-12-04 及更早版本的来历，它们的下载撞上了 Gaia 档案库匿名查询的 5 万行上限而被截断（见 docs/research/2026-12-07-data-audit.md），不要再用来构建新版本。旧格式输出可以用 `python convert_legacy.py <目录> <输出目录>` 转成本站格式。

脚本里的相对路径与旧仓库的目录结构一致：在一个单独的工作目录里运行，不要在本仓库里产生下载文件。
