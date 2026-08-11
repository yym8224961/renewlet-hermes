# Renewlet

<p align="center">
  <img src="./apps/web/public/logo.svg" alt="Renewlet" width="320">
</p>

<p align="center">
  <a href="README.zh-CN.md">简体中文</a> · <a href="README.md">English</a>
</p>

<p align="center">
  <img alt="Self-hosted" src="https://img.shields.io/badge/self--hosted-0f172a?style=flat-square">
  <img alt="React" src="https://img.shields.io/badge/React-19-149eca?style=flat-square">
  <img alt="Go and PocketBase" src="https://img.shields.io/badge/Go%20%2B%20PocketBase-00a884?style=flat-square">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-ready-2496ed?style=flat-square">
  <img alt="Cloudflare Workers" src="https://img.shields.io/badge/Cloudflare%20Workers-ready-f38020?style=flat-square">
  <img alt="H5 mobile" src="https://img.shields.io/badge/H5-mobile--ready-2563eb?style=flat-square">
  <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-111827?style=flat-square">
</p>

Renewlet 是一个自托管订阅账本。它记录周期性承诺、发送续费提醒，也把已经发生的实际流水放在同一账户里对照查看。

本仓库同时包含 Hermes 流水接入。赫妹通过专用、分 scope 的凭据读取和写入实际流水。订阅到期或预计扣费不会自动生成流水。

## 选择部署方式

