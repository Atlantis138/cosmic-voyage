# 宇宙漫游 · Cosmic Voyage

从行星到宇宙网的三维科普站点：在同一个画面里，从地球附近一路连续缩放到宇宙微波背景。每个尺度上的天体都来自真实的观测数据，并说明人类是怎么测出它们的距离的。

本项目整合并升级了此前的三个作品：

- [盖亚 DR4 · 三维银河](https://atlantis138.github.io/my-pages/gaia-dr4/galaxy3d/)
- [宇宙网 · 三维宇宙地图](https://atlantis138.github.io/my-pages/cosmic-web/map3d/)
- [太阳系探索](https://github.com/Atlantis138/Solar-System-Explorer)（将重写为精简版）

## 当前状态

M0–M4 基本完成：四个尺度（太阳系、太阳邻域、银河系、宇宙）在同一个引擎里连续缩放，配有 19 站的“距离阶梯”导览、六篇科普短文、数据集与致谢页面。站点：<https://atlantis138.github.io/cosmic-voyage/>（需在仓库设置中启用 Pages）。

## 本地开发

```sh
pnpm install
git worktree add ../cv-data data        # 发布的数据文件在孤立分支 data 上
ln -s ../../cv-data public/data
pnpm dev                                # http://localhost:4321/cosmic-voyage/
pnpm check && pnpm test && pnpm build   # 类型检查与格式、单元测试、构建
pnpm e2e                                # 冒烟测试（先 build；可用 PW_CHROMIUM 指定浏览器）
```

- 引擎：`src/engine/`；各尺度的场景模块：`src/scales/`；界面：`src/ui/`；页面：`src/pages/`
- 文案、导览、文章与数据集登记：`src/content/`
- 数据管线：`pipeline/`，格式规格见 [DATA-FORMAT.md](docs/DATA-FORMAT.md)

- [路线图](docs/ROADMAP.md)：目标、内容主线、里程碑与验收标准
- [技术架构](docs/ARCHITECTURE.md)：技术选型、坐标系与精度方案、数据格式、部署
