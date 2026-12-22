# NextTodo 前台设计与开发规范

本文档基于当前 `frontend/` 实现提炼，作为后续新增页面、扩展功能或重构界面时的统一标准，确保视觉风格、主题适配、组件选型、交互体验与工程质量保持一致。

> 相关文档：[工程协作规范](../AGENTS.md) · [工作区与管理后台界面对齐速查](./ui-consistency.md) · [前后端共享契约](../contracts/api.ts)

---

## 1. 技术栈、目录结构与导入约定

### 1.1 锁定技术栈

| 领域 | 现有选型 | 约定 |
| --- | --- | --- |
| 框架与构建 | React 19 + TypeScript (`strict`) + Vite 6 | 启用 `noUnusedLocals` / `noUnusedParameters`，禁止以 `any` 或类型断言绕过契约检查 |
| 样式体系 | Tailwind CSS v4 (`@tailwindcss/vite`) + `tw-animate-css` | CSS 令牌集中定义在 [index.css](../frontend/src/index.css)，类名拼接一律使用 `cn()`（[utils.ts](../frontend/src/lib/utils.ts)） |
| 基础组件 | `radix-ui` 聚合包 + shadcn/ui (`new-york` 风格) | 统一经 `@/components/ui/*` 复用，配置见 [components.json](../frontend/components.json) |
| 图标库 | `lucide-react` | 禁止引入第二套图标库；仅第三方平台品牌 Logo 允许使用内联 SVG（见 [PushNotifications.tsx](../frontend/src/components/settings/sections/PushNotifications.tsx)） |
| 专用交互 | `cmdk`（命令面板）、`sonner`（Toast）、`react-day-picker` + `date-fns`（日历/日期）、`@dnd-kit/*`（拖拽）、`react-markdown`（Markdown） | 不引入功能重叠的第三方 UI 框架或组件库 |

### 1.2 目录职责与路径别名

路径别名定义于 [tsconfig.json](../frontend/tsconfig.json) 与 [vite.config.ts](../frontend/vite.config.ts)：`@/*` 指向 `frontend/src/*`，`@contracts/*` 指向 `contracts/*`。

| 目录 / 文件 | 职责 |
| --- | --- |
| `frontend/src/components/ui/` | 无业务耦合的基础原语组件（`Button`、`Card`、`Dialog`、`Sheet`、`Select`、`DatePicker` 等），统一带 `data-slot` 标记 |
| `frontend/src/components/` | 跨模块共享骨架与复合组件：[AppShell.tsx](../frontend/src/components/AppShell.tsx)、[FilterToolbar.tsx](../frontend/src/components/FilterToolbar.tsx)、[MetricCard.tsx](../frontend/src/components/MetricCard.tsx) |
| `frontend/src/components/{sidebar,workspace,tasks,settings,admin,auth,modals,overlays}/` | 按业务域划分的功能组件；管理后台由 [App.tsx](../frontend/src/App.tsx) 通过 `React.lazy` 按需加载 |
| `frontend/src/styles/liquid-glass.css` | 液态玻璃材质的唯一集中样式文件 |
| `frontend/src/lib/` | 主题（`theme.tsx`）、国际化（`i18n/`）、焦点恢复（`focusRestore.ts`）、媒体查询（`useMediaQuery.ts`）、侧栏偏好（`useDesktopSidebar.ts`）、滑块标签（`useSlidingTabs.ts`）、日期/任务元数据与规则（`dates.ts`、`taskMeta.ts`、`taskRules.ts`）、Glasswork 折射引擎（`glasswork/`） |
| `frontend/src/api/` | 统一 HTTP 客户端（[client.ts](../frontend/src/api/client.ts)）与接口封装（[endpoints.ts](../frontend/src/api/endpoints.ts)） |
| `frontend/src/__tests__/` | Vitest + Testing Library + jsdom 测试用例 |

---

## 2. 视觉体系与设计令牌

### 2.1 色彩与语义令牌（禁止硬编码色值）

所有视觉颜色必须通过 [index.css](../frontend/src/index.css) 定义的语义化 Tailwind 工具类或 CSS 变量表达。除用户自定义项目色/标签色（`COLOR_SWATCHES`）与第三方平台品牌标外，**禁止**写死十六进制色值或 Tailwind 默认中性色阶（如 `bg-white`、`bg-gray-100`、`text-slate-500`）。

