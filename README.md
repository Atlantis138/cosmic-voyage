# cosmic-voyage · 数据分支

本分支只存放发布的数据文件，由 `main` 分支的部署工作流复制到站点的 `/cosmic-voyage/data/` 下。
目录结构：`<数据集 id>/<版本>/`，版本 = 构建日期 + 内容哈希，发布后永不修改。
各数据集的来源、处理方法与许可见站点的“数据集”页面与 `main` 分支的 `pipeline/datasets/<id>/`。
