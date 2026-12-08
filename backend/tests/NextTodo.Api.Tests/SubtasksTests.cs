using System.Net;
using NextTodo.Application.Contracts;

namespace NextTodo.Api.Tests;

public sealed class SubtasksTests
{
    [Fact]
    public async Task Subtasks_CrudReorderAndValidation()
    {
        await using var factory = new TestWebApplicationFactory();
        var client = factory.CreateApiClient();
        var auth = await client.RegisterAsync("subtasks@team.dev", "Password123!", "Subtask User");
        var ws = auth.Workspaces[0];

        var task = await TestApiClient.ReadJsonAsync<TaskDto>(
            await client.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks", new { title = "Parent task" }));

        var s1 = await TestApiClient.ReadJsonAsync<SubtaskDto>(
            await client.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}/subtasks", new { title = "First" }));
        var s2 = await TestApiClient.ReadJsonAsync<SubtaskDto>(
            await client.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}/subtasks", new { title = "Second" }));
        var s3 = await TestApiClient.ReadJsonAsync<SubtaskDto>(
            await client.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}/subtasks", new { title = "Third" }));

        Assert.Equal([0, 1, 2], new[] { s1.Position, s2.Position, s3.Position });

        // PATCH toggle completion without altering title
        var toggled = await TestApiClient.ReadJsonAsync<SubtaskDto>(
            await client.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}/subtasks/{s2.Id}", """{"isCompleted": true}"""));
        Assert.True(toggled.IsCompleted);
        Assert.Equal("Second", toggled.Title);

        // PATCH rename without altering isCompleted
        var renamed = await TestApiClient.ReadJsonAsync<SubtaskDto>(
            await client.PatchRawJsonAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}/subtasks/{s2.Id}", """{"title": "Second Updated"}"""));
        Assert.True(renamed.IsCompleted);
        Assert.Equal("Second Updated", renamed.Title);

        // Reorder subtasks: [s3, s1, s2]
        var reorderRes = await client.PostJsonAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}/subtasks/reorder", new
        {
            orderedSubtaskIds = new[] { s3.Id, s1.Id, s2.Id }
        });
        Assert.Equal(HttpStatusCode.OK, reorderRes.StatusCode);
        var reordered = await TestApiClient.ReadJsonAsync<ListResponse<SubtaskDto>>(reorderRes);
        Assert.Equal([s3.Id, s1.Id, s2.Id], reordered.Items.Select(s => s.Id).ToArray());
        Assert.Equal([0, 1, 2], reordered.Items.Select(s => s.Position).ToArray());

        // Reorder with invalid subtask ID returns 400
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostJsonAsync(
            $"/api/workspaces/{ws.Id}/tasks/{task.Id}/subtasks/reorder",
            new { orderedSubtaskIds = new[] { Guid.NewGuid() } })).StatusCode);

        // Delete subtask
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}/subtasks/{s1.Id}")).StatusCode);

        // Fetch task verifies subtasks are returned in order minus deleted one
        var fetchedTask = await TestApiClient.ReadJsonAsync<TaskDto>(
            await client.GetAsync($"/api/workspaces/{ws.Id}/tasks/{task.Id}"));
        Assert.Equal([s3.Id, s2.Id], fetchedTask.Subtasks.Select(s => s.Id).ToArray());
    }
}
