using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Notifications;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Application.Tasks;

public sealed class TaskUseCases(
    ITaskStore tasks,
    IUserStore users,
    IReminderMail mail,
    INotificationStore notifications,
    WorkspaceAccessService access,
    RecurrenceService recurrenceService,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
{
    private const int MaxDescriptionLength = 20000;
    private const int MaxRecurrenceInterval = 3650;

    public async Task<ListResponse<TaskDto>> ListAsync(
        Guid userId,
        Guid wid,
        string? view,
        string? projectId,
        string? tagId,
        string? assigneeId,
        string? status,
        string? priority,
        string? q,
        int? tzOffsetMinutes,
        DateTimeOffset? dueFrom,
        DateTimeOffset? dueBefore,
        bool includeCompleted,
        bool includeArchived,
        int? limit,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var parsedView = ParseSmartView(view);
        var parsedStatus = ParseTaskStatus(status);
        var parsedPriority = ParseTaskPriority(priority);
        var parsedProjectId = ParseOptionalGuid(projectId, "projectId");
        var parsedTagId = ParseOptionalGuid(tagId, "tagId");
        if (dueFrom >= dueBefore)
        {
            throw UseCaseException.ValidationField("dueBefore", BackendMessages.InvalidDueRange);
        }

        var utcNow = timeProvider.GetUtcNow().UtcDateTime;
        var localTomorrowStartUtc = TimeZoneHelper.GetLocalTomorrowStartUtc(utcNow, tzOffsetMinutes);

        var assignee = assigneeId?.Trim();
        var unassignedOnly = string.Equals(assignee, "unassigned", StringComparison.OrdinalIgnoreCase);
        Guid? parsedAssignee = null;
        if (string.Equals(assignee, "me", StringComparison.OrdinalIgnoreCase))
        {
            parsedAssignee = userId;
        }
        else if (!unassignedOnly && !string.IsNullOrEmpty(assignee))
        {
            if (!Guid.TryParse(assignee, out var assigneeGuid))
            {
                throw UseCaseException.ValidationField("assigneeId", BackendMessages.InvalidAssigneeFilter);
            }

            parsedAssignee = assigneeGuid;
        }

        var filter = new TaskListFilter(
            wid, parsedView, parsedProjectId, parsedTagId, parsedAssignee, unassignedOnly,
            parsedStatus, parsedPriority, q?.Trim(), utcNow, localTomorrowStartUtc,
            dueFrom?.UtcDateTime, dueBefore?.UtcDateTime, includeCompleted, includeArchived, limit);
        var items = await tasks.ListTasksAsync(filter, cancellationToken);
        return new ListResponse<TaskDto>(items.Select(task => task.ToDto(utcNow)).ToList());
    }

    public async Task<TaskDto> GetByIdAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var task = await tasks.FindTaskAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        return task.ToDto(timeProvider.GetUtcNow().UtcDateTime);
    }

    public async Task<TaskDto> CreateAsync(
        Guid userId,
        Guid wid,
        CreateTaskRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<BackendMessage>>();
        var title = request.Title?.Trim() ?? string.Empty;
        var description = request.Description ?? string.Empty;
        var status = request.Status ?? TodoTaskStatus.Todo;
        var priority = request.Priority ?? TaskPriority.None;
        var recurrenceRule = request.RecurrenceRule ?? RecurrenceRule.None;
        var recurrenceInterval = request.RecurrenceInterval ?? 1;
        var subtaskTitles = request.SubtaskTitles ?? [];
        if (subtaskTitles.Length > 200)
        {
            InputValidation.AddError(errors, "subtaskTitles", new("最多添加 200 个子任务。", "Up to 200 subtasks are allowed."));
        }
        if (subtaskTitles.Any(item => string.IsNullOrWhiteSpace(item) || item.Trim().Length > 200))
        {
            InputValidation.AddError(errors, "subtaskTitles", BackendMessages.SubtaskTitleRequired);
        }

        if (string.IsNullOrWhiteSpace(title) || title.Length > 200)
        {
            InputValidation.AddError(errors, "title", BackendMessages.TaskTitleRequired);
        }

        if (description.Length > MaxDescriptionLength)
        {
            InputValidation.AddError(errors, "description", BackendMessages.TaskDescriptionTooLong(MaxDescriptionLength));
        }

        if (recurrenceInterval < 1 || recurrenceInterval > MaxRecurrenceInterval)
        {
            InputValidation.AddError(errors, "recurrenceInterval", BackendMessages.InvalidRecurrenceInterval(MaxRecurrenceInterval));
        }

        InputValidation.ThrowIfErrors(errors);

        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        await access.ValidateProjectInWorkspaceAsync(wid, request.ProjectId, cancellationToken);
        await access.ValidateAssigneeInWorkspaceAsync(wid, request.AssigneeId, cancellationToken);
        var validTagIds = await access.ValidateTagsInWorkspaceAsync(wid, request.TagIds, cancellationToken);

        var maxPosition = await tasks.GetMaxTaskPositionAsync(wid, status, excludedTaskId: null, cancellationToken);

        var task = new TodoTask
        {
            Id = Guid.NewGuid(),
            WorkspaceId = wid,
            ProjectId = request.ProjectId,
            Title = title,
            Description = description,
            Status = status,
            Priority = priority,
            Position = (maxPosition ?? -1) + 1,
            DueAt = request.DueAt?.UtcDateTime,
            PlannedStartAt = request.PlannedStartAt?.UtcDateTime,
            PlannedEndAt = request.PlannedEndAt?.UtcDateTime,
            EmailReminder = request.EmailReminder,
            RecurrenceTimeZone = request.RecurrenceTimeZone,
            RepeatFromCompletion = request.RepeatFromCompletion,
            RecurrenceRemaining = request.RecurrenceRemaining,
            RemindAt = request.RemindAt?.UtcDateTime,
            ReminderSentAt = null,
            RecurrenceRule = recurrenceRule,
            RecurrenceInterval = recurrenceInterval,
            RecurrenceEndAt = request.RecurrenceEndAt?.UtcDateTime,
            RecurrenceSpawnedTaskId = null,
            AssigneeId = request.AssigneeId,
            CreatedByUserId = userId,
            CompletedAt = status == TodoTaskStatus.Done ? now : null,
            CreatedAt = now,
            UpdatedAt = now
        };

        TaskScheduling.Validate(task, request.ReminderOffsets ?? [], request.RecurrenceWeekdays ?? [], now);
        if (task.EmailReminder) EnsureEmailAvailable(task, userId);
        foreach (var item in subtaskTitles)
        {
            task.Subtasks.Add(new Subtask
            {
                Id = Guid.NewGuid(), TaskId = task.Id, Title = item.Trim(),
                Position = task.Subtasks.Count, CreatedAt = now
            });
        }

        foreach (var tagId in validTagIds)
        {
            task.TaskTags.Add(new TaskTag { TaskId = task.Id, TagId = tagId });
        }

        tasks.Add(task);
        notifications.QueueTaskCreatedPush(task);

        if (task.AssigneeId is not null && task.AssigneeId.Value != userId)
        {
            await AddTaskAssignedNotificationAsync(wid, userId, task.AssigneeId.Value, task, now, cancellationToken);
        }

        tasks.RecordActivity(userId, now);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        var created = await tasks.GetSavedTaskAsync(wid, task.Id, cancellationToken);

        return created.ToDto(now);
    }

    public async Task<TaskMutationResponse> UpdateAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        UpdateTaskRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<BackendMessage>>();

        if (request.Title.HasValue)
        {
            var t = request.Title.Value?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(t) || t.Length > 200)
            {
                InputValidation.AddError(errors, "title", BackendMessages.InvalidTaskTitleLength);
            }
        }

        if (request.Description.HasValue)
        {
            if (request.Description.Value is null)
            {
                InputValidation.AddError(errors, "description", BackendMessages.NullTaskDescription);
            }
            else if (request.Description.Value.Length > MaxDescriptionLength)
            {
                InputValidation.AddError(errors, "description", BackendMessages.TaskDescriptionTooLong(MaxDescriptionLength));
            }
        }

        if (request.RecurrenceInterval.HasValue
            && (request.RecurrenceInterval.Value < 1 || request.RecurrenceInterval.Value > MaxRecurrenceInterval))
        {
            InputValidation.AddError(errors, "recurrenceInterval", BackendMessages.InvalidRecurrenceInterval(MaxRecurrenceInterval));
        }

        if (request.TagIds.HasValue && request.TagIds.Value is null)
        {
            InputValidation.AddError(errors, "tagIds", BackendMessages.NullTagIds);
        }

        InputValidation.ThrowIfErrors(errors);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        Guid? spawnedTaskId = null;

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        if (request.ProjectId.HasValue)
        {
            await access.ValidateProjectInWorkspaceAsync(wid, request.ProjectId.Value, cancellationToken);
        }

        if (request.AssigneeId.HasValue)
        {
            await access.ValidateAssigneeInWorkspaceAsync(wid, request.AssigneeId.Value, cancellationToken);
        }

        List<Guid>? validatedTagIds = null;
        if (request.TagIds.HasValue)
        {
            validatedTagIds = await access.ValidateTagsInWorkspaceAsync(wid, request.TagIds.Value, cancellationToken);
        }

        var task = await tasks.FindTaskGraphForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        var previousAssigneeId = task.AssigneeId;
        if (request.SkipOccurrence && (request.Status.HasValue || task.Status == TodoTaskStatus.Done))
            throw UseCaseException.ValidationField("skipOccurrence",
                new("仅可跳过未完成的重复任务，不能同时更改状态。", "Only open recurring tasks can be skipped, without changing status."));

        if (request.Title.HasValue)
        {
            task.Title = request.Title.Value!.Trim();
        }

        if (request.Description.HasValue)
        {
            task.Description = request.Description.Value!;
        }

        if (request.ProjectId.HasValue)
        {
            task.ProjectId = request.ProjectId.Value;
        }

        if (request.Priority.HasValue)
        {
            task.Priority = request.Priority.Value;
        }

        TaskScheduling.Apply(task, request, now);

        if (request.RemindAt.HasValue)
        {
            var newRemindAt = request.RemindAt.Value?.UtcDateTime;
            if (newRemindAt != task.RemindAt)
            {
                task.RemindAt = newRemindAt;
                task.ReminderSentAt = null;
            }
        }

        if (request.RecurrenceInterval.HasValue)
        {
            task.RecurrenceInterval = request.RecurrenceInterval.Value;
        }

        if (request.RecurrenceEndAt.HasValue)
        {
            task.RecurrenceEndAt = request.RecurrenceEndAt.Value?.UtcDateTime;
        }
        if (request.SkipOccurrence) RecurrenceService.SkipOccurrence(task, now);

        if (request.AssigneeId.HasValue)
        {
            task.AssigneeId = request.AssigneeId.Value;
        }
        if (request.EmailReminder is { HasValue: true, Value: true })
            EnsureEmailAvailable(task, userId);
        else if (task.AssigneeId != previousAssigneeId)
            task.EmailReminder = false;

        if (validatedTagIds is not null)
        {
            var desiredSet = validatedTagIds.ToHashSet();
            var existingLinks = task.TaskTags.ToList();

            foreach (var existing in existingLinks)
            {
                if (!desiredSet.Contains(existing.TagId))
                {
                    task.TaskTags.Remove(existing);
                    tasks.Remove(existing);
                }
            }

            var existingSet = existingLinks.Select(e => e.TagId).ToHashSet();
            foreach (var tagId in validatedTagIds)
            {
                if (!existingSet.Contains(tagId))
                {
                    var link = new TaskTag { TaskId = task.Id, TagId = tagId };
                    task.TaskTags.Add(link);
                    tasks.Add(link);
                }
            }
        }

        var becameCompleted = false;
        if (request.Status.HasValue && request.Status.Value != task.Status)
        {
            var targetStatus = request.Status.Value;
            var maxTargetPosition = await tasks.GetMaxTaskPositionAsync(wid, targetStatus, task.Id, cancellationToken);
            becameCompleted = ChangeStatusAndNotify(task, targetStatus, now);
            task.Position = (maxTargetPosition ?? -1) + 1;
        }

        if (task.AssigneeId != previousAssigneeId
            && task.AssigneeId is not null
            && task.AssigneeId.Value != userId)
        {
            await AddTaskAssignedNotificationAsync(wid, userId, task.AssigneeId.Value, task, now, cancellationToken);
        }

        if (becameCompleted)
        {
            var spawned = await recurrenceService.TrySpawnNextOccurrenceAsync(task, now, cancellationToken);
            spawnedTaskId = spawned?.Id;
        }

        task.UpdatedAt = now;

        tasks.RecordActivity(userId, now);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        var updatedTask = await tasks.GetSavedTaskAsync(wid, task.Id, cancellationToken);

        TaskDto? spawnedDto = null;
        if (spawnedTaskId is not null)
        {
            var spawnedEntity = await tasks.GetSavedTaskAsync(wid, spawnedTaskId.Value, cancellationToken);
            spawnedDto = spawnedEntity.ToDto(now);
        }

        return new TaskMutationResponse(updatedTask.ToDto(now), spawnedDto);
    }

    private void EnsureEmailAvailable(TodoTask task, Guid userId)
    {
        if ((task.AssigneeId ?? task.CreatedByUserId) != userId)
            throw UseCaseException.Forbidden("EMAIL_RECIPIENT_ONLY",
                new("只能为自己开启邮件提醒。", "You may only enable email reminders for yourself."));
        if (!mail.Configured)
            throw UseCaseException.ValidationField("emailReminder",
                new("尚未配置 SMTP，请联系管理员。", "Ask your administrator to configure SMTP first."));
    }

    public async Task<ReorderTasksResponse> ReorderAsync(
        Guid userId,
        Guid wid,
        ReorderTasksRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<BackendMessage>>();
        if (request.Status is null)
        {
            InputValidation.AddError(errors, "status", BackendMessages.TargetStatusRequired);
        }

        if (request.OrderedTaskIds is null)
        {
            InputValidation.AddError(errors, "orderedTaskIds", BackendMessages.TaskOrderRequired);
        }
        else if (request.OrderedTaskIds.Count != request.OrderedTaskIds.Distinct().Count())
        {
            InputValidation.AddError(errors, "orderedTaskIds", BackendMessages.DuplicateTaskIds);
        }

        InputValidation.ThrowIfErrors(errors);

        var targetStatus = request.Status!.Value;
        var orderedIds = request.OrderedTaskIds!;
        var referencedIds = orderedIds.ToHashSet();
        if (request.MovedTaskId is not null)
        {
            referencedIds.Add(request.MovedTaskId.Value);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        Guid? spawnedTaskId = null;

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        if (request.HasTargetProjectId)
        {
            await access.ValidateProjectInWorkspaceAsync(wid, request.TargetProjectId, cancellationToken);
        }

        var referencedTasks = referencedIds.Count == 0
            ? []
            : await tasks.ListTasksByIdForUpdateAsync(wid, referencedIds, cancellationToken);

        if (referencedTasks.Count != referencedIds.Count)
        {
            throw UseCaseException.InvalidInput(
                "INVALID_REFERENCE",
                BackendMessages.TasksOutsideWorkspace,
                new Dictionary<string, BackendMessage[]> { ["orderedTaskIds"] = [BackendMessages.InvalidTaskReferences] });
        }

        // A stale ordering must never undo another member's status change.
        if (referencedTasks.Any(t => t.Id != request.MovedTaskId && t.Status != targetStatus))
        {
            throw UseCaseException.Conflict("TASK_ORDER_CONFLICT", BackendMessages.TaskOrderConflict);
        }

        var taskById = referencedTasks.ToDictionary(t => t.Id);

        if (request.MovedTaskId is not null)
        {
            var movedTask = taskById[request.MovedTaskId.Value];
            if (request.HasTargetProjectId)
            {
                movedTask.ProjectId = request.TargetProjectId;
            }

            if (ChangeStatusAndNotify(movedTask, targetStatus, now))
            {
                var spawned = await recurrenceService.TrySpawnNextOccurrenceAsync(movedTask, now, cancellationToken);
                spawnedTaskId = spawned?.Id;
            }

            movedTask.UpdatedAt = now;
        }

        var finalSequenceIds = new List<Guid>(orderedIds);
        if (request.MovedTaskId is not null && !orderedIds.Contains(request.MovedTaskId.Value))
        {
            finalSequenceIds.Add(request.MovedTaskId.Value);
        }

        var remainingTasks = await tasks.ListRemainingTasksForUpdateAsync(wid, targetStatus, referencedIds, cancellationToken);

        var position = 0;
        foreach (var id in finalSequenceIds)
        {
            var task = taskById[id];
            if (task.Position != position)
            {
                task.Position = position;
                task.UpdatedAt = now;
            }
            position++;
        }

        foreach (var task in remainingTasks)
        {
            if (task.Position != position)
            {
                task.Position = position;
            }
            position++;
        }

        tasks.RecordActivity(userId, now);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        var returnedIds = finalSequenceIds;
        var reloadedTasks = returnedIds.Count == 0
            ? []
            : await tasks.ListTasksByIdAsync(wid, returnedIds, cancellationToken);

        var reloadedById = reloadedTasks.ToDictionary(t => t.Id);
        var orderedDtos = returnedIds
            .Where(reloadedById.ContainsKey)
            .Select(id => reloadedById[id].ToDto(now))
            .ToList();

        TaskDto? spawnedDto = null;
        if (spawnedTaskId is not null)
        {
            var spawnedEntity = await tasks.GetSavedTaskAsync(wid, spawnedTaskId.Value, cancellationToken);
            spawnedDto = spawnedEntity.ToDto(now);
        }

        return new ReorderTasksResponse(orderedDtos, spawnedDto);
    }

    public async Task<TaskDto> ArchiveAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);
        var task = await tasks.FindTaskGraphForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        if (task.Status != TodoTaskStatus.Done)
        {
            throw UseCaseException.Conflict("TASK_NOT_COMPLETED", BackendMessages.TaskMustBeCompletedToArchive);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        if (!task.IsArchived(now))
        {
            task.ManuallyArchivedAt = now;
            task.UpdatedAt = now;
            tasks.RecordActivity(userId, now);
            await unitOfWork.SaveChangesAsync(cancellationToken);
        }

        await tx.CommitAsync(cancellationToken);
        return task.ToDto(now);
    }

    public async Task<TaskDto> SnoozeAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        SnoozeTaskRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        if (request.Minutes is null || request.Minutes.Value < 1 || request.Minutes.Value > 43200)
        {
            throw UseCaseException.ValidationField("minutes", BackendMessages.InvalidSnoozeDuration);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        var task = await tasks.FindTaskForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        task.RemindAt = now.AddMinutes(request.Minutes.Value);
        task.ReminderSentAt = null;
        task.UpdatedAt = now;

        await notifications.MarkUnreadNotificationsReadAsync(wid, userId, now, tid, cancellationToken);

        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        var updated = await tasks.GetSavedTaskAsync(wid, tid, cancellationToken);

        return updated.ToDto(now);
    }

    public async Task DeleteAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
    {
        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        var membership = await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var task = await tasks.FindTaskForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        if (membership.Role != WorkspaceRole.Admin && task.CreatedByUserId != userId)
        {
            throw UseCaseException.Forbidden("FORBIDDEN", BackendMessages.CannotDeleteTask);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        task.DeletedAt = now;
        task.UpdatedAt = now;
        await notifications.UnlinkTaskAsync(wid, tid, cancellationToken);
        notifications.QueueTaskDeletedPush(task, now);
        tasks.RecordActivity(userId, now);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
    }

    private bool ChangeStatusAndNotify(TodoTask task, TodoTaskStatus targetStatus, DateTime now)
    {
        var previousStatus = task.Status;
        var becameCompleted = task.ChangeStatus(targetStatus, now);
        if (task.Status != previousStatus)
        {
            notifications.QueueTaskStatusChangePush(task, previousStatus, now);
        }
        return becameCompleted;
    }

    private async Task AddTaskAssignedNotificationAsync(
        Guid workspaceId,
        Guid actorUserId,
        Guid assigneeId,
        TodoTask task,
        DateTime now,
        CancellationToken cancellationToken)
    {
        var recipientLocale = await users.GetUserLocaleAsync(assigneeId, cancellationToken);
        var locale = LocaleHelper.NormalizeStoredLocale(recipientLocale);

        var actorName = await users.GetUserDisplayNameAsync(actorUserId, cancellationToken);
        if (string.IsNullOrWhiteSpace(actorName))
        {
            actorName = BackendMessages.Teammate.In(locale);
        }

        notifications.Add(new Notification
        {
            Id = Guid.NewGuid(),
            WorkspaceId = workspaceId,
            UserId = assigneeId,
            TaskId = task.Id,
            Type = NotificationType.TaskAssigned,
            Title = BackendMessages.Truncate(
                BackendMessages.TaskAssignedTitle(actorName).In(locale),
                BackendMessages.MaxNotificationTitleLength),
            Message = task.Title,
            ActorDisplayName = actorName,
            TaskTitle = task.Title,
            HasDueAt = null,
            IsRead = false,
            CreatedAt = now
        }, task.ProjectId);
    }

    private static SmartView? ParseSmartView(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        return value.Trim().ToLowerInvariant() switch
        {
            "inbox" => SmartView.Inbox,
            "today" => SmartView.Today,
            "upcoming" => SmartView.Upcoming,
            "all" => SmartView.All,
            "completed" => SmartView.Completed,
            "archived" => SmartView.Archived,
            _ => throw UseCaseException.ValidationField("view", BackendMessages.InvalidView(value))
        };
    }

    private static TodoTaskStatus? ParseTaskStatus(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        return value.Trim().ToLowerInvariant() switch
        {
            "todo" => TodoTaskStatus.Todo,
            "in_progress" => TodoTaskStatus.InProgress,
            "done" => TodoTaskStatus.Done,
            _ => throw UseCaseException.ValidationField("status", BackendMessages.InvalidStatus(value))
        };
    }

    private static TaskPriority? ParseTaskPriority(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        return value.Trim().ToLowerInvariant() switch
        {
            "none" => TaskPriority.None,
            "low" => TaskPriority.Low,
            "medium" => TaskPriority.Medium,
            "high" => TaskPriority.High,
            "urgent" => TaskPriority.Urgent,
            _ => throw UseCaseException.ValidationField("priority", BackendMessages.InvalidPriority(value))
        };
    }

    private static Guid? ParseOptionalGuid(string? value, string field)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return null;
        }

        if (!Guid.TryParse(value.Trim(), out var parsed))
        {
            throw UseCaseException.ValidationField(field, BackendMessages.InvalidUuid(field));
        }

        return parsed;
    }
}
