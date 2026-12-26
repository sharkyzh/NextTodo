# NextTodo 在 Linux x64 上部署

使用 GitHub Release 的 `*-linux-x64.zip` 和同名 `.sha256`。选择 **systemd + Nginx** 或 **Docker Compose** 其中一种方式。两者使用相同的前后端文件，都需要 HTTPS 入口。首次部署时先限制外部访问，登录内置账号 `admin` 并修改初始密码后再开放站点。

## 首次安装

下文以具有管理权限的 shell 为例。从只包含本次 Linux ZIP 和校验文件的下载目录开始。先核对 Release 来源和版本，确保安装目录、配置和数据目录尚未使用。已有站点请直接看文末升级步骤。

```sh
(
  set -eu
  umask 022
  sha256sum -c nexttodo-*-linux-x64.zip.sha256
  install -d -m 0755 /opt/nexttodo
  mkdir /opt/nexttodo/app
  unzip nexttodo-*-linux-x64.zip -d /opt/nexttodo/app
  install -d -m 0700 /etc/nexttodo
)
```

校验失败时停止安装。将下列命令中的域名改为实际 HTTPS 来源，包含非默认端口，不加末尾斜杠。只在首次安装时生成密钥，已有配置请保留。不要把此文件放入网站目录或提交到仓库。

```sh
(
  set -euC
  umask 077
  key=$(openssl rand -hex 32)
  cat > /etc/nexttodo/nexttodo.env <<EOF
Jwt__SigningKey=$key
Cors__AllowedOrigins__0=https://todo.example.com
ConnectionStrings__Default=Data Source=/var/lib/nexttodo/nexttodo.db
Attachments__RootPath=/var/lib/nexttodo/attachments
Seed__EnableDemoData=false
EOF
)
```

## 方式一 · systemd + Nginx

适用于使用 glibc 的 x86-64 Linux。安装 ASP.NET Core 11 运行时和 Nginx。用 `dotnet --list-runtimes` 确认存在 `Microsoft.AspNetCore.App 11.x`。若 `command -v dotnet` 的结果不同，请调整服务文件的 `ExecStart`。以下命令创建专用账号，systemd 会准备持久化目录 `/var/lib/nexttodo`。

```sh
cd /opt/nexttodo/app
useradd --system --user-group --home-dir /var/lib/nexttodo --no-create-home --shell /usr/sbin/nologin nexttodo
install -m 0644 nexttodo.service /etc/systemd/system/nexttodo.service
systemctl daemon-reload
systemctl enable --now nexttodo
curl -fsS --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:15180/api/health
```

在域名对应的 Nginx HTTPS `server` 块内加入以下内容。移除该站点与之冲突的默认 `location /`。前端目录须允许 Nginx 读取，禁止将包根目录设为网站根目录。

```nginx
set $nexttodo_api 127.0.0.1:15180;
include /opt/nexttodo/app/site.inc;
```

执行 `nginx -t && systemctl reload nginx`。后端日志可用 `journalctl -u nexttodo -n 100` 查看。

## 方式二 · Docker Compose

需要 Linux x64、Docker Engine 和 Compose v2 或更高版本。使用包内的 `compose.yaml`，主机无需安装 .NET。API 使用官方 ASP.NET 11 镜像的非特权账号 `app`，默认 UID/GID 为 1654。若使用 rootless Docker 或用户映射，请按映射后的宿主机 ID 授予数据目录读写权限。

```sh
cd /opt/nexttodo/app
docker compose pull
install -d -m 0700 -o 1654 -g 1654 /var/lib/nexttodo
docker compose config --quiet
docker compose up -d
curl -fsS --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:15181/api/health
```

容器内的 Nginx 同时处理前端和 API，宿主机只在 `127.0.0.1:15181` 提供 HTTP。将现有 HTTPS 入口转发到该地址。使用宿主机 Nginx 时，在域名对应的 HTTPS `server` 块内配置如下，验证配置后重载。

```nginx
client_max_body_size 12m;
location / {
    proxy_set_header Host $http_host;
    proxy_pass http://127.0.0.1:15181;
}
```

用 `docker compose logs --tail=100` 排查启动问题。环境文件含密钥，避免公开 `docker compose config` 的完整输出。

## MCP 接入检查

MCP 使用现有 HTTPS 入口的 `/api/mcp`，无需另开端口。systemd 部署由宿主机 Nginx 的 `site.inc` 转发。Compose 部署还要检查宿主机 HTTPS 入口和容器内 Nginx 两层代理，容器读取挂载的 `site.inc`。

