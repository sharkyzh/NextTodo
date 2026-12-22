# NextTodo

NextTodo 是面向小团队的轻量协作待办应用。前端（`frontend/`）使用 **React 19、TypeScript、Vite、Tailwind CSS 4 和基于 Radix UI 的 shadcn/ui**，后端（`backend/`）使用 **.NET 11、ASP.NET Core、EF Core 和 SQLite**。前后端共享 `contracts/api.ts` 中定义的 API 契约。

## 功能

本次新增功能的入口、限制和后续计划见[与滴答清单的差异及补齐清单](docs/dida-gap-backlog.md)。

- **团队工作区与权限**　可使用邮箱或用户名配合密码登录，支持多工作区切换、邀请码加入、管理员与成员权限，以及将任务指派给成员。登录使用 `HttpOnly` JWT Cookie，并通过请求头防护 CSRF。
- **智能视图与筛选**　提供收件箱、今天、即将到来、全部和已完成视图，按本地时区划分日期，实时更新任务数量并标记逾期。支持项目、标签、负责人、优先级和状态筛选。
- **列表与看板**　可在列表的同一状态组内拖放排序。看板支持按状态、负责人或优先级分组，跨列拖动即可调整相应属性。应用会记住每个工作区上次使用的视图。
- **任务详情**　支持编辑和安全预览 Markdown 笔记、勾选和排序子任务，以及设置优先级。可使用日历选择截止时间、提醒时间和重复结束日期。编辑具体时间后，点击「确定」应用。快速添加和看板内新建任务时，也可指定截止日期与时间。重复任务支持日、周、月、年、指定星期和月末等规则，可按计划或完成时间生成下一次任务。
- **提醒与通知**　可在通知中心查看提醒、标记已读或稍后提醒。在 HTTPS 或 localhost 页面授予浏览器通知权限后，可开启桌面通知。
- **语言与外观**　默认使用简体中文，可在「设置」中切换至英文。登录后，语言偏好随账号同步。设置页还提供浅色、深色、跟随系统三种模式和五套配色。任务详情可选居中弹窗或右侧面板，以及标准或加宽布局。
- **界面与快捷键**　界面参考 Things 3 和 Linear，适配桌面和移动端。按 `N` 打开快速添加，按 `Ctrl/Cmd+K` 搜索任务或执行命令，按 `1`–`5` 切换智能视图，按 `V` 切换列表和看板，按 `Esc` 关闭当前面板。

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

以下要求适用于从源码开发和构建。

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

