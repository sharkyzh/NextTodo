# 参与 NextTodo

[English](#contributing-in-english) · [行为准则](CODE_OF_CONDUCT.md) · [安全报告](SECURITY.md)

欢迎用中文或英文反馈问题、改进手册和翻译、补充测试或提交代码。发现越权访问、凭据泄露等安全问题，请先[私下报告](SECURITY.md)，不要开公开 Issue 或 PR。

## 从哪里开始

- **报告缺陷**　先搜索[已有 Issue](https://github.com/sharkyzh/NextTodo/issues)。用示例数据写出最短复现步骤、版本、预期和实际结果。截图和日志请先[脱敏](docs/data-and-privacy.md#反馈问题)。
- **建议功能**　说明谁在什么场景遇到了困难、目前如何处理、怎样算解决。涉及不兼容的 API 或数据迁移时，请先讨论影响。数据库结构变更需事先获得明确授权。
- **修改文档**　手册对照 `docs/` 与 `docs/en/`，保持标题层级和顺序一致。帮助中心无需登录即可访问，截图请用演示数据。改动收录的文章时，按[双语文档站说明](docs/development.md#构建双语文档站)核对两种语言的链接、图片和搜索。
- **提交代码**　按[开发指南](docs/development.md)准备独立环境。修复缺陷时尽量先复现，再补充能防止回归的测试。界面文案同步更新 `zh-CN.ts` 和 `en.ts`。更新 [API 契约](contracts/api.ts)时同步检查后端 DTO 和调用方。

## 提交前检查 Pre-commit checks

在仓库根目录按改动范围依次运行。先确认测试环境与生产系统、真实数据、设备和消息渠道隔离。检查失败时，先修复并重跑相关检查再提交。详细要求见[工程协作规范](AGENTS.md)。

Run the applicable checks in order from the repository root. Isolate tests from production, real user data, devices, and notification services. Fix failures and rerun affected checks before committing.

| 改动范围 / Scope | 检查 / Checks |
| --- | --- |
| 前端 / Frontend | `pnpm --dir frontend typecheck` → `pnpm --dir frontend build` → `pnpm --dir frontend test` |
| 后端 / Backend | `dotnet build backend/NextTodo.slnx` → `dotnet test backend/NextTodo.slnx --no-build` |
| 共享契约或两端 / Shared contract or both layers | 上述两组 / Both rows above |
| 仅普通文档 / Documentation only | 核对内容、命令、链接和差异 / Verify content, commands, links, and the diff |
| 其他 / Other | 按影响验证 / Check affected behavior |

## 发起拉取请求

每个 PR 尽量聚焦一个问题。提交信息使用 `类型(范围): 简体中文摘要`，例如 `fix(frontend): 修复日期选择器夏令时校验`。范围可省略。涉及迁移或配置调整时，请在摘要或 `Changelog:` 中写明用户需要做什么。[更新日志规则](Deploy/README.md#更新日志)

提交前检查暂存差异，排除本地配置、初始化码、数据库和构建产物。在 PR 中说明改动原因、用户可见的影响、验证结果和未验证项。若有兼容性风险，请写出升级或回退方式。

## 贡献与许可

NextTodo 采用 [Apache License 2.0](LICENSE)。依照第 5 条，除非你明确另作声明，有意提交供本项目纳入的贡献默认按 Apache-2.0 提供。请确认你有权提交相关内容。

引入第三方代码、依赖、字体、图片或文档时，核对许可及再分发条件，在 PR 中说明来源、版本和许可，保留所需的版权及许可文本，按需更新[第三方声明](THIRD_PARTY_NOTICES.md)。第三方材料仍受各自许可约束。

## Contributing in English

Issues and pull requests are welcome in English or Chinese. Follow the [code of conduct](CODE_OF_CONDUCT.md#code-of-conduct). [Report security concerns privately](SECURITY.md#report-a-security-issue).

1. Search [existing issues](https://github.com/sharkyzh/NextTodo/issues). For bugs, include the version, steps with sample data, expected behavior, and actual results. [Redact screenshots and logs](docs/en/data-and-privacy.md#report-a-problem). For features, describe the user, the current workaround, and how to tell whether the change solves the problem.
2. Follow the [development guide](docs/en/development.md). Reproduce bugs and add regression coverage where useful. Update both locales for UI text. Check the [API contract](contracts/api.ts), backend DTOs, and callers together. Discuss breaking changes and migrations first. Obtain explicit approval before changing the database schema.
3. Keep headings in the same order and at the same levels in `docs/` and `docs/en/`. Use demo data in public screenshots. [Rebuild the help center](docs/en/development.md#build-the-bilingual-help-center) to check links, images, and search in both languages when editing its articles.
4. Run the [pre-commit checks](#提交前检查-pre-commit-checks) and review staged changes for credentials, local configuration, databases, and build artifacts. Use a Simplified Chinese commit summary, for example `fix(frontend): 修复日期选择器夏令时校验`. The scope is optional. Describe any required user action in the summary or [changelog](Deploy/README.en.md#changelog).
5. Keep the PR focused. Describe the impact, checks run, results, outstanding verification, and any upgrade or rollback steps.

Under section 5 of the [Apache License 2.0](LICENSE), contributions intentionally submitted for inclusion in NextTodo are licensed under Apache-2.0 unless you explicitly state otherwise. Submit only work you have the right to contribute. For third-party materials, identify the source, version, and license in your PR, check redistribution rights, retain required notices and license texts, and update the [third-party notices](THIRD_PARTY_NOTICES.md) as needed. Those materials keep their own licenses.