| 层级 / 用途 | Tailwind 类名 | 底层 CSS 变量 | 说明 |
| --- | --- | --- | --- |
| 画布底色 | `bg-background` | `--bg-canvas` | 应用最底层页面背景 |
| 侧栏 / 弱表面 | `bg-sidebar` / `bg-muted` | `--bg-sidebar` / `--bg-muted` | 侧边栏、页头渐变底、表头、次级容器 |
| 卡片 / 表面 | `bg-card` / `bg-surface` | `--bg-surface` | 任务行、表单卡片、按钮 `outline` 底色 |
| 浮层表面 | `bg-popover` | `--bg-elevated` | 下拉菜单、Popover、Tooltip、Toast |
| 悬停与选中表面 | `bg-accent` / `bg-active-surface` | `--bg-hover` / `--bg-active` | 列表项悬停、当前导航、筛选激活态 |
| 品牌强调 | `bg-primary`、`text-primary`、`hover:bg-primary-hover` | `--brand` / `--brand-hover` | 主按钮、选中态文字、链接、焦点环 `--ring` |
| 品牌柔底 | `bg-brand-soft`、`bg-brand-badge-bg` | `--brand-soft` / `--brand-badge-bg` | 计数徽章、图标底板、选中行浅底 |
| 主文字 / 次文字 / 弱文字 | `text-foreground` / `text-text-secondary` / `text-muted-foreground` | `--text-primary` / `--text-secondary` / `--text-muted` | 严格区分三级阅读对比度 |
| 边框 | `border-border`（常规）、`border-input`（悬停/强调） | `--border-subtle` / `--border-strong` | 常规分割用 `border-border`，输入悬停态用 `border-input` |
| 成功 / 警告 / 信息 / 危险 | `bg-success` / `text-success-text` / `bg-success-soft`（`warning`、`info`、`destructive` + `text-danger-text` + `bg-destructive-soft` 同理） | `--success*` / `--warning*` / `--info*` / `--danger*` | 柔底状态标签须配对应的 `*-text` 变量以保障浅/深色对比度 |

### 2.2 主题模式与五套配色

NextTodo 采用「明暗模式 × 配色方案 × 液态玻璃开关」三正交维度，由 [theme.tsx](../frontend/src/lib/theme.tsx) 统一管理：

- **明暗模式 (`ThemeMode`)**：`system` | `light` | `dark`，映射到 `html.dark` 及 `@custom-variant dark (&:where(.dark, .dark *))`。
- **五套配色 (`ThemePalette`)**：`indigo`（默认）、`teal`、`amber`、`rose`、`cloud`，映射到 `html[data-theme-palette="..."]`。
  - 其中 `cloud` 配色的浅色侧栏为纯白并带有径向云雾画布背景（`--cloud-canvas`）。
  - 局部主题预览组件只需挂载 `data-theme-palette="<palette>"`，即可独立继承对应配色下的全套语义变量（见 [AppearanceSection.tsx](../frontend/src/components/settings/sections/AppearanceSection.tsx)）。
- **首屏防闪烁**：[index.html](../frontend/index.html) 的内联启动脚本在 React 渲染前同步写入 `lang`、`.dark`、`data-theme-palette` 与 `data-liquid-glass`。新增配色或主题键时必须同步更新 [contracts/api.ts](../contracts/api.ts)、[index.css](../frontend/src/index.css)、[index.html](../frontend/index.html) 与 [theme.tsx](../frontend/src/lib/theme.tsx)。

### 2.3 字体、排版、圆角与阴影

- **字体栈**：`--font-sans` 优先 `Inter`，回退 `PingFang SC` / `Hiragino Sans GB` / `Microsoft YaHei` / `Noto Sans SC` / 系统无衬线字体；正文开启 `font-feature-settings: "cv02", "cv03", "cv04", "cv11"`。
- **字号层级**：
  - 页面主标题 `<h1>`：`text-[19px] font-bold tracking-tight max-[380px]:text-[17px] md:text-[22px] md:leading-7`（由 `AppHeader` 统一渲染）。
  - 独立区块/弹窗标题：`text-lg font-semibold`（设置页/后台详情抽屉标题）或 `text-sm font-semibold`（卡片小节标题 / 标准 `DialogTitle`）。
  - 正文与表单输入：`text-sm`（14px）。
  - 工具栏、筛选、按钮默认、辅助描述：`text-xs`（12px）。
  - 微标签、分组小标题、快捷键提示：`text-[11px]` 或 `text-[10px] font-semibold uppercase tracking-wider`。
