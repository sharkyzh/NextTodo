# NextTodo

NextTodo 是一款可自行部署的团队待办应用。你可以在同一个工作区里分配任务、安排日程、讨论进度，并通过站内通知、桌面提醒、邮件或第三方平台接收消息。

[使用指南](#功能) · [安装与部署](#部署) · [本地开发](#本地开发) · [生产环境配置](#生产环境配置) · [升级与备份](#版本升级)

## 功能

**第一次使用**，先[创建或加入工作区](docs/guide/workspaces.md)，按 `N` 输入 `明天下午3点 评审设计稿 !高`。确认识别的截止时间和优先级后保存，打开详情选择负责人，再设置提前提醒。按 `Ctrl + K` 或 `⌘ + K` 可以搜索任务或打开命令面板。

| 使用指南 | 主要内容 | 常用操作 |
| --- | --- | --- |
| [任务、视图与排期](docs/guide/tasks.md) | 快速录入、列表、看板、日历、重复任务、模板、批量操作 | [保存常用筛选](docs/guide/tasks.md#保存常用筛选) · [找回任务](docs/guide/tasks.md#归档与找回) |
| [账号与团队协作](docs/guide/workspaces.md) | 注册登录、工作区、邀请码、成员权限、评论、附件和个人偏好 | [邀请同事](docs/guide/workspaces.md#创建工作区并邀请同事) · [查看权限](docs/guide/workspaces.md#谁能做什么) |
| [通知与提醒](docs/guide/notifications.md) | 站内、桌面、邮件、Telegram、飞书、企业微信、钉钉及 Webhook | [绑定个人账号](docs/guide/notifications.md#绑定个人账号) · [配置群推送](docs/guide/notifications.md#配置团队群推送) · [接入 Webhook](docs/guide/notifications.md#配置团队-webhook) · [排查未送达](docs/guide/notifications.md#没收到消息时) |
| [MCP 授权](docs/guide/mcp.md) | 用 OAuth 或个人访问令牌授权外部 AI 客户端在指定工作区查询、创建、修改和完成任务 | [OAuth 浏览器授权](docs/guide/mcp.md#oauth-浏览器授权) · [个人访问令牌](docs/guide/mcp.md#个人访问令牌) · [验证连接](docs/guide/mcp.md#验证连接) · [撤销授权](docs/guide/mcp.md#撤销授权) |
| [系统管理](docs/guide/administration.md) | 注册审核、账号恢复、角色、团队配额、邮件、公告和维护 | [管理配额](docs/guide/administration.md#管理团队与配额) · [配置通知服务](docs/guide/notifications.md#启用全站私聊应用) |

历史功能对比与规划见[与滴答清单的差异及补齐清单](docs/dida-gap-backlog.md)。

## 部署

从 [GitHub Releases](https://github.com/sharkyzh/NextTodo/releases) 下载目标平台的 ZIP 和同名 `.sha256` 文件。文件名末尾的 `windows-x64` 或 `linux-x64` 表示部署平台。两个包都包含已构建的前端和后端，部署时无需安装 Node.js、pnpm 或 .NET SDK。

| 部署方式 | 下载文件 | 主机环境 | 部署指南 |
| --- | --- | --- | --- |
| Windows x64 | `*-windows-x64.zip` | ASP.NET Core 11 运行时、IIS | [Windows 安装与在线升级](Deploy/README.md) |
| Linux x64 原生部署 | `*-linux-x64.zip` | glibc、ASP.NET Core 11 运行时、systemd、Nginx | [systemd + Nginx](Deploy/linux/DEPLOY-LINUX.md#方式一--systemd--nginx) |
| Linux x64 容器部署 | `*-linux-x64.zip` | Docker Engine、Docker Compose v2 或更高版本 | [Docker Compose](Deploy/linux/DEPLOY-LINUX.md#方式二--docker-compose) |

### Linux 首次部署

两种方式共用同一个 Linux 包，任选其一。先按[首次安装说明](Deploy/linux/DEPLOY-LINUX.md#首次安装)校验 SHA256，将包解压到 `/opt/nexttodo/app`，在 `/etc/nexttodo/nexttodo.env` 中配置随机签名密钥、站点 HTTPS 来源和数据路径。离线部署说明见包内的 `DEPLOY-LINUX.md`。

- **systemd + Nginx**　创建服务账号并安装包内的 `nexttodo.service`，用 `systemctl enable --now nexttodo` 启动后端。在 Nginx 的 HTTPS 站点中按指南引入 `site.inc`，由 Nginx 提供静态页面并将 `/api` 转发到 `127.0.0.1:15180`。
- **Docker Compose**　先按指南为容器账号准备可写的数据目录，再进入 `/opt/nexttodo/app` 执行 `docker compose up -d`。容器已包含 .NET 运行时和 Nginx。将宿主机的 HTTPS 入口转发到 `127.0.0.1:15181`，该端口同时提供前端和 API。

访问 `https://你的域名/api/health`，确认 `status` 为 `ok` 且 `version` 与包内 `version.json` 一致。首次开放外部访问前，请通过 HTTPS 登录并修改[内置管理员](#系统管理中心)的初始密码。

### 更新与数据保留

Windows 继续使用 `manifest.json` 检查在线更新。Linux 的发布清单为 `manifest-linux-x64.json`，两种 Linux 部署方式均需[手动升级](Deploy/linux/DEPLOY-LINUX.md#验收升级与回退)。升级前先停服，备份整个 `/var/lib/nexttodo`（SQLite、附件、隐藏文件和数据保护密钥）与 `/etc/nexttodo`（配置和签名密钥）。新版本沿用原目录和密钥。若需回退，请同时恢复旧程序和同一时点的备份。

## 环境要求

以下要求适用于从源码开发和构建。前端位于 `frontend/`，使用 React 19、TypeScript、Vite、Tailwind CSS 4 和基于 Radix UI 的 shadcn/ui。后端位于 `backend/`，使用 .NET 11、ASP.NET Core、EF Core 和 SQLite。前后端共享 [API 契约](contracts/api.ts)。登录使用 `HttpOnly` JWT Cookie，并通过请求头防护 CSRF。

- .NET SDK `11.0.100` 或更高版本。[下载 .NET SDK](https://dotnet.microsoft.com/)
- Node.js `22` 或更高版本，以及 `pnpm` `9` 或更高版本。

## 本地开发

在仓库根目录打开两个终端，分别启动后端和前端。

```powershell
# 终端 1：启动后端 API，自动创建本地 SQLite 数据库
dotnet run --project backend/src/NextTodo.Api

# 终端 2：安装前端依赖并启动 Vite
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend dev
```

启动后打开 [NextTodo 本地页面](http://localhost:15173)。开发环境中，[Vite](frontend/vite.config.ts) 将 `/api` 请求代理到 [后端启动配置](backend/src/NextTodo.Api/Properties/launchSettings.json)中的 `http://localhost:15190`。部署包示例另用 `15180` 端口。

### 本地演示账号

在 `Development` 环境启用 `Seed:EnableDemoData=true` 时，后端会在用户表为空时创建「NextTodo 团队」、两个演示账号及中文示例项目、标签、任务、子任务和通知。演示工作区的邀请码为 `NEXTTEAM01`。

| 角色 | 显示名称 | 邮箱 | 密码 |
| --- | --- | --- | --- |
| 管理员 | 陈宇 | `alex@nexttodo.dev` | `Password123!` |
| 成员 | 林雅 | `maya@nexttodo.dev` | `Password123!` |

开发模式的登录页提供演示账号快捷填入。新库中的演示账号也可分别使用用户名 `alex` 和 `maya` 登录。演示账号只拥有工作区角色。新注册账号默认需要审核。

### 重新初始化本地演示数据

使用默认 SQLite 路径时，先关闭后端，再将 `backend/src/NextTodo.Api/data/` 整个目录移到备份位置。这样可以一起保留 `nexttodo.db` 和 SQLite 的日志文件。重新启动后端后，应用会创建新库并写入演示数据。切换后请重新登录。

## 前端组件

按钮、对话框、抽屉和下拉选择等通用控件通过 `@/components/ui` 引用。命令面板使用 cmdk，日期控件使用 React DayPicker，操作提示使用 Sonner。[组件源码](frontend/src/components/ui)

组件配置记录了 shadcn/ui 的路径别名和样式入口。浅色、深色及五套配色的 CSS 变量集中在全局样式中。[组件配置](frontend/components.json) · [全局样式](frontend/src/index.css) · [前台开发规范](docs/frontend-spec.md) · [界面一致性](docs/ui-consistency.md)

## 后端结构

| 项目 | 职责 |
| --- | --- |
| `NextTodo.Api` | HTTP 路由、JSON 契约、Cookie 认证、中间件和依赖注入装配 |
| `NextTodo.Application` | 任务、工作区、账户和通知用例，以及持久化与密码哈希接口 |
| `NextTodo.Domain` | 领域实体、任务状态转换和重复日程计算 |
| `NextTodo.Infrastructure` | EF Core 和 SQLite 实现、数据库初始化、密码哈希及后台提醒调度 |

`Application` 依赖 `Domain`，`Infrastructure` 实现 `Application` 定义的接口，`Api` 负责装配两者。后端仍通过 `NextTodo.Api` 作为单个进程启动。

## 构建与测试

```powershell
# 构建后端并运行 xUnit 集成测试
dotnet build backend/NextTodo.slnx
dotnet test backend/NextTodo.slnx --no-build

# 检查前端类型、构建生产包并运行 Vitest 单元与组件测试
pnpm --dir frontend typecheck
pnpm --dir frontend build
pnpm --dir frontend test
```

## 打包发布

软件版本只需在根目录 [version.json](version.json) 中设置，例如 `1.0.0`。正式版使用 `master`，`Dev` 会自动生成 `1.0.0-beta.1` 等预发布版本。构建前后端都需要 Node.js 22+ 计算版本，运行已发布的后端无需 Node.js。具体计数规则见[版本与打包](Deploy/README.md#软件版本)。

GitHub Actions 在发布前校验两个平台的 ZIP 摘要，并在 Ubuntu 上用临时数据启动 Linux 包中的 Docker Compose，检查 API 版本和前端路由。下载发布包请参阅[部署](#部署)。

在仓库根目录运行 `.\Deploy\build.ps1 -IncludeLinux`，在 `Deploy/dist/` 同时生成两个完整包。省略 `-IncludeLinux` 时只生成 Windows 包，可用 `-Component Frontend` 或 `-Component Backend` 单独打包。参数、包内容和 IIS 配置见[打包与部署说明](Deploy/README.md)。

如只需前后端产物目录，运行以下命令。

```powershell
.\Publish.ps1
```

产物位于 `artifacts/publish/<时间戳>/`。每次成功发布都会生成一个新目录。构建失败时，`.pending-*` 目录会保留中间产物，便于排查。

- `frontend/` 包含 Vite 构建的静态网站文件。部署时在同一站点将 `/api` 请求转发到后端。
- `backend/` 包含 .NET Release 发布文件。在安装了 ASP.NET Core 11 运行时的主机上，进入该目录后执行 `dotnet NextTodo.Api.dll`。

## 生产环境配置

1. 通过环境变量 `Jwt__SigningKey` 设置至少 32 字节的随机签名密钥。非开发环境启动时要求配置独立于开发环境的签名密钥。
2. 设置 `Seed__EnableDemoData=false`，关闭演示数据初始化。
3. 通过 `Cors__AllowedOrigins__0=https://your-domain.example` 设置允许访问 API 的前端来源，并使用 HTTPS，使登录 Cookie 带有 `Secure` 属性。
4. 发布到新目录时，将 `ConnectionStrings__Default` 指向持久化的 SQLite 数据库，例如 `Data Source=D:/NextTodo/data/nexttodo.db`，同时将 `Attachments__RootPath` 指向配套的附件目录。相对路径会随应用内容根目录变化。
5. 如需[启用 MCP 的 OAuth 浏览器授权](docs/guide/mcp.md#启用-oauth)，设置 `Mcp__PublicOrigin=https://your-domain.example` 并重启后端。填写用户访问的前端站点来源，不加 `/api/mcp`。按 [Windows](Deploy/README.md#mcp-接入检查) 或 [Linux](Deploy/linux/DEPLOY-LINUX.md#mcp-接入检查) 指南更新 OAuth 发现路径的代理规则。未配置时生产环境仍可使用个人访问令牌。

### 系统管理中心

使用现有账号的 GUID 设置后端环境变量 `SystemAdmin__UserIds__0`，多个管理员依次使用 `__1`、`__2`。也可在 `appsettings.Production.json` 的 `SystemAdmin.UserIds` 数组中填写。登录后可从同源 `GET /api/auth/me` 的 `user.id` 获取本人的 GUID。修改管理员配置后重启后端，刷新页面，从个人菜单进入「系统管理」或访问 `/admin`。静态站点需要将该路径回退到 `index.html`。

**空库初始化**　后端首次建表时会创建内置系统管理员 `admin` 和独立工作区，无需开放注册或启用演示数据。请在对外提供服务前，用 `admin` 和初始密码登录，在个人设置中修改密码，再访问 `/admin`。所有新部署共用同一初始密码。重启不会重置密码，升级已有数据库不会补建账号或更改原有管理员配置。

系统角色和工作区角色独立。系统管理员、运营管理员和审计员的权限，以及审核、密码重置和团队管理流程，见[系统管理指南](docs/guide/administration.md)。

### 注册模式与审核

注册需要邮箱、用户名、显示名称和密码。用户名全站唯一，英文字母不区分大小写，长度为 2–32 个字符，可用常用汉字、英文字母、数字、下划线和短横线。`admin` 为保留名。显示名称可重复，修改显示名称不影响登录。邮件重置密码仍需使用邮箱。

首次保存后台配置前，`Registration__Mode` 可选 `Open`（默认）、`InviteOnly` 和 `Disabled`，`Registration__ReviewRequired` 默认为 `true`。也可以在后端配置文件的 `Registration` 节设置。无效模式会阻止后端启动。后台保存后，数据库中的策略优先生效，无需重启。各模式下的加入方式及审核流程见[选择注册方式](docs/guide/administration.md#选择注册方式)。

### 配额、邀请与通知

- 团队名额、邀请码及附件上限见[管理团队与配额](docs/guide/administration.md#管理团队与配额)。附件备份和反向代理要求见[附件目录和备份](#附件目录和备份)。
- 邮件服务可通过 `Smtp__Host`、`Smtp__Port`（默认 587）、`Smtp__From` 及可选的 `Smtp__User`、`Smtp__Password` 配置。服务器须支持 STARTTLS。审核邮件、密码重置和任务提醒的启用方式见[邮件与通知](docs/guide/administration.md#配置邮件与通知)。
- 可将 `SystemAdmin__BackupMarker` 指向外部备份任务成功后才会更新的标记文件。「维护与诊断」以文件修改时间显示最近备份时间，未设置时不推断备份状态。

### 第三方推送

| 角色 | 操作入口 | 配置范围 |
| --- | --- | --- |
| 系统管理员 | 系统管理 → 系统设置 → 通知服务 | [全站私聊应用与连接测试](docs/guide/notifications.md#启用全站私聊应用) |
| 工作区管理员 | 团队设置 → 团队推送 | [群机器人、项目范围和事件订阅](docs/guide/notifications.md#配置团队群推送) · [出站 Webhook、签名和内网配置](docs/guide/notifications.md#配置团队-webhook) |
| 每位成员 | 设置 → 通知提醒 → 个人推送 | [验证本人账号和设置接收偏好](docs/guide/notifications.md#绑定个人账号) |

个人绑定按工作区保存。现有手动 Telegram 私聊和旧版群机器人可继续使用。更换个人接收目标需要完成私聊验证，操作前请查看[旧版渠道迁移说明](docs/guide/notifications.md#迁移旧版渠道)。

### 版本升级

首次升级前，停止旧进程并备份数据库、整个附件目录和 Data Protection 密钥环。首次启动时，后端在事务内通过 SQLite 的 `PRAGMA user_version` 将历史库升级至版本 15。版本 7 新增 `PushChannels` 和 `PushDeliveries`，版本 8 新增 `PushApps` 和 `PushChallenges` 用于加密应用配置和临时绑定验证。版本 9 为 `PushChannels` 新增默认关闭的 `Creation` 字段，用于订阅任务创建事件。版本 10 新增默认关闭的 `PushChannels.StatusChange`，并在 `PushDeliveries` 中保存变更前后的任务状态。版本 11 新增 `PushChannelProjects` 表，保存团队渠道额外选择的项目，原有全部项目和单项目范围保持不变。版本 12 新增默认关闭的 `PushChannels.Deletion`，用于订阅任务移入回收站时的「删除任务」通知。

版本 13 新增看板布局数据。版本 14 在 `PushDeliveries` 中增加可空的 `WebhookPayload`，并调整团队渠道唯一索引，仅 Webhook 支持同一工作区配置多个目标。已有渠道、订阅和记录保留，不自动启用应用或补发历史通知。

版本 15 新增 `McpAccessTokens` 和 `McpCreateRequests`，分别保存个人授权及防止重复创建任务的请求编号。升级不会自动签发令牌。遇到高于当前支持版本的数据库会停止启动。需要回退时，停止新进程，恢复旧版程序及升级前同一时点的备份。

版本 6 新增用户名和唯一索引。内置 `admin` 仍可按原方式登录，未设置用户名的旧账号继续使用邮箱登录。

版本 4 增加计划时段、多提醒、重复规则、讨论与动态、回收站、模板和同步视图。删除的任务与附件将保留 30 天，期间附件仍计入配额。后台在启动时和每小时检查到期数据。任务邮件使用已有 SMTP 配置，由提醒接收者在任务详情中单独启用，与注册审核邮件开关相互独立。

升级前签发的有效登录凭证按初始版本处理。用户修改密码后，当前客户端获得新凭证，其他客户端需要重新登录。

### 附件目录和备份

附件默认保存在后端内容根目录下的 `data/attachments/`，按 UTC 上传日期分目录。SQLite 保存附件信息和相对路径。生产环境可用 `Attachments__RootPath` 指向发布目录之外的持久化目录。相对路径以应用内容根为基准。每个数据库使用独立的附件目录，并授予后端进程读写权限。

如果 `/api` 经过反向代理，请将请求体上限设为至少 11,000,000 字节，以容纳 10 MB 的文件和 multipart 表单数据。

备份和恢复时使用同一时点的 SQLite 数据库和整个附件目录。可先停止后端再复制，或对两者取一致的存储快照。若使用文件复制，数据库旁仍存在的 SQLite WAL 文件也应随库保留。

附件目录下的 `.nexttodo-store` 保存数据库对应的标识，备份时需包含此文件。标识不匹配，或首次绑定时已有受管文件却找不到任何对应记录，后端会停止启动。请核对两个路径并恢复配套备份，保留原标识文件。

当数据库中仍有附件记录时，启动检查会将未被引用的受管文件移入 `.quarantine/<UTC 时间戳>/`，保留原相对路径。隔离满 7 天后，后续启动检查才会删除仍无引用的文件。附件记录为空时跳过隔离和删除。
