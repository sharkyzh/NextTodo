# NextTodo 文档中心

[English](en/README.md) · [产品首页](../README.md) · [五分钟上手](guide/quick-start.md) · [使用案例](guide/practices.md) · [常见问题](#常见问题) · [部署与升级](#部署与升级)

在登录页或账号菜单打开「文档中心」，可搜索当前语言的手册。手机上先打开左上角的目录。使用右上角的语言按钮切换中英文，不会更改账号偏好。搜索词和检索结果只在浏览器内处理。

| 你现在想做什么 | 建议从这里开始 |
| --- | --- |
| 收到同事发来的邀请 | [加入团队](guide/workspaces.md#加入已有团队) → [创建第一条任务](guide/quick-start.md) |
| 组织一个新团队 | [选择工作区或项目](guide/workspaces.md#该建团队还是建项目) → [邀请成员](guide/workspaces.md#创建工作区并邀请同事) → [安排协作](guide/workspaces.md#在任务里协作) |
| 在自己的服务器上运行 | [选择安装包](../README.md#部署) → [核对生产配置](configuration.md) → [第一次进入后台](guide/administration.md#第一次进入后台) |
| 接手已有站点 | [核对版本和备份](operations.md) → [了解数据范围](data-and-privacy.md) → [管理账号与配额](guide/administration.md) |

## 先分清几个概念

| 名称 | 如何理解 |
| --- | --- |
| 站点、账号 | 站点是团队访问的 NextTodo 服务。同一个站点账号可以加入多个工作区，在每个工作区的角色可能不同 |
| 团队、工作区 | 在「团队设置」创建团队，就会得到独立的工作区。成员范围决定谁能查看任务。不同客户之间要隔离数据时，先分工作区 |
| 项目、收件箱、标签 | 任务可以归到一个项目，未选项目时在收件箱中。用多个标签标记跨项目的共同特征，如「前端」和「待评审」 |
| 视图、看板 | 同一任务可以出现在多个视图和看板。编辑任务会同步影响其他视图。把视图设为个人使用，仍不会隐藏其中的团队任务 |
| 截止、计划、提醒 | 截止时间表示何时交付，计划时段表示打算何时做，提醒决定何时通知。三者可以分开设置 |

## 日常使用

| 主题 | 操作指南 |
| --- | --- |
| [创建与整理任务](guide/tasks.md) | [快速输入和批量添加](guide/tasks.md#创建第一条任务) · [保存筛选](guide/tasks.md#保存常用筛选) · [键盘操作](guide/tasks.md#键盘操作) |
| [任务导入导出](guide/transfer.md) | [迁移范围](guide/transfer.md#先确认迁移范围) · [CSV 和 JSON 示例](guide/transfer.md#文件示例) · [导入中断](guide/transfer.md#中断后怎么继续) |
| [看板与日历](guide/tasks.md#选择视图) | [创建自定义看板](guide/tasks.md#创建自定义看板) · [安排时间](guide/tasks.md#给同一条任务安排三个时间) · [重复与模板](guide/tasks.md#处理重复工作) |
| [团队协作](guide/workspaces.md) | [角色和权限](guide/workspaces.md#谁能做什么) · [评论与附件](guide/workspaces.md#在任务里协作) · [成员交接](guide/workspaces.md#成员离开前如何交接) · [个人偏好](guide/workspaces.md#个人偏好) |
| [通知与提醒](guide/notifications.md) | [任务提醒](guide/notifications.md#设置任务提醒) · [桌面通知](guide/notifications.md#开启桌面提醒) · [绑定个人账号](guide/notifications.md#绑定个人账号) |
| [数据与隐私](data-and-privacy.md) | [可见范围](data-and-privacy.md#谁能看到哪些内容) · [删除的影响](data-and-privacy.md#归档删除与交接) · [外部服务](data-and-privacy.md#数据会发往哪里) |

## 接入外部服务

- **团队负责人**可以[配置群机器人](guide/notifications.md#配置团队群推送)，或[用 Webhook 将事件发送给其他系统](guide/notifications.md#配置团队-webhook)。先确认接收方可以看到哪些数据。
- **使用 AI 助手的成员**先了解[MCP 授权范围](guide/mcp.md)，再按 [Codex](guide/mcp.md#codex)、[Claude Code](guide/mcp.md#claude-code) 或 [Cursor](guide/mcp.md#cursor) 的示例建立连接。
- **系统管理员**可以[配置邮件](guide/administration.md#配置邮件与通知)、[启用全站私聊应用](guide/notifications.md#启用全站私聊应用)或[启用 OAuth](guide/mcp.md#启用-oauth)。

## 部署与升级

本文档随仓库版本维护。核对「设置 → 关于 NextTodo」中的版本号，已下载的版本优先参考同一发布包内的安装手册。预发布分支中的功能可能尚未进入正式版。

| 工作 | 从哪里查 |
| --- | --- |
| 首次安装 | [Windows 与 IIS](../Deploy/DEPLOY-WINDOWS.md) · [Linux 原生或 Docker Compose](../Deploy/linux/DEPLOY-LINUX.md) · [生产环境参数](configuration.md) |
| 运营站点 | [管理角色](guide/administration.md#区分系统角色) · [注册审核](guide/administration.md#选择注册方式) · [团队配额](guide/administration.md#管理团队与配额) · [维护诊断](guide/administration.md#公告诊断和更新) |
| 升级与恢复 | [版本通道](operations.md#选择版本与升级方式) · [备份清单](operations.md#准备可恢复的备份) · [服务器迁移](operations.md#恢复演练与迁机) · [验收和回退](operations.md#验收与回退) |

## 常见问题

| 遇到的问题 | 先检查什么 |
| --- | --- |
| 注册后无法登录 | 查看是否正在等待审核。仅限邀请或关闭注册时，请先确认[站点注册策略](guide/administration.md#选择注册方式) |
| 任务突然找不到了 | 核对当前工作区、项目和筛选，再检查「已完成」「已归档」和[回收站](guide/tasks.md#归档与找回) |
| 已填截止时间却没收到提醒 | 检查任务是否单独设置了提醒、负责人是谁。关闭网页后桌面弹窗不可用。[按渠道排查](guide/notifications.md#没收到消息时) |
| 附件上传失败 | 核对[上传权限](data-and-privacy.md#谁能看到哪些内容)、单文件大小、剩余配额和[代理请求体上限](configuration.md#附件目录和备份) |
| 想从其他工具迁入待办 | 少量标题可直接多行粘贴。有优先级、状态和日期时，按[字段说明](guide/transfer.md#字段说明)整理文件，再到「设置 → 任务导入导出」预览 |
| AI 客户端提示无权限 | 核对工作区、令牌期限和获批的操作，查看[连接排查](guide/mcp.md#连接排查) |
| 系统更新显示未连接 | Linux 采用手动升级。Windows 请[检查后台更新程序](../Deploy/DEPLOY-WINDOWS.md#管理后台在线升级)及服务账号权限 |

仍需帮助时，请先[整理并脱敏问题信息](data-and-privacy.md#反馈问题)，再联系站点管理员。

---

维护者入口 · [源码开发与测试](development.md) · [打包、更新日志和发布](../Deploy/README.md)

开源社区 · [开源许可](../README.md#开源许可与参与贡献) · [第三方声明](../THIRD_PARTY_NOTICES.md) · [参与贡献](../CONTRIBUTING.md) · [私下报告安全问题](../SECURITY.md)