- **等宽数字 (`tabular-nums`)**：所有计数、KPI 指标、日期时间、分页信息、容量与百分比必须添加 `tabular-nums`，防止数值更新时抖动。
- **长文本防护**：标题与单行标签使用 `truncate` 配合容器 `min-w-0`；不确定长度的邮箱、URL、错误信息与表格单元使用 `wrap-anywhere`（或 `break-words`）。
- **Markdown 正文**：任务描述、更新发布说明等安全 Markdown 区域使用 `react-markdown` 并包裹 `.prose-nexttodo` 类（定义于 [index.css](../frontend/src/index.css)）。
- **圆角阶梯**（`--radius: 0.5rem`）：
  - `rounded-md` (6px)：`TabsTrigger`、超小按钮 `xs`/`icon-xs`、分段切换子项、日历任务条。
  - `rounded-lg` (8px)：`Button`、`Input`、`Textarea`、`SelectTrigger`、`DropdownMenuItem`、`SelectItem`、侧栏导航项、筛选标签。
  - `rounded-xl` (12px)：`SettingsCard`、`MetricCard`、`FilterToolbar`、后台数据表外框、浮层菜单内容（`SelectContent` / `PopoverContent` / `DropdownMenuContent`）、Toast。
  - `rounded-2xl` (16px)：默认 `Card`、`DialogContent`、`AlertDialogContent`、`SheetContent`（`right`/`bottom`）。
  - `rounded-full`：`Badge`、`Avatar`、任务圆形勾选框（`TaskCheckMark`）、状态圆点。
- **阴影层级**：
  - `shadow-[var(--shadow-sm)]`：常规卡片（`SettingsCard`、`MetricCard`、表格、任务行）、按钮、输入框。
  - `shadow-[var(--shadow-md)]`：默认 `Card`、`Tooltip`、`Sonner` Toast、拖拽中任务行。
  - `shadow-[var(--shadow-lg)]`：`Dialog`、`AlertDialog`、`Sheet`、`Popover`、`SelectContent`、`DropdownMenuContent`。

---

## 3. 液态玻璃材质规范（Liquid Glass & Glasswork）

液态玻璃通过 `html[data-liquid-glass]` 与 `@custom-variant glass (&:where(:root[data-liquid-glass] *))` 控制，规则集中于 [liquid-glass.css](../frontend/src/styles/liquid-glass.css) 与 [engine.ts](../frontend/src/lib/glasswork/engine.ts)。**切勿在业务组件中手工叠加 `backdrop-filter`**，应通过标准 `data-slot` 或 `data-glass-surface` 属性接入材质系统。

### 3.1 四层玻璃表面注册表

| 层级 | CSS 材质 | 适用标记（属性 / Slot） |
| --- | --- | --- |
| **画布层** | 透明以透出 `body` 渐变底图 | `data-glass-canvas="root"`（[AppShell.tsx](../frontend/src/components/AppShell.tsx)、[AuthView.tsx](../frontend/src/components/auth/AuthView.tsx)） |
| **停靠导航层** | `--glass-navigation` + `blur(24px) saturate(145%)` | `data-sidebar-surface="desktop"`、`data-glass-surface="header"` |
| **内容表面层** | `--glass-surface` + `blur(18px) saturate(135%)` + 内高光描边 | `[data-slot="card"]`（非 `auth-card`）、`filter-toolbar`、`composer`、`kanban-column`、`calendar`、`planning-panel`、`admin-banner`、`admin-subnav`（`md+`）、`settings-nav`（`md+`）、`site-notice`、`admin-warning-banner`、`admin-warning-card` |
| **浮层面板层**（Chromium 自动附带 Glasswork SVG 边缘折射） | `--glass-panel` + `blur(28px) saturate(155%)` + `--glass-lens` | `[data-slot="dialog-content"]`、`[data-slot="alert-dialog-content"]`、`[data-slot="sheet-content"]`、`[data-slot="popover-content"]`、`[data-slot="dropdown-menu-content"]`、`[data-slot="select-content"]`、`[data-slot="tooltip-content"]`、`data-glass-surface="auth-card"`、`notification-panel`、`[data-sonner-toast][data-styled="true"]`、`kanban-card[data-drag-overlay="true"]` |

### 3.2 其余专用表面与注意事项

- **凹陷内嵌区**：任务详情属性卡片组标注 `data-glass-surface="inspector-well"`，呈现低饱和凹陷底色。
- **分组切换条**：
  - 2 项等宽切换标注 `data-glass-surface="segmented"`，液态玻璃下自动启用纯 CSS 滑动指示块（依赖 `:has()`）。
  - 超过 2 项的切换条必须标注 `data-segmented-count="multi"`（或后台使用 `data-glass-surface="admin-pill-bar"`），避免 50% 宽度滑块错位。
- **拖拽态与选中态**：看板卡片使用 `data-glass-surface="kanban-card"`（拖拽浮层加 `data-drag-overlay="true"`），任务行使用 `data-glass-surface="task-row"`；拖拽目标容器使用 `data-drop-over="true"` 触发统一高亮。
- **防嵌套叠糊**：`Card` 或 `SheetContent` 内嵌套子 `Card` 时，`liquid-glass.css` 会自动剥离内层模糊与阴影；新增面板时也应避免在玻璃浮层内再次制造高模糊层。
- **新增浮层同步**：如果新增非 Radix 的自定义独立浮层面板（类似 `notification-panel`），须同步添加到 [liquid-glass.css](../frontend/src/styles/liquid-glass.css) 与 [engine.ts](../frontend/src/lib/glasswork/engine.ts) 的 `GLASSWORK_LENS_TARGETS`（若带遮罩，遮罩标注同类 `*-overlay` 以复用 `--glass-scrim-filter`）。
- **降级与高对比度**：不支持 `backdrop-filter` 或处于 `@media (forced-colors: active)` 时自动退化为实体表面，Glasswork 折射管理器在 `forced-colors: active` 时自动暂停并释放 SVG 滤镜。

