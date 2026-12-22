# NextTodo 工作区与管理后台界面规范

切换工作区和管理后台时，用户应能在相同位置找到导航、账户、刷新与筛选，并能预判操作何时生效。

> 完整的前台设计令牌、主题与液态玻璃、公共组件及交互开发规范见 [前台设计与开发规范](./frontend-spec.md)。

## 页面布局

| 场景 | 实现入口 | 布局与操作 |
| --- | --- | --- |
| 主导航与页头 | [AppShell](../frontend/src/components/AppShell.tsx) | 桌面侧栏宽 256px。标题、数量和说明靠左，刷新与主要操作靠右。桌面标题行最小高度 76px。小屏允许操作换行。 |
| 账户 | [工作区侧栏](../frontend/src/components/sidebar/Sidebar.tsx)、[后台导航](../frontend/src/components/admin/AdminNavigation.tsx) | 左下角头像打开菜单，退出登录放在末尾。主题切换保留在头像旁。后台显示管理员角色，离开时保留未保存检查。 |
| 统计页 | [工作台](../frontend/src/components/tasks/WorkDashboard.tsx)、[后台概览](../frontend/src/components/admin/AdminPage.tsx)、[MetricCard](../frontend/src/components/MetricCard.tsx) | 内容区最大宽度 72rem，卡片间距 16px。图标和标题在上，数字或状态在下。只有可跳转卡片显示箭头。 |
| 列表页 | [工作区页头](../frontend/src/components/tasks/WorkspaceHeader.tsx)、[后台列表工具栏](../frontend/src/components/admin/AdminListToolbar.tsx) | 桌面筛选工具栏位于标题行下方。任务正文保持阅读宽度，数据表格保留多列空间，看板和日历可利用更宽区域。 |
| 设置页 | [SettingsLayout](../frontend/src/components/settings/SettingsLayout.tsx)、[SettingsCard](../frontend/src/components/settings/SettingsCard.tsx) | 桌面使用分类导航和内容双栏，小屏使用可横向滚动的分类栏。个人外观直接同步，系统策略保留显式保存。 |

## 筛选与搜索

- [FilterToolbar 和 MobileFilters](../frontend/src/components/FilterToolbar.tsx) 统一外观和移动端草稿行为。[后台筛选字段](../frontend/src/components/admin/AdminListToolbar.tsx) 供用户、团队、注册审核和操作日志复用。
- 视口宽度达到 1024px 时平铺常用条件，选择即生效。较窄时从底部打开 [Sheet](../frontend/src/components/ui/sheet.tsx)，重置只修改草稿。应用后更新列表和条件标签。取消或按 Escape 放弃草稿，焦点回到原按钮。
- 区分快速筛选和高级规则。任务看板清除可见条件时保留列表的状态筛选。搜索、排序和审核状态标签页各自独立操作。
- 桌面使用 Ctrl + K 或 ⌘ + K 搜索。工作区打开命令面板，后台在展开的侧栏中搜索用户和团队，兼容 /。输入文字或使用弹窗时避免抢占焦点。

## 控件与主题

桌面页头主按钮和筛选控件高 36px，紧凑操作可用 32px。小屏筛选控件和主要操作使用 44px 触控区域。优先复用公共按钮和下拉选择器。

- [高级筛选](../frontend/src/components/tasks/WorkspaceTools.tsx)的组合方式、[批量操作](../frontend/src/components/tasks/BulkPanel.tsx)的操作类型和目标均使用[公共选择器](../frontend/src/components/ui/select.tsx)。弹窗打开时聚焦标题，按 Tab 进入选择器。
- [基础样式](../frontend/src/index.css) 的 `.native-select` 用于[保存视图](../frontend/src/components/tasks/SavedTaskViewDialog.tsx)和[讨论](../frontend/src/components/tasks/TaskDiscussion.tsx)，保留浏览器原生选择交互。
- [任务列表](../frontend/src/components/tasks/TaskListView.tsx)与[后台表格](../frontend/src/components/admin/AdminControls.tsx)共用 `.list-empty` 和 `.list-empty-icon`。空状态说明当前结果，筛选无匹配时提供重置入口。
- [液态玻璃](../frontend/src/styles/liquid-glass.css) 用 `filter-toolbar` 标记共享工具栏。选中项需要可辨的文字、边框和背景，键盘焦点需清晰可见。

## 回归检查

检查桌面、平板、窄屏，以及浅色、深色和液态玻璃主题。重点覆盖 1024px 断点两侧、长文本、表格无结果、日期选择器嵌套、取消与应用后的焦点、刷新中的忙碌状态和未保存设置下的退出确认。
