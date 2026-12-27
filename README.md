# 暖心家厨 · 家庭菜谱（服务端版）

一个面向家庭的点外卖式菜谱应用：左侧按分类/口味选菜，右侧查看详情与步骤，支持“今天吃什么”随机抽菜、今日菜单、自动合并食材生成买菜清单，以及厨房大字模式、屏幕常亮与倒计时器。

这一版从原来的浏览器 `localStorage` 单文件版升级为**真正的客户端-服务端架构**：菜谱、配料、步骤、今日菜单、买菜勾选与设置全部保存在服务端 SQLite 数据库中，家里所有设备共享同一份数据；图片作为文件存储并挂载到数据卷；样式与图标全部本地化，不依赖外网 CDN。

## 目录结构

```
├── Dockerfile                  # 生产镜像（node:24-slim，非 root 运行）
├── docker-compose.yml          # 一键部署，data/ 作为持久化卷
├── docker-compose.https.yml    # 可选：Caddy HTTPS 反向代理叠加配置
├── Caddyfile.example           # Caddy 域名 / 内网自签证书示例
├── data/                       # 运行时数据：cookbook.db + uploads/
├── public/                     # 前端静态资源
│   ├── index.html              # 单页应用（API 驱动）
│   ├── assets/app.css          # 预编译 Tailwind 样式
│   ├── assets/lucide.min.js    # 本地 Lucide 图标库
│   └── images/presets/         # 12 道预置菜谱配图
├── server/
│   ├── package.json
│   ├── src/                    # Express + SQLite 服务端
│   │   ├── index.js            # 入口、路由、静态资源、错误处理
│   │   ├── db.js               # SQLite 建表与事务
│   │   ├── repo.js             # 数据访问与首次初始化
│   │   ├── validate.js         # 入参校验与规范化
│   │   ├── images.js           # 图片落盘、格式校验与清理
│   │   ├── backup.js           # 备份导出 / 覆盖式恢复
│   │   └── presets.json        # 12 道预置菜谱数据
│   ├── tailwind.config.cjs     # 样式编译配置
│   ├── assets-src/input.css    # Tailwind 入口
│   └── test/                   # API 测试 + 浏览器端到端测试
├── scripts/extract-presets.mjs # 从旧单文件版抽取预置数据与图片（一次性）
└── family_cookbook.html        # 旧版单文件离线版（保留备查，不再维护）
```

## Docker 部署（推荐）

```bash
docker compose up -d --build
```

打开 `http://<服务器IP>:8080` 即可使用（端口可通过 `COOKBOOK_PORT=9000 docker compose up -d` 修改）。

- 数据持久化在宿主机 `./data/` 目录中：`cookbook.db`（SQLite，WAL 模式）与 `uploads/`（自定义上传图片）。升级或重建容器不会丢失数据。
- 首次启动会自动写入 12 道预置菜谱和初始今日菜单；之后即使把菜谱全部删光，重启也不会再次“复活”预置菜谱。
- 容器内置健康检查；非 root 用户运行；无外部依赖，断网也能完整使用。

### HTTPS（建议开启）

`navigator.wakeLock`（厨房常亮）和 `navigator.clipboard`（复制买菜清单）只在安全上下文（HTTPS 或 `localhost`）生效。若通过 `http://192.168.x.x:8080` 访问，常亮功能会提示不支持，复制会降级为 `execCommand`。

有公网域名时，使用 Caddy 自动签发证书：