---

## 4. 页面骨架与标准模板

新增页面须直接复用现有骨架组件，禁止重造侧栏、页头、设置分栏或筛选抽屉。

### 4.1 全局应用壳层（[AppShell.tsx](../frontend/src/components/AppShell.tsx)）

- **结构**：`AppShell`（`flex h-dvh w-full overflow-hidden`）包裹 `AppSidebar` + `AppMain`。
- **桌面侧栏**：
  - 展开态宽 `w-64`（256px）；收起模式通过 `useDesktopSidebar(userId, "workspace" | "admin")` 独立持久化，支持 `icons`（`w-14` 56px 图标轨 + `SidebarRail` + `SidebarIcon`）与 `hidden`（`w-0`，页头左侧出现展开按钮）。
  - 导航选中态标注 `aria-current="page"`，自动获得左侧 `3px` 品牌指示条（液态玻璃下转为平滑位移胶囊）。
  - 底部账户区固定于左下角：头像触发账户菜单（退出登录放最后一项并标 `variant="destructive"`），主题模式快速切换按钮紧邻头像右侧。
- **移动侧栏（`< 1024px`）**：使用 `Sheet side="left"`（`w-64`）抽屉呈现，视口切回桌面时自动关闭，关闭时焦点恢复到页头菜单触发器。
- **统一页头 (`AppHeader`)**：
  - 桌面最小高度 `76px`（`md:min-h-[76px]`），小屏最小高度 `64px`（`min-h-16`）；背景采用 `bg-sidebar` 叠加极淡主色到信息色线性渐变（液态玻璃下由 `glass:bg-none` 清空以透出毛玻璃）。
  - 左侧：移动抽屉按钮 / 桌面展开按钮 + 标题 + `Badge variant="brand"` 计数 + 单行副标题说明（小屏默认 `sr-only`，项目视图等必要场景通过 `showMobileDescription` 显示）。
  - 右侧：视图切换、刷新及主要 CTA 按钮；窄屏允许辅助工具栏自动换行到第二行。

### 4.2 五类标准页面模板

| 页面类型 | 复用入口 | 核心布局与约束 |
| --- | --- | --- |
| **统计概览页** | [WorkDashboard.tsx](../frontend/src/components/tasks/WorkDashboard.tsx)、[AdminPage.tsx](../frontend/src/components/admin/AdminPage.tsx)、[MetricCard.tsx](../frontend/src/components/MetricCard.tsx) | 内容区最大宽度 `max-w-6xl`（72rem），卡片间距 `gap-4`（16px）。指标卡上部为图标+标题，下部为 `text-2xl font-semibold tabular-nums` 数值。仅可跳转卡片传入 `onClick` 并显示右上箭头 `ArrowUpRight`。 |
| **任务主视图页** | [WorkspaceHeader.tsx](../frontend/src/components/tasks/WorkspaceHeader.tsx)、[TaskListView.tsx](../frontend/src/components/tasks/TaskListView.tsx)、[KanbanBoardView.tsx](../frontend/src/components/tasks/KanbanBoardView.tsx)、[TaskCalendarView.tsx](../frontend/src/components/tasks/TaskCalendarView.tsx) | 任务列表正文使用 `.task-list-width`（默认 `920px` → `≥1440px` `1040px` → `≥1920px` `1160px`）保持舒适阅读宽度；看板与日历使用更宽区域。支持 `comfortable` / `compact` 列表密度。桌面列表工具栏置于标题行下方，窄屏折叠进底部 `MobileFilters`。 |
| **后台数据列表页** | [AdminListToolbar.tsx](../frontend/src/components/admin/AdminListToolbar.tsx)、[AdminControls.tsx](../frontend/src/components/admin/AdminControls.tsx)（`Table`、`PaginationBar`、`DetailSheet`） | 顶部使用 `AdminListToolbar`（搜索 + 筛选 + 排序 + 重置），表格由 `Table` 渲染（列数 `> 3` 时 `max-md` 自动转 2 列堆叠卡片），分页用 `PaginationBar`，行详情从右侧 `DetailSheet`（`max-w-xl`）打开。 |
| **设置类页面** | [SettingsLayout.tsx](../frontend/src/components/settings/SettingsLayout.tsx)、[SettingsCard.tsx](../frontend/src/components/settings/SettingsCard.tsx) | 外层 `settingsGridClass`（最大 `68rem`）：桌面左栏 `12rem` 分类导航 + 右栏 `SettingsPane`（内容最大 `50rem`，带自动显隐细滚动条）；小屏顶部横向滚动分类栏。个人偏好直接同步，系统策略显式保存并配合未保存脏检查与离开确认。 |
| **认证页** | [AuthView.tsx](../frontend/src/components/auth/AuthView.tsx)、[AuthView.css](../frontend/src/components/auth/AuthView.css) | 居中 `auth-card`；表单输入框高度放宽至 `3rem`（`max-md` 字号 `1rem` 防止移动端缩放）；`cloud` 配色与液态玻璃下自动隐藏额外光斑避免与画布背景冲突。 |

