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

或使用 Docker Compose（推荐）：

```bash
echo "DOCKERHUB_USERNAME=islanddddddd" > .env
curl -O https://raw.githubusercontent.com/wouigw/family_cookbook/main/docker-compose.hub.yml
docker compose -f docker-compose.hub.yml up -d
```

启动后访问 `http://<服务器IP>:8080` 即可使用（可通过 `COOKBOOK_PORT` 环境变量改端口）。首次启动会自动写入 12 道预置家常菜与配图；之后把菜谱全部删光，重启也不会再次“复活”预置菜谱。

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

推荐放在已有反向代理之后，或使用项目自带的 Caddy 叠加配置：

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
