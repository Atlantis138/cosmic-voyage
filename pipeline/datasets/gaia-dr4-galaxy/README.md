# gaia-dr4-galaxy

`legacy/` 是这个数据集的原始下载与构建脚本，2026-12-05 从 my-pages 仓库（提交 6d39847）原样迁入，保证数据可以在本仓库里复现。它们输出的是旧页面的格式（数据块与 manifest），再用 `python convert_legacy.py <目录> <输出目录>` 转成本站格式（`<目录>` 是 my-pages 的检出目录，或按它的结构 `gaia-dr4/galaxy3d/data`、`cosmic-web/map3d/data` 放好旧格式输出的目录；数据块原样复制，只重写清单）。

脚本里的相对路径与旧仓库的目录结构一致：在一个单独的工作目录里运行，不要在本仓库里产生下载文件。用法见 `legacy/` 里的说明（`legacy/README.md`）。
