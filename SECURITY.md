# 安全问题报告

[English](#report-a-security-issue) · [数据与隐私](docs/data-and-privacy.md) · [普通问题反馈](CONTRIBUTING.md)

**如果怀疑有人能越权查看任务、下载附件或使用他人的凭据，请私下报告。** 不要在公开 Issue、PR、讨论、提交记录或截图中披露细节。无法判断是否涉及安全时，也请先按私密方式处理。

## 联系谁

- **某个站点的账号、配置或数据异常**　通过团队已确认的私密渠道联系该站点的部署方或管理员。站点由部署方运行，仓库维护者通常无法直接处理该站点的账号或数据。
- **疑似产品漏洞**　请优先使用 [GitHub 私密漏洞报告](https://github.com/sharkyzh/NextTodo/security/advisories/new)。若入口尚未开放或无法访问，请通过已知的私密渠道联系项目维护者。没有可确认的联系方式时，请妥善保管材料，先请站点部署方协助联系。

## 提供哪些信息

说明受影响的版本、部署方式、所需角色、预期与实际行为、可能影响的范围和发现时间（含时区）。如已有最小复现步骤，请用虚构数据描述。只在获授权的隔离环境中验证。发现他人数据时，请停止访问，避免下载或转发。

即使私下报告，也请删去用户和任务信息、密码、初始化码、邀请码、Cookie、访问令牌及完整 Webhook 地址。不要附上完整配置、原始请求记录、数据库或备份。怀疑凭据泄露时，尽快通知部署方，并撤销或更换受影响的凭据。MCP 令牌可在[我的令牌](docs/guide/mcp.md#撤销授权)中撤销。

## Report a security issue

**Report suspected unauthorized access, data exposure, or leaked credentials privately.** Keep details out of public issues, pull requests, discussions, commits, and screenshots. If you're unsure, start privately.

- **Incident on a specific site.** Contact the operator or administrator through a verified private channel. Project maintainers generally have no access to your site's accounts or data.
- **Possible product vulnerability.** Try [GitHub Private Vulnerability Reporting](https://github.com/sharkyzh/NextTodo/security/advisories/new) first. If the form isn't enabled or you can't access it, contact a project maintainer through a known private channel. If you have no verified contact, keep the details private and ask your site operator to help establish contact.

Include the version, deployment method, required role, expected and actual behavior, potential impact, and time of discovery with time zone. Describe any known steps with fictional data. Test only in an authorized, isolated environment. If you encounter someone else's data, stop accessing it and avoid downloading or sharing it.

Even in private, remove personal and task data, passwords, setup and invite codes, cookies, tokens, and full webhook URLs. Omit full configuration files, raw requests, databases, and backups. If credentials may have leaked, notify the operator and revoke or rotate them promptly. You can [revoke an MCP token](docs/en/guide/mcp.md#revoke-access) under **My tokens**.