Vite 将 `/api` 请求代理到 `http://localhost:15180`。启动后打开 [NextTodo 本地页面](http://localhost:15173)。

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

组件配置记录了 shadcn/ui 的路径别名和样式入口。浅色、深色及五套配色的 CSS 变量集中在全局样式中。[组件配置](frontend/components.json) · [全局样式](frontend/src/index.css)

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

### 系统管理中心

使用现有账号的 GUID 设置后端环境变量 `SystemAdmin__UserIds__0`，多个管理员依次使用 `__1`、`__2`。也可在 `appsettings.Production.json` 的 `SystemAdmin.UserIds` 数组中填写。登录后可从同源 `GET /api/auth/me` 的 `user.id` 获取本人的 GUID。修改管理员配置后重启后端，刷新页面，从个人菜单进入「系统管理」或访问 `/admin`。静态站点需要将该路径回退到 `index.html`。

**空库初始化**　后端首次建表时会创建内置系统管理员 `admin` 和独立工作区，无需开放注册或启用演示数据。请在对外提供服务前，用 `admin` 和初始密码登录，在个人设置中修改密码，再访问 `/admin`。所有新部署共用同一初始密码。重启不会重置密码，升级已有数据库不会补建账号或更改原有管理员配置。

| 系统角色 | 权限 |
| --- | --- |
| 系统管理员（root） | 内置 `admin` 和部署配置指定的账号。可修改全局设置、分配角色、发起普通用户密码重置，维护期间可访问 |
| 运营管理员（operator） | 可审核注册、管理普通账号、团队和配额 |
| 审计员（auditor） | 只读查看管理页，包括申请理由、邮箱、用量和操作记录 |

系统权限与工作区角色独立，后台不提供任务和附件内容。操作员和审计员由系统管理员在用户详情中授权，变更角色会使目标用户现有会话失效。禁用或重置其他管理员前，先撤销其管理角色。后台展示最近 500 条操作记录，概览按 UTC 自然日统计近 30 天现存用户和任务的新增量。

### 注册模式与审核

注册时需填写邮箱、用户名、显示名称和密码。用户名全站唯一，英文字母不区分大小写，长度为 2–32 个字符，可用常用汉字、英文字母、数字、下划线和短横线。`admin` 为保留名。显示名称可重复，修改显示名称不影响登录。个人设置中可查看用户名，重置密码仍需使用邮箱。

在后台「系统设置」保存后，数据库中的设置优先生效，无需重启。已打开的登录页刷新后显示新模式，提交时后端始终复核。首次保存前使用 `Registration__Mode`（默认 `Open`）和 `Registration__ReviewRequired`（默认 `true`），也可在后端配置文件的 `Registration` 节设置。无效模式会阻止后端启动。

| 模式 | 新用户注册 |
| --- | --- |
| `Open` | 允许公开申请，账号激活时创建第一个工作区并占用一个创建名额。创建上限为 0 时只能加入其他团队。 |
| `InviteOnly` | 必须提供现有团队的有效邀请码。注册后以普通成员身份加入该团队，不创建额外工作区。 |
| `Disabled` | 关闭注册，持有邀请码也无法注册。 |

开启审核时，提交申请只会创建待审账号。通过后才可登录并创建或加入团队。批量处理最多 100 人，审批时重新检查邀请码、容量和配额，任一失败则整批回滚。拒绝后默认允许使用原邮箱和密码重新申请。可单独允许受邀用户免审，也可关闭邀请码注册，已有账号仍可通过有效邀请码加入团队。

### 配额、邀请与通知

- 默认每人最多拥有 3 个团队，加入其他团队不限。转让所有权时校验接收人的名额，接收人须为正常成员，转让后成为工作区管理员，原所有者保留原工作区角色。降低配额不会移除现有成员、团队和附件。
- 配额 `-1` 表示不限，独立配额留空则继承全局设置。新邀请码默认不限时、不限次数。全局邀请期限和次数适用于新生成的码。设为 1 次可生成一次性码，撤销后由系统管理员重新生成。历史使用记录从本次升级开始统计。
- 附件上限按十进制 MB 计算，单文件最多 10 MB。个人用量按上传者统计，历史附件缺少上传者时计入任务创建者。后台显示已登记附件的字节数。公告支持登录页、工作区横幅和按账号及内容在当前浏览器首次显示的弹窗。
- 邮件按需启用。通过环境变量配置 `Smtp__Host`、`Smtp__Port`（默认 587）、`Smtp__From` 和按需提供的 `Smtp__User`、`Smtp__Password`。服务器须支持 STARTTLS。后台开启邮件通知后发送审核结果，发送失败会写入 `mail.failed`，不撤销审核。密码重置单独要求邮件配置，重置码 15 分钟内有效且仅可使用一次，成功后旧会话失效。
- 「维护与诊断」展示运行时间、版本、数据库和附件用量。可将 `SystemAdmin__BackupMarker` 指向外部备份任务成功后才会更新的标记文件，以其修改时间显示最近备份时间。未设置时不推断备份状态。

### 第三方推送

在「设置 → 通知提醒」选择「个人推送」或「团队推送」。两者按当前工作区分别配置，每个平台各支持一个目标。个人渠道接收自己的任务提醒、指派、提及和其他评论，遵循任务评论静音设置。工作区管理员可为全部项目或一个指定项目配置团队渠道，团队评论按每条评论投递一次，包含提及的评论归入「评论提及」。管理员请先确认群成员有权查看外发内容。

站点超级管理员在「系统设置 → 私聊推送应用」配置各平台的应用，确保目标用户在应用可见范围内。配置面向整个站点，每个平台使用一套凭据。配置保存不代表平台已接受，先用自己的账号完成绑定并测试。替换或移除应用会使该平台的已有应用绑定失效，重新配置后需要成员重新验证。

| 平台 | 管理员配置 | 成员在个人推送中操作 | 团队推送 |
| --- | --- | --- | --- |
| Telegram | 提供专用 Bot Token。使用 [getUpdates](https://core.telegram.org/bots/api#getupdates) 接收私聊指令，不能与 Webhook 或其他更新接收程序共用机器人。 | 生成一次性链接，打开机器人并点击「开始」，返回等待验证后保存。未配置站点机器人时仍可使用自己的 Bot Token 和正数个人会话 ID，需自行核对目标。 | Bot Token 和负数群 ID |
| 飞书 | 自建应用启用机器人并发布，授予[发送消息](https://open.feishu.cn/document/server-docs/im-v1/message/create)权限，填写 App ID 和 App Secret。 | 填写该应用的 Open ID 或用户 ID。 | 自定义机器人 v2 Webhook，可选签名 |
| 企业微信 | 自建应用填写企业 ID、Agent ID 和应用 Secret，按[发送应用消息](https://developer.work.weixin.qq.com/document/path/90236)要求配置可信 IP。 | 填写成员账号 User ID。 | 群机器人 Webhook |
| 钉钉 | 企业内部应用启用机器人及[单聊消息](https://open.dingtalk.com/document/development/chatbots-send-one-on-one-chat-messages-in-batches)权限，填写 App Key、App Secret 和 Robot Code。 | 填写企业内的用户 ID。 | 群机器人 Webhook，可选加签 |

飞书、企业微信和钉钉会向指定账号发送验证码。验证码和 Telegram 链接仅供本人使用，5 分钟内有效。每人每平台每分钟最多申请一次，最多尝试验证 5 次。保存后生效，编辑渠道可重新绑定或解除绑定。

- 保存前可预览内容。默认只订阅任务提醒，新建应用私聊默认简要内容，团队和手动 Telegram 默认仅提示。简要内容包含标题和截止时间，详细内容还包含项目、负责人和优先级。推送中的截止时间按发送时部署服务器的本地时区显示，并附上截止时刻的 UTC 偏移。个人消息使用账号语言，团队消息使用工作区所有者的语言。
- **旧版个人群机器人仍向原群投递，全群可见。** 个人渠道不再接受新建或替换群 Webhook。可先暂停旧渠道，待管理员启用应用，编辑并选择「改为绑定个人账号」，验证并保存后保留订阅和启停状态，旧目标的待发送消息会被跳过。若之前暂停，确认后再启用。
- 确认「发送测试」后会向真实目标发送不含任务信息的测试消息。测试成功仅表示平台已接收。暂停保留订阅，移除渠道会删除凭证和记录。离开工作区会清除该成员的个人渠道，删除项目会清除限定到该项目的团队渠道。
- 后端须保持运行，允许访问平台的 HTTPS 接口，并保持 `Reminders__EnableBackgroundScanner` 开启。每 5 秒检查待发记录，临时网络错误或限流会在 1、5、15 分钟后重试，平台要求等待更久时延后。查看「推送记录」可定位失败，最多显示近 30 天的 50 条记录。网络超时后重试可能造成重复消息。
- 凭证用 ASP.NET Core Data Protection 加密，不向客户端回传。部署时保持应用标识稳定，持久化并妥善备份密钥环。密钥丢失后需要重新输入凭证。不要在代理或诊断日志中记录请求体、完整出站地址。

### 版本升级

首次升级前，停止旧进程并备份数据库、整个附件目录和 Data Protection 密钥环。首次启动时，后端在事务内通过 SQLite 的 `PRAGMA user_version` 将历史库升级至版本 8。版本 7 新增 `PushChannels` 和 `PushDeliveries`，版本 8 新增 `PushApps` 和 `PushChallenges` 用于加密应用配置和临时绑定验证。已有渠道、订阅和记录保留，不自动启用应用或补发历史通知。遇到高于当前支持版本的数据库会停止启动。需要回退时，停止新进程，恢复旧版程序及升级前同一时点的备份。

版本 6 新增用户名和唯一索引。内置 `admin` 仍可按原方式登录，未设置用户名的旧账号继续使用邮箱登录。

版本 4 增加计划时段、多提醒、重复规则、讨论与动态、回收站、模板和同步视图。删除的任务与附件将保留 30 天，期间附件仍计入配额。后台在启动时和每小时检查到期数据。任务邮件使用已有 SMTP 配置，由提醒接收者在任务详情中单独启用，与注册审核邮件开关相互独立。

升级前签发的有效登录凭证按初始版本处理。用户修改密码后，当前客户端获得新凭证，其他客户端需要重新登录。

### 附件目录和备份

附件默认保存在后端内容根目录下的 `data/attachments/`，按 UTC 上传日期分目录。SQLite 保存附件信息和相对路径。生产环境可用 `Attachments__RootPath` 指向发布目录之外的持久化目录。相对路径以应用内容根为基准。每个数据库使用独立的附件目录，并授予后端进程读写权限。

如果 `/api` 经过反向代理，请将请求体上限设为至少 11,000,000 字节，以容纳 10 MB 的文件和 multipart 表单数据。

备份和恢复时使用同一时点的 SQLite 数据库和整个附件目录。可先停止后端再复制，或对两者取一致的存储快照。若使用文件复制，数据库旁仍存在的 SQLite WAL 文件也应随库保留。

附件目录下的 `.nexttodo-store` 保存数据库对应的标识，备份时需包含此文件。标识不匹配，或首次绑定时已有受管文件却找不到任何对应记录，后端会停止启动。请核对两个路径并恢复配套备份，保留原标识文件。

当数据库中仍有附件记录时，启动检查会将未被引用的受管文件移入 `.quarantine/<UTC 时间戳>/`，保留原相对路径。隔离满 7 天后，后续启动检查才会删除仍无引用的文件。附件记录为空时跳过隔离和删除。
