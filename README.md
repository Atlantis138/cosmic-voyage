# 宇宙漫游 · Cosmic Voyage

从行星到宇宙网的三维科普站点：在同一个画面里，从地球附近一路连续缩放到宇宙微波背景。每个尺度上的天体都来自真实的观测数据，并说明人类是怎么知道的。

站点：<https://atlantis381.top/cosmic-voyage/>（备用：<https://atlantis138.github.io/cosmic-voyage/>）

## 现状

2026-12-04 起处于**维护期**：五个尺度（太阳系、太阳近邻、银河系、近邻宇宙、宇宙大尺度）在同一个引擎里连续缩放，五章 35 个场景与 23 站主导览，“我们怎么知道”系列文章，数据集与致谢页面。维护流程、定期检查与已知问题见 [docs/MAINTENANCE.md](docs/MAINTENANCE.md)。

本项目整合并升级了此前的三个作品：

- [盖亚 DR4 · 三维银河](https://atlantis138.github.io/my-pages/gaia-dr4/galaxy3d/)
- [宇宙网 · 三维宇宙地图](https://atlantis138.github.io/my-pages/cosmic-web/map3d/)
- [太阳系探索](https://github.com/Atlantis138/Solar-System-Explorer)（按精简范围重写）

## 本地开发

需要 Node 22 或更新版本与 pnpm。

```sh
pnpm install
git worktree add ../cv-data data        # 发布的数据文件在孤立分支 data 上
ln -s ../../cv-data public/data
pnpm dev                                # http://localhost:4321/cosmic-voyage/
pnpm check && pnpm test && pnpm build   # 类型检查与格式、单元测试、构建
pnpm e2e                                # 冒烟测试（先 build，会自动启动预览服务器；可用 PW_CHROMIUM 指定浏览器）
```

推送到 `main` 会自动部署到 GitHub Pages（`.github/workflows/deploy.yml`）。

## 目录

| 目录 | 内容 |
|---|---|
| `src/engine/` | 渲染引擎（坐标、渲染、数据加载、导航、标签）；不依赖界面代码 |
| `src/scales/` | 各尺度的场景模块：`solar`、`neighbourhood`、`galaxy`、`cosmic` |
| `src/ui/` | 界面（React）：面板、顶栏、说明卡片 |
| `src/content/` | 所有文字：界面文案、场景与导览、文章、数据集登记 |
| `src/pages/` | 站点页面 |
| `pipeline/` | Python 数据管线，见 [pipeline/README.md](pipeline/README.md) |
| `tests/` | 单元测试（Vitest）与端到端测试（Playwright） |

## 文档

- [维护手册](docs/MAINTENANCE.md)：怎么上线、更新数据、升级依赖、定期检查、已知问题
- [路线图](docs/ROADMAP.md)：目标、内容主线、进度、以后的想法
- [技术架构](docs/ARCHITECTURE.md)：技术选型、坐标系与精度、数据格式、部署、决策记录
- [数据格式](docs/DATA-FORMAT.md)：数据文件规格
