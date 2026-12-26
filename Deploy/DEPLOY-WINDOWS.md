# 在 Windows x64 上安装和维护 NextTodo

本手册随 Windows ZIP 提供。首次安装使用完整包，已运行的站点请先看[备份与恢复](#备份与恢复)，再选[手动升级](#手动升级)或[管理后台在线升级](#管理后台在线升级)。接入 AI 客户端时再做 [MCP 接入检查](#mcp-接入检查)。

## 首次安装

> 首次建库时，后端在服务器本机生成一次性管理员初始化码。**启动前先限制站点访问和数据库目录权限**，完成密码设置和登录验收后再开放站点。已有站点沿用原账号和密码。

### 准备主机和安装包

- 安装 ASP.NET Core 11 x64 运行时。运行 `dotnet --list-runtimes`，确认列出 `Microsoft.AspNetCore.App 11.x`。运行完整包无需 SDK、Node.js 或 Git。
- 准备 HTTPS 域名、有效证书和 IIS。安装 URL Rewrite 2.0 与 Application Request Routing（ARR），在 IIS 服务器级别启用 ARR 代理。
- 从同一次可信发布取得 `*-windows-x64.zip` 和同名 `.zip.sha256`。在只放有这一个 Windows ZIP 的下载目录运行以下 PowerShell 命令。

```powershell
$zip = @(Get-ChildItem -File -Filter "*-windows-x64.zip")
if ($zip.Count -ne 1) { throw "Expected one Windows ZIP" }
$package = $zip[0].FullName
$checksum = Get-Content -LiteralPath "$package.sha256" -Raw -ErrorAction Stop
$hash = (Get-FileHash -LiteralPath $package -Algorithm SHA256 -ErrorAction Stop).Hash
if ($checksum.Trim() -ne "$hash  $($zip[0].Name)") { throw "Check ZIP name and SHA256" }
Write-Output "ZIP verified"
```

只有看到 `ZIP verified` 后才继续。校验失败时重新核对来源、文件名和版本。解压到全新的 `C:\tools\NextTodo`，确认根目录直接包含 `backend`、`frontend`、`Deploy` 和 `version.json`，且 `manifest.env` 有 `TARGET=windows-x64` 和 `COMPONENT=All`。单组件包不能独立完成首次安装。

### 配置后端

1. 在安装根目录创建 `data` 和 `data\attachments`。将根目录的 `appsettings.Production.json.example` 复制为 `backend\appsettings.Production.json`。只在全新安装时复制。
2. 将 `Cors.AllowedOrigins` 的示例地址替换为实际前端来源，例如 `https://todo.example.com`。非默认端口需包含端口号，末尾不加路径或斜杠。保持 `Seed.EnableDemoData` 为 `false`。
3. 确认 `ConnectionStrings.Default` 为 `Data Source=C:/tools/NextTodo/data/nexttodo.db`，`Attachments.RootPath` 为 `C:/tools/NextTodo/data/attachments`。使用外部数据盘时，按实际绝对路径填写并另行安排备份。
4. 用独立低权限账号运行后端。授予它读取程序和配置、读写数据目录的权限。限制其他账号访问数据和密钥。在**实际后端进程**的环境中持久设置 `ASPNETCORE_ENVIRONMENT=Production` 和 `Jwt__SigningKey`。首次安装用密码管理器生成至少 32 字节的安全随机值，例如将 32 个随机字节编码为 64 个十六进制字符。妥善保管，避免写入命令记录、站点目录或安装包。已有站点沿用原密钥。

### 选择一种后端托管方式

| 需求 | 操作 |
| --- | --- |
| 验证后端能否启动 | 在已配置上述环境的终端中进入 `C:\tools\NextTodo\backend`，运行 `dotnet NextTodo.Api.dll --urls http://127.0.0.1:15180`。关闭终端会停止服务 |
| 需要使用包内升级脚本或在线升级 | 用受信任的 Windows 服务托管工具（如 NSSM）单独注册名为 `NextTodo.Api` 的服务。程序选 x64 `dotnet.exe` 的绝对路径，工作目录选 `C:\tools\NextTodo\backend`，参数填 `NextTodo.Api.dll --urls http://127.0.0.1:15180`。配置服务账号、环境变量和自动启动后启动服务 |
| 由 IIS 单独托管后端 | 安装 .NET 11 Hosting Bundle，以 `backend` 为独立站点目录，绑定 `127.0.0.1:15180`。升级时按下文的手动换包流程处理 |

ZIP 不含服务托管工具，更新程序安装脚本也不会创建 API 服务。切换方式前先停止原进程，避免两个实例同时写入同一数据库。正式使用前，在最终运行账号下确认数据保护密钥可持久保存。

在服务器本机运行 `Invoke-RestMethod -Uri "http://127.0.0.1:15180/api/health"`，确认 `status` 为 `ok` 且 `version` 与本次 ZIP 中的 `version.json` 一致。若失败，先检查运行时、工作目录、签名密钥和数据目录权限。

### 配置前端与 HTTPS

1. 将 IIS 的 HTTPS 站点物理路径设为 `C:\tools\NextTodo\frontend`，仅授予前端站点账号所需的读取权限。不要将安装根目录或数据目录发布为网站。
2. 保留 `frontend\web.config`。它负责将 `/api` 和 OAuth 发现请求转发至本机后端，并将前端路由回退到 `index.html`。所有反向代理的请求体上限都应至少为 11,000,000 字节，以支持单个 10 MB 附件。
3. 在受限网络通过实际 HTTPS 域名访问 `/api/health`。应看到与本机一致的 JSON。若返回网页或代理错误，请检查 URL Rewrite、ARR 代理开关、后端地址和规则顺序。

### 首次登录与验收

1. 在服务器本机用受信任的管理员账号打开 `C:\tools\NextTodo\data\nexttodo.db.admin-init.txt`。自定义路径时，在实际 SQLite 文件全名后追加 `.admin-init.txt`。文件继承数据库目录的访问权限，请确认只有后端服务和获授权的管理人员可读。不要将文件放入网站、日志或工单。
2. 通过 HTTPS 打开登录页，选择「重置密码」→「首次设置管理员密码」。输入 8–128 个字符的新密码和文件中的 32 位十六进制管理员初始化码，点击「首次设置管理员密码」。新密码不能与初始化码相同，大小写变化也视为相同。
3. 成功后用 `admin` 和新密码登录。访问并刷新 `/admin`，核对注册模式、审核开关、团队配额及附件限制。暂不接纳新用户时选择「关闭注册」。
4. 在专用测试工作区创建一条无敏感信息的任务，上传小附件。重启后端，再次登录，确认任务仍在且附件可下载。检查「关于 NextTodo」中的前端版本及 `/api/health` 中的后端版本。
5. 核对下方备份清单后再开放访问。若站点出现空工作区或已有数据不见了，先停止写入并检查实际数据库路径，不要重新初始化。

**找不到初始化码时**，先核对服务实际使用的数据库和访问权限。初始化码使用前不按时间过期，首次设置成功后立即失效，后端会尝试移除未变动的原文件。重启不会重发，升级已有库不会补建账号。若首次建库因同名文件中止，请先确认文件归属，安全移走冲突文件后重试。若未使用的码已丢失，请保持站点隔离，查找匹配的受保护副本，勿删库或尝试使用邮件重置。

## 备份与恢复

### 升级前先保存完整恢复点

通知成员暂停操作，关闭自动更新，确认没有正在进行的升级。限制外部访问，停止实际后端服务或 IIS 后端应用池。将下列内容按同一时点成套备份到受保护的独立位置。

| 内容 | 核对要点 |
| --- | --- |
| 数据库和附件 | 核对实际生效的绝对路径，包括环境变量覆盖值。保留 SQLite 数据库及旁边仍存在的 WAL 等配套文件、整个附件目录和隐藏的 `.nexttodo-store` |
| 应用和配置 | 保留旧版前后端、生产配置、两端 `web.config`、服务账号及其环境配置、IIS 绑定和代理规则。单独安全保存 JWT 签名密钥 |
| Data Protection 密钥环 | 按后端运行身份确认实际存储位置。有用户配置文件时常在该账号的 `%LOCALAPPDATA%\ASP.NET\DataProtection-Keys`，IIS 托管时也可能在注册表。核实 Windows 数据保护（DPAPI）的解密条件。换机或换账号后，单独复制密钥文件可能无法解密 |

**脚本备份范围有限。** 完整升级会在安装根目录的 `backups` 中压缩 `backend`、`data` 和 `frontend`。最多保留最近 3 个匹配命名规则的备份 ZIP。仅升级前端且后端运行时只备份前端。外部数据盘、环境变量、系统密钥环和更新程序均需单独核对。预留临时副本、压缩包和回退空间。

### 恢复与换机

1. 先在隔离环境验证备份，阻断对真实收件人、机器人和 Webhook 的出站投递。禁止测试实例连接生产数据库或附件目录。
2. 停止目标后端，保存失败现场。使用同一恢复点的程序、配置、数据库、附件和密钥。换机时重新核对域名、绝对路径、服务身份、读写权限、代理和密钥解密条件。
3. 启动单个后端，核对版本，用已有账号登录，抽查历史任务、附件及已配置的加密服务。若附件标识不匹配，核对数据库与附件目录的配对关系，保留原标识文件。
4. 确认数据完整再开放写入。回退会丢失备份时点之后的变更，恢复前先评估影响。旧程序不能直接使用已升级到更高架构版本的数据库。

## 手动升级

先阅读目标版本的升级说明，完成上方备份。新 ZIP 按首次安装的方法校验，解压到独立目录，避免覆盖现有站点。

**首次升级到包含文档中心的版本**时，请使用新包中的升级脚本。旧版后台更新程序会漏掉 `frontend\help\index.html`。若使用在线升级，请先按[管理后台在线升级](#管理后台在线升级)更新本机的更新程序和脚本。升级后打开 `/help/`，确认能搜索「任务导入导出」。若直接访问 `/help/index.html` 正常，请检查 IIS 的默认文档设置。

**已使用固定目录和 Windows 服务**时，在新包解压根目录打开管理员 Windows PowerShell。将下面的路径替换成已校验 ZIP 的实际路径，先运行预览。

```powershell
$package = "D:\Downloads\nexttodo-windows-x64.zip"
.\Deploy\upgrade.ps1 -PackagePath $package -WhatIf
```

确认目标为 `C:\tools\NextTodo`、服务为 `NextTodo.Api`，并检查备份范围。安装目录需已有 `backend\appsettings.Production.json`、`frontend\web.config` 和 `data` 目录。脚本拒绝备份包含目录联接或符号链接的目录。进入维护窗口后，在同一终端执行正式升级。

```powershell
.\Deploy\upgrade.ps1 -PackagePath $package
```

脚本保留服务器配置和两端 `web.config`，升级后会启动后端，即使服务此前已停止。看到 `NextTodo upgrade succeeded.` 后核对新版配置差异，重新验收。更新程序需另行维护。

**采用其他路径或 IIS 托管后端**时，保持停服。将新包中的前后端部署到独立目录，保留旧程序，迁入原生产配置并合并新版代理规则。核对服务或站点指向、数据路径、运行身份及密钥后启动。验收失败时恢复完整恢复点。

**失败处理。** 脚本会尝试恢复已备份的目录和原服务状态。先检查服务、版本、实际数据目录和 `backups\failed-<时间戳>`。出现 `Recovery failed` 或使用了外部数据目录时，请保持站点隔离，确认程序与数据版本匹配后再恢复，勿连续重试。

## 管理后台在线升级

仅系统管理员可访问 `/admin/updates`。本功能依赖上述固定安装目录、Windows 服务、健康检查地址和 Windows PowerShell 5.1。需允许更新账号访问 `api.github.com`、`github.com` 及发布附件下载域名。

### 安装更新程序

1. 预建安装目录下的 `updater\inbox` 和 `backups`。准备独立的非管理员更新账号，允许批处理登录。授予该账号在安装根目录创建和恢复目录的权限，对 `backend`、`frontend`、`data`、`backups`、`updater` 的修改权限，以及针对 `NextTodo.Api` 服务的查询、枚举依赖、停止和启动权限。
2. API 账号在更新目录只需读取 `state.json` 和 `worker.lock`、修改 `inbox`。检查继承权限，禁止网站进程和无关账号修改更新脚本、状态、下载目录和备份。安装脚本不会代为分配权限。
3. 从已校验的完整 ZIP 解压根目录，在管理员 Windows PowerShell 中执行以下命令，输入更新账号的凭据。

```powershell
.\Deploy\install-update-worker.ps1 -Credential (Get-Credential)
```

脚本会复制两个升级脚本，注册并启动开机计划任务 `NextTodo Update Worker`。个人电脑若只需登录期间运行，可改用普通终端执行 `.\Deploy\install-update-worker.ps1 -CurrentUser`。仍需授予文件及服务权限，注销后更新程序离线。两种方式任选一种，勿勾选「使用最高权限运行」。

**验证安装**　在解压根目录执行 `.\Deploy\install-update-worker.ps1 -CheckOnly`，再访问 `/admin/updates` 确认可以检查更新。命令只能验证执行账号的访问权限。页面仍显示未连接时，检查 API 账号权限和 `Updates:Directory` 是否指向实际的 `updater`。

### 版本选择与升级窗口

- 默认正式版查询 GitHub Latest，Beta 查询 Beta 预发布。切换通道只保存选择并重新检查。已开启的自动更新会跟随新通道。切回正式版不会强制降级，较旧或未包含当前提交的候选会被跳过。
- 手动安装前核对通道、提交和 ZIP 的 SHA256。安装包变化后需要重新确认。更新程序只调用已安装的升级脚本。
- 默认关闭自动更新。开启后每天按服务器本地时间在 03:00 这一分钟检查，错过不补跑。安排维护窗口，避免与手动升级或备份重叠。需由人工备份外部目录时，建议保持自动更新关闭。

### 单独更新脚本与排查

网站升级不会替换正在使用的更新程序。确认任务空闲并停止计划任务，备份原脚本，再将新包 `Deploy` 下的 `update-worker.ps1`、`upgrade.ps1` 一起复制到安装目录的 `updater`。保留权限、`inbox` 和 `state.json`，重新启动任务并核对通道、自动更新开关和连接状态。无需重复注册。

| 现象 | 处理方式 |
| --- | --- |
| GitHub 限流 | 同一出口 IP 共享匿名额度。若显示预计恢复时间，以浏览器本地时间为准，等待倒计时结束后再检查或切换通道 |
| 访问被拒绝 | 核对更新账号的代理和访问权限。检查失败原因见后台历史记录，详细路径、HTTP 状态和限流信息见 `updater\worker.log`。旧记录可能只有通用提示 |
| 未显示详细进度或诊断 | 按上文同时更新两个脚本并重启计划任务。下载百分比仅表示 ZIP 下载进度。后端重启期间页面会尝试重连 |

## MCP 接入检查

只在需要外部 AI 客户端访问时配置。生产环境可直接使用个人访问令牌。启用 OAuth 浏览器授权时，在后端设置 `Mcp__PublicOrigin=https://todo.example.com`，替换为真实 HTTPS 来源，保留非默认端口，不加路径或末尾斜杠，重启后端。

1. 旧站点需核对现用 `frontend\web.config`，合并新版 `NextTodo API` 和 `Prevent framing MCP consent` 规则，保留自定义目标和访问限制。代理应保留 `Authorization`、`Origin` 和 401 响应中的 `WWW-Authenticate`，不要记录令牌或缓存授权响应。
2. 启用 OAuth 后，访问 `/.well-known/oauth-protected-resource/api/mcp` 和 `/.well-known/oauth-protected-resource`，确认返回 JSON，`resource` 为完整 HTTPS 服务地址并以 `/api/mcp` 结尾。`/.well-known/oauth-authorization-server` 返回的 `issuer` 应与公开来源一致。`/api/mcp-oauth/` 下的接口应转发至 API，`/mcp/authorize` 应返回前端授权页并包含 `Content-Security-Policy: frame-ancestors 'none'`。
3. 在获准的隔离工作区使用短期只读令牌或 OAuth 授权，复制「设置 → MCP 访问令牌」中的服务地址，通过 Streamable HTTP 客户端调用 `nexttodo_list_workspaces`，应只返回授权工作区。测试后撤销授权。若返回 403，请核对维护状态及客户端的 `Origin` 是否在可信来源列表中。
