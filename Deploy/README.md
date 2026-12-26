# NextTodo 打包与 Windows 部署

Linux x64 的 systemd + Nginx 和 Docker Compose 部署步骤见 Linux 包根目录的 `DEPLOY-LINUX.md`，仓库内位于 `Deploy/linux/DEPLOY-LINUX.md`。下文的计划任务、网页在线升级和 IIS 配置仅适用于 Windows。

## 软件版本

只在仓库根目录的 `version.json` 中填写基础版本，例如 `{ "version": "1.0.0" }`。三段均为 0 至 65534 的整数，不带前导零、`v`、预发布后缀或构建号。此版本与数据库架构版本无关。

- `master` 使用基础版本。仅 `Dev` 自动追加 `-beta.N`。从最近一次修改 `version.json` 的提交开始计为 1，沿第一父提交链每次提交加 1，合并视作一次。请只在调整基础版本时改动该文件，未提交的版本调整会预览为 `beta.1`。Beta 构建需要完整历史，正式发布请在对应分支上构建，避免分离 HEAD。
- `node Deploy/version.cjs` 可预览当前版本。前端「设置 → 关于 NextTodo」显示静态页面的构建版本，`/api/health` 的 `version`、后台诊断和系统更新显示运行中的后端版本。单独发布一个组件后两者可能不同。
- 在线更新只检测已发布的安装包。正式版需要改变基础版本号，Beta 版由本地钩子或发布推送脚本自动打标签。同一提交在不同通道产生不同版本时也可安装。程序集的产品版本包含完整 Git 提交号，用于校验构建来源。

## 更新日志

在「个人设置 → 关于 NextTodo」查看当前构建携带的日志，可切换全部、正式版或 Beta 版。日志保留全部正式版和最近 100 个 Beta 版，跨基础版本合计。查看时无需连接 GitHub。管理后台的更新记录仍用于排查安装结果。

当前版本单独展示，历史版本的分类标签标明各类变更条数。「全部版本」和「Beta 版」按基础版本分组，当前系列默认显示最近 3 个历史版本，其他系列默认折叠，展开后显示 10 个版本。每次可继续加载最多 10 个版本。「正式版」直接列出版本，每次显示最多 20 个。

在仓库根目录运行一次 `node Deploy/install-changelog-hook.cjs`，为当前克隆安装 `post-commit`、`post-merge` 和 `pre-push` 钩子，并在本地 Git 配置中按分支引入 `.git/nexttodo-Dev.inc` 和 `.git/nexttodo-master.inc`。旧版 NextTodo 日志钩子可原样升级。遇到自定义钩子、钩子目录或冲突的推送配置时安装器会停止，仍可使用下方的发布脚本。每次提交后自动更新 `Deploy/dist/changelog.json` 和 `Deploy/dist/release-notes.md`，两者均不纳入 Git。可手动运行生成命令预览。启动前端开发服务和构建时都会重新生成，已有开发服务需重启以载入新版本。

- `Dev` 按第一父提交链分配 Beta 编号，合并带入的变更归入该次合并。一次推送多次提交只发布末尾版本的安装包和说明，软件内保留中间版本。Beta 包可查看提交短号及工程变动。
- 正式版汇总上一个已发布且可达的正式标签之后的变更，包括升级基础版本号之前尚未发布的功能。首次发布汇总全部可达历史。CI 从 GitHub 取得非草稿正式发布列表，本地预览仅依据已获取的正式标签。没有标签时本地无法还原已发布的正式版边界。正式包按公开规则过滤所有条目，隐藏提交短号。
- 提交标题使用 `类型(范围): 摘要`。正式版默认收录 `feat`、`fix`、`perf`、`ui`、`security`、带 `!` 或 `BREAKING CHANGE:` 的重要变更，以及 `frontend`、`ui` 范围的 `style` 和 `refactor`。一般文档、测试、构建和内部维护仅在 Beta 展示。同版本相同描述合并一次。
- 可在提交正文单独写一行 `Changelog: 自定义摘要` 或用下列连续列表替代标题，也可用 `Changelog: skip` 隐藏该提交的描述。其他正文段落不会写入日志。标题及自定义描述可能公开，请勿包含敏感信息。

