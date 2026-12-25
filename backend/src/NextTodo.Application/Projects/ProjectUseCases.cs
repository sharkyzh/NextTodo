using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Application.Projects;

public sealed class ProjectUseCases(
    IProjectStore projects,
    ITaskStore tasks,
    WorkspaceAccessService access,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
{
    public async Task<ListResponse<ProjectDto>> ListAsync(
        Guid userId,
        Guid wid,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var items = await projects.ListProjectsAsync(wid, cancellationToken);
        return new ListResponse<ProjectDto>(items);
    }

    public async Task<ListResponse<ProjectDto>> ReorderAsync(
        Guid userId, Guid wid, ReorderProjectsRequest request, CancellationToken cancellationToken)
    {
        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);
        await access.RequireAdminAsync(wid, userId, cancellationToken);
        var ids = request.OrderedProjectIds;
        if (ids is not { Length: > 0 } || ids.Contains(Guid.Empty) || ids.Distinct().Count() != ids.Length)
            throw UseCaseException.InvalidInput("INVALID_PROJECT_ORDER",
                new("请提供不重复的项目列表。", "Provide a list of distinct projects."));

        var active = await projects.ListActiveProjectsForUpdateAsync(wid, cancellationToken);
        var byId = active.ToDictionary(p => p.Id);
        if (ids.Length != active.Count || !ids.All(byId.ContainsKey))
            throw UseCaseException.Conflict("PROJECT_LIST_CHANGED",
                new("项目列表已变化，请刷新后重试。", "Projects have changed. Refresh and try again."));

        // Keep archived slots intact so restored projects retain their place.
        var slots = active.Select(p => p.SortOrder).Order().ToArray();
        var distinct = slots.Distinct().Count() == slots.Length;
        for (var i = 0; i < ids.Length; i++)
            byId[ids[i]].SortOrder = distinct ? slots[i] : i;

        await unitOfWork.SaveChangesAsync(cancellationToken);
        var result = await projects.ListProjectsAsync(wid, cancellationToken);
        await tx.CommitAsync(cancellationToken);
        return new ListResponse<ProjectDto>(result);
    }

    public async Task<ProjectDto> CreateAsync(
        Guid userId,
        Guid wid,
        CreateProjectRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<BackendMessage>>();
        var name = request.Name?.Trim() ?? string.Empty;
        var color = request.Color?.Trim() ?? string.Empty;
        var description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();

        if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
        {
            InputValidation.AddError(errors, "name", BackendMessages.ProjectNameRequired);
        }

        if (!InputValidation.IsValidColor(color))
        {
            InputValidation.AddError(errors, "color", BackendMessages.ProjectColorRequired);
        }

        if (description is not null && description.Length > 500)
        {
            InputValidation.AddError(errors, "description", BackendMessages.ProjectDescriptionTooLong);
        }

        InputValidation.ThrowIfErrors(errors);

        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        var maxSortOrder = await projects.GetMaxProjectSortOrderAsync(wid, cancellationToken);

        var project = new Project
        {
            Id = Guid.NewGuid(),
            WorkspaceId = wid,
            Name = name,
            Color = color,
            Description = description,
            SortOrder = (maxSortOrder ?? -1) + 1,
            IsArchived = false,
            CreatedByUserId = userId,
            CreatedAt = timeProvider.GetUtcNow().UtcDateTime
        };

        projects.Add(project);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return project.ToDto(openTaskCount: 0);
    }

    public async Task<ProjectDto> UpdateAsync(
        Guid userId,
        Guid wid,
        Guid pid,
        UpdateProjectRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var project = await projects.FindProjectForUpdateAsync(wid, pid, cancellationToken)
            ?? throw UseCaseException.NotFound("PROJECT_NOT_FOUND", BackendMessages.ProjectNotFound);

        var errors = new Dictionary<string, List<BackendMessage>>();

        if (request.Name.HasValue)
        {
            var name = request.Name.Value?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
            {
                InputValidation.AddError(errors, "name", BackendMessages.InvalidProjectNameLength);
            }
            else
            {
                project.Name = name;
            }
        }

        if (request.Color.HasValue)
        {
            var color = request.Color.Value?.Trim() ?? string.Empty;
            if (!InputValidation.IsValidColor(color))
            {
                InputValidation.AddError(errors, "color", BackendMessages.InvalidProjectColor);
            }
            else
            {
                project.Color = color;
            }
        }

        if (request.Description.HasValue)
        {
            var desc = string.IsNullOrWhiteSpace(request.Description.Value)
                ? null
                : request.Description.Value.Trim();

            if (desc is not null && desc.Length > 500)
            {
                InputValidation.AddError(errors, "description", BackendMessages.ProjectDescriptionTooLong);
            }
            else
            {
                project.Description = desc;
            }
        }

        if (request.IsArchived.HasValue)
        {
            project.IsArchived = request.IsArchived.Value;
        }

        if (request.SortOrder.HasValue)
        {
            project.SortOrder = request.SortOrder.Value;
        }

        InputValidation.ThrowIfErrors(errors);

        await unitOfWork.SaveChangesAsync(cancellationToken);

        var openTaskCount = await projects.CountOpenProjectTasksAsync(pid, cancellationToken);

        return project.ToDto(openTaskCount);
    }

    public async Task DeleteAsync(
        Guid userId,
        Guid wid,
        Guid pid,
        CancellationToken cancellationToken)
    {
        await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var project = await projects.FindProjectForUpdateAsync(wid, pid, cancellationToken)
            ?? throw UseCaseException.NotFound("PROJECT_NOT_FOUND", BackendMessages.ProjectNotFound);

        var now = timeProvider.GetUtcNow().UtcDateTime;
        await tasks.MoveProjectTasksToInboxAsync(wid, pid, now, cancellationToken);

        projects.Remove(project);
        await unitOfWork.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);
    }
}
