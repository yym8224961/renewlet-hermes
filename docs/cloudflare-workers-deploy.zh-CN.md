# Cloudflare Workers 部署

Renewlet 在 Cloudflare 上使用 Workers Static Assets、D1、R2、每分钟一次的 Cron Trigger，以及用于内置图标索引刷新的两条 Queues。Worker 同时提供 API 和 React 应用。

## 选择部署路径

| 路径 | 使用的仓库 | 适合场景 |
| --- | --- | --- |
| Cloudflare Deploy Button | `zhiyingzzhou/renewlet` | 部署上游 Renewlet，并让 Cloudflare Builds 管理生成仓库。 |
| GitHub Actions | 你的 fork，包括 `yym8224961/renewlet-hermes` | 必须包含 fork 专属代码，并由自己管理 secrets。 |
| Wrangler CLI | 本地源码检出 | 希望在终端创建资源并部署。 |

Deploy Button 指向上游仓库，不会部署 Hermes fork。要部署本仓库代码，请使用 GitHub Actions 或 Wrangler。上游 `Release Publish` 的生产 Cloudflare job 也只接受 `zhiyingzzhou/renewlet` 的稳定 tag，并使用受保护的 `production-cloudflare` GitHub Environment 及其中的 secrets；fork 应使用下面的自管路径和 repository secrets。

## Deploy Button：上游安装

<a href="https://deploy.workers.cloudflare.com/?url=https://github.com/zhiyingzzhou/renewlet"><img src="https://deploy.workers.cloudflare.com/button" alt="Deploy to Cloudflare"></a>

1. 点击按钮，并授权 Cloudflare 创建 GitHub 生成仓库。
2. 按 Cloudflare 向导完成部署，保留向导生成的 `pnpm deploy` 命令。
3. 打开向导显示的地址：

```text
https://<worker-name>.<workers-dev-subdomain>.workers.dev/setup
```

生成仓库中的部署命令会读取它自己的 `wrangler.jsonc`，应用 D1 migrations，确保配置中的 Queues 存在，然后部署 Worker。它不包含 Hermes fork。

### 升级 Deploy Button 安装

Cloudflare Builds 会把 Worker 连接到一个生成的 GitHub 仓库。以后应更新这个仓库，不要再次点击 Deploy Button；再次点击可能新建另一套 Worker、D1 和 R2。

1. 在 Cloudflare 中打开 Worker，进入 **Settings → Builds**。
2. 打开 Cloudflare Builds 实际连接的生成仓库。
3. 在这个仓库实际连接的分支（通常是 `main`）运行 **Actions → Sync Renewlet Upstream → Run workflow**。
4. 等待 Cloudflare Builds 部署新提交。

这个同步 workflow 只在手动运行时执行，并且固定从 `zhiyingzzhou/renewlet` upstream 获取文件，不会把生成仓库变成 Hermes fork。它会恢复上游应用树，再保留生成仓库中的 Worker 名、D1/R2 标识、Queue 名和用户 vars，同时保留整个 `.github/workflows` 目录。因此：

- Wrangler 保留字段和 workflow 之外的业务代码、文档或配置改动可能被覆盖；
- 旧生成仓库里的 workflow 会被保留，上游后来新增或修改的 workflow 不会自动进入；
- 运行前先备份本地改动，不要把生成仓库当作长期维护 fork 专属代码的地方；
- 如果分支保护规则拒绝 bot 的普通 commit/push，同步会停止；先处理仓库策略再重试；
- 如果从错误的 ref/分支运行，可能只更新一个 Cloudflare Builds 没有监听的分支。

