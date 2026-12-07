using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Domain;

namespace NextTodo.Api.Data;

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
        if (await db.Users.AnyAsync(cancellationToken))
        {
            return;
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var alex = new User
        {
            Id = Guid.NewGuid(),
            Email = "alex@nexttodo.dev",
            DisplayName = "Alex Chen",
            AvatarColor = "#4F46E5",
            CreatedAt = now.AddDays(-14)
        };
        alex.PasswordHash = passwordHasher.HashPassword(alex, DemoPassword);

        var maya = new User
        {
            Id = Guid.NewGuid(),
            Email = "maya@nexttodo.dev",
            DisplayName = "Maya Lin",
            AvatarColor = "#10B981",
            CreatedAt = now.AddDays(-12)
        };
        maya.PasswordHash = passwordHasher.HashPassword(maya, DemoPassword);

        var workspace = new Workspace
        {
            Id = Guid.NewGuid(),
            Name = "NextTodo Team",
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
            Name = "Product Launch",
            Color = "#4F46E5",
            Description = "Q4 launch milestones, release readiness, and customer messaging.",
            SortOrder = 0,
            IsArchived = false,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-10)
        };

        var projectDesign = new Project
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "Design System",
            Color = "#EC4899",
            Description = "Typography scale, color tokens, and keyboard-first interactions.",
            SortOrder = 1,
            IsArchived = false,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-9)
        };

        var projectEng = new Project
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "Engineering",
            Color = "#0EA5E9",
            Description = "Backend reliability, SQLite durability, and test automation.",
            SortOrder = 2,
            IsArchived = false,
            CreatedByUserId = alex.Id,
            CreatedAt = now.AddDays(-8)
        };

        var tagFrontend = new Tag
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "frontend",
            NormalizedName = "frontend",
            Color = "#8B5CF6",
            CreatedAt = now.AddDays(-10)
        };

        var tagBackend = new Tag
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "backend",
            NormalizedName = "backend",
            Color = "#0EA5E9",
            CreatedAt = now.AddDays(-10)
        };

        var tagUrgentFix = new Tag
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "urgent-fix",
            NormalizedName = "urgent-fix",
            Color = "#EF4444",
            CreatedAt = now.AddDays(-10)
        };

        var tagDocs = new Tag
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            Name = "docs",
            NormalizedName = "docs",
            Color = "#10B981",
            CreatedAt = now.AddDays(-10)
        };

        var taskInbox1 = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspace.Id,
            ProjectId = null,
            Title = "Review customer onboarding interview notes",
            Description = "### Key themes to synthesize\n- Time-to-first-task should stay under 30 seconds\n- Highlight keyboard shortcuts (`N`, `Ctrl+K`, `V`)\n- Document recurring task expectations",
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
            Title = "Draft beta changelog announcement",
            Description = "Summarize smart views, Kanban drag-and-drop, and workspace role controls.",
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
            Title = "Weekly team sprint sync",
            Description = "Prepare agenda before standup:\n1. Shipped highlights\n2. Active blockers\n3. Priorities for next week",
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
            Title = "Verify SQLite WAL checkpoint and backup flow",
            Description = "Confirm `PRAGMA foreign_keys=ON` and WAL journal behavior under concurrent writes.",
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
            Title = "Prepare production environment checklist",
            Description = "- Rotate `Jwt__SigningKey`\n- Disable `Seed__EnableDemoData`\n- Configure production `Cors__AllowedOrigins`",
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
            Title = "Finalize launch landing page copy",
            Description = "## Final QA checklist\n- Hero headline clarity\n- Dark mode screenshot contrast\n- Pricing & team workspace FAQ",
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
            Title = "Refine dark mode hairline borders and focus rings",
            Description = "Check WCAG AA contrast on `#0D0F12` canvas and `#14171D` elevated panels.",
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
            Title = "Establish typography scale & spacing tokens",
            Description = "Defined tabular numerals for counters and due dates across sidebar and board cards.",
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
            Title = "Set up CI build and integration test pipeline",
            Description = "Automated backend API integration tests and frontend typecheck verification.",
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
                Title = "Collect shipped demo highlights",
                IsCompleted = true,
                Position = 0,
                CreatedAt = now.AddDays(-2)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskRecurring.Id,
                Title = "Review active sprint blockers",
                IsCompleted = false,
                Position = 1,
                CreatedAt = now.AddDays(-2)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskRecurring.Id,
                Title = "Share action items in team channel",
                IsCompleted = false,
                Position = 2,
                CreatedAt = now.AddDays(-2)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskDueReminder.Id,
                Title = "Proofread hero headline and subcopy",
                IsCompleted = true,
                Position = 0,
                CreatedAt = now.AddDays(-3)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskDueReminder.Id,
                Title = "Verify mobile viewport screenshots",
                IsCompleted = true,
                Position = 1,
                CreatedAt = now.AddDays(-2)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskDueReminder.Id,
                Title = "Get final sign-off from Maya",
                IsCompleted = false,
                Position = 2,
                CreatedAt = now.AddDays(-1)
            },
            new Subtask
            {
                Id = Guid.NewGuid(),
                TaskId = taskDone1.Id,
                Title = "Audit light and dark contrast ratios",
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
                Title = "Alex Chen assigned you a task",
                Message = taskUpcomingDesign.Title,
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