| 方式 | 适合场景 | 数据面 | 说明 |
| --- | --- | --- | --- |
| Docker release 镜像 | 想使用官方稳定版，尽量少维护组件。 | PocketBase + SQLite，数据在 `/pb_data` | [Docker 部署](docs/docker-deploy.zh-CN.md) |
| 从源码构建 Docker | 需要本仓库的 Hermes、fork 或自定义代码。 | PocketBase + SQLite，数据在 Docker volume | [Docker 部署](docs/docker-deploy.zh-CN.md#从本仓库构建) |
| Cloudflare Workers | 使用托管边缘运行时、D1、R2、Cron 和 Queues。 | D1 + R2 + Workers | [Cloudflare 部署](docs/cloudflare-workers-deploy.zh-CN.md) |

官方 release workflow 只从上游仓库发布 `zhiyingzzhou/renewlet` 和 `ghcr.io/zhiyingzzhou/renewlet` 镜像。fork 不会自动得到这两组镜像。需要 Hermes 等 fork 专属代码时，请从本仓库构建，或配置自己的 release workflow。

## 在线演示

访问 <https://demo.renewlet.cc/>。

```text
demo@renewlet.local / renewlet-demo
```

演示站会定期重置。不要放入真实个人资料、账单或凭据。

<p align="center">
  <img src="./docs/screenshots/renewlet-dashboard-zh.png" alt="Renewlet 中文仪表盘，展示月度支出、近期续费和支出分布" width="100%">
</p>

## Renewlet 记录什么

- 订阅记录：扣费周期、状态、标签、网站、备注、Logo、分类和付款方式。
- 续费提醒：按用户 IANA 时区、本地提醒时间、提前天数、重复提醒、发送历史和失败重试生成任务。
- 通知渠道：Telegram、Notifyx、Webhook、企业微信机器人、钉钉机器人、SMTP 邮件、Bark、Server酱、Discord 和 PushPlus。
- 账户安全：身份验证器验证码、一次性恢复码和通行密钥登录。
- 月度总账：把订阅承诺与实际流水放在同月对照；日历显示每日开销，统计按月汇总支出、收入和退款。
- 支出统计：月/年成本折算、预算使用、分类图表、付款方式图表和停用订阅节省。
- AI 识别：从账单截图、备忘录、CSV/TSV 或表格文本生成订阅草稿，确认后再导入。
- 日历订阅：全局私有 ICS Feed 和单个订阅 Feed。
- 公开订阅状态页：按订阅控制是否公开，并可选择是否展示金额。
- [Hermes 专用接入](docs/hermes-integration.md)：让赫妹安全地记录实际流水，并增添、修改或经确认后删除用户自己的订阅。
- 数据迁移：导入导出 Renewlet 数据，并支持 Wallos 文件迁入。
- Logo 来源：上传 Logo、图片链接、内置图标来源和 favicon 候选。
- Docker 部署：React、Go/PocketBase、SQLite 和静态资源运行在同一个容器中。
- Cloudflare Workers 部署：React 静态资源、Worker API、D1、R2 和 Cron Triggers。
- H5 页面：订阅、筛选、统计、日历和设置均可在手机浏览器使用。

## Hermes 流水

[Hermes 接入说明](docs/hermes-integration.md)定义了一条窄边界的流水 API：

- 凭据以 `rlh_` 开头，固定包含 `transactions:read` 和 `transactions:write` 两个 scope；各路由只允许使用自己需要的 scope；
- Hermes 写入必须带幂等键，服务端把 `source` 固定为 `hermes`；
- Hermes 只能读取用于匹配流水的最小订阅候选字段，不能修改订阅；
- 续费日期和预计金额属于订阅承诺，只有用户确认已经发生的付款才进入流水。

部署完成后，在 **设置 → Hermes 接入** 创建凭据，再把 `RENEWLET_HERMES_TOKEN` 放入本地 Hermes 环境。不要把凭据粘贴到聊天或网关消息里。

应用 Export v1 不包含 Hermes 实际流水或凭据；迁移实例前请先看[部署总览的数据可携带范围](docs/deployment.zh-CN.md#数据可携带范围)。

## 本地开发

项目需要 Node.js `>=24.19.0`、pnpm `11.20.0`；运行 Docker 服务测试还需要 Go `1.26.5`。

```bash
git clone https://github.com/yym8224961/renewlet-hermes.git
cd renewlet-hermes
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 只启动 Vite 前端。使用依赖 API 的页面前，还要另行启动 Docker/PocketBase 后端（或在 `apps/docker-server` 运行 Docker 服务）。

常用检查：

```bash
pnpm check:file-lines
pnpm check:deploy
pnpm typecheck
pnpm --filter @renewlet/client test:run
pnpm --dir apps/docker-server test
```

构建并运行源码 Docker：

```bash
cp .env.example .env
docker compose up -d --build
```

Cloudflare 本地运行路径：

```bash
pnpm dev:cloudflare
```

## 部署配置

先看[部署总览](docs/deployment.zh-CN.md)，再进入对应运行时的详细说明。完整 Docker 模板在 [.env.example](.env.example)，release 镜像模板在 [deploy/env.example](deploy/env.example)。

### Docker 变量

下面这些变量属于 Docker/PocketBase 运行时：

| 变量 | 用途 |
| --- | --- |
| `APP_URL` | 对外 HTTPS 地址，用于找回密码和通知链接。 |
| `PB_ENCRYPTION_KEY` | 正好 32 个 ASCII 字符；已有数据时必须保留原值。 |
| `CRON_SECRET` | 外部调用 `/api/cron/notifications` 的 Bearer 密钥。 |
| `RENEWLET_IMAGE` | release Docker Compose 使用的镜像；源码构建 compose 不读取它。 |
| `RENEWLET_CUSTOM_HEAD_SCRIPT` | 可选的可信外链脚本，会注入 SPA `<head>`。 |
| `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY` | 可选 Docker/Go 上游代理；也支持小写 `http_proxy`、`https_proxy`、`no_proxy`。 |

自定义 Head 脚本和 Renewlet 运行在同一个浏览器页面中，可以发起同源带凭据请求。只使用自己控制的脚本；不需要时留空。Cloudflare 部署在 Vite 构建时读取它，它不是 Worker 运行时变量；详见 [Cloudflare 部署说明](docs/cloudflare-workers-deploy.zh-CN.md#配置与安全)。

### Cloudflare 变量

自管 GitHub Actions 部署使用 [Cloudflare 部署说明](docs/cloudflare-workers-deploy.zh-CN.md#3-配置-github-actions-secrets) 中的 5 个 repository secret：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`WORKER_NAME`、`D1_DATABASE_ID` 和 `R2_BUCKET_NAME`。Deploy Button 使用向导生成的配置，Wrangler 使用本地 shell 变量。Cloudflare 不使用 Docker 专属的 `PB_ENCRYPTION_KEY`、`CRON_SECRET` 或 `/api/cron/notifications`；通知调度由每分钟一次的 Worker Cron Trigger 执行。

## 文档入口

- [部署总览](docs/deployment.zh-CN.md)
- [Docker 部署](docs/docker-deploy.zh-CN.md)
- [Cloudflare Workers 部署](docs/cloudflare-workers-deploy.zh-CN.md)
- [Hermes 接入](docs/hermes-integration.md)
- [贡献指南](CONTRIBUTING.md)

## 贡献

大型改动先开 issue，写清用户问题、受影响的运行时和验证命令。欢迎文档修正和范围清楚的 PR。

## 许可证

Renewlet 使用 [MIT License](LICENSE) 发布。

## Release 镜像示例

在实际 `.env` 中只保留下面两行里的一个；Docker Hub 和 GHCR 是二选一，不能同时作为两个设置。这里保留两行，是因为 release 准备脚本会分别更新两个 registry 的镜像引用。当前仓库版本为 `0.2.96`：

```env
RENEWLET_IMAGE="zhiyingzzhou/renewlet:0.2.96"
RENEWLET_IMAGE="ghcr.io/zhiyingzzhou/renewlet:0.2.96"
```
