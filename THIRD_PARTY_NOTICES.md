# 第三方许可与声明

[English](#third-party-notices) · [Apache License 2.0](LICENSE) · [NOTICE](NOTICE)

NextTodo 的原创代码和文档采用 Apache-2.0。第三方代码、图标、样式和原生库保留各自的许可。请按实际分发的组件查阅下列版权声明和条款。

| 适用范围 | 许可文本与署名 |
| --- | --- |
| 浏览器应用、独立文档站及其使用的界面代码、样式和图标 | [前端声明](THIRD_PARTY_NOTICES.frontend.txt)，包括 Glasswork、shadcn/ui、Lucide 和 Feather |
| 服务端及随包提供的原生库 | [后端声明](THIRD_PARTY_NOTICES.backend.txt)，包括 MCP C# SDK、SQLitePCLRaw 和 SQLite |

Windows 和 Linux 的 ZIP 根目录均附有本索引和两份声明。单组件包和独立文档站只用到其中一部分。静态站点的 `licenses/` 目录提供项目许可、NOTICE 和合并的第三方声明。单独再分发静态文件时，请一并保留该目录。

## 外部资源

应用默认通过 Google Fonts 加载 [Inter](https://github.com/rsms/inter) 字体。安装包没有内置字体文件。若改为自行分发，请随字体保留对应版本的 [SIL Open Font License 1.1 和版权声明](https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt)。外部服务和单独安装的运行时遵循各自的条款。

通知设置中的 Telegram、飞书、企业微信和钉钉名称与图标用于识别可连接的服务。相关品牌权利归各自权利人所有。项目许可不授予使用这些品牌的权利，也不代表这些平台认可或赞助 NextTodo。

## 更新依赖时

1. 对照 `frontend/pnpm-lock.yaml`、前端构建实际包含的模块和样式、`NextTodo.Api.deps.json` 及发布目录中的原生库，核对版本与来源。检查直接复制的代码、图标、字体和图片。
2. 查阅对应版本的许可、版权、NOTICE 和上游第三方声明。仅用于开发、测试或构建的工具可以排除，进入产物的辅助代码仍需核对。同步更新适用的声明文件。
3. 重新构建并解压两个平台的 ZIP，核对声明与源码版本一致，确认文档站能打开本地许可文本。打包脚本只复制这些文件，不会自动更新依赖清单。

## Third-party notices

Original NextTodo code and documentation are licensed under [Apache-2.0](LICENSE). Third-party components retain their own licenses. Refer to the notices for the components you distribute.

- [Frontend notices](THIRD_PARTY_NOTICES.frontend.txt) cover the web app, standalone help center, UI code, styles, and icons, including Glasswork, shadcn/ui, Lucide, and Feather.
- [Backend notices](THIRD_PARTY_NOTICES.backend.txt) cover server dependencies and bundled native libraries, including the MCP C# SDK, SQLitePCLRaw, and SQLite.

Windows and Linux ZIPs include this index and both sets of notices at the archive root. Single-component packages and the standalone help center use a subset of the listed components. When redistributing static files separately, include the `licenses/` directory with the project license, NOTICE, and combined third-party notices.

### External resources

By default, the app loads [Inter](https://github.com/rsms/inter) from Google Fonts. The archives contain no font files. If you distribute the fonts yourself, include the [SIL Open Font License 1.1 and copyright notice](https://github.com/google/fonts/blob/main/ofl/inter/OFL.txt) for the version you ship. External services and separately installed runtimes have their own terms.

The Telegram, Feishu, WeCom, and DingTalk names and icons in notification settings identify supported services. The respective owners retain their rights. The project license grants no rights to these brands. Their appearance does not imply endorsement or sponsorship.

### When dependencies change

1. Compare `frontend/pnpm-lock.yaml` with the modules and styles in the frontend build. Check `NextTodo.Api.deps.json` and the published native libraries. Review any code, icons, fonts, or images copied directly into the project.
2. Check licenses, copyrights, NOTICE files, and upstream third-party notices for the exact versions you ship. Exclude tools used solely for development, testing, or building. Check any helper code emitted into the build. Update the relevant notices.
3. Rebuild and inspect both ZIPs. Compare the notices with the source files and open the local license links in the help center. Packaging copies the files without updating the inventories.
