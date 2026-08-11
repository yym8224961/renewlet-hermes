# Docker 部署

本说明覆盖仓库里的两条 Docker 路径：

1. 使用 `deploy/docker-deploy.sh` 下载官方 release 镜像；
2. 从本地源码构建，这也是本仓库 Hermes 改动和其它 fork 应使用的路径。

两条路径都在一个容器里运行 Go/PocketBase 服务和 React 静态资源，应用数据位于容器内的 `/pb_data`。

引导路径需要 Docker Compose v2、`curl` 或 `wget`，以及可用的 `openssl`；没有可用的 `openssl` 时，需要可读的 `/dev/urandom` 和 `od` 来生成密钥。下面的版本化 ZIP 示例还需要 `unzip`。官方多架构 release 镜像面向 Linux `amd64` 和 `arm64`；fork 或其它平台请从源码构建，或发布自己的镜像。

## 先选镜像来源

| 镜像来源 | 适合场景 | Compose 入口 |
| --- | --- | --- |
| Docker Hub 或 GHCR release | 使用上游官方稳定版。 | 源模板是 `deploy/docker-compose.yml`；引导脚本安装为当前目录的 `./docker-compose.yml`。 |
| 当前源码检出 | 需要 Hermes 或其它 fork 专属改动。 | 根目录 `docker-compose.yml` 的 `build:` |

官方 release workflow 只从 `zhiyingzzhou/renewlet` 发布镜像。`renewlet-hermes` fork 不会通过这套 workflow 发布镜像。上游命名空间里的 release 镜像可能不包含 fork 专属代码。

根目录的 `docker-compose.ghcr.yml` 只是上游镜像备用入口，不是源码或 Hermes 构建入口。它把镜像写死为 `ghcr.io/zhiyingzzhou/renewlet:latest`，也不读取 `RENEWLET_IMAGE`；如果明确要用这个文件并固定版本，需要直接修改其中的 `image:`。

安装后的 release compose 使用当前目录的 `./data:/pb_data` 绑定挂载；根目录源码 compose（以及 GHCR 备用文件）使用 named volume。升级时不要直接切换 compose 文件并假设 Docker 会找到同一份数据；如果要更换布局，先备份，再按恢复流程明确迁移。

## 官方 release 镜像

### 1. 准备部署目录

引导脚本会下载 release compose 文件和环境模板，创建绑定挂载的 `data/` 目录，并生成缺失的密钥。`raw.githubusercontent.com/.../main` 适合快速启动；需要让引导脚本和 compose 模板也可复现时，应下载对应版本的 Release ZIP 或固定版本文件。

```bash
mkdir -p renewlet
cd renewlet
curl -fsSL https://raw.githubusercontent.com/zhiyingzzhou/renewlet/main/deploy/docker-deploy.sh -o docker-deploy.sh
bash docker-deploy.sh
```

脚本会保留已有的 `docker-compose.yml`、`.env` 和非空密钥。如果已有 `PB_ENCRYPTION_KEY` 的长度不是 32 个字符，脚本会报错并拒绝替换。

脚本只准备文件，不会启动容器。它支持受控自动化覆盖 `RENEWLET_RAW_BASE`、`RENEWLET_COMPOSE_FILE`、`RENEWLET_ENV_FILE` 和 `RENEWLET_DATA_DIR`。`RENEWLET_DATA_DIR` 只负责创建/调整目录权限；下载的 compose 仍固定挂载 `./data:/pb_data`，除非你同步编辑 compose。覆盖 compose 或 env 文件名后，后续命令也要显式带上相同文件，例如 `docker compose -f "$RENEWLET_COMPOSE_FILE" --env-file "$RENEWLET_ENV_FILE" up -d`。

### 2. 固定镜像版本

想固定镜像版本时，在第一次拉取前编辑 `.env`。当前仓库版本为 `0.2.96`，后续 release 应替换为对应版本号。

```env
RENEWLET_IMAGE="zhiyingzzhou/renewlet:0.2.96"
```

Docker Hub 不可用时使用 GHCR：

```env
RENEWLET_IMAGE="ghcr.io/zhiyingzzhou/renewlet:0.2.96"
```

