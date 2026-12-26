# 从源码开发 NextTodo

[English](en/development.md) · [文档中心](README.md) · [安装发布包](../README.md#部署) · [打包与发布维护](../Deploy/README.md)

以下命令在仓库根目录执行。部署发布包只需按对应平台的安装手册准备环境。

## 环境要求

以下要求适用于从源码开发和构建。前端位于 `frontend/`，使用 React 19、TypeScript、Vite、Tailwind CSS 4 和基于 Radix UI 的 shadcn/ui。后端位于 `backend/`，使用 .NET 11、ASP.NET Core、EF Core 和 SQLite。前后端共享 [API 契约](../contracts/api.ts)。登录使用 `HttpOnly` JWT Cookie，并通过请求头防护 CSRF。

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

启动后打开 [NextTodo 本地页面](http://localhost:15173)。开发环境中，[Vite](../frontend/vite.config.ts) 将 `/api` 请求代理到 [后端启动配置](../backend/src/NextTodo.Api/Properties/launchSettings.json)中的 `http://localhost:15190`。部署包示例另用 `15180` 端口。

### 本地演示账号

使用默认开发配置时，后端在空用户表中创建「NextTodo 团队」、管理员陈宇和成员林雅，并填充中文项目、任务、标签和通知。登录页可直接点选演示账号填入凭据。这些账号仅有工作区角色，不能用来验证系统管理员权限。演示工作区邀请码为 `NEXTTEAM01`。

演示数据仅适用于 `Development` 且 `Seed:EnableDemoData=true` 的独立开发库。不要连接生产数据、真实推送渠道或邮件服务。

首次创建本地磁盘库时，后端还会为内置系统管理员 `admin` 单独生成初始化码。默认文件为 `backend/src/NextTodo.Api/data/nexttodo.db.admin-init.txt`。在本地登录页选择「重置密码」→「首次设置管理员密码」，输入新密码和文件中的 32 位十六进制码，提交后用 `admin` 和新密码登录。请勿提交初始化文件或将其内容写入日志。重启不会重发，已有库沿用原账号和密码。详见[系统管理中心](configuration.md#系统管理中心)。

### 重新初始化本地演示数据

使用默认 SQLite 路径时，先关闭后端，再将 `backend/src/NextTodo.Api/data/` 整个目录移到备份位置。这样可以一起保留 `nexttodo.db` 和 SQLite 的日志文件。重新启动后端后，应用会创建新库并写入演示数据。切换后请重新登录。

## 前端组件

按钮、对话框、抽屉和下拉选择等通用控件通过 `@/components/ui` 引用。命令面板使用 cmdk，日期控件使用 React DayPicker，操作提示使用 Sonner。[组件源码](../frontend/src/components/ui)

组件配置记录了 shadcn/ui 的路径别名和样式入口。浅色、深色及五套配色的 CSS 变量集中在全局样式中。[组件配置](../frontend/components.json) · [全局样式](../frontend/src/index.css) · [前台开发规范](frontend-spec.md) · [界面一致性](ui-consistency.md)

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

## 构建双语文档站

开发时打开 `http://localhost:15173/help/`。常规前端构建会输出 `frontend/dist/help/index.html`，与应用共用静态资源。正常部署后无需登录即可访问 `/help/`，只应在手册中使用适合公开的文字和演示数据。

如需在其他域名或子目录单独托管，从仓库根目录执行以下命令。

```bash
pnpm --dir frontend build:docs
```

将 `frontend/dist-docs/` 的全部内容部署到静态服务器，包括 `index.html`、`assets/`、`licenses/` 和根目录的图标文件。将 `index.html` 设为默认文档，确认服务器以 `image/svg+xml` 返回 `nexttodo.svg`。独立站使用相对资源地址，无需连接 NextTodo API。更新时请替换为同次构建的整套文件。

直接访问 `/help/?lang=en` 或 `/help/?lang=zh-CN` 可指定手册语言。未指定时跟随应用语言。切换手册语言只更改当前文档链接，不修改账号偏好。

文章、图片和章节顺序由 `frontend/src/components/help/helpArticles.ts` 的清单控制。英文手册在 `docs/en/`，英文截图在 `docs/assets/en/`，产品首页及部署手册使用 `.en.md` 后缀。保持两种语言的标题层级和顺序一致，便于切换语言时定位到相同章节。修改后重新构建，检查全文搜索、表格、截图和章节链接。未收录的仓库资料会链接到 GitHub。

## 打包发布

软件版本只需在根目录 [version.json](../version.json) 中设置，例如 `1.0.0`。正式版使用 `master`，`Dev` 会自动生成 `1.0.0-beta.1` 等预发布版本。构建前后端都需要 Node.js 22+ 计算版本，运行已发布的后端无需 Node.js。具体计数规则见[版本与打包](../Deploy/README.md#软件版本)。

GitHub Actions 在发布前校验两个平台的 ZIP 摘要，并在 Ubuntu 上用临时数据启动 Linux 包中的 Docker Compose，检查 API 版本和前端路由。下载发布包请参阅[部署方式](../README.md#部署)。

在仓库根目录运行 `.\Deploy\build.ps1 -IncludeLinux`，在 `Deploy/dist/` 同时生成两个完整包。省略 `-IncludeLinux` 时只生成 Windows 包，可用 `-Component Frontend` 或 `-Component Backend` 单独打包。参见[打包参数与包内容](../Deploy/README.md#构建-zip)和 [IIS 配置](../Deploy/DEPLOY-WINDOWS.md#配置前端与-https)。

如只需前后端产物目录，运行以下命令。

```powershell
.\Publish.ps1
```

产物位于 `artifacts/publish/<时间戳>/`。每次成功发布都会生成一个新目录。构建失败时，`.pending-*` 目录会保留中间产物，便于排查。

- `frontend/` 包含 Vite 构建的静态网站文件。部署时在同一站点将 `/api` 请求转发到后端。
- `backend/` 包含 .NET Release 发布文件。在安装了 ASP.NET Core 11 运行时的主机上，进入该目录后执行 `dotnet NextTodo.Api.dll`。

## 数据库升级记录

数据库架构号和软件版本号分别维护。当前后端首次启动时在事务中将旧库的 SQLite `PRAGMA user_version` 升至 15。高于支持版本的数据库会阻止启动。部署时请遵循[升级与回退步骤](operations.md)，以下摘录供排查历史兼容问题。

版本 4 增加计划时段、多提醒、重复规则、讨论与动态、回收站、模板和同步视图。删除的任务与附件将保留 30 天，期间附件仍计入配额。后台在启动时和每小时检查到期数据。任务邮件使用已有 SMTP 配置，由提醒接收者在任务详情中单独启用，与注册审核邮件开关相互独立。

版本 6 新增用户名和唯一索引。内置 `admin` 仍可按原方式登录，未设置用户名的旧账号继续使用邮箱登录。

版本 7 新增 `PushChannels` 和 `PushDeliveries`。版本 8 新增 `PushApps` 和 `PushChallenges` 用于加密应用配置和临时绑定验证。版本 9 为 `PushChannels` 新增默认关闭的 `Creation` 字段，用于订阅任务创建事件。

版本 10 新增默认关闭的 `PushChannels.StatusChange`，并在 `PushDeliveries` 中保存变更前后的任务状态。版本 11 新增 `PushChannelProjects` 表，保存团队渠道额外选择的项目，原有全部项目和单项目范围保持不变。

版本 12 新增默认关闭的 `PushChannels.Deletion`，用于订阅任务移入回收站时的「删除任务」通知。

版本 13 新增看板布局数据。版本 14 在 `PushDeliveries` 中增加可空的 `WebhookPayload`，并调整团队渠道唯一索引，仅 Webhook 支持同一工作区配置多个目标。已有渠道、订阅和记录保留，不自动启用应用或补发历史通知。

版本 15 新增 `McpAccessTokens` 和 `McpCreateRequests`，分别保存个人授权及防止重复创建任务的请求编号。升级不会自动签发令牌。

升级前签发的有效登录凭证按初始版本处理。用户修改密码后，当前客户端获得新凭证，其他客户端需要重新登录。