旧生成仓库可能没有这个 workflow。在原生成仓库中一次性添加 `.github/workflows/sync-renewlet-upstream.yml`，内容复制自当前 [workflow 文件](https://raw.githubusercontent.com/zhiyingzzhou/renewlet/main/.github/workflows/sync-renewlet-upstream.yml)，然后在仓库设置中启用 Actions，并允许 workflow 使用读写权限。

如果向导提示 `Failed to get repository contents`，不要连续重试。常见原因是 GitHub 或 Cloudflare 出口临时限流；稍后更换网络再试，或改用 GitHub Actions/Wrangler 路径。

## GitHub Actions：fork 或自管部署

仓库内的 workflow 是 `.github/workflows/cloudflare-worker.yml`。它在 `dev`/`main` push 和 `workflow_dispatch` 时运行 Cloudflare 检查与构建。fork 缺少 secrets 时会安全地只做构建；只有 5 个必需 secret 全部存在，才会应用远端 D1 migration、创建 Queues 和部署 Worker。上游仓库中该 job 会跳过 `main`，只保留 `dev` 测试；稳定生产由稳定 `v*` tag 触发的 `Release Publish` workflow 和 `production-cloudflare` 人工审批环境控制，RC 只检查/构建，不部署生产。

它的并发保护按 Git ref 分组，不按 Cloudflare Worker 或数据库分组。不要让两个活跃分支共用同一套生产 D1/R2/Queues，否则它们可能并发迁移并覆盖同一个 Worker。

### 1. 创建 Cloudflare 资源

在承载 Worker 的 Cloudflare 账号中创建：

- 名为 `renewlet` 的 D1 数据库。仓库模板和配置生成器会保留 `database_name`，只替换 database ID；
- 一个 R2 bucket，通常命名为 `renewlet-assets`（实际名称由 `R2_BUCKET_NAME` 提供）；
- 不要手工创建 Queues。workflow 从 `wrangler.jsonc` 读取名称，再用 `pnpm cloudflare:queues:ensure` 创建两条队列。

这些 binding 名称是应用契约的一部分：

| Binding | Cloudflare 产品 | 用途 |
| --- | --- | --- |
| `DB` | D1 | 用户、会话、订阅、流水、设置和通知任务 |
| `ASSETS` | Workers Static Assets | React 文件和内置图标 seed 索引 |
| `ASSETS_BUCKET` | R2 | 私有上传文件和生成的图标索引对象 |
| `MEDIA_ICON_INDEX_REFRESH_QUEUE` | Queue producer | 后台图标索引刷新任务 |

模板中的队列名称和 consumer 限制是默认的运行时资源身份：

| 资源 | 模板名称 | 行为 |
| --- | --- | --- |
| Producer/consumer 队列 | `renewlet-media-icon-index-refresh` | 每批 1 条消息、同时只处理 1 条、批次超时 5 秒，最多重试 5 次。 |
| Dead-letter queue | `renewlet-media-icon-index-refresh-dlq` | 临时网络、限流、provider 5xx、超时或平台写入失败在重试耗尽后进入；无效消息和永久 404/schema/无图标失败会记录 failed 后 ack，不会全部进入 DLQ。项目没有内置 replay 命令。 |

复制 D1 database ID、R2 bucket 名和 Cloudflare account ID。不要为了匹配个人资源而重命名 `DB`、`ASSETS`、`ASSETS_BUCKET` 或队列 binding。

已上线部署改队列名后，旧消息和 DLQ 消息仍会留在旧的 Cloudflare 资源中。队列改名必须有明确的排空/保留计划。

### 2. 创建 API Token

创建 account 范围的 Cloudflare API token，包含：

- `Edit Cloudflare Workers`；
- `Account → D1 → Edit`；
- `Account → Queues → Edit`。

尽量把账号和 zone 资源范围限制在本次部署。使用 CLI 创建 R2 bucket 还需要当前 Cloudflare 控制台显示的最小 R2 账号权限；如果部署报 R2 binding 权限错误，只补充缺少的那一项再重试。

创建后立刻把 token 保存为 `CLOUDFLARE_API_TOKEN`；Cloudflare 只在创建时显示完整 token。

### 3. 配置 GitHub Actions secrets

在仓库中打开 **Settings → Secrets and variables → Actions**，添加：

| Secret | 值 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | 上一步创建的 account API token。 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID。 |
| `WORKER_NAME` | Worker 名称，例如 `renewlet-hermes`。 |
| `D1_DATABASE_ID` | 目标 D1 database ID。 |
| `R2_BUCKET_NAME` | 目标 R2 bucket 名。 |

workflow 会根据这些值生成被 gitignore 的 `wrangler.generated.jsonc`。提交到仓库的 `wrangler.jsonc` 只保留占位 D1 ID，不会写入真实账号或数据库标识。

### 4. 运行 workflow

1. 打开 **Actions → Cloudflare Worker**。
2. 点击 **Run workflow**，选择要部署的分支。
3. 等待检查、构建、migration、Queue ensure 和 deploy 步骤完成。

5 个 secret 全部存在时，顺序是：

```text
check:cloudflare
build:cloudflare
generate wrangler.generated.jsonc
apply remote D1 migrations
ensure the producer and dead-letter Queues
wrangler deploy
```

这不是一个原子事务。D1 migration 可能已成功，但 Queue 创建或 Worker 部署失败。此时旧 Worker 可能继续服务，而新的 D1 schema 已经生效；上线前要检查 migration 兼容性，确保失败窗口中的旧代码仍能读取新 schema。修复权限/资源后，用同一提交重新运行；不要删除或重置 D1 migration history，重新运行也不会撤销已经成功的 migration。图标刷新会先写入新的 R2 对象，再切换 D1 active 指针；刷新失败时，旧的 active 索引仍可见。

部署成功后打开：

```text
https://<WORKER_NAME>.<workers-dev-subdomain>.workers.dev/setup
```

创建第一个管理员后，如果需要关闭初始化入口，把部署配置中的 `SETUP_ENABLED` 改为 `false` 再次部署。fork 的 Actions 路径：修改提交到仓库的 `wrangler.jsonc` 中 `vars`，提交后重新运行 workflow；Deploy Button 生成仓库：修改该仓库自己的 `wrangler.jsonc`，同步 workflow 会保留 vars；Wrangler：修改模板后先重新运行 `pnpm cloudflare:config:ci`，再按下面的显式 `--config` 命令部署生成配置。首次部署成功后，再在 Cloudflare 控制台绑定 custom domain 或 route。

分别检查两个公开探针：

```bash
curl -fsS https://<WORKER_NAME>.<workers-dev-subdomain>.workers.dev/api/app/health
curl -fsS https://<WORKER_NAME>.<workers-dev-subdomain>.workers.dev/api/app/ready
```

`health` 只返回存活信息，不读取 D1；`ready` 会通过 `DB` binding 执行 `SELECT 1`，适合先排查账号、database ID 或 D1 不可用问题。

## Wrangler CLI

需要在本地管理资源时使用 CLI。先安装依赖并登录：

```bash
pnpm install --frozen-lockfile
pnpm exec wrangler login
pnpm exec wrangler d1 create renewlet
pnpm exec wrangler r2 bucket create renewlet-assets
```

D1 必须按模板名称 `renewlet` 创建；如果要使用别的名称，需要同时修改模板和配置生成器再部署。CLI 创建 R2 bucket 可能需要 token 的 R2 账号权限。

在运行 Wrangler 的 shell 中导出真实值：

```bash
export CLOUDFLARE_API_TOKEN="..."
export CLOUDFLARE_ACCOUNT_ID="..."
export WORKER_NAME="renewlet-hermes"
export D1_DATABASE_ID="..."
export R2_BUCKET_NAME="renewlet-assets"
export CI_WRANGLER_CONFIG="wrangler.generated.jsonc"
```

生成租户配置、检查构建、应用 D1、确保 Queues，然后部署：

```bash
pnpm cloudflare:config:ci
pnpm check:cloudflare
pnpm build:cloudflare
pnpm exec wrangler d1 migrations apply DB --remote --config "$CI_WRANGLER_CONFIG"
pnpm cloudflare:queues:ensure
pnpm exec wrangler deploy --config "$CI_WRANGLER_CONFIG"
```

生成 `wrangler.generated.jsonc` 后，不要把这些显式命令改成 `pnpm deploy`。根目录 `pnpm deploy` 脚本故意使用默认 `wrangler.jsonc`，适用于 Deploy Button 生成仓库（向导已经把真实资源写进该文件）。部署脚本仍要求使用生成配置中的 `DB`、`ASSETS` 和 `ASSETS_BUCKET` binding 名称，不能替换成个人资源名。

## 配置与安全

| 名称 | 类型 | 默认值或要求 |
| --- | --- | --- |
| `SETUP_ENABLED` | Worker var | `true`；完成初始化后，如需关闭 setup 路由改为 `false`。 |
| `SESSION_TTL_DAYS` | 可选 Worker var | 正整数，默认 30 天；需要在自己的 `wrangler.jsonc`/生成仓库 vars 中显式加入，不是 5 个 required secret。 |
| `VITE_RENEWLET_RUNTIME` | 构建变量 | `cloudflare`；`build:cloudflare` 会为客户端构建设置。 |
| `RENEWLET_VERSION`、`RENEWLET_COMMIT`、`RENEWLET_BUILD_TIME` | 生成的 Worker vars | CI 注入 release 或 fork 构建元数据，不要把真实值提交到模板。 |
| `RENEWLET_CUSTOM_HEAD_SCRIPT` | Vite 构建时变量 | 可选可信外链 script。它不是 Worker runtime var；当前 workflow 不会自动注入，需在 Cloudflare Builds 的 build env 或自定义 workflow 中显式提供，然后重新构建。 |

`PB_ENCRYPTION_KEY`、`CRON_SECRET`、`APP_URL` 和 Docker 代理变量属于 Docker/PocketBase 运行时，不是 Cloudflare required secrets。Cloudflare 的 `* * * * *` Cron Trigger 只是平台 tick；用户本地时间窗口、重试和幂等由 D1 `notification_jobs` 控制。没有 Docker `/api/cron/notifications` 对应的 Cloudflare 部署变量。SMTP、AI 和通知 provider 设置在登录后的应用 Settings 中配置；通知 SMTP 使用当前账号在 Settings 中保存的配置，并使用 465、587、2525 等 submission 端口，不支持 25 端口。Docker 的 `SMTP_*` 不是 Cloudflare secret 路径，Cloudflare Worker 也不支持找回密码邮件。

Cloudflare API token、D1 ID 和 R2 名称应保存在 GitHub Secrets 或本地被忽略的环境文件中。仓库不会配置 provider 级 D1/R2 备份、版本控制或恢复；可用的导出/保留能力取决于 Cloudflare 账号和套餐。请使用自己能控制的账号级导出/备份流程，并在改 schema 前验证能恢复到另一组资源。普通 Worker 回滚不会撤销 D1 schema、R2 对象、Queue 消息或 DLQ；完整数据回滚还需要分别处理 D1/R2/Queue 数据面，并部署与恢复后状态兼容的代码。

Hermes 凭据在部署后的应用中创建。凭据以 `rlh_` 开头，固定包含 `transactions:read` 和 `transactions:write` 两个 scope；各路由按需校验 scope，凭据只能操作所属用户的流水。边界说明见 [Hermes 接入](hermes-integration.md)。

Renewlet Export v1 和 Cloudflare/Docker 应用备份只覆盖订阅、设置、自定义配置、汇率快照和选定的上传 assets；缺失或超出大小限制的 assets 会记录在导出 manifest 中。它们不包含 Hermes 实际流水、会话、MFA/通行密钥、访问 token、通知历史或 provider 凭据。迁移到另一实例/运行时或恢复到新资源时，需要另行保存实际流水并重新创建 `rlh_` 凭据；当前仓库没有交易导入 endpoint。Docker 的 `pb_data` 不能直接挂载到 D1/R2。

## 更新与回滚边界

把 fork 更新到目标提交后运行 **Cloudflare Worker**。workflow 会先应用所有待执行的前进式 migration，再让新 Worker 版本生效。没有 Cloudflare secrets 时，只检查和构建，不触碰远端资源。

测试请使用独立分支以及独立的 Worker、D1、R2 和（最好）Queue 名称；不要只换 `WORKER_NAME` 仍共用生产 D1/R2。若 migration 后部署失败，修复失败步骤后用同一提交重跑。代码回滚只会切换 Worker 版本；D1 migration 只有前进方向（部分 migration 会重建或替换表）且没有项目 rollback 脚本，R2/Queue 状态也不会回退。完整回滚需要单独验证过的 D1/R2/Queue 恢复方案和兼容代码。

Cloudflare 不支持 Docker 页面里的二进制原地更新/重启流程。Worker 升级应通过 Cloudflare Builds、GitHub Actions 或 Wrangler 完成；应用内的系统更新按钮不是 Cloudflare 的部署入口。

## 常见失败

### workflow 提示缺少 secret

按精确名称补齐 5 个 secret。缺任意一个时只构建是预期行为，不会生成远端配置、迁移 D1、创建 Queue 或部署 Worker。

### D1 名称或资源不匹配

生成器会替换 D1 ID 和 R2 bucket 名，但保留 D1 数据库名 `renewlet`。请按此名称创建 D1，或同时修改模板和生成器。确认 ID、bucket 与 token 属于同一个 Cloudflare 账号。

### 日历路由提示 `no such table: calendar_feeds`

说明 Worker 版本先更新而远端 migration 未完成。重新运行 workflow，或用 Wrangler 小节中针对同一 generated config 的命令应用 migration。不要手工编辑 migration history。

### Queue 创建失败

检查 token 是否包含 `Account → Queues → Edit`，且作用于承载 Worker 的账号。辅助脚本会先检查队列是否存在，修复权限后重新运行是安全的。只有临时失败重试 5 次仍失败时才会进入 `renewlet-media-icon-index-refresh-dlq`；项目没有 DLQ replay 命令，需要在 Cloudflare 控制台人工检查/处理。

### ServerChan 返回 HTTP 429

ServerChan 会限制到达其 API 的来源 IP。停止连续测试，等待限流窗口结束，或先切换 SMTP、Telegram、Bark、Webhook。Worker 出站 IP 不在你的本地网络中。

### Deploy Button 无法读取仓库

遇到 `Failed to get repository contents` 时停止连续重试。常见原因是 GitHub 或 Cloudflare 出口临时限流；稍后更换网络，或改走 fork/CLI 路径。

### Worker 名称已存在

修改 `WORKER_NAME` 会部署到新的 Worker 入口，不是原地重命名；已有 custom domain/route 和 Cloudflare Builds 连接不会自动迁移。先确认目标 Worker 是否就是要复用的那个，再决定是否改名。
