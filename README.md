# NextTodo

NextTodo 是面向小团队的轻量协作待办应用。前端（`frontend/`）使用 **React 19、TypeScript、Vite、Tailwind CSS 4 和基于 Radix UI 的 shadcn/ui**，后端（`backend/`）使用 **.NET 11、ASP.NET Core、EF Core 和 SQLite**。前后端共享 `contracts/api.ts` 中定义的 API 契约。

## 功能

- **团队工作区与权限**　支持邮箱和密码登录、多工作区切换、邀请码加入、管理员与成员权限，以及将任务指派给成员。登录使用 `HttpOnly` JWT Cookie，并通过请求头防护 CSRF。
- **智能视图与筛选**　提供收件箱、今天、即将到来、全部和已完成视图，按本地时区划分日期，实时更新任务数量并标记逾期。支持项目、标签、负责人、优先级和状态筛选。
- **列表与看板**　可在列表的同一状态组内拖放排序，也可在看板的待办、进行中和已完成列之间拖动任务。应用会记住每个工作区上次使用的视图。
- **任务详情**　支持编辑和安全预览 Markdown 笔记、勾选和排序子任务，以及设置优先级。可使用日历选择截止时间、提醒时间和重复结束日期。编辑具体时间后，点击「确定」应用。快速添加和看板内新建任务时，也可指定截止日期与时间。重复任务在完成后按天、周或月生成下一次任务。
- **提醒与通知**　可在通知中心查看提醒、标记已读或稍后提醒。在 HTTPS 或 localhost 页面授予浏览器通知权限后，可开启桌面通知。
- **语言与外观**　默认使用简体中文，可在「设置」中切换至英文。登录后，语言偏好随账号同步。设置页还提供浅色、深色、跟随系统三种模式和五套配色。任务详情可选居中弹窗或右侧面板，以及标准或加宽布局。
- **界面与快捷键**　界面参考 Things 3 和 Linear，适配桌面和移动端。按 `N` 打开快速添加，按 `Ctrl/Cmd+K` 搜索任务或执行命令，按 `1`–`5` 切换智能视图，按 `V` 切换列表和看板，按 `Esc` 关闭当前面板。

## 环境要求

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

开发模式的登录页提供演示账号快捷填入。也可以直接注册新账号。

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

在仓库根目录运行以下命令，生成一份前端和后端生产产物。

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

### 版本升级

首次升级前，停止旧进程并备份数据库和整个附件目录。首次启动时，后端在事务内通过 SQLite 的 `PRAGMA user_version` 将未版本化的历史库升级至版本 2，保留原有数据。遇到高于当前支持版本的数据库会停止启动。需要回退时，使用升级前同一时点的数据库和附件备份。

升级前签发的有效登录凭证按初始版本处理。用户修改密码后，当前客户端获得新凭证，其他客户端需要重新登录。

### 附件目录和备份

附件默认保存在后端内容根目录下的 `data/attachments/`，按 UTC 上传日期分目录。SQLite 保存附件信息和相对路径。生产环境可用 `Attachments__RootPath` 指向发布目录之外的持久化目录。相对路径以应用内容根为基准。每个数据库使用独立的附件目录，并授予后端进程读写权限。

如果 `/api` 经过反向代理，请将请求体上限设为至少 11,000,000 字节，以容纳 10 MB 的文件和 multipart 表单数据。

备份和恢复时使用同一时点的 SQLite 数据库和整个附件目录。可先停止后端再复制，或对两者取一致的存储快照。若使用文件复制，数据库旁仍存在的 SQLite WAL 文件也应随库保留。

附件目录下的 `.nexttodo-store` 保存数据库对应的标识，备份时需包含此文件。标识不匹配，或首次绑定时已有受管文件却找不到任何对应记录，后端会停止启动。请核对两个路径并恢复配套备份，保留原标识文件。

当数据库中仍有附件记录时，启动检查会将未被引用的受管文件移入 `.quarantine/<UTC 时间戳>/`，保留原相对路径。隔离满 7 天后，后续启动检查才会删除仍无引用的文件。附件记录为空时跳过隔离和删除。
