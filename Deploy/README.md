# NextTodo Windows 打包与部署

## 构建 ZIP

在仓库根目录使用 Windows PowerShell 5.1 或 PowerShell 7。前端需要 Node.js 22+ 和 pnpm 9+，后端需要 .NET 11 SDK。

```powershell
.\Deploy\build.ps1
.\Deploy\build.ps1 -Component Frontend -SkipInstall
.\Deploy\build.ps1 -Component Backend -SkipRestore -OutputDirectory ".\artifacts\packages"
```

默认在 `Deploy/dist/` 生成 `nexttodo-<时间戳>-windows-x64.zip`。解压后查看 `manifest.env` 确认构建时间、组件和配置。脚本只生成文件，不启动服务。

- `-Component` 默认为 `All`。单组件包仅含所选组件及其配套文件、清单和本文档。
- `-Configuration` 控制后端发布配置，默认为 `Release`，可选 `Debug`。前端始终执行 Vite 生产构建。
- 仅在依赖已安装且锁文件未变化时使用 `-SkipInstall`，仅在 .NET 依赖已还原时使用 `-SkipRestore`。
- `-OutputDirectory` 的相对路径以调用目录为准。`-KeepStaging` 保留本次的 `staging-<时间戳>/` 目录。失败时中间文件会保留，便于排查。
- 每次构建使用新目录，无需确认清理旧目录。兼容 Nexus 的 `-NonInteractive` 参数。

## 本机一键升级

已部署到 `C:\tools\NextTodo` 且使用 Windows 服务 `NextTodo.Api` 时，在仓库根目录双击 `Upgrade.cmd`。脚本先调用 `Publish.ps1` 发布前后端，需要上文列出的构建环境。发布成功后同意管理员权限提示，即可使用本次生成的 `artifacts/publish/<时间戳>/` 升级。发布失败时不会停服或使用旧包。

直接运行 `Deploy/upgrade.ps1` 可跳过构建。默认按名称中的时间戳，从 `artifacts/publish/<时间戳>/` 和 `Deploy/dist/nexttodo-<时间戳>-windows-x64.zip` 中选最新的一份。可先预览，或在管理员 PowerShell 中指定可信的发布目录或 ZIP。

```powershell
.\Deploy\upgrade.ps1 -WhatIf
.\Deploy\upgrade.ps1 -PackagePath ".\artifacts\publish\20261217-114408-635"
```

- 含后端时先停服，再备份 `backend` 和 `data`，包括本机的 `backend\data` 数据库及 `data\attachments` 附件。含前端时同时备份 `frontend`。仅升级前端且服务已运行时，后端保持运行。服务原先停止时也会备份后端和数据，升级后启动服务。
- 保留服务器的 `appsettings*.json`、两端的 `web.config`、`nssm.exe` 和日志。按文件覆盖，旧版多余文件不会自动删除。新版需要的配置变更请单独核对。
- 等待 `http://127.0.0.1:15180/api/health` 返回 `status=ok`，看到 `NextTodo upgrade succeeded.` 即完成。文件更新或健康检查失败时，脚本尝试恢复本次备份和原服务状态。升级期间请暂停写入，回退会把数据恢复到备份时点。
- 备份保存在 `C:\tools\NextTodo\backups\nexttodo-<时间戳>.zip`。每次压缩成功后，所有组件合计保留最新 3 份，旧版目录备份不参与清理。回退时会将失败现场移入 `backups\failed-<时间戳>\`。请为临时副本和 ZIP 预留空间并限制备份访问权限。若数据库或附件改放在上述目录之外，须另行备份和恢复。

## 部署后端

1. 在安装了 ASP.NET Core 11 运行时的 Windows x64 主机上解压。首次部署将包根目录的 `appsettings.Production.json.example` 复制为 `backend/appsettings.Production.json`，修改前端 HTTPS 来源、SQLite 和附件路径。为后端进程授予持久化目录读写权限。
2. 在服务环境中设置 `ASPNETCORE_ENVIRONMENT=Production` 和 `Jwt__SigningKey`。签名密钥应为独立生成的随机值，至少 32 个 UTF-8 字节。不要把密钥写入发布包。
3. 进入 `backend/`，执行 `dotnet NextTodo.Api.dll --urls http://127.0.0.1:15180`。如将后端单独托管在 IIS，安装 .NET 11 Hosting Bundle 并将后端站点绑定至相同地址。

升级前停止旧进程，同时备份数据库（含 WAL）和整个附件目录（含 `.nexttodo-store`）。沿用服务器上的生产配置和密钥。新版本首次启动可能升级数据库，回退时应配套恢复同一时点的备份。

## 部署前端

将 IIS HTTPS 站点根目录指向 `frontend/`，安装 URL Rewrite 和 Application Request Routing，启用 ARR 代理。包内 `web.config` 将 `/api` 请求转发至 `http://127.0.0.1:15180`，其他非文件、非目录的路径回退到 `index.html`。若后端地址不同，请同步修改转发地址。代理请求体上限至少设为 11,000,000 字节，以支持附件上传。
