# 暖心家厨 · 家庭菜谱

[![Docker Hub](https://img.shields.io/docker/v/islanddddddd/family-cookbook?label=Docker%20Hub&sort=semver)](https://hub.docker.com/r/islanddddddd/family-cookbook)
[![GitHub](https://img.shields.io/badge/GitHub-wouigw%2Ffamily__cookbook-181717?logo=github)](https://github.com/wouigw/family_cookbook)

一个面向家庭的点外卖式菜谱应用：左侧按分类与口味选菜，右侧查看配料、用量与详细步骤；支持“今天吃什么”随机抽菜、今日菜单、自动合并食材生成买菜清单，以及厨房大字模式、屏幕常亮与倒计时器。

菜谱、菜单、买菜勾选与设置全部保存在服务端 SQLite 数据库中，家里所有设备共享同一份数据；样式与图标完全本地化，容器断网也能正常使用。

- **Docker Hub 镜像**：https://hub.docker.com/r/islanddddddd/family-cookbook
- **GitHub 源码仓库**：https://github.com/wouigw/family_cookbook
- **可用标签**：`latest`（main 分支）、`2.0.0` / `2.0`（版本标签）、`sha-xxx`（提交）

## 快速开始

最简运行（数据保存在宿主机 `./data`）：

```bash
docker run -d --name family-cookbook \
  -p 8080:3000 \
  -v "$(pwd)/data:/app/data" \
  --restart unless-stopped \
  islanddddddd/family-cookbook:latest
```

或使用 Docker Compose（推荐，完整说明见下方 [Docker Compose 部署](#docker-compose-部署)）：

```bash
echo "DOCKERHUB_USERNAME=islanddddddd" > .env
curl -O https://raw.githubusercontent.com/wouigw/family_cookbook/main/docker-compose.hub.yml
docker compose -f docker-compose.hub.yml up -d
```

启动后访问 `http://<服务器IP>:8080` 即可使用（可通过 `COOKBOOK_PORT` 环境变量改端口）。首次启动会自动写入 12 道预置家常菜与配图；之后把菜谱全部删光，重启也不会再次“复活”预置菜谱。

## Docker Compose 部署

### 文件说明

仓库根目录提供三份 Compose 文件，按需单独使用或叠加使用：

| 文件 | 作用 | 适用场景 |
| --- | --- | --- |
| `docker-compose.hub.yml` | 直接拉取 Docker Hub 上的 `islanddddddd/family-cookbook` 镜像，不在本地构建 | 服务器部署，最省事（推荐） |
| `docker-compose.yml` | 用 `Dockerfile` 在本地构建镜像 `family-cookbook:2.0` 并启动 | 改了源码想立即生效，或无法访问 Docker Hub |
| `docker-compose.https.yml` | 叠加一个 Caddy 容器做反向代理并自动启用 HTTPS | 有公网域名，或内网需要 HTTPS（厨房常亮、剪贴板） |

前置条件：Docker Engine 24+ 与 Docker Compose v2（用 `docker compose version` 确认，注意是 `docker compose` 而不是旧的 `docker-compose`）。

### 方式一：使用 Docker Hub 镜像（推荐）

```bash
mkdir -p family-cookbook && cd family-cookbook
curl -O https://raw.githubusercontent.com/wouigw/family_cookbook/main/docker-compose.hub.yml
echo "DOCKERHUB_USERNAME=islanddddddd" > .env
docker compose -f docker-compose.hub.yml up -d
docker compose -f docker-compose.hub.yml logs -f cookbook   # 看到监听 3000 即启动成功
```

- `.env` 中的 `DOCKERHUB_USERNAME` 是镜像所属的 Docker Hub 用户名（官方镜像为 `islanddddddd`；若你 fork 后用自己的账号构建，则填自己的用户名）。
- 默认映射宿主机 `8080` 端口；要换端口，在 `.env` 里追加一行 `COOKBOOK_PORT=9090`。
- 数据保存在当前目录的 `./data`（首次启动自动创建），升级或重建容器不会丢失。

### 方式二：本地构建

```bash
git clone https://github.com/wouigw/family_cookbook.git
cd family_cookbook
docker compose up -d --build
```

默认读取 `docker-compose.yml`，基于 `node:24-slim` 构建生产镜像 `family-cookbook:2.0`（只安装生产依赖，以非 root 用户 `node` 运行，内置 `HEALTHCHECK`）。修改代码或 `public/` 下的静态资源后，执行 `docker compose up -d --build` 重新构建即可；端口同样可通过 `.env` 中的 `COOKBOOK_PORT` 调整。

### 方式三：叠加 Caddy 自动 HTTPS

```bash
cp Caddyfile.example Caddyfile
# 编辑 Caddyfile，把 cookbook.example.com 换成你的域名（或启用内网自签配置）
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

若用 Docker Hub 镜像，把第一个 `-f` 换成 `docker-compose.hub.yml` 即可：

```bash
docker compose -f docker-compose.hub.yml -f docker-compose.https.yml up -d
```

- **公网域名**：把域名的 A/AAAA 记录解析到服务器并放行 `80` 与 `443` 端口，Caddy 会自动申请并续期 Let's Encrypt 证书。
- **纯内网无域名**：改用 `Caddyfile.example` 中被注释的 `https://cookbook.local { tls internal ... }` 段，Caddy 会用自签内网 CA 签发证书，客户端需先信任该根证书（位于 `./caddy_data/caddy/pki/authorities/local/root.crt`）。
- Caddy 通过 `depends_on` 等待 `cookbook` 的健康检查通过后再启动；证书与 Caddy 运行状态分别持久化在 `./caddy_data` 与 `./caddy_config`。
- 叠加后基础文件里的 `8080:3000` 映射仍然生效；如果只希望经由 Caddy 访问，可在 `.env` 中设置 `COOKBOOK_PORT=127.0.0.1:8080` 让它仅监听本机，或直接删掉基础文件中的 `ports` 段（`docker-compose.https.yml` 已声明 `expose: "3000"` 供 Caddy 内部访问）。
- 已经自备 Nginx / Traefik / 群晖等反向代理时，无需使用该叠加文件，把反代指向 `http://<服务器IP>:8080` 即可。

### 配置项说明

| 配置项 | 位置 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `COOKBOOK_PORT` | `.env` / 环境变量 | `8080` | 宿主机发布端口，可写成 `127.0.0.1:8080` 限制监听地址 |
| `DOCKERHUB_USERNAME` | `.env` | 无（必填） | Docker Hub 命名空间，仅 `docker-compose.hub.yml` 使用 |
| `TZ` | compose `environment` | `Asia/Shanghai` | 容器时区，影响日志与倒计时显示 |
| `PORT` | compose `environment` | `3000` | 容器内服务监听端口，一般无需修改；若修改需同步调整端口映射与反向代理 |
| `DATA_DIR` | compose `environment` | `/app/data` | 容器内数据目录，对应卷挂载 |
| `./data:/app/data` | compose `volumes` | — | 持久化 `cookbook.db` 与 `uploads/` 上传图片 |
| `./Caddyfile:/etc/caddy/Caddyfile:ro` | https 叠加 `volumes` | — | Caddy 站点配置，只读挂载，改完执行 `docker compose ... restart caddy` 生效 |
| `./caddy_data`、`./caddy_config` | https 叠加 `volumes` | — | Caddy 证书与运行状态，勿随意删除（删了会重新申请证书） |

### 常用运维命令

以下以 `docker-compose.hub.yml` 为例；本地构建时把 `-f docker-compose.hub.yml` 换成 `-f docker-compose.yml`，叠加了 HTTPS 时再追加 `-f docker-compose.https.yml`。

```bash
docker compose -f docker-compose.hub.yml ps                       # 查看状态与健康检查
docker compose -f docker-compose.hub.yml logs -f --tail=100 cookbook  # 查看日志
docker compose -f docker-compose.hub.yml restart cookbook         # 重启服务
docker compose -f docker-compose.hub.yml pull                     # 拉取最新镜像
docker compose -f docker-compose.hub.yml up -d                    # 用新镜像重建容器（数据保留）
docker compose -f docker-compose.hub.yml down                     # 停止并删除容器，./data 保留
```

- **升级（Hub 镜像）**：`pull` 后 `up -d`。想固定版本，把镜像标签从 `:latest` 改为 `:2.0.0` 或 `:2.0`。
- **升级（本地构建）**：`git pull && docker compose up -d --build`。
- **备份**：先 `down` 停容器，再打包 `./data/` 目录；恢复时解压回 `./data` 再 `up -d`。
- **彻底重置**：`down` 后删除 `./data` 目录即可（会清空菜谱、菜单、勾选与上传图片，操作前请先备份）。

### 健康检查与故障排查

- 镜像内置 `HEALTHCHECK`，每 30 秒请求一次 `/api/health`；可用 `docker inspect --format '{{.State.Health.Status}}' family-cookbook` 查看，`healthy` 表示服务正常。
- **端口被占用**（`bind: address already in use`）：在 `.env` 中设置 `COOKBOOK_PORT=其他端口` 后重新 `up -d`。
- **启动报 `EACCES` / `SQLITE_CANTOPEN`**：容器内以 uid `1000` 的 `node` 用户写 `/app/data`，请确保宿主机 `./data` 对该用户可写，例如 `sudo chown -R 1000:1000 data`。
- **常亮或复制按钮不可用**：页面不是通过 HTTPS 或 `localhost` 打开的，请参考 [HTTPS 与访问建议](#https-与访问建议)。
- **ARM 设备（树莓派、ARM 云服务器）**：官方镜像同时提供 `linux/amd64` 与 `linux/arm64`，可直接拉取；本地构建在目标架构机器上执行即可。
- 首次启动会自动写入 12 道预置菜谱与配图，之后即使全部删除，重启也不会重新写入。

## 功能特点

- **点外卖式选菜**：左侧分类（荤菜、素菜、汤羹、主食、快手小菜）与口味（微辣、清淡、下饭、15 分快手）切换，右侧点 `+` 加入今日菜单。
- **全文搜索**：按菜名、食材、调料、标签或口味关键词查找，如搜“鸡蛋”。
- **今天吃什么**：按人数或按分类配额随机抽菜，支持单道“换一道”和一键加入今日菜单。
- **智能买菜清单**：按今日菜单自动合并同类食材与用量，逐项勾选、临时加买、复制文本，可选是否显示调料核对。
- **厨房看菜助手**：A+ 大字模式、屏幕常亮（Wake Lock）、内置快捷倒计时与响铃提醒，步骤可逐条勾选。
- **自定义菜谱**：新增/编辑/删除菜谱，支持本地上传图片（自动压缩）或粘贴图片链接。
- **服务端持久化与备份**：Node.js + Express + SQLite，数据落在 `./data/cookbook.db` 与 `./data/uploads/`；支持一键导出/导入 JSON 备份（图片内嵌，单文件可迁移），所有设备共享同一份数据。

## HTTPS 与访问建议

`navigator.wakeLock`（厨房常亮）和 `navigator.clipboard`（复制买菜清单）只在安全上下文（HTTPS 或 `localhost`）生效。若通过 `http://<局域网IP>:8080` 访问，常亮会提示不支持，复制会降级为兼容方式。

推荐放在已有反向代理之后，或使用项目自带的 Caddy 叠加配置（详细步骤与配置项见 [方式三：叠加 Caddy 自动 HTTPS](#方式三叠加-caddy-自动-https)）：

```bash
cp Caddyfile.example Caddyfile   # 修改域名
docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

当前版本不含用户登录，适合家庭内网或受控反代环境；若要直接暴露公网，请在反代层加 Basic Auth 或 SSO。

## 数据与备份

- **宿主机备份**：打包 `./data/` 目录即可（SQLite WAL 模式，建议停容器后打包）。
- **应用内备份**：右上角「备份」→「导出数据（JSON 备份）」，图片会内嵌为 data URL，单个文件即可迁移到另一台服务器；导入前会二次确认并整体事务覆盖。
- **恢复默认菜谱**：重置为初始 12 道预置菜谱与 3 道今日菜单，清空勾选与上传图片；调料开关和临时加买项保留。

## 构建与自动同步

源码仓库内置两个 GitHub Actions 工作流：

| 工作流 | 文件 | 说明 |
| --- | --- | --- |
| 构建并推送镜像 | [docker-push.yml](https://github.com/wouigw/family_cookbook/blob/main/.github/workflows/docker-push.yml) | 推送到 `main`/`master`、打 `v*.*.*` 标签或手动触发时，先跑 API 测试，再用 buildx 构建 `linux/amd64` + `linux/arm64` 双架构镜像并推送到 `islanddddddd/family-cookbook` |
| 同步 README 到 Overview | [dockerhub-description.yml](https://github.com/wouigw/family_cookbook/blob/main/.github/workflows/dockerhub-description.yml) | `README.md` 变更或手动触发时，通过 [peter-evans/dockerhub-description](https://github.com/peter-evans/dockerhub-description) 更新 Docker Hub 仓库的 Overview 与简介 |

两者复用 GitHub 仓库的两个 Secret：`DOCKERHUB_USERNAME`（`islanddddddd`）与 `DOCKERHUB_TOKEN`（Docker Hub 的 Read/Write/Delete Access Token）。因此后续只需维护 GitHub 上的 `README.md`，Docker Hub 的 Overview 会自动保持一致。

## 目录结构

```
├── Dockerfile                  # 生产镜像（node:24-slim，非 root 运行）
├── docker-compose.yml          # 本地构建并启动，data/ 作为持久化卷
├── docker-compose.hub.yml      # 直接拉取 Docker Hub 镜像部署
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

## 本地开发

需要 Node.js >= 22.5（使用内置 `node:sqlite`，无需原生编译）：

```bash
git clone https://github.com/wouigw/family_cookbook.git
cd family_cookbook/server
npm install
npm start              # http://localhost:3000，数据写入 ../data
npm run build:css      # 修改 public/index.html 中的类名后需重新编译样式
npm test               # 12 组 API 测试（使用临时数据库）
npm run test:e2e       # 可选：30 项浏览器端到端测试，需本机 Chrome
```

环境变量：`PORT`（默认 `3000`）、`DATA_DIR`（默认项目根目录下的 `data`）。

## API 概览

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/health` | 健康检查 |
| `GET /api/bootstrap` | 拉取菜谱、今日菜单、买菜勾选、临时加买与设置 |
| `POST /api/recipes` | 新建菜谱（接受 `data:image/...` 图片并落盘） |
| `PUT /api/recipes/:id` / `DELETE /api/recipes/:id` | 更新 / 删除菜谱（自动清理替换或孤立的上传图片） |
| `POST /api/recipes/restore-presets` | 恢复默认 12 道预置菜谱 |
| `POST /api/menu` / `DELETE /api/menu/:id` / `DELETE /api/menu` | 加入（支持批量）、移出、清空今日菜单 |
| `PUT /api/shopping/checks` / `DELETE /api/shopping/checks` | 勾选/取消食材、重置已买状态 |
| `POST` / `PATCH` / `DELETE /api/manual-items` | 临时加买项管理 |
| `PUT /api/settings` | 更新调料显示开关 |
| `GET /api/backup` / `POST /api/backup/restore` | 导出与恢复完整备份 |

所有写操作均做字段校验、长度限制与图片魔数校验（仅允许 JPG / PNG / WebP / GIF，拒绝 SVG 以防脚本注入），响应带 CSP 等安全头。
