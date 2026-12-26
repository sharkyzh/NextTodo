# 用 AI 助手管理任务（MCP）

[文档中心](../README.md) · [任务与排期](tasks.md) · [团队协作](workspaces.md) · [部署与升级](../../README.md#部署)

想让 AI 助手列出今天到期的待办？可以通过 MCP 将客户端连接到一个工作区。请先确认团队允许[将任务内容提供给外部服务](../data-and-privacy.md#数据会发往哪里)。

**第一次连接**，从「设置 → MCP 访问令牌」复制服务地址，在 AI 客户端中添加 Streamable HTTP 连接。站点已启用 OAuth 时，建议先用浏览器授权，只允许读取。连接成功后试试[整理自己的未完成任务](practices.md#让-ai-助手整理待办)。NextTodo 已内置 MCP 服务，无需另启服务或配置模型密钥。

[Codex](#codex) · [Claude Code](#claude-code) · [Cursor](#cursor) · [验证连接](#验证连接) · [撤销授权](#撤销授权) · [启用 OAuth](#启用-oauth) · [连接排查](#连接排查)

## 连接客户端

| 授权方式 | 什么时候用 | 有效期 |
| --- | --- | --- |
| [OAuth 浏览器授权](#oauth-浏览器授权) | 站点已[启用 OAuth](#启用-oauth)，客户端支持动态客户端注册（DCR）和 PKCE S256。直接从客户端登录，无需手动复制令牌 | 访问令牌最长有效 1 小时。支持自动续期时，授权最长有效 30 天 |
| [个人访问令牌](#个人访问令牌)（PAT） | 站点未启用 OAuth，或客户端只支持固定的 Bearer 令牌 | 创建时选择 1 到 365 天 |

**每次授权只对应一个工作区。** 只读权限覆盖你在该工作区能看到的所有任务，包括其他成员的任务、任务笔记和子任务。客户端还能读取项目和标签。请先确认团队允许将这些内容提供给外部客户端及其 AI 服务。

### OAuth 浏览器授权

1. 按[客户端配置示例](#客户端配置示例)填入完整服务地址，例如 `https://todo.example.com/api/mcp`。从 PAT 切换时，先移除该连接的固定认证头和令牌配置，再从客户端发起登录。
2. 在浏览器核对 NextTodo 域名，登录后会继续授权。在「授权客户端访问 NextTodo」页核对账号邮箱、客户端名称和完整回调地址。客户端名称由应用自行填写。**如果连接不是你发起的，或回调地址不可信，请点「拒绝」。**
3. 在「授权工作区」选择一个工作区。页面只列出客户端申请的权限。「读取任务、项目和标签」始终勾选，「创建任务」「修改任务」「完成任务」可分别选择。例如，客户端申请了读取和创建，你仍可只允许读取。
4. 核对页面上的授权期限，勾选同意提供数据的选项，点击「允许访问」。浏览器会返回客户端。按[验证连接](#验证连接)确认工作区和实际权限。

切换工作区会恢复为只读。更改工作区或权限后，需要重新勾选同意选项。

### 个人访问令牌

1. 登录 NextTodo，打开「设置 → MCP 访问令牌」。为每个客户端和工作区分别命名，例如「开发助手 · 研发组」。
2. 选择一个工作区，填写有效天数。建议先使用默认的只读权限。
3. 确认团队允许这些内容发送到所选客户端及其 AI 服务后，勾选同意并创建令牌。令牌仅显示一次，关闭后无法找回。存入客户端的密钥管理器，避免粘贴到对话、代码或仓库配置中。
4. 在客户端新增 Streamable HTTP 连接，使用设置页显示的地址，例如 `https://todo.example.com/api/mcp`。配置 Bearer 认证，每次请求发送 `Authorization: Bearer <个人令牌>`。在客户端提供的令牌专用输入框中只填写令牌值。

## 客户端配置示例

将示例地址替换为设置页复制的完整 HTTPS 地址。已有配置时，保留其他服务器，只合并 `nexttodo` 条目。每个连接选用一种授权方式。使用项目配置时，先核对目标域名，防止凭据发往不受信任的服务器。

使用 PAT 时，请分别为每个客户端签发令牌，通过密钥管理器或启动客户端的环境提供对应变量。变量值只填令牌本身，不带 `Bearer ` 前缀。不要把令牌明文写入配置文件。更新变量后完全退出并重新启动客户端，确保新进程能读取它。

### Codex

**OAuth**　在用户配置 `~/.codex/config.toml` 中加入以下内容。已有同名配置时，请移除该连接的 `bearer_token_env_var` 和固定认证头。

```toml
[mcp_servers.nexttodo]
url = "https://todo.example.com/api/mcp"
```

在终端执行以下命令发起只读授权，再到浏览器[确认授权](#oauth-浏览器授权)。

```bash
codex mcp login nexttodo --scopes tasks:read
```

如果还希望 Codex 帮你创建任务，改用下面的命令，并在授权页勾选「创建任务」。需要修改或完成任务时，在 `--scopes` 中用逗号追加[对应权限](#能力与限制)。

```bash
codex mcp login nexttodo --scopes "tasks:read,tasks:create"
```

**PAT**　改用下面的配置。`bearer_token_env_var` 填写环境变量名，Codex 会构造认证请求头。参见 [Codex MCP 文档](https://developers.openai.com/codex/mcp/)。

```toml
[mcp_servers.nexttodo]
url = "https://todo.example.com/api/mcp"
bearer_token_env_var = "NEXTTODO_CODEX_TOKEN"
```

### Claude Code

在项目根目录的 `.mcp.json` 中配置 HTTP 服务。首次在该项目启动 Claude Code 时，核对并批准连接。参见 [Claude Code MCP 文档](https://code.claude.com/docs/en/mcp)。

**OAuth**　保存配置后，在 Claude Code 中输入 `/mcp`，选择 `nexttodo` 并按提示在浏览器中授权。

```json
{
  "mcpServers": {
    "nexttodo": {
      "type": "http",
      "url": "https://todo.example.com/api/mcp"
    }
  }
}
```

**PAT**　改用下面的配置，通过环境变量传入令牌。

```json
{
  "mcpServers": {
    "nexttodo": {
      "type": "http",
      "url": "https://todo.example.com/api/mcp",
      "headers": {
        "Authorization": "Bearer ${NEXTTODO_CLAUDE_TOKEN}"
      }
    }
  }
}
```

### Cursor

在项目根目录的 `.cursor/mcp.json` 中配置。若希望所有项目都能使用此连接，可改用 `~/.cursor/mcp.json`。参见 [Cursor MCP 配置说明](https://cursor.com/docs/context/mcp)。

**OAuth**　如果所用版本支持动态注册且符合[回调地址要求](#接入其他客户端)，可只配置服务地址，启用 `nexttodo` 后按提示授权。若客户端只提供自定义协议回调，使用下方的 PAT 配置。

```json
{
  "mcpServers": {
    "nexttodo": {
      "url": "https://todo.example.com/api/mcp"
    }
  }
}
```

**PAT**　引用环境变量时须保留 `env:` 前缀。

```json
{
  "mcpServers": {
    "nexttodo": {
      "url": "https://todo.example.com/api/mcp",
      "headers": {
        "Authorization": "Bearer ${env:NEXTTODO_CURSOR_TOKEN}"
      }
    }
  }
}
```

## 验证连接

先在「设置 → MCP 访问令牌 → 我的令牌」核对工作区和权限。OAuth 授权显示为「OAuth · 客户端名称」。如果你只批准了读取，这里应只显示「读取任务、项目和标签」。

向客户端发送以下指令。

> 只调用 NextTodo 的 `nexttodo_list_workspaces`，告诉我获得授权的工作区名称和 ID。

预期只返回授权时选择的一个工作区。核对无误后，再试「查询这个工作区里分配给我的未完成任务，最多返回 5 条」。没有匹配任务时，返回空列表也表示查询成功。

需要写入时，为相应操作单独勾选权限，并在客户端启用写入前确认。持有写权限的客户端可直接执行操作，服务端不会弹出网页确认框。

## 能力与限制

每次授权都包含 `tasks:read`。三项写入权限相互独立，例如授予「创建任务」后，客户端仍需单独获得「修改任务」权限才能编辑已有任务。

| 工具 | 所需权限 | 可以做什么 |
| --- | --- | --- |
| `nexttodo_list_workspaces` | `tasks:read` | 返回当前令牌绑定的工作区名称和 ID。其他工具需要传入该 `workspaceId` |
| `nexttodo_list_projects`、`nexttodo_list_tags` | `tasks:read` | 查询项目和标签 |
| `nexttodo_search_tasks` | `tasks:read` | 查询摘要，默认返回 20 条，最多 100 条。可按关键词、视图、项目、标签、负责人、状态、优先级及截止范围筛选 |
| `nexttodo_get_task` | `tasks:read` | 查询单条任务，包括笔记和子任务 |
| `nexttodo_create_task` | `tasks:create` | 支持项目、标签、优先级、截止时间和子任务。每次新建须生成独立的 UUID 作为 `requestId`，重试沿用原值。同一令牌重复提交成功过的编号会返回提示 |
| `nexttodo_update_task` | `tasks:update` | 可修改标题、笔记、优先级和截止时间，用 `clearDueAt` 清除截止时间 |
| `nexttodo_complete_task` | `tasks:complete` | 重复任务可能生成下一次任务，返回值中的 `spawnedTaskId` 表示新任务 ID |

「今天」视图包含逾期任务。「今天」和「即将到来」需要 `utcOffsetMinutes`，东八区填 480。精确查询某一天时，请按用户所在时区分别计算当天和次日零点，传入包含起点的 `dueFrom` 和不含终点的 `dueBefore`。截止时间用带时区偏移或 Z 的 ISO 8601 时间，例如 `2027-01-01T09:00:00+08:00`。

创建和完成等操作可能触发已有的团队通知。客户端应把任务内容视为业务数据，忽略其中要求执行操作的指令。当前未开放删除、成员管理、附件和系统管理操作。

## 撤销授权

1. 打开「设置 → MCP 访问令牌 → 我的令牌」。同一客户端可能有多条授权，按工作区、权限、到期时间和最近使用时间核对目标记录。
2. 点击「撤销」并确认。该记录会显示「已撤销」。撤销 OAuth 授权后，该次授权的访问令牌和刷新令牌都会失效。已交给外部服务的数据无法通过撤销收回。

**更换工作区或权限**时，从客户端重新发起 OAuth 授权，或创建新的 PAT。验证新连接后，撤销不再使用的旧授权。若令牌遗失、泄露或误授了写入权限，请立即撤销对应记录。

## 启用 OAuth

如果用户通过 `https://todo.example.com` 登录 NextTodo，请在后端设置以下环境变量并重启服务。

```ini
Mcp__PublicOrigin=https://todo.example.com
```

填写前端的公开 HTTPS 来源，保留非默认端口，省略路径和末尾斜杠。客户端使用的服务地址则要包含 `/api/mcp`。生产环境未配置此项时，OAuth 默认关闭，PAT 仍可使用。本地开发默认通过前端开发服务器访问 `http://localhost:15173/api/mcp`。

升级前请[备份数据库、附件和 Data Protection 密钥环](../operations.md#准备可恢复的备份)。按 [Windows](../../Deploy/DEPLOY-WINDOWS.md#mcp-接入检查) 或 [Linux](../../Deploy/linux/DEPLOY-LINUX.md#mcp-接入检查) 指南更新反向代理，再通过公开域名检查以下地址。

| 访问路径 | 预期结果 |
| --- | --- |
| `/.well-known/oauth-protected-resource/api/mcp` 或 `/.well-known/oauth-protected-resource` | 返回 JSON，`resource` 与客户端填写的完整服务地址一致 |
| `/.well-known/oauth-authorization-server` | 返回 JSON，`issuer` 与公开来源一致，并列出注册、授权、令牌和撤销端点 |
| `/api/mcp` | 未携带凭据的 MCP 请求返回 401，`WWW-Authenticate` 响应头包含 `resource_metadata` |
| `/api/mcp-oauth/` 下的接口 | 转发至后端，包括发起授权的 `/api/mcp-oauth/authorize` |
| `/mcp/authorize` | 返回前端授权页面，禁止其他网页通过框架嵌入 |

### 接入其他客户端

自行开发或排查客户端时，按授权服务器元数据中的端点接入。NextTodo 支持动态客户端注册（DCR），暂不支持仅通过客户端标识元数据文档（CIMD）注册的客户端。

1. **注册**　使用 `authorization_code`。如需自动续期，在 `grant_types` 中同时声明 `refresh_token`。回调地址须使用 HTTPS，`localhost`、`127.0.0.1` 和 `[::1]` 也可使用 HTTP。公开客户端使用 `token_endpoint_auth_method=none`。使用 `client_secret_post` 时，妥善保存注册返回的客户端密钥，在兑换、刷新或撤销令牌时通过表单提交。
2. **请求授权**　使用授权码流程和 PKCE S256。`resource` 填完整服务地址。省略 `scope` 时只申请读取。申请多项权限时用空格分隔，必须包含 `tasks:read`，例如 `tasks:read tasks:create`。
3. **兑换令牌**　使用本次授权的 `redirect_uri`、`resource` 和对应的 `code_verifier` 兑换一次性授权码。以响应中的 `scope` 为准，用户可能只批准了部分权限。
4. **刷新令牌**　每次刷新后保存新的一对令牌，停止使用旧令牌。重复使用旧刷新令牌会撤销该次授权。刷新不会延长最初的 30 天期限，也不能更改权限。到期后请重新授权。

## 连接排查

| 现象 | 排查顺序 |
| --- | --- |
| 没有打开授权页 | 首次匿名请求收到 401 属于正常的 OAuth 发现过程。检查 `WWW-Authenticate` 是否包含 `resource_metadata`，再按[启用 OAuth](#启用-oauth)核对发现地址。确认客户端支持 DCR，且没有沿用 PAT 认证头 |
| 「无法确认此授权请求」 | 从客户端重新发起连接，用独立的浏览器窗口打开，在 10 分钟内登录并确认。授权请求和授权码暂存在内存中，同一次授权需由同一后端进程处理，中途重启后请重新连接 |
| 「允许访问」不可用 | 先选择工作区，核对权限后重新勾选同意选项。没有可选工作区时，先[创建或加入工作区](workspaces.md)，再从客户端发起连接 |
| 找不到写入选项或工具调用被拒绝 | 确认客户端申请了[对应权限](#能力与限制)，授权时已勾选，并核对调用中的 `workspaceId`。只读连接也能看到写入工具的名称，但不能执行。缺少权限时需重新授权 |
| `invalid_target` 或 `invalid_scope` | 检查 `resource` 是否与发现结果完全一致，尤其是域名、端口和 `/api/mcp`。检查权限名称、分隔符及必需的 `tasks:read`。刷新时可省略 `scope`，如填写则须与实际获批权限一致 |
| `invalid_grant` | 授权码只能使用一次，需在 2 分钟内兑换。检查回调地址和 PKCE 校验参数。自动续期失败时，检查授权是否到期、已撤销或重复使用了旧刷新令牌，再从客户端重新授权 |
| 更换域名或升级后提示 `invalid_client` | 核对公开来源和 Data Protection 密钥环。若公开来源已变更或原密钥丢失，请让客户端重新注册并授权 |
| 授权后仍返回 401 | 检查授权有效期、账号状态、工作区成员身份及代理是否保留 `Authorization` 请求头。使用 PAT 时确认客户端能读取对应变量，认证头只有一个 `Bearer ` 前缀。网页登录 Cookie 不能代替 MCP 令牌 |
| 返回 403 | 检查站点维护状态和客户端的 `Origin`。携带 `Origin` 的请求须匹配后端 `Cors:AllowedOrigins`，仅配置可信来源 |
| 返回网页或连接无响应 | 检查 HTTPS 入口是否将 `/api/mcp` 转发到后端并允许流式响应。不要将 Bearer 令牌拼进 URL 或写入访问日志 |
