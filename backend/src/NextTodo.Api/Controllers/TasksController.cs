using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;
using NextTodo.Api.Infrastructure;
using NextTodo.Api.Services;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/tasks")]
public sealed class TasksController(
    NextTodoDbContext db,
    WorkspaceAccessService access,
    RecurrenceService recurrenceService,
    TimeProvider timeProvider) : ControllerBase
{
    private const int MaxDescriptionLength = 20000;
    private const int MaxRecurrenceInterval = 3650;

    [HttpGet]
    public async Task<ActionResult<ListResponse<TaskDto>>> List(
        Guid wid,
        [FromQuery] string? view,
        [FromQuery] string? projectId,
        [FromQuery] string? tagId,
        [FromQuery] string? assigneeId,
        [FromQuery] string? status,
        [FromQuery] string? priority,
        [FromQuery] string? q,
        [FromQuery] int? tzOffsetMinutes,
        [FromQuery] bool includeCompleted = false,
        CancellationToken cancellationToken = default)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var parsedView = ParseSmartView(view);
        var parsedStatus = ParseTaskStatus(status);
        var parsedPriority = ParseTaskPriority(priority);
        var parsedProjectId = ParseOptionalGuid(projectId, "projectId");
        var parsedTagId = ParseOptionalGuid(tagId, "tagId");

        var utcNow = timeProvider.GetUtcNow().UtcDateTime;
        var localTomorrowStartUtc = TimeZoneHelper.GetLocalTomorrowStartUtc(utcNow, tzOffsetMinutes);

        IQueryable<TodoTask> query = db.Tasks
            .AsNoTracking()
            .IncludeTaskGraph()
            .Where(t => t.WorkspaceId == wid);

        if (parsedView is not null)
        {
            switch (parsedView.Value)
            {
                case SmartView.Inbox:
                    query = query.Where(t => t.ProjectId == null);
                    if (parsedStatus is null && !includeCompleted)
                    {
                        query = query.Where(t => t.Status != TodoTaskStatus.Done);
                    }
                    break;

                case SmartView.Today:
                    query = query.Where(t => t.DueAt != null && t.DueAt < localTomorrowStartUtc);
                    if (parsedStatus is null && !includeCompleted)
                    {
                        query = query.Where(t => t.Status != TodoTaskStatus.Done);
                    }
                    break;

                case SmartView.Upcoming:
                    query = query.Where(t => t.DueAt != null && t.DueAt >= localTomorrowStartUtc);
                    if (parsedStatus is null && !includeCompleted)
                    {
                        query = query.Where(t => t.Status != TodoTaskStatus.Done);
                    }
                    break;

                case SmartView.All:
                    if (parsedStatus is null && !includeCompleted)
                    {
                        query = query.Where(t => t.Status != TodoTaskStatus.Done);
                    }
                    break;

                case SmartView.Completed:
                    query = query.Where(t => t.Status == TodoTaskStatus.Done);
                    break;
            }
        }
        else if (parsedStatus is null && !includeCompleted)
        {
            query = query.Where(t => t.Status != TodoTaskStatus.Done);
        }

        if (parsedProjectId is not null)
        {
            query = query.Where(t => t.ProjectId == parsedProjectId.Value);
        }

        if (parsedTagId is not null)
        {
            query = query.Where(t => t.TaskTags.Any(tt => tt.TagId == parsedTagId.Value));
        }

        if (!string.IsNullOrWhiteSpace(assigneeId))
        {
            var trimmedAssignee = assigneeId.Trim();
            if (string.Equals(trimmedAssignee, "me", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(t => t.AssigneeId == userId);
            }
            else if (string.Equals(trimmedAssignee, "unassigned", StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(t => t.AssigneeId == null);
            }
            else if (Guid.TryParse(trimmedAssignee, out var parsedAssigneeGuid))
            {
                query = query.Where(t => t.AssigneeId == parsedAssigneeGuid);
            }
            else
            {
                throw ApiException.ValidationField(
                    "assigneeId",
                    BackendMessages.InvalidAssigneeFilter);
            }
        }

        if (parsedStatus is not null)
        {
            query = query.Where(t => t.Status == parsedStatus.Value);
        }

        if (parsedPriority is not null)
        {
            query = query.Where(t => t.Priority == parsedPriority.Value);
        }

        var searchTerm = q?.Trim();
        var filterSearchInMemory = false;
        if (!string.IsNullOrEmpty(searchTerm))
        {
            if (IsAscii(searchTerm))
            {
                var lowered = searchTerm.ToLowerInvariant();
                query = query.Where(t =>
                    t.Title.ToLower().Contains(lowered)
                    || t.Description.ToLower().Contains(lowered)
                    || t.Subtasks.Any(s => s.Title.ToLower().Contains(lowered)));
            }
            else
            {
                filterSearchInMemory = true;
            }
        }

        query = parsedView switch
        {
            SmartView.Completed => query
                .OrderByDescending(t => t.CompletedAt)
                .ThenByDescending(t => t.UpdatedAt),
            SmartView.Upcoming => query
                .OrderBy(t => t.DueAt)
                .ThenBy(t => t.Status == TodoTaskStatus.InProgress ? 0 : t.Status == TodoTaskStatus.Todo ? 1 : 2)
                .ThenBy(t => t.Position)
                .ThenBy(t => t.CreatedAt),
            _ => query
                .OrderBy(t => t.Status == TodoTaskStatus.InProgress ? 0 : t.Status == TodoTaskStatus.Todo ? 1 : 2)
                .ThenBy(t => t.Position)
                .ThenBy(t => t.CreatedAt)
        };

        var tasks = await query.ToListAsync(cancellationToken);

        if (filterSearchInMemory && !string.IsNullOrEmpty(searchTerm))
        {
            tasks = tasks
                .Where(t =>
                    t.Title.Contains(searchTerm, StringComparison.OrdinalIgnoreCase)
                    || t.Description.Contains(searchTerm, StringComparison.OrdinalIgnoreCase)
                    || t.Subtasks.Any(s => s.Title.Contains(searchTerm, StringComparison.OrdinalIgnoreCase)))
                .ToList();
        }

        return Ok(new ListResponse<TaskDto>(tasks.Select(t => t.ToDto()).ToList()));
    }

    [HttpGet("{tid:guid}")]
    public async Task<ActionResult<TaskDto>> GetById(
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var task = await db.Tasks
            .AsNoTracking()
            .IncludeTaskGraph()
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        return Ok(task.ToDto());
    }

    [HttpPost]
    public async Task<ActionResult<TaskDto>> Create(
        Guid wid,
        [FromBody] CreateTaskRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<BackendMessage>>();
        var title = request.Title?.Trim() ?? string.Empty;
        var description = request.Description ?? string.Empty;
        var status = request.Status ?? TodoTaskStatus.Todo;
        var priority = request.Priority ?? TaskPriority.None;
        var recurrenceRule = request.RecurrenceRule ?? RecurrenceRule.None;
        var recurrenceInterval = request.RecurrenceInterval ?? 1;

        if (string.IsNullOrWhiteSpace(title) || title.Length > 200)
        {
            ApiValidation.AddError(errors, "title", BackendMessages.TaskTitleRequired);
        }

        if (description.Length > MaxDescriptionLength)
        {
            ApiValidation.AddError(errors, "description", BackendMessages.TaskDescriptionTooLong(MaxDescriptionLength));
        }

        if (recurrenceInterval < 1 || recurrenceInterval > MaxRecurrenceInterval)
        {
            ApiValidation.AddError(errors, "recurrenceInterval", BackendMessages.InvalidRecurrenceInterval(MaxRecurrenceInterval));
        }

        ApiValidation.ThrowIfErrors(errors);

        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        await access.ValidateProjectInWorkspaceAsync(wid, request.ProjectId, cancellationToken);
        await access.ValidateAssigneeInWorkspaceAsync(wid, request.AssigneeId, cancellationToken);
        var validTagIds = await access.ValidateTagsInWorkspaceAsync(wid, request.TagIds, cancellationToken);

        var maxPosition = await db.Tasks
            .Where(t => t.WorkspaceId == wid && t.Status == status)
            .Select(t => (int?)t.Position)
            .MaxAsync(cancellationToken);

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

        foreach (var tagId in validTagIds)
        {
            task.TaskTags.Add(new TaskTag { TaskId = task.Id, TagId = tagId });
        }

        db.Tasks.Add(task);

        if (task.AssigneeId is not null && task.AssigneeId.Value != userId)
        {
            await AddTaskAssignedNotificationAsync(wid, userId, task.AssigneeId.Value, task, now, cancellationToken);
        }

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        var created = await db.Tasks
            .AsNoTracking()
            .IncludeTaskGraph()
            .FirstAsync(t => t.Id == task.Id, cancellationToken);

        return StatusCode(StatusCodes.Status201Created, created.ToDto());
    }

    [HttpPatch("{tid:guid}")]
    public async Task<ActionResult<TaskMutationResponse>> Update(
        Guid wid,
        Guid tid,
        [FromBody] UpdateTaskRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<BackendMessage>>();

        if (request.Title.HasValue)
        {
            var t = request.Title.Value?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(t) || t.Length > 200)
            {
                ApiValidation.AddError(errors, "title", BackendMessages.InvalidTaskTitleLength);
            }
        }

        if (request.Description.HasValue)
        {
            if (request.Description.Value is null)
            {
                ApiValidation.AddError(errors, "description", BackendMessages.NullTaskDescription);
            }
            else if (request.Description.Value.Length > MaxDescriptionLength)
            {
                ApiValidation.AddError(errors, "description", BackendMessages.TaskDescriptionTooLong(MaxDescriptionLength));
            }
        }

        if (request.RecurrenceInterval.HasValue
            && (request.RecurrenceInterval.Value < 1 || request.RecurrenceInterval.Value > MaxRecurrenceInterval))
        {
            ApiValidation.AddError(errors, "recurrenceInterval", BackendMessages.InvalidRecurrenceInterval(MaxRecurrenceInterval));
        }

        if (request.TagIds.HasValue && request.TagIds.Value is null)
        {
            ApiValidation.AddError(errors, "tagIds", BackendMessages.NullTagIds);
        }

        ApiValidation.ThrowIfErrors(errors);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        Guid? spawnedTaskId = null;

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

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

        var task = await db.Tasks
            .IncludeTaskGraph()
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        var previousStatus = task.Status;
        var previousAssigneeId = task.AssigneeId;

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

        if (request.DueAt.HasValue)
        {
            task.DueAt = request.DueAt.Value?.UtcDateTime;
        }

        if (request.RemindAt.HasValue)
        {
            var newRemindAt = request.RemindAt.Value?.UtcDateTime;
            if (newRemindAt != task.RemindAt)
            {
                task.RemindAt = newRemindAt;
                task.ReminderSentAt = null;
            }
        }

        if (request.RecurrenceRule.HasValue)
        {
            task.RecurrenceRule = request.RecurrenceRule.Value;
        }

        if (request.RecurrenceInterval.HasValue)
        {
            task.RecurrenceInterval = request.RecurrenceInterval.Value;
        }

        if (request.RecurrenceEndAt.HasValue)
        {
            task.RecurrenceEndAt = request.RecurrenceEndAt.Value?.UtcDateTime;
        }

        if (request.AssigneeId.HasValue)
        {
            task.AssigneeId = request.AssigneeId.Value;
        }

        if (validatedTagIds is not null)
        {
            var desiredSet = validatedTagIds.ToHashSet();
            var existingLinks = task.TaskTags.ToList();

            foreach (var existing in existingLinks)
            {
                if (!desiredSet.Contains(existing.TagId))
                {
                    task.TaskTags.Remove(existing);
                    db.TaskTags.Remove(existing);
                }
            }

            var existingSet = existingLinks.Select(e => e.TagId).ToHashSet();
            foreach (var tagId in validatedTagIds)
            {
                if (!existingSet.Contains(tagId))
                {
                    var link = new TaskTag { TaskId = task.Id, TagId = tagId };
                    task.TaskTags.Add(link);
                    db.TaskTags.Add(link);
                }
            }
        }

        if (request.Status.HasValue && request.Status.Value != previousStatus)
        {
            var targetStatus = request.Status.Value;
            var maxTargetPosition = await db.Tasks
                .Where(t => t.WorkspaceId == wid && t.Status == targetStatus && t.Id != task.Id)
                .Select(t => (int?)t.Position)
                .MaxAsync(cancellationToken);

            task.Status = targetStatus;
            task.Position = (maxTargetPosition ?? -1) + 1;

            if (previousStatus != TodoTaskStatus.Done && targetStatus == TodoTaskStatus.Done)
            {
                task.CompletedAt = now;
            }
            else if (previousStatus == TodoTaskStatus.Done && targetStatus != TodoTaskStatus.Done)
            {
                task.CompletedAt = null;
            }
        }

        if (task.AssigneeId != previousAssigneeId
            && task.AssigneeId is not null
            && task.AssigneeId.Value != userId)
        {
            await AddTaskAssignedNotificationAsync(wid, userId, task.AssigneeId.Value, task, now, cancellationToken);
        }

        if (previousStatus != TodoTaskStatus.Done && task.Status == TodoTaskStatus.Done)
        {
            var spawned = await recurrenceService.TrySpawnNextOccurrenceAsync(task, now, cancellationToken);
            spawnedTaskId = spawned?.Id;
        }

        task.UpdatedAt = now;

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        var updatedTask = await db.Tasks
            .AsNoTracking()
            .IncludeTaskGraph()
            .FirstAsync(t => t.Id == task.Id, cancellationToken);

        TaskDto? spawnedDto = null;
        if (spawnedTaskId is not null)
        {
            var spawnedEntity = await db.Tasks
                .AsNoTracking()
                .IncludeTaskGraph()
                .FirstAsync(t => t.Id == spawnedTaskId.Value, cancellationToken);
            spawnedDto = spawnedEntity.ToDto();
        }

        return Ok(new TaskMutationResponse(updatedTask.ToDto(), spawnedDto));
    }

    [HttpPost("reorder")]
    public async Task<ActionResult<ReorderTasksResponse>> Reorder(
        Guid wid,
        [FromBody] ReorderTasksRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<BackendMessage>>();
        if (request.Status is null)
        {
            ApiValidation.AddError(errors, "status", BackendMessages.TargetStatusRequired);
        }

        if (request.OrderedTaskIds is null)
        {
            ApiValidation.AddError(errors, "orderedTaskIds", BackendMessages.TaskOrderRequired);
        }
        else if (request.OrderedTaskIds.Count != request.OrderedTaskIds.Distinct().Count())
        {
            ApiValidation.AddError(errors, "orderedTaskIds", BackendMessages.DuplicateTaskIds);
        }

        ApiValidation.ThrowIfErrors(errors);

        var targetStatus = request.Status!.Value;
        var orderedIds = request.OrderedTaskIds!;
        var referencedIds = orderedIds.ToHashSet();
        if (request.MovedTaskId is not null)
        {
            referencedIds.Add(request.MovedTaskId.Value);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;
        Guid? spawnedTaskId = null;

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        if (request.HasTargetProjectId)
        {
            await access.ValidateProjectInWorkspaceAsync(wid, request.TargetProjectId, cancellationToken);
        }

        var referencedTasks = referencedIds.Count == 0
            ? []
            : await db.Tasks
                .IncludeTaskGraph()
                .Where(t => t.WorkspaceId == wid && referencedIds.Contains(t.Id))
                .ToListAsync(cancellationToken);

        if (referencedTasks.Count != referencedIds.Count)
        {
            throw ApiException.BadRequest(
                "INVALID_REFERENCE",
                BackendMessages.TasksOutsideWorkspace,
                new Dictionary<string, BackendMessage[]> { ["orderedTaskIds"] = [BackendMessages.InvalidTaskReferences] });
        }

        var taskById = referencedTasks.ToDictionary(t => t.Id);

        if (request.MovedTaskId is not null)
        {
            var movedTask = taskById[request.MovedTaskId.Value];
            var previousStatus = movedTask.Status;

            movedTask.Status = targetStatus;
            if (request.HasTargetProjectId)
            {
                movedTask.ProjectId = request.TargetProjectId;
            }

            if (previousStatus != TodoTaskStatus.Done && targetStatus == TodoTaskStatus.Done)
            {
                movedTask.CompletedAt = now;
                var spawned = await recurrenceService.TrySpawnNextOccurrenceAsync(movedTask, now, cancellationToken);
                if (spawned is not null)
                {
                    spawnedTaskId = spawned.Id;
                }
            }
            else if (previousStatus == TodoTaskStatus.Done && targetStatus != TodoTaskStatus.Done)
            {
                movedTask.CompletedAt = null;
            }

            movedTask.UpdatedAt = now;
        }

        foreach (var id in orderedIds)
        {
            if (id == request.MovedTaskId)
            {
                continue;
            }

            var task = taskById[id];
            if (task.Status != targetStatus)
            {
                var previousStatus = task.Status;
                task.Status = targetStatus;

                if (previousStatus != TodoTaskStatus.Done && targetStatus == TodoTaskStatus.Done)
                {
                    task.CompletedAt = now;
                    var spawned = await recurrenceService.TrySpawnNextOccurrenceAsync(task, now, cancellationToken);
                    if (spawned is not null && spawnedTaskId is null)
                    {
                        spawnedTaskId = spawned.Id;
                    }
                }
                else if (previousStatus == TodoTaskStatus.Done && targetStatus != TodoTaskStatus.Done)
                {
                    task.CompletedAt = null;
                }

                task.UpdatedAt = now;
            }
        }

        var finalSequenceIds = new List<Guid>(orderedIds);
        if (request.MovedTaskId is not null && !orderedIds.Contains(request.MovedTaskId.Value))
        {
            finalSequenceIds.Add(request.MovedTaskId.Value);
        }

        var remainingTasks = await db.Tasks
            .Where(t => t.WorkspaceId == wid
                && t.Status == targetStatus
                && !referencedIds.Contains(t.Id))
            .OrderBy(t => t.Position)
            .ThenBy(t => t.CreatedAt)
            .ToListAsync(cancellationToken);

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

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        var returnedIds = finalSequenceIds;
        var reloadedTasks = returnedIds.Count == 0
            ? []
            : await db.Tasks
                .AsNoTracking()
                .IncludeTaskGraph()
                .Where(t => t.WorkspaceId == wid && returnedIds.Contains(t.Id))
                .ToListAsync(cancellationToken);

        var reloadedById = reloadedTasks.ToDictionary(t => t.Id);
        var orderedDtos = returnedIds
            .Where(reloadedById.ContainsKey)
            .Select(id => reloadedById[id].ToDto())
            .ToList();

        TaskDto? spawnedDto = null;
        if (spawnedTaskId is not null)
        {
            var spawnedEntity = await db.Tasks
                .AsNoTracking()
                .IncludeTaskGraph()
                .FirstAsync(t => t.Id == spawnedTaskId.Value, cancellationToken);
            spawnedDto = spawnedEntity.ToDto();
        }

        return Ok(new ReorderTasksResponse(orderedDtos, spawnedDto));
    }

    [HttpPost("{tid:guid}/snooze")]
    public async Task<ActionResult<TaskDto>> Snooze(
        Guid wid,
        Guid tid,
        [FromBody] SnoozeTaskRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        if (request.Minutes is null || request.Minutes.Value < 1 || request.Minutes.Value > 43200)
        {
            throw ApiException.ValidationField("minutes", BackendMessages.InvalidSnoozeDuration);
        }

        var now = timeProvider.GetUtcNow().UtcDateTime;

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var task = await db.Tasks
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        task.RemindAt = now.AddMinutes(request.Minutes.Value);
        task.ReminderSentAt = null;
        task.UpdatedAt = now;

        var unreadReminderNotifications = await db.Notifications
            .Where(n => n.WorkspaceId == wid
                && n.UserId == userId
                && n.TaskId == tid
                && n.Type == NotificationType.ReminderDue
                && !n.IsRead)
            .ToListAsync(cancellationToken);

        foreach (var notification in unreadReminderNotifications)
        {
            notification.IsRead = true;
            notification.ReadAt = now;
        }

        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        var updated = await db.Tasks
            .AsNoTracking()
            .IncludeTaskGraph()
            .FirstAsync(t => t.Id == tid, cancellationToken);

        return Ok(updated.ToDto());
    }

    [HttpDelete("{tid:guid}")]
    public async Task<IActionResult> Delete(
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var membership = await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var task = await db.Tasks
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TASK_NOT_FOUND", BackendMessages.TaskNotFound);

        if (membership.Role != WorkspaceRole.Admin && task.CreatedByUserId != userId)
        {
            throw ApiException.Forbidden("FORBIDDEN", BackendMessages.CannotDeleteTask);
        }

        db.Tasks.Remove(task);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return NoContent();
    }

    private async Task AddTaskAssignedNotificationAsync(
        Guid workspaceId,
        Guid actorUserId,
        Guid assigneeId,
        TodoTask task,
        DateTime now,
        CancellationToken cancellationToken)
    {
        var recipientLocale = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == assigneeId)
            .Select(u => u.Locale)
            .FirstOrDefaultAsync(cancellationToken);
        var locale = LocaleHelper.NormalizeStoredLocale(recipientLocale);

        var actorName = await db.Users
            .AsNoTracking()
            .Where(u => u.Id == actorUserId)
            .Select(u => u.DisplayName)
            .FirstOrDefaultAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(actorName))
        {
            actorName = BackendMessages.Teammate.In(locale);
        }

        db.Notifications.Add(new Notification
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
        });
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
            _ => throw ApiException.ValidationField("view", BackendMessages.InvalidView(value))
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
            _ => throw ApiException.ValidationField("status", BackendMessages.InvalidStatus(value))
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
            _ => throw ApiException.ValidationField("priority", BackendMessages.InvalidPriority(value))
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
            throw ApiException.ValidationField(field, BackendMessages.InvalidUuid(field));
        }

        return parsed;
    }

    private static bool IsAscii(string text)
    {
        foreach (var ch in text)
        {
            if (ch > 127)
            {
                return false;
            }
        }

        return true;
    }
}