这个 `.env` 值只对引导脚本安装的 release compose 生效；根目录 `docker-compose.ghcr.yml` 不读取它。

需要完整可复现的上游安装时，下载对应版本的 Release ZIP；其中的 compose、环境模板和部署脚本属于同一版本。单独从 `main` 下载脚本时，脚本可能会在镜像 tag 固定后继续变化。

当前 `0.2.96` 的包是 [`renewlet-docker-v0.2.96.zip`](https://github.com/zhiyingzzhou/renewlet/releases/download/v0.2.96/renewlet-docker-v0.2.96.zip)。如果分别下载版本化文件，运行脚本前设置 `RENEWLET_RAW_BASE=https://raw.githubusercontent.com/zhiyingzzhou/renewlet/v0.2.96/deploy`；否则缺文件时脚本仍可能回退到默认的 `main` 源。

使用这个版本化压缩包时，请在解压后的目录中运行脚本。先复制 `env.example`，脚本就会保留压缩包里的版本化模板，不会因缺少文件而回退到 `main`：

```bash
curl -fLO https://github.com/zhiyingzzhou/renewlet/releases/download/v0.2.96/renewlet-docker-v0.2.96.zip
unzip renewlet-docker-v0.2.96.zip
cd renewlet-docker-v0.2.96
cp env.example .env
RENEWLET_RAW_BASE=https://raw.githubusercontent.com/zhiyingzzhou/renewlet/v0.2.96/deploy bash docker-deploy.sh
```

### 3. 启动并初始化

```bash
docker compose pull
docker compose up -d
docker compose ps
```

首次启动有 healthcheck 的等待窗口。先等 `docker compose ps` 显示容器为 healthy，再判断短暂的 `curl` 失败是否真的是部署错误。

打开 `http://localhost:3000/setup`，或替换为反向代理对外暴露的地址。先创建第一个管理员，再配置通知和 Hermes。

不打开页面也可以检查服务：

```bash
curl -fsS http://127.0.0.1:3000/api/app/health
curl -fsS http://127.0.0.1:3000/api/app/ready
```

`health` 只检查存活，`ready` 才会检查 PocketBase 数据面。首次启动时两个探针都可能短暂失败。

### 4. 升级镜像部署

先停止服务再复制 SQLite 数据。备份实际使用的 compose 文件、`.env` 和数据；这些文件含有密钥，应限制访问并加密或私下保存。保留原来的 `PB_ENCRYPTION_KEY`。

```bash
set -euo pipefail
backup_date="$(date +%F)"
data_backup="renewlet-data-${backup_date}.tgz"
config_backup="renewlet-config-${backup_date}.tgz"
docker compose stop
docker compose run --rm --entrypoint tar web -C /pb_data -czf - . > "$data_backup"
tar -czf "$config_backup" .env docker-compose.yml
chmod 600 "$data_backup" "$config_backup"
tar -tzf "$data_backup" >/dev/null
tar -tzf "$config_backup" >/dev/null
docker compose pull
docker compose up -d
curl -fsS http://127.0.0.1:3000/api/app/health
curl -fsS http://127.0.0.1:3000/api/app/ready
docker compose logs --tail=100 web
```

如果使用 `docker-compose.ghcr.yml` 或自定义 `-f` 文件，归档实际使用的文件，并在备份和升级命令中继续传入相同的 `-f`/`--env-file` 参数。

当前官方 Linux release 布局支持页面内系统更新。旧布局镜像先执行一次普通的 `docker compose pull && docker compose up -d`，页面才会出现可替换二进制的入口。fork 镜像或源码构建不要使用这个页面更新入口：它读取的是上游 `zhiyingzzhou/renewlet` release feed，可能把 fork 二进制替换成上游代码。fork/源码部署应使用下面的源码检出流程升级。

页面更新器的二进制和回滚文件位于容器可写层，不在 `/pb_data`；它不能替代 `.env`、compose 文件和应用数据备份，重建容器时也可能丢失。默认 `restart: unless-stopped` 会在原地替换二进制、进程退出后重新拉起服务；自定义 compose 删除该策略时，需要手动启动。

恢复官方 release 备份时，不要动原来的 `data/` 目录。把归档解压到独立部署目录，复制受保护的配置，再用关闭通知的临时 compose 项目绑定回环端口验证：

```bash
set -euo pipefail
recovery_archive="renewlet-data-YYYY-MM-DD.tgz"
recovery_dir="renewlet-release-recovery-$(date +%Y%m%d%H%M%S)"
mkdir -p "$recovery_dir/data"
tar -xzf "$recovery_archive" -C "$recovery_dir/data"
cp .env docker-compose.yml "$recovery_dir/"
(
  cd "$recovery_dir"
  PORT=127.0.0.1:3001 NOTIFICATION_SCHEDULER_ENABLED=false \
    docker compose -p renewlet-release-recovery up -d
  PORT=127.0.0.1:3001 docker compose -p renewlet-release-recovery ps
)
curl -fsS http://127.0.0.1:3001/api/app/ready
(
  cd "$recovery_dir"
  PORT=127.0.0.1:3001 docker compose -p renewlet-release-recovery down
)
```

如果部署使用 `docker-compose.ghcr.yml` 或自定义 `-f` 文件，请从受保护配置中复制实际使用的 compose 文件和对应的 release 镜像。独立实例验证完成后先停掉它，再决定是否替换原部署目录。

## 从本仓库构建

`yym8224961/renewlet-hermes`、私有 fork 或任何未进入官方镜像的改动都应使用这条路径。

### 1. 获取源码

```bash
git clone https://github.com/yym8224961/renewlet-hermes.git
cd renewlet-hermes
cp .env.example .env
```

### 2. 设置运行参数

编辑 `.env`，填写对外地址和需要长期保留的加密密钥。只有外部调度器要调用通知 endpoint 时，才添加 cron Bearer 密钥：

```env
APP_URL="https://renewlet.example.com"
PB_ENCRYPTION_KEY="<32 个 ASCII 字符>"
# 只有外部调度器接管通知派发时才设置。
CRON_SECRET="<外部 cron 使用的 Bearer 密钥>"
```

可以单独生成值，再复制到 `.env`，避免把密钥放进命令参数：

```bash
openssl rand -hex 16
openssl rand -base64 32
```

已有数据时，整个部署生命周期都要保留原来的 `PB_ENCRYPTION_KEY`。只有外部调度器调用 `/api/cron/notifications` 时才需要 `CRON_SECRET`；内置调度器默认开启。

### 3. 构建并启动

根目录 compose 会构建 `Dockerfile`，并把数据库放入名为 `renewlet-pb-data` 的 volume（实际名称会带 Compose project 前缀）。

```bash
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:3000/api/app/health
curl -fsS http://127.0.0.1:3000/api/app/ready
```

第一次构建会安装 pnpm workspace 和 Go 依赖，可能需要几分钟。先等 `docker compose ps` 显示容器为 healthy，再判断短暂的探针失败是否真的是部署错误。后续构建会复用 Docker layer。

### 4. 升级源码部署

先备份 volume、`.env` 和实际使用的 compose 文件，再更新检出并重建：

```bash
set -euo pipefail
backup_date="$(date +%F)"
data_backup="renewlet-pb-data-${backup_date}.tgz"
config_backup="renewlet-source-config-${backup_date}.tgz"
docker compose stop
docker compose run --rm --entrypoint tar web -C /pb_data -czf - . > "$data_backup"
tar -czf "$config_backup" .env docker-compose.yml
chmod 600 "$data_backup" "$config_backup"
tar -tzf "$data_backup" >/dev/null
tar -tzf "$config_backup" >/dev/null
git pull --ff-only
docker compose up -d --build
curl -fsS http://127.0.0.1:3000/api/app/health
curl -fsS http://127.0.0.1:3000/api/app/ready
docker compose logs --tail=100 web
```

备份命令读取的就是服务挂载的 `/pb_data` volume。不要把备份直接解压到当前非空 volume。恢复时使用一个带时间戳的新 volume，先用临时容器验证，再让正常 compose 项目指向它；同时恢复受保护的 `.env` 和兼容的源码/compose 版本：

```bash
set -euo pipefail
recovery_archive="renewlet-pb-data-YYYY-MM-DD.tgz"
recovery_volume="renewlet-pb-data-recovery-$(date +%Y%m%d%H%M%S)"
docker volume create "$recovery_volume"
docker run --rm \
  -v "$recovery_volume:/pb_data" \
  -v "$PWD/$recovery_archive:/backup.tgz:ro" \
  alpine:3.24 sh -c 'tar -C /pb_data -xzf /backup.tgz'

docker compose build web
recovery_image="$(docker compose images -q web)"
docker run --rm -d --name renewlet-recovery \
  --env-file .env \
  -e NOTIFICATION_SCHEDULER_ENABLED=false \
  -p 127.0.0.1:3001:3000 \
  -v "$recovery_volume:/pb_data" \
  "$recovery_image"
docker logs --tail=100 renewlet-recovery
curl -fsS http://127.0.0.1:3001/api/app/ready
docker stop renewlet-recovery
```

把验证通过的 volume 切换为正式数据面时，先停掉正常服务，再创建一份由运维方保管的 `recovery-volume.compose.yml`，并把下面的名称替换成上一步生成的实际 volume 名：

```yaml
volumes:
  renewlet-pb-data:
    external: true
    name: renewlet-pb-data-recovery-YYYYMMDDHHMMSS
```

同时加载两个 compose 文件启动，重新检查 `ready`，再切换反向代理：

```bash
docker compose stop
docker compose -f docker-compose.yml -f recovery-volume.compose.yml up -d --force-recreate
curl -fsS http://127.0.0.1:3000/api/app/ready
```

原 named volume 不会被覆盖。恢复部署验证并再次备份前，继续保留它。

日常升级不要执行 `docker compose down -v`。`-v` 会删除 named volume 里的数据。

## 环境变量

模板是事实来源：源码构建使用 [.env.example](../.env.example)，release 包使用 [deploy/env.example](../deploy/env.example)。

| 变量 | 行为 |
| --- | --- |
| `PORT` | 映射到容器固定端口 `3000` 的 Compose 宿主机发布表达式，例如 `3000` 或 `127.0.0.1:3000`。 |
| `APP_URL` | 服务生成链接时使用的对外地址。反代部署填写 HTTPS 地址。 |
| `PB_ENCRYPTION_KEY` | 加密 PocketBase 设置，必须正好 32 个 ASCII 字符；不要随意轮换。 |
| `CRON_SECRET` | 外部通知 cron 请求使用的 Bearer 密钥。 |
| `RENEWLET_IMAGE` | release compose 使用的镜像；源码 compose 不读取它。 |
| `TZ` | 容器日志和运行时的时区；用户提醒仍按各自时区计算。 |
| `GOMEMLIMIT` / `MEM_LIMIT` | Go 软内存上限和 Docker 容器上限，模板默认 `128MiB` 和 `256m`。 |
| `RENEWLET_DEMO_MODE` | 固定 demo 账号模式，真实部署保持 `false`。 |
| `NOTIFICATION_SCHEDULER_ENABLED` | 每分钟运行的内置通知调度器；除非由外部调度器接管，否则保持 `true`。 |
| `BACKUPS_CRON` / `BACKUPS_CRON_MAX_KEEP` | 可选 PocketBase 自动备份计划和保留数量，需单独测试恢复。 |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASSWORD`、`SMTP_FROM`、`SMTP_TLS` | 可选 SMTP 配置，用于 PocketBase 找回密码邮件和服务端 SMTP 通知 fallback。 |

把变量从非空改为空，不一定会清除已有的 PocketBase 设置。停用 SMTP 或自动备份时，要在 PocketBase 管理/配置流程中明确删除或替换旧设置。内置通知调度器和外部 cron 二选一，避免重复执行。

仓库提供的 compose 文件只传递上表中的 SMTP 变量。`SMTP_REPLY_TO`、`SMTP_SECURE`、`SMTP_AUTH_METHOD` 等变量需要有意修改 compose 的 `environment`，只写入 `.env` 不会自动生效。

### 上游代理

Docker/Go 服务端访问通知提供商、AI provider、GitHub release、图标索引、WebDAV 和 S3 兼容存储时使用标准代理变量：

```env
HTTP_PROXY="http://host.docker.internal:7890"
HTTPS_PROXY="http://host.docker.internal:7890"
NO_PROXY="localhost,127.0.0.1,.local"
```

也支持小写 `http_proxy`、`https_proxy` 和 `no_proxy`。容器内的 `localhost` 指向容器自身。`host.docker.internal` 由 Docker Desktop 和部分兼容运行时提供；Linux Docker Engine 上请改用宿主机网关地址，或显式添加 `host-gateway` 映射。这些变量只影响运行中的 Go 容器请求，不会配置 Docker daemon 或 BuildKit；镜像拉取和源码构建依赖下载要单独配置宿主机 Docker 代理。修改代理后重建容器：

```bash
docker compose up -d --force-recreate
```

这些变量只影响服务端主动发出的请求，不代理浏览器加载的图片、SMTP 传输或 Cloudflare Worker 请求。

### 自定义 Head 脚本

没有配置 `RENEWLET_CUSTOM_HEAD_SCRIPT` 时，Renewlet 不会改动 SPA 的 `<head>`。配置值必须是单个带 `src`、没有内联内容的外链脚本：

```env
RENEWLET_CUSTOM_HEAD_SCRIPT='<script defer src="https://cdn.example.com/widget.js" data-host-url="https://api.example.com/widget"></script>'
```

脚本和 Renewlet 运行在同一个页面中。它读不到 HttpOnly session cookie，但同源脚本可以读取 CSRF cookie 并发起带凭据请求。解析器只接受一个绝对 `http`/`https` `src` 且不允许内联内容；生产环境使用 HTTPS。`data-host-url` 的 origin 可能扩大页面 CSP 的 `connect-src`，所以这是高信任边界，只使用自己托管和控制的脚本。Docker 在运行时读取配置，修改后执行 `docker compose up -d --force-recreate`，确保新环境变量进入容器。

## 反向代理

让容器只监听内网端口，在 Caddy、Nginx、Traefik 或平台代理处终止 TLS。`APP_URL` 填对外 HTTPS origin，保留或覆盖 `Host`、`X-Forwarded-Host` 和 `X-Forwarded-Proto: https`，并在写入可信值前清理客户端自行提交的转发头。应用根路径是 `/`；放到子路径前先做完整链路验证，或使用独立域名。可以把宿主机端口绑定到回环地址：`PORT="127.0.0.1:3000"`；引导脚本打印的 URL 不理解这种 host-IP 写法，请以实际反代 URL 验证。只把反代暴露到互联网，容器内应用仍监听 `3000`。

对 Nginx 等反代，AI 订阅识别上传至少允许 32 MB 请求体；对 `/api/app/ai/subscriptions/recognize/stream` 关闭响应缓冲，并把读取超时设为至少 120 秒。provider 请求超时约 90 秒；默认 1 MB body limit 或缓冲 SSE 会被误认为应用故障。

## 部署后启用 Hermes

1. 打开 **设置 → Hermes 接入**。
2. 创建凭据；当前 Hermes 凭据固定包含两个 transaction scope，各路由按需校验其中一个。
3. 把一次性明文凭据保存为本地 Hermes 环境里的 `RENEWLET_HERMES_TOKEN`。
4. 按 [Hermes 接入说明](hermes-integration.md) 先测试读取，再记录用户明确报告的实际流水。

服务端会把 `source` 固定为 `hermes`，写入要求幂等键，也不会把未来续费当成已经发生的流水。

## 排障

```bash
docker compose ps
docker compose logs --tail=200 web
curl -i http://127.0.0.1:3000/api/app/health
curl -i http://127.0.0.1:3000/api/app/ready
```

- 端口错误表示 `PORT` 已被其它进程占用，修改 `.env` 后重建服务。
- `health` 可以返回 200 而 `ready` 失败；后者通常指向 PocketBase volume、权限或数据库启动问题。
- 加密错误表示容器收到的 `PB_ENCRYPTION_KEY` 不同或长度错误，恢复原来的 32 字符值。
- 通知或 AI 请求超时通常来自上游网络或代理配置，先从宿主机测试目标地址，再检查容器能访问的代理地址。
- 找不到 Hermes 路由时，容器多半运行了上游镜像而不是包含本仓库改动的源码构建。
- `PORT` 改过或前面有反向代理时，排障命令中的 `127.0.0.1:3000` 要替换成实际宿主机端口或公开 `APP_URL`。