```text
feat(notifications): 支持个人通知

Changelog:
- 支持接收个人任务提醒
- 支持验证通知账号
```

运行 `node --test Deploy/changelog.test.cjs` 可在临时 Git 仓库中验证更新日志、钩子、发布推送和标签校验。

## GitHub Actions 自动发布

发布前完成检查，确认当前分支为 `Dev` 或 `master`、`origin` 指向 Gitea。安装钩子后，提交或合并时仅在本地准备发布。`Dev` 创建对应的轻量标签，`master` 在基础版本变化时准备将推送末尾提交标为正式版。同一批提交只推送最后一个版本。其他分支的默认推送配置不变。

准备完成后，直接执行 `git push` 会同时推送分支和应发布的标签，可能触发公开发布。`git push origin Dev` 等显式指定分支的命令会跳过默认推送配置，缺少应发布的标签时 `pre-push` 会阻止推送。不要使用 `git push --tags`，以免发布历史版本。普通推送不保证原子性。

推荐在仓库根目录执行以下原子推送命令。它也适用于未安装钩子、提交后才安装钩子或需要补发当前版本的情况。

```sh
node Deploy/push-release.cjs
```

脚本仅使用已提交的版本和当前分支末尾提交，通过一次 `git push --atomic` 将分支和本次轻量标签一起推送到 Gitea。成功后在本地保留同名标签。Gitea 将分支和标签镜像到 [sharkyzh/NextTodo](https://github.com/sharkyzh/NextTodo)，GitHub Actions 仅在新建版本标签时打包，无需在 GitHub 配置 Gitea 写入密钥。

| 推送 | 结果 |
| --- | --- |
| `master` 的 `version.json` 中版本值改变 | 发布正式版 `vX.Y.Z`，标记为 Latest |
| `master` 版本值不变 | 只推送分支，包括只改 JSON 排版和首次同步工作流 |
| `Dev` 有新提交 | 为推送末尾的提交发布 `vX.Y.Z-beta.N`，标记为 Pre-release |
| 远程分支已是当前提交 | 脚本可补发当前 `Dev` 标签。`master` 仅在当前提交相对第一父提交改变版本值或首次设置版本时补发 |
| 同名标签已经指向当前提交 | 不重复发布，脚本可补齐缺失的本地标签 |

1. 确保 GitHub 仓库允许 Actions、发布任务可获得 `contents: write` 权限，Gitea 推送镜像同时同步分支、标签和 `.github/workflows`。保护两个发布分支和版本标签，尤其是工作流文件。
2. Windows 构建任务以只读权限检出完整历史，执行类型检查、前后端测试和离线升级测试，再运行 `Deploy/package-release.ps1`。任一检查失败都不会进入发布任务。前端测试进程使用纽约时区以覆盖夏令时跳变。
3. Ubuntu 任务校验两个包的 SHA256，用临时数据启动 Linux 包中的 Docker Compose，检查 API 版本和前端路由。通过后独立发布任务使用 GitHub 自带的 `GITHUB_TOKEN` 核对标签并创建 [Release](https://github.com/sharkyzh/NextTodo/releases)，上传两个完整 ZIP、各自的 `.sha256` 和清单。Windows 更新器继续读取 `manifest.json`，Linux 使用 `manifest-linux-x64.json`。发布前请确认包内不含服务器配置、真实数据和密钥。公开仓库发布的附件对所有人可见。
4. 在 [Actions](https://github.com/sharkyzh/NextTodo/actions/workflows/release.yml) 查看结果。首次正式发布时把基础版本提升至未发布的新版本并同步到 `master`。没有正式版时，正式通道会提示暂无发布包，不会自动改用 Beta。

### 标签校验与重试

Gitea 全量推送镜像会删除仅存在于 GitHub 的标签。新流程由 Gitea 保存标签，GitHub 校验标签、提交、分支归属和版本号，发布前再次校验标签指向。首次切换时，发布提交必须包含新版工作流和脚本，`master` 也需要合入这些改动后才能使用新流程。

- 分支不能快进、同名标签指向其他对象或服务器不支持原子推送时停止。先检查远端分支和标签，无需强制推送。
- 构建失败后标签仍保留。临时故障可在 Actions 中重跑原任务。需要修改代码时，提交修复后使用新版本标签，正式版还须调整基础版本号。
- 已有同名 Release 或草稿时不会覆盖。历史丢失的标签和草稿需单独核对原始提交与附件后恢复。

## 构建 ZIP

在仓库根目录使用 Windows PowerShell 5.1 或 PowerShell 7。计算版本需要 Node.js 22+ 和 Git，前端还需要 pnpm 9+，后端需要 .NET 11 SDK。

```powershell
.\Deploy\build.ps1
.\Deploy\build.ps1 -IncludeLinux
.\Deploy\build.ps1 -Component Frontend -SkipInstall
.\Deploy\build.ps1 -Component Backend -SkipRestore -OutputDirectory ".\artifacts\packages"
```

默认在 `Deploy/dist/` 生成 `nexttodo-v<软件版本>-<时间戳>-windows-x64.zip`。解压后，`version.json` 记录本次构建的完整软件版本，`manifest.env` 中的 `VERSION` 是软件版本，`BUILD_ID` 是构建时间戳。脚本只生成文件，不启动服务。

- `-IncludeLinux` 仅适用于 `-Component All`，共用一次前后端构建，额外生成同版本、同时间戳的 `*-linux-x64.zip`。Linux 包包含 systemd、Nginx 和 Compose 配置，省略 IIS 配置和 Windows 升级脚本。GitHub 发布时由 `package-release.ps1` 另行生成校验文件和清单。
- `-Component` 默认为 `All`。单组件包仅含所选组件及其配套文件、清单和本文档。
- `-Configuration` 控制后端发布配置，默认为 `Release`，可选 `Debug`。前端始终执行 Vite 生产构建。
- 仅在依赖已安装且锁文件未变化时使用 `-SkipInstall`，仅在 .NET 依赖已还原时使用 `-SkipRestore`。
- `-OutputDirectory` 的相对路径以调用目录为准。`-KeepStaging` 保留本次的 `staging-<时间戳>/` 目录。失败时中间文件会保留，便于排查。
- 每次构建使用新目录，无需确认清理旧目录。兼容 Nexus 的 `-NonInteractive` 参数。

## 本机一键升级

已部署到 `C:\tools\NextTodo` 且使用 Windows 服务 `NextTodo.Api` 时，在仓库根目录双击 `Upgrade.cmd`。脚本先调用 `Publish.ps1` 发布前后端，需要上文列出的构建环境。发布成功后同意管理员权限提示，即可使用本次生成的 `artifacts/publish/<时间戳>/` 升级。发布失败时不会停服或使用旧包。

网站升级成功后，`Upgrade.cmd` 会只读检查默认目录下的更新程序。找不到计划任务时会显示首次安装指引，任务未运行或状态异常时会给出提示。检查不会安装、启动或覆盖任务，也不改变网站升级的退出码。可在仓库根目录单独运行 `.\Deploy\install-update-worker.ps1 -CheckOnly`，无需重新发布网站。

直接运行 `Deploy/upgrade.ps1` 可跳过构建。默认按名称中的时间戳，从 `artifacts/publish/<时间戳>/` 和 `Deploy/dist/` 下的新旧两种 ZIP 包中选最新的一份。可先预览，或在管理员 PowerShell 中指定可信的发布目录或 ZIP。

```powershell
.\Deploy\upgrade.ps1 -WhatIf
.\Deploy\upgrade.ps1 -PackagePath ".\artifacts\publish\20261217-114408-635"
```

- 含后端时先停服，再备份 `backend` 和 `data`，包括本机的 `backend\data` 数据库及 `data\attachments` 附件。含前端时同时备份 `frontend`。仅升级前端且服务已运行时，后端保持运行。服务原先停止时也会备份后端和数据，升级后启动服务。
- 保留服务器的 `appsettings*.json`、两端的 `web.config`、`nssm.exe` 和日志。按文件覆盖，旧版多余文件不会自动删除。新版需要的配置变更请单独核对。
- 等待 `http://127.0.0.1:15180/api/health` 返回 `status=ok`，看到 `NextTodo upgrade succeeded.` 即完成。文件更新或健康检查失败时，脚本尝试恢复本次备份和原服务状态。升级期间请暂停写入，回退会把数据恢复到备份时点。
- 备份保存在 `C:\tools\NextTodo\backups\nexttodo-v<升级前后端版本>-<时间戳>.zip`，无法识别版本时沿用仅含时间戳的命名。每次压缩成功后，新旧命名的备份按时间合计保留最新 3 份，旧版目录备份不参与清理。回退时会将失败现场移入 `backups\failed-<时间戳>\`。请为临时副本和 ZIP 预留空间并限制备份访问权限。若数据库或附件改放在上述目录之外，须另行备份和恢复。

## 管理后台在线升级

管理后台的「系统更新」仅对 Root 开放，地址为 `/admin/updates`。若现有网站尚未支持 GitHub Releases，请先用 `Upgrade.cmd` 或通过校验的正式版 ZIP 手动升级一次。完整 ZIP 的 `Deploy` 目录包含安装和维护计划任务所需的脚本。请先对照 GitHub 上的 SHA256 校验 ZIP，再解压到独立目录。

### 从旧版源码更新程序迁移

确认任务空闲后暂停 `NextTodo Update Worker`，将可信版本的 `Deploy/update-worker.ps1` 和 `Deploy/upgrade.ps1` 复制到 `C:\tools\NextTodo\updater`，保留原有权限、`inbox` 和 `state.json`，再启动原任务。无需重新注册。原通道、自动更新开关和历史记录保留，旧的待升级提交会清空。原 `origin.txt`、`repository.git` 和 `version.cjs` 不再读取。若未准备好自动安装，请在迁移前先关闭自动更新。

### 一次性准备

1. 本方案沿用 `C:\tools\NextTodo`、`NextTodo.Api`、本机健康检查和上面的备份策略。使用 Windows PowerShell 5.1、ASP.NET Core 11 运行时和独立的非管理员批处理账号。允许访问 `api.github.com`、`github.com` 及 GitHub 发布附件下载域名。请为下载、解压和备份预留空间。部署机无需 Git、Node.js、pnpm 或 .NET SDK。
2. 管理员预建 `C:\tools\NextTodo\updater\inbox` 和 `C:\tools\NextTodo\backups`。更新账号需能在安装根目录创建和恢复目录，对 `backend`、`frontend`、`data`、`backups` 和 `updater` 有修改权限，并获授仅针对 `NextTodo.Api` 的查询、枚举依赖、停止和启动权限。脚本不会更改服务或目录的访问控制。更新程序通过 `-Delegated` 使用账号已获授权的权限，系统仍会检查实际访问权限。
3. API 服务请使用独立的低权限身份。对更新目录只授予它读取 `state.json`、`worker.lock` 和修改 `inbox` 的权限。不要让 Web 进程或其他普通用户修改更新脚本、状态、下载目录或备份。限制日志和备份的读取权限。
4. 在可信仓库或已校验的完整 ZIP 解压根目录，用管理员 Windows PowerShell 执行下列命令，输入上述专用账号的 Windows 凭据。安装脚本会复制两个 PowerShell 脚本，注册并启动开机任务 `NextTodo Update Worker`。账号凭据由 Windows 任务计划程序管理。不会自动安装新版本。

```powershell
.\Deploy\install-update-worker.ps1 -Credential (Get-Credential)
```

### 个人电脑可选用当前登录账号

若只需在登录期间运行，可用当前账号替代上面的专用账号。先按第 1 至 3 步准备网络及目录权限，无需配置批处理登录。请先限制 `updater` 的继承权限，避免其他普通用户修改任务脚本。然后在该账号的 Windows PowerShell 中运行以下命令，和第 4 步二选一。

```powershell
.\Deploy\install-update-worker.ps1 -CurrentUser
```

任务会立即启动，以后在该账号登录时以普通权限启动，无需保存密码。注销后或重启尚未登录时，页面会显示未连接。检查更新不需要停启服务，实际部署仍需第 2 步中的服务权限。管理员组成员在普通权限下也可能没有这些权限。不要勾选“使用最高权限运行”，更新程序会拒绝以管理员权限启动。

### 操作和排障

- `-CheckOnly` 检查任务状态、`state.json` 中的通道和 `worker.lock` 的独占锁。若任务正在运行且检查正常，页面仍提示未连接，请核对 API 的 `Updates:Directory`（默认是后端目录同级的 `updater`）和 API 服务账号对上述文件的读取权限。检查命令使用运行命令的账号，无法验证 API 账号的权限。

- 更新通道默认为正式版 `master`，可由 Root 切换为 Beta 版 `Dev`。切换会保存选择并重新检查所选分支，不会立即安装。已开启的每日自动更新会跟随新通道。若从旧版仅支持 Dev 的更新程序迁移，请先停止任务，替换安装目录中的更新脚本并重启任务。首次读取无通道信息的旧状态时会清空旧候选版本，默认选中正式版并关闭自动更新，请核对后再开启。
- 「检查更新」读取公开 GitHub Releases 元数据、标签和提交关系。正式版查询 Latest，Beta 仅选择非草稿的 Beta 预发布。手动安装要确认通道、提交和 ZIP 的 SHA256。若安装包变化，请重新确认。若版本更旧或发布提交不包含已安装的提交，会跳过升级。GitHub 匿名 API 有访问频率限制，遇到限流请稍后重试。
- 默认关闭自动更新。Root 确认开启后，更新程序在服务器本地时间每天 03:00 这一分钟检查一次。错过该分钟不补跑，更新程序离线时可在恢复后手动检查。关闭自动更新不影响手动操作。请为升级安排暂停写入的维护窗口，升级期间避免同时运行 `Upgrade.cmd`。服务重启时页面会重试，成功后重新加载页面以使用最新前端。
- 独立进程每 3 秒检查本地请求，超过 120 秒的请求会过期。只有检查或升级时才访问 GitHub。安装前核对 GitHub 提供的清单和 ZIP 摘要、包大小、通道、组件、版本、提交号及 DLL 产品版本。下载或校验失败不会停服。SHA256 验证完整性，发布权限仍需妥善保护。
- 通过校验后只调用已安装的 `upgrade.ps1`，不会执行 ZIP 中的脚本。更新程序自身不随网站升级，请按上述迁移步骤手动维护。网页显示最近 20 条升级或失败记录，详细输出见 `updater\worker.log`。部署失败或中断后先核实服务、数据和回滚状态。若要停用整个功能，禁用并停止计划任务即可。
- 要启用详细进度，更新网站后还需按上述迁移步骤同时替换 `update-worker.ps1` 和 `upgrade.ps1`。旧版 GitHub 更新程序仍显示检查、下载、校验和部署四个阶段。新版的百分比仅表示 ZIP 已下载的字节占比。服务停止期间页面会保留最后收到的进度并自动重连，可能跳过备份、安装等中间步骤。看到本次升级成功后页面会自动刷新。
- 在仓库执行 `.\Deploy\test-update-worker.ps1` 可离线验证调度、下载字节统计、版本确认和失败处理。该测试模拟远程访问和部署，只在临时目录读写状态。

## 部署后端

1. 在安装了 ASP.NET Core 11 运行时的 Windows x64 主机上解压。首次部署将包根目录的 `appsettings.Production.json.example` 复制为 `backend/appsettings.Production.json`，修改前端 HTTPS 来源、SQLite 和附件路径。为后端进程授予持久化目录读写权限。
2. 在服务环境中设置 `ASPNETCORE_ENVIRONMENT=Production` 和 `Jwt__SigningKey`。签名密钥应为独立生成的随机值，至少 32 个 UTF-8 字节。不要把密钥写入发布包。
3. 进入 `backend/`，执行 `dotnet NextTodo.Api.dll --urls http://127.0.0.1:15180`。如将后端单独托管在 IIS，安装 .NET 11 Hosting Bundle 并将后端站点绑定至相同地址。

升级前停止旧进程，同时备份数据库（含 WAL）和整个附件目录（含 `.nexttodo-store`）。沿用服务器上的生产配置和密钥。新版本首次启动可能升级数据库，回退时应配套恢复同一时点的备份。

## 部署前端

将 IIS HTTPS 站点根目录指向 `frontend/`，安装 URL Rewrite 2.0 和 Application Request Routing，启用 ARR 代理。包内 `web.config` 将 `/api` 及 OAuth 发现请求转发至 `http://127.0.0.1:15180`，其他非文件、非目录的路径回退到 `index.html`。若后端地址不同，请同步修改转发地址。代理请求体上限至少设为 11,000,000 字节，以支持附件上传。

## MCP 接入检查

MCP 与现有后端共用端口。包内 `frontend/web.config` 的 `NextTodo API` 规则已覆盖 `/api/mcp`。从旧版在线升级时会保留原有 `web.config`，请核对实际生效的规则。

**可选的 OAuth 浏览器授权**　为后端服务配置 `Mcp__PublicOrigin=https://todo.example.com` 并重启。使用前端的实际 HTTPS 来源，含非默认端口，不加路径和末尾斜杠。保留 Data Protection 密钥环，丢失密钥后客户端需要重新注册和授权。未配置公开来源时仍可使用个人访问令牌。

升级时将新版模板的 `NextTodo API` 匹配规则和 `Prevent framing MCP consent` 出站规则合并到现有配置，保留自定义转发目标和访问控制。通过公开域名逐项检查。

- `/.well-known/oauth-protected-resource/api/mcp` 和 `/.well-known/oauth-protected-resource` 应返回 JSON，`resource` 为完整的 HTTPS 服务地址，以 `/api/mcp` 结尾。
- `/.well-known/oauth-authorization-server` 应返回 JSON，`issuer` 与公开来源一致。`/api/mcp-oauth/` 下的接口走原 API 代理。保留后端的 401 响应及 `WWW-Authenticate` 头，避免 IIS 自定义错误页替换响应。
- `/mcp/authorize` 应返回前端页面。已有内容安全策略时，在该页面的策略中加入 `frame-ancestors 'none'`。用支持动态注册和 PKCE S256 的 MCP 客户端添加服务地址并发起登录，选择只读权限，验证后在「设置 → MCP 访问令牌」撤销该授权。

**个人访问令牌与代理检查**

1. 确认 IIS 将 `https://todo.example.com/api/mcp` 的请求按原路径转发给后端。换成实际域名，确保 API 规则先于网页回退规则执行。若客户端收到 HTML，检查是否回退到了 `index.html` 或被重定向到了登录页。
2. 检查 ARR 和上游网关是否保留 `Authorization`、`Accept`、`Content-Type` 和客户端传入的 `Origin`。允许流式响应，避免缓存或长时间缓冲该路径的响应。不要记录认证头或将令牌放入 URL。
3. 在「设置 → MCP 访问令牌」创建短期只读令牌。用支持 Streamable HTTP 的客户端连接设置页显示的地址，使用 Bearer 认证调用 `nexttodo_list_workspaces`。应只返回授权的工作区。测试结束后撤销测试令牌，再次调用应返回 HTTP 401。

若首次调用就返回 401，检查令牌是否有效及代理是否丢弃了认证头。若返回 403，检查维护状态和请求来源。客户端发送 `Origin` 时，该来源必须在后端 `Cors:AllowedOrigins` 中，仅添加可信来源。
