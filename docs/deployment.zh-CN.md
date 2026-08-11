# 部署总览

Renewlet 有两类运行时、三种部署变体。创建资源或复制密钥前，先选定其中一种。

## 选择运行时

| 运行时 | 适合场景 | 持久化数据 | 发布方式 |
| --- | --- | --- | --- |
| Docker release 镜像 | VPS、NAS 或家庭服务器上的稳定单机部署。 | PocketBase SQLite、上传文件和迁移状态都在 `/pb_data`。 | 官方 `v*` tag 发布到 Docker Hub 和 GHCR。 |
| 从源码构建 Docker | 需要本仓库 Hermes、fork 或本地改动。 | PocketBase SQLite 和上传文件放在 Docker volume。 | 使用当前检出的 Dockerfile 构建。 |
| Cloudflare Workers | 交给 Cloudflare 托管边缘运行时。 | D1 保存记录，R2 保存私有上传文件，Queues 处理图标索引刷新。 | Deploy Button 指向上游；fork 使用自管 GitHub Actions 或 Wrangler。 |

## 部署前准备

### 所有运行时

1. 先确定并保持稳定的对外地址。Docker 用它生成找回密码邮件和通知链接；Cloudflare 从 Worker/custom-domain 请求推导运行地址，不提供 Docker 的找回密码邮件路径。
2. 在创建第一个账号前确定数据面备份方式。
3. 首次成功部署后打开 `/setup`，创建第一个管理员。
4. 确认对外地址和登录流程正常后，再创建 Hermes 凭据。`RENEWLET_HERMES_TOKEN` 只放在本地 Hermes 环境。

### 仅 Docker

把 `APP_URL` 设置为对外 HTTPS 地址。生成并保留正好 32 个 ASCII 字符的 `PB_ENCRYPTION_KEY`；更换它可能导致已有 PocketBase 加密设置无法读取。只有外部调度器要调用 `/api/cron/notifications` 时才设置 `CRON_SECRET`；内置的每分钟调度器默认开启。

Docker 的数据库和上传文件都在 `/pb_data`。每次升级前备份 `.env`、compose 文件以及该目录或 named volume。

### 仅 Cloudflare

按 [Cloudflare Workers 部署说明](cloudflare-workers-deploy.zh-CN.md) 选择上游 Deploy Button、自管 GitHub Actions 或 Wrangler。Actions 路径要求你先创建 D1 数据库、R2 bucket 和 5 个 repository secret；Wrangler 在本地 shell 提供相同资源标识，Deploy Button 则由向导管理生成仓库。模板要求 D1 数据库名为 `renewlet`；CI 配置生成器只替换 database ID，不替换这个名称。Cloudflare 不使用 `PB_ENCRYPTION_KEY` 或 `CRON_SECRET`，通知任务由每分钟一次的 Worker Cron Trigger 驱动，也没有需要配置的外部 `/api/cron/notifications` 变量。

项目没有自动完成 D1/R2 基础设施备份或恢复的命令。请使用自己能控制的 Cloudflare 账号级导出/备份流程，并在改 schema 前验证导出确实能恢复到另一组资源。

## 详细说明

- [Docker 部署](docker-deploy.zh-CN.md)：官方镜像、源码构建、数据卷、升级、备份、反向代理、上游代理和可信 Head 脚本边界。
- [Cloudflare Workers 部署](cloudflare-workers-deploy.zh-CN.md)：上游 Deploy Button、fork/自管 GitHub Actions、Wrangler、D1 migration、R2、Queues 和回滚边界。
- [Hermes 接入](hermes-integration.md)：凭据 scope 和实际流水边界。

## 数据可携带范围

Renewlet Export v1 和应用内备份只覆盖订阅、设置、自定义配置、汇率快照和选定的上传 assets；缺失或超出大小限制的 assets 会记录在导出 manifest 中。它们不包含 Hermes 实际流水、会话、MFA/通行密钥、访问 token、通知历史或 provider 凭据。迁移到另一实例/运行时或恢复到新资源时，请单独保存实际流水并重新创建 `rlh_` 凭据；当前没有交易导入 endpoint。

`pb_data` 是 PocketBase/SQLite 数据面，不能直接挂载到 Cloudflare D1/R2。Docker → Cloudflare 必须按支持的导入导出范围迁移，并另行处理实际流水和凭据；在目标验证完成前不要删除源数据。

## Fork 与 release 镜像

仓库里的 `Release Publish` workflow 只允许 `zhiyingzzhou/renewlet` 发布 Docker 镜像和 GitHub Release。`yym8224961/renewlet-hermes` 或其它 fork 的 tag 不会通过这套 workflow 自动产生官方镜像。

需要 fork 专属改动时，请走源码构建 Docker。需要可拉取镜像时，单独配置自己的 registry workflow，并在部署 `.env` 里把 `RENEWLET_IMAGE` 改成自己的镜像地址。

Cloudflare workflow 是独立的自管路径。fork 没有 secrets 时只跑检查和构建；配齐 5 个 Cloudflare secret 后，才会应用远端 D1 migration、确保 Queues 存在并部署 Worker。

## 升级与回滚规则

Docker 每次升级前都要备份数据、`.env` 和实际使用的 compose 文件。保留 `PB_ENCRYPTION_KEY`、`APP_URL` 和通知凭据，除非已经准备好迁移方案。日常更新不要删除 Docker data volume。

Cloudflare 升级前先验证 provider 级 D1/R2 恢复方案。部署顺序是“检查/构建 → 应用前进式 D1 migration → 确保 Queues → 部署 Worker”。这些步骤不是一个事务：migration 可能已经成功，但 Queue 创建或 Worker 部署失败。修复失败步骤后，用同一提交重新运行。回滚 Worker 版本不会撤销已经应用的 D1 schema、R2 对象或队列/DLQ 消息；项目也没有自动 schema rollback 脚本，只能回到与当前 schema 兼容的代码。

## 部署后验证

- `GET /api/app/health` 返回 HTTP 200；它只证明进程存活，不会读取 D1 或 PocketBase 数据。
- `GET /api/app/ready` 返回 HTTP 200，才表示运行时能访问数据库（Cloudflare 的 `DB` 或 Docker 的 PocketBase）。失败时先排查数据面和配置，不要把它解释成代码完全不可用。
- 新实例能打开 `/setup`。Cloudflare 创建第一个管理员后，如需关闭初始化入口，在 Wrangler vars 中设置 `SETUP_ENABLED=false` 并重新部署。Docker compose 模板默认不会传入这个变量；除非你明确把它接入 compose，否则不要认为只在 `.env` 添加它就会改变已有容器。
- 测试通知使用预期渠道，并按用户配置的时区计算。
- Hermes 凭据能读取最小订阅候选字段，并能用幂等键记录一笔用户明确报告的实际流水。
- 使用同一个幂等键重试该写入时，返回已有流水，不产生重复记录。
