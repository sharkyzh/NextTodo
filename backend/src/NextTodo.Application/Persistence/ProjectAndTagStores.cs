using NextTodo.Application.Contracts;
using NextTodo.Domain;

namespace NextTodo.Application.Persistence;

public interface IProjectStore
{
    Task<bool> ProjectExistsAsync(Guid workspaceId, Guid projectId, CancellationToken cancellationToken);
    Task<Project?> FindProjectForUpdateAsync(Guid workspaceId, Guid projectId, CancellationToken cancellationToken);
    Task<List<ProjectDto>> ListProjectsAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<List<Project>> ListActiveProjectsForUpdateAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<int?> GetMaxProjectSortOrderAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<int> CountOpenProjectTasksAsync(Guid projectId, CancellationToken cancellationToken);
    void Add(Project project);
    void Remove(Project project);
}

public interface ITagStore
{
    Task<Tag?> FindTagForUpdateAsync(Guid workspaceId, Guid tagId, CancellationToken cancellationToken);
    Task<List<Tag>> ListTagsAsync(Guid workspaceId, CancellationToken cancellationToken);
    Task<int> CountTagsAsync(Guid workspaceId, IReadOnlyCollection<Guid> tagIds, CancellationToken cancellationToken);
    Task<bool> TagNameExistsAsync(Guid workspaceId, string normalizedName, Guid? excludedTagId, CancellationToken cancellationToken);
    void Add(Tag tag);
    void Remove(Tag tag);
}
