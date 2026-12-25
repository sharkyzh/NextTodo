using Microsoft.EntityFrameworkCore;
using NextTodo.Application.Common;
using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Infrastructure.Persistence;

internal sealed partial class EfNextTodoStore
{
    public Task<bool> ProjectExistsAsync(Guid workspaceId, Guid projectId, CancellationToken cancellationToken)
        => _db.Projects.AsNoTracking()
            .AnyAsync(project => project.WorkspaceId == workspaceId && project.Id == projectId, cancellationToken);

    public Task<Project?> FindProjectForUpdateAsync(Guid workspaceId, Guid projectId, CancellationToken cancellationToken)
        => _db.Projects.FirstOrDefaultAsync(project => project.WorkspaceId == workspaceId && project.Id == projectId, cancellationToken);

    public Task<List<Project>> ListActiveProjectsForUpdateAsync(Guid workspaceId, CancellationToken cancellationToken)
        => _db.Projects.Where(p => p.WorkspaceId == workspaceId && !p.IsArchived).ToListAsync(cancellationToken);

    public async Task<List<ProjectDto>> ListProjectsAsync(Guid wid, CancellationToken cancellationToken)
    {
        var rows = await _db.Projects
            .AsNoTracking()
            .Where(p => p.WorkspaceId == wid)
            .OrderBy(p => p.SortOrder)
            .ThenBy(p => p.CreatedAt)
            .ThenBy(p => p.Id)
            .Select(p => new
            {
                Project = p,
                OpenTaskCount = p.Tasks.Count(t => t.Status != TodoTaskStatus.Done)
            })
            .ToListAsync(cancellationToken);

        return rows.Select(row => row.Project.ToDto(row.OpenTaskCount)).ToList();
    }

    public Task<int?> GetMaxProjectSortOrderAsync(Guid workspaceId, CancellationToken cancellationToken)
        => _db.Projects.Where(project => project.WorkspaceId == workspaceId)
            .Select(project => (int?)project.SortOrder).MaxAsync(cancellationToken);

    public Task<int> CountOpenProjectTasksAsync(Guid projectId, CancellationToken cancellationToken)
        => _db.Tasks.AsNoTracking().CountAsync(
            task => task.ProjectId == projectId && task.Status != TodoTaskStatus.Done, cancellationToken);

    public Task<Tag?> FindTagForUpdateAsync(Guid workspaceId, Guid tagId, CancellationToken cancellationToken)
        => _db.Tags.FirstOrDefaultAsync(tag => tag.WorkspaceId == workspaceId && tag.Id == tagId, cancellationToken);

    public Task<List<Tag>> ListTagsAsync(Guid workspaceId, CancellationToken cancellationToken)
        => _db.Tags.AsNoTracking().Where(tag => tag.WorkspaceId == workspaceId)
            .OrderBy(tag => tag.Name).ToListAsync(cancellationToken);

    public Task<int> CountTagsAsync(Guid workspaceId, IReadOnlyCollection<Guid> tagIds, CancellationToken cancellationToken)
        => _db.Tags.AsNoTracking()
            .CountAsync(tag => tag.WorkspaceId == workspaceId && tagIds.Contains(tag.Id), cancellationToken);

    public Task<bool> TagNameExistsAsync(Guid workspaceId, string normalizedName, Guid? excludedTagId, CancellationToken cancellationToken)
        => _db.Tags.AsNoTracking().AnyAsync(
            tag => tag.WorkspaceId == workspaceId && tag.Id != excludedTagId && tag.NormalizedName == normalizedName, cancellationToken);

    public void Add(Project project) => _db.Projects.Add(project);
    public void Remove(Project project) => _db.Projects.Remove(project);
    public void Add(Tag tag) => _db.Tags.Add(tag);
    public void Remove(Tag tag) => _db.Tags.Remove(tag);
}
