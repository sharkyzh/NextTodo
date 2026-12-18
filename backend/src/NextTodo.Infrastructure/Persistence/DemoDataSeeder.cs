using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NextTodo.Domain;
using NextTodo.Application.Common;

namespace NextTodo.Infrastructure.Persistence;

// T1: Local development demo workspace and accounts seeder (disable via Seed__EnableDemoData=false in production)
public sealed class DemoDataSeeder(
    NextTodoDbContext db,
    IPasswordHasher<User> passwordHasher,
    TimeProvider timeProvider)
{
    public const string DemoPassword = "Password123!"; // T1
    public const string DemoWorkspaceInviteCode = "NEXTTEAM01"; // T1

    public async Task SeedIfEmptyAsync(CancellationToken cancellationToken = default)
    {
        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);
        if (await db.Users.AnyAsync(cancellationToken))
        {
            return;
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;

        var alex = new User
        {
            Id = Guid.NewGuid(),
            Email = "alex@nexttodo.dev",
            Username = "alex",
            DisplayName = "陈宇",
            AvatarColor = "#4F46E5",
            Locale = "zh-CN",
            CreatedAt = now.AddDays(-14)
        };
        alex.PasswordHash = passwordHasher.HashPassword(alex, DemoPassword);

        var maya = new User
        {
            Id = Guid.NewGuid(),
            Email = "maya@nexttodo.dev",
            Username = "maya",
            DisplayName = "林雅",
            AvatarColor = "#10B981",
            Locale = "zh-CN",
            CreatedAt = now.AddDays(-12)
        };
        maya.PasswordHash = passwordHasher.HashPassword(maya, DemoPassword);

        var workspace = new Workspace
        {
            Id = Guid.NewGuid(),
            Name = "NextTodo 团队",
            InviteCode = DemoWorkspaceInviteCode,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-14)
        };

        var members = new[]
        {
            new WorkspaceMember
            {
                WorkspaceId = workspace.Id,
                UserId = alex.Id,
                Role = WorkspaceRole.Admin,
                JoinedAt = now.AddDays(-14)
            },
            new WorkspaceMember
            {
                WorkspaceId = workspace.Id,
                UserId = maya.Id,
                Role = WorkspaceRole.Member,
                JoinedAt = now.AddDays(-12)
            }
        };

        var projectLaunch = new Project
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "产品发布",
            Color = "#4F46E5",
            Description = "第四季度发布里程碑、上线准备和客户沟通。",
            SortOrder = 0,
            IsArchived = false,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-10)
        };

        var projectDesign = new Project
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "设计系统",
            Color = "#EC4899",
            Description = "字号规范、颜色变量和键盘交互。",
            SortOrder = 1,
            IsArchived = false,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-9)
        };

        var projectEng = new Project
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "工程研发",
            Color = "#0EA5E9",
            Description = "后端可靠性、SQLite 数据持久性和自动化测试。",
            SortOrder = 2,
            IsArchived = false,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-8)
        };

        var tagFrontend = new Tag
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "前端",
            NormalizedName = "前端",
            Color = "#8B5CF6",
            CreatedAt = now.AddDays(-10)
        };

        var tagBackend = new Tag
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "后端",
            NormalizedName = "后端",
            Color = "#0EA5E9",
            CreatedAt = now.AddDays(-10)
        };

        var tagUrgentFix = new Tag
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "紧急修复",
            NormalizedName = "紧急修复",
            Color = "#EF4444",
            CreatedAt = now.AddDays(-10)
        };

        var tagDocs = new Tag
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "文档",
            NormalizedName = "文档",
            Color = "#10B981",
            CreatedAt = now.AddDays(-10)
        };

        var taskInbox1 = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = null,
            Title = "整理客户上手访谈记录",
            Description = "### 重点整理\n- 将创建首个任务的时间控制在 30 秒内\n- 突出键盘快捷键（`N`、`Ctrl+K`、`V`）\n- 记录用户对重复任务的需求",
            Status = TodoTaskStatus.Todo,
            Priority = TaskPriority.Medium,
            Position = 0,
            AssigneeId = alex.Id,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-2),
            UpdatedAt = now.AddDays(-1)
        };

        var taskInbox2 = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = null,
            Title = "起草测试版更新公告",
            Description = "概述智能视图、看板拖放和工作区成员权限。",
            Status = TodoTaskStatus.Todo,
            Priority = TaskPriority.Low,
            Position = 1,
            AssigneeId = null,
            CreatedByUserId = maya.Id,
            CreatedAt = now.AddDays(-1),
            UpdatedAt = now.AddDays(-1)
        };

        var taskRecurring = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = projectLaunch.Id,
            Title = "团队每周迭代例会",
            Description = "会前准备议程：\n1. 本周交付亮点\n2. 当前阻碍\n3. 下周重点",
            Status = TodoTaskStatus.Todo,
            Priority = TaskPriority.Medium,
            Position = 2,
            DueAt = now.AddHours(2),
            RemindAt = now.AddHours(1),
            RecurrenceRule = RecurrenceRule.Weekly,
            RecurrenceInterval = 1,
            AssigneeId = alex.Id,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-7),
            UpdatedAt = now.AddHours(-3)
        };

        var taskTodayEng = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = projectEng.Id,
            Title = "验证 SQLite WAL 检查点与备份流程",
            Description = "确认 `PRAGMA foreign_keys=ON` 生效，并检查并发写入时 WAL 日志的行为。",
            Status = TodoTaskStatus.Todo,
            Priority = TaskPriority.High,
            Position = 3,
            DueAt = now.AddHours(4),
            AssigneeId = alex.Id,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-3),
            UpdatedAt = now.AddHours(-6)
        };

        var taskUpcomingEng = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = projectEng.Id,
            Title = "准备生产环境检查清单",
            Description = "- 轮换 `Jwt__SigningKey`\n- 关闭 `Seed__EnableDemoData`\n- 配置生产环境的 `Cors__AllowedOrigins`",
            Status = TodoTaskStatus.Todo,
            Priority = TaskPriority.High,
            Position = 4,
            DueAt = now.AddDays(4),
            RemindAt = now.AddDays(3),
            AssigneeId = alex.Id,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-2),
            UpdatedAt = now.AddDays(-1)
        };

        var taskDueReminder = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = projectLaunch.Id,
            Title = "定稿发布落地页文案",
            Description = "## 最终验收清单\n- 首屏标题清晰易懂\n- 深色模式截图对比度达标\n- 确认定价和团队工作区常见问题",
            Status = TodoTaskStatus.InProgress,
            Priority = TaskPriority.Urgent,
            Position = 0,
            DueAt = now.AddHours(3),
            RemindAt = now.AddMinutes(-5),
            ReminderSentAt = null,
            AssigneeId = alex.Id,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-4),
            UpdatedAt = now.AddHours(-1)
        };

        var taskUpcomingDesign = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = projectDesign.Id,
            Title = "优化深色模式的细边框和焦点轮廓",
            Description = "检查 `#0D0F12` 背景和 `#14171D` 面板的对比度是否符合 WCAG AA。",
            Status = TodoTaskStatus.InProgress,
            Priority = TaskPriority.Medium,
            Position = 1,
            DueAt = now.AddDays(2),
            AssigneeId = maya.Id,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-3),
            UpdatedAt = now.AddHours(-5)
        };

        var taskDone1 = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = projectDesign.Id,
            Title = "制定字号层级和间距规范",
            Description = "侧栏和看板卡片的计数与截止日期统一使用等宽数字。",
            Status = TodoTaskStatus.Done,
            Priority = TaskPriority.Medium,
            Position = 0,
            DueAt = now.AddDays(-1),
            AssigneeId = maya.Id,
            CreatedByUserId = maya.Id,
            CompletedAt = now.AddHours(-18),
            CreatedAt = now.AddDays(-6),
            UpdatedAt = now.AddHours(-18)
        };

        var taskDone2 = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = projectEng.Id,
            Title = "搭建 CI 构建和集成测试流程",
            Description = "自动运行后端 API 集成测试和前端类型检查。",
            Status = TodoTaskStatus.Done,
            Priority = TaskPriority.High,
            Position = 1,
            DueAt = now.AddDays(-2),
            AssigneeId = alex.Id,
            CreatedByUserId = alex.Id,
            CompletedAt = now.AddDays(-2),
            CreatedAt = now.AddDays(-8),
            UpdatedAt = now.AddDays(-2)
        };

        var subtasks = new[]
        {
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskRecurring.Id,
                Title = "汇总已交付的演示亮点",
                IsCompleted = true,
                Position = 0,
                CreatedAt = now.AddDays(-2)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskRecurring.Id,
                Title = "梳理当前迭代的阻碍",
                IsCompleted = false,
                Position = 1,
                CreatedAt = now.AddDays(-2)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskRecurring.Id,
                Title = "在团队频道分享行动项",
                IsCompleted = false,
                Position = 2,
                CreatedAt = now.AddDays(-2)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskDueReminder.Id,
                Title = "校对首屏标题和副文案",
                IsCompleted = true,
                Position = 0,
                CreatedAt = now.AddDays(-3)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskDueReminder.Id,
                Title = "核对移动端截图",
                IsCompleted = true,
                Position = 1,
                CreatedAt = now.AddDays(-2)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskDueReminder.Id,
                Title = $"请{maya.DisplayName}做最终确认",
                IsCompleted = false,
                Position = 2,
                CreatedAt = now.AddDays(-1)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskDone1.Id,
                Title = "检查浅色和深色模式的对比度",
                IsCompleted = true,
                Position = 0,
                CreatedAt = now.AddDays(-5)
            }
        };

        var taskTags = new[]
        {
            new TaskTag { TaskId = taskInbox1.Id, TagId = tagDocs.Id },
            new TaskTag { TaskId = taskRecurring.Id, TagId = tagDocs.Id },
            new TaskTag { TaskId = taskTodayEng.Id, TagId = tagBackend.Id },
            new TaskTag { TaskId = taskUpcomingEng.Id, TagId = tagBackend.Id },
            new TaskTag { TaskId = taskDueReminder.Id, TagId = tagFrontend.Id },
            new TaskTag { TaskId = taskDueReminder.Id, TagId = tagUrgentFix.Id },
            new TaskTag { TaskId = taskUpcomingDesign.Id, TagId = tagFrontend.Id },
            new TaskTag { TaskId = taskDone1.Id, TagId = tagFrontend.Id },
            new TaskTag { TaskId = taskDone1.Id, TagId = tagDocs.Id },
            new TaskTag { TaskId = taskDone2.Id, TagId = tagBackend.Id }
        };

        var notifications = new[]
        {
            new Notification
            {
                Id = Guid.NewGuid(),
                WorkspaceId = workspace.Id,
                UserId = maya.Id,
                TaskId = taskUpcomingDesign.Id,
                Type = NotificationType.TaskAssigned,
                Title = BackendMessages.TaskAssignedTitle(alex.DisplayName).In(maya.Locale),
                Message = taskUpcomingDesign.Title,
                ActorDisplayName = alex.DisplayName,
                TaskTitle = taskUpcomingDesign.Title,
                HasDueAt = null,
                IsRead = false,
                CreatedAt = now.AddHours(-5)
            }
        };

        db.Users.AddRange(alex, maya);
        db.Workspaces.Add(workspace);
        db.WorkspaceMembers.AddRange(members);
        db.Projects.AddRange(projectLaunch, projectDesign, projectEng);
        db.Tags.AddRange(tagFrontend, tagBackend, tagUrgentFix, tagDocs);
        db.Tasks.AddRange(
            taskInbox1,
            taskInbox2,
            taskRecurring,
            taskTodayEng,
            taskUpcomingEng,
            taskDueReminder,
            taskUpcomingDesign,
            taskDone1,
            taskDone2);
        db.Subtasks.AddRange(subtasks);
        db.TaskTags.AddRange(taskTags);
        db.Notifications.AddRange(notifications);

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
    }
}
