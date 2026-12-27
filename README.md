# 暖心家厨 · 家庭菜谱

[![Docker Hub](https://img.shields.io/docker/v/islanddddddd/family-cookbook?label=Docker%20Hub&sort=semver)](https://hub.docker.com/r/islanddddddd/family-cookbook)
[![GitHub](https://img.shields.io/badge/GitHub-wouigw%2Ffamily__cookbook-181717?logo=github)](https://github.com/wouigw/family_cookbook)

## 项目简介

一个面向家庭的点外卖式菜谱应用：左侧按分类与口味选菜，右侧查看配料、用量与详细步骤；支持“今天吃什么”随机抽菜、今日菜单、自动合并食材生成买菜清单，以及厨房大字模式、屏幕常亮与倒计时器。

菜谱、菜单、买菜勾选与设置全部保存在服务端 SQLite 数据库中，家里所有设备共享同一份数据；样式与图标完全本地化，容器断网也能正常使用。

## 项目地址

- **GitHub 源码仓库**：https://github.com/wouigw/family_cookbook
- **Docker Hub 镜像**：https://hub.docker.com/r/islanddddddd/family-cookbook
- **可用标签**：`latest`（main 分支）、`2.0.0` / `2.0`（版本标签）、`sha-xxx`（提交），同时支持 `linux/amd64` 与 `linux/arm64`

## Docker 部署

### 最简运行

```bash
docker run -d --name family-cookbook \
  -p 8080:3000 \
  -v "$(pwd)/data:/app/data" \
  --restart unless-stopped \
  islanddddddd/family-cookbook:latest
```

启动后访问 `http://<服务器IP>:8080`。首次启动会自动写入 12 道预置家常菜与配图；之后把菜谱全部删光，重启也不会再次“复活”预置菜谱。

### 使用 Docker Compose（推荐）

仓库提供三份 Compose 文件，可单独或叠加使用：

| 文件 | 作用 | 适用场景 |
| --- | --- | --- |
| `docker-compose.hub.yml` | 直接拉取公共镜像 `islanddddddd/family-cookbook`，不在本地构建 | 服务器部署（推荐） |
| `docker-compose.yml` | 用 `Dockerfile` 在本地构建镜像 `family-cookbook:2.0` | 改了源码想立即生效，或无法访问 Docker Hub |
| `docker-compose.https.yml` | 叠加 Caddy 反向代理并自动启用 HTTPS | 有公网域名，或内网需要 HTTPS（厨房常亮、剪贴板） |

前置条件：Docker Engine 24+ 与 Docker Compose v2（`docker compose version`）。

**方式一：使用 Docker Hub 镜像**

```bash
mkdir -p family-cookbook && cd family-cookbook
curl -O https://raw.githubusercontent.com/wouigw/family_cookbook/main/docker-compose.hub.yml
docker compose -f docker-compose.hub.yml up -d
docker compose -f docker-compose.hub.yml logs -f cookbook   # 看到监听 3000 即启动成功
```

**方式二：本地构建**

```bash
git clone https://github.com/wouigw/family_cookbook.git
cd family_cookbook
docker compose up -d --build
```

**方式三：叠加 Caddy 自动 HTTPS**

```bash
cp Caddyfile.example Caddyfile    # 把 cookbook.example.com 换成你的域名
docker compose -f docker-compose.hub.yml -f docker-compose.https.yml up -d
```

- 公网域名：将域名解析到服务器并放行 `80`/`443`，Caddy 自动申请并续期 Let's Encrypt 证书。
- 纯内网：改用 `Caddyfile.example` 中注释的 `tls internal` 段（自签内网 CA），客户端需信任 `./caddy_data/caddy/pki/authorities/local/root.crt`。
- Caddy 等待 `cookbook` 健康检查通过后启动，证书保存在 `./caddy_data` 与 `./caddy_config`。
- 叠加后基础文件的 `8080:3000` 仍生效；如只走 Caddy，可设 `COOKBOOK_PORT=127.0.0.1:8080` 或删掉基础文件的 `ports` 段。
- 已自备 Nginx / Traefik / 群晖反代时无需该文件，直接指向 `http://<服务器IP>:8080` 即可。

### 配置说明

| 配置项 | 位置 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `COOKBOOK_PORT` | 环境变量 / 同目录 `.env` | `8080` | 宿主机发布端口，可写成 `127.0.0.1:8080` 限制监听地址 |
| `TZ` | compose `environment` | `Asia/Shanghai` | 容器时区 |
| `PORT` | compose `environment` | `3000` | 容器内监听端口，一般无需修改；修改后需同步调整端口映射与反代 |
| `DATA_DIR` | compose `environment` | `/app/data` | 容器内数据目录 |
| `./data:/app/data` | compose `volumes` | — | 持久化 `cookbook.db` 与 `uploads/` 上传图片，重建容器不丢数据 |
| `./Caddyfile` | https 叠加 `volumes` | — | Caddy 站点配置，只读挂载 |
| `./caddy_data`、`./caddy_config` | https 叠加 `volumes` | — | Caddy 证书与运行状态，勿随意删除 |

### 常用命令与备份

以下以 `docker-compose.hub.yml` 为例（本地构建换成 `-f docker-compose.yml`）：

```bash
docker compose -f docker-compose.hub.yml ps                       # 状态与健康检查
docker compose -f docker-compose.hub.yml logs -f --tail=100 cookbook
docker compose -f docker-compose.hub.yml pull && docker compose -f docker-compose.hub.yml up -d   # 升级镜像
docker compose -f docker-compose.hub.yml down                     # 停止并删除容器，./data 保留
```

- **升级**：Hub 镜像 `pull` 后 `up -d`（可把 `:latest` 改成 `:2.0.0` 固定版本）；本地构建 `git pull && docker compose up -d --build`。
- **备份**：`down` 停容器后打包 `./data/`（SQLite WAL 模式，建议停容器再打包）；也可在应用右上角「备份」导出单文件 JSON（图片内嵌）。
- **彻底重置**：`down` 后删除 `./data` 目录（会清空全部数据，操作前请备份）。
- **排障**：端口冲突改 `COOKBOOK_PORT`；报 `EACCES`/`SQLITE_CANTOPEN` 时执行 `sudo chown -R 1000:1000 data`（容器内以 uid 1000 的 `node` 用户运行）。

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

## 项目结构

```
├── Dockerfile                  # 生产镜像（node:24-slim，非 root 运行，内置健康检查）
├── docker-compose.yml          # 本地构建并启动，./data 作为持久化卷
├── docker-compose.hub.yml      # 直接拉取 Docker Hub 公共镜像部署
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
