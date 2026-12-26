# 生产环境配置

[文档中心](README.md) · [Windows 安装](../Deploy/DEPLOY-WINDOWS.md) · [Linux 安装](../Deploy/linux/DEPLOY-LINUX.md) · [备份与恢复](operations.md)

本文供部署人员核对后端实际生效的配置。新站点先完成对应平台的安装。已有站点请保留原路径、配置和密钥，切勿用示例文件覆盖生产配置。以下使用环境变量名，配置文件中用嵌套的节和键表示。修改进程环境后重启对应服务，使用容器时按部署手册重新创建容器。

## 首次部署检查

| 设置 | 要求与验证 |
| --- | --- |
| `ASPNETCORE_ENVIRONMENT`、`Seed__EnableDemoData` | 使用 `Production`，关闭演示数据（`false`）。只让安装人员访问新站点 |
| `Jwt__SigningKey` | 使用单独生成的至少 32 字节随机密钥，安全保存到服务环境并备份。不要使用开发密钥 |
| `Cors__AllowedOrigins__0` | 填写浏览器实际访问的 HTTPS 来源，如 `https://todo.example.com`，包含非默认端口，去掉路径和末尾斜杠。生产登录需要 HTTPS |
| `ConnectionStrings__Default`、`Attachments__RootPath` | 分别指向持久化 SQLite 数据库和附件目录。新 Windows 示例使用 `C:/tools/NextTodo/data/nexttodo.db` 和 `C:/tools/NextTodo/data/attachments`。Linux 采用 [Linux 手册](../Deploy/linux/DEPLOY-LINUX.md#首次安装)中的路径 |
| 数据保护密钥 | 在实际服务账号下确认 Data Protection 密钥环可持久保存并解密。升级时一并保留应用标识和密钥环，避免已保存的推送等凭据失效 |
| 反向代理 | 网站根目录仅发布前端。转发 `/api`，前端路由回退到 `index.html`。刷新 `/admin` 后应能正常显示，`/api/health` 应返回 JSON |

## 系统管理中心

**新安装**　首次创建磁盘数据库时，后端会为内置系统管理员 `admin` 生成一次性初始化码，无需开放注册、启用演示数据或配置邮件。完成设置和登录验收前，请保持站点隔离。

1. 在服务器本机找到实际 SQLite 文件，在其完整路径后追加 `.admin-init.txt`。例如，`site.db` 对应同目录下的 `site.db.admin-init.txt`。只允许后端服务和获授权的管理人员读取，切勿放入网站目录、日志或代码仓库。
2. 通过 HTTPS 打开登录页，选择「重置密码」→「首次设置管理员密码」。填写 8–128 个字符的新密码和文件中的 32 位十六进制管理员初始化码，点击「首次设置管理员密码」。密码不能与初始化码相同，大小写变化也视为相同。
3. 成功后用 `admin` 和新密码登录，访问 `/admin` 核对注册和邀请策略。初始化码随首次设置成功立即失效，后端会尝试移除内容未变的原文件。若仍有副本，请按敏感凭据处理。

| 安装方式 | 默认初始化文件 | 读取权限 |
| --- | --- | --- |
| [Windows](../Deploy/DEPLOY-WINDOWS.md#首次登录与验收) | `C:\tools\NextTodo\data\nexttodo.db.admin-init.txt` | 继承数据目录的访问控制列表，启动前检查继承权限 |
| [Linux 或 Docker Compose](../Deploy/linux/DEPLOY-LINUX.md#首次登录与验收) | `/var/lib/nexttodo/nexttodo.db.admin-init.txt` | 按 `0600` 创建。容器部署时核对宿主机的挂载目录和用户映射 |

**初始化码未使用时不按时间过期，重启不会重发。** 移走文件也不会撤销已发出的码。若首次建库遇到同名文件，后端会停止，先核对数据库路径和文件归属，再将冲突文件安全移至受限位置后重试。若初始化码已丢失，先核对路径、服务身份和受保护的副本。无法找回时请保持站点隔离，保留原有数据并联系部署负责人，勿通过删库重建或邮件重置处理。

**已有站点**　继续使用原有账号和密码。升级不会补建内置账号、重发初始化码或重置密码。旧版站点仍在使用初始密码时，请先限制访问，登录后立即在个人设置中改密。需要指定其他系统管理员时，先核对目标账号身份和权限。

使用现有账号的 GUID 设置后端环境变量 `SystemAdmin__UserIds__0`，多个管理员依次使用 `__1`、`__2`。也可在 `appsettings.Production.json` 的 `SystemAdmin.UserIds` 数组中填写。登录后可从同源 `GET /api/auth/me` 的 `user.id` 获取本人的 GUID。修改管理员配置后重启后端，刷新页面，从个人菜单进入「系统管理」或访问 `/admin`。静态站点需要将该路径回退到 `index.html`。

系统角色和工作区角色独立。系统管理员、运营管理员和审计员的权限，以及审核、密码重置和团队管理流程，见[系统管理指南](guide/administration.md)。

## 注册模式与审核

注册需要邮箱、用户名、显示名称和密码。用户名全站唯一，英文字母不区分大小写，长度为 2–32 个字符，可用常用汉字、英文字母、数字、下划线和短横线。`admin` 为保留名。显示名称可重复，修改显示名称不影响登录。邮件重置密码仍需使用邮箱。

首次保存后台配置前，`Registration__Mode` 可选 `Open`（默认）、`InviteOnly` 和 `Disabled`，`Registration__ReviewRequired` 默认为 `true`。也可以在后端配置文件的 `Registration` 节设置。无效模式会阻止后端启动。后台保存后，数据库中的策略优先生效，无需重启。各模式下的加入方式及审核流程见[选择注册方式](guide/administration.md#选择注册方式)。

## 配额、邀请与通知

- 团队名额、邀请码及附件上限见[管理团队与配额](guide/administration.md#管理团队与配额)。附件备份和反向代理要求见[附件目录和备份](#附件目录和备份)。
- 邮件服务可通过 `Smtp__Host`、`Smtp__Port`（默认 587）、`Smtp__From` 及可选的 `Smtp__User`、`Smtp__Password` 配置。服务器须支持 STARTTLS。审核邮件、密码重置和任务提醒的启用方式见[邮件与通知](guide/administration.md#配置邮件与通知)。
- 可将 `SystemAdmin__BackupMarker` 指向外部备份任务成功后才会更新的标记文件。「维护与诊断」以文件修改时间显示最近备份时间，未设置时不推断备份状态。

## 第三方推送

| 角色 | 操作入口 | 配置范围 |
| --- | --- | --- |
| 系统管理员 | 系统管理 → 系统设置 → 服务配置 → 通知服务 | [全站私聊应用与连接测试](guide/notifications.md#启用全站私聊应用) |
| 工作区管理员 | 团队设置 → 团队推送 | [群机器人、项目范围和事件订阅](guide/notifications.md#配置团队群推送) · [出站 Webhook、签名和内网配置](guide/notifications.md#配置团队-webhook) |
| 每位成员 | 设置 → 通知提醒 → 个人推送 | [验证本人账号和设置接收偏好](guide/notifications.md#绑定个人账号) |

个人绑定按工作区保存。现有手动 Telegram 私聊和旧版群机器人可继续使用。更换个人接收目标需要完成私聊验证，操作前请查看[旧版渠道迁移说明](guide/notifications.md#迁移旧版渠道)。

## 可选集成

如需[启用 MCP 的 OAuth 浏览器授权](guide/mcp.md#启用-oauth)，设置 `Mcp__PublicOrigin=https://your-domain.example` 并重启后端。填写用户访问的前端站点来源，不加 `/api/mcp`。按 [Windows](../Deploy/DEPLOY-WINDOWS.md#mcp-接入检查) 或 [Linux](../Deploy/linux/DEPLOY-LINUX.md#mcp-接入检查) 指南更新 OAuth 发现路径的代理规则。未配置时生产环境仍可使用个人访问令牌。

群通知、Webhook 和 AI 客户端的外发内容见[数据与隐私](data-and-privacy.md#数据会发往哪里)。使用内网 Webhook 时，单独核对[接收地址许可范围](guide/notifications.md#允许内网接收端)。

## 附件目录和备份

附件默认保存在后端内容根目录下的 `data/attachments/`，按 UTC 上传日期分目录。SQLite 保存附件信息和相对路径。生产环境可用 `Attachments__RootPath` 指向发布目录之外的持久化目录。相对路径以应用内容根为基准。每个数据库使用独立的附件目录，并授予后端进程读写权限。

如果 `/api` 经过反向代理，请将请求体上限设为至少 11,000,000 字节，以容纳 10 MB 的文件和 multipart 表单数据。

备份和恢复时使用同一时点的 SQLite 数据库和整个附件目录。可先停止后端再复制，或对两者取一致的存储快照。若使用文件复制，数据库旁仍存在的 SQLite WAL 文件也应随库保留。

附件目录下的 `.nexttodo-store` 保存数据库对应的标识，备份时需包含此文件。标识不匹配，或首次绑定时已有受管文件却找不到任何对应记录，后端会停止启动。请核对两个路径并恢复配套备份，保留原标识文件。

当数据库中仍有附件记录时，启动检查会将未被引用的受管文件移入 `.quarantine/<UTC 时间戳>/`，保留原相对路径。隔离满 7 天后，后续启动检查才会删除仍无引用的文件。附件记录为空时跳过隔离和删除。
