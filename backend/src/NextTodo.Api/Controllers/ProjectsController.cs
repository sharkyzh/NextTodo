using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NextTodo.Api.Contracts;
using NextTodo.Api.Data;
using NextTodo.Api.Domain;
using NextTodo.Api.Infrastructure;

namespace NextTodo.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/workspaces/{wid:guid}/projects")]
public sealed class ProjectsController(
    NextTodoDbContext db,
    WorkspaceAccessService access,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<ProjectDto>>> List(
        Guid wid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var rows = await db.Projects
            .AsNoTracking()
            .Where(p => p.WorkspaceId == wid)
            .OrderBy(p => p.SortOrder)
            .ThenBy(p => p.CreatedAt)
            .Select(p => new
            {
                Project = p,
                OpenTaskCount = p.Tasks.Count(t => t.Status != TodoTaskStatus.Done)
            })
            .ToListAsync(cancellationToken);

        var items = rows.Select(r => r.Project.ToDto(r.OpenTaskCount)).ToList();
        return Ok(new ListResponse<ProjectDto>(items));
    }

    [HttpPost]
    public async Task<ActionResult<ProjectDto>> Create(
        Guid wid,
        [FromBody] CreateProjectRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<string>>();
        var name = request.Name?.Trim() ?? string.Empty;
        var color = request.Color?.Trim() ?? string.Empty;
        var description = string.IsNullOrWhiteSpace(request.Description) ? null : request.Description.Trim();

        if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
        {
            ApiValidation.AddError(errors, "name", "Project name is required and must be at most 100 characters.");
        }

        if (!ApiValidation.IsValidColor(color))
        {
            ApiValidation.AddError(errors, "color", "Project color is required and must be a valid hex color (e.g. #4F46E5).");
        }

        if (description is not null && description.Length > 500)
        {
            ApiValidation.AddError(errors, "description", "Project description must be at most 500 characters.");
        }

        ApiValidation.ThrowIfErrors(errors);

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        var maxSortOrder = await db.Projects
            .Where(p => p.WorkspaceId == wid)
            .Select(p => (int?)p.SortOrder)
            .MaxAsync(cancellationToken);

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

        db.Projects.Add(project);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return StatusCode(StatusCodes.Status201Created, project.ToDto(openTaskCount: 0));
    }

    [HttpPatch("{pid:guid}")]
    public async Task<ActionResult<ProjectDto>> Update(
        Guid wid,
        Guid pid,
        [FromBody] UpdateProjectRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var project = await db.Projects
            .FirstOrDefaultAsync(p => p.Id == pid && p.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("PROJECT_NOT_FOUND", "Project not found.");

        var errors = new Dictionary<string, List<string>>();

        if (request.Name.HasValue)
        {
            var name = request.Name.Value?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(name) || name.Length > 100)
            {
                ApiValidation.AddError(errors, "name", "Project name must be between 1 and 100 characters.");
            }
            else
            {
                project.Name = name;
            }
        }

        if (request.Color.HasValue)
        {
            var color = request.Color.Value?.Trim() ?? string.Empty;
            if (!ApiValidation.IsValidColor(color))
            {
                ApiValidation.AddError(errors, "color", "Project color must be a valid hex color (e.g. #4F46E5).");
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
                ApiValidation.AddError(errors, "description", "Project description must be at most 500 characters.");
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

        ApiValidation.ThrowIfErrors(errors);

        await db.SaveChangesAsync(cancellationToken);

        var openTaskCount = await db.Tasks
            .AsNoTracking()
            .CountAsync(t => t.ProjectId == pid && t.Status != TodoTaskStatus.Done, cancellationToken);

        return Ok(project.ToDto(openTaskCount));
    }

    [HttpDelete("{pid:guid}")]
    public async Task<IActionResult> Delete(
        Guid wid,
        Guid pid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);

        await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var project = await db.Projects
            .FirstOrDefaultAsync(p => p.Id == pid && p.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("PROJECT_NOT_FOUND", "Project not found.");

        var now = timeProvider.GetUtcNow().UtcDateTime;
        var tasks = await db.Tasks
            .Where(t => t.WorkspaceId == wid && t.ProjectId == pid)
            .ToListAsync(cancellationToken);

        foreach (var task in tasks)
        {
            task.ProjectId = null;
            task.UpdatedAt = now;
        }

        db.Projects.Remove(project);
        await db.SaveChangesAsync(cancellationToken);
        await tx.CommitAsync(cancellationToken);

        return NoContent();
    }
}
