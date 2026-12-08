using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Application.Persistence;
using NextTodo.Application.Workspaces;
using NextTodo.Domain;

namespace NextTodo.Application.Tags;

public sealed class TagUseCases(
    ITagStore tags,
    WorkspaceAccessService access,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider)
{
    public async Task<ListResponse<TagDto>> ListAsync(
        Guid userId,
        Guid wid,
        CancellationToken cancellationToken)
    {
        await access.RequireMembershipAsync(wid, userId, cancellationToken);

        var workspaceTags = await tags.ListTagsAsync(wid, cancellationToken);

        return new ListResponse<TagDto>(workspaceTags.Select(t => t.ToDto()).ToList());
    }

    public async Task<TagDto> CreateAsync(
        Guid userId,
        Guid wid,
        CreateTagRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var errors = new Dictionary<string, List<BackendMessage>>();
        var name = request.Name?.Trim() ?? string.Empty;
        var color = request.Color?.Trim() ?? string.Empty;

        if (string.IsNullOrWhiteSpace(name) || name.Length > 50)
        {
            InputValidation.AddError(errors, "name", BackendMessages.TagNameRequired);
        }

        if (!InputValidation.IsValidColor(color))
        {
            InputValidation.AddError(errors, "color", BackendMessages.TagColorRequired);
        }

        InputValidation.ThrowIfErrors(errors);

        var normalized = name.ToLowerInvariant();
        Tag tag;

        try
        {
            await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

            var duplicate = await tags.TagNameExistsAsync(wid, normalized, excludedTagId: null, cancellationToken);

            if (duplicate)
            {
                throw UseCaseException.Conflict("TAG_ALREADY_EXISTS", BackendMessages.TagAlreadyExists(name));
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

            tags.Add(tag);
            await unitOfWork.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch (StoreConstraintException)
        {
            throw UseCaseException.Conflict("TAG_ALREADY_EXISTS", BackendMessages.TagAlreadyExists(name));
        }

        return tag.ToDto();
    }

    public async Task<TagDto> UpdateAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        UpdateTagRequest request,
        CancellationToken cancellationToken)
    {
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        string? conflictName = null;
        Tag tag;

        try
        {
            await using var tx = await unitOfWork.BeginWriteAsync(cancellationToken);

            tag = await tags.FindTagForUpdateAsync(wid, tid, cancellationToken)
                ?? throw UseCaseException.NotFound("TAG_NOT_FOUND", BackendMessages.TagNotFound);

            var errors = new Dictionary<string, List<BackendMessage>>();
            string? nextName = null;
            string? nextNormalized = null;
            string? nextColor = null;

            if (request.Name.HasValue)
            {
                var name = request.Name.Value?.Trim() ?? string.Empty;
                if (string.IsNullOrWhiteSpace(name) || name.Length > 50)
                {
                    InputValidation.AddError(errors, "name", BackendMessages.InvalidTagNameLength);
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
                if (!InputValidation.IsValidColor(color))
                {
                    InputValidation.AddError(errors, "color", BackendMessages.InvalidTagColor);
                }
                else
                {
                    nextColor = color;
                }
            }

            InputValidation.ThrowIfErrors(errors);

            if (nextName is not null && nextNormalized is not null)
            {
                var duplicate = await tags.TagNameExistsAsync(wid, nextNormalized, tid, cancellationToken);
                if (duplicate)
                {
                    throw UseCaseException.Conflict("TAG_ALREADY_EXISTS", BackendMessages.TagAlreadyExists(nextName));
                }

                tag.Name = nextName;
                tag.NormalizedName = nextNormalized;
            }

            if (nextColor is not null)
            {
                tag.Color = nextColor;
            }

            await unitOfWork.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
        }
        catch (StoreConstraintException)
        {
            var displayName = conflictName ?? request.Name.Value?.Trim() ?? string.Empty;
            throw UseCaseException.Conflict("TAG_ALREADY_EXISTS", BackendMessages.TagAlreadyExists(displayName));
        }

        return tag.ToDto();
    }

    public async Task DeleteAsync(
        Guid userId,
        Guid wid,
        Guid tid,
        CancellationToken cancellationToken)
    {
        await access.RequireAdminAsync(wid, userId, cancellationToken);

        var tag = await tags.FindTagForUpdateAsync(wid, tid, cancellationToken)
            ?? throw UseCaseException.NotFound("TAG_NOT_FOUND", BackendMessages.TagNotFound);

        tags.Remove(tag);
        await unitOfWork.SaveChangesAsync(cancellationToken);
    }
}