包内 `site.inc` 的 API 规则已覆盖该路径。请保留原路径、`Authorization`、`Accept`、`Content-Type` 和客户端传入的 `Origin`。禁止缓存授权响应、记录认证头或在 URL 中传递令牌。

**可选的 OAuth 浏览器授权**　将 `Mcp__PublicOrigin=https://todo.example.com` 加入 `/etc/nexttodo/nexttodo.env`。使用前端的实际 HTTPS 来源，含非默认端口，不加路径和末尾斜杠。重启 systemd 服务，或在包目录执行 `docker compose up -d` 使配置生效。保留 Data Protection 密钥环，丢失密钥后客户端需要重新注册和授权。未配置公开来源时仍可使用个人访问令牌。

- 通过公开域名访问 `/.well-known/oauth-protected-resource/api/mcp` 和 `/.well-known/oauth-protected-resource`，确认返回 JSON，`resource` 为完整的 HTTPS 服务地址，以 `/api/mcp` 结尾。访问 `/.well-known/oauth-authorization-server`，确认 `issuer` 与公开来源一致。检查外层代理的隐藏目录拦截规则，只放行这三条发现路径，保留原有的证书验证规则。
- `/api/mcp-oauth/` 下的接口走原 API 代理。保留 401 响应中的 `WWW-Authenticate`。`/mcp/authorize` 应返回前端页面并包含 `Content-Security-Policy: frame-ancestors 'none'`。该位置单独设置了响应头，若上级配置了其他 `add_header`，请核对并保留原有安全响应头。
- 用支持动态注册和 PKCE S256 的 MCP 客户端添加服务地址并发起登录，选择只读权限，验证后在「设置 → MCP 访问令牌」撤销该授权。

**个人访问令牌与代理检查**

若代理覆盖了认证头或流式响应迟迟不返回，可在出现问题的 Nginx `server` 块内仅为 MCP 添加以下规则。精确匹配会优先于原有的 API 规则，请同步保留原规则中的访问控制。以下示例适用于已定义 `$nexttodo_api` 的 `site.inc`。若用于 Compose 外层 HTTPS 入口，将转发指令改为 `proxy_pass http://127.0.0.1:15181;`。

```nginx
location = /api/mcp {
    proxy_pass http://$nexttodo_api;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header Authorization $http_authorization;
    proxy_buffering off;
    proxy_cache off;
}
```

修改后在对应的 Nginx 实例执行 `nginx -t`，检查通过再重载。使用 Compose 时，注意升级包会替换应用目录中的 `site.inc`，升级后需核对自定义规则。

1. 在「设置 → MCP 访问令牌」创建短期只读令牌。通过 Streamable HTTP 客户端连接设置页的 HTTPS 地址，使用 Bearer 认证调用 `nexttodo_list_workspaces`，应只返回授权的工作区。
2. 若首次调用就返回 401，检查令牌和各层认证头转发。若返回 403，检查维护状态及客户端发送的 `Origin` 是否在 `Cors:AllowedOrigins` 的可信来源中。
3. 验证后撤销测试令牌，再次调用应返回 HTTP 401。

## 验收、升级与回退

- 访问 `https://todo.example.com/api/health`，核对状态和包内 `version.json` 的版本。通过 HTTPS 登录，刷新 `/admin`，确认可以上传和下载附件。生产登录 Cookie 要求 HTTPS。
- Linux 使用手动升级，系统更新页的 Windows 更新程序不会连接。先校验新包并解压到全新目录。暂停写入，执行 `systemctl stop nexttodo` 或在旧包目录执行 `docker compose down`。确认停服后备份整个 `/var/lib/nexttodo`（含 SQLite、WAL、附件及隐藏文件、Data Protection 密钥）和 `/etc/nexttodo`，妥善保护备份。
- 保留旧应用目录，将新目录换到固定路径 `/opt/nexttodo/app`。沿用原密钥、数据目录和权限。systemd 方式核对并更新服务文件，执行 `systemctl daemon-reload`、`systemctl start nexttodo` 并重新验证和加载 Nginx 配置。Docker 方式在新目录执行 `docker compose up -d`。重新验收后再开放写入。
- 首次启动可能升级数据库。需要回退时先停服，保留失败现场，恢复旧应用及同一时点的完整数据和配置，再启动。禁止两个实例同时写入同一 SQLite 和附件目录。
