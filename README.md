# NextTodo

简体中文 · [English](README.en.md) · [Apache-2.0](LICENSE)

**免费开源、可自行部署的团队任务与日程管理工具。** 从个人待办到团队项目，NextTodo 把负责人、截止时间、讨论和附件放在同一条任务里。用列表安排今天的工作，用看板跟进进度，在日历里为重要的事留出时间。

[五分钟上手](docs/guide/quick-start.md) · [文档中心](docs/README.md) · [下载发布包](https://github.com/sharkyzh/NextTodo/releases) · [安装部署](#部署) · [升级与备份](docs/operations.md)

![NextTodo 团队的任务看板，按待办、进行中和已完成分列，卡片显示负责人、截止时间和子任务进度](docs/assets/task-board.png)

## 从一条任务开始

团队已经部署了 NextTodo？打开站点或[加入邀请链接中的工作区](docs/guide/workspaces.md#加入已有团队)。在收件箱点「＋ 新建任务」，手机上点「＋」，也可以在电脑上按 `N`。输入下面这句话试试。

> 明天下午3点 评审首页设计稿 !高

确认识别出的截止时间和优先级，保存后选负责人。想在评审前收到通知，再点「提醒 → 提前 15 分钟」。[跟着图示做一遍](docs/guide/quick-start.md)

## 功能

| 想做什么 | 在 NextTodo 中怎么做 |
| --- | --- |
| [安排个人工作](docs/guide/tasks.md) | 批量粘贴待办，用项目和标签整理收件箱，把常用筛选保存成视图 |
| [迁入或导出任务](docs/guide/transfer.md) | 用 CSV 或 JSON 迁移当前工作区的普通任务，在本机核对字段和错误，再确认导入 |
| [给任务留出时间](docs/guide/tasks.md#给同一条任务安排三个时间) | 分别设置截止时间、计划时段和提醒。在周排期里移动计划，保留交付期限 |
| [跟进团队进度](docs/guide/practices.md#用看板跟进一次发布) | 拖动卡片、指定负责人、在评论里提及同事。通过工作台查看项目进度和成员负载 |
| [接收消息](docs/guide/notifications.md) | 选择站内、浏览器、邮件、Telegram、飞书、企业微信或钉钉。团队还可以通过 Webhook 订阅事件 |
| [连接 AI 助手](docs/guide/mcp.md) | 通过 MCP 让 Codex、Claude Code 或 Cursor 查询任务，按需要分别授予创建、修改和完成权限 |

**协作范围**　工作区成员可以查看和编辑其中的任务。个人视图只改变查看方式。自托管时数据库和附件保存在你配置的位置，启用外部通知或 AI 客户端前请先了解[哪些数据会发往外部](docs/data-and-privacy.md)。

## 部署

在 [GitHub Releases](https://github.com/sharkyzh/NextTodo/releases) 选择版本，下载目标平台的完整 ZIP 和同名 `.sha256` 文件。压缩包内含前后端和对应的离线安装手册。日常部署优先选正式版，试用 Beta 前请阅读[通道和回退说明](docs/operations.md#选择版本与升级方式)。

| 环境 | 下载文件 | 安装与维护 |
| --- | --- | --- |
| Windows x64，IIS 和 ASP.NET Core 11 运行时 | `*-windows-x64.zip` | [首次安装](Deploy/DEPLOY-WINDOWS.md#首次安装) · [手动升级](Deploy/DEPLOY-WINDOWS.md#手动升级) · [配置在线升级](Deploy/DEPLOY-WINDOWS.md#管理后台在线升级) |
| Linux x64，glibc、systemd、Nginx 和 ASP.NET Core 11 运行时 | `*-linux-x64.zip` | [原生部署](Deploy/linux/DEPLOY-LINUX.md#首次安装) · [手动升级](Deploy/linux/DEPLOY-LINUX.md#验收升级与回退) |
| Linux x64，Docker Engine 和 Compose v2 或更高版本 | `*-linux-x64.zip` | [首次准备](Deploy/linux/DEPLOY-LINUX.md#首次安装) · [启动容器](Deploy/linux/DEPLOY-LINUX.md#方式二--docker-compose) · [手动升级](Deploy/linux/DEPLOY-LINUX.md#验收升级与回退) |

> **首次安装**时，请先配置 HTTPS 并限制访问。部署人员在服务器本机领取数据库旁的 `.admin-init.txt` 一次性初始化码，通过「重置密码 → 首次设置管理员密码」设置 `admin` 的密码，验证登录后再开放站点。升级已有站点请用原账号登录。[领取位置与常见问题](docs/configuration.md#系统管理中心)

## 获取帮助

- 在登录页、侧栏底部的账号菜单或「设置 → 关于 NextTodo」打开「文档中心」。直接访问 `/help/` 会跟随应用语言，`/help/?lang=en` 可直达英文手册。
- [常见问题](docs/README.md#常见问题) · [账号和系统管理](docs/guide/administration.md) · [反馈问题时如何保护数据](docs/data-and-privacy.md#反馈问题)
- 在「设置 → 关于 NextTodo」查看当前版本和更新日志。已有站点请先[验证备份](docs/operations.md#准备可恢复的备份)，再进行升级。
- [从源码开发](docs/development.md) · [构建和发布维护](Deploy/README.md)

## 开源许可与参与贡献

NextTodo 采用 [Apache License 2.0](LICENSE)，自托管无需订阅或激活。个人和企业都可以使用、修改、提供托管服务或再分发，也可以把修改用于闭源产品。

再分发时，请附上完整许可证，在改动过的文件中显著标明修改，保留适用的版权、专利、商标和归属声明，包括 [NOTICE](NOTICE) 中的相关内容。许可不授予一般性的商标使用权。[第三方组件](THIRD_PARTY_NOTICES.md)遵循各自的许可。

欢迎通过 [GitHub Issues](https://github.com/sharkyzh/NextTodo/issues) 反馈问题、建议功能，或按[贡献指南](CONTRIBUTING.md)改进文档、翻译和代码。请遵守[社区行为准则](CODE_OF_CONDUCT.md)。发现安全问题请[私下报告](SECURITY.md)。