---

## 5. 公共组件选型与使用规范

### 5.1 按钮（[button.tsx](../frontend/src/components/ui/button.tsx)）

`Button` 默认 `type="button"` 并附带 `data-glass-button=""`（液态玻璃下带按压缩放反馈）。

- **语义变体 (`variant`)**：
  - `default`：页面/弹窗唯一主操作（如「新建任务」、「保存」、「应用」）。
  - `outline`：标准次操作、刷新、取消、页头/工具栏次级按钮。
  - `secondary`：弱强调填充次操作（自动附带 `.glass-button-default`）。
  - `glass`：需要玻璃表面质感的强调边框次按钮。
  - `ghost`：工具栏图标、辅助文字操作、清除筛选、折叠按钮。
  - `destructive`：确认弹窗中的高危确认动作（如「永久删除」、「退出登录」）。
  - `destructive-outline` / `destructive-ghost`：列表/面板中触发删除等高危操作的入口按钮。
  - `link`：内联文字链接样式动作。
- **尺寸 (`size`) 与触控高度**：
  - 桌面页头主按钮、筛选触发器、标准表单按钮：`h-9`（36px，对应 `size="md"` 或 `className="h-9"`）。
  - 卡片内常规按钮：`size="default"`（`h-8` 32px）或 `size="sm"`（`h-7` 28px）；微操作：`size="xs"`（`h-6` 24px）；图标按钮：`icon`（32px）/ `icon-sm`（28px）/ `icon-xs`（24px）。
  - **移动端与粗指针兜底**：在 `< 1024px`（`max-lg:` / `max-md:`）或 `@media (pointer: coarse)` 下，页头按钮、筛选控件、侧栏底部按钮、检查器表单控件与任务勾选按钮**必须保证 `44px`（`h-11` / `min-h-11` / `size-11`）最小触控区域**。

### 5.2 表单控件与选择器

- **输入框与文本域**：使用 `Input`（`h-9`）、`Textarea`（`min-h-16`）与 `Label`（`text-xs font-medium text-text-secondary`），后台搜索框复用 `SearchField`（含搜索图标与一键清空按钮）。
- **下拉选择器**：
  - 默认使用 Radix `Select`（[select.tsx](../frontend/src/components/ui/select.tsx)）。位于筛选工具栏且已选中非默认项时，必须给 `SelectTrigger` 标注 `data-filter-active` 以呈现统一的品牌选中外观。
  - 仅在需保留浏览器原生选择体验的紧凑场景（如批量操作、保存视图、讨论排序）使用 `<select className="native-select">`。
- **复选框与开关**：
  - 即时开关型布尔选项使用 `Switch`（[switch.tsx](../frontend/src/components/ui/switch.tsx)）。
  - 任务完成状态使用圆形 `TaskCheckMark`（[TaskCardParts.tsx](../frontend/src/components/tasks/TaskCardParts.tsx)）；多选列表复选框复用 [index.css](../frontend/src/index.css) 的自定义原生 `input[type="checkbox"]` 样式。
- **日期与时间选择**（[date-picker.tsx](../frontend/src/components/ui/date-picker.tsx)）：
  - 纯日期用 `DatePicker`（值格式 `YYYY-MM-DD`，保持日历日期语义，不做 UTC 偏移）。
  - 具体时间点用 `DateTimePicker`（UTC ISO 读写，支持 `timeZone`、快捷预设、`HH:mm` 严格校验与夏令时不存在时间拦截，点击「应用」才提交）。

### 5.3 标签页与分段切换

