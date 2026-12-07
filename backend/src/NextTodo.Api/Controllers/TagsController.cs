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
[Route("api/workspaces/{wid:guid}/tags")]
public sealed class TagsController(
    NextTodoDbContext db,
    WorkspaceAccessService access,
    TimeProvider timeProvider) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ListResponse<TagDto>>> List(
        Guid wid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var tags = await db.Tags
            .AsNoTracking()
            .Where(t => t.WorkspaceId == wid)
            .OrderBy(t => t.Name)
            .ToListAsync(cancellationToken);

        return Ok(new ListResponse<TagDto>(tags.Select(t => t.ToDto()).ToList()));
    }

    [HttpPost]
    public async Task<ActionResult<TagDto>> Create(
        Guid wid,
        [FromBody] CreateTagRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<string>>();
        var name = request.Name?.Trim() ?? string.Empty;
        var color = request.Color?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(name) || name.Length > 50)
        {
            ApiValidation.AddError(errors, "name", "Tag name is required and must be at most 50 characters.");
        }

        if (!ApiValidation.IsValidColor(color))
        {
            ApiValidation.AddError(errors, "color", "Tag color is required and must be a valid hex color (e.g. #4F46E5).");
        }

        ApiValidation.ThrowIfErrors(errors);

        var normalized = name.ToLowerInvariant();
        Tag tag;

        try
        {
            await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

            var duplicate = await db.Tags
                .AsNoTracking()
                .AnyAsync(t => t.WorkspaceId == wid && t.NormalizedName == normalized, cancellationToken);

            if (duplicate)
            {
                throw ApiException.Conflict("TAG_ALREADY_EXISTS", $"A tag named '{name}' already exists in this workspace.");
            }

            tag = new Tag
            {
                Id = Guid.NewGuid(),
                WorkspaceId = wid,
                Name = name,
                NormalizedName = normalized,
                Color = color,
                CreatedAt = timeProvider.GetUtcNow().UtcDateTime
            };

            db.Tags.Add(tag);
            await db.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (SqliteTransactionHelper.IsConstraintViolation(ex))
        {
            db.ChangeTracker.Clear();
            throw ApiException.Conflict("TAG_ALREADY_EXISTS", $"A tag named '{name}' already exists in this workspace.");
        }

        return StatusCode(StatusCodes.Status201Created, tag.ToDto());
    }

    [HttpPatch("{tid:guid}")]
    public async Task<ActionResult<TagDto>> Update(
        Guid wid,
        Guid tid,
        [FromBody] UpdateTagRequest request,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        string? conflictName = null;
        Tag tag;

        try
        {
            await using var tx = await SqliteTransactionHelper.BeginImmediateAsync(db, cancellationToken);

            tag = await db.Tags
                .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
                ?? throw ApiException.NotFound("TAG_NOT_FOUND", "Tag not found.");

            var errors = new Dictionary<string, List<string>>();
            string? nextName = null;
            string? nextNormalized = null;
            string? nextColor = null;

            if (request.Name.HasValue)
            {
                var name = request.Name.Value?.Trim() ?? string.Empty;
                if (string.IsNullOrWhiteSpace(name) || name.Length > 50)
                {
                    ApiValidation.AddError(errors, "name", "Tag name must be between 1 and 50 characters.");
                }
                else
                {
                    nextName = name;
                    nextNormalized = name.ToLowerInvariant();
                    conflictName = name;
                }
            }

            if (request.Color.HasValue)
            {
                var color = request.Color.Value?.Trim() ?? string.Empty;
                if (!ApiValidation.IsValidColor(color))
                {
                    ApiValidation.AddError(errors, "color", "Tag color must be a valid hex color (e.g. #4F46E5).");
                }
                else
                {
                    nextColor = color;
                }
            }

            ApiValidation.ThrowIfErrors(errors);

            if (nextName is not null && nextNormalized is not null)
            {
                var duplicate = await db.Tags
                    .AsNoTracking()
                    .AnyAsync(t => t.WorkspaceId == wid && t.Id != tid && t.NormalizedName == nextNormalized, cancellationToken);
                if (duplicate)
                {
                    throw ApiException.Conflict("TAG_ALREADY_EXISTS", $"A tag named '{nextName}' already exists in this workspace.");
                }

                tag.Name = nextName;
                tag.NormalizedName = nextNormalized;
            }

            if (nextColor is not null)
            {
                tag.Color = nextColor;
            }

            await db.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch (DbUpdateException ex) when (SqliteTransactionHelper.IsConstraintViolation(ex))
        {
            db.ChangeTracker.Clear();
            var displayName = conflictName ?? request.Name.Value?.Trim() ?? string.Empty;
            throw ApiException.Conflict("TAG_ALREADY_EXISTS", $"A tag named '{displayName}' already exists in this workspace.");
        }

        return Ok(tag.ToDto());
    }

    [HttpDelete("{tid:guid}")]
    public async Task<IActionResult> Delete(
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
    {
        var userId = WorkspaceAccessService.GetRequiredUserId(User);
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var tag = await db.Tags
            .FirstOrDefaultAsync(t => t.Id == tid && t.WorkspaceId == wid, cancellationToken)
            ?? throw ApiException.NotFound("TAG_NOT_FOUND", "Tag not found.");

        db.Tags.Remove(tag);
        await db.SaveChangesAsync(cancellationToken);

        return NoContent();
    }
}
