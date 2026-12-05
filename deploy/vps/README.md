# VPS 部署

站点在 VPS 上的网址是 <https://atlantis381.top/cosmic-voyage/>。为什么这样部署见 `docs/ARCHITECTURE.md` 第 8.1 节与决策 D63。

## 怎么运作

1. 推送到 `main` → Deploy 工作流构建、测试，`vps` 任务把产物上传到 GitHub 发布 `site-latest`：`site.tar.gz`（站点 + 数据）和 `VERSION`（`<提交号> <site.tar.gz 的 sha256>`）。
2. VPS 上 `cosmic-voyage-update.timer` 每 2 分钟运行一次 `cosmic-voyage-update`（以系统用户 `cosmic-voyage` 身份）：
   - 读 `VERSION`，提交号和正在服务的版本相同就结束；
   - 否则下载 `site.tar.gz`，核对 sha256（对不上说明工作流正在上传，下次再试），解压到 `/srv/cosmic-voyage/releases/<提交号>/`；
   - 把 `/srv/cosmic-voyage/www/cosmic-voyage` 这个符号链接原子地指向新目录，旧版本保留最近 3 个。
3. nginx 的 atlantis381.top 站点里 `include snippets/cosmic-voyage.conf;`（放在需要登录的 `location /` 之前），以 `/srv/cosmic-voyage/www` 为根目录提供 `/cosmic-voyage/`，不经登录。

任何一步失败，站点都保持上一个版本。

## 文件与安装位置

| 本目录 | VPS 上 |
|---|---|
| `cosmic-voyage.nginx.conf` | `/etc/nginx/snippets/cosmic-voyage.conf`，由 `/etc/nginx/sites-available/atlantis-home` 引用 |
| `cosmic-voyage-update` | `/usr/local/bin/cosmic-voyage-update` |
| `cosmic-voyage-update.service`、`.timer` | `/etc/systemd/system/` |

站点文件在 `/srv/cosmic-voyage/`（属主 `cosmic-voyage`）。改了本目录的文件后，要手动装到 VPS 上（下面的命令），推送仓库不会自动更新这些配置。

## 常用命令

AI 会话用 `vps '<命令>'` 执行：

```bash
systemctl list-timers cosmic-voyage-update        # 定时器下次运行时间
journalctl -u cosmic-voyage-update -n 30          # 最近的拉取记录（"now serving <提交号>" 表示切换成功）
readlink /srv/cosmic-voyage/www/cosmic-voyage     # 正在服务的版本
sudo systemctl start cosmic-voyage-update         # 立即检查一次，不等定时器
```

**重新安装配置**（在仓库根目录）：

```bash
tar -cf - -C deploy/vps cosmic-voyage.nginx.conf cosmic-voyage-update cosmic-voyage-update.service cosmic-voyage-update.timer \
  | vps 'mkdir -p ~/cv && tar -xf - -C ~/cv && cd ~/cv &&
    sudo install -m 755 cosmic-voyage-update /usr/local/bin/ &&
    sudo install -m 644 cosmic-voyage-update.service cosmic-voyage-update.timer /etc/systemd/system/ &&
    sudo install -m 644 cosmic-voyage.nginx.conf /etc/nginx/snippets/cosmic-voyage.conf &&
    sudo systemctl daemon-reload && sudo nginx -t && sudo systemctl reload nginx; rm -rf ~/cv'
```

**紧急回退**：正常回滚用 `git revert`（见 MAINTENANCE 第 2 节）。来不及等工作流时，先停定时器再手动指回旧版本，问题修好后重新启用：

```bash
sudo systemctl stop cosmic-voyage-update.timer
ls -t /srv/cosmic-voyage/releases/
sudo -u cosmic-voyage ln -sfn ../releases/<旧提交号> /srv/cosmic-voyage/www/cosmic-voyage
# 修好并部署后：
sudo systemctl start cosmic-voyage-update.timer
```