```bash
cp Caddyfile.example Caddyfile
# 编辑 Caddyfile，把 cookbook.example.com 换成你的域名
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

仅内网使用时，可以取消 `Caddyfile` 中 `tls internal` 示例的注释（客户端需信任 Caddy 的根证书），或放在 Tailscale / 已有反向代理之后。

> 当前版本不含用户登录，适合家庭内网或受控反代环境。若要直接暴露到公网，请在反向代理层加 Basic Auth 或 SSO，避免任何人都能修改菜谱。

## GitHub 自动构建并推送到 Docker Hub

仓库已内置 `.github/workflows/docker-push.yml`：推送代码到 `main` / `master` 或打 `v*.*.*` 标签时，GitHub Actions 会先执行 `npm test`，通过后再用 buildx 构建 `linux/amd64` + `linux/arm64` 双架构镜像并推送到 Docker Hub，同时带上 `latest`、语义化版本和 commit SHA 标签。

首次配置步骤：

1. 在 GitHub 新建仓库，在本地项目根目录初始化并推送：

   ```bash
   git init
   git add .
   git commit -m "feat: server-backed family cookbook"
   git branch -M main
   git remote add origin https://github.com/<你的GitHub用户名>/<仓库名>.git
   git push -u origin main
   ```

2. 在 Docker Hub 创建 `family-cookbook` 仓库（即 `<用户名>/family-cookbook`，GitHub 仓库名可以不同），并在 **Account settings → Security → New Access Token** 创建带 Read/Write/Delete 权限的 Token。
3. 在 GitHub 仓库 **Settings → Secrets and variables → Actions → New repository secret** 添加两个 Secret：
   - `DOCKERHUB_USERNAME`：Docker Hub 用户名
   - `DOCKERHUB_TOKEN`：上一步创建的 Access Token
4. 回到 **Actions** 标签页即可看到构建进度；也可点 `Run workflow` 手动触发。

在服务器上拉取 Hub 镜像部署（不构建）：

```bash
echo "DOCKERHUB_USERNAME=你的用户名" > .env
docker compose -f docker-compose.hub.yml up -d
```

打版本标签（`git tag v2.0.0 && git push origin v2.0.0`）会生成 `2.0.0` 与 `2.0` 两个镜像标签，方便固定版本升级。

## 本地开发与测试

需要 Node.js >= 22.5（使用内置 `node:sqlite`，无需原生编译）：

```bash
cd server
npm install
npm start                 # http://localhost:3000，数据写入 ../data
npm run build:css         # 修改 public/index.html 中的类名后需重新编译样式
npm test                  # 12 组 API 测试（自动使用临时数据库）
npm run test:e2e          # 可选：浏览器端到端测试（30 项断言，需本机 Chrome）
```

环境变量：`PORT`（默认 `3000`）、`DATA_DIR`（默认项目根目录下的 `data`）。

## 数据备份与迁移

- **完整备份**：点击右上角「备份」→「导出数据（JSON 备份）」。服务端会把菜谱配图（含预置图与上传图）内嵌为 data URL，因此单个 JSON 文件即可完整迁移到另一台服务器。
- **恢复**：选择备份 JSON 后，会先弹确认框，再由服务端在单个事务中整体覆盖菜谱、今日菜单、买菜勾选与设置，并重建图片文件。
- **宿主机层备份**：直接打包 `./data/` 目录即可（建议先停止容器或保证无写入）。
- **恢复默认菜谱**：会重置为 12 道预置菜谱、初始 3 道今日菜单并清空勾选与上传图片；调料开关和临时加买项按原逻辑保留。

## API 概览

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/health` | 健康检查 |
| `GET /api/bootstrap` | 一次性拉取菜谱、今日菜单、买菜勾选、临时加买与设置 |
| `POST /api/recipes` | 新建菜谱（支持 `data:image/...` 图片，服务端自动落盘压缩后的图） |
| `PUT /api/recipes/:id` | 更新菜谱（替换/清空图片时自动清理旧上传文件） |
| `DELETE /api/recipes/:id` | 删除菜谱（级联移出今日菜单并清理上传图片） |
| `POST /api/recipes/restore-presets` | 恢复默认 12 道预置菜谱 |
| `POST /api/menu` / `DELETE /api/menu/:id` / `DELETE /api/menu` | 加入（支持 `recipeIds` 批量）、移出、清空今日菜单 |
| `PUT /api/shopping/checks` / `DELETE /api/shopping/checks` | 勾选/取消食材、重置全部已买状态 |
| `POST /api/manual-items` / `PATCH /api/manual-items/:id` / `DELETE /api/manual-items(/:id)` | 临时加买项的增删改与勾选 |
| `PUT /api/settings` | 更新调料显示开关 |
| `GET /api/backup` / `POST /api/backup/restore` | 导出与恢复完整备份 |

所有写操作都有字段校验、长度限制与图片魔数校验（仅允许 JPG / PNG / WebP / GIF，拒绝 SVG 以防脚本注入）；响应统一包含安全头与 CSP。
