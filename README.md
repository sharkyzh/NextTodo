# NextTodo

NextTodo 是面向小团队的轻量协作待办应用。前端（`frontend/`）使用 **React 19、TypeScript、Vite 和 Tailwind CSS**，后端（`backend/`）使用 **.NET 11、ASP.NET Core、EF Core 和 SQLite**。前后端共享 `contracts/api.ts` 中定义的 API 契约。

## 功能

- **团队工作区与权限**　支持邮箱和密码登录、多工作区切换、邀请码加入、管理员与成员权限，以及将任务指派给成员。登录使用 `HttpOnly` JWT Cookie，并通过请求头防护 CSRF。
- **智能视图与筛选**　提供收件箱、今天、即将到来、全部和已完成视图，按本地时区划分日期，实时更新任务数量并标记逾期。支持项目、标签、负责人、优先级和状态筛选，可用 `Ctrl/Cmd+K` 全局搜索。
- **列表与看板**　可在列表的同一状态组内拖放排序，也可在看板的待办、进行中和已完成列之间拖动任务。
- **任务详情**　支持安全渲染的 Markdown 笔记、编辑和预览、可勾选和排序的子任务、优先级与截止时间。重复任务在完成后按天、周或月生成下一次任务。提醒可在应用内通知中心查看或稍后提醒，也可开启浏览器桌面通知。
- **界面与快捷键**　界面参考 Things 3 和 Linear，支持浅色、深色及跟随系统主题，适配桌面和移动端。常用快捷键包括 `N`、`Ctrl/Cmd+K`、`1`–`5`、`V` 和 `Esc`。

## 环境要求

- .NET SDK `11.0.100` 或更高版本。[下载 .NET SDK](https://dotnet.microsoft.com/)
- Node.js `22` 或更高版本，以及 `pnpm` `9` 或更高版本。

## 本地开发

在仓库根目录打开两个终端，分别启动后端和前端。

```powershell
# 终端 1：启动后端 API，自动创建本地 SQLite 数据库
dotnet run --project backend/src/NextTodo.Api

# 终端 2：安装前端依赖并启动 Vite
pnpm --dir frontend install
pnpm --dir frontend dev
```

Vite 将 `/api` 请求代理到 `http://localhost:5180`。启动后打开 [NextTodo 本地页面](http://localhost:5173)。

### 本地演示账号

在 `Development` 环境启用 `Seed:EnableDemoData=true` 时，后端会在用户表为空时创建「NextTodo 团队」、两个演示账号及中文示例项目、标签、任务、子任务和通知。演示工作区的邀请码为 `NEXTTEAM01`。

| 角色 | 显示名称 | 邮箱 | 密码 |
| --- | --- | --- | --- |
| 管理员 | 陈宇 | `alex@nexttodo.dev` | `Password123!` |
| 成员 | 林雅 | `maya@nexttodo.dev` | `Password123!` |

开发模式的登录页提供演示账号快捷填入。也可以直接注册新账号。

### 重新初始化本地演示数据

使用默认 SQLite 路径时，先关闭后端，再将 `backend/src/NextTodo.Api/data/` 整个目录移到备份位置。这样可以一起保留 `nexttodo.db` 和 SQLite 的日志文件。重新启动后端后，应用会创建新库并写入演示数据。切换后请重新登录。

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

## 生产环境配置

1. 通过环境变量 `Jwt__SigningKey` 设置至少 32 字节的随机签名密钥。非开发环境启动时要求配置独立于开发环境的签名密钥。
2. 设置 `Seed__EnableDemoData=false`，关闭演示数据初始化。
3. 通过 `Cors__AllowedOrigins__0=https://your-domain.example` 设置允许访问 API 的前端来源，并使用 HTTPS，使登录 Cookie 带有 `Secure` 属性。