| 场景 | 规范实现 | 示例 |
| --- | --- | --- |
| 2 项等宽视图 / 范围切换 | `role="group"` + `data-glass-surface="segmented"` + `inline-grid grid-cols-2` + 子按钮 `aria-pressed` | 列表/看板、工作台个人/团队、7天/30天 |
| 3 项及以上单选条 | `role="radiogroup"` + `data-glass-surface="admin-pill-bar"`（或 `data-glass-surface="segmented" data-segmented-count="multi"`）+ `role="radio"` + `aria-checked` + 方向键 roving `tabIndex` | 后台趋势 7/14/30 天、看板分组切换 |
| 页内下划线主标签页 | Radix `Tabs` + `TabsList` 添加 `.underline-tabs.sliding-tabs` 并绑定 `useSlidingTabs(activeTab)`（[useSlidingTabs.ts](../frontend/src/lib/useSlidingTabs.ts)） | 设置页通知分组（本机通知 / 个人推送）。[团队推送](guide/notifications.md#配置团队群推送)位于团队设置中 |
| 局部胶囊标签页 | 默认 `Tabs` + `TabsList` + `TabsTrigger`（[tabs.tsx](../frontend/src/components/ui/tabs.tsx)） | 弹窗与检查器内部分区 |

### 5.4 浮层、确认框、反馈提示与 `z-index` 层级

**严格遵守以下层级阶梯**，避免弹窗遮挡下拉菜单或 Toast 无法点击：

| `z-index` | 组件类型 | 规范要点 |
| --- | --- | --- |
| `z-50` | `Dialog`、`Sheet`、`CommandDialog` | 模态表单用 `Dialog`（`max-w-lg` / 后台 `AdminDialog` `max-w-xl`）；详情/侧滑面板/移动筛选用 `Sheet`（`left`/`right`/`bottom`）。 |
| `z-[60]` | `AlertDialog` / `ConfirmDialog`、`SelectContent`、`PopoverContent`、`DropdownMenuContent` | 确保确认弹窗和下拉菜单可正常浮于 `Dialog`/`Sheet` 之上。所有破坏性或不可逆操作必须使用 `AlertDialog` 或 `ConfirmDialog`，**禁止使用 `window.confirm` / `window.alert`**。 |
| `z-[70]` | `TooltipContent` | 图标按钮及缩写元素应提供 `Tooltip` 说明，默认延迟 `300ms`。 |
| `z-[100]` | `Sonner` Toast（[ToastProvider.tsx](../frontend/src/components/ui/ToastProvider.tsx)） | 固定右下角（`bottom-right`），最多展示 4 条。统一经 `useToast().pushToast({ title, description, tone, action })` 触发（`info`/`success` 4200ms，`error` 5500ms）。所有自建 Radix 浮层须在 `onPointerDownOutside` / `onInteractOutside` / `onFocusOutside` 中调用 `isSonnerToastEvent(event)`（[radix.ts](../frontend/src/lib/radix.ts)），防止点击 Toast 误关弹窗。 |

### 5.5 筛选栏、空状态与状态指示

- **筛选栏**：复用 `FilterToolbar` + `MobileFilters`（[FilterToolbar.tsx](../frontend/src/components/FilterToolbar.tsx)），后台列表复用 `AdminListToolbar`（[AdminListToolbar.tsx](../frontend/src/components/admin/AdminListToolbar.tsx)）。
  - `≥ 1024px`：平铺筛选条件，选择即生效；已选筛选支持单条件清除与整栏重置。
  - `< 1024px`：按钮打开底部 `Sheet`，编辑草稿并由底部「重置 / 应用」控制提交；已应用条件以 `filterChipClass` 芯片展示在工具栏下方，点 × 即清除并将焦点归还筛选触发器。
- **空状态**：列表与表格统一使用 `.list-empty` + `.list-empty-icon`（`size-10 rounded-xl bg-accent`），文案说明为空原因；因筛选无结果时必须提供「重置筛选」按钮。
- **错误与加载态**：
  - 行内与表单错误：`role="alert"` + `text-danger-text`；卡片/区块级错误横幅用 `rounded-xl border border-destructive/25 bg-destructive-soft px-4 py-3 text-xs text-danger-text` 并附重试按钮。
  - 加载与异步反馈：状态文本标 `role="status"` 或 `aria-live="polite"`；刷新按钮在加载时设置 `aria-busy={true}` 并给 `RefreshCw` 图标加 `motion-safe:animate-spin`。
- **领域标识一致性**：
  - 任务优先级与状态的颜色圆点、柔底标签和本地化文案一律调用 [taskMeta.ts](../frontend/src/lib/taskMeta.ts)（`getPriorityMeta`、`getStatusMeta`）。
  - 用户头像一律使用 `Avatar`（[Avatar.tsx](../frontend/src/components/ui/Avatar.tsx)，支持 `xs`/`sm`/`md`/`lg`），状态点徽章使用 `StatusBadge`（[AdminControls.tsx](../frontend/src/components/admin/AdminControls.tsx)）或 `Badge`（[badge.tsx](../frontend/src/components/ui/badge.tsx)）。

---

## 6. 响应式断点、动效与无障碍规范

### 6.1 断点体系

| 断点 | CSS / JS 来源 | 核心行为变化 |
| --- | --- | --- |
| `≤ 380px` / `≤ 420px` | `max-[380px]:` / `max-[420px]:` | 压缩页头间距与字号，隐藏非核心计数/按钮文字防止横向溢出 |
| `640px` (`sm`) | Tailwind `sm:` | 常规横向内边距从 `px-4` 增至 `sm:px-6`，分页/按钮恢复文字标签 |
| `768px` (`md` / `48rem`) | Tailwind `md:` | 页头最小高度增至 `76px`；设置页由顶部横滚栏切为左侧双栏；后台多列表格由 2 列堆叠卡片切为标准表格 |
| `1024px` (`lg` / `64rem`) | `useIsDesktop()`（[useMediaQuery.ts](../frontend/src/lib/useMediaQuery.ts)） | **主桌面/移动分界点**：侧栏抽屉 ↔ 常驻可收起侧栏；移动筛选抽屉 ↔ 平铺筛选栏；44px 触控最小高度 ↔ 桌面紧凑高度；任务行操作按钮启用桌面悬停降透明 |
| `1440px` / `1920px` | `.task-list-width` | 任务列表阅读宽度按 `920px → 1040px → 1160px` 阶梯放宽 |

### 6.2 键盘、焦点恢复与输入法（IME）安全

- **全局快捷键**：
  - 桌面使用 `Ctrl + K` / `⌘ + K`（后台同时兼容 `/`）呼出搜索；工作区侧栏支持 `1–6` 切换智能视图。
  - 监听全局 `keydown` 时，必须同时排除：`event.defaultPrevented`、`event.isComposing || event.keyCode === 229`、`isTypingTarget(event.target)`（[taskMeta.ts](../frontend/src/lib/taskMeta.ts)）以及当前已有打开的弹窗/抽屉/菜单。
- **表单 Enter 保护**：任何绑定 `Enter` 提交或失焦的输入框/文本域，必须判断 `if (e.nativeEvent.isComposing || e.keyCode === 229) return`，避免中文输入法选词误触发。
- **焦点恢复**：
  - 弹窗/抽屉/命令面板/移动侧栏关闭，或侧栏在展开与收起态切换时，统一通过 [focusRestore.ts](../frontend/src/lib/focusRestore.ts) 的 `resolveFocusTarget`、`restoreFocusIfLost`、`isFocusableLiveElement` 恢复焦点，防止焦点掉回 `document.body`。
  - 仅在桌面或仅在移动显示的触发按钮，应标注 `data-viewport-only="desktop"` 或 `data-viewport-only="mobile"`，以便焦点恢复算法正确跳过不可见候选节点。
- **可见焦点与强制颜色模式**：禁止用 `outline-none` 移除焦点样式而不提供替代的 `focus-visible:ring-2 focus-visible:ring-ring` 或 `focus-visible:outline-2 focus-visible:outline-ring`；选中态在 `forced-colors: active` 下须保留系统 `Highlight` 轮廓。

### 6.3 动效克制与减弱动态效果

- 优先复用 [index.css](../frontend/src/index.css) 既有微动效：`animate-check-pop`（170ms）、`animate-fade-up`（150ms）、`animate-scale-in`（150ms）、`animate-slide-in-right`（220ms）、`.task-strike`（160ms）及 `.sliding-tabs`（220ms）。常规颜色过渡控制在 `120ms–160ms`。
- 所有非必要动画与过渡必须使用 `motion-safe:` / `motion-reduce:` 或置于 `@media (prefers-reduced-motion: no-preference)` 块内；系统开启 `prefers-reduced-motion: reduce` 时全局自动将动画缩短至瞬时完成。

---

## 7. 国际化、接口请求与状态一致性

### 7.1 国际化（[i18n/index.tsx](../frontend/src/lib/i18n/index.tsx)）

- 所有用户可见文案（含标题、按钮、占位符、Tooltip、`aria-label`、空状态、Toast 与错误提示）必须通过 `useI18n().t()` 渲染，禁止在组件中硬编码文案。
- 同步维护 [zh-CN.ts](../frontend/src/lib/i18n/locales/zh-CN.ts) 与 [en.ts](../frontend/src/lib/i18n/locales/en.ts)；`TranslationKey` 由 `zhCN` 自动推导，新增键缺失英文翻译会在 `typecheck` 阶段直接报错。
- 键名采用「模块.语义」点分结构（如 `header.*`、`settings.*`、`admin.*`、`push.*`、`common.*`），参数占位使用 `{name}` 形式。
- 未存储语言偏好时**固定默认 `zh-CN`**（不自动探测 `navigator.language`），切换语言后自动同步 `document.documentElement.lang`、`document.title` 与请求头 `API_LOCALE_HEADER`。

### 7.2 接口请求、异步一致性与本地存储

- **统一请求出口**：所有 API 调用走 [endpoints.ts](../frontend/src/api/endpoints.ts) 与 [client.ts](../frontend/src/api/client.ts)（自动处理 `credentials: "include"`、语言头、变更接口 CSRF 头、401 会话过期回调与 `ApiError` 封装）；错误文案提取用 `getErrorMessage(err)`，取消判断用 `isAbortError(err)`。
- **防竞态与隔离**：
  - 数据拉取 `useEffect` 必须接入 `AbortController`，在工作区/用户/筛选条件变更或组件卸载时取消旧请求并忽略过期回调。
  - 切换编辑对象（如切换任务、用户或团队）时隔离草稿状态；有未保存变更的表单离开前需触发脏检查拦截。
  - 乐观更新失败时只回滚该失败操作对应的状态，保留用户后续已提交或正在编辑的有效改动。
- **日期与时区**：调用 [dates.ts](../frontend/src/lib/dates.ts) 与 `DatePicker`/`DateTimePicker`；严禁对纯日期（`YYYY-MM-DD`）执行 `new Date("YYYY-MM-DD")` 式的隐式 UTC 解析造成跨时区跳日。
- **本地存储键**：统一以 `nexttodo_` 或 `nexttodo.<scope>.` 命名，所有 `localStorage` 读写必须用 `try/catch` 兜底，存储异常时保持内存态正常运行。

---

## 8. 常见反模式红线

| 禁止做法 | 正确做法 |
| --- | --- |
| 直接写 `bg-white`、`bg-slate-100`、`text-gray-500`、`#4f46e5` | 使用 `bg-card`、`bg-muted`、`text-muted-foreground`、`text-primary` 等语义令牌 |
| 在业务组件中直接手写 `backdrop-blur-* bg-white/70` 模仿毛玻璃 | 复用 `Card` 或挂载标准 `data-glass-surface`，将材质规则收敛在 [liquid-glass.css](../frontend/src/styles/liquid-glass.css) |
| 新建弹窗/确认框使用 `window.alert` / `window.confirm` 或手写 `fixed inset-0` 遮罩 | 使用 `Dialog`、`Sheet`、`AlertDialog` / `ConfirmDialog` |
| 引入新图标库或第二套组件库 | 复用 `lucide-react` 与 `@/components/ui/*` |
| 桌面端控件直接照搬到移动端，导致按钮高度仅 28px–32px | 在 `max-lg:` / `max-md:` / `pointer: coarse` 下确保主要交互控件达到 `44px` (`h-11` / `size-11`) |
| 在组件里直接写死中文/英文文案，或只改 `zh-CN.ts` 不改 `en.ts` | 全部走 `useI18n().t()`，双语字典同步增删改 |
| 监听 `Enter` / 全局快捷键时未排除输入法组合态与输入框焦点 | 统一判断 `isComposing || keyCode === 229` 与 `isTypingTarget(event.target)` |
| 弹窗/抽屉关闭后不管焦点，任其丢失到 `document.body` | 结合 Radix `onCloseAutoFocus` 与 [focusRestore.ts](../frontend/src/lib/focusRestore.ts) 归还焦点 |
| 仅在单一默认主题（浅色 Indigo）下验证样式 | 必须覆盖浅色、深色、代表性配色（含 `cloud`）以及液态玻璃开关状态 |

---

## 9. 新增或修改前端功能自查清单

提交或交付前端改动前，按以下清单逐项核对：

1. **视觉与主题**：无硬编码中性色/品牌色；浅色、深色、多套配色（尤其 `indigo` 与 `cloud`）及液态玻璃开启/关闭状态下对比度、边框和选中态均清晰可辨。
2. **布局与复用**：已复用 `AppShell`/`AppHeader`、`FilterToolbar`/`MobileFilters`、`SettingsLayout`/`SettingsCard`、`MetricCard`、`Table` 及 `@/components/ui/*`，未重复造轮子。
3. **响应式与触控**：检查桌面（`≥ 1024px`）、平板/过渡区（`768px–1024px`）与窄屏（`360px–420px`）；`1024px` 断点两侧切换无错位，移动端主操作与筛选满足 `44px` 触控热区，长文本不溢出。
4. **交互与无障碍**：`Tab` / `Shift+Tab` / `Escape` / 方向键可用，焦点环清晰，弹窗/抽屉关闭后焦点正确恢复，中文输入法组合态下按 `Enter` 不误提交，支持 `prefers-reduced-motion` 与高对比度模式。
5. **国际化与契约**：用户可见文案（含 `aria-label` 与错误提示）已双语同步至 `zh-CN.ts` 和 `en.ts`；接口类型来自 `@contracts/api`，无不安全 `any`。
6. **状态与测试**：异步请求具备取消/防竞态处理；按 [AGENTS.md](../AGENTS.md) 在仓库根目录依次通过：
   - `pnpm --dir frontend typecheck`
   - `pnpm --dir frontend build`
   - `pnpm --dir frontend test`
